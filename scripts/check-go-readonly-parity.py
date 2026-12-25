#!/usr/bin/env python3
"""Exercise the actual Python entry points with a local fixture-only Go binary."""
import itertools
import ipaddress
import json
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
import haproxy_stats as stats
import mesh_version as version
import native_readonly as native

binary = Path(sys.argv[1]).resolve()
rng = random.Random(26)
count = 0


def call(operation, *, data="", args=()):
    completed = subprocess.run([str(binary), operation, *args], input=data.encode(),
                               capture_output=True, timeout=2)
    if completed.returncode:
        return None, False
    return json.loads(completed.stdout), True


versions = ["", "invalid", "epsilon.01", "epsilon.25", "epsilon.26", "epsilon.27",
            "alpha.99", "beta.01", "zeta.01", "omega.99", "1.2.3", "1.2.3.0",
            "99999999999999999999999999999.0.0", "1.2", "epsilon.2", "EPSILON.26"]
for installed, target in itertools.product(versions, repeat=2):
    try:
        expected = version.needs_update(installed, target)
        valid = True
    except ValueError:
        expected, valid = None, False
    actual, accepted = call("version-compare", args=(installed, target))
    assert (actual, accepted) == (expected, valid), (installed, target, actual, expected)
    count += 1

algorithms = ["roundrobin", "leastconn", "source", "consistent", "random", "first"]
def rule(name, algo, ip, backend):
    return (
        f"frontend tm_fwd_{name}\n    bind {ip}:443\n    default_backend tm_pool_{name}\n"
        f"backend tm_pool_{name}\n    balance {'source' if algo=='consistent' else algo}\n"
        + ("    hash-type consistent\n" if algo == "consistent" else "")
        + f"    server path1_mesh_a {backend}:8443 check backup\n"
        + "    server path2_b 10.1.1.1:8080 check\n"
    )

def managed(body):
    return stats.FORWARDS_BEGIN+"\n"+body+stats.FORWARDS_END+"\n"

fixtures = ["", "frontend unmanaged\n  bind 127.0.0.1:80\n",
            stats.FORWARDS_BEGIN, stats.FORWARDS_END,
            managed("frontend tm_fwd_a\n    bind\n"),
            managed("unexpected tm_pool_a\n"), managed("frontend tm_fwd_a\n"),
            managed("")+stats.FORWARDS_END,
            managed(rule("bad", "source", "0.0.0.0", "not-an-address")),
            managed(rule("dup", "source", "0.0.0.0", "127.0.0.1")*2)]
for i in range(75):
    body = "".join(rule(f"r{j}-{i}", rng.choice(algorithms),
                        rng.choice(["0.0.0.0", "[2001:db8::1]", "[::ffff:192.0.2.1]"]),
                        rng.choice(["10.2.3.4", "[fd00::2]"]))
                   for j in range(1, rng.randint(2, 8)))
    fixtures.append(managed("defaults\n    mode tcp\n"+body))
    fixtures.append("global\n  daemon\n"+managed(body)+"# ignored outside section\n")

for text in fixtures:
    try:
        expected, valid = stats.managed_rules(text), True
    except (ValueError, KeyError, IndexError, TypeError):
        expected, valid = None, False
    actual, accepted = call("haproxy-inventory", data=text)
    def canonical_rules(items):
        if items is None:return None
        return [{**r,'listen_ip':ipaddress.ip_address(r['listen_ip']),
                 'backends':[{**b,'address':ipaddress.ip_address(b['address'])} for b in r['backends']]} for r in items]
    assert accepted==valid and canonical_rules(actual)==canonical_rules(expected), (text,actual,expected)
    count += 1

# Test actual entry points, default off and both fallback cases. Assert only the
# managed block is transmitted; the unrelated stats password never leaves Python.
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp)/"haproxy.cfg"
    block = managed(rule("demo", "consistent", "[2001:db8::1]", "[fd00::2]"))
    path.write_text(block+"frontend haproxy_stats\n    stats auth demo:fixture-secret\n")
    expected = stats.managed_rules(block)
    with patch.dict(os.environ, {"AVAMESH_GO_READONLY_SHADOW": "0"}), \
         patch.object(native.subprocess, "run") as process:
        assert stats.read_managed_rules(path) == expected
        assert version.needs_update("epsilon.26", "epsilon.26") is False
        process.assert_not_called()
    original_run = subprocess.run
    with patch.dict(os.environ, {"AVAMESH_GO_READONLY_SHADOW": "1"}), \
         patch.object(native, "BINARY", binary), \
         patch.object(native, "_trusted_binary", return_value=True), \
         patch.object(native.subprocess, "run", wraps=original_run) as process:
        assert stats.read_managed_rules(path) == expected
        assert b"fixture-secret" not in process.call_args.kwargs["input"]
        assert process.call_args.args[0][1] == "haproxy-inventory"
        assert version.needs_update("epsilon.26", "epsilon.26") is False
        assert process.call_args.args[0][1] == "version-compare"
        assert process.call_count == 2
    for failure in ("mismatch", "timeout"):
        with patch.dict(os.environ, {"AVAMESH_GO_READONLY_SHADOW": "1"}), \
             patch.object(native, "_trusted_binary", return_value=True), \
             patch.object(native.subprocess, "run") as process:
            if failure == "mismatch":
                process.return_value = subprocess.CompletedProcess([], 0, stdout=b"[]")
            else:
                process.side_effect = subprocess.TimeoutExpired("fixture", 1)
            assert stats.read_managed_rules(path) == expected
            assert version.needs_update("epsilon.26", "epsilon.26") is False
    with patch.dict(os.environ, {"AVAMESH_GO_READONLY_SHADOW": "1"}), \
         patch.object(native, "_trusted_binary", return_value=False), \
         patch.object(native.subprocess, "run") as process:
        assert stats.read_managed_rules(path) == expected
        assert version.needs_update("epsilon.26", "epsilon.26") is False
        process.assert_not_called()

print(f"PASS: {count} Python/Go parity cases; entry points, redaction, default-off, untrusted binary, timeout and mismatch fallback.")
