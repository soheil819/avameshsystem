# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = [
#   "mcp==1.26.0",
#   "keyring==25.7.0; sys_platform == 'linux' or sys_platform == 'win32'",
# ]
# ///
import getpass
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import warnings

from mcp.server.fastmcp import FastMCP

CONFIG = Path(__file__).resolve().with_name("origin")
SERVICE = "AvaMeshSystem Codex approval MCP"
TOKEN = re.compile(r"ava_ai_[a-f0-9]{24}\.[A-Za-z0-9_-]{43}")
ORIGIN = re.compile(r"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?")
IDENT = re.compile(r"[A-Za-z0-9_.-]{1,80}")
LIMIT = 512 * 1024
mcp = FastMCP("AvaMeshSystem")


def validate_origin(s):
    if not ORIGIN.fullmatch(s):
        raise ValueError("Enter the HTTPS panel origin only (no path, credentials or trailing slash).")
    u = urllib.parse.urlsplit(s)
    if u.port == 0:
        raise ValueError("Invalid port.")
    return s


def mac_keychain(origin, token=None):
    if token is not None:
        # Use stdin (not arguments/environment) for the secret. All interpolated
        # fields are fixed or validated to exclude quote and command delimiters.
        command = f'add-generic-password -U -a "{origin}" -s "{SERVICE}" -w "{token}"\n'
        subprocess.run(["/usr/bin/security", "-i"], input=command, text=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       check=True, timeout=20)
    p = subprocess.run(["/usr/bin/security", "find-generic-password", "-a", origin,
                        "-s", SERVICE, "-w"], capture_output=True, text=True, timeout=20)
    result = p.stdout.strip()
    if p.returncode or not TOKEN.fullmatch(result) or (token is not None and result != token):
        raise ValueError("AvaMesh token is not available in the login Keychain.")
    return result


STORE_NAMES = {
    "darwin": "macOS Keychain",
    "linux": "Secret Service (for example GNOME Keyring or KWallet with Secret Service enabled)",
    "win32": "Windows Credential Manager",
}


def platform_backend():
    # Select a native backend explicitly. Never invoke keyring's discovery,
    # keyrings.alt, any user-configured fallback, or a credential file.
    if sys.platform == "linux":
        from keyring.backends.SecretService import Keyring
    elif sys.platform == "win32":
        from keyring.backends.Windows import WinVaultKeyring as Keyring
    else:
        raise ValueError("This platform has no supported AvaMesh credential store.")
    return Keyring()


def credential(origin, token=None):
    origin = validate_origin(origin)
    if token is not None and not TOKEN.fullmatch(token):
        raise ValueError("Invalid AvaMesh AI token format.")
    if sys.platform not in STORE_NAMES:
        raise ValueError("This platform has no supported AvaMesh credential store.")
    try:
        if sys.platform == "darwin":
            result = mac_keychain(origin, token)
        else:
            store = platform_backend()
            if token is not None:
                store.set_password(SERVICE, origin, token)
            result = store.get_password(SERVICE, origin)
    except Exception:
        raise ValueError(f"Could not access {STORE_NAMES[sys.platform]}. Unlock the credential store and retry.") from None
    if not isinstance(result, str) or not TOKEN.fullmatch(result) or (token is not None and result != token):
        raise ValueError(f"No valid AvaMesh token in {STORE_NAMES[sys.platform]}. Run setup again.")
    return result


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def flag(value):
    if type(value) is not bool:
        raise ValueError("Unexpected topology response.")
    return value


def name(value):
    if type(value) is not str or not IDENT.fullmatch(value):
        raise ValueError("Unexpected topology identifier.")
    return value


def project(data):
    nodes = [{"id": name(n["id"]), "online": flag(n["online"])} for n in data["nodes"]]
    allowed = {n["id"] for n in nodes}
    tunnels = [{"id": name(t["id"]), "node": name(t["node"]), "transport": name(t["transport"])}
               for t in data["tunnels"] if t["node"] in allowed]
    mesh = data["mesh"]
    edges = [{"a": name(e["a"]), "b": name(e["b"]), "active": flag(e["active"])}
             for e in mesh["links"] if e["a"] in allowed and e["b"] in allowed]
    return {"nodes": nodes, "tunnels": tunnels, "mesh": {"stale": flag(mesh["stale"]), "links": edges}}


