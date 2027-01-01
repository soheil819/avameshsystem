# avameshsystem operator guide

[Project home](../../README.md) · [English](en.md) · [فارسی](fa.md) · [Русский](ru.md) · [简体中文](zh-CN.md)

This guide covers avameshsystem **epsilon.34 Stable**. The public GitHub repository and release assets can be read without signing in. [Release and signed assets](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.34)

![avameshsystem (earlier UI) dashboard with synthetic server resource data](../screenshots/overview.jpg)

## What the panel manages

| Page | Capabilities |
| --- | --- |
| Overview | Server and tunnel health, topology and world map, live CPU, RAM, swap and disk use, interface upload and download rates, uptime and recent tunnel status. Live samples carry freshness and reachability indicators. |
| Servers | SSH enrollment, connection testing, manager installation and upgrades, version and service status, dependency synchronization, location and map placement, and per-node Telegram resource report settings. The controller can use a direct, jump-host or Xray SSH route. A managed node can inspect the shared inventory and request a route change for its own SSH path, which is tested before it is saved. |
| Tunnels | Paired creation, configuration and MTU edits, health checks, ping, service state, received and sent traffic, eligible iperf3 tests and start/stop/restart/delete controls. A two-endpoint rebuild validates both configurations, journals the old state and attempts rollback if replacement fails. |
| Mesh map | Topology, route preview, application, verification, repair and removal. The current WireGuard overlay uses eligible active L3 tunnels as its underlay. Removing the overlay preserves its base tunnels. [Current Mesh workflow](../mesh-wireguard-readiness-fa.md) |
| Port forwarding | HAProxy TCP listeners on the controller or a managed node, with tunnel peers or Mesh destinations, weights, optional PROXY protocol v2, health checks and listener/backend counters. |
| Proxy lines | Import and manage Xray outbounds, route SSH through a proxy line, and bind TCP or UDP forwards through a selected line on the controller or a managed node. |
| Users and settings | Viewer, operator and administrator roles, account passwords and themes, TLS certificate management, optional TOTP, Telegram integration, GitHub connection and update controls. Viewers inspect permitted data. Operators can also create and operate tunnels. Administrative configuration and deployment require an administrator. |

