#!/usr/bin/env python3
"""Root-only integration test; all network mutations are inside fresh namespaces."""
from contextlib import ExitStack, nullcontext
from unittest.mock import patch
import hashlib
import json
import os
import select as io_select
import shutil
import tempfile
import time
from pathlib import Path
import subprocess
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_wg_underlay import compile_policy, verify_underlay
from mesh_wg_link import activate, deactivate
from mesh_wg_migration import is_cold
import mesh_wg_profile
from mesh_wg_routes import compile_next_hops, route_manifest
from mesh_wg_route_stage import activate_selector, remove_candidate_table, remove_selector, stage_route_table, update_destination_route
import network
from mesh_wg_plan import profiles_for_mesh
from mesh_wg_apply import MeshWireGuardApplyError
from mesh_wg_static_apply import apply_static_generation
import mesh_wg_route_manager
import mesh_wg_route_profile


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


def verify_bgp(cleanup, ends, labels, root, compiled, runtime=None):
    a,b=(end[0] for end in ends)
    ips=("10.10.0.1","10.10.0.2")
    bird=os.environ.get("AVAMESH_TEST_BIRD","/usr/sbin/bird")
    sockets=[]
    for i, (ns,*_,local,peer) in enumerate(ends):
        path, sock, pid=(str(root/f"{i}.{suffix}") for suffix in ("conf","ctl","pid"))
        sockets.append(sock)
        cfg=compiled[ns]["rmesh-bgp"]["bird_conf"]
        Path(path).write_text(cfg)
        ns_ip(ns,"-4","addr","add",ips[i]+"/32","dev","lo")
        ns_ip(ns,"-4","route","replace",ips[i]+"/32","dev","lo","proto","static","scope","host")
        ns_run(ns,bird,"-p","-c",path)
        cmd=["ip","netns","exec",ns,bird,"-f","-c",path,"-s",sock,"-P",pid]
        proc=subprocess.Popen(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        cleanup.callback(stop_bird,proc)
        if runtime is not None:
            runtime[ns]=dict(command=cmd,process=proc,config=cfg)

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

def verify_native_route_stage(ends, labels, edge):
    # This fixture is independent of the legacy BIRD exercise below. Only
    # these fresh test namespaces receive the candidate selectors.
    nodes=tuple(end[0] for end in ends)
    ips={nodes[0]:"10.10.0.1",nodes[1]:"10.10.0.2"}
    pool="10.10.0.0/16"
    compiled=compile_next_hops(nodes,[(edge,*nodes,1)])
    actions={}
    for i,ns in enumerate(nodes):
        address=ips[ns]+"/32"
        peer=nodes[1-i]
        ns_ip(ns,"addr","add",address,"dev","lo")
        manifest=route_manifest(ns,ips,pool,compiled[ns],{
            edge:{"node":peer,"interface":labels[i],"peer_ip":ends[i][-1]}})

        def read_table(table):
            raw=ns_ip(ns,"-4","-json","route","show","table",str(table),check=False)
            if raw.returncode and "FIB table does not exist" in raw.stderr:
                return []
            raw.check_returncode()
            return json.loads(raw.stdout)
        call=lambda args: ns_ip(ns,*args).stdout
        if i==0:
            ns_ip(ns,"-4","route","add","blackhole","10.254.0.1/32","table","54000")
            try:
                stage_route_table(call,manifest=manifest,table=54000,read_table=read_table)
            except ValueError:
                assert len(read_table(54000))==1
            else:
                raise AssertionError("Candidate stage took an occupied route table")
            ns_ip(ns,"-4","route","del","blackhole","10.254.0.1/32","table","54000")
        actions[ns]=stage_route_table(call,manifest=manifest,table=54000,read_table=read_table)
        assert len(read_table(54000))==2
        if i==0:
            ns_ip(ns,"-4","rule","add","priority","3200","lookup","main")
            try:
                activate_selector(call,manifest=manifest,table=54000,priority=3200,read_table=read_table)
            except ValueError as error:
                assert "already owned" in str(error),error
            else:
                raise AssertionError("Candidate replaced a pre-existing selector")
            try:
                remove_selector(call,pool=pool,table=54000,priority=3200)
            except ValueError:
                assert any(row.get("priority")==3200 and row.get("table")=="main"
                           for row in json.loads(ns_ip(ns,"-4","-json","rule","show").stdout))
            else:
                raise AssertionError("Rollback removed a foreign selector")
            ns_ip(ns,"-4","rule","del","priority","3200","lookup","main")
        assert activate_selector(call,manifest=manifest,table=54000,priority=3200,read_table=read_table)
    for i,ns in enumerate(nodes):
        target=ips[nodes[1-i]]
        assert first(ns,"-4","route","get",target,"from",ips[ns]).get("dev")==labels[i]
        probe(ns,target,ips[ns])
        blocked=ns_ip(ns,"-4","route","get","10.10.99.99","from",ips[ns],check=False)
        assert blocked.returncode
    # Prove both directions before withdrawing either return route.
    for i,ns in enumerate(nodes):
        target=ips[nodes[1-i]]
        # Withdraw the link's host route. The remaining terminal route
        # blocks escape even though the fixture still has a public default.
        ns_ip(ns,"-4","route","del",*actions[ns][1])
        assert ns_ip(ns,"-4","route","get",target,"from",ips[ns],check=False).returncode
        call=lambda args: ns_ip(ns,*args).stdout
        assert remove_selector(call,pool=pool,table=54000,priority=3200)
        assert not remove_selector(call,pool=pool,table=54000,priority=3200)
        assert first(ns,"-4","route","get",target,"from",ips[ns]).get("dev")==ends[i][1]
        ns_ip(ns,"-4","route","del",*actions[ns][0])
        ns_ip(ns,"addr","del",ips[ns]+"/32","dev","lo")
    print("BGP-free Mesh: exact routes carried live WireGuard traffic, missing routes stayed blocked.")


def verify_static_transaction(base_checks, generation, extra_check=lambda tokens:None, borrowed=None):
    borrowed=borrowed or {}
    nodes=sorted(generation)
    saved,actions={},{}
    forwarding_proven=set()
    extra_proven=False
    forwarding_failure=None
    tokens={ns:uuid.uuid4().hex[:24] for ns in nodes}

    def call_for(ns):
        def command(program,args,data=None):
            if program=="ip":
                return ns_ip(ns,*args).stdout
            return ns_run(ns,program,*args,data=data).stdout
        return command

    def read_table(ns,table):
        raw=ns_ip(ns,"-4","-json","route","show","table",str(table),check=False)
        if raw.returncode and "FIB table does not exist" in raw.stderr:
            return []
        raw.check_returncode()
        return json.loads(raw.stdout)

    def start(ns,ident):
        mesh_wg_profile.execute(saved[ns,ident],ident,True,call_for(ns))

    def delete(ns,ident,config):
        assert saved[ns,ident]==config
        try:
            mesh_wg_profile.execute(config,ident,False,call_for(ns))
        except Exception as error:
            print("Isolated link rollback diagnostic:",ns,ident,type(error).__name__,str(error),flush=True)
            raise
        del saved[ns,ident]

    def route_profile(ns,manifest,stage,up):
        kind="mesh-wg-route-address" if stage else "mesh-wg-route-select"
        cfg=dict(kind=kind,token=tokens[ns],manifest=manifest,table=54000,priority=3200)
        if ns in borrowed:
            cfg["borrowed"]=borrowed[ns]
        def run(body,in_service,ident):
            return mesh_wg_route_profile.execute(body,ident,in_service,
                lambda args:ns_ip(ns,*args).stdout,lambda table:read_table(ns,table))
        with patch.object(mesh_wg_route_profile,"apply",side_effect=run):
            return network.apply(cfg,up,"r"+kind)

    def stage(ns,manifest):
        if ns==nodes[0] and ns not in borrowed:
            address=manifest["source"]+"/32"
            ns_ip(ns,"-4","addr","add",address,"dev","lo")
            try:
                route_profile(ns,manifest,True,True)
            except ValueError as error:
                assert "already exists" in str(error),error
                assert read_table(ns,54000)==[]
                assert any(row["local"]==manifest["source"] for row in
                           first(ns,"-4","addr","show","dev","lo")["addr_info"])
            else:
                raise AssertionError("Candidate staged over an unrelated address")
            ns_ip(ns,"-4","addr","del",address,"dev","lo")
        actions[ns]=route_profile(ns,manifest,True,True)

    def select(ns,manifest):
        return route_profile(ns,manifest,False,True)

    def unselect(ns,manifest):
        return route_profile(ns,manifest,False,False)

    def unstage(ns,manifest):
        ns_ip(ns,"-4","route","add","blackhole","10.254.0.1/32","table","54000")
        try:
            route_profile(ns,manifest,True,False)
        except ValueError:
            assert len(read_table(ns,54000))==len(manifest["routes"])+2
            assert first(ns,"-details","link","show","dev",actions[ns])["ifname"]==actions[ns]
        else:
            raise AssertionError("Rollback modified a table containing a foreign route")
        ns_ip(ns,"-4","route","del","blackhole","10.254.0.1/32","table","54000")
        assert route_profile(ns,manifest,True,False)==len(manifest["routes"])+1
        dev=actions.pop(ns)
        if ns in borrowed:
            assert dev=="lo" and first(ns,"-details","link","show","dev","lo")["ifindex"]==borrowed[ns]["ifindex"]
        else:
            assert ns_ip(ns,"link","show","dev",dev,check=False).returncode
        assert not route_profile(ns,manifest,True,False)

    def verify_links(rows):
        for ns,row in rows.items():
            for cfg in row["links"].values():
                probe(ns,cfg["inner_peer"].split("/")[0],cfg["interface"])
        return True

    def check_then_interrupt(rows):
        nonlocal extra_proven
        for ns,row in rows.items():
            source=row["routes"]["source"]
            for route in row["routes"]["routes"]:
                dest=route["prefix"].split("/")[0]
                assert first(ns,"-4","route","get",dest,"from",source)["dev"]==route["device"]
                probe(ns,dest,source)
            assert ns_ip(ns,"-4","route","get","10.10.99.99","from",source,check=False).returncode
            try:
                remove_candidate_table(lambda args:ns_ip(ns,*args).stdout,
                    manifest=row["routes"],table=54000,read_table=lambda table:read_table(ns,table))
            except ValueError as error:
                assert "referenced" in str(error),error
            else:
                raise AssertionError("Rollback removed a table while it was selected")
            forwarding_proven.add(ns)
        extra_check(tokens)
        extra_proven=True
        # Simulate the controller rejecting final health after successful traffic.
        return False

    def verify_then_interrupt(rows):
        nonlocal forwarding_failure
        try:
            return check_then_interrupt(rows)
        except Exception as error:
            forwarding_failure=error
            raise

    def create(ns,ident,cfg):
        assert (ns,ident) not in saved
        saved[ns,ident]=cfg

    try:
        apply_static_generation(generation,inventory=lambda ns:[],
            validate=lambda ns,ident,cfg:mesh_wg_profile.validate(cfg,ident),
            create=create,start=start,read=lambda ns,ident:saved.get((ns,ident)),delete=delete,
            verify_links=verify_links,stage=stage,activate=select,
            verify_forwarding=verify_then_interrupt,deactivate=unselect,unstage=unstage)
    except MeshWireGuardApplyError as error:
        assert error.phase=="verify_forwarding" and not error.incomplete,(str(error),error.incomplete)
        if forwarding_proven!=set(nodes) or not extra_proven:
            raise AssertionError("Traffic did not pass before rollback") from (forwarding_failure or error)
    else:
        raise AssertionError("A failed final test did not trigger rollback")
    assert forwarding_proven==set(nodes) and extra_proven, "Traffic did not pass before rollback"
    assert not saved and not actions
    for ns in nodes:
        row=generation[ns]
        source=row["routes"]["source"]
        assert read_table(ns,54000)==[]
        assert not any(rule.get("priority")==3200 for rule in
                       json.loads(ns_ip(ns,"-4","-json","rule","show").stdout))
        for cfg in row["links"].values():
            assert ns_ip(ns,"link","show",cfg["interface"],check=False).returncode
        address_count=sum(addr.get("local")==source for entry in
                          json.loads(ns_ip(ns,"-4","-json","addr","show").stdout)
                          for addr in entry.get("addr_info",[]))
        assert address_count==(1 if ns in borrowed else 0)
    for ns,destination,device in base_checks:
        probe(ns,destination,device)
    print("BGP-free Mesh transaction: traffic verified, forced rollback preserved base tunnel.")


def verify_static_three_node_mesh():
    key=uuid.uuid4().hex[:8]
    nodes=tuple("amh"+side+key for side in "abc")
    with ExitStack() as cleanup:
        for ns in nodes:
            run("ip","netns","add",ns)
            cleanup.callback(run,"ip","netns","del",ns,check=False)
            ns_ip(ns,"link","set","lo","up")
        ns_run(nodes[1],"sysctl","-qw","net.ipv4.ip_forward=0")
        checks,links,keys,evidence=[],[],{},{}
        wg_base=[]
        for edge,(left,right) in enumerate(((nodes[0],nodes[1]),(nodes[1],nodes[2]),(nodes[0],nodes[2])),1):
            ident=f"multihop-{edge}"
            transport=f"base{edge}"
            pair=(left,right)
            wires=tuple("v"+key+str(edge)+side for side in "ab")
            outer=[f"192.0.2.{4*edge+offset}" for offset in (1,2)]
            inner=[f"10.8.{edge}.{offset}" for offset in (1,2)]
            link=dict(id=ident,a=left,b=right,up=True,locals={},underlay={})
            run("ip","link","add",wires[0],"netns",left,"type","veth",
                "peer","name",wires[1],"netns",right)
            base_private=[run("wg","genkey").stdout.strip() for _ in pair] if edge==1 else []
            base_public=[run("wg","pubkey",data=k+"\n").stdout.strip() for k in base_private]
            for i,ns in enumerate(pair):
                other=1-i
                ns_ip(ns,"addr","add",outer[i]+"/30","dev",wires[i])
                ns_ip(ns,"link","set",wires[i],"up")
                if edge==1:
                    ns_ip(ns,"link","add",transport,"type","wireguard")
                    ns_ip(ns,"link","set","dev",transport,"alias","existing-host-wireguard")
                    conf=(f"[Interface]\nPrivateKey = {base_private[i]}\nListenPort = 51170\n"
                          f"[Peer]\nPublicKey = {base_public[other]}\nAllowedIPs = {inner[other]}/32\n"
                          f"Endpoint = {outer[other]}:51170\n")
                    ns_run(ns,"wg","setconf",transport,"/dev/stdin",data=conf)
                    wg_base.append((ns,transport))
                else:
                    ns_ip(ns,"link","add",transport,"type","ipip","local",outer[i],"remote",outer[other])
                ns_ip(ns,"addr","add",inner[i]+"/30","dev",transport)
                ns_ip(ns,"link","set",transport,"mtu","1380","up")
                evidence[ident,ns]=verify_underlay(transport,inner[i],inner[other],
                    link=first(ns,"-details","link","show","dev",transport),
                    address=first(ns,"-4","addr","show","dev",transport),
                    route=first(ns,"-4","route","get",inner[other],"from",inner[i]))
                checks.append((ns,inner[other],transport))
                link["locals"][ns]=f"10.9.{edge}.{i}"
                link["underlay"][ns]=dict(source=inner[i],endpoint=inner[other])
                private=run("wg","genkey").stdout.strip()
                keys[ident,ns]=dict(private_key=private,
                                    public_key=run("wg","pubkey",data=private+"\n").stdout.strip())
            links.append(link)
        plan=dict(ready=True,nodes=[dict(id=ns,mesh_ip=f"10.10.0.{i}")
                                    for i,ns in enumerate(nodes,1)],
                  address_pools=dict(mesh_pool="10.10.0.0/16"),links=links)
        generation=profiles_for_mesh(plan,evidence=evidence,keys=keys,
            reservations={ns:dict(ready=True,udp_ports=[],slots=[],interfaces=["base1","base2","base3"])
                          for ns in nodes},existing={ns:{} for ns in nodes},static_routes=True)
        for i,j,neighbor in ((0,2,"multihop-3"),(2,0,"multihop-3")):
            prefix=f"10.10.0.{j+1}/32"
            routes=generation[nodes[i]]["routes"]["routes"]
            assert next(row for row in routes if row["prefix"]==prefix)["edge"]==neighbor
        for ns,destination,device in checks:
            probe(ns,destination,device)
        def carrier_state():
            result={}
            for ns,device in wg_base:
                link=first(ns,"-details","link","show","dev",device)
                result[ns,device]=(tuple(link[k] for k in ("ifindex","ifalias","mtu","flags")),
                    tuple(ns_run(ns,"wg","show",device,field).stdout for field in
                          ("public-key","listen-port","fwmark","peers","endpoints","allowed-ips",
                           "persistent-keepalive")),
                    first(ns,"-4","addr","show","dev",device)["addr_info"])
            return result
        mmd=("wg-mmd-fixture","10.77.0.1","10.77.0.2")
        ip_list=mmd[1:]
        vpn_peers=nodes[1:]
        private=[run("wg","genkey").stdout.strip() for _ in vpn_peers]
        public=[run("wg","pubkey",data=k+"\n").stdout.strip() for k in private]
        for j,ns in enumerate(vpn_peers):
            iface=mmd[0]
            other=1-j
            ns_ip(ns,"link","add",iface,"type","wireguard")
            ns_ip(ns,"link","set","dev",iface,"alias","unrelated-mmd-wireguard-fixture")
            conf=(f"[Interface]\nPrivateKey = {private[j]}\nListenPort = 51820\n"
                  f"[Peer]\nPublicKey = {public[other]}\nAllowedIPs = {ip_list[other]}/32\n"
                  f"Endpoint = 192.0.2.{9+other}:51820\n")
            ns_run(ns,"wg","setconf",iface,"/dev/stdin",data=conf)
            ns_ip(ns,"-4","addr","add",ip_list[j]+"/30","dev",iface)
            ns_ip(ns,"link","set","dev",iface,"mtu","1360","up")
            wg_base.append((ns,iface))
            checks.append((ns,ip_list[other],iface))
        probe(vpn_peers[0],ip_list[1],mmd[0])

        def spawn(ns,code,*argv):
            child=subprocess.Popen(["ip","netns","exec",ns,sys.executable,"-u","-c",code,*argv],
                stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
            cleanup.callback(stop_bird,child)
            return child

        def line(child):
            ready,_,_=io_select.select([child.stdout],[],[],5)
            if not ready:
                raise RuntimeError("VPN fixture TCP connection did not respond")
            return child.stdout.readline().strip()

        echo_server="""import socket,sys
with socket.socket() as sock:
    sock.bind((sys.argv[1],54321))
    sock.listen()
    print("ready")
    connection,_=sock.accept()
    with connection,connection.makefile("rb") as source:
        for record in source:
            connection.sendall(record)
"""
        echo_client="""import socket,sys
with socket.create_connection((sys.argv[2],54321),timeout=15,source_address=(sys.argv[1],0)) as sock:
    with sock.makefile("rb") as source:
        for record in sys.stdin.buffer:
            sock.sendall(record)
            print(source.readline().decode().strip())
"""
        listener=spawn(vpn_peers[1],echo_server,ip_list[1])
        assert line(listener)=="ready"
        client=spawn(vpn_peers[0],echo_client,*ip_list)
        def same_connection(process):
            payload=uuid.uuid4().hex
            process.stdin.write(payload+"\n")
            process.stdin.flush()
            assert line(process)==payload, "Existing TCP connection was interrupted"

        route_fixtures=Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="ava-reconcile-")))

        def live_mesh_cutover(tokens):
            left,_,right=nodes
            source,dest="10.10.0.1","10.10.0.3"
            server=spawn(right,echo_server,dest)
            assert line(server)=="ready"
            mesh_client=spawn(left,echo_client,source,dest)
            same_connection(mesh_client)
            same_connection(client)
            observed={ns:row["routes"] for ns,row in generation.items()}
            changes=[]
            for ns,target,target_edge in ((left,dest,"multihop-1"),(right,source,"multihop-2")):
                manifest=observed[ns]
                prefix=target+"/32"
                current=next(row for row in manifest["routes"] if row["prefix"]==prefix)
                selected=first(ns,"-4","route","get",target,"from",manifest["source"])
                assert selected.get("dev")==current["device"]
                ident="rmesh-wg-"+hashlib.sha256(target_edge.encode()).hexdigest()[:8]
                link=generation[ns]["links"][ident]
                via_middle={"prefix":prefix,"device":link["interface"],"edge":target_edge,
                            "via":link["inner_peer"].split("/")[0]}
                if ns==left:
                    ns_ip(ns,"-4","route","add","blackhole","10.254.0.1/32","table","54000")
                    try:
                        replace_in_namespace(ns,manifest,prefix,via_middle)
                    except ValueError as error:
                        assert "unrelated route" in str(error),error
                    else:
                        raise AssertionError("Reconcile modified a table containing a foreign route")
                    finally:
                        ns_ip(ns,"-4","route","del","blackhole","10.254.0.1/32","table","54000")
                    assert first(ns,"-4","route","get",target,"from",manifest["source"])["dev"]==current["device"]
                observed[ns]=replace_with_receipt(ns,tokens[ns],manifest,prefix,via_middle,miss_ack=ns==left)
                assert first(ns,"-4","route","get",target,"from",manifest["source"])["dev"]==via_middle["device"]
                changes.append((ns,prefix,current))
                same_connection(mesh_client)
                same_connection(client)
            for ns,prefix,old in reversed(changes):
                observed[ns]=replace_with_receipt(ns,tokens[ns],observed[ns],prefix,old)
                expected=generation[ns]["routes"]
                assert observed[ns]["source"]==expected["source"]
                assert {r["prefix"]:r for r in observed[ns]["routes"]}=={r["prefix"]:r for r in expected["routes"]}
            same_connection(mesh_client)
            same_connection(client)
            test_controller_event(tokens,mesh_client)
            print("Live static Mesh cutover: original Mesh IP and same TCP session survived both path changes and route rollback.")

        def test_controller_event(tokens,mesh_client):
            import tunnelctl as panel
            name="rmesh-wg-route-address"
            by_node=dict(zip(("local","lab-mid","lab-peer"),nodes))
            results=[]
            gate=route_fixtures/"gate"
            gate.touch()
            for ns,row in generation.items():
                directory=route_fixtures/ns
                directory.mkdir(exist_ok=True)
                file=directory/(name+".json")
                if not file.exists():
                    lease=dict(kind="mesh-wg-route-address",token=tokens[ns],manifest=row["routes"],
                               table=54000,priority=3200)
                    file.write_text(json.dumps(lease))
                    (directory/"rmesh-wg-route-select.json").write_text(json.dumps(
                        {**lease,"kind":"mesh-wg-route-select"}))
            def snap(node,*args,**kwargs):
                ns=by_node[node]
                files={p.stem:json.loads(p.read_text()) for p in (route_fixtures/ns).glob("*.json")}
                return {ident:{"config":cfg} for ident,cfg in {**generation[ns]["links"],**files}.items()}
            def verify(node,checks):
                ns=by_node[node]
                for item in checks:
                    actual=ns_ip(ns,"-4","-json","route","get",item["peer"],"from",item["source"],check=False)
                    if actual.returncode or json.loads(actual.stdout)[0]["dev"] not in item["devices"]:
                        return {"ok":False}
                    if ns_run(ns,"ping","-4","-n","-c","1","-W","1",
                            "-I",item["devices"][0],"-I",item["source"],item["peer"],check=False).returncode:
                        return {"ok":False}
                return {"ok":True}
            def write(node,_servers,request):
                assert (request["id"],request["action"])==(name,"mesh-route-reconcile")
                actual=replace_with_receipt(by_node[node],tokens[by_node[node]],
                    request["previous"]["manifest"],request["prefix"],request["replacement"])
                return {"ok":True,"config":{**request["previous"],"manifest":actual}}
            def start(_owner,*,automatic,background):
                # The controller reserves the automatic job in admission,
                # then waits for its result after releasing admission.
                assert automatic and background
                return {"id":"namespace-reconcile","state":"queued"}
            def wait_result(job_id):
                assert job_id=="namespace-reconcile"
                result=panel.mesh_apply_process(([],{}),True,lambda _:None)
                results.append(result)
                return {"id":job_id,"state":"completed","result":result}
            with patch.object(mesh_wg_profile,"_GATE",gate), \
                 patch.object(mesh_wg_profile,"require_lab_opt_in"), \
                 patch.object(panel,"server_rows",return_value=[{"id":"lab-mid"},{"id":"lab-peer"}]), \
                 patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=snap), \
                 patch.object(panel,"ROUTED_MESH_APPLY_OPERATION") as job, \
                 patch.object(panel,"mesh_wg_verify_host",side_effect=lambda checks:verify("local",checks)), \
                 patch.object(panel,"server_remote",side_effect=lambda server,payload:verify(server["id"],payload["checks"])), \
                 patch.object(panel,"_routed_mesh_profile_call",side_effect=write):
                job.start.side_effect=start
                job.wait_result.side_effect=wait_result
                # Drop reachability below the dedicated synthetic carrier.
                # The carrier, owned routes and unrelated WireGuard stay up.
                wire="v"+key+"3a"
                ns_ip(nodes[0],"link","set","dev",wire,"down")
                panel.reconcile_mesh_after_topology_change(("lab-underlay-down",))
                assert results[-1]["routes_changed"]==2,results[-1]
                assert results[-1]["healthy_links"]==2,results[-1]
                same_connection(mesh_client)
                same_connection(client)
                ns_ip(nodes[0],"link","set","dev",wire,"up")
                # The monitor only emits recovery after reachability is
                # actually detected. Wait for ARP and both authenticated peers.
                direct="amw"+hashlib.sha256(b"multihop-3").hexdigest()[:8]
                recovered=(("local",nodes[0],"10.9.3.0","10.9.3.1"),
                           ("lab-peer",nodes[2],"10.9.3.1","10.9.3.0"))
                wait_for(lambda:all(verify(sid,[dict(source=source,peer=target,
                    devices=[direct],routed=False)])["ok"] for sid,_,source,target in recovered),
                    "The lab carrier lost its WireGuard reachability after recovery")
                panel.reconcile_mesh_after_topology_change(("lab-underlay-up",))
                assert results[-1]["routes_changed"]==2,results[-1]
                assert results[-1]["healthy_links"]==3,results[-1]
                same_connection(mesh_client)
                same_connection(client)
            print("Panel event reconcile: underlay went down and came back; both existing TCP connections stayed up.")

        def replace_in_namespace(ns,manifest,prefix,route):
            return update_destination_route(lambda args:ns_ip(ns,*args).stdout,manifest=manifest,
                table=54000,priority=3200,prefix=prefix,replacement=route,
                read_table=lambda table:json.loads(ns_ip(ns,"-4","-json","route","show","table",str(table)).stdout))

        def replace_with_receipt(ns,token,manifest,prefix,route,*,miss_ack=False):
            name="rmesh-wg-route-address"
            directory=route_fixtures/ns
            directory.mkdir(exist_ok=True)
            profile_path=directory/(name+".json")
            old=dict(kind="mesh-wg-route-address",token=token,manifest=manifest,table=54000,priority=3200)
            if not profile_path.exists():
                profile_path.write_text(json.dumps(old))
                (directory/"rmesh-wg-route-select.json").write_text(
                    json.dumps({**old,"kind":"mesh-wg-route-select"}))
            request=dict(action="mesh-route-reconcile",previous=old,prefix=prefix,replacement=route)
            writes=[]
            def call(args):
                output=ns_ip(ns,*args).stdout
                if args[:3]==("-4","route","replace"):
                    writes.append(args)
                    if miss_ack and len(writes)==1:
                        raise OSError("fixture: lost kernel acknowledgement")
                return output
            def table(number):
                return json.loads(ns_ip(ns,"-4","-json","route","show","table",str(number)).stdout)
            receipt=directory/"rmesh-wg-route-address.pending"
            with patch.object(mesh_wg_route_manager,"_LOCK",directory/"lock"), \
                 patch.object(mesh_wg_route_manager,"require_lab_opt_in"), \
                 patch.object(mesh_wg_route_profile,"require_lab_opt_in"), \
                 patch.object(mesh_wg_route_profile,"_runtime",side_effect=lambda:nullcontext((call,table))):
                if miss_ack:
                    try:
                        mesh_wg_route_manager.manage(request,name,profile_path)
                    except OSError:
                        assert receipt.is_file() and len(writes)==1
                    else:
                        raise AssertionError("Expected the kernel ACK to be lost")
                result=mesh_wg_route_manager.manage(request,name,profile_path)
                assert result["ok"] and not receipt.exists()
                assert len(writes)==1, "The same kernel route was replaced twice"
                return result["config"]["manifest"]

        same_connection(client)
        before=carrier_state()
        verify_static_transaction(checks,generation,extra_check=live_mesh_cutover)
        assert ns_run(nodes[1],"sysctl","-n","net.ipv4.ip_forward").stdout.strip()=="0"
        assert "avam_amw" not in ns_run(nodes[1],"nft","list","tables").stdout
        same_connection(client)
        assert before==carrier_state()
        print("Three-node static Mesh: existing WireGuard carrier and separate VPN unchanged; a single VPN TCP connection survived Apply and rollback.")

