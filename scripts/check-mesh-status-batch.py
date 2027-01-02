#!/usr/bin/env python3
"""Status retry does not weaken the existing strict Apply verifier."""
import sys,unittest,subprocess
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import tunnelctl as p

class Retry(unittest.TestCase):
 def run_checks(self, replies):
  with patch.object(p,"mesh_wg_verify_host",side_effect=replies) as probe,patch.object(p.time,"sleep"):
   result=p.mesh_wg_verify_status_host([{"fixture":True}])
   return result,probe.call_count
 def test_transient_loss(self):
  self.assertEqual(self.run_checks([{"ok":False},{"ok":True}]),({"ok":True,"results":[True]},2))
 def test_actual_fail(self):
  self.assertEqual(self.run_checks([{"ok":False}]*3),({"ok":True,"results":[False]},3))
 def test_unknown_not_down(self):
  self.assertEqual(self.run_checks([{"ok":False},subprocess.TimeoutExpired("ping",1),{"ok":False}]),({"ok":True,"results":[None]},3))
 def test_healthy_once(self):
  self.assertEqual(self.run_checks([{"ok":True}]),({"ok":True,"results":[True]},1))

if __name__=="__main__":unittest.main(verbosity=2)