SOCKS5 (private-network only) and verified HTTPS proxy profiles can be bound to the SSH management connection of one registered, trusted node. They are not available for tunnel traffic or forwarding. [Details](../xray-proxy-lines.md#ssh-management-only-proxy-profiles)

Managed nodes show controller-applied HAProxy and Xray configuration read-only, with local status where available. A listening Xray port confirms a local bind. Test connectivity to the configured destination separately.

![avameshsystem (earlier UI) tunnel inventory with synthetic links](../screenshots/tunnels.jpg)

## Tunnel, proxy and forwarding types

| Family | Available modes |
| --- | --- |
| Backhaul | Linux TUN with TCP, TCPMux, X-TCPMux, WS, WSS, WSMux, WSSMux, X-WSMux or AnyTLS carriers. Raw IPX is a separate encapsulation. New Backhaul links are paired by the controller. |
| Pango Core | L3 TUN over TCP, UDP, DNS/UDP, SSH/TCP, PGprotocol-NUM1, NUM2 or NUM3, plus raw IPX profiles for ICMP, IPIP, OSPF, GRE, AH and ESP. No-TUN L4 forwarding supports TCP forward, TLS, WS, WSS, XHTTP and XHTTPS. Direct and reverse roles are available where applicable. Dualway applies to TCP or UDP TUN only. |
| Linux native | GRE, IPIP, GRETAP, Geneve, VXLAN, 6to4, ISATAP, GRE FoU, IPIP FoU, SIT FoU and L2TPv3. ERSPAN is a monitor-only profile supported by the backend and absent from the epsilon.34 creation selector. |
| VPN and IPsec | WireGuard, OpenVPN, full IPsec with IKEv2, ESP over UDP (NAT-T), and raw ESP. OpenConnect/ocserv has legacy runtime code. OpenConnect is not available in the creation selector; its retired pair endpoint returns HTTP 410. |
| Managed Xray | VLESS, VMess and Trojan share links. Xray provides a local SOCKS endpoint for management SSH and TCP or UDP listeners for explicit destination forwards. |
| HAProxy | TCP forwarding with least connections, round robin, source IP, consistent source-IP hash, random, or first healthy backend for failover. |

Use an eligible L3 link for routed Mesh. ERSPAN mirrors traffic, and Pango No-TUN works at L4. Several native encapsulations carry traffic without encryption. Choose WireGuard, OpenVPN or IPsec when the link needs encryption.

Managed Xray accepts TCP/RAW, WebSocket, gRPC, HTTPUpgrade, XHTTP and mKCP transports. It handles TLS and compatible REALITY links. The HAProxy statistics and Prometheus endpoints are documented separately. [HAProxy stats](../haproxy-stats.md)

## Install on the controller

Use **Debian 12+ or Ubuntu 24.04+** as a baseline with APT-provided **Python 3.11+**, systemd, a Linux kernel with the network modules required by your chosen protocols, and root or sudo access. Use **amd64** for the bundled Backhaul/Pango cores. The managed Xray installer supports amd64 and arm64. The host needs access to APT repositories and, for standalone Xray installation, to the official Xray release assets.

The installer installs missing runtime dependencies. On recognized MMD hosts it does not run APT. Certbot is optional and is needed only if the panel will issue its own Let's Encrypt certificate. If swap is inactive, the installer may create a persistent **512 MiB** swap file. If UFW is active it adds a TCP 8765 rule; configure the provider firewall separately. HAProxy also binds TCP 18404 for statistics and Prometheus. Restrict that port to monitoring clients because the `/metrics` endpoint is unauthenticated.

### Install the pinned checkout

Use a trusted checkout pinned to the release tag. The repository is public; no GitHub login is required to clone it. Review the source and verify its provenance before running the installer with privileges.

```bash
git clone --branch epsilon.34 --depth 1 https://github.com/soheil819/avameshsystem.git
cd avameshsystem
sudo ./install.sh
```

### Install the signed archive

Use the [signed archive procedure](../../README.md#easy-install-with-curl-no-git-clone), which downloads `epsilon.34`, verifies it against an independently trusted allowed-signers file and prints the installation command for review. A GitHub account or GitHub CLI is not required for public downloads. For an existing installation, back up configuration and state before proceeding; see [update details](../github-updates.md).

### Sign in and secure access

1. Save the random password printed for `admin` on a fresh install. Existing accounts keep their passwords. Keep installer output private.
2. Check both services and the loopback health endpoint:

   ```bash
   sudo systemctl is-active tunnelmgr.service tunnelmgr-privd.service
   curl -fsS http://127.0.0.1:8765/health
   ```

   If a service fails, inspect `sudo journalctl -u tunnelmgr.service -u tunnelmgr-privd.service -n 100 --no-pager`.
3. On a fresh interactive installation, choose HTTP (trusted test networks only) or HTTPS (recommended). Existing installations retain their access mode. Bootstrap through SSH from your workstation using `ssh -N -L 8765:127.0.0.1:8765 user@panel.example.com`, replacing the example host and username. Open `http://127.0.0.1:8765` locally. Direct remote panel access requires HTTPS by default and starts with a self-signed certificate. In **Settings → TLS certificate**, enter a DNS name pointing at the server and an ACME contact email, free and open TCP 80 for issuance and renewal, and issue a certificate. Then open `https://panel.example.com:8765` using your own name. Limit TCP 8765 to the intended management clients.
4. Set a new password if needed through the account UI or the command below. Enroll TOTP in **Account security** over HTTPS. TOTP enrollment is optional by default. Set `TUNNELMGR_REQUIRE_ADMIN_TOTP=1` in a `tunnelmgr.service` systemd drop-in to require it for admins, then restart the service.

   ```bash
   sudo -u tunnelmgr env TUNNELMGR_HOME=/var/lib/tunnelmgr \
     python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py account password admin
   ```

Program files live in `/opt/tunnelmgr`, private application state in `/var/lib/tunnelmgr`, tunnel configuration in `/etc/tunnelmgr`, and Telegram configuration in `/etc/avatun/telegram.json` when enabled. Back up these directories with restricted permissions before upgrades. Keep SSH private keys, bot tokens, proxy share links and tunnel credentials out of Git and logs.

## Enroll nodes and bring up a link

1. In **Servers**, add the host, SSH port and account, and select the management route. Allow SSH from the controller or selected jump path. Installation needs root or non-interactive sudo on the node. Provide a managed key or use the enrollment password once to install a key. The SSH password is discarded, and the panel stores private keys with mode `0600`.
2. Run the node installation and confirm the reported version is **epsilon.34** on both ends. Allow the chosen tunnel protocol and listener between the peers at both host and provider firewalls. Raw IP protocols need IP protocol rules. UDP and TCP carriers need their corresponding port rules.
3. In **Tunnels**, choose the two endpoints, transport, roles and listener. Some paired types allocate unused private addresses and interfaces automatically. For types that prompt for addresses, verify the peer addresses and subnets against both hosts. Check the link's health, actual peer IP and latency before using it as a forwarding or Mesh path.
4. For Mesh, follow the [current WireGuard Mesh workflow](../mesh-wireguard-readiness-fa.md), review its preview and verify installed routes and link status. For HAProxy, confirm the destination service is bound to the peer or Mesh address and check the backend status. For Xray, import a single share link, choose a listener, network and destination, and test the resulting connection.

## Telegram

To enable the **Telegram bot**, create a bot with BotFather. In **Settings → Telegram bot**, enter its token and at least one allowed administrator's numeric Telegram user ID, then save. The panel configures the dedicated account and starts the service. Add viewer IDs for read-only access. Send `/start` from an allowed private chat. The bot uses polling until the configured panel domain has trusted TLS. Allow inbound TCP **8443** for the webhook and Mini App. Use `/app` once TLS is ready. Follow failures in `sudo journalctl -u avatun-telegram.service`.

The bot and Mini App show server and tunnel status, live resources and activity. The bot also sends outage/recovery alerts and daily reports. Administrators can use confirmed tunnel lifecycle operations, manage HAProxy forwards, inspect audit history and install a checked update. [Telegram commands and access details](../telegram.md)

## Update and remove

The updater checks public signed releases without a token. An optional encrypted read-only GitHub token in **Settings → GitHub** can raise API limits, with anonymous fallback if it expires. For the first upgrade on a server with a small `/run`, use the verified signed archive on disk; epsilon.34 stages subsequent upgrades under `/var/cache`. Back up state and configuration first. Managed nodes can be updated from the controller. [Update details](../github-updates.md)

To remove an installation, run `sudo ./uninstall.sh` on the intended host from the checkout. Confirm with `REMOVE AVAMESHSYSTEM`. The uninstaller stops local managed services and removes application files and local state. Run it on each managed host you intend to remove and back up needed state first.