def verify_borrowed_service(ends,generation):
    """Keep the live legacy /32 and its existing TCP session during cutover."""
    a,b=(end[0] for end in ends)
    ips={ns:row["routes"]["source"] for ns,row in generation.items()}
    from mesh_bgp import render_bird_config
    borrowed={}
    with ExitStack() as cleanup:
        root=Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="ava-legacy-bird-")))
        legacy={}
        for i,(ns,_,_,_,local,peer,_,_) in enumerate(ends):
            address=ips[ns]+"/32"
            cleanup.callback(ns_ip,ns,"-4","addr","del",address,"dev","lo",check=False)
            cleanup.callback(ns_ip,ns,"-4","route","del",address,"dev","lo","proto","static",check=False)
            legacy[ns]={"rmesh-bgp":{"bird_conf":render_bird_config(64512+i,ips[ns],
                ["10.10.0.0/16"],[dict(asn=64513-i,local_ip=local,peer_ip=peer,interface="base")])}}
        runtime={}
        verify_bgp(cleanup,[(ns,local,peer) for ns,_,_,_,local,peer,*_ in ends],("base","base"),root,legacy,runtime)
        for ns in (a,b):
            link=first(ns,"-details","link","show","dev","lo")
            borrowed[ns]=dict(device="lo",ifindex=link["ifindex"],source=ips[ns])

        def old_path(ns,target):
            return json.loads(ns_ip(ns,"-4","-json","route","show","table","main","exact",target+"/32").stdout)
        old={a:old_path(a,ips[b]),b:old_path(b,ips[a])}
        def assert_original():
            assert old=={a:old_path(a,ips[b]),b:old_path(b,ips[a])}
            for ns in (a,b):
                address=first(ns,"-4","addr","show","dev","lo")
                matches=[x for x in address["addr_info"] if x.get("local")==ips[ns]]
                assert address["ifindex"]==borrowed[ns]["ifindex"] and len(matches)==1
                assert matches[0]["prefixlen"]==32
        assert_original()

        def spawn(ns,code,*argv):
            child=subprocess.Popen(["ip","netns","exec",ns,sys.executable,"-u","-c",code,*argv],
                stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
            cleanup.callback(stop_bird,child)
            return child

        def line(child):
            ready,_,_=io_select.select([child.stdout],[],[],5)
            if not ready:
                raise RuntimeError("The live legacy Mesh TCP service did not respond")
            return child.stdout.readline().strip()

        listener=spawn(b,"""import socket,sys
with socket.socket() as sock:
    sock.bind((sys.argv[1],54322))
    sock.listen()
    print("ready")
    connection,_=sock.accept()
    with connection,connection.makefile("rb") as stream:
        for record in stream:
            connection.sendall(record)
""",ips[b])
        assert line(listener)=="ready"
        client=spawn(a,"""import socket,sys
with socket.create_connection((sys.argv[2],54322),timeout=10,source_address=(sys.argv[1],0)) as conn:
    with conn.makefile("rb") as stream:
        for record in sys.stdin.buffer:
            conn.sendall(record)
            print(stream.readline().decode().strip())
""",ips[a],ips[b])

        def echo():
            payload=uuid.uuid4().hex
            client.stdin.write(payload+"\n")
            client.stdin.flush()
            assert line(client)==payload, "Existing legacy Mesh TCP session was interrupted"

        def check_new(_tokens):
            assert_original()
            row=first(a,"-4","route","get",ips[b],"from",ips[a])
            assert str(row.get("table"))=="54000" and row["dev"].startswith("amw"),row
            echo()

        echo()
        verify_static_transaction([(ns,peer,"base") for ns,_,_,_,_,peer,*_ in ends],generation,
                                  extra_check=check_new,borrowed=borrowed)
        assert_original()
        assert first(a,"-4","route","get",ips[b],"from",ips[a])["dev"]=="base"
        for i,ns in enumerate((a,b)):
            output=ns_run(ns,"/usr/sbin/birdc","-s",str(root/f"{i}.ctl"),"show","status").stdout
            assert "Daemon is up and running" in output
        echo()
        verify_panel_hot_stage((a,b),generation,ips,echo,assert_original,runtime,cleanup)
        assert_original()
        echo()
        print("Borrowed legacy Mesh IP: live TCP survived the WireGuard cutover and rollback; BIRD and its original loopback/routes remained running.")


def verify_panel_hot_stage(namespaces,generation,ips,echo,assert_original,runtime,cleanup):
    """Run the actual panel hot-stage controller around real Linux/BIRD paths."""
    import tunnelctl as panel
    from dataclasses import asdict
    from types import SimpleNamespace
    from mesh_wg_route_host import attest_legacy_host_address

    node_ns=dict(zip(("local","lab-peer"),namespaces))
    server={"id":"lab-peer"}
    nodes=tuple(node_ns)
    template={node:next(iter(generation[ns]["links"].values())) for node,ns in node_ns.items()}
    edge="lab-link"
    pool=generation[namespaces[0]]["routes"]["pool"]
    preview=dict(ready=True,address_pools=dict(mesh_pool=pool),
        # Deliberately different hypothetical addresses; the hot stage must
        # replace these with the old lease before writing anything.
        nodes=[dict(id=node,mesh_ip=f"10.10.55.{i}") for i,node in enumerate(nodes,1)],
        links=[dict(id=edge,a=nodes[0],b=nodes[1],up=True,
                    locals={node:cfg["inner_local"].split("/")[0] for node,cfg in template.items()},
                    underlay={node:dict(tunnel_id="base-tunnel",source=cfg["base_local"]["local"],
                                        endpoint=cfg["base_local"]["peer"]) for node,cfg in template.items()})])
    old={node:{ident:dict(kind=kind,mesh_ip=ips[ns],mesh_pool=pool)
               for ident,kind in (("rmesh-bgp","mesh-bgp"),("rmesh-routes","routes"))}
         for node,ns in node_ns.items()}
    for node,ns in node_ns.items():
        old[node]["rmesh-bgp"]["bird_conf"]=runtime[ns]["config"]
        old[node]["rmesh-routes"].update(routes=[],requires=["rmesh-ipsec-fixture"])
    saved={node:dict(rows) for node,rows in old.items()}
    writes=[]
    def keys(node,_servers):
        private=template[node]["private_key"]
        return dict(private_key=private,public_key=run("wg","pubkey",data=private+"\n").stdout.strip())

    def host_check(node,requests,static=False):
        assert static and len(requests)==1
        ns=node_ns[node]
        base=template[node]["base_local"]
        local,peer=base["local"],base["peer"]
        assert (requests[0]["source"],requests[0]["endpoint"])==(local,peer)
        actual=verify_underlay("base",local,peer,
            link=first(ns,"-details","link","show","dev","base"),
            address=first(ns,"-4","addr","show","dev","base"),
            route=first(ns,"-4","route","get",peer,"from",local))
        return {"ok":True,"evidence":{edge:asdict(actual)},
                "reservations":dict(ready=True,slots=[],interfaces=["base"],udp_ports=[])}

    def snapshot(node,*_args,**_kwargs):
        return {ident:{"config":cfg} for ident,cfg in saved[node].items()}

    def privileged(node,_servers,request):
        ns=node_ns[node]
        assert request["id"]=="rmesh-routes" and request["action"]=="mesh-legacy-address-attest"
        source=old[node]["rmesh-routes"]["mesh_ip"]
        manifest=dict(source=source,pool=pool,terminal="unreachable",routes=[])
        binding=attest_legacy_host_address(lambda args:ns_ip(ns,*args).stdout,manifest)
        return {"ok":True,"borrowed":binding,"pool":pool}

    def action(node,_servers,ident,verb,cfg=None,previous=None):
        assert ident.startswith("rmesh-wg-"), (ident,verb)
        ns=node_ns[node]
        def call(program,args,data=None):
            return ns_ip(ns,*args).stdout if program=="ip" else ns_run(ns,program,*args,data=data).stdout
        def read_table(table):
            row=ns_ip(ns,"-4","-json","route","show","table",str(table),check=False)
            if row.returncode and "FIB table does not exist" in row.stderr:return []
            row.check_returncode()
            return json.loads(row.stdout)
        def run_profile(body,up):
            if body["kind"]=="mesh-wireguard":
                return mesh_wg_profile.execute(body,ident,up,call)
            assert body["borrowed"]["source"]==ips[ns]
            return mesh_wg_route_profile.execute(body,ident,up,lambda args:call("ip",args),read_table)
        writes.append((node,ident,verb))
        if verb=="validate":
            if cfg["kind"]=="mesh-wireguard":mesh_wg_profile.validate(cfg,ident)
            else:mesh_wg_route_profile.validate(cfg,ident)
        elif verb=="create":
            assert ident not in saved[node]
            saved[node][ident]=cfg
        elif verb=="start":
            run_profile(saved[node][ident],True)
        elif verb=="delete":
            assert saved[node][ident]==previous
            run_profile(previous,False)
            del saved[node][ident]
        else:
            raise AssertionError("Hot staging attempted a legacy operation")
        return {"ok":True}

    original_verify=panel.mesh_wg_verify_host
    def verify(node,checks):
        ns=node_ns[node]
        with patch.object(panel,"ip_json",side_effect=lambda *args:json.loads(ns_ip(ns,"-json",*args).stdout)), \
             patch.object(panel,"subprocess",SimpleNamespace(run=lambda argv,**kw:ns_run(ns,*argv,check=False))):
            return original_verify(checks)

    def remote(_server,payload):
        if payload["op"]=="mesh-wg-host-check":return host_check("lab-peer",payload["links"],payload["static"])
        if payload["op"]=="mesh-wg-verify":return verify("lab-peer",payload["checks"])
        raise AssertionError("Hot staging called an unexpected remote operation")

    with patch.object(mesh_wg_profile,"require_lab_opt_in"), \
         patch.object(mesh_wg_profile,"require_migration_opt_in"), \
         patch.object(panel,"routed_mesh_live_plan",return_value=preview), \
         patch.object(panel,"server_rows",return_value=[server]), \
         patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=snapshot), \
         patch.object(panel,"_routed_mesh_keypair",side_effect=keys), \
         patch.object(panel,"_routed_mesh_profile_call",side_effect=privileged), \
         patch.object(panel,"_routed_mesh_profile_action",side_effect=action), \
         patch.object(panel,"mesh_wg_host_check",side_effect=lambda links,static:host_check("local",links,static)), \
         patch.object(panel,"mesh_wg_verify_host",side_effect=lambda checks:verify("local",checks)), \
         patch.object(panel,"server_remote",side_effect=remote):
        def confirm(phase):
            if phase=="mesh.apply.phase.cleanup_old":
                assert_original()
                echo()
                raise RuntimeError("Cancel at the last reversible checkpoint")
        try:
            panel.mesh_wireguard_hot_stage_process(([],{}),False,confirm)
        except MeshWireGuardApplyError as exc:
            assert exc.phase=="confirm_generation" and not exc.incomplete,exc
        else:
            raise AssertionError("The hot-stage rollback fixture did not run")
        assert saved==old
        assert_original()
        echo()
        result=panel.mesh_wireguard_hot_stage_process(([],{}),False,lambda _:None)
        assert result=={"ok":True,"nodes":2,"link_endpoints":2,"migration_staged":True,"legacy_profiles_preserved":4}
        assert_original()
        echo()
        verify_legacy_pause(saved,node_ns,runtime,cleanup,ips,echo,assert_original)
        for node in nodes:
            for ident in ("rmesh-wg-route-select","rmesh-wg-route-address",*sorted(saved[node].keys()-old[node].keys()-{"rmesh-wg-route-select","rmesh-wg-route-address"})):
                action(node,{},ident,"delete",previous=saved[node][ident])
        assert saved==old
        assert_original()
        echo()
    assert writes and all(ident.startswith("rmesh-wg-") for _,ident,_ in writes)
    print("Panel hot stage: active BIRD and original Mesh TCP survived verified cutover, cancellation and rollback.")