def api(origin, token, path, payload=None):
    if not TOKEN.fullmatch(token):
        raise ValueError("Invalid AvaMesh AI token format.")
    if path not in ("/api/v1/ai/topology", "/api/v1/ai/plans") and not re.fullmatch(r"/api/v1/ai/plans/[a-f0-9]{24}", path):
        raise ValueError("Unsupported API path.")
    if payload is not None and path != "/api/v1/ai/plans":
        raise ValueError("Unsupported write operation.")
    headers = {"Authorization": "Bearer " + token, "Accept": "application/json"}
    if payload is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(validate_origin(origin) + path,
        headers=headers, data=json.dumps(payload).encode() if payload is not None else None,
        method="POST" if payload is not None else "GET")
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(),
                                         urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with client.open(request, timeout=8) as response:
            if response.headers.get_content_type() != "application/json":
                raise ValueError("Panel did not return JSON.")
            body = response.read(LIMIT + 1)
    except urllib.error.HTTPError as ex:
        raise ValueError(f"AvaMesh API returned HTTP {ex.code}. Verify HTTPS and the token scope or expiry.") from None
    except OSError:
        raise ValueError("Could not reach AvaMesh over verified HTTPS.") from None
    if len(body) > LIMIT:
        raise ValueError("Response exceeded the size limit.")
    return json.loads(body)


def fetch(origin, token):
    try:
        return project(api(origin, token, "/api/v1/ai/topology"))
    except (TypeError, KeyError, json.JSONDecodeError):
        raise ValueError("Unexpected AvaMesh topology response.") from None


def connection():
    if not CONFIG.is_file():
        raise ValueError("Run one-time setup in a local terminal before using AvaMesh MCP.")
    origin = validate_origin(CONFIG.read_text().strip())
    return origin, credential(origin)


@mcp.tool(annotations={"readOnlyHint": True, "destructiveHint": False, "openWorldHint": True})
def avamesh_get_topology() -> dict:
    """Read allowed nodes' online status, tunnel inventory, and mesh-link status.
    No credentials, host addresses, forwarding settings, or write operations."""
    return fetch(*connection())


def plan_view(d):
    if d["operation"] != "tunnel.create" or d["state"] not in (
        "proposal_only", "running", "applied", "rejected", "needs_verification",
    ):
        raise ValueError("Unexpected AvaMesh tunnel proposal.")
    if not re.fullmatch(r"[a-f0-9]{24}", d["id"]):
        raise ValueError("Unexpected AvaMesh proposal ID.")
    return {"id": d["id"], "state": d["state"], "expires_at": int(d["expires_at"])}


@mcp.tool(annotations={"readOnlyHint": False, "destructiveHint": False, "openWorldHint": True})
def avamesh_propose_tunnel(tunnel_id: str, node_a: str, node_b: str, transport: str) -> dict:
    """Save a tunnel creation request for already registered nodes. The web administrator
    must review and explicitly approve it in the MCP tab. This never runs the change."""
    params = {k: name(v) for k,v in {"id": tunnel_id, "node_a": node_a,
                                      "node_b": node_b, "transport": transport}.items()}
    return plan_view(api(*connection(), "/api/v1/ai/plans",
                         {"operation": "tunnel.create", "parameters": params}))


@mcp.tool(annotations={"readOnlyHint": True, "destructiveHint": False, "openWorldHint": True})
def avamesh_get_tunnel_proposal(proposal_id: str) -> dict:
    """Read the status of an unexpired tunnel proposal created by this connection."""
    if not re.fullmatch(r"[a-f0-9]{24}", proposal_id):
        raise ValueError("Invalid AvaMesh proposal ID.")
    return plan_view(api(*connection(), "/api/v1/ai/plans/" + proposal_id))


def configure():
    if not sys.stdin.isatty():
        raise ValueError("Run setup in an interactive terminal so the token can be entered privately.")
    origin = validate_origin(input("AvaMesh panel HTTPS origin: ").strip().rstrip("/"))
    with warnings.catch_warnings():
        # getpass warns before falling back to an echoing prompt. Abort first.
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            token = getpass.getpass("AI token (hidden): ").strip()
        except getpass.GetPassWarning:
            raise ValueError("This terminal cannot hide the token. Use a different terminal.") from None
    view = fetch(origin, token)
    credential(origin, token)
    pending = CONFIG.with_suffix(".pending")
    old_umask = os.umask(0o077)
    try:
        pending.write_text(origin + "\n")
        pending.replace(CONFIG)
    finally:
        os.umask(old_umask)
    print(f"Verified AvaMesh API: {len(view['nodes'])} nodes, {len(view['tunnels'])} tunnels.")


if __name__ == "__main__":
    if sys.argv[1:] == ["setup"]:
        try:
            configure()
        except ValueError as e:
            sys.exit(str(e))
        except OSError:
            sys.exit("Could not save the panel origin in the connector directory.")
    elif not sys.argv[1:]:
        mcp.run(transport="stdio")
    else:
        sys.exit("Unknown command.")
