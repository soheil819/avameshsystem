#!/usr/bin/env python3
"""Check that the epsilon audit gate works for future tags without GitHub writes."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
CANDIDATE = (ROOT / ".github/workflows/mesh-regression.yml").read_text()
RELEASE = (ROOT / ".github/workflows/release-assets.yml").read_text()


class ReleaseWorkflow(unittest.TestCase):
    def test_new_epsilon_branches_are_not_hardcoded(self):
        self.assertIn("branches: ['release/epsilon.*'", CANDIDATE)
        self.assertIn("startsWith(github.ref_name, 'release/epsilon.')", CANDIDATE)
        self.assertIn("needs: [offline, staged-vm]", CANDIDATE)
        self.assertIn("steps.candidate.outputs.tag", CANDIDATE)
        gate = RELEASE.split("      - name: Verify audited assets before publication\n", 1)[1]
        self.assertTrue(gate.startswith("        if: startsWith(github.ref_name, 'epsilon.')\n"))
        self.assertIn('cmp "$archive" "$RUNNER_TEMP/audited-candidate/avameshsystem-${tag}.tar.gz"', gate)
        self.assertIn('if [[ "$RELEASE_TAG" = epsilon.* ]]; then exit 1; fi', gate)
        self.assertGreater(RELEASE.index("Publish GitHub release"), RELEASE.index("Verify audited assets"))

    def test_download_requires_a_successful_push_run_for_exact_commit(self):
        step = RELEASE.split("      - name: Download the audited candidate", 1)[1]
        step = step.split("\n        run: |\n", 1)[1].split("\n      - name:", 1)[0]
        body = "\n".join(line[10:] for line in step.splitlines())
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            gh = root / "gh"
            gh.write_text("""#!/bin/sh
set -eu
if [ "$1" = api ]; then
    case " $* " in
        *' repos/example/test/actions/workflows/mesh-regression.yml/runs '*' branch=release/epsilon.42 '*' head_sha=fixture-commit '*' event=push '*' status=success '*)
            if [ "$AUDIT_PRESENT" = yes ]; then printf '82\\n'; fi
            exit 0;;
        *) exit 5;;
    esac
fi
[ "$*" = "run download 82 --repo example/test --name epsilon.42-audited-candidate --dir $RUNNER_TEMP/audited-candidate" ]
touch "$RUNNER_TEMP/downloaded"
""")
            gh.chmod(0o755)
            env = dict(os.environ, PATH=f"{root}:{os.environ['PATH']}", GITHUB_REPOSITORY="example/test",
                       GITHUB_REF_NAME="epsilon.42", GITHUB_SHA="fixture-commit", RUNNER_TEMP=tmp)
            missing = subprocess.run(["bash", "-c", body], env=dict(env, AUDIT_PRESENT="no"),
                                     text=True, capture_output=True, timeout=5)
            self.assertNotEqual(missing.returncode, 0)
            self.assertFalse((root / "downloaded").exists())
            valid = subprocess.run(["bash", "-c", body], env=dict(env, AUDIT_PRESENT="yes"),
                                   text=True, capture_output=True, timeout=5)
            self.assertEqual(valid.returncode, 0, valid.stderr)
            self.assertTrue((root / "downloaded").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