def verify_legacy_pause(saved,node_ns,runtime,cleanup,ips,echo,assert_original):
    """Stop actual owned BIRD daemons through the lab pause/restore adapter."""
    import mesh_wg_legacy_switch as switch
    import profiles

    def operation(node,verb):
        ns=node_ns[node]
        entry=runtime[ns]
        root=entry.get("profile_root")
        if root is None:
            root=Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="ava-pause-")))
            entry["profile_root"]=root
            (root/"network").mkdir(mode=0o700)
            (root/"mesh").mkdir(mode=0o700)
            for ident,body in saved[node].items():
                file=root/"network"/(ident+".json")
                file.write_text(json.dumps(body))
                file.chmod(0o600)
            cfg=root/"mesh"/"bird.conf"
            cfg.write_text(entry["config"])
            cfg.chmod(0o640)
        def state(unit):
            if unit in (switch._BGP,switch._BIRD):
                return "active" if entry["process"].poll() is None else "inactive"
            return entry.get("routes","active")
        def systemd(*args):
            action,unit=args[0],args[-1]
            assert unit in {switch._BGP,switch._BIRD,switch._ROUTES}
            if action=="show":
                return "enabled" if "UnitFileState" in args else state(unit)
            assert unit in {switch._BGP,switch._ROUTES}
            if unit==switch._ROUTES:
                entry["routes"]="inactive" if action=="stop" else "active"
                return ""
            if action=="stop":
                stop_bird(entry["process"])
            elif action=="start":
                proc=subprocess.Popen(entry["command"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                entry["process"]=proc
                cleanup.callback(stop_bird,proc)
            else:
                raise AssertionError("Unexpected legacy service operation")
            return ""
        def table(number):
            return json.loads(ns_ip(ns,"-4","-json","route","show","table",str(number)).stdout)
        with patch.object(switch,"_run",side_effect=systemd), \
             patch.object(switch,"require_legacy_pause_opt_in"), \
             patch.object(switch,"_LOCK",root/"lock"), \
             patch.object(profiles,"Path",side_effect=lambda path:root if str(path)=="/etc/tunnelmgr" else Path(path)), \
             patch.object(mesh_wg_route_profile,"_runtime",side_effect=lambda:nullcontext(
                 (lambda args:ns_ip(ns,*args).stdout,table))):
            return profiles.manage({"group":"network","action":verb},"rmesh-routes")

    import tunnelctl as panel
    def verify(node,checks):
        ns=node_ns[node]
        for item in checks:
            assert item["routed"]=="static"
            row=first(ns,"-4","route","get",item["peer"],"from",item["source"])
            if str(row.get("table"))!="54000" or row["dev"] not in item["devices"]:
                return {"ok":False}
            probe(ns,item["peer"],item["source"])
        return {"ok":True}

    def write(node,_servers,request):
        assert request["id"]=="rmesh-routes"
        result=operation(node,request["action"])
        echo()
        return result

    peer={"id":"lab-peer"}
    with patch.object(mesh_wg_profile,"require_legacy_pause_opt_in"), \
         patch.object(panel,"server_rows",return_value=[peer]), \
         patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=lambda node,*a,**k:{
             ident:{"config":cfg} for ident,cfg in saved[node].items()}), \
         patch.object(panel,"mesh_wg_verify_host",side_effect=lambda checks:verify("local",checks)), \
         patch.object(panel,"server_remote",side_effect=lambda server,payload:verify(server["id"],payload["checks"])), \
         patch.object(panel,"_routed_mesh_profile_call",side_effect=write):
        result=panel.mesh_wireguard_pause_legacy_process(([],{}),False,lambda _:None)
        assert result=={"ok":True,"nodes":2,"legacy_routing_paused":True,"legacy_profiles_retained":True}
    for ns in node_ns.values():
        assert runtime[ns]["process"].poll() is not None
        address=first(ns,"-4","addr","show","dev","lo")
        assert any(row["local"]==ips[ns] and row["prefixlen"]==32 for row in address["addr_info"])
        echo()
    verify_mesh_cold_recovery(saved,node_ns,runtime,ips)
    echo()
    for node in node_ns:
        assert operation(node,"mesh-legacy-routing-restore")=={"ok":True,"restored":True}
    def restored():
        try:assert_original()
        except AssertionError:return False
        return True
    wait_for(restored,"The original BIRD routes were not restored")
    echo()
    print("Dedicated BIRD pause: an existing TCP session survived both legacy daemons stopping and restoring without moving its Mesh IP.")


def start_cold_systemd_fixture(cleanup,namespace,config,states):
    """Use the packaged recovery unit in a disposable network namespace."""
    if os.environ.get("AVAMESH_LAB_REAL_SYSTEMD")!="1":
        return None
    repo=Path(__file__).resolve().parents[1]
    unit="ava-mesh-cold-lab-"+uuid.uuid4().hex+".service"
    path=Path("/run/systemd/system")/unit
    runtime=Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="ava-cold-")))
    (runtime/"mesh-ipsec-locks").mkdir(mode=0o700)
    # ProtectHome hides the CI checkout; stage the same Python source privately.
    (runtime/"scripts").mkdir(mode=0o700)
    fixture=runtime/"scripts/mesh-wg-systemd-fixture.py"
    shutil.copyfile(repo/"scripts/mesh-wg-systemd-fixture.py",fixture)
    shutil.copytree(repo/"tunnelmgr",runtime/"tunnelmgr",ignore=shutil.ignore_patterns("__pycache__"))
    for name in ("mesh-wireguard-experimental","mesh-wireguard-migration-experimental",
                 "mesh-wireguard-pause-legacy-experimental","mesh-wireguard-cold-recovery-experimental"):
        (config/name).touch(mode=0o600,exist_ok=False)
    inventory=runtime/"inventory.json"
    inventory.write_text(json.dumps({"files":states[0],"active":states[1]}))
    inventory.chmod(0o600)
    packaging=repo/"packaging/systemd/tunnelmgr-mesh-wireguard-recovery.service"
    text=packaging.read_text()
    source="/opt/tunnelmgr/tunnelmgr/mesh_wg_cold_boot.py"
    assert text.count(source)==1
    # PID 1 checks conditions before the service's bind mounts exist.
    marker="mesh-wireguard-cold-recovery-experimental"
    condition="ConditionPathExists=/etc/tunnelmgr/"+marker
    assert text.count(condition)==1
    text=text.replace(condition,"ConditionPathExists="+str(config/marker))
    text=text.replace(source,"-B /run/tunnelmgr-netstate/scripts/mesh-wg-systemd-fixture.py recover /run/tunnelmgr-netstate/inventory.json")
    text=text.replace("[Service]\n",f"""[Service]
NetworkNamespacePath=/run/netns/{namespace}
BindReadOnlyPaths={config}:/etc/tunnelmgr
BindPaths={runtime}:/run/tunnelmgr-netstate
ReadWritePaths={runtime}
UMask=0077
""",1)
    with path.open("x") as stream:
        stream.write(text)

    def close():
        run("systemctl","stop",unit,check=False)
        path.unlink(missing_ok=True)
        run("systemctl","daemon-reload",check=False)

    cleanup.callback(close)
    run("systemctl","daemon-reload")
    run("systemctl","start","--no-block",unit)
    return unit


