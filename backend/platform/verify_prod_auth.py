"""Production verification harness for UC01 Gmail SMTP & Social OAuth (F-44).

Safe by design:
- Never prints or logs passwords, App Passwords, OAuth secrets, raw tokens, email bodies, or real email addresses.
- Never runs mailbox-wide EXPUNGE (RFC 3501 §6.4.3); uses UIDPLUS UID EXPUNGE only for exact matched UIDs of this run,
  or retains messages for manual audit if UIDPLUS is unavailable.
- Honors OpenID Connect Core §12.2: never substitutes access_token when Google refresh omits id_token;
  reports MISSING_EVIDENCE with non-zero exit instead of false PASS.
- Deletion cleanup calls POST /api/identity/api/v1/me/deletion-requests with {"policy_version": 1} and Idempotency-Key,
  only for ephemeral synthetic accounts created in gmail-e2e (never deletes reusable OAuth accounts).
- Separates core_status from cleanup_status.
"""
from __future__ import annotations

import argparse
import email
from email.header import decode_header
import imaplib
import json
import os
import re
import secrets
import ssl
import sys
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import uuid

TOKEN_RE = re.compile(r"(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{32,128})(?![A-Za-z0-9_-])")
SENSITIVE_POLICY_KEYS = ("password", "secret", "smtp", "username")


def http_json(
    url: str,
    method: str = "GET",
    body: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 30,
) -> tuple[int, Any, dict[str, str]]:
    req_headers = {"Accept": "application/json", "User-Agent": "SmartTravel-Prod-Verify/1.0"}
    if headers:
        req_headers.update(headers)
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    req = Request(url, data=data, headers=req_headers, method=method)
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            try:
                parsed = json.loads(raw) if raw else None
            except json.JSONDecodeError:
                parsed = raw
            return resp.status, parsed, resp_headers
    except HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        resp_headers = {k.lower(): v for k, v in err.headers.items()}
        try:
            parsed = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            parsed = {"raw_status": err.code}
        return err.code, parsed, resp_headers


def extract_token_from_email_text(text: str) -> str | None:
    """Extract verification/reset token by regex without relying on a rigid line index."""
    if not text:
        return None
    for line in text.splitlines():
        stripped = line.strip()
        if re.fullmatch(r"[A-Za-z0-9_-]{32,128}", stripped):
            return stripped
    matches = TOKEN_RE.findall(text)
    return matches[0] if matches else None


def decode_mime_subject(raw_subject: str | None) -> str:
    if not raw_subject:
        return ""
    parts = decode_header(raw_subject)
    decoded = []
    for chunk, charset in parts:
        if isinstance(chunk, bytes):
            decoded.append(chunk.decode(charset or "utf-8", errors="replace"))
        else:
            decoded.append(chunk)
    return "".join(decoded)


def extract_plain_body(msg: email.message.Message) -> str:
    if msg.is_multipart():
        for part in msg.walk():
            if part.get_content_type() == "text/plain":
                payload = part.get_payload(decode=True)
                if payload:
                    return payload.decode(part.get_content_charset() or "utf-8", errors="replace")
        return ""
    payload = msg.get_payload(decode=True)
    return payload.decode(msg.get_content_charset() or "utf-8", errors="replace") if payload else ""


def build_plus_address(base_email: str, run_id: str) -> str:
    local, domain = base_email.strip().split("@", 1)
    local_root = local.split("+", 1)[0]
    return f"{local_root}+stprod-{run_id}@{domain}"


