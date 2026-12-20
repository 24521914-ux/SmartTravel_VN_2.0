import os
import unittest
from unittest import mock

import verify_prod_auth


class VerifyProdAuthTests(unittest.TestCase):
    def test_extract_token_from_email_text_without_line_index_dependency(self):
        tok = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-"
        body = f"Xin chào!\n\nMã xác minh email SmartTravel:\n{tok}\n\nMã có hiệu lực 24 giờ."
        self.assertEqual(verify_prod_auth.extract_token_from_email_text(body), tok)
        inline = f"Dán mã {tok} vào SmartTravel."
        self.assertEqual(verify_prod_auth.extract_token_from_email_text(inline), tok)

    def test_build_plus_address_strips_existing_plus_tag(self):
        self.assertEqual(
            verify_prod_auth.build_plus_address("smart.test+old@gmail.com", "run123"),
            "smart.test+stprod-run123@gmail.com",
        )

    def test_imap_cleanup_uses_uidplus_only_and_never_calls_mailbox_wide_expunge(self):
        fake_imap = mock.MagicMock()
        fake_imap.__enter__.return_value = fake_imap
        fake_imap.capability.return_value = ("OK", [b"IMAP4rev1 UIDPLUS IDLE"])
        fake_imap.uid.return_value = ("OK", [b""])

        with mock.patch.object(verify_prod_auth.imaplib, "IMAP4_SSL", return_value=fake_imap):
            res = verify_prod_auth.imap_cleanup_uids("imap.gmail.com", 993, "u", "p", ["101", "102"])
        self.assertEqual(res, "CLEANED_UIDS:2")
        fake_imap.expunge.assert_not_called()
        fake_imap.uid.assert_any_call("EXPUNGE", "101,102")

        # Without UIDPLUS -> retains for audit, never calls expunge()
        fake_imap.reset_mock()
        fake_imap.capability.return_value = ("OK", [b"IMAP4rev1 IDLE"])
        with mock.patch.object(verify_prod_auth.imaplib, "IMAP4_SSL", return_value=fake_imap):
            res2 = verify_prod_auth.imap_cleanup_uids("imap.gmail.com", 993, "u", "p", ["101"])
        self.assertEqual(res2, "RETAINED_FOR_AUDIT_NO_UIDPLUS")
        fake_imap.expunge.assert_not_called()

    def test_google_oauth_missing_id_token_returns_missing_evidence_not_pass(self):
        env = {
            "E2E_GOOGLE_CLIENT_ID": "cid.apps.googleusercontent.com",
            "E2E_GOOGLE_CLIENT_SECRET": "sec",
            "E2E_GOOGLE_REFRESH_TOKEN": "ref",
        }
        with mock.patch.dict(os.environ, env, clear=False), \
             mock.patch.object(verify_prod_auth, "exchange_google_refresh_for_id_token", return_value=None):
            res = verify_prod_auth.run_google_oauth_e2e("https://smarttravel-vn.pages.dev")
        self.assertEqual(res["status"], "MISSING_EVIDENCE")
        self.assertEqual(res["failed"], 1)

    def test_smoke_config_verifies_coop_policy_and_negative_probes(self):
        responses = [
            (200, "", {"cross-origin-opener-policy": "same-origin-allow-popups"}),
            (200, {
                "email_verification_required": True,
                "verification_mode": "EMAIL_CODE",
                "resend_cooldown_seconds": 60,
                "mfa_supported": False,
                "social_providers": {
                    "google": {"enabled": True, "client_id": "123.apps.googleusercontent.com"},
                    "facebook": {"enabled": False, "app_id": None},
                },
            }, {"cache-control": "no-store"}),
            (401, {"code": "UNAUTHORIZED"}, {}),
            (503, {"code": "SOCIAL_PROVIDER_NOT_CONFIGURED"}, {}),
        ]
        with mock.patch.object(verify_prod_auth, "http_json", side_effect=responses):
            res = verify_prod_auth.run_smoke_config("https://smarttravel-vn.pages.dev")
        self.assertEqual(res["status"], "PASS")
        self.assertEqual(res["run"], 4)
        self.assertEqual(res["failed"], 0)


if __name__ == "__main__":
    unittest.main()
