# CI dependencies and review

The [Actions runs](https://github.com/openix-platform/OpenIX/actions) report individual checks. The [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/openix-platform/OpenIX) separately measures supply-chain practices. Use the commit ID and date when reporting either result.

## Updating dependencies

Use Python 3.12 and review direct requirements before updating transitive packages. The Linux locks were generated with uv 0.13.10. Run these commands from the repository root in Bash.

```bash
set -euo pipefail
for src in backend/requirements.txt .github/requirements/{audit,semgrep,tests}.in; do
  uv pip compile --no-header --python-version 3.12 --python-platform x86_64-manylinux_2_34 \
    --no-build --generate-hashes --no-annotate --index-url https://pypi.org/simple \
    --no-config "$src" -o "${src%.*}.lock"
done
python -m pip install --require-hashes --only-binary=:all: -r .github/requirements/tests.lock
python -m pip check
python scripts/check_dependency_locks.py
python -W error -m compileall -q backend
python scripts/check_i18n_completeness.py
python -m pytest -q tests/test_commerce_full_suite.py
```

Use a fresh virtual environment. For a transitive update, pass `--upgrade-package NAME` to the affected compile commands. Keep the runtime and test versions aligned. Commit the inputs and refreshed locks together, including changes proposed by dependency bots. A changed input without its matching lock can leave a build on the previous dependency.

Regenerate the frontend lock after an intentional dependency change using `npm install --package-lock-only --ignore-scripts` in a clean `frontend/` directory with no existing `node_modules`. Review the registry URLs and integrity fields. Run `npm ci` and `npm run build` before submitting. Verify a Linux Docker build and both supported container launch paths on a clean host before release.

For an action update, compare the release tag with the commit in the upstream repository. Use the underlying commit for annotated tags. Keep the release label in the adjacent comment. For a base image update, verify the registry index digest for each tag. The Gitleaks archive must match the upstream release checksum. An unavailable release or mismatched checksum stops installation.

## Review and release

- Require independent review for changes to workflows, the installer, locks and the Dockerfile. Configure the repository ruleset to require passing CI and CodeQL checks, dismiss stale approvals, and prevent force pushes to the default branch. Confirm the settings with a maintainer.
- Keep checkout credentials disabled. Only the job that uploads a report needs permission to write security events. The Scorecard publication job also uses an OIDC token.
- Record the reviewed commit and the results of a container build, integration tests and the configured security workflows. Investigate skipped or failed uploads. The Gitleaks check covers the checked-out tree. Review the date and scope of each report.
- For an actual release, publish signed artifacts and provenance, and verify them before announcing the release. Track independent review, contribution history and the OpenSSF Best Practices application separately. Repository age and past reviews cannot be changed by a patch.