def imap_poll_message(
    imap_host: str,
    imap_port: int,
    imap_user: str,
    imap_password: str,
    recipient: str,
    expected_subject: str,
    exclude_uids: set[str],
    deadline_seconds: int = 120,
) -> tuple[str, str]:
    """Poll INBOX via IMAP TLS using UID SEARCH for the exact run recipient and subject. Returns (uid, token)."""
    deadline = time.monotonic() + deadline_seconds
    ctx = ssl.create_default_context()
    while time.monotonic() < deadline:
        with imaplib.IMAP4_SSL(imap_host, imap_port, ssl_context=ctx, timeout=20) as client:
            client.login(imap_user, imap_password)
            client.select("INBOX", readonly=True)
            status, data = client.uid("SEARCH", None, "TO", f'"{recipient}"')
            if status == "OK" and data and data[0]:
                uids = [u.decode("ascii") for u in data[0].split() if u]
                for uid in reversed(uids):
                    if uid in exclude_uids:
                        continue
                    f_status, f_data = client.uid("FETCH", uid, "(RFC822)")
                    if f_status != "OK" or not f_data or not isinstance(f_data[0], tuple):
                        continue
                    msg = email.message_from_bytes(f_data[0][1])
                    subj = decode_mime_subject(msg.get("Subject"))
                    to_hdr = (msg.get("To") or "").lower()
                    if expected_subject.lower() in subj.lower() and recipient.lower() in to_hdr:
                        token = extract_token_from_email_text(extract_plain_body(msg))
                        if token:
                            return uid, token
        time.sleep(3)
    raise TimeoutError(f"Timed out after {deadline_seconds}s waiting for '{expected_subject}' in IMAP INBOX")


def imap_cleanup_uids(
    imap_host: str,
    imap_port: int,
    imap_user: str,
    imap_password: str,
    uids: list[str],
) -> str:
    """Safely remove ONLY exact matched UIDs via RFC 4315 UIDPLUS UID EXPUNGE. Never runs mailbox-wide EXPUNGE."""
    if not uids:
        return "NO_MESSAGES_TO_CLEAN"
    ctx = ssl.create_default_context()
    try:
        with imaplib.IMAP4_SSL(imap_host, imap_port, ssl_context=ctx, timeout=20) as client:
            client.login(imap_user, imap_password)
            _, caps_raw = client.capability()
            caps = " ".join(c.decode("ascii", errors="ignore") for c in (caps_raw or [])).upper()
            if "UIDPLUS" not in caps:
                return "RETAINED_FOR_AUDIT_NO_UIDPLUS"
            client.select("INBOX", readonly=False)
            uid_set = ",".join(uids)
            st_store, _ = client.uid("STORE", uid_set, "+FLAGS.SILENT", r"(\Deleted)")
            if st_store != "OK":
                return "FAILED_UID_STORE"
            st_expunge, _ = client.uid("EXPUNGE", uid_set)
            if st_expunge != "OK":
                return "FAILED_UID_EXPUNGE"
            return f"CLEANED_UIDS:{len(uids)}"
    except Exception:
        return "FAILED_IMAP_CLEANUP"


def run_smoke_config(base_url: str) -> dict[str, Any]:
    """Layer 2: verify COOP header, /auth/policy (no secrets), and social endpoint rejection semantics."""
    checks: list[dict[str, Any]] = []
    # 1. COOP header on /tai-khoan
    code, _, headers = http_json(f"{base_url}/tai-khoan", method="GET")
    coop = headers.get("cross-origin-opener-policy", "")
    checks.append({
        "name": "coop_header",
        "ok": code == 200 and coop.strip().lower() == "same-origin-allow-popups",
        "http_status": code,
        "coop": coop,
    })
    # 2. Runtime auth policy
    p_code, policy, p_headers = http_json(f"{base_url}/api/identity/api/v1/auth/policy", method="GET")
    policy_str = json.dumps(policy or {}).lower()
    has_sensitive = any(k in policy_str for k in SENSITIVE_POLICY_KEYS)
    policy_ok = (
        p_code == 200
        and isinstance(policy, dict)
        and isinstance(policy.get("email_verification_required"), bool)
        and "no-store" in p_headers.get("cache-control", "").lower()
        and not has_sensitive
    )
    checks.append({
        "name": "auth_policy",
        "ok": policy_ok,
        "http_status": p_code,
        "email_verification_required": policy.get("email_verification_required") if isinstance(policy, dict) else None,
        "google_enabled": ((policy or {}).get("social_providers") or {}).get("google", {}).get("enabled") if isinstance(policy, dict) else None,
        "facebook_enabled": ((policy or {}).get("social_providers") or {}).get("facebook", {}).get("enabled") if isinstance(policy, dict) else None,
    })
    # 3. Negative probe (only proves endpoint configured & rejects invalid token — NOT JWKS/Graph connectivity)
    providers = ((policy or {}).get("social_providers") or {}) if isinstance(policy, dict) else {}
    for prov in ("google", "facebook"):
        enabled = bool((providers.get(prov) or {}).get("enabled"))
        s_code, s_body, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/social/{prov}",
            method="POST",
            body={"token": "invalid.probe.token"},
        )
        err_code = s_body.get("code") if isinstance(s_body, dict) else None
        if enabled:
            ok = s_code == 401
            note = "rejects invalid token (401); does not prove JWKS/Graph connectivity"
        else:
            ok = s_code == 503 and err_code == "SOCIAL_PROVIDER_NOT_CONFIGURED"
            note = "disabled in policy and returns 503 SOCIAL_PROVIDER_NOT_CONFIGURED"
        if s_code == 429:
            note = "rate limited (429)"
        checks.append({
            "name": f"{prov}_negative_probe",
            "enabled_in_policy": enabled,
            "ok": ok,
            "http_status": s_code,
            "error_code": err_code,
            "note": note,
        })
    passed = sum(1 for c in checks if c["ok"])
    failed = len(checks) - passed
    return {
        "suite": "smoke-config",
        "status": "PASS" if failed == 0 else "FAIL",
        "run": len(checks),
        "failed": failed,
        "errors": 0,
        "skipped": 0,
        "checks": checks,
    }


