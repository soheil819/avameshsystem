#!/usr/bin/env python3
"""Root-only integration test; all network mutations are inside fresh namespaces."""
from contextlib import ExitStack
from dataclasses import asdict
from unittest.mock import patch
import json
import os
import tempfile
import time
from pathlib import Path
import subprocess
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_wg_underlay import compile_policy, verify_underlay
from mesh_wg_link import activate, deactivate
import mesh_wg_profile
import network
from mesh_bgp import render_bird_config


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



def wait_for(predicate, explain):
    deadline=time.monotonic()+35
    while time.monotonic()<deadline:
        if predicate():
            return
        time.sleep(0.25)
    raise RuntimeError(explain)


def stop_bird(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(5)


def verify_bgp(cleanup, ends, labels, root):
    a,b=(end[0] for end in ends)
    ips=("10.10.0.1","10.10.0.2")
    asns=(4200000001,4200000002)
    bird=os.environ.get("AVAMESH_TEST_BIRD","/usr/sbin/bird")
    sockets=[]
    for i, (ns,*_,local,peer) in enumerate(ends):
        path, sock, pid=(str(root/f"{i}.{suffix}") for suffix in ("conf","ctl","pid"))
        sockets.append(sock)
        cfg=render_bird_config(asns[i],ips[i],["10.10.0.0/16"],
                              [{"asn":asns[1-i],"local_ip":local,"peer_ip":peer,"interface":labels[i]}])
        Path(path).write_text(cfg)
        ns_ip(ns,"-4","addr","add",ips[i]+"/32","dev","lo")
        ns_ip(ns,"-4","route","replace",ips[i]+"/32","dev","lo","proto","static","scope","host")
        ns_run(ns,bird,"-p","-c",path)
        proc=subprocess.Popen(["ip","netns","exec",ns,bird,"-f","-c",path,"-s",sock,"-P",pid],
                              stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        cleanup.callback(stop_bird,proc)

    def has_route(ns, dest, device):
        hits=json.loads(ns_ip(ns,"-4","-json","route","show","proto","bird").stdout)
        return any(row.get("dst") in (dest,dest+"/32") and row.get("dev")==device for row in hits)

    wait_for(lambda: has_route(a,ips[1],labels[0]) and has_route(b,ips[0],labels[1]),
             "BIRD did not install the expected Mesh host routes")
    birdc=str(Path(bird).with_name("birdc"))
    for i,(ns,*_) in enumerate(ends):
        sessions=ns_run(ns,birdc,"-s",sockets[i],"show","bfd","sessions").stdout
        if not any(row.split() and row.split()[0]==ends[i][-1] and "up" in row.lower().split()
                   for row in sessions.splitlines()):
            raise RuntimeError("The WireGuard link did not negotiate BFD")
    probe(a,ips[1],ips[0])
    probe(b,ips[0],ips[1])
    return lambda: wait_for(lambda: not has_route(a,ips[1],labels[0])
                                    and not has_route(b,ips[0],labels[1]),
                            "Failed base link was not withdrawn by BFD")

def main():
    key = uuid.uuid4().hex[:8]
    a, b = ("am-" + side + key for side in ("a", "b"))
    va, vb = ("va" + key, "vb" + key)
    with ExitStack() as cleanup:
        root=Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="avabird-")))
        for ns in (a, b):
            run("ip", "netns", "add", ns)
            cleanup.callback(run, "ip", "netns", "del", ns, check=False)
            ns_ip(ns, "link", "set", "lo", "up")
        run("ip", "link", "add", va, "netns", a, "type", "veth",
            "peer", "name", vb, "netns", b)
        ends = [(a, va, "192.0.2.1", "192.0.2.2", "10.8.0.1", "10.8.0.2", "10.9.0.0", "10.9.0.1"),
                (b, vb, "192.0.2.2", "192.0.2.1", "10.8.0.2", "10.8.0.1", "10.9.0.1", "10.9.0.0")]
        base = []
        for ns, wire, wan, far, local, peer, *_ in ends:
            ns_ip(ns, "addr", "add", wan + "/24", "dev", wire)
            ns_ip(ns, "link", "set", wire, "up")
            ns_ip(ns, "route", "add", "default", "via", far)
            v6_local,v6_far=("2001:db8:1::1","2001:db8:1::2") if ns==a else ("2001:db8:1::2","2001:db8:1::1")
            ns_ip(ns,"-6","addr","add",v6_local+"/64","dev",wire,"nodad")
            ns_ip(ns,"-6","route","add","default","via",v6_far)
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
        labels = ("amw11111111", "amw22222222")
        for i, (ns, _, _, _, local, peer, overlay, other) in enumerate(ends):
            def command(program, args, data=None):
                if program == "ip":
                    return ns_ip(ns, *args).stdout
                return ns_run(ns, program, *args, data=data).stdout
            def broken_command(program, args, data=None):
                if program == "wg":
                    raise RuntimeError("controlled configuration failure")
                return command(program,args,data)
            if i==0:
                try:
                    activate(call=broken_command, overlay_id=labels[i], left=base[i], right=base[1-i],
                             inner_local=overlay+"/31", inner_peer=other+"/31", mesh_pool="10.10.0.0/16",
                             slot=1, listen_port=52618, peer_port=52618, private_key=private[i], peer_key=public[1-i])
                except RuntimeError as error:
                    assert "newly created resources were removed" in str(error), error
                else:
                    raise AssertionError("controlled failure must not activate overlay")
                assert ns_ip(ns,"link","show",labels[i],check=False).returncode
                probe(ns,peer,"base")
            cfg=dict(kind="mesh-wireguard",interface=labels[i],
                     base_local=asdict(base[i]),base_peer=asdict(base[1-i]),
                     inner_local=overlay+"/31",inner_peer=other+"/31",mesh_pool="10.10.0.0/16",
                     slot=1,listen_port=52618,peer_port=52618,private_key=private[i],peer_key=public[1-i])
            with patch.object(mesh_wg_profile,"apply",
                              side_effect=lambda config,up,ident: mesh_wg_profile.execute(config,ident,up,command)):
                network.apply(cfg,True,"rmesh-wg-"+labels[i][3:])
            policy = compile_policy(base[i], 1)
            marked = first(ns, "-4", "route", "get", peer, "mark", hex(policy.fwmark))
            assert marked.get("dev") == "base" and marked.get("prefsrc") == local, marked
            assert first(ns,"-6","route","get","2001:db8::1").get("dev")==ends[i][1]
            assert ns_ip(ns, "-6", "route", "get", "2001:db8::1",
                         "mark", hex(policy.fwmark), check=False).returncode
        probe(a, "10.9.0.1", labels[0])
        probe(b, "10.9.0.0", labels[1])
        verify_withdrawal=verify_bgp(cleanup,ends,labels,root)
        ns_ip(a, "link", "del", "base")
        verify_withdrawal()
        policy = compile_policy(base[0], 1)
        assert ns_ip(a, "-4", "route", "get", "10.8.0.2",
                     "mark", hex(policy.fwmark), check=False).returncode
        assert first(a, "-4", "route", "get", "10.8.0.2").get("dev") == va
        assert probe(a, "10.9.0.1", labels[0], check=False).returncode
        def call_for(ns):
            def command(program,args,data=None):
                if program=="ip":
                    return ns_ip(ns,*args).stdout
                return ns_run(ns,program,*args,data=data).stdout
            return command
        ns_ip(b,"link","set","dev",labels[1],"alias","unrelated-test")
        try:
            deactivate(call=call_for(b),overlay_id=labels[1],left=base[1],slot=1)
        except ValueError:
            pass
        else:
            raise AssertionError("AvaMesh must not remove a device without its ownership marker")
        ns_ip(b,"link","set","dev",labels[1],"alias","avamesh-wg:"+labels[1])
        for index,ns in enumerate((a,b)):
            assert deactivate(call=call_for(ns),overlay_id=labels[index],left=base[index],slot=1)
            assert not deactivate(call=call_for(ns),overlay_id=labels[index],left=base[index],slot=1)
            for family in ("-4","-6"):
                assert not any(rule.get("priority")==policy.priority for rule in
                               json.loads(ns_ip(ns,family,"-json","rule","show").stdout))
        assert first(b,"-details","link","show","dev","base")["ifname"]=="base"
        print("Mesh UDP overlay: BGP traffic passed, BFD withdrew routes, and only owned resources were removed.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        # Never print command arguments: a future command could include secrets.
        raise SystemExit(error.stderr.strip() or f"Linux integration command exited {error.returncode}") from None
