#!/usr/bin/env python3
"""Root-only integration test; all network mutations are inside fresh namespaces."""
from contextlib import ExitStack
import json
from pathlib import Path
import subprocess
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_wg_underlay import compile_policy, overlay_mtu, verify_underlay


def run(*argv, data=None, check=True):
    return subprocess.run(argv, input=data, capture_output=True, text=True,
                          timeout=15, check=check)


def ns_ip(ns, *argv, check=True):
    return run("ip", "-n", ns, *argv, check=check)


def ns_run(ns, *argv, data=None, check=True):
    return run("ip", "netns", "exec", ns, *argv, data=data, check=check)


def first(ns, *args):
    rows = json.loads(ns_ip(ns, "-json", *args).stdout)
    assert len(rows) == 1, rows
    return rows[0]


def probe(ns, dest, device, check=True):
    return ns_run(ns, "ping", "-4", "-n", "-c", "2", "-W", "1",
                  "-I", device, dest, check=check)


def main():
    key = uuid.uuid4().hex[:8]
    a, b = ("am-" + side + key for side in ("a", "b"))
    va, vb = ("va" + key, "vb" + key)
    with ExitStack() as cleanup:
        for ns in (a, b):
            run("ip", "netns", "add", ns)
            cleanup.callback(run, "ip", "netns", "del", ns, check=False)
            ns_ip(ns, "link", "set", "lo", "up")
        run("ip", "link", "add", va, "netns", a, "type", "veth",
            "peer", "name", vb, "netns", b)
        ends = [(a, va, "192.0.2.1", "192.0.2.2", "10.8.0.1", "10.8.0.2", "10.9.0.1", "10.9.0.2"),
                (b, vb, "192.0.2.2", "192.0.2.1", "10.8.0.2", "10.8.0.1", "10.9.0.2", "10.9.0.1")]
        base = []
        for ns, wire, wan, far, local, peer, *_ in ends:
            ns_ip(ns, "addr", "add", wan + "/24", "dev", wire)
            ns_ip(ns, "link", "set", wire, "up")
            ns_ip(ns, "route", "add", "default", "via", far)
            ns_ip(ns, "link", "add", "base", "type", "ipip", "local", wan, "remote", far)
            ns_ip(ns, "addr", "add", local + "/30", "dev", "base")
            ns_ip(ns, "link", "set", "base", "mtu", "1380", "up")
            base.append(verify_underlay("base", local, peer,
                link=first(ns, "-details", "link", "show", "dev", "base"),
                address=first(ns, "-4", "addr", "show", "dev", "base"),
                route=first(ns, "-4", "route", "get", peer, "from", local)))
        probe(a, "10.8.0.2", "base")
        private = [run("wg", "genkey").stdout.strip() for _ in ends]
        public = [run("wg", "pubkey", data=k + "\n").stdout.strip() for k in private]
        for i, (ns, _, _, _, local, peer, overlay, other) in enumerate(ends):
            policy = compile_policy(base[i], 1)
            for args in policy.install:
                ns_ip(ns, "-4", *args)
            marked = first(ns, "-4", "route", "get", peer, "mark", hex(policy.fwmark))
            assert marked.get("dev") == "base" and marked.get("prefsrc") == local, marked
            ns_ip(ns, "link", "add", "overlay", "type", "wireguard")
            ns_run(ns, "wg", "set", "overlay", "private-key", "/dev/stdin",
                   "listen-port", "52618", "fwmark", hex(policy.fwmark), "peer", public[1-i],
                   "allowed-ips", other + "/32", "endpoint", peer + ":52618", data=private[i] + "\n")
            ns_ip(ns, "addr", "add", overlay + "/32", "dev", "overlay")
            ns_ip(ns, "link", "set", "overlay", "mtu", str(overlay_mtu(*base)), "up")
            ns_ip(ns, "route", "add", other + "/32", "dev", "overlay")
        probe(a, "10.9.0.2", "overlay")
        probe(b, "10.9.0.1", "overlay")
        ns_ip(a, "link", "del", "base")
        policy = compile_policy(base[0], 1)
        assert ns_ip(a, "-4", "route", "get", "10.8.0.2",
                     "mark", hex(policy.fwmark), check=False).returncode
        assert first(a, "-4", "route", "get", "10.8.0.2").get("dev") == va
        assert probe(a, "10.9.0.2", "overlay", check=False).returncode
        print("Mesh UDP overlay: packets crossed the prebuilt base, and could not fall back after failure.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        # Never print command arguments: a future command could include secrets.
        raise SystemExit(error.stderr.strip() or f"Linux integration command exited {error.returncode}") from None
