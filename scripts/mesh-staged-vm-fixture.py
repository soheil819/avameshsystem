#!/usr/bin/env python3
"""CI guest only: seed a paused lab lease and check real reboot forwarding."""
import json
import os
from pathlib import Path
import subprocess as sp
import sys
import time

# The fresh test VM is explicitly identified by its immutable NoCloud instance.
if (os.geteuid() != 0 or Path("/var/lib/cloud/data/instance-id").read_text().strip()
        != "ava-mesh-staged-vm" or Path("/etc/hostname").read_text().strip() != "ava-mesh-staged-vm"):
    raise SystemExit("Disposable AvaMesh test guest required")
RUNTIME=Path("/opt/tunnelmgr/tunnelmgr")
sys.path.insert(0,str(RUNTIME))
import mesh_wg_cold_boot as boot
import mesh_wg_profile as wg
from mesh_wg_route_profile import _runtime, execute

CFG=Path("/etc/tunnelmgr")
NETWORK=CFG/"network"
BASE_UNIT="ava-mesh-ci-carrier.service"
NS="ava-mesh-ci-peer"
LOCAL="10.204.0.1"
PEER="10.204.0.2"
POOL="10.204.0.0/24"
ID="rmesh-wg-abc01234"
DEVICE="amwabc01234"
LINK_UNIT=f"tunnelmgr-network@{ID}.service"
ROOT=Path("/var/lib/ava-mesh-ci-fixture")
BASE="avacibase"


def cmd(*args, data=None, check=True):
    return sp.run(args,input=data,text=True,capture_output=True,check=check,timeout=40).stdout.strip()


def ip(*args):
    return cmd("/usr/sbin/ip",*args)


def peer(*args,data=None):
    return cmd("/usr/sbin/ip","netns","exec",NS,*args,data=data)


def write(path,body):
    with path.open("x") as stream:
        stream.write(json.dumps(body))


def carrier():
    """Simulate a separately managed IPIP tunnel and its remote Mesh peer."""
    ip("netns","add",NS)
    ip("link","add","avacileft","type","veth","peer","name","avaciright")
    ip("link","set","avaciright","netns",NS)
    ip("addr","add","192.0.2.1/30","dev","avacileft")
    peer("ip","addr","add","192.0.2.2/30","dev","avaciright")
    ip("link","set","avacileft","up")
    peer("ip","link","set","avaciright","up")
    peer("ip","link","set","lo","up")
    ip("tunnel","add",BASE,"mode","ipip","local","192.0.2.1","remote","192.0.2.2","dev","avacileft")
    peer("ip","tunnel","add",BASE,"mode","ipip","local","192.0.2.2","remote","192.0.2.1","dev","avaciright")
    ip("addr","add","10.201.0.1/30","dev",BASE)
    peer("ip","addr","add","10.201.0.2/30","dev",BASE)
    ip("link","set",BASE,"mtu","1480","up")
    peer("ip","link","set",BASE,"mtu","1480","up")
    cmd("sysctl","-qw","net.ipv4.ip_forward=1")
    cfg=json.loads((ROOT/"peer.json").read_text())
    def call(program,args,data=None):
        return peer({"ip":"/usr/sbin/ip","wg":"/usr/bin/wg",
                   "nft":"/usr/sbin/nft","sysctl":"/usr/sbin/sysctl"}[program],*args,data=data)
    wg.execute(cfg,ID,True,call)
    peer("ip","addr","add",PEER+"/32","dev","lo")
    peer("ip","route","add",LOCAL+"/32","dev",DEVICE,"src",PEER)


COLD_ID="rmesh-ipsec-vm-fixture"
COLD={"kind":"ipsec-xfrm","if_id":171,"interface":"ipsecab"}


