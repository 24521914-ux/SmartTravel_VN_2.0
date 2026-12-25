"""Run: python -m unittest discover -s .github/scripts -p "test_*.py" """
import unittest

from ci_scope import JOBS, gate_errors, scope


def needed(*paths):
    return {job for job, value in scope(paths).items() if value}


class ScopeTests(unittest.TestCase):
    def test_frontend_only_skips_backend_jobs(self):
        self.assertEqual(needed('frontend/src/features/account/AccountPanel.tsx', 'progress_fe.md'),
                         {'frontend', 'integration'})

    def test_backend_runs_every_backend_job(self):
        for path in ('backend/services/trip-service/pom.xml', 'backend/contracts/events/x.json',
                     'backend/infra/p01.py', 'backend/mvnw', 'backend/platform/validate_contracts.py'):
            self.assertEqual(needed(path), {'gateway', 'services', 'tooling', 'integration'}, path)

    def test_gateway_and_operations_are_narrow(self):
        self.assertEqual(needed('backend/platform/api-gateway/pom.xml'), {'gateway', 'integration'})
        self.assertEqual(needed('backend/platform/azure/b2_schedule.py'), {'tooling'})
        self.assertEqual(needed('docker-compose.yml'), {'tooling', 'integration'})

    def test_documents_need_nothing(self):
        self.assertEqual(needed('progress_be.md', 'plan/README.md', 'docs/a.png', 'backend/infra/README.md'), set())

    def test_scopes_add_up(self):
        self.assertEqual(needed('frontend/package.json', 'backend/mvnw'), set(JOBS))

    def test_unknown_and_ci_paths_run_everything(self):
        for path in ('new-folder/tool.sh', '.github/workflows/ci.yml', '.github/scripts/ci_scope.py',
                     '.github/workflows/new.yml'):
            self.assertEqual(needed(path), set(JOBS), path)


class GateTests(unittest.TestCase):
    expected = {'frontend': 'true', 'integration': 'true',
                'gateway': 'false', 'services': 'false', 'tooling': 'false'}
    passing = {'changes': 'success', 'frontend': 'success', 'integration': 'success',
               'gateway': 'skipped', 'services': 'skipped', 'tooling': 'skipped'}

    def test_out_of_scope_jobs_may_be_skipped(self):
        self.assertEqual(gate_errors(self.expected, self.passing), [])

    def test_needed_job_must_succeed(self):
        for result in ('failure', 'cancelled', 'skipped'):
            self.assertTrue(gate_errors(self.expected, {**self.passing, 'integration': result}), result)

    def test_missing_scope_or_failed_detection_blocks(self):
        self.assertTrue(gate_errors({}, {**self.passing, 'changes': 'failure'}))
        self.assertTrue(gate_errors({}, self.passing))


if __name__ == '__main__':
    unittest.main()