def run_gmail_e2e(base_url: str, deadline_seconds: int = 120) -> dict[str, Any]:
    """Layer 3A: real Gmail SMTP -> IMAP UID readback -> verify -> login -> forgot/reset -> async deletion cleanup."""
    gmail_user = (os.environ.get("E2E_GMAIL_USER") or "").strip()
    gmail_pass = (os.environ.get("E2E_GMAIL_APP_PASSWORD") or "").replace(" ", "").strip()
    imap_host = (os.environ.get("E2E_IMAP_HOST") or "imap.gmail.com").strip()
    imap_port = int(os.environ.get("E2E_IMAP_PORT") or "993")
    if not gmail_user or not gmail_pass:
        return {
            "suite": "gmail-e2e",
            "status": "MISSING_CREDENTIALS",
            "run": 0,
            "failed": 1,
            "errors": 0,
            "skipped": 0,
            "message": "E2E_GMAIL_USER and E2E_GMAIL_APP_PASSWORD are required",
        }

    run_id = f"{int(time.time())}-{secrets.token_hex(4)}"
    test_email = build_plus_address(gmail_user, run_id)
    password = f"StProd!{secrets.token_urlsafe(14)}"
    new_password = f"StProdNew!{secrets.token_urlsafe(14)}"
    matched_uids: list[str] = []
    access_token: str | None = None
    checks_done: list[str] = []
    core_error: str | None = None

    try:
        # 1. Register
        code, body, hdrs = http_json(
            f"{base_url}/api/identity/api/v1/auth/register",
            method="POST",
            body={"email": test_email, "password": password, "display_name": f"Prod E2E {run_id}", "account_type": "USER"},
            headers={"Idempotency-Key": str(uuid.uuid4())},
        )
        assert code == 202, f"register expected 202, got {code}"
        assert hdrs.get("x-email-verification-required", "").lower() == "true", "expected X-Email-Verification-Required: true"
        checks_done.append("register_202_and_header_true")

        # 2. Pre-verification login checks (403 for right pw, 401 for wrong pw)
        c_pending, b_pending, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/login",
            method="POST",
            body={"email": test_email, "password": password},
        )
        assert c_pending == 403 and isinstance(b_pending, dict) and b_pending.get("code") == "EMAIL_NOT_VERIFIED", f"expected 403 EMAIL_NOT_VERIFIED, got {c_pending}"
        c_wrong, _, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/login",
            method="POST",
            body={"email": test_email, "password": password + "wrong"},
        )
        assert c_wrong == 401, f"wrong password expected 401, got {c_wrong}"
        checks_done.append("pending_login_403_and_wrong_pw_401")

        # 3. IMAP readback of verification mail
        uid1, verify_token = imap_poll_message(
            imap_host, imap_port, gmail_user, gmail_pass,
            test_email, "SmartTravel account verification", set(matched_uids), deadline_seconds,
        )
        matched_uids.append(uid1)
        checks_done.append("imap_received_verification_mail")

        # 4. Verify email & login
        c_ver, _, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/verify-email",
            method="POST",
            body={"token": verify_token},
            headers={"Idempotency-Key": str(uuid.uuid4())},
        )
        assert c_ver == 202, f"verify-email expected 202, got {c_ver}"
        c_log, b_log, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/login",
            method="POST",
            body={"email": test_email, "password": password},
        )
        assert c_log == 200 and isinstance(b_log, dict) and b_log.get("access_token"), f"login expected 200, got {c_log}"
        access_token = b_log["access_token"]
        c_me, _, _ = http_json(f"{base_url}/api/identity/api/v1/me", headers={"Authorization": f"Bearer {access_token}"})
        assert c_me == 200, f"/me expected 200, got {c_me}"
        checks_done.append("verify_login_and_me_200")

        # 5. Forgot & reset password via real Gmail
        c_forgot, _, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/forgot-password",
            method="POST",
            body={"email": test_email},
            headers={"Idempotency-Key": str(uuid.uuid4())},
        )
        assert c_forgot == 202, f"forgot-password expected 202, got {c_forgot}"
        uid2, reset_token = imap_poll_message(
            imap_host, imap_port, gmail_user, gmail_pass,
            test_email, "SmartTravel password reset", set(matched_uids), deadline_seconds,
        )
        matched_uids.append(uid2)
        c_reset, _, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/reset-password",
            method="POST",
            body={"token": reset_token, "password": new_password},
            headers={"Idempotency-Key": str(uuid.uuid4())},
        )
        assert c_reset == 202, f"reset-password expected 202, got {c_reset}"
        c_old, _, _ = http_json(f"{base_url}/api/identity/api/v1/auth/login", method="POST", body={"email": test_email, "password": password})
        assert c_old == 401, f"old password expected 401, got {c_old}"
        c_new, b_new, _ = http_json(f"{base_url}/api/identity/api/v1/auth/login", method="POST", body={"email": test_email, "password": new_password})
        assert c_new == 200 and isinstance(b_new, dict) and b_new.get("access_token"), f"new password login expected 200, got {c_new}"
        access_token = b_new["access_token"]
        checks_done.append("forgot_and_reset_password_via_gmail")
    except Exception as exc:
        core_error = str(exc)

    # Cleanup (isolated from core_status): delete ephemeral account (202 async) & UID-scoped IMAP cleanup
    account_cleanup = "PENDING_MANUAL_NO_TOKEN"
    if access_token:
        try:
            c_del, b_del, _ = http_json(
                f"{base_url}/api/identity/api/v1/me/deletion-requests",
                method="POST",
                body={"policy_version": 1},
                headers={"Authorization": f"Bearer {access_token}", "Idempotency-Key": str(uuid.uuid4())},
            )
            if c_del == 202:
                account_cleanup = f"ACCEPTED_ASYNC:{(b_del or {}).get('request_id', 'unknown')}"
            else:
                account_cleanup = f"FAILED_HTTP_{c_del}"
        except Exception:
            account_cleanup = "FAILED_EXCEPTION"

    mail_cleanup = imap_cleanup_uids(imap_host, imap_port, gmail_user, gmail_pass, matched_uids)

    return {
        "suite": "gmail-e2e",
        "run_id": run_id,
        "core_status": "PASS" if core_error is None else "FAIL",
        "status": "PASS" if core_error is None else "FAIL",
        "run": len(checks_done) + (0 if core_error is None else 1),
        "failed": 0 if core_error is None else 1,
        "errors": 0,
        "skipped": 0,
        "checks": checks_done,
        "error": core_error,
        "cleanup_status": {
            "account": account_cleanup,
            "mailbox": mail_cleanup,
        },
    }


