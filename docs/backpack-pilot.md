# BackPack experimental tunnel engine

AvaMeshSystem lists all 32 BackPack v2.1.0 mode entries in **Tunnels**. These
are selectable in the lab build subject to engine, dependency, address and
Linux capability preflights. Backhaul, Pango and OpenVPN are not used to carry
BackPack packets. The existing AvaMesh update channel is unchanged.

| Family | Modes |
|---|---|
| Reverse | TCP, TCPMux, WS, WS Mux, WSS, WSS Mux, Stealth, plain UDP, KCP + FEC, QUIC, Reverse PCK, xDiRvs |
| Experimental Reverse | Sudoku, Ledger, Tide, Chameleon |
| Direct | Direct PCK, xDi, SNI, Direct IP Spoofing with assigned source IPs only, MASQUE, GRE, IPv6 GRE, AmneziaWG |
| Linux kernel | FoU-GRE, XGRE, GUE-IPIP, IPIP, SIT |
| Managed HTTPS helpers | Native HTTP/2, XHTTP, Vision |

Reverse modes and both PCK modes use BackPack's own lab TUN command behind
a loopback mapping. Plain Reverse UDP uses authenticated QUIC DATAGRAM
instead of a stream. Its inner IPv4 MTU is capped at 1120, without IP packet
reassembly or a TCP fallback. The kernel and native layer-3 modes do not need
a second TUN process. GRE and kernel modes are unencrypted and require explicit
consent. SIT carries inner IPv6; IPv6 GRE names the outer address family.
Direct IP Spoofing is limited to source IPv4 addresses already assigned to the
corresponding managed node, and the node checks assignment again at startup.
It does not accept a spoofed address pool or an arbitrary third-party address.

## Prepare a disposable lab

1. Install the verified epsilon.26 Beta archive on the controller and both
   test nodes. Its installer packages the patched BackPack runtime and pinned
   helpers for Linux amd64. A stock upstream binary does not provide the
   integration's TUN overlay. See the [build sources and component versions](../vendor/backpack/SOURCES.md).
2. PCK requires the bundled libpcap-enabled build and the necessary Linux
   permissions. For kernel, ICMP and raw-IP modes, the host kernel must
   support the selected carrier.
3. Native HTTP/2 uses sing-box and NaiveProxy; XHTTP and Vision use Xray.
   Set an appropriate hostname for XHTTP. Vision requires confirmation that
   you control a reachable TLS endpoint. No insecure TLS override is offered.
4. In the panel choose **Tunnels → Create tunnel → BackPack**, two registered
   test nodes, a mode, and the outer listener direction where relevant.
   Allow the chosen endpoint over the actual carrier's protocol only between
   the intended nodes. Plain Reverse UDP uses both TCP and UDP on the
   BackPack control/transport port. The panel does not modify firewall rules
   itself; an upstream PCK engine may manage its own raw-carrier rules.
   Reverse host-wide BackPack tuning is explicitly disabled.

Both configurations are preflighted before startup. A failed second endpoint
can only be cleaned up using the current creation owner. Per-pair secrets
do not appear in inventory or API responses. The panel waits for local
devices and services; it still reports end-to-end reachability as unverified.
Test both endpoints before trying a real port forward or WireGuard link.
For IPv4 carriers with matching managed endpoints and working bound routes,
review the WireGuard Mesh preview and explicitly apply it to admit a new
BackPack underlay. SIT, IPv6 GRE and AmneziaWG are not admitted by this
revision. In-place settings edits of a BackPack pair are not supported.

## What was and wasn't tested

- 13 Reverse modes passed bidirectional packet tests through the real
  BackPack carriers using synthetic TUN packets. Plain UDP additionally
  passed bidirectional QUIC DATAGRAM tests at 24 and 1120 bytes.
- The WSS test rejected an untrusted CA; WSS/WSS Mux use pinned trust and
  do not go through legacy fallback in this integration.
- Real XHTTP and Vision helpers passed loopback payload tests. Native HTTP/2
  generated valid configurations with the official helper binaries, but the
  sandbox denies the sing-box server's netlink socket. Native data flow remains
  unverified without a separate Linux lab.
- TCP and UDP carried real WireGuard traffic bidirectionally in isolated
  network namespaces. A live two-node XGRE link was verified in Mesh with
  15 active links and 42 verified routes across the pilot network.
- The raw PCK/ICMP and remaining carrier modes were not all tested on live
  nodes. Treat them as experimental and begin with a disposable pair.

[Upstream BackPack v2.1.0](https://github.com/AminMGMT/BackPack/releases/tag/v2.1.0)
