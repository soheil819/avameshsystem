#!/usr/bin/env python3
"""Check remote Mesh manager version selection."""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_version import needs_update


class MeshVersionChecks(unittest.TestCase):
    def test_installs_older_or_unknown_managers(self):
        self.assertTrue(needs_update("beta.20", "beta.23"))
        self.assertTrue(needs_update(None, "beta.23"))
        self.assertTrue(needs_update("not-a-version", "beta.23"))

    def test_skips_equal_or_newer_managers(self):
        self.assertFalse(needs_update("beta.23", "beta.23"))
        self.assertFalse(needs_update("beta.24", "beta.23"))

    def test_follows_project_phase_order(self):
        self.assertTrue(needs_update("alpha.99", "beta.01"))
        self.assertTrue(needs_update("2.0.0", "beta.23"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
