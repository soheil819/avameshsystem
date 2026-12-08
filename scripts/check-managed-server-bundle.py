#!/usr/bin/env python3
"""Check that the managed-server update packages sources, not Python caches."""
import io
import pathlib
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
from tunnelctl import remote_bundle_files


class ManagedBundleChecks(unittest.TestCase):
    def test_root_only_bytecode_is_not_a_package_input(self):
        with tempfile.TemporaryDirectory() as work:
            folder=pathlib.Path(work)
            expected=['tunnelctl.py','nested/xray_profiles.py','nested/template.json']
            ignored=['__pycache__/xray_profiles.cpython-314.pyc',
                     'nested/__pycache__/skip-even-if-unexpected.txt',
                     'nested/legacy.pyc','nested/legacy.pyo']
            for name in expected+ignored:
                path=folder/name
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_bytes(b'fixture')
                if name in ignored:path.chmod(0)
            target=io.BytesIO()
            with tarfile.open(fileobj=target,mode='w:gz') as archive:
                for path in remote_bundle_files(folder):
                    archive.add(path,arcname=str(path.relative_to(folder)))
            target.seek(0)
            with tarfile.open(fileobj=target,mode='r:gz') as archive:
                self.assertEqual(sorted(expected),sorted(archive.getnames()))


if __name__=='__main__':
    unittest.main()
