"""Linux release smoke: replay the panel's bundle and import from installed files."""
import io
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"tunnelmgr"))
import tunnelctl as app
if len(sys.argv) != 2 or sys.argv[1] != "--private-mount-namespace":
    raise SystemExit("Run only in a dedicated mount namespace with scratch /opt/tunnelmgr and /etc/avamesh-backpack mounted.")
run = subprocess.run
mounts = {l.split()[4] for l in Path("/proc/self/mountinfo").read_text().splitlines()}
dest = Path("/opt/tunnelmgr")
assert str(dest) in mounts and "/etc/avamesh-backpack" in mounts
assert not any(dest.iterdir()), "test needs an empty scratch installation"
with tempfile.TemporaryDirectory() as temp:
    def replay(argv, *,input,capture_output,timeout):
        assert "update-release.sh" in argv[-1] and "install-preview.sh" in argv[-1]
        stage = Path(temp)
        with tarfile.open(fileobj=io.BytesIO(input),mode="r:gz") as archive:
            archive.extractall(stage,filter='data')
        preview=stage/"scripts/install-preview.sh"
        assert preview.is_file()
        # Run the exact BackPack install and Python copy commands used by the
        # slave installer. Unrelated package, network and service steps are not run.
        install_lines=[line for line in preview.read_text().splitlines()
                       if line.startswith("install -o root -g root -m 0644")
                       and '"$ROOT/tunnelmgr/backpack_catalog.py"' in line
                       or line == 'sh "$ROOT/scripts/install-backpack.sh" install']
        assert len(install_lines)==2
        helper=str(stage/"scripts/install-backpack.sh")
        module=stage/"tunnelmgr/backpack_manager.py"
        missing=module.with_suffix(".missing")
        module.rename(missing)
        check=run(["sh",helper,"verify"],capture_output=True)
        assert check.returncode and b"backpack_manager.py" in check.stderr
        missing.rename(module)
        manifest=stage/"vendor/backpack/SHA256SUMS"
        original=manifest.read_bytes()
        manifest.write_bytes(b"0"*64+original[64:])
        check=run(["sh",helper,"verify"],capture_output=True)
        assert check.returncode and b"checksum" in check.stderr
        manifest.write_bytes(original)
        run(["sh",helper,"probe"],check=True)
        (dest/"tunnelmgr").mkdir(parents=True)
        for f in (stage/"tunnelmgr").glob("*.py"):
            if not f.name.startswith("backpack_"):
                (dest/"tunnelmgr"/f.name).write_bytes(f.read_bytes())
        run(["sh","-ec",'umask 077; ROOT=$1\n'+"\n".join(install_lines),"smoke",str(stage)],check=True)
        # These are the files the unprivileged panel must be able to bundle.
        for f in (dest/"vendor/backpack").rglob("*"):
            required = 0o005 if f.is_dir() else 0o004
            assert f.stat().st_mode & required == required, f"panel cannot read {f}"
        env=dict(os.environ,PYTHONPATH=str(dest/"tunnelmgr"),PYTHONDONTWRITEBYTECODE="1")
        run(["/usr/bin/python3","-c","import pango_manager, privd, backpack_manager as b; b.core_check(); [b.owned_binary(b.helper_binary('native',m)) for m in ['client','server']]; b.owned_binary(b.helper_binary('xhttp','server')); print('Installed BackPack import and runtime: OK')"],env=env,check=True)
        return SimpleNamespace(returncode=0,stdout=b"Isolated staged installer smoke passed",stderr=b"")
    with patch.object(app,"remote_ipsec_preflight",return_value={"ok":True,"mode":"system"}), patch.object(app,"privileged",return_value={"ok":True,"config":{}}), patch.object(app,"slave_package_lock",return_value={}), patch.object(app,"ssh_argv",return_value=["mock-ssh"]), patch.object(app,"server_remote",return_value={"app_version":app.APP_VERSION}), patch.object(app.subprocess,"run",side_effect=replay):
        assert app.install_remote({})["app_version"] == app.APP_VERSION
print("Core-to-slave bundle, missing-file and bad-checksum rejection, installed imports and executable probes passed.")