def exchange_google_refresh_for_id_token(client_id: str, client_secret: str, refresh_token: str) -> str | None:
    """OIDC Core §12.2: refresh_token grant MAY omit id_token. Never substitute access_token."""
    form = urlencode({
        "client_id": client_id,
        "client_secret": client_secret,
        "refresh_token": refresh_token,
        "grant_type": "refresh_token",
    }).encode("utf-8")
    req = Request(
        "https://oauth2.googleapis.com/token",
        data=form,
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    with urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    id_token = payload.get("id_token")
    return id_token if isinstance(id_token, str) and id_token.strip() else None


def run_google_oauth_e2e(base_url: str) -> dict[str, Any]:
    """Layer 3B: Google OIDC refresh -> real id_token -> /auth/social/google -> /me -> SmartTravel refresh -> logout."""
    client_id = (os.environ.get("E2E_GOOGLE_CLIENT_ID") or os.environ.get("GOOGLE_CLIENT_ID") or "").strip()
    client_secret = (os.environ.get("E2E_GOOGLE_CLIENT_SECRET") or "").strip()
    refresh_token = (os.environ.get("E2E_GOOGLE_REFRESH_TOKEN") or "").strip()
    if not (client_id and client_secret and refresh_token):
        return {
            "suite": "google-oauth-e2e",
            "status": "MISSING_CREDENTIALS",
            "run": 0,
            "failed": 1,
            "errors": 0,
            "skipped": 0,
            "message": "E2E_GOOGLE_CLIENT_ID, E2E_GOOGLE_CLIENT_SECRET, and E2E_GOOGLE_REFRESH_TOKEN are required",
        }

    try:
        id_token = exchange_google_refresh_for_id_token(client_id, client_secret, refresh_token)
    except Exception:
        return {
            "suite": "google-oauth-e2e",
            "status": "FAIL",
            "run": 1,
            "failed": 1,
            "errors": 0,
            "skipped": 0,
            "message": "Google OAuth token refresh endpoint request failed",
        }

    if not id_token:
        return {
            "suite": "google-oauth-e2e",
            "status": "MISSING_EVIDENCE",
            "run": 1,
            "failed": 1,
            "errors": 0,
            "skipped": 0,
            "message": (
                "Google refresh_token response omitted id_token (allowed by OIDC Core §12.2). "
                "Never substituting access_token; complete interactive browser UAT for Google OAuth evidence."
            ),
        }

    checks: list[str] = []
    try:
        c1, b1, _ = http_json(f"{base_url}/api/identity/api/v1/auth/social/google", method="POST", body={"token": id_token})
        assert c1 == 200 and isinstance(b1, dict) and b1.get("access_token") and b1.get("refresh_token"), f"social/google #1 expected 200, got {c1}"
        c_me1, me1, _ = http_json(f"{base_url}/api/identity/api/v1/me", headers={"Authorization": f"Bearer {b1['access_token']}"})
        assert c_me1 == 200 and isinstance(me1, dict) and me1.get("user_id"), f"/me #1 expected 200, got {c_me1}"
        checks.append("google_login_1_and_me_200")

        c2, b2, _ = http_json(f"{base_url}/api/identity/api/v1/auth/social/google", method="POST", body={"token": id_token})
        assert c2 == 200 and isinstance(b2, dict) and b2.get("access_token"), f"social/google #2 expected 200, got {c2}"
        c_me2, me2, _ = http_json(f"{base_url}/api/identity/api/v1/me", headers={"Authorization": f"Bearer {b2['access_token']}"})
        assert c_me2 == 200 and me2.get("user_id") == me1.get("user_id"), "repeat Google login must link to same user_id"
        checks.append("google_repeat_login_same_user_id")

        # SmartTravel session refresh rotation (distinct from Google OAuth refresh)
        c_ref, b_ref, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/refresh",
            method="POST",
            body={"refresh_token": b2["refresh_token"]},
        )
        assert c_ref == 200 and isinstance(b_ref, dict) and b_ref.get("access_token") and b_ref.get("refresh_token"), f"SmartTravel refresh expected 200, got {c_ref}"
        checks.append("smarttravel_session_refresh_200")

        # Logout revokes session; never delete the reusable Google OAuth test account
        c_out, _, _ = http_json(
            f"{base_url}/api/identity/api/v1/auth/logout",
            method="POST",
            body={"refresh_token": b_ref["refresh_token"]},
            headers={"Authorization": f"Bearer {b_ref['access_token']}"},
        )
        assert c_out == 204, f"logout expected 204, got {c_out}"
        c_after, _, _ = http_json(f"{base_url}/api/identity/api/v1/me", headers={"Authorization": f"Bearer {b_ref['access_token']}"})
        assert c_after == 401, f"/me after logout expected 401, got {c_after}"
        checks.append("logout_204_and_revoked_401")
    except Exception as exc:
        return {
            "suite": "google-oauth-e2e",
            "status": "FAIL",
            "run": len(checks) + 1,
            "failed": 1,
            "errors": 0,
            "skipped": 0,
            "checks": checks,
            "error": str(exc),
        }

    return {
        "suite": "google-oauth-e2e",
        "status": "PASS",
        "run": len(checks),
        "failed": 0,
        "errors": 0,
        "skipped": 0,
        "checks": checks,
    }


