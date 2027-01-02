#!/usr/bin/env python3
"""Check exact, fail-closed retirement and rollback-copy durability."""
import json
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_retirement as retirement


class Retirement(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.folder=self.root/"network"
        self.folder.mkdir()
        self.id="rmesh-ipsec-link-fixture"
        self.path=self.folder/(self.id+".json")
        self.config={"kind":"ipsec-xfrm","interface":"ipsecab","if_id":171,"psk":"fixture"}
        for path,body in ((self.path,self.config),
                (self.folder/"rmesh-wg-route-address.json",{}),
                (self.folder/"rmesh-wg-route-select.json",{})):
            path.write_text(json.dumps(body)+"\n")
            path.chmod(0o600)
        self.enterContext(patch.object(retirement,"require_lab_opt_in"))
        self.enterContext(patch.object(retirement,"_LOCK",self.root/"lock"))

    def test_only_exact_cold_record_archived_after_forwarding(self):
        raw=self.path.read_bytes()
        with patch.object(retirement,"verify_live_generation",return_value=True) as ready, \
             patch.object(retirement,"is_cold",return_value=True) as cold:
            result=retirement.retire(self.path,self.id,self.config)
        self.assertEqual(result,{"ok":True,"retired":True,"rollback_saved":True})
        self.assertEqual((ready.call_count,cold.call_count),(2,2))
        self.assertFalse(self.path.exists())
        copy,=list((self.root/"mesh-wireguard-retired").glob("*.json"))
        self.assertEqual(copy.read_bytes(),raw)
        self.assertEqual(copy.stat().st_mode&0o077,0)

    def test_no_retire_on_failed_new_path_or_reactivated_legacy(self):
        for ready,cold in (([False],[True]),([True],[False]),([True,False],[True,True]),
                           ([True],[True,False])):
            with self.subTest(ready=ready,cold=cold), \
                 patch.object(retirement,"verify_live_generation",side_effect=ready), \
                 patch.object(retirement,"is_cold",side_effect=cold),self.assertRaises(ValueError):
                retirement.retire(self.path,self.id,self.config)
            self.assertTrue(self.path.is_file())

    def test_does_not_read_or_archive_a_foreign_file(self):
        with patch.object(retirement,"_read") as read:
            with self.assertRaisesRegex(ValueError,"exact legacy"):
                retirement.retire(self.path,"ordinary-wireguard",self.config)
            read.assert_not_called()
        with patch.object(retirement,"verify_live_generation",return_value=True), \
             patch.object(retirement,"is_cold",return_value=True), \
             patch.object(retirement,"_archive",side_effect=OSError("test I/O failure")):
            with self.assertRaises(OSError):
                retirement.retire(self.path,self.id,self.config)
        self.assertTrue(self.path.is_file())


if __name__=="__main__":
    unittest.main()
