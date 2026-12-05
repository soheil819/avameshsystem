#!/usr/bin/env python3
"""Focused tests for selecting the published GitHub update."""
import importlib.util
import json
import pathlib
import unittest
from unittest.mock import patch

MODULE_PATH = pathlib.Path(__file__).with_name('github-update.py')
SPEC = importlib.util.spec_from_file_location('github_update', MODULE_PATH)
github_update = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(github_update)


class RemoteReleaseTests(unittest.TestCase):
    def test_selects_published_release_tag_when_main_is_behind(self):
        commit = '2c2d1736d5be5f298c360a19f193d02d94f33577'
        responses = [
            {'tag_name': 'delta.03', 'draft': False, 'prerelease': False},
            {'object': {'type': 'commit', 'sha': commit}},
        ]
        with patch.object(github_update, 'request', side_effect=[json.dumps(x).encode() for x in responses]) as request:
            self.assertEqual(github_update.remote_release(), (commit, 'delta.03'))
        self.assertIn('/releases/latest', request.call_args_list[0].args[0])

    def test_rejects_unsupported_release_tag(self):
        with patch.object(github_update, 'request', return_value=json.dumps({'tag_name': 'delta.next'}).encode()):
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                github_update.remote_release()

    def test_delta_versions_compare_in_release_order(self):
        self.assertLess(github_update.version_tuple('delta.02'), github_update.version_tuple('delta.03'))


if __name__ == '__main__':
    unittest.main()