def arm(lease):
    os.umask(0o077)
    ROOT.mkdir(mode=0o700)
    assert not list(NETWORK.glob("rmesh-*")), "Fresh VM expected"
    # The release installer provisions only the cold-recovery capability.
    # Mesh itself must still be explicitly opted in, and no lease is armed.
    boot._require_marker(boot._BOOT_GATE,"The WireGuard Mesh cold recovery")
    assert boot._unit_file_state(boot._RECOVERY)=="disabled"
    assert not wg._GATE.exists(),"Mesh opt-in must remain explicit"
    markers=[wg._GATE]
    if lease=="borrowed":
        markers.extend((wg._MIGRATION_GATE,wg._PAUSE_GATE))
    for marker in markers:
        marker.touch(mode=0o600,exist_ok=False)
    left=dict(device=BASE,local="10.201.0.1",peer="10.201.0.2",mtu=1480)
    right=dict(device=BASE,local="10.201.0.2",peer="10.201.0.1",mtu=1480)
    local_key,remote_key=cmd("wg","genkey"),cmd("wg","genkey")
    local_pub=cmd("wg","pubkey",data=local_key+"\n")
    remote_pub=cmd("wg","pubkey",data=remote_key+"\n")
    profile=dict(kind="mesh-wireguard",interface=DEVICE,base_local=left,base_peer=right,
                 inner_local="10.203.0.0/31",inner_peer="10.203.0.1/31",mesh_pool=POOL,
                 slot=1,listen_port=40101,peer_port=40102,private_key=local_key,peer_key=remote_pub)
    remote={**profile,"base_local":right,"base_peer":left,"inner_local":profile["inner_peer"],
            "inner_peer":profile["inner_local"],"listen_port":40102,"peer_port":40101,
            "private_key":remote_key,"peer_key":local_pub}
    write(NETWORK/(ID+".json"),profile)
    write(ROOT/"peer.json",remote)
    # This independent fixture carrier is recreated at boot before the real
    # packaged local overlay instance. No production service is replaced.
    carrier_unit=Path("/etc/systemd/system")/BASE_UNIT
    carrier_unit.write_text(f"""[Unit]
Description=Disposable AvaMesh CI fixture carrier
Before={LINK_UNIT}
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/bin/python3 -B {Path(__file__).resolve()} carrier
[Install]
WantedBy=multi-user.target
""")
    carrier_unit.chmod(0o644)
    cmd("systemctl","daemon-reload")
    cmd("systemctl","enable","--now",BASE_UNIT)
    cmd("systemctl","enable","--now",LINK_UNIT)

    # Model the saved post-pause state of an already migrated node. We do not
    # start legacy BIRD/IPsec here; live cutover is covered by the other suite.
    old_net=dict(mesh_ip=LOCAL,mesh_pool=POOL)
    old=dict(bgp=dict(kind="mesh-bgp",bird_conf="fixture-not-executed",**old_net),
             routes=dict(kind="routes",routes=[],requires=["rmesh-ipsec-fixture"],**old_net))
    manifest=dict(source=LOCAL,pool=POOL,terminal="unreachable",
                  routes=[dict(prefix=PEER+"/32",via="10.203.0.1",device=DEVICE,edge="vm-fixture")])
    # Fresh installations use the same table and priority as the panel.
    # Retain the nondefault lease for borrowed-generation recovery coverage.
    table,priority=(54004,3204) if lease=="borrowed" else (54000,3200)
    address=dict(kind="mesh-wg-route-address",token="a"*24,manifest=manifest,table=table,priority=priority)
    if lease=="borrowed":
        write(NETWORK/"rmesh-bgp.json",old["bgp"])
        write(NETWORK/"rmesh-routes.json",old["routes"])
        ip("addr","add",LOCAL+"/32","dev","lo")
        lo=json.loads(ip("-json","link","show","dev","lo"))[0]
        address["borrowed"]=dict(device="lo",ifindex=lo["ifindex"],source=LOCAL)
        retired=CFG/"mesh-wireguard-retired"
        retired.mkdir(mode=0o700)
        write(retired/"routing-pause.json",dict(token=address["token"],old=old,phase="paused"))
        cmd("systemctl","enable",boot._ROUTES,boot._BGP)
    if lease=="fresh":
        # Model interruption after boot enrollment and before cold-record
        # retirement: a genuinely inactive, never-started old profile remains.
        write(NETWORK/(COLD_ID+".json"),COLD)
    selector={**address,"kind":"mesh-wg-route-select"}
    for cfg,ident in ((address,"rmesh-wg-route-address"),(selector,"rmesh-wg-route-select")):
        write(NETWORK/(ident+".json"),cfg)
        with _runtime() as (run,read_table):
            execute(cfg,ident,True,run,read_table)
    from profiles import manage
    ident="rmesh-wg-route-address"
    request=dict(op="profile",group="network",id=ident,action="mesh-wg-boot-arm",token=address["token"])
    try:
        manage({**request,"token":"f"*24},ident)
    except ValueError as error:
        assert "not this Mesh generation" in str(error),error
    else:
        raise AssertionError("A different lease token changed reboot policy")
    assert manage(request,ident)=={"ok":True,"armed":True,"token":address["token"]}
    if lease=="borrowed":
        names=("rmesh-bgp.json","rmesh-routes.json")
        original={name:(NETWORK/name).read_bytes() for name in names}
        assert boot._boot_operation(NETWORK,"archive-routing")=={
            "ok":True,"routing_retired":True,"rollback_saved":True}
        assert not any((NETWORK/name).exists() for name in names)
        assert boot._boot_operation(NETWORK,"restore-routing-files")=={
            "ok":True,"routing_files_restored":True}
        assert {name:(NETWORK/name).read_bytes() for name in names}==original
        assert boot._boot_operation(NETWORK,"archive-routing")["routing_retired"]
        assert not any((NETWORK/name).exists() for name in names)
    check(before=True)


