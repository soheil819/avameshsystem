#!/usr/bin/env python3
"""Check that Core dependency verification fails closed without touching host services."""
from pathlib import Path
import ast
import subprocess
import sys
import unittest

ROOT=Path(__file__).resolve().parents[1]
src=(ROOT/"scripts/install-preview.sh").read_text()
section=src.split("# Verify actual executable readiness",1)[1]
block=section[section.index("if ! /usr/bin/python3"):].split('if [ "$BIRD_WAS_PRESENT"',1)[0]


class CoreInstaller(unittest.TestCase):
    def test_planner_includes_ping_and_core_proof_stays_in_system_mode(self):
        tree=ast.parse((ROOT/"tunnelmgr/tunnelctl.py").read_text())
        obj=next(node for node in tree.body if isinstance(node,ast.Assign)
                 and any(isinstance(t,ast.Name) and t.id=="SLAVE_SYNC_PACKAGES" for t in node.targets))
        self.assertIn("iputils-ping",ast.literal_eval(obj.value))
        start=src.index('if [ "$ipsec_mode" = system ]; then')
        end=src.index("fi # end of system dependency and service provisioning")
        self.assertIn(block,src[start:end])
        self.assertIn('PACKAGES="$PACKAGES iputils-ping"',src[start:end])

    def test_broken_bird_does_not_pass_core_readiness(self):
        fake=block.replace('/usr/bin/python3','true').replace('/usr/bin/wg','true').replace('/usr/bin/ping','true')
        fake=fake.replace('/usr/sbin/birdc','/bin/sh').replace('/usr/sbin/bird -p -c /dev/stdin','false')
        result=subprocess.run(["sh","-c",fake],capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("BIRD 2 could not parse",result.stderr)

    def test_live_package_check(self):
        if not LIVE:
            self.skipTest("Use --linux-packages on a disposable Linux runner")
        subprocess.run(["sh","-c",block],check=True)


LIVE="--linux-packages" in sys.argv
if LIVE:
    sys.argv.remove("--linux-packages")
if __name__=="__main__":
    unittest.main()
