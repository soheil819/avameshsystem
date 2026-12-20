# avameshsystem operator guide

[Project home](../../README.md) · [English](en.md) · [فارسی](fa.md) · [Русский](ru.md) · [简体中文](zh-CN.md)

Current releases: [`epsilon.23`](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.23) **Stable** and [`epsilon.24`](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.24) **Beta**. The Beta adds Russian and Simplified Chinese to the web panel alongside Persian and English. Choose the interface language in **Settings → Panel language**.

![AvaMeshSystem dashboard with sample server data](../media/panel-overview-en.jpg)

## What the panel manages

| Page | Capabilities |
| --- | --- |
| Overview | Server and tunnel health, topology and world map, live CPU, RAM, swap and disk use, interface upload and download rates, uptime and recent tunnel status. Live samples carry freshness and reachability indicators. |
| Servers | SSH enrollment, connection testing, manager installation and upgrades, version and service status, dependency synchronization, location and map placement, and per-node Telegram resource report settings. The controller can use a direct, jump-host or Xray SSH route. A managed node can inspect the shared inventory and request a route change for its own SSH path, which is tested before it is saved. |
| Tunnels | Paired creation, configuration and MTU edits, health checks, ping, service state, received and sent traffic, eligible iperf3 tests and start/stop/restart/delete controls. A two-endpoint rebuild validates both configurations, journals the old state and attempts rollback if replacement fails. |
| Mesh map | Topology, route preview, application, verification and repair. New Mesh deployments use a WireGuard overlay over eligible active L3 tunnels. Mesh route removal does not remove the underlying tunnels. |
| Port forwarding | HAProxy TCP listeners on the controller or a managed node, with tunnel peers or Mesh destinations, weights, optional PROXY protocol v2, health checks and listener/backend counters. |
| Proxy lines | Import and manage Xray outbounds, route SSH through a proxy line, and bind TCP or UDP forwards through a selected line on the controller or a managed node. |
| Users and settings | Viewer, operator and administrator roles, account passwords and themes, TLS certificate management, optional TOTP, Telegram integration, GitHub connection and update controls. Viewers inspect permitted data. Operators can also create and operate tunnels. Administrative configuration and deployment require an administrator. |

Managed nodes show controller-applied HAProxy and Xray configuration read-only, with local status where available. A listening Xray port confirms a local bind. Test connectivity to the configured destination separately.

![AvaMeshSystem tunnel inventory with example links](../media/panel-tunnels-en.jpg)

## Tunnel, proxy and forwarding types

| Family | Available modes |
| --- | --- |
| Backhaul | Linux TUN with TCP, TCPMux, X-TCPMux, WS, WSS, WSMux, WSSMux, X-WSMux or AnyTLS carriers. Raw IPX is a separate encapsulation. New Backhaul links are paired by the controller. |
| Pango Core | L3 TUN over TCP, UDP, DNS/UDP, SSH/TCP, PGprotocol-NUM1, NUM2 or NUM3, plus raw IPX profiles for ICMP, IPIP, OSPF, GRE, AH and ESP. No-TUN L4 forwarding supports TCP forward, TLS, WS, WSS, XHTTP and XHTTPS. Direct and reverse roles are available where applicable. Dualway applies to TCP or UDP TUN only. |
| Linux native | GRE, IPIP, GRETAP, Geneve, VXLAN, 6to4, ISATAP, GRE FoU, IPIP FoU, SIT FoU and L2TPv3. ERSPAN is a monitor-only profile supported by the backend and absent from the current creation selector. |
| VPN and IPsec | WireGuard, OpenVPN, full IPsec with IKEv2, ESP over UDP (NAT-T), and raw ESP. OpenConnect/ocserv has legacy runtime code. The panel removed OpenConnect from the creation selector and its pair endpoint returns HTTP 410. |
| Managed Xray | VLESS, VMess and Trojan share links. Xray provides a local SOCKS endpoint for management SSH and TCP or UDP listeners for explicit destination forwards. |
| HAProxy | TCP forwarding with least connections, round robin, source IP, consistent source-IP hash, random, or first healthy backend for failover. |

Use an eligible L3 link for routed Mesh. ERSPAN mirrors traffic, and Pango No-TUN works at L4. Several native encapsulations carry traffic without encryption. Choose WireGuard, OpenVPN or IPsec when the link needs encryption.

Managed Xray accepts TCP/RAW, WebSocket, gRPC, HTTPUpgrade, XHTTP and mKCP transports. It handles TLS and compatible REALITY links. The HAProxy statistics and Prometheus endpoints are documented separately. [HAProxy stats](../haproxy-stats.md)

## Install on the controller

Use **Debian 12+ or Ubuntu 24.04+** as a baseline with APT-provided **Python 3.11+**, systemd, a Linux kernel with the network modules required by your chosen protocols, and root or sudo access. Use **amd64** for the bundled Backhaul/Pango cores. The managed Xray installer supports amd64 and arm64. The host needs access to APT repositories and, for standalone Xray installation, to the official Xray release assets.

The installer updates APT package metadata and installs dependencies such as HAProxy, WireGuard tools, OpenVPN, strongSwan, BIRD 2, and iperf3, and can create a persistent **512 MiB** swap file when no swap is active. It adds a TCP 8765 rule if UFW is active. Configure the provider firewall separately. HAProxy also binds TCP 18404 for statistics and Prometheus. Restrict that port to monitoring clients because the `/metrics` endpoint is unauthenticated.

### One-line install from a verified archive

