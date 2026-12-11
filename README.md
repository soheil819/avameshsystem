<div align="center">
  <h1>avameshsystem</h1>
  <p>A web panel for Linux servers, tunnels, routed Mesh and port forwarding.</p>
  <p>Multilingual web-panel support is coming soon. The Android app is also in development.</p>
  <p>
    <a href="docs/guides/en.md">English</a> ·
    <a href="docs/guides/fa.md">فارسی</a> ·
    <a href="docs/guides/ru.md">Русский</a> ·
    <a href="docs/guides/zh-CN.md">简体中文</a>
  </p>
  <p><a href="https://github.com/soheil819/avameshsystem/releases/tag/delta.01">delta.01 — official release</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

![AvaMeshSystem epsilon.01 dashboard with the network globe and Mesh overview](docs/screenshots/overview-epsilon.01.png)

*The local gamma.33 release candidate in Atlas mode with synthetic servers, tunnels and metrics.*

## What you can manage

| Area | Capabilities |
| --- | --- |
| **Linux servers** | Enroll nodes over SSH, install or update remote managers, and monitor reachability, service versions and CPU, memory, swap, disk and network activity. |
| **Tunnels** | Create paired endpoints, inspect health, latency, MTU and traffic, run speed tests on eligible IP links, and start, stop, rebuild or remove tunnels. |
| **Routed Mesh** | View the topology and world map, preview routes across active L3 links, and deploy a route-based IPsec overlay with BGP and BFD through BIRD 2. |
| **Forwarding and proxy lines** | Configure HAProxy TCP listeners with healthy tunnel or Mesh destinations. Import VLESS, VMess and Trojan outbounds into managed Xray and bind TCP or UDP forwarding through those lines. |
| **Telegram** | The built-in bot and Mini App support monitoring, reports and role-gated tunnel, forwarding and update controls. |

The panel manages Backhaul TUN, Pango Core, WireGuard, OpenVPN and native Linux tunnel families including GRE, IPIP, GRETAP, Geneve, VXLAN, SIT, FoU, L2TPv3 and IPsec/ESP. The language guides list the exact modes and distinguish API-supported profiles from options in the web form.

[View the tunnel inventory screenshot](docs/screenshots/tunnels.jpg)

## Quick install

On Debian or Ubuntu with systemd, download the **archive and detached signature** for a specific release from [GitHub Releases](https://github.com/soheil819/avameshsystem/releases). Never pipe a script from the mutable `main` branch into a privileged shell.

Run the following as a regular user, using the release's exact tag and an **independently trusted or previously pinned** copy of `avaTUN-release-allowed-signers`. Do not use a key taken from the archive you are verifying.

```bash
read -r -p 'Exact release tag: ' tag
archive="avameshsystem-$tag.tar.gz"
ssh-keygen -Y verify -f /path/to/trusted/avaTUN-release-allowed-signers \
  -I release@avameshsystem -n avaTUN-release@avameshsystem \
  -s "$archive.sig" < "$archive" &&
  release_dir=$(mktemp -d) &&
  tar -xzf "$archive" --no-same-owner --no-same-permissions -C "$release_dir" &&
  sudo bash "$release_dir/avameshsystem-$tag/install.sh"
```

The installer upgrades APT packages, installs runtime dependencies and starts the panel on TCP 8765. Save the randomly generated initial `admin` password shown in the terminal. The optional [download-and-verify helper](scripts/install-from-github.sh) must itself come from a trusted checkout; it runs without sudo and never starts installation.

Use a Debian or Ubuntu host with systemd, Python 3.11+ from APT, and root or sudo access. Linux amd64 includes the bundled Backhaul and Pango cores. The guides cover signed archive installation, HTTPS, account security, SSH enrollment, firewall rules, Telegram setup and updates.

- [English operator guide](docs/guides/en.md)
- [راهنمای فارسی](docs/guides/fa.md)
- [Руководство на русском](docs/guides/ru.md)
- [简体中文运维指南](docs/guides/zh-CN.md)

## Technical references

[Architecture](outputs/architecture-plan-fa.md) · [Local preview](docs/run-local-fa.md) · [Tunnel lifecycle](docs/tunnel-lifecycle.md) · [Backhaul carriers](docs/backhaul-ip-carriers.md) · [Routed Mesh](docs/routed-mesh-fa.md) · [HAProxy stats](docs/haproxy-stats.md) · [Xray](docs/xray-proxy-lines.md) · [Telegram](docs/telegram.md) · [Updates](docs/github-updates.md)
