import unittest
from datetime import datetime
from b2_schedule import desired_minimum, VIETNAM


class ScheduleTests(unittest.TestCase):
    def test_boundaries(self):
        for hour, minute, expected in [(7, 52, 0), (7, 53, 1), (8, 0, 1), (15, 59, 1), (16, 0, 0), (23, 0, 0)]:
            with self.subTest(hour=hour, minute=minute):
                self.assertEqual(desired_minimum("true", "2026-12-30", "16", now=datetime(2026, 12, 23, hour, minute, tzinfo=VIETNAM)), expected)

    def test_invalid_and_expired_fail_closed(self):
        now = datetime(2026, 12, 23, 10, tzinfo=VIETNAM)
        for enabled, until, end, mode in [("false", "2026-12-30", "16", "reconcile"), ("true", "bad", "16", "reconcile"), ("true", "2026-12-23", "16", "reconcile"), ("true", "2027-12-30", "16", "reconcile"), ("true", "2026-12-30", "24", "reconcile"), ("true", "2026-12-30", "16", "off")]:
            with self.subTest(until=until, end=end, mode=mode):
                self.assertEqual(desired_minimum(enabled, until, end, mode, now), 0)

    def test_utc_conversion(self):
        from datetime import timezone
        self.assertEqual(desired_minimum("true", "2026-12-30", "16", now=datetime(2026, 12, 23, 3, tzinfo=timezone.utc)), 1)


if __name__ == "__main__":
    unittest.main()
