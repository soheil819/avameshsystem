#!/usr/bin/env python3
"""Check that displayed panel versions and the updater use runtime APP_VERSION."""
from __future__ import annotations

import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class VersionConsistency(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.backend = (ROOT / "tunnelmgr/tunnelctl.py").read_text(encoding="utf-8")
        cls.html = (ROOT / "web/index.html").read_text(encoding="utf-8")
        cls.ui = (ROOT / "web/src/panel/app.ts").read_text(encoding="utf-8")
        cls.updater = (ROOT / "scripts/github-update.py").read_text(encoding="utf-8")
        cls.changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")

    def test_changelog_heading_matches_runtime_release_version(self) -> None:
        runtime = re.search(r'^APP_VERSION\s*=\s*["\']([^"\']+)["\']', self.backend, re.M)
        heading = re.search(r'^##\s+([^\s]+)', self.changelog, re.M)
        self.assertIsNotNone(runtime)
        self.assertIsNotNone(heading)
        self.assertEqual(runtime.group(1), heading.group(1))

    def test_backend_has_one_runtime_version_and_public_manifest_route(self) -> None:
        self.assertEqual(len(re.findall(r'^APP_VERSION\s*=', self.backend, re.M)), 1)
        route = self.backend.index('if route=="/api/v1/version"')
        auth = self.backend.index("role=self.role()", route)
        self.assertLess(route, auth, "version endpoint must work on the login screen")
        self.assertIn('{"version":APP_VERSION}', self.backend[route:auth])

    def test_all_panel_surfaces_are_populated_from_runtime_manifest(self) -> None:
        self.assertEqual(len(re.findall(r'class="[^"]*\bapp-version\b[^"]*"', self.html)), 3)
        self.assertIn("avameshsystem</title>", self.html)
        title = re.search(r"<title>.*?</title>", self.html)
        self.assertIsNotNone(title)
        self.assertNotRegex(title.group(0), r"(?:alpha|beta|gamma|delta|epsilon)\.\d{2}")
        self.assertIn("api<{version?:unknown}>('/api/v1/version')", self.ui)
        self.assertIn("document.title=`avameshsystem · ${runtimePanelVersion}`", self.ui)
        self.assertIn("badge.textContent=runtimePanelVersion", self.ui)
        self.assertIn("let runtimePanelVersion='—'", self.ui)

    def test_update_checker_reads_the_same_runtime_source(self) -> None:
        self.assertIn("INSTALLED_APP = pathlib.Path('/opt/tunnelmgr/tunnelmgr/tunnelctl.py')", self.updater)
        self.assertIn("source = INSTALLED_APP.read_text()", self.updater)
        self.assertIn("VERSION_RE.search(source)", self.updater)
        self.assertIn("APP_VERSION", self.updater)


if __name__ == "__main__":
    unittest.main(verbosity=2)