Run one of the following lines as a regular user with sudo access on the intended Linux server. Install `curl`, GNU `tar`, and an OpenSSH `ssh-keygen` that supports signature verification. Put your independently trusted `avaTUN-release-allowed-signers` file in your home directory, or set `AVAMESH_ALLOWED_SIGNERS` to its path. Do not fetch a trust key from the release being verified. No GitHub login is needed for public downloads. The archive is verified before extraction and before the installer is run with sudo.

**Stable `epsilon.23`**

```bash
( set -eu; umask 077; tag=epsilon.23; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

**Beta (opt-in) `epsilon.24`**

```bash
( set -eu; umask 077; tag=epsilon.24; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

After installation, choose **Stable** or **Beta** under **Settings → Panel update**. Switching channels does not update or roll back automatically. Never pipe a script from the mutable `main` branch to a privileged shell.

### Sign in and secure access

Where certificate issuance is configured, follow the HTTPS panel instructions for that installation; Certbot is not a mandatory dependency.

1. Save the random password printed for `admin` on a fresh install. Existing accounts keep their passwords. Keep installer output private.
2. Check both services and the loopback health endpoint:

   ```bash
   sudo systemctl is-active tunnelmgr.service tunnelmgr-privd.service
   curl -fsS http://127.0.0.1:8765/health
   ```

   If a service fails, inspect `sudo journalctl -u tunnelmgr.service -u tunnelmgr-privd.service -n 100 --no-pager`.
3. Bootstrap through SSH from your workstation using `ssh -N -L 8765:127.0.0.1:8765 user@panel.example.com`, replacing the example host and username. Open `http://127.0.0.1:8765` locally. Direct remote panel access requires HTTPS by default and starts with a self-signed certificate. In **Settings → TLS certificate**, enter a DNS name pointing at the server and an ACME contact email, free and open TCP 80 for issuance and renewal, and issue a certificate. Then open `https://panel.example.com:8765` using your own name. Limit TCP 8765 to the intended management clients.
4. Set a new password if needed through the account UI or the command below. Enroll TOTP in **Account security** over HTTPS. TOTP enrollment is optional by default. Set `TUNNELMGR_REQUIRE_ADMIN_TOTP=1` in a `tunnelmgr.service` systemd drop-in to require it for admins, then restart the service.

   ```bash
   sudo -u tunnelmgr env TUNNELMGR_HOME=/var/lib/tunnelmgr \
     python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py account password admin
   ```

Program files live in `/opt/tunnelmgr`, private application state in `/var/lib/tunnelmgr`, tunnel configuration in `/etc/tunnelmgr`, and Telegram configuration in `/etc/avatun/telegram.json` when enabled. Back up these directories with restricted permissions before upgrades. Keep SSH private keys, bot tokens, proxy share links and tunnel credentials out of Git and logs.

## Enroll nodes and bring up a link

1. In **Servers**, add the host, SSH port and account, and select the management route. Allow SSH from the controller or selected jump path. Installation needs root or non-interactive sudo on the node. Provide a managed key or use the enrollment password once to install a key. The SSH password is discarded, and the panel stores private keys with mode `0600`.
2. Run the node installation and confirm that both ends report the intended tagged release. Allow the chosen tunnel protocol and listener between the peers at both host and provider firewalls. Raw IP protocols need IP protocol rules. UDP and TCP carriers need their corresponding port rules.
3. In **Tunnels**, choose the two endpoints, transport, roles and listener. Some paired types allocate unused private addresses and interfaces automatically. For types that prompt for addresses, verify the peer addresses and subnets against both hosts. Check the link's health, actual peer IP and latency before using it as a forwarding or Mesh path.
4. For Mesh, preview and apply routes on **Mesh map**, then check the verified route count and test traffic end to end. For HAProxy, confirm the destination service is bound to the peer or Mesh address and check the backend status. For Xray, import a single share link, choose a listener, network and destination, and test the resulting connection.

## Telegram

To enable the **Telegram bot**, create a bot with BotFather. In **Settings → Telegram bot**, enter its token and at least one allowed administrator's numeric Telegram user ID, then save. The panel configures the dedicated account and starts the service. Add viewer IDs for read-only access. Send `/start` from an allowed private chat. The bot uses polling until the configured panel domain has trusted TLS. Allow inbound TCP **8443** for the webhook and Mini App. Use `/app` once TLS is ready. Follow failures in `sudo journalctl -u avatun-telegram.service`.

The bot and Mini App show server and tunnel status, live resources and activity. The bot also sends outage/recovery alerts and daily reports. Administrators can use confirmed tunnel lifecycle operations, manage HAProxy forwards, inspect audit history and install a checked update. [Telegram commands and access details](../telegram.md)

## MCP and upgrades

Open **MCP connection** as an administrator for setup on macOS, Linux or Windows. Issue a short-lived, node-scoped token. Codex can inspect status and submit a tunnel creation request; the token issuer must approve it in the HTTPS panel. This workflow does not grant automatic execution.

For in-panel updates, connect a fine-grained GitHub token scoped to this repository with read-only **Metadata**, **Contents** and **Issues**. The panel updater requires the token even though manual release downloads are public. Use the update section in Settings to select the channel and check for a newer signed release. Back up state before updating. [GitHub Updates](../github-updates.md)

To remove an installation, run `sudo ./uninstall.sh` on the intended host from the checkout. Confirm with `REMOVE AVAMESHSYSTEM`. The uninstaller stops local managed services and removes application files and local state. Run it on each managed host you intend to remove and back up needed state first.
