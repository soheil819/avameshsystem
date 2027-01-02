#!/usr/bin/env python3
"""Exercise the actual panel Apply worker with two isolated Linux nodes.

SSH is simulated. The panel transaction, read-only kernel inventory, profile
compiler, WireGuard runtime, exact static route and ICMP checks
are real. An optional systemd fixture runs inside these network namespaces.
"""
from contextlib import ExitStack, nullcontext
from dataclasses import asdict
from pathlib import Path
import ipaddress
import json
import runpy
import re
import secrets
import sys
import os
import shutil
import tempfile
import threading
from types import SimpleNamespace
import uuid
import zlib
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tunnelmgr"))
import mesh_wg_profile
import mesh_wg_retirement
import mesh_wg_route_profile
from mesh_wg_migration import is_cold
import tunnelctl as panel
from mesh_wg_apply import MeshWireGuardApplyError
from mesh_wg_underlay import verify_underlay
from mesh_wg_reconcile import profile_id
from mesh_wg_route_stage import destination_route_manifest

util=runpy.run_path(str(ROOT/"scripts/test-mesh-wg-linux.py"))
run, ns_ip, ns_run, first = (util[k] for k in ("run","ns_ip","ns_run","first"))


def main():
    key=uuid.uuid4().hex[:8]
    nodes=("local","lab-peer")
    namespaces={sid:"aw-"+str(i)+key for i,sid in enumerate(nodes)}
    wire={sid:"ax"+str(i)+key for i,sid in enumerate(nodes)}
    states={sid:{} for sid in nodes}
    legacy={"kind":"ipsec-xfrm","interface":"ipsecab","if_id":171}
    states["lab-peer"]["rmesh-ipsec-lab"]=legacy
    base={}; keys={}; seen=[]
    use_systemd=os.environ.get('AVAMESH_LAB_REAL_SYSTEMD')=='1'
    units={}
    with ExitStack() as cleanup:
        tmp=Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="ava-apply-",dir="/tmp")))
        if use_systemd:
            # The service intentionally does not have CAP_DAC_OVERRIDE, so
            # it cannot traverse the GitHub runner's private checkout.
            # Use a root-owned staging tree like the production /opt layout.
            (tmp/"tunnelmgr").mkdir(mode=0o700)
            for module in (ROOT/"tunnelmgr").glob("*.py"):
                shutil.copyfile(module,tmp/"tunnelmgr"/module.name)
            packaged_unit=(ROOT/"packaging/systemd/tunnelmgr-network@.service").read_text()
            assert packaged_unit.count("/opt/tunnelmgr/tunnelmgr/network.py")==2
        for ns in namespaces.values():
            run("ip","netns","add",ns)
            cleanup.callback(run,"ip","netns","del",ns,check=False)
            ns_ip(ns,"link","set","lo","up")
        a,b=nodes
        run("ip","link","add",wire[a],"netns",namespaces[a],"type","veth",
            "peer","name",wire[b],"netns",namespaces[b])
        # Simulate another manager's already installed IPsec with real ESP
        # transport SAs on the IPIP carrier. No swanctl or MMD installer runs.
        esp_keys=[secrets.token_hex(20) for _ in nodes]
        for i,sid in enumerate(nodes):
            ns=namespaces[sid]
            wan,far=f"192.0.2.{i+1}",f"192.0.2.{2-i}"
            local,peer=f"10.8.0.{i+1}",f"10.8.0.{2-i}"
            ns_ip(ns,"addr","add",wan+"/24","dev",wire[sid])
            ns_ip(ns,"link","set",wire[sid],"up")
            ns_ip(ns,"route","add","default","via",far)
            ns_ip(ns,"link","add","base","type","ipip","local",wan,"remote",far)
            ns_ip(ns,"addr","add",local+"/30","dev","base")
            ns_ip(ns,"link","set","base","mtu","1380","up")
            for direction,src,dst,k in (("out",wan,far,i),("in",far,wan,1-i)):
                ns_ip(ns,"xfrm","state","add","src",src,"dst",dst,"proto","esp",
                      "spi",str(0x410+k),"mode","transport","reqid",str(410+k),
                      "aead","rfc4106(gcm(aes))","0x"+esp_keys[k],"128")
                ns_ip(ns,"xfrm","policy","add","dir",direction,
                      "src",src+"/32","dst",dst+"/32","proto","4","tmpl",
                      "src",src,"dst",dst,"proto","esp","reqid",str(410+k),
                      "mode","transport","level","required")
            base[sid]=verify_underlay("base",local,peer,
                link=first(ns,"-details","link","show","dev","base"),
                address=first(ns,"-4","addr","show","dev","base"),
                route=first(ns,"-4","route","get",peer,"from",local))
            private=run("wg","genkey").stdout.strip()
            keys[sid]=dict(private_key=private,public_key=run("wg","pubkey",data=private+"\n").stdout.strip())
        def stable_esp_state(ns):
            # Kernel replay sequence numbers naturally change with traffic.
            # Compare the directional SA identity, mode and algorithm instead.
            raw=ns_ip(ns,"xfrm","state","list","nokeys").stdout
            identities=re.findall(r"^src \S+ dst \S+\s*$|^\s*proto esp spi \S+ reqid \S+ mode \S+",
                                  raw,re.M)
            assert len(identities)==4,(ns,len(identities))
            return tuple(line.strip() for line in identities)

        esp_inventory={ns:(stable_esp_state(ns),
                           ns_ip(ns,"xfrm","policy","list").stdout) for ns in namespaces.values()}

        def esp_counters():
            counters={}
            for ns,(state,policy) in esp_inventory.items():
                assert stable_esp_state(ns)==state,"ESP associations changed"
                assert ns_ip(ns,"xfrm","policy","list").stdout==policy
                stats=ns_ip(ns,"-s","xfrm","state","list","nokeys").stdout
                counts=[int(n) for n in re.findall(r"(\d+)\(packets\)",stats)]
                assert len(counts)==2,(ns,len(counts))
                counters[ns]=counts
            return counters

        def assert_esp_advanced(before):
            after=esp_counters()
            assert all(new>old for ns in before for new,old in zip(after[ns],before[ns]))
            return after

        initial=esp_counters()
        util["probe"](namespaces[a],base[a].peer,"base")
        esp_before_apply=assert_esp_advanced(initial)
        link="lab-link"
        facts={(link,sid):base[sid] for sid in nodes}
        servers={"lab-peer":{"id":"lab-peer"}}
        plan=dict(ready=True,nodes=[dict(id=sid,mesh_ip=f"10.10.0.{i+1}") for i,sid in enumerate(nodes)],
                  address_pools=dict(mesh_pool="10.10.0.0/16"),
                  links=[dict(id=link,a=a,b=b,up=True,locals={a:"10.9.0.0",b:"10.9.0.1"},
                              underlay={sid:dict(source=base[sid].local,endpoint=base[sid].peer)
                                        for sid in nodes})])
        reservations={sid:dict(ready=True,udp_ports=[],slots=[],interfaces=["base"]) for sid in nodes}

        def runner(sid):
            ns=namespaces[sid]
            def command(program,args,data=None):
                if program=="ip":
                    return ns_ip(ns,*args).stdout
                return ns_run(ns,program,*args,data=data).stdout
            return command

        def real_start(sid,ident,body):
            ns=namespaces[sid]
            unit=f"ava-mesh-lab-{key}-{sid}-{ident}.service"
            path=Path("/run/systemd/system")/unit
            if path.exists() or (sid,ident) in units:
                raise RuntimeError("Reserved test unit already exists")
            sandbox=Path(cleanup.enter_context(tempfile.TemporaryDirectory(
                prefix=f"{sid}-",dir=tmp)))
            config=sandbox/"config"
            runtime=sandbox/"runtime"
            for folder in ("network","mesh","openvpn","openconnect"):
                (config/folder).mkdir(mode=0o700,parents=True)
            (runtime/"mesh-ipsec-locks").mkdir(mode=0o700,parents=True)
            (config/"mesh-wireguard-experimental").touch(mode=0o600)
            with open(config/"network"/(ident+".json"),"w",
                      opener=lambda file,flags:os.open(file,flags,0o600)) as stream:
                json.dump(body,stream)
            driver=tmp/"tunnelmgr/network.py"
            # Run the production adapter under the packaged unit protections
            # with isolated config and runtime mounts, never the host's profiles.
            # Only the instance argument, executable location and mounts vary.
            unit_text=packaged_unit.replace("/opt/tunnelmgr/tunnelmgr/network.py",str(driver))
            unit_text=unit_text.replace(" up %i"," up "+ident).replace(" down %i"," down "+ident)
            unit_text=unit_text.replace("[Service]\n",f"""[Service]
NetworkNamespacePath=/run/netns/{ns}
BindReadOnlyPaths={config}:/etc/tunnelmgr
BindPaths={runtime}:/run/tunnelmgr-netstate
ReadWritePaths={runtime}
UMask=0077
""",1)
            path.write_text(unit_text)
            units[sid,ident]=(unit,path)
            def forget():
                run("systemctl","stop",unit,check=False)
                path.unlink(missing_ok=True)
                run("systemctl","daemon-reload",check=False)
            cleanup.callback(forget)
            run("systemctl","daemon-reload")
            result=run("systemctl","start",unit,check=False)
            if result.returncode:
                state=run("systemctl","show",unit,"-p","Result","-p","ExecMainCode",
                          "-p","ExecMainStatus",check=False).stdout.strip()
                logs=run("journalctl","-u",unit,"-n","15","--no-pager","-o","cat",check=False).stdout
                print("Disposable systemd fixture refused startup:",state,logs,flush=True)
                raise RuntimeError("The test WireGuard unit failed to start")
            assert run("systemctl","is-active",unit).stdout.strip()=="active"

        def real_stop(sid,ident,body):
            pending=units.pop((sid,ident),None)
            if pending is None:
                interfaces=json.loads(ns_ip(namespaces[sid],"-json","link","show").stdout)
                if any(row.get("ifname")==body["interface"] for row in interfaces):
                    raise RuntimeError("Unexpected device without an owned test unit")
                return
            unit,path=pending
            run("systemctl","stop",unit)
            assert run("systemctl","is-active",unit,check=False).stdout.strip()=="inactive"
            path.unlink()
            run("systemctl","daemon-reload")

        fail=[True]
        fail_selector=[False]
        mutations=[]
        def static_route(sid,ident,body,up):
            ns=namespaces[sid]
            def read_table(table):
                result=ns_ip(ns,"-4","-json","route","show","table",str(table),check=False)
                if result.returncode and "FIB table does not exist" in result.stderr:
                    return []
                result.check_returncode()
                return json.loads(result.stdout)
            return mesh_wg_route_profile.execute(body,ident,up,
                lambda args:ns_ip(ns,*args).stdout,read_table)

        def cold_check(sid,ident,config):
            assert sid=="lab-peer" and ident=="rmesh-ipsec-lab"
            def inspect(argv):
                if argv[0]=="/usr/bin/systemctl":
                    assert argv[1]=="show"
                    return "ActiveState=inactive\nLoadState=loaded\nUnitFileState=disabled\n"
                assert argv[0]=="/usr/sbin/ip",argv[0]
                return ns_ip(namespaces[sid],*argv[1:]).stdout
            return is_cold(ident,config,call=inspect,has_config=lambda _:False)

        def action(sid,_servers,ident,verb,cfg=None,previous=None,config=None):
            if config is not None:cfg=config
            if verb=="mesh-legacy-cold-check":
                return {"ok":True,"cold":cold_check(sid,ident,states[sid][ident])}
            if verb=="mesh-legacy-cold-retire":
                assert all((node,("static",)) in seen for node in nodes)
                assert previous==legacy and states[sid][ident] is legacy
                root=tmp/"retire"
                directory=root/"network"
                directory.mkdir(mode=0o700,parents=True,exist_ok=True)
                for name in (ident,"rmesh-wg-route-address","rmesh-wg-route-select"):
                    file=directory/(name+".json")
                    with open(file,"w",opener=lambda file,flags:os.open(file,flags,0o600)) as stream:
                        json.dump(states[sid][name],stream)
                path=directory/(ident+".json")
                original=path.read_bytes()
                ns=namespaces[sid]
                def call(args):
                    # Retirement must be completely read-only outside its file operations.
                    assert any(word in args for word in ("show",)),args
                    return ns_ip(ns,*args).stdout
                def table(number):
                    return json.loads(ns_ip(ns,"-4","-json","route","show","table",str(number)).stdout)
                with patch.object(mesh_wg_retirement,"_LOCK",root/"lock"), \
                     patch.object(mesh_wg_retirement,"require_lab_opt_in"), \
                     patch.object(mesh_wg_retirement,"is_cold",side_effect=lambda name,cfg:cold_check(sid,name,cfg)), \
                     patch.object(mesh_wg_route_profile,"_runtime",side_effect=lambda:nullcontext((call,table))):
                    result=mesh_wg_retirement.retire(path,ident,previous)
                assert not path.exists()
                backups=list((root/"mesh-wireguard-retired").glob("*.json"))
                assert len(backups)==1 and backups[0].read_bytes()==original
                del states[sid][ident]
                return result
            if verb in {"create","start","delete"}:
                mutations.append((sid,ident,verb))
            if verb=="validate":
                if cfg["kind"]=="mesh-wireguard":
                    mesh_wg_profile.validate(cfg,ident)
                else:
                    mesh_wg_route_profile.validate(cfg,ident)
            elif verb=="create":
                assert ident not in states[sid]
                states[sid][ident]=cfg
            elif verb=="start":
                body=states[sid][ident]
                if body["kind"]=="mesh-wireguard":
                    if use_systemd:
                        real_start(sid,ident,body)
                    else:
                        mesh_wg_profile.execute(body,ident,True,runner(sid))
                    if fail[0] and sid=="lab-peer":
                        raise RuntimeError("Simulated lost start acknowledgement")
                elif body["kind"] in {"mesh-wg-route-address","mesh-wg-route-select"}:
                    static_route(sid,ident,body,True)
                    if sid=="lab-peer" and fail_selector[0] and body["kind"]=="mesh-wg-route-select":
                        raise RuntimeError("Simulated lost route selector acknowledgement")
                else:
                    raise RuntimeError("Unexpected lab profile")
            elif verb=="delete":
                body=states[sid][ident]
                assert body==previous
                if body["kind"]=="mesh-wireguard":
                    if use_systemd:
                        real_stop(sid,ident,body)
                    else:
                        mesh_wg_profile.execute(body,ident,False,runner(sid))
                else:
                    static_route(sid,ident,body,False)
                del states[sid][ident]
            else:
                raise RuntimeError("Unexpected lab action")
            return {"ok":True}

        actual_verify=panel.mesh_wg_verify_host
        verify_lock=threading.Lock()
        def verify(sid,checks):
            ns=namespaces[sid]
            seen.append((sid,tuple(row["routed"] for row in checks)))
            def probe(argv,**kwargs):
                return ns_run(ns,*argv,check=False)
            with verify_lock, patch.object(panel,"ip_json",side_effect=lambda *args:json.loads(ns_ip(ns,"-json",*args).stdout)), \
                 patch.object(panel,"subprocess",SimpleNamespace(run=probe)):
                return actual_verify(checks)

        def remote(server,payload):
            assert payload["op"]=="mesh-wg-verify"
            return verify(server["id"],payload["checks"])

        with patch.object(mesh_wg_profile,"require_lab_opt_in"), \
             patch.object(panel,"server_rows",return_value=list(servers.values())), \
             patch.object(panel,"routed_mesh_wireguard_preflight",return_value=(plan,servers,facts,reservations)), \
             patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=lambda sid,*args,**kw:{
                 k:{"config":v} for k,v in states[sid].items()}), \
             patch.object(panel,"_routed_mesh_keypair",side_effect=lambda sid,servers:keys[sid]), \
             patch.object(panel,"_routed_mesh_profile_action",side_effect=action), \
             patch.object(panel,"mesh_wg_verify_host",side_effect=lambda checks:verify("local",checks)), \
             patch.object(panel,"server_remote",side_effect=remote):
            # A matching kernel XFRM device blocks Apply even with inactive
            # service metadata. Do not query swanctl or write/delete profiles.
            peer_ns=namespaces["lab-peer"]
            ns_ip(peer_ns,"link","add","legacy-xfrm","type","xfrm","dev","base","if_id","171")
            try:
                panel.mesh_apply_process(([],{}),False,lambda phase:None)
            except MeshWireGuardApplyError as err:
                assert err.phase=="preflight" and not err.incomplete
            else:
                raise AssertionError("A matching live XFRM device must block Apply")
            assert not mutations
            assert states=={"local":{},"lab-peer":{"rmesh-ipsec-lab":legacy}}
            first(peer_ns,"-details","link","show","dev","legacy-xfrm")
            ns_ip(peer_ns,"link","del","legacy-xfrm")
            try:
                panel.mesh_apply_process(([],{}),False,lambda phase:None)
            except MeshWireGuardApplyError as err:
                assert err.phase=="stage_links" and not err.incomplete
            else:
                raise AssertionError("A lost start acknowledgement must roll back")
            assert states=={"local":{},"lab-peer":{"rmesh-ipsec-lab":legacy}}
            for ns in namespaces.values():
                links=json.loads(ns_ip(ns,"-json","link","show").stdout)
                assert not any(row["ifname"].startswith("amw") for row in links)
                util["probe"](ns,base[next(sid for sid in nodes if namespaces[sid]==ns)].peer,"base")
            esp_after_rollback=assert_esp_advanced(esp_before_apply)
            fail[0]=False
            fail_selector[0]=True
            try:
                panel.mesh_apply_process(([],{}),False,lambda phase:None)
            except MeshWireGuardApplyError as err:
                assert err.phase=="activate_static_routes" and not err.incomplete,err
            else:
                raise AssertionError("A lost selector acknowledgement must roll back")
            assert states=={"local":{},"lab-peer":{"rmesh-ipsec-lab":legacy}}
            esp_after_rollback=assert_esp_advanced(esp_after_rollback)
            fail_selector[0]=False
            result=panel.mesh_apply_process(([],{}),False,lambda phase:None)
            assert result=={"ok":True,"nodes":2,"link_endpoints":2,
                            "links":1,"backend":"wireguard-static","forwarding_verified":True,"cleanup_warnings":[]}
            for sid in nodes:
                assert (sid,("static",)) in seen,(sid,seen)
                assert {"rmesh-wg-route-address","rmesh-wg-route-select"} <= set(states[sid])
                assert not any(row.get("kind")=="mesh-bgp" for row in states[sid].values())
            assert states["lab-peer"]["rmesh-ipsec-lab"]==legacy
            # No silent retirement at Apply. Exercise the independent retirement action.
            receipt=action("lab-peer",servers,"rmesh-ipsec-lab","mesh-legacy-cold-retire",previous=legacy)
            assert receipt["retired"] and receipt["rollback_saved"]
            assert "rmesh-ipsec-lab" not in states["lab-peer"]
            changes=len(mutations)
            status=panel.routed_mesh_status()
            assert status["backend"]=="wireguard-static" and status["state"]=="verified",status
            assert status["forwarding_verified"] and status["active_link_count"]==1,status
            assert status["verified_route_count"]==2,status
            repeated=panel.mesh_apply_process(([],{}),False,lambda phase:None)
            assert repeated["routes_changed"]==0 and repeated["forwarding_verified"],repeated
            assert len(mutations)==changes,mutations
            esp_after_apply=assert_esp_advanced(esp_after_rollback)
            # Add a new real IPIP carrier to an existing Mesh. Prefer its
            # deterministic link ID so these checks exercise a live route move.
            base_id=profile_id(link)
            for i in range(256):
                tunid=f"incremental-ipip-{i}"
                link_id="link-"+format(zlib.crc32(tunid.encode()) & 0xffffff,"06x")
                if profile_id(link_id)<base_id:break
            else:raise AssertionError("Could not select the deterministic preferred edge")
            added_id=profile_id(link_id)
            active=[True]
            extra={}
            new_keys={}
            for i,sid in enumerate(nodes):
                ns=namespaces[sid]
                wan,far=f"192.0.2.{i+3}",f"192.0.2.{4-i}"
                here,there=f"10.8.1.{i+1}",f"10.8.1.{2-i}"
                ns_ip(ns,"addr","add",wan+"/24","dev",wire[sid])
                ns_ip(ns,"link","add","base2","type","ipip","local",wan,"remote",far)
                ns_ip(ns,"addr","add",here+"/30","dev","base2")
                ns_ip(ns,"link","set","base2","mtu","1380","up")
            for i,sid in enumerate(nodes):
                ns=namespaces[sid]
                here,there=f"10.8.1.{i+1}",f"10.8.1.{2-i}"
                util["probe"](ns,there,"base2")
                extra[sid]=verify_underlay("base2",here,there,
                    link=first(ns,"-details","link","show","dev","base2"),
                    address=first(ns,"-4","addr","show","dev","base2"),
                    route=first(ns,"-4","route","get",there,"from",here))
                secret=run("wg","genkey").stdout.strip()
                new_keys[sid]=dict(private_key=secret,public_key=run("wg","pubkey",data=secret+"\n").stdout.strip())
            edge=dict(id=link_id,a=a,b=b,up=True,locals={a:"10.9.0.0",b:"10.9.0.1"},
                      underlay={sid:dict(tunnel_id=tunid,source=v.local,endpoint=v.peer) for sid,v in extra.items()})
            before_add={sid:states[sid][base_id].copy() for sid in nodes}
            ips={sid:states[sid]["rmesh-wg-route-address"]["manifest"]["source"] for sid in nodes}
            def live(*args,**kwargs):
                return {**plan,"links":[*plan["links"],*([edge] if active[0] else [])],
                        "address_pools":{**plan["address_pools"],"link_pool":"10.9.0.0/16"}}
            def registry(sid):
                data=json.loads(ns_ip(namespaces[sid],"-json","link","show").stdout)
                return {"interfaces":[row["ifname"] for row in data],
                        "base_tunnels":[dict(id=tunid,device="base2")] if active[0] else []}
            def attest(sid,request):
                assert request==[dict(id=link_id,tunnel=tunid,source=extra[sid].local,endpoint=extra[sid].peer)]
                util["probe"](namespaces[sid],extra[sid].peer,"base2")
                return dict(ok=True,evidence={link_id:asdict(extra[sid])},reservations={**reservations[sid],
                    "interfaces":registry(sid)["interfaces"]})
            def remote_after(server,payload):
                sid=server["id"]
                if payload["op"]=="network-info":return registry(sid)
                if payload["op"]=="mesh-wg-host-check":return attest(sid,payload["links"])
                return remote(server,payload)
            def route_write(sid,servers,request):
                assert request["action"]=="mesh-route-reconcile"
                ident=request["id"]
                ns=namespaces[sid]
                old=states[sid][ident]
                assert old==request["previous"]
                prefix,replacement=request["prefix"],request["replacement"]
                updated={**old,"manifest":destination_route_manifest(old["manifest"],old["table"],prefix,replacement)}
                def read_table(table):
                    return json.loads(ns_ip(ns,"-4","-json","route","show","table",str(table)).stdout)
                with patch.object(mesh_wg_route_profile,"require_lab_opt_in"), \
                     patch.object(mesh_wg_route_profile,"_runtime",side_effect=lambda:nullcontext(
                        (lambda args:ns_ip(ns,*args).stdout,read_table))):
                    mesh_wg_route_profile.reconcile_address_routes(old,updated,prefix,replacement)
                states[sid][ident]=updated
                states[sid]["rmesh-wg-route-select"]={**updated,"kind":"mesh-wg-route-select"}
                return dict(ok=True,config=updated)
            with patch.object(panel,"routed_mesh_live_plan",side_effect=live), \
                 patch.object(panel,"rows",side_effect=lambda:registry(a)["base_tunnels"]), \
                 patch.object(panel,"network_snapshot",side_effect=lambda:registry(a)), \
                 patch.object(panel,"tunnel_interface",side_effect=lambda row:row["device"]), \
                 patch.object(panel,"mesh_wg_host_check",side_effect=lambda requests,**kw:attest(a,requests)), \
                 patch.object(panel,"_routed_mesh_keypair",side_effect=lambda sid,_:new_keys[sid]), \
                 patch.object(panel,"_routed_mesh_profile_call",side_effect=route_write), \
                 patch.object(panel,"server_remote",side_effect=remote_after):
                addition=panel.mesh_apply_process(([],{}),True,lambda phase:None)
                assert (addition["links_added"],addition["routes_changed"])==(1,2),addition
                for sid in nodes:
                    assert states[sid]["rmesh-wg-route-address"]["manifest"]["routes"][0]["device"]==states[sid][added_id]["interface"]
                    assert states[sid][base_id]==before_add[sid]
                    assert states[sid][added_id]["inner_local"]!=states[sid][base_id]["inner_local"]
                    ns_ip(namespaces[sid],"link","del","base2")
                active[0]=False
                removal=panel.mesh_apply_process(([],{}),True,lambda phase:None)
                assert (removal["links_removed"],removal["routes_changed"])==(1,2),removal
                assert removal["status"]["verified_route_count"]==2,removal
                for sid in nodes:
                    assert added_id not in states[sid] and states[sid][base_id]==before_add[sid]
                    assert states[sid]["rmesh-wg-route-address"]["manifest"]["source"]==ips[sid]
            assert_esp_advanced(esp_after_apply)
        print("Standard panel Apply worker (static WireGuard): verified forwarding over untouched ESP before retiring only the cold Mesh record and keeping an exact rollback copy.")


if __name__=="__main__":
    main()
