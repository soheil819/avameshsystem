#!/usr/bin/env python3
"""Verify successful native primary skips Python parsing; failure retains reference."""
import os,sys,pathlib,tempfile,subprocess
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tunnelmgr"))
import native_readonly as native
import haproxy_stats as stats
import mesh_version as version
binary=pathlib.Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory() as tmp:
 path=pathlib.Path(tmp)/"haproxy.cfg"
 block=stats.FORWARDS_BEGIN+"\nfrontend tm_fwd_demo\n  bind 192.0.2.1:443\n  default_backend tm_pool_demo\nbackend tm_pool_demo\n  balance source\n  server path1_demo 10.1.1.2:443 check\n"+stats.FORWARDS_END+"\n"
 path.write_text(block+"frontend haproxy_stats\n stats auth demo:fixture-secret\n")
 expected=stats.managed_rules(block)
 with patch.dict(os.environ,{"AVAMESH_GO_READONLY_SHADOW":"1","AVAMESH_GO_TRAFFIC_SHADOW":"1","AVAMESH_GO_NATIVE_PRIMARY":"1"}),patch.object(native,"BINARY",binary),patch.object(native,"_trusted_binary",return_value=True):
  with patch.object(stats,"managed_rules",side_effect=AssertionError("Python parser executed")),patch.object(version,"_key",side_effect=AssertionError("Python version comparison executed")):
   assert stats.read_managed_rules(path)==expected
   assert version.needs_update("epsilon.26","epsilon.26") is False
  assert {"primary:haproxy-inventory","primary:version-compare"}.issubset(native._MATCHED)
  for output in (b'null',b'{"untrusted":true}',b'invalid'):
   with patch.object(native.subprocess,"run",return_value=subprocess.CompletedProcess([],0,stdout=output)):
    assert stats.read_managed_rules(path)==expected
    assert version.needs_update("epsilon.26","epsilon.26") is False
  with patch.object(native.subprocess,"run",side_effect=subprocess.TimeoutExpired("fixture",1)):
   assert stats.read_managed_rules(path)==expected
   assert version.needs_update("epsilon.25","epsilon.26") is True
print("PASS: native primary bypasses reference computation; failure falls back safely")
