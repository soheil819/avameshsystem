"""Loopback traffic through real pinned BackPack helpers; no host configuration changes."""
import argparse
from contextlib import ExitStack
import importlib.util
import ipaddress
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
import time
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("bp_fixture", Path(__file__).with_name("test-backpack-pair.py"))
f = importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
m,pair = f.manager,f.pair

def probe(binary, paths, mode):
    with tempfile.TemporaryDirectory(prefix="ava-bp-helper-") as tmp, ExitStack() as cleanup:
        paths=paths.resolve()
        root=Path(tmp)
        fxt=f.Fixture()
        payload=f.REQUEST | dict(backpack_carrier=mode,sni_domain="pilot.example.test",cover_authorized=True)
        pair.create(fxt,payload)
        def listener():
            s=socket.socket()
            s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            s.bind(("127.0.0.1",0));s.listen(16)
            return s
        with listener() as main, listener() as entry, listener() as outer, listener() as target, listener() as cover:
            a,b,c,d,e=(s.getsockname()[1] for s in (main,entry,outer,target,cover))
            target.settimeout(.3)
            def responder():
                while True:
                    try:
                        with target.accept()[0] as p:
                            p.settimeout(1)
                            data=p.recv(2048)
                            if data:p.sendall(data)
                    except (TimeoutError,OSError):
                        if target.fileno()<0:return
            thread=threading.Thread(target=responder,daemon=True);thread.start()
            for s in (main,entry,outer,cover):s.close()
            cover_identity=pair.credentials(ipaddress.IPv4Address("127.0.0.1"),"pilot.example.test")
            secrets=[]
            def run(args,name,cwd):
                log=(root/(name+".log")).open("w+");cleanup.callback(log.close)
                proc=subprocess.Popen([str(x) for x in args],cwd=cwd,stdout=log,stderr=subprocess.STDOUT)
                def stop():
                    if proc.poll() is None:proc.terminate()
                    try:proc.wait(timeout=4)
                    except subprocess.TimeoutExpired:proc.kill();proc.wait()
                cleanup.callback(stop)
                return proc
            if mode=="vision":
                (root/"cover.crt").write_text(cover_identity["server"]["outer_cert"])
                (root/"cover.key").write_text(cover_identity["server"]["outer_key"])
                run(["openssl","s_server","-accept",f"127.0.0.1:{e}","-cert","cover.crt",
                     "-key","cover.key","-alpn","h2","-tls1_3","-quiet"],"cover",root)
            if mode=="native":
                cover_identity=pair.credentials(ipaddress.IPv4Address("127.0.0.1"))
            else:
                cover_identity=pair.credentials(ipaddress.IPv4Address("127.0.0.1"),"pilot.example.test")
            lookup={"sing-box":next(paths.glob("sing-box-*/sing-box")),
                    "naive":next(paths.glob("naiveproxy-*/naive")),"xray":paths/"xray"}
            with patch.object(m,"CORE",binary),patch.object(m,"helper_binary",lambda c,r:
                lookup[("sing-box" if r=="server" else "naive") if c=="native" else "xray"]):
                for sid,original in fxt.entries.items():
                    cfg=dict(original)
                    side=cfg["mode"]
                    base=root/sid;base.mkdir()
                    cfg.update(host="127.0.0.1",listen_port=c,loop_port=b if side=="server" else d,target_port=d)
                    cfg["helper"].update(engine_port=a)
                    cfg["ca"]=cover_identity[side]["ca"]
                    if side=="server" and mode!="vision":
                        cfg.update(outer_cert=cover_identity["server"]["outer_cert"],outer_key=cover_identity["server"]["outer_key"])
                    secrets.extend(v for k,v in cfg["helper"].items() if k in ("uuid","private_key","password","short_id"))
                    secrets.append(cfg["token"])
                    body,_=m.render(cfg,base)
                    if mode=="vision" and side=="server":
                        # Only the test override; production accepts a user-controlled DNS name and port 443.
                        body=body.replace('target = "pilot.example.test:443"',f'target = "127.0.0.1:{e}"')
                    (base/"tunnel.toml").write_text(body)
                    for key in ("ca","outer_cert","outer_key"):
                        if key in cfg:(base/(key+".pem")).write_text(cfg[key])
                    run([binary,"-c","tunnel.toml"],sid,base)
            end=time.monotonic()+14
            message=("ava-backpack-"+mode).encode()
            while time.monotonic()<end:
                try:
                    with socket.create_connection(("127.0.0.1",b),timeout=.7) as sock:
                        sock.sendall(message)
                        if sock.recv(len(message))==message:
                            print(f"{mode}: loopback TCP forwarding through official helper PASS",flush=True)
                            return
                except OSError:pass
                time.sleep(.25)
            output="\n".join(f"{p.name}: {p.read_text(errors='replace')[-3500:]}" for p in root.glob("*.log"))
            for secret in secrets:output=output.replace(secret,"[redacted]")
            raise RuntimeError(f"{mode} did not forward a test message\n"+output)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backpack",required=True,type=Path)
    parser.add_argument("--helpers",required=True,type=Path)
    parser.add_argument("--mode",choices=("native","xhttp","vision"),action="append")
    args=parser.parse_args()
    failures=[]
    for mode in args.mode or ("native","xhttp","vision"):
        try:probe(args.backpack.resolve(),args.helpers,mode)
        except RuntimeError as err:
            print(err,flush=True)
            failures.append(mode)
    if failures:raise SystemExit(1)