def check(before=False):
    if not before:
        for attempt in range(35):
            if boot._state(boot._RECOVERY)=="active":
                break
            time.sleep(2)
        else:
            print(cmd("journalctl","-u",BASE_UNIT,"-u",LINK_UNIT,"-u",boot._RECOVERY,
                      "-n","30","--no-pager","-o","cat"),file=sys.stderr)
            raise RuntimeError("The installed Mesh recovery unit was not active after VM reboot")
        assert cmd("systemctl","show",boot._RECOVERY,"-p","Result","--value")=="success"
    assert boot._boot_status()==boot._TARGET
    assert all(boot._state(unit)=="inactive" for unit in (boot._ROUTES,boot._BGP,boot._BIRD))
    address=boot._load_lease(NETWORK)
    expected="lo" if address.get("borrowed") else "ama"+address["token"][:12]
    places=[(link["ifname"],row["prefixlen"]) for link in json.loads(ip("-json","-4","addr","show"))
            for row in link["addr_info"] if row["local"]==LOCAL]
    assert places==[(expected,32)],places
    if address.get("borrowed"):
        assert not (NETWORK/"rmesh-bgp.json").exists() and not (NETWORK/"rmesh-routes.json").exists()
        assert (CFG/"mesh-wireguard-retired"/"routing-archive.json").is_file()
    else:
        dummy=json.loads(ip("-json","-details","link","show","dev",expected))[0]
        assert dummy["linkinfo"]["info_kind"]=="dummy" and dummy["ifalias"]=="avamesh-address:"+address["token"]
        assert not (NETWORK/"rmesh-bgp.json").exists() and not (NETWORK/"rmesh-routes.json").exists()
    route=json.loads(ip("-json","-4","route","get",PEER,"from",LOCAL))[0]
    assert route["dev"]==DEVICE and str(route["table"])==str(address["table"])
    base=json.loads(ip("-json","-4","route","get","10.201.0.2","from","10.201.0.1"))[0]
    assert base["dev"]==BASE
    cmd("ping","-4","-n","-c","3","-W","2","-I",LOCAL,PEER)
    peer("ping","-4","-n","-c","3","-W","2","-I",PEER,LOCAL)
    if not address.get("borrowed") and not before:
        # Simulate the exact observed metadata loss in this disposable VM only.
        from mesh_wg_route_stage import route_specs,_rule_args
        from mesh_wg_route_profile import verify_live_generation
        guard_timer="tunnelmgr-mesh-wireguard-guard.timer"
        guard_service="tunnelmgr-mesh-wireguard-guard.service"
        cmd("systemctl","stop",guard_timer)
        try:
            manifest=address["manifest"];table=address["table"];priority=address["priority"]
            ip("-4","rule","del",*_rule_args(priority,manifest["pool"],table))
            ip("-4","route","del",*route_specs(manifest,table)[0])
            cmd("systemctl","start",guard_service)
            assert cmd("systemctl","show",guard_service,"-p","Result","--value")=="success"
            selector=json.loads((NETWORK/"rmesh-wg-route-select.json").read_text())
            assert verify_live_generation(address,selector)
            cmd("ping","-4","-n","-c","3","-W","2","-I",LOCAL,PEER)
        finally:
            cmd("systemctl","start",guard_timer)
        print("Fresh Mesh guard restored exactly the missing selector and terminal metadata in a disposable VM.")
        from mesh_wg_retirement import retire
        cold=NETWORK/(COLD_ID+".json")
        before_bytes=cold.read_bytes()
        assert retire(cold,COLD_ID,COLD)=={"ok":True,"retired":True,"rollback_saved":True}
        assert not cold.exists()
        backups=list((CFG/"mesh-wireguard-retired").glob(COLD_ID+".*.json"))
        assert len(backups)==1 and backups[0].read_bytes()==before_bytes
        print("Fresh Mesh reboot tolerated the independently confirmed cold XFRM record; exact archive verified.")
        verify_route_only_removal(address)
    print("Exact Mesh lease and real bidirectional WireGuard traffic confirmed over the independent IPIP carrier.")


