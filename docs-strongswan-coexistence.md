# strongSwan: MMD and AvaMesh on one machine

> This is a coexistence guide for standalone IKEv2/IPsec tunnels beside another VPN deployment. New WireGuard Mesh deployments are covered by the [Mesh readiness guide](docs/mesh-wireguard-readiness-fa.md).

## Supported today
The preflight is always on. Central → Servers → **بررسی IPsec** is read-only.
A remote install and the local release updater also check before mutating
services. They refuse a redirected system IPsec library tree, a broken or
external IPsec library link, an active/enabled legacy starter, or an IKE socket
whose owner is not the standard system charon daemon. A clean preflight is not
a tunnel health check. An already-running compatible system daemon is not
automatically restarted by the installer.

## Same-machine coexistence design (not provisioned)
Leave MMD's daemon, system links, configuration, socket, IPs, routing and service
completely unchanged. Put the AvaMesh daemon on a dedicated Linux network
namespace (or a small VM on the same host) with its own address reachable from the
AvaMesh peers. Give it its own distro-compatible binary and entire library/plugin
tree, its own strongSwan and swanctl config and credentials, a private filesystem
VICI socket, and separately scoped XFRM state and routes. Do not mix the Ubuntu
binary with MMD's musl build. Do not change the global dynamic linker search path.

The AvaMesh control path must send only its commands to the isolated VICI
socket, and apply AvaMesh's interface, XFRM, and routing operations to that same
network context. Audit native IPsec profiles and routed Mesh/BGP together;
only swapping the daemon does not isolate a mesh. Provide a separately
reachable endpoint and preserve UDP 500/4500 for MMD. Reusing the same public IP
for both default listeners is not a supported design. A custom NAT-T port may
be feasible only with explicit peer support and a successful staged test, not
an automatic fallback.

Acceptance: with disposable Linux peers and separate endpoints, establish MMD
and AvaMesh concurrently, pass bidirectional traffic on both, rekey each,
restart and stop the AvaMesh instance without affecting MMD, test bad
config/collision, and verify rollback removes only the isolated AvaMesh
resources. A real production deployment also requires confirming the usable
second address and the existing network topology. Never disable, restart, or
overwrite MMD during staging or cutover.

References: [Linux network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html);
[strongSwan configuration](https://docs.strongswan.org/docs/latest/config/strongswanConf.html);
[NAT-T and custom ports](https://docs.strongswan.org/docs/latest/features/natTraversal.html).

## New native IKEv2 pairs: alternate-port backend

The new pair workflow selects a common random UDP port in 46000–48999, excludes
saved ports, checks bind availability on both endpoints, and verifies that the
new daemons own the sockets before confirming. It installs the responder
first and verifies bidirectional traffic through the new XFRM interfaces.
Existing profiles, Mesh IKEv2, MMD, and UDP 500/4500 are not modified.

Run the same compatible Tunnel Manager build at both ends. On a coexistence
host, supply a verified matching distro userspace under
`/opt/avamesh-ipsec-isolated/image/usr`; the daemon and control client see the
private libraries through a mount private to their own processes. The default
VICI socket and config files are never used by the new profiles. The host
firewall/hosting network must allow the allocated UDP port between the two
outer addresses; this workflow does not change firewall policy. The legacy
installer preflight remains in force and is not bypassed by this feature.

Use `python3 scripts/check-ike-pair.py` for the controller checks and
`sudo python3 scripts/check-isolated-ike-linux.py` for a disposable two-peer
Linux test (systemd, netns, XFRM and compatible strongSwan required).

## Panel-only update for an existing MMD node

An installed node with the known vpn-ui/MMD layout can update its panel
even when the private AvaMesh IPsec engine is missing or unusable. This mode
never invokes apt, starts or restarts system strongSwan, writes shared swanctl
config, or changes the host firewall, HAProxy, Backhaul or Xray runtimes.
Unknown layouts and fresh installations with a conflict are still rejected.

The check reports the private IKEv2 engine separately. A new IKEv2 pair will
not allocate ports or create either endpoint unless both private runtimes are
ready. Legacy IPsec profiles are not migrated. Once selected, the protected
installer will not fall back to a normal package install if the layout changes.

Test in a disposable Linux namespace:
`unshare -Ur sh scripts/check-isolated-mmd-update.sh`.
