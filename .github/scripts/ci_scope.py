"""Decide which CI jobs a change needs, and verify their results for ci-gate.

  python .github/scripts/ci_scope.py scope    # changed files vs. the PR base -> GITHUB_OUTPUT
  python .github/scripts/ci_scope.py gate     # NEEDS (toJSON(needs)) -> exit code

Unknown paths run everything: a missing rule must cost time, never coverage.
"""
import json
import os
import subprocess
import sys

JOBS = ('frontend', 'gateway', 'services', 'tooling', 'integration')
ALL = frozenset(JOBS)
BACKEND = frozenset({'gateway', 'services', 'tooling', 'integration'})
NONE = frozenset()

# First match wins.
RULES = (
    ('.github/workflows/ci.yml', ALL),
    ('.github/workflows/p01-services.yml', frozenset({'services'})),
    ('.github/workflows/p02-integration.yml', frozenset({'integration'})),
    ('.github/workflows/p03-tooling.yml', frozenset({'tooling'})),
    ('.github/workflows/deploy-b1.yml', frozenset({'frontend'})),
    ('.github/workflows/b2-', frozenset({'frontend', 'tooling'})),
    ('.github/workflows/publish-ghcr.yml', NONE),
    ('.github/workflows/verify-prod-auth.yml', NONE),
    ('docs/', NONE),
    ('plan/', NONE),
    ('design-system/', NONE),
    ('.agents/', NONE),
    ('.gitignore', NONE),
    ('frontend/', frozenset({'frontend', 'integration'})),
    ('backend/platform/azure/', frozenset({'tooling'})),
    ('backend/platform/api-gateway/', frozenset({'gateway', 'integration'})),
    ('backend/', BACKEND),
    ('docker-compose', frozenset({'tooling', 'integration'})),
    ('.env.example', frozenset({'tooling', 'integration'})),
    ('.env.local.example', frozenset({'tooling', 'integration'})),
)


def jobs_for(path):
    if path.endswith('.md'):
        return NONE
    return next((jobs for prefix, jobs in RULES if path.startswith(prefix)), ALL)


def scope(paths):
    needed = set().union(*(jobs_for(path) for path in paths))
    return {job: job in needed for job in JOBS}


def changed_files():
    # HEAD is the PR merge commit, so its first parent is the exact base being merged into.
    output = subprocess.check_output(
        ['git', 'diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD'])
    return [path for path in output.decode('utf-8').split('\0') if path]


def gate_errors(expected, results):
    """A needed job must succeed; only a job that is out of scope may be skipped."""
    errors = []
    if results.get('changes') != 'success':
        errors.append(f"changes: {results.get('changes')}")
    for job in JOBS:
        wanted = {'true': 'success', 'false': 'skipped'}.get(expected.get(job))
        if wanted is None or results.get(job) != wanted:
            errors.append(f'{job}: expected {wanted}, got {results.get(job)}')
    return errors


def main():
    if sys.argv[1:] == ['scope']:
        if os.environ['GITHUB_EVENT_NAME'] == 'pull_request':
            paths = changed_files()
            print('Changed files:', *paths, sep='\n  ')
            needed = scope(paths)
        else:
            needed = {job: True for job in JOBS}
        lines = [f'{job}={str(value).lower()}' for job, value in needed.items()]
        print(*lines, sep='\n')
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
            out.write('\n'.join(lines) + '\n')
        return 0
    if sys.argv[1:] == ['gate']:
        needs = json.loads(os.environ['NEEDS'])
        results = {job: value['result'] for job, value in needs.items()}
        errors = gate_errors(needs['changes'].get('outputs', {}), results)
        print(*(f'{job}: {result}' for job, result in results.items()), sep='\n')
        for error in errors:
            print(f'::error::{error}')
        return int(bool(errors))
    raise SystemExit(__doc__)


if __name__ == '__main__':
    raise SystemExit(main())
