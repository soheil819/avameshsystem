#!/usr/bin/env python3
"""Verify crash recovery, exact address confirmation and concurrent writers."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_wg_address_state import MeshAddressJournal


class Journal(unittest.TestCase):
    def setUp(self):
        self.directory=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.store=MeshAddressJournal(self.directory)
        self.old={"a":"10.10.0.5","b":"10.10.0.6"}
        self.assertIsNone(self.store.read())
        self.store.seed("10.10.0.0/24",self.old,["a","b"])

    def test_restart_recovers_pending_and_requires_exact_observed_addresses(self):
        prepared=self.store.prepare(1,["a","c"])
        reopened=MeshAddressJournal(self.directory)
        self.assertEqual(prepared,reopened.read())
        with self.assertRaisesRegex(ValueError,"Recover the pending"):
            reopened.prepare(2,["b","c"])
        with self.assertRaisesRegex(ValueError,"do not match"):
            reopened.finish(2,self.old,commit=True)
        self.assertEqual(prepared,reopened.read())
        book=prepared["pending"]["book"]
        committed=reopened.finish(2,{"a":book["a"],"c":book["c"]},commit=True)
        self.assertEqual(committed["book"]["b"],self.old["b"])
        self.assertEqual(committed["active"],["a","c"])
        self.assertIsNone(committed["pending"])
        self.assertEqual(reopened.prepare(3,["b","c"])["pending"]["book"],book)

    def test_rollback_keeps_old_active_addresses_and_reserves_candidate_ip(self):
        staged=self.store.prepare(1,["a","c"])
        rolled_back=self.store.finish(2,self.old,commit=False)
        self.assertEqual(rolled_back["active"],["a","b"])
        self.assertEqual(rolled_back["book"],staged["pending"]["book"])
        with self.assertRaisesRegex(ValueError,"revision changed"):
            self.store.prepare(1,["a","c"])

    def test_failure_before_rename_leaves_last_committed_state_readable(self):
        before=self.store.read()
        with patch("mesh_wg_address_state.os.replace",side_effect=OSError("fixture disk error")):
            with self.assertRaises(OSError):
                self.store.prepare(1,["a","c"])
        self.assertEqual(self.store.read(),before)
        self.assertEqual(len(list(self.directory.iterdir())),2)

    def test_one_concurrent_writer_and_no_symlink_following(self):
        def stage(node):
            try:
                return MeshAddressJournal(self.directory).prepare(1,["a",node])
            except ValueError:
                return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            got=list(pool.map(stage,["c","d"]))
        self.assertEqual(sum(row is not None for row in got),1)
        file=self.directory/"mesh-wireguard-addresses.json"
        file.rename(self.directory/"original")
        file.symlink_to(self.directory/"original")
        with self.assertRaises(OSError):
            self.store.read()

if __name__=="__main__":
    unittest.main()
