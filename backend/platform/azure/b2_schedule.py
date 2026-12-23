"""Reconcile B2 warm window. Invalid configuration always selects scale-to-zero."""
from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta, timezone
import json
import os
import shutil
import subprocess
import time

VIETNAM = timezone(timedelta(hours=7))
APPS = ("gateway", "catalog")


def desired_minimum(enabled: str, until: str, end_hour: str, mode: str = "reconcile", now: datetime | None = None) -> int:
    now = (now or datetime.now(VIETNAM)).astimezone(VIETNAM)
    try:
        expiry = date.fromisoformat(until)
    except ValueError:
        return 0
    if mode != "reconcile" or enabled != "true" or end_hour not in ("16", "18", "20"):
        return 0
    # At most seven days can be authorized at once, renewal is explicit.
    if not now.date() < expiry <= now.date() + timedelta(days=7):
        return 0
    minutes = now.hour * 60 + now.minute
    return int(7 * 60 + 53 <= minutes < int(end_hour) * 60)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("reconcile", "off"), default="reconcile")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    desired = desired_minimum(os.getenv("B2_ENABLED", "false"), os.getenv("B2_UNTIL", ""), os.getenv("B2_END_HOUR", "16"), args.mode)
    print(json.dumps({"apps": APPS, "minimum": desired, "apply": args.apply}))
    if not args.apply:
        return
    az = shutil.which("az") or shutil.which("az.cmd")
    if not az:
        raise SystemExit("Azure CLI missing")

    def cli(*argv: str) -> dict:
        result = subprocess.run([az, *argv, "--only-show-errors", "-o", "json"], capture_output=True, text=True, timeout=90)
        if result.returncode:
            # Avoid emitting command responses that could contain credentials.
            raise RuntimeError("Azure CLI operation failed: " + " ".join(argv[:2]))
        return json.loads(result.stdout or "{}")

    # Refuse to operate in another subscription, even if the resource names match.
    account = cli("account", "show")
    expected = os.environ.get("AZURE_SUBSCRIPTION_ID")
    if not expected or account.get("id") != expected:
        raise SystemExit("AZURE_SUBSCRIPTION_ID must match the selected subscription")
    rg = "rg-smarttravel-b1"
    failures = []
    for app in APPS:
        try:
            current = cli("containerapp", "show", "-g", rg, "-n", app)
            props = current["properties"]
            if props["configuration"].get("activeRevisionsMode") != "Single":
                raise RuntimeError("Single revision mode required")
            if props["template"]["scale"].get("minReplicas", 0) != desired:
                cli("containerapp", "update", "-g", rg, "-n", app, "--min-replicas", str(desired), "--no-wait")
            ready = False
            for attempt in range(24):
                props = cli("containerapp", "show", "-g", rg, "-n", app)["properties"]
                if (props["template"]["scale"].get("minReplicas", 0) == desired
                    and props.get("latestRevisionName")
                    and props["latestRevisionName"] == props.get("latestReadyRevisionName")):
                    ready = True
                    break
                if attempt < 23:
                    time.sleep(10)
            print(f"{app} minimum={desired} ready={ready}")
            if not ready:
                failures.append(app)
        except (RuntimeError, KeyError, ValueError, subprocess.TimeoutExpired):
            failures.append(app)
            print(f"{app} reconcile failed")
    if failures:
        raise SystemExit("Reconcile failed for " + ", ".join(failures))


if __name__ == "__main__":
    main()