def run_facebook_oauth_e2e(base_url: str) -> dict[str, Any]:
    """Layer 3C: Facebook OAuth verification (only when enabled in production policy)."""
    p_code, policy, _ = http_json(f"{base_url}/api/identity/api/v1/auth/policy", method="GET")
    fb_enabled = bool((((policy or {}).get("social_providers") or {}).get("facebook") or {}).get("enabled")) if p_code == 200 and isinstance(policy, dict) else False
    if not fb_enabled:
        return {
            "suite": "facebook-oauth-e2e",
            "status": "NOT_ENABLED_ON_PROD",
            "run": 0,
            "failed": 0,
            "errors": 0,
            "skipped": 1,
            "message": "Facebook provider is disabled in production /api/v1/auth/policy (not counted as PASS).",
        }
    fb_test_token = (os.environ.get("E2E_FACEBOOK_TEST_USER_TOKEN") or "").strip()
    if not fb_test_token:
        return {
            "suite": "facebook-oauth-e2e",
            "status": "MISSING_CREDENTIALS",
            "run": 0,
            "failed": 1,
            "errors": 0,
            "skipped": 0,
            "message": "E2E_FACEBOOK_TEST_USER_TOKEN is required when Facebook is enabled on production",
        }
    c1, b1, _ = http_json(f"{base_url}/api/identity/api/v1/auth/social/facebook", method="POST", body={"token": fb_test_token})
    if c1 != 200 or not isinstance(b1, dict) or not b1.get("access_token"):
        return {"suite": "facebook-oauth-e2e", "status": "FAIL", "run": 1, "failed": 1, "errors": 0, "skipped": 0, "http_status": c1}
    c_me, _, _ = http_json(f"{base_url}/api/identity/api/v1/me", headers={"Authorization": f"Bearer {b1['access_token']}"})
    c_out, _, _ = http_json(
        f"{base_url}/api/identity/api/v1/auth/logout",
        method="POST",
        body={"refresh_token": b1.get("refresh_token", "")},
        headers={"Authorization": f"Bearer {b1['access_token']}"},
    )
    ok = c_me == 200 and c_out == 204
    return {
        "suite": "facebook-oauth-e2e",
        "status": "PASS" if ok else "FAIL",
        "run": 3,
        "failed": 0 if ok else 1,
        "errors": 0,
        "skipped": 0,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default=os.environ.get("PUBLIC_SITE_URL", "https://smarttravel-vn.pages.dev"))
    parser.add_argument("--suite", action="append", choices=["smoke-config", "gmail-e2e", "google-oauth-e2e", "facebook-oauth-e2e"], required=True)
    parser.add_argument("--deadline-seconds", type=int, default=120)
    args = parser.parse_args()

    base_url = args.base_url.rstrip("/")
    results = []
    any_failure = False
    for suite in args.suite:
        if suite == "smoke-config":
            res = run_smoke_config(base_url)
        elif suite == "gmail-e2e":
            res = run_gmail_e2e(base_url, deadline_seconds=args.deadline_seconds)
        elif suite == "google-oauth-e2e":
            res = run_google_oauth_e2e(base_url)
        else:
            res = run_facebook_oauth_e2e(base_url)
        results.append(res)
        if res["status"] not in ("PASS", "NOT_ENABLED_ON_PROD"):
            any_failure = True

    print(json.dumps({"base_url": base_url, "results": results}, indent=2))
    return 1 if any_failure else 0


if __name__ == "__main__":
    raise SystemExit(main())
