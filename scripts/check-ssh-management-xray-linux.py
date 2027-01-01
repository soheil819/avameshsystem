#!/usr/bin/env python3
"""Validate the new synthetic profiles with the project's pinned Linux Xray.

No listener, proxy handshake or live network destination is exercised.
The executable is fetched and verified by the existing pinned installer and
lives only in this test's temporary directory.
"""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tunnelmgr'))
import xray_profiles as xray

spec=importlib.util.spec_from_file_location('fixture_xray_installer',ROOT/'scripts/install-xray-core.py')
installer=importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)
with tempfile.TemporaryDirectory(prefix='avamesh-xray-config-') as name:
    directory=Path(name)
    installer.DEST=directory/'xray'
    print(installer.install())
    node={'id':'fixture','host':'192.0.2.10'}
    profiles=[xray.parse_management_link('sock','socks5://fixture:synthetic@10.0.0.9:1080',node),
              xray.parse_management_link('secure','https://fixture:synthetic@proxy.example:443',node)]
    for i,profile in enumerate(profiles):profile['socks_port']=23000+i
    config=directory/'synthetic.json'
    config.write_text(json.dumps(xray.build_config(profiles,['sock','secure'])))
    subprocess.run([str(installer.DEST),'run','-test','-config',str(config)],check=True,timeout=30)
    print('Pinned Linux Xray accepted both management-only profiles.')