def verify_route_only_removal(address):
    """Match the Core state after losing its last base tunnel, on a booted VM."""
    import mesh_removal as removal
    from mesh_wg_consent import VERSION
    from profiles import manage
    lease=dict(op="profile",group="network",id=removal.ADDRESS,action="mesh-route-reconcile",
               previous=address,prefix=PEER+"/32",replacement=None)
    updated=manage(lease,removal.ADDRESS)["config"]
    assert not updated["manifest"]["routes"]
    original_link=json.loads((NETWORK/(ID+".json")).read_text())
    assert manage(dict(op="profile",group="network",id=ID,action="delete",previous=original_link),ID)["ok"]
    assert not (NETWORK/(ID+".json")).exists()
    assert cmd("ping","-4","-n","-c","1","-W","2","-I",BASE,"10.201.0.2")
    expected=removal.inventory("active")
    req=dict(op="mesh-removal",id="mesh",node="local",scope="active",version=VERSION,
             action="inspect",transaction="f"*64,digest=removal.digest(expected))
    assert set(expected)=={removal.ADDRESS,removal.SELECT}
    assert removal.handle(req)=={"state":"ready","boot":True}
    assert removal.handle(dict(req,action="remove"))=={"state":"removed"}
    assert not removal.inventory("active")
    assert boot._unit_file_state(boot._RECOVERY)=="disabled"
    assert not any(rule.get("priority")==address["priority"] for rule in json.loads(ip("-json","-4","rule","show")))
    assert not any(row["local"]==LOCAL for device in json.loads(ip("-json","-4","addr","show"))
                   for row in device["addr_info"])
    assert cmd("ping","-4","-n","-c","1","-W","2","-I",BASE,"10.201.0.2")
    assert removal.handle(dict(req,action="restore"))=={"state":"restored"}
    assert removal.inventory("active")==expected
    assert removal.handle(dict(req,action="inspect"))=={"state":"ready","boot":True}
    print("Route-only Core: verified reversible Mesh cleanup and untouched base carrier.")


if __name__=="__main__":
    actions={"arm-borrowed":lambda:arm("borrowed"),"arm-fresh":lambda:arm("fresh"),
             "carrier":carrier,"verify":check}
    actions[sys.argv[1]]()
