import tempfile
import unittest
from pathlib import Path
from unittest import mock

import configure_gmail


class ConfigureGmailTests(unittest.TestCase):
    def test_validate_gmail_accepts_spaced_app_password(self):
        user, pw = configure_gmail.validate_gmail("  demo@gmail.com ", "abcd efgh ijkl mnop")
        self.assertEqual(user, "demo@gmail.com")
        self.assertEqual(pw, "abcdefghijklmnop")

    def test_validate_gmail_rejects_invalid_inputs(self):
        with self.assertRaises(ValueError):
            configure_gmail.validate_gmail("not-an-email", "abcdefghijklmnop")
        with self.assertRaises(ValueError):
            configure_gmail.validate_gmail("demo@gmail.com", "short")

    def test_upsert_dotenv_preserves_other_keys_and_updates_targets(self):
        with tempfile.TemporaryDirectory() as folder:
            env_file = Path(folder) / ".env"
            env_file.write_text("# comment\nKEEP=1\nMAIL_HOST=\nMAIL_PORT=587\n", encoding="utf-8")
            configure_gmail.upsert_dotenv(env_file, {"MAIL_HOST": "smtp.gmail.com", "NEW_KEY": "ok"})
            parsed = configure_gmail.read_dotenv(env_file)
            self.assertEqual(parsed["KEEP"], "1")
            self.assertEqual(parsed["MAIL_HOST"], "smtp.gmail.com")
            self.assertEqual(parsed["MAIL_PORT"], "587")
            self.assertEqual(parsed["NEW_KEY"], "ok")

    def test_from_env_updates_files_and_syncs_github_without_exposing_password(self):
        with tempfile.TemporaryDirectory() as folder:
            root_env = Path(folder) / ".env"
            fe_env = Path(folder) / "frontend.env"
            root_env.write_text(
                "MAIL_USERNAME=sender@gmail.com\nMAIL_PASSWORD='abcd efgh ijkl mnop'\n",
                encoding="utf-8",
            )
            fe_env.write_text(
                "VITE_LOCAL_MAILBOX_URL=http://localhost:59025\n"
                "VITE_GOOGLE_CLIENT_ID=12345.apps.googleusercontent.com\n",
                encoding="utf-8",
            )
            with mock.patch.object(configure_gmail, "check_auth") as auth, \
                 mock.patch.object(configure_gmail.shutil, "which", return_value="gh"), \
                 mock.patch.object(configure_gmail.subprocess, "run") as run, \
                 mock.patch("sys.argv", [
                     "configure_gmail.py",
                     "--env-file", str(root_env),
                     "--frontend-env", str(fe_env),
                     "--from-env",
                     "--sync-github",
                 ]), \
                 mock.patch("builtins.print"):
                rc = configure_gmail.main()
            self.assertEqual(rc, 0)
            auth.assert_called_once_with("smtp.gmail.com", 587, "sender@gmail.com", "abcdefghijklmnop")
            updated_root = configure_gmail.read_dotenv(root_env)
            updated_fe = configure_gmail.read_dotenv(fe_env)
            self.assertEqual(updated_root["MAIL_HOST"], "smtp.gmail.com")
            self.assertEqual(updated_root["IDENTITY_EMAIL_VERIFICATION_REQUIRED"], "true")
            self.assertEqual(updated_root["IDENTITY_NOTIFICATION_EMAIL_ENABLED"], "true")
            self.assertEqual(updated_root["GOOGLE_CLIENT_ID"], "12345.apps.googleusercontent.com")
            self.assertEqual(updated_fe["VITE_LOCAL_MAILBOX_URL"], "")
            self.assertNotIn("VITE_EMAIL_VERIFICATION_REQUIRED", updated_fe)
            synced_var_names = [c.args[0][3] for c in run.call_args_list if c.args[0][:3] == ["gh", "variable", "set"]]
            self.assertIn("IDENTITY_EMAIL_VERIFICATION_REQUIRED", synced_var_names)
            self.assertNotIn("VITE_EMAIL_VERIFICATION_REQUIRED", synced_var_names)
            secret_call = run.call_args_list[-1]
            self.assertEqual(secret_call.args[0], ["gh", "secret", "set", "MAIL_PASSWORD"])
            self.assertEqual(secret_call.kwargs["input"], "abcdefghijklmnop")


if __name__ == "__main__":
    unittest.main()