def wait_for_cold_systemd(unit,phase,predicate):
    try:
        wait_for(predicate,"Mesh systemd service did not reach "+phase)
    except RuntimeError:
        print(run("systemctl","show",unit,"-p","Result","-p","NRestarts","-p","ActiveState",
                  check=False).stdout,flush=True)
        print(run("journalctl","-u",unit,"-n","20","--no-pager","-o","cat",check=False).stdout,flush=True)
        raise


def verify_mesh_cold_recovery(saved,node_ns,runtime,ips):
    """Clear just Mesh's test kernel state and start it from its saved IP lease."""
    import mesh_wg_cold_boot as boot
    def ipwrap(ns):
        return lambda args:ns_ip(ns,*args).stdout
    def inventory(ns,number):
        raw=ns_ip(ns,"-4","-json","route","show","table",str(number),check=False)
        if raw.returncode and "FIB table does not exist" in raw.stderr:return []
        raw.check_returncode()
        return json.loads(raw.stdout)
    def runner(ns):
        def command(program,args,data=None):
            return ns_ip(ns,*args).stdout if program=="ip" else ns_run(ns,program,*args,data=data).stdout
        return command

    states={}
    def invoke(node,action):
        ns=node_ns[node]
        root=runtime[ns]["profile_root"]
        forward=root/"forward"
        forward.write_text(ns_run(ns,"cat","/proc/sys/net/ipv4/ip_forward").stdout)
        def launch(args):
            assert not (args[:2]==("link","del") or args[:3]==("-4","addr","del")),args
            return ns_ip(ns,*args).stdout
        files,active=states[node]
        def systemd(action,unit):
            assert unit in boot._SWITCH and action in ("enable","disable"),(action,unit)
            files[unit]=action+"d"
        with patch.object(boot,"PAUSE_LOCK",root/"lock"), \
             patch.object(boot,"require_legacy_pause_opt_in"), \
             patch.object(boot,"_require_marker"), \
             patch.object(boot,"_FORWARD",forward), \
             patch.object(boot,"_state",side_effect=active.__getitem__), \
             patch.object(boot,"_unit_file_state",side_effect=files.__getitem__), \
             patch.object(boot,"_run",side_effect=systemd), \
             patch.object(boot,"_runtime",side_effect=lambda:nullcontext(
                 (launch,lambda n:inventory(ns,n)))):
            return boot._boot_operation(root/"network",action)

    before={}
    for node,ns in node_ns.items():
        before[node]=first(ns,"-details","link","show","dev","base")
        # Existing forwarding belongs to the fixture, not the recovery service.
        ns_run(ns,"sysctl","-qw","net.ipv4.ip_forward=1")
        files={boot._ROUTES:"enabled",boot._BGP:"enabled",boot._RECOVERY:"disabled",
               boot._BIRD:"disabled"}
        active={unit:"inactive" for unit in (boot._ROUTES,boot._BGP,boot._BIRD)}
        for ident,cfg in saved[node].items():
            unit="tunnelmgr-network@"+ident+".service"
            if cfg["kind"]=="mesh-wireguard":
                files[unit]="enabled"
                active[unit]="active"
            elif ident in ("rmesh-wg-route-address","rmesh-wg-route-select"):
                files[unit]="disabled"
        states[node]=(files,active)
        assert invoke(node,"arm")=={"ok":True,"armed":True}
        assert invoke(node,"arm")=={"ok":True,"armed":True}
        assert {k:files[k] for k in boot._SWITCH}==boot._TARGET
        for ident in ("rmesh-wg-route-select","rmesh-wg-route-address"):
            mesh_wg_route_profile.execute(saved[node][ident],ident,False,ipwrap(ns),lambda n:inventory(ns,n))
        for ident,cfg in saved[node].items():
            if cfg["kind"]=="mesh-wireguard":
                mesh_wg_profile.execute(cfg,ident,False,runner(ns))
        # Simulate cold loss of only Mesh kernel state. Never remove an
        # address from any real host or from a base tunnel.
        ns_ip(ns,"-4","addr","del",ips[ns]+"/32","dev","lo")
        assert inventory(ns,54000)==[]
        assert not any(addr.get("local")==ips[ns] for addr in first(
            ns,"-4","addr","show","dev","lo")["addr_info"])
    with ExitStack() as cleanup:
        units={}
        for node,ns in node_ns.items():
            unit=start_cold_systemd_fixture(cleanup,ns,runtime[ns]["profile_root"],states[node])
            if unit is not None:
                units[node]=unit
        for node,unit in units.items():
            ns=node_ns[node]
            wait_for_cold_systemd(unit,"retry while the owned overlay is absent",
                lambda:int(run("systemctl","show",unit,"-p","NRestarts","--value").stdout)>=1)
            assert inventory(ns,54000)==[]
            assert not any(addr.get("local")==ips[ns] for addr in first(
                ns,"-4","addr","show","dev","lo")["addr_info"])
        for node,ns in node_ns.items():
            for ident,cfg in saved[node].items():
                if cfg["kind"]=="mesh-wireguard":
                    mesh_wg_profile.execute(cfg,ident,True,runner(ns))
        for node,ns in node_ns.items():
            if node in units:
                unit=units[node]
                wait_for_cold_systemd(unit,"active after the owned overlay appears",
                    lambda:run("systemctl","is-active",unit,check=False).stdout.strip()=="active")
                assert run("systemctl","show",unit,"-p","Result","--value").stdout.strip()=="success"
            else:
                assert invoke(node,"recover")=={"ok":True,"recovered":True}
            assert invoke(node,"recover")=={"ok":True,"recovered":False}
            assert invoke(node,"disarm")=={"ok":True,"armed":False}
            files,_=states[node]
            assert [files[k] for k in boot._SWITCH]==["enabled","enabled","disabled"]
            assert first(ns,"-details","link","show","dev","base")==before[node]
            lo=first(ns,"-4","addr","show","dev","lo")
            assert any(row["local"]==ips[ns] and row["prefixlen"]==32 for row in lo["addr_info"])
        for node,ns in node_ns.items():
            remote=next(other for other in node_ns.values() if other!=ns)
            observed=first(ns,"-4","route","get",ips[remote],"from",ips[ns])
            assert observed["dev"].startswith("amw") and str(observed["table"])=="54000"
            probe(ns,ips[remote],ips[ns])
        if units:
            print("Packaged systemd recovery: early startup made no changes; service retried and recovered both original Mesh IPs.")
    print("Cold Mesh reconstruction: original service IPs recovered, WireGuard packets passed and base interfaces were unchanged.")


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
        def cold_probe(argv):
            if argv[0].endswith("systemctl"):
                return "ActiveState=inactive\nLoadState=loaded\nUnitFileState=disabled\n"
            return ns_ip(a,*argv[1:]).stdout
        legacy=dict(kind="ipsec-xfrm",interface="ipsecab",if_id=0xab)
        assert is_cold("rmesh-ipsec-lab",legacy,call=cold_probe,has_config=lambda path:False)
        # A detached matching kernel policy must block, even with no old
        # interface, unit or live strongSwan process. These are fixture IPs.
        args=("dir","out","src","10.99.0.1/32","dst","10.99.0.2/32","if_id","0xab")
        ns_ip(a,"xfrm","policy","add",*args,"action","block")
        assert not is_cold("rmesh-ipsec-lab",legacy,call=cold_probe,has_config=lambda path:False)
        ns_ip(a,"xfrm","policy","delete",*args)
        assert is_cold("rmesh-ipsec-lab",legacy,call=cold_probe,has_config=lambda path:False)

        private = [run("wg", "genkey").stdout.strip() for _ in ends]
        public = [run("wg", "pubkey", data=k + "\n").stdout.strip() for k in private]
        name="lab-link"
        plan=dict(ready=True,nodes=[dict(id=a,mesh_ip="10.10.0.1"),dict(id=b,mesh_ip="10.10.0.2")],
                  address_pools=dict(mesh_pool="10.10.0.0/16"),
                  links=[dict(id=name,a=a,b=b,up=True,locals={a:"10.9.0.0",b:"10.9.0.1"},
                              underlay={ns:dict(source=base[i].local,endpoint=base[i].peer)
                                        for i,ns in enumerate((a,b))})])
        fresh=profiles_for_mesh(plan,evidence={(name,ns):base[i] for i,ns in enumerate((a,b))},
                  keys={(name,ns):dict(private_key=private[i],public_key=public[i]) for i,ns in enumerate((a,b))},
                  reservations={ns:dict(ready=True,udp_ports=[],slots=[],interfaces=["base"])
                                for ns in (a,b)},existing={a:{},b:{}},static_routes=True)
        verify_static_transaction([(ns,peer,"base") for ns,_,_,_,_,peer,*_ in ends],fresh)
        verify_borrowed_service(ends,fresh)
        compiled=profiles_for_mesh(plan,evidence={(name,ns):base[i] for i,ns in enumerate((a,b))},
                  keys={(name,ns):dict(private_key=private[i],public_key=public[i]) for i,ns in enumerate((a,b))},
                  reservations={ns:dict(ready=True,udp_ports=[],slots=[],interfaces=["base"])
                                for ns in (a,b)},existing={a:{},b:{}})
        profile_ids=[compiled[ns]["rmesh-routes"]["requires"][0] for ns in (a,b)]
        labels=tuple(compiled[ns][profile_ids[i]]["interface"] for i,ns in enumerate((a,b)))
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
            cfg=compiled[ns][profile_ids[i]]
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
        verify_native_route_stage(ends, labels, name)
        verify_withdrawal=verify_bgp(cleanup,ends,labels,root,compiled)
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
        # Recreate the same native carrier with a new ifindex. Linux restores
        # its connected route, but not the WireGuard marked host route.
        _,_,wan,far,local,peer,*_=ends[0]
        before=first(a,"-details","link","show","dev",labels[0])["ifindex"]
        ns_ip(a,"link","add","base","type","ipip","local",wan,"remote",far)
        ns_ip(a,"addr","add",local+"/30","dev","base")
        ns_ip(a,"link","set","base","mtu","1380","up")
        probe(a,peer,"base")
        assert ns_ip(a,"-4","route","get",peer,"mark",hex(policy.fwmark),check=False).returncode
        cfg=compiled[a][profile_ids[0]]
        recover=dict(call=call_for(a),overlay_id=labels[0],left=base[0],
                     **{k:cfg[k] for k in ("slot","peer_key","listen_port","peer_port")})
        assert mesh_wg_profile.restore_peer_route(**recover)
        assert not mesh_wg_profile.restore_peer_route(**recover)
        assert first(a,"-details","link","show","dev",labels[0])["ifindex"]==before
        probe(a,"10.9.0.1",labels[0])
        probe(b,"10.9.0.0",labels[1])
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
        verify_static_three_node_mesh()
    except subprocess.CalledProcessError as error:
        # Never print command arguments: a future command could include secrets.
        raise SystemExit(error.stderr.strip() or f"Linux integration command exited {error.returncode}") from None
