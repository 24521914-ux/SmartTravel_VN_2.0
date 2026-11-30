"""Configure real Gmail SMTP & Google OAuth for local Docker and GitHub Actions/Azure B1.

Never prints or commits credentials. Verifies STARTTLS authentication against
smtp.gmail.com:587 before writing `.env` or syncing GitHub Actions variables/secrets.

Usage:
  python backend/platform/configure_gmail.py --apply-local --sync-github
  python backend/platform/configure_gmail.py --from-env --apply-local --sync-github
  python backend/platform/configure_gmail.py --check
  python backend/platform/configure_gmail.py --check --send-test you@gmail.com
"""
from __future__ import annotations

import argparse
from email.message import EmailMessage
import getpass
from pathlib import Path
import re
import shutil
import smtplib
import ssl
import subprocess

ROOT = Path(__file__).resolve().parents[2]
ROOT_ENV = ROOT / ".env"
FRONTEND_ENV = ROOT / "frontend" / ".env"

EMAIL_RE = re.compile(r"^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$")
APP_PASSWORD_RE = re.compile(r"^[A-Za-z0-9]{16}$")


def read_dotenv(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    values: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        values[key.strip()] = val
    return values


def upsert_dotenv(path: Path, updates: dict[str, str]) -> None:
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    seen: set[str] = set()
    out: list[str] = []
    for raw in lines:
        stripped = raw.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in updates:
                if key not in seen:
                    out.append(f"{key}={updates[key]}")
                    seen.add(key)
                continue
        out.append(raw)
    for key, val in updates.items():
        if key not in seen:
            out.append(f"{key}={val}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(out) + "\n", encoding="utf-8")


def validate_gmail(username: str, app_password: str) -> tuple[str, str]:
    clean_user = username.strip()
    clean_pass = app_password.replace(" ", "").strip()
    if not EMAIL_RE.fullmatch(clean_user):
        raise ValueError("Invalid sender email address.")
    if not APP_PASSWORD_RE.fullmatch(clean_pass):
        raise ValueError("Google App Password must be 16 alphanumeric characters (spaces are ignored).")
    return clean_user, clean_pass


def check_auth(host: str, port: int, username: str, password: str) -> None:
    """Authenticate using verified STARTTLS. Does not send a message."""
    with smtplib.SMTP(host, port, timeout=15) as smtp:
        smtp.ehlo()
        smtp.starttls(context=ssl.create_default_context())
        smtp.ehlo()
        smtp.login(username, password)


def send_test_email(host: str, port: int, username: str, password: str, sender: str, recipient: str) -> None:
    if not EMAIL_RE.fullmatch(recipient.strip()):
        raise ValueError("Invalid --send-test recipient address.")
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = recipient.strip()
    msg["Subject"] = "SmartTravel VN — Gmail SMTP test"
    msg.set_content(
        "Email nay xac nhan he thong SmartTravel VN da ket noi Gmail SMTP thanh cong.\n"
        "Ban co the su dung chuc nang dang ky/xac minh email va quen mat khau bang Gmail that."
    )
    with smtplib.SMTP(host, port, timeout=15) as smtp:
        smtp.ehlo()
        smtp.starttls(context=ssl.create_default_context())
        smtp.ehlo()
        smtp.login(username, password)
        smtp.send_message(msg)


def sync_github(
    username: str,
    password: str,
    mail_from: str,
    google_client_id: str,
    verification_required: bool,
    notifications_enabled: bool,
) -> None:
    gh = shutil.which("gh")
    if not gh:
        raise SystemExit("GitHub CLI (`gh`) not found. Install gh or set Actions Variables/Secrets manually.")
    variables = {
        "MAIL_HOST": "smtp.gmail.com",
        "MAIL_PORT": "587",
        "MAIL_USERNAME": username,
        "MAIL_TIMEOUT_MS": "10000",
        "IDENTITY_MAIL_FROM": mail_from,
        "IDENTITY_EMAIL_VERIFICATION_REQUIRED": "true" if verification_required else "false",
        "IDENTITY_NOTIFICATION_EMAIL_ENABLED": "true" if notifications_enabled else "false",
        "VITE_EMAIL_VERIFICATION_REQUIRED": "true" if verification_required else "false",
    }
    if google_client_id:
        variables["GOOGLE_CLIENT_ID"] = google_client_id
        variables["VITE_GOOGLE_CLIENT_ID"] = google_client_id
    for key, val in variables.items():
        subprocess.run([gh, "variable", "set", key, "--body", val], cwd=ROOT, check=True, capture_output=True, text=True)
    # Pass secret on stdin so it never appears in process arguments or shell history.
    subprocess.run(
        [gh, "secret", "set", "MAIL_PASSWORD"],
        cwd=ROOT,
        input=password,
        check=True,
        capture_output=True,
        text=True,
    )
    print(f"Synced {len(variables)} GitHub Actions variables and secret MAIL_PASSWORD.")


def apply_local_identity() -> None:
    subprocess.run(["docker", "compose", "up", "-d", "--no-deps", "identity"], cwd=ROOT, check=True)
    print("Restarted local identity container with updated .env.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", default=str(ROOT_ENV))
    parser.add_argument("--frontend-env", default=str(FRONTEND_ENV))
    parser.add_argument("--from-env", action="store_true", help="Read MAIL_USERNAME/MAIL_PASSWORD from .env instead of prompting")
    parser.add_argument("--check", action="store_true", help="Verify Gmail SMTP auth from .env without modifying files")
    parser.add_argument("--send-test", default="", help="Send a test email to this recipient after verifying auth")
    parser.add_argument("--no-verification", action="store_true", help="Keep IDENTITY_EMAIL_VERIFICATION_REQUIRED=false")
    parser.add_argument("--no-notifications", action="store_true", help="Keep IDENTITY_NOTIFICATION_EMAIL_ENABLED=false")
    parser.add_argument("--apply-local", action="store_true", help="Restart local Docker identity container")
    parser.add_argument("--sync-github", action="store_true", help="Sync non-secret vars and MAIL_PASSWORD secret to GitHub Actions")
    args = parser.parse_args()

    env_path = Path(args.env_file)
    fe_path = Path(args.frontend_env)
    root_vals = read_dotenv(env_path)
    fe_vals = read_dotenv(fe_path)
    google_client_id = (root_vals.get("GOOGLE_CLIENT_ID") or fe_vals.get("VITE_GOOGLE_CLIENT_ID") or "").strip()

    if args.check or args.from_env:
        host = (root_vals.get("MAIL_HOST") or "smtp.gmail.com").strip()
        port = int((root_vals.get("MAIL_PORT") or "587").strip())
        raw_user = root_vals.get("MAIL_USERNAME", "")
        raw_pass = root_vals.get("MAIL_PASSWORD", "")
        if not raw_user or not raw_pass:
            raise SystemExit("MAIL_USERNAME or MAIL_PASSWORD is empty in .env. Run without --check/--from-env to enter them.")
        try:
            username, password = validate_gmail(raw_user, raw_pass)
        except ValueError as exc:
            raise SystemExit(str(exc)) from None
    else:
        print("Create a 16-character Google App Password: https://myaccount.google.com/apppasswords")
        print("Credentials stay in ignored .env / GitHub Secrets and are never printed.")
        raw_user = input("Sender Gmail address: ")
        raw_pass = getpass.getpass("Google App Password (16 chars, hidden): ")
        try:
            username, password = validate_gmail(raw_user, raw_pass)
        except ValueError as exc:
            raise SystemExit(str(exc)) from None
        host = "smtp.gmail.com"
        port = 587

    try:
        check_auth(host, port, username, password)
    except Exception:
        raise SystemExit(
            "Gmail SMTP authentication failed. Verify 2-Step Verification and your 16-character App Password; "
            "no credentials were printed or modified."
        ) from None
    print("Gmail STARTTLS authentication PASS.")

    if args.send_test:
        try:
            send_test_email(host, port, username, password, username, args.send_test)
        except Exception:
            raise SystemExit("Failed to send test email via Gmail SMTP.") from None
        print(f"Sent real test email to {args.send_test.strip()}.")

    if args.check:
        return 0

    verify_required = not args.no_verification
    notif_enabled = not args.no_notifications
    root_updates = {
        "MAIL_HOST": host,
        "MAIL_PORT": str(port),
        "MAIL_USERNAME": username,
        "MAIL_PASSWORD": f"'{password}'",
        "MAIL_AUTH": "true",
        "MAIL_TLS_REQUIRED": "true",
        "MAIL_TIMEOUT_MS": "10000",
        "IDENTITY_MAIL_FROM": username,
        "IDENTITY_EMAIL_VERIFICATION_REQUIRED": "true" if verify_required else "false",
        "IDENTITY_NOTIFICATION_EMAIL_ENABLED": "true" if notif_enabled else "false",
    }
    if google_client_id:
        root_updates["GOOGLE_CLIENT_ID"] = google_client_id
    upsert_dotenv(env_path, root_updates)

    fe_updates = {
        "VITE_LOCAL_MAILBOX_URL": "",
        "VITE_EMAIL_VERIFICATION_REQUIRED": "true" if verify_required else "false",
    }
    if google_client_id:
        fe_updates["VITE_GOOGLE_CLIENT_ID"] = google_client_id
    upsert_dotenv(fe_path, fe_updates)
    print(f"Updated {env_path.name} and frontend/{fe_path.name} (credentials not printed).")

    if args.apply_local:
        apply_local_identity()
    if args.sync_github:
        sync_github(username, password, username, google_client_id, verify_required, notif_enabled)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
