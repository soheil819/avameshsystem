#!/usr/bin/env python3
"""Check that Core dependency verification fails closed without touching host services."""
from pathlib import Path
import ast
import re
import shutil
import subprocess
import tempfile
import sys
import unittest

ROOT=Path(__file__).resolve().parents[1]
src=(ROOT/"scripts/install-preview.sh").read_text()
section=src.split("# Verify actual executable readiness",1)[1]
block=section[section.index("if ! /usr/bin/python3"):].split('if [ "$BIRD_WAS_PRESENT"',1)[0]


class CoreInstaller(unittest.TestCase):
    def test_install_ancestors_are_traversable_under_restrictive_umask(self):
        # Reproduce a previously failed install in a private temp directory.
        # Evaluate the actual installer command without requiring root.
        line=next(line for line in src.splitlines()
                  if line.startswith("install -d ") and "/opt/tunnelmgr/tunnelmgr /opt/tunnelmgr/web" in line)
        with tempfile.TemporaryDirectory(prefix="ava-install-mode-") as root:
            app=Path(root)/"app"
            app.mkdir(mode=0o700)
            command=line.replace("-o root -g root ", "").replace("/opt/tunnelmgr",str(app)).replace("/etc/systemd/system",root+"/system")
            result=subprocess.run(["sh","-ec","umask 077; "+command],capture_output=True,text=True)
            self.assertEqual(result.returncode,0,result.stderr)
            for path in (app, app/"vendor", app/"tunnelmgr", app/"web"):
                self.assertEqual(path.stat().st_mode & 0o777,0o755,str(path))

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

    def test_mmd_install_preserves_firewall_and_does_not_run_apt(self):
        installer=(ROOT/"install.sh").read_text()
        # Evaluate the real shell branches with recording stand-ins. No need
        # for root, a network connection, or touching the host firewall.
        setup=installer.split("ipsec_report=$(sh",1)[1]
        setup=("ipsec_report=$(sh"+setup.split("python3 -c ",1)[0]).replace("apt-get","record_apt")
        firewall=installer.split("# A panel-only installation",1)[1]
        firewall=firewall[firewall.index("if ["):].split("\nfi\n",1)[0]+"\nfi\n"
        fake=r'''
sh() { printf '%s\n' "$MODE_REPORT"; }
record_apt() { printf '%s\n' apt-call; }
ufw() {
    case "$1" in
      status) printf '%s\n' ufw-status 'Status: active' ;;
      allow) printf '%s\n' ufw-write >&2 ;;
      *) return 2 ;;
    esac
}
ROOT=/nonexistent
'''
        for report,expect,rc,apt,write in (
            ("AVATUN_IPSEC_MODE=isolated-mmd","0",0,False,False),
            ("AVATUN_IPSEC_PREFLIGHT_OK","1",78,False,False),
            ("AVATUN_IPSEC_PREFLIGHT_OK","0",0,True,True),
        ):
            with self.subTest(report=report,expect=expect):
                result=subprocess.run(["sh","-eu","-c",
                    'MODE_REPORT=$1; AVATUN_INSTALL_EXPECT_ISOLATED=$2;\n'+fake+setup+firewall,
                    "test",report,expect],capture_output=True,text=True)
                self.assertEqual(result.returncode,rc,result.stderr)
                self.assertEqual("apt-call" in result.stdout,apt)
                self.assertEqual("ufw-write" in result.stderr,write)

    def test_staged_mesh_runtime_imports_without_the_source_checkout(self):
        # Stage only Python files named by the installer, not the checkout.
        # This catches new runtime imports missing from the shipping manifest.
        sources=set(re.findall(r'["]\$ROOT/tunnelmgr/([a-z0-9_]+[.]py)["]',src))
        with tempfile.TemporaryDirectory(prefix="ava-shipping-check-") as root:
            staged=Path(root)
            for name in sorted(sources):
                shutil.copyfile(ROOT/"tunnelmgr"/name,staged/name)
            python = """
import importlib
from pathlib import Path
import sys
staged=Path(sys.argv[1]).resolve()
sys.path.insert(0,str(staged))
for name in ("network","profiles","tunnelctl","mesh_wg_cold_boot","mesh_wg_reconcile",
             "panel_delivery","ai_access","panel_assistant","panel_assistant_outbound","panel_assistant_tunnels"):
    module=importlib.import_module(name)
    assert Path(module.__file__).resolve().parent==staged,name
import tunnelctl as panel
panel.BASE=staged/"state"
panel.DB=panel.BASE/"state.sqlite3"
with panel.db() as conn:
    assert conn.execute("SELECT 1 FROM sqlite_master WHERE name='panel_assistant_history'").fetchone()
"""
            result=subprocess.run([sys.executable,"-I","-B","-c",python,str(staged)],
                                  cwd=staged,capture_output=True,text=True,timeout=20)
            self.assertEqual(result.returncode,0,result.stderr)
        expected={p.name for p in (ROOT/"tunnelmgr").glob("mesh_wg_*.py")}
        self.assertFalse(expected-sources,expected-sources)

    def test_literal_web_install_sources_exist(self):
        for line in src.splitlines():
            if line.startswith("install "):
                for rel in re.findall(r'"\$ROOT/(web/[^"*$]+)"(?![*.])',line):
                    self.assertTrue((ROOT/rel).is_file(),rel)

    def test_live_package_check(self):
        if not LIVE:
            self.skipTest("Use --linux-packages on a disposable Linux runner")
        subprocess.run(["sh","-c",block],check=True)


LIVE="--linux-packages" in sys.argv
if LIVE:
    sys.argv.remove("--linux-packages")
if __name__=="__main__":
    unittest.main()
