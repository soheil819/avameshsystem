<div align="center">
  <img src="web/assets/avatun-logo.png" width="72" alt="avaTUN">
  <h1>avaMeshSystem</h1>
  <p>avaTUN's web panel for Linux servers, tunnels, routed Mesh and port forwarding.</p>
  <p>
    <a href="docs/guides/en.md">English</a> ·
    <a href="docs/guides/fa.md">فارسی</a> ·
    <a href="docs/guides/ru.md">Русский</a> ·
    <a href="docs/guides/zh-CN.md">简体中文</a>
  </p>
  <p><a href="https://github.com/soheil819/avameshsystem/releases/tag/gamma.32">gamma.32 release</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

![avaTUN overview showing tunnel health and server resource cards with sample data](docs/screenshots/overview.jpg)

*The gamma.32 panel running locally with synthetic servers, tunnels and metrics.*

## What you can manage

| Area | Capabilities |
| --- | --- |
| **Linux servers** | Enroll nodes over SSH, install or update remote managers, and monitor reachability, service versions and CPU, memory, swap, disk and network activity. |
| **Tunnels** | Create paired endpoints, inspect health, latency, MTU and traffic, run speed tests on eligible IP links, and start, stop, rebuild or remove tunnels. |
| **Routed Mesh** | View the topology and world map, preview routes across active L3 links, and deploy a route-based IPsec overlay with BGP and BFD through BIRD 2. |
| **Forwarding and proxy lines** | Configure HAProxy TCP listeners with healthy tunnel or Mesh destinations. Import VLESS, VMess and Trojan outbounds into managed Xray and bind TCP or UDP forwarding through those lines. |
| **Management clients** | Use the web panel, the avaTUN Android companion, or the Telegram bot and Mini App. Telegram supports monitoring, reports and role-gated tunnel, forwarding and update controls. |

The panel manages Backhaul TUN, Pango Core, WireGuard, OpenVPN and native Linux tunnel families including GRE, IPIP, GRETAP, Geneve, VXLAN, SIT, FoU, L2TPv3 and IPsec/ESP. The language guides list the exact modes and distinguish API-supported profiles from options in the web form.

[View the tunnel inventory screenshot](docs/screenshots/tunnels.jpg)

## Install gamma.32

Use a Debian or Ubuntu host with systemd, Python 3.11+ from APT, and root or sudo access. Linux amd64 includes the bundled Backhaul and Pango cores. The repository and release assets require GitHub access. Inside an authenticated clone, install the pinned source with:

```bash
git clone --branch gamma.32 --depth 1 https://github.com/soheil819/avameshsystem.git
cd avameshsystem
sudo ./install.sh
```

The installer upgrades APT packages, installs runtime dependencies, and starts the panel on TCP 8765. Save the randomly generated initial `admin` password from the terminal. The guides cover the signed archive installation, HTTPS, account security, SSH enrollment, firewall rules, Telegram setup and updates.

- [English operator guide](docs/guides/en.md)
- [راهنمای فارسی](docs/guides/fa.md)
- [Руководство на русском](docs/guides/ru.md)
- [简体中文运维指南](docs/guides/zh-CN.md)

## Technical references

[Architecture](outputs/architecture-plan-fa.md) · [Local preview](docs/run-local-fa.md) · [Tunnel lifecycle](docs/tunnel-lifecycle.md) · [Backhaul carriers](docs/backhaul-ip-carriers.md) · [Routed Mesh](docs/routed-mesh-fa.md) · [HAProxy stats](docs/haproxy-stats.md) · [Xray](docs/xray-proxy-lines.md) · [Telegram](docs/telegram.md) · [Updates](docs/github-updates.md)
