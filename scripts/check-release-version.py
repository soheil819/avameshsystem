#!/usr/bin/env python3
"""Validate that a release tag and the runtime panel version are identical."""
from __future__ import annotations

import pathlib
import re
import sys


VERSION_RE = re.compile(r"^[a-z]+\.\d{2}$")
APP_VERSION_RE = re.compile(r'^APP_VERSION\s*=\s*[\"\']([^\"\']+)[\"\']', re.M)
CHANGELOG_RE = re.compile(r"^##\s+([^\s]+)(?:\s|$)", re.M)


def main(argv: list[str]) -> int:
    if len(argv) != 2 or not VERSION_RE.fullmatch(argv[1]):
        raise SystemExit("usage: check-release-version.py <tag like delta.05>")

    root = pathlib.Path(__file__).resolve().parents[1]
    tag = argv[1]
    source = (root / "tunnelmgr" / "tunnelctl.py").read_text(encoding="utf-8")
    match = APP_VERSION_RE.search(source)
    if not match:
        raise SystemExit("APP_VERSION is missing from tunnelmgr/tunnelctl.py")
    runtime_version = match.group(1)
    if runtime_version != tag:
        raise SystemExit(
            f"release tag {tag!r} does not match runtime APP_VERSION {runtime_version!r}"
        )

    changelog = (root / "CHANGELOG.md").read_text(encoding="utf-8")
    if tag not in CHANGELOG_RE.findall(changelog):
        raise SystemExit(f"CHANGELOG.md has no top-level entry for {tag}")
    print(f"Release {tag} matches runtime APP_VERSION and CHANGELOG.md.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
