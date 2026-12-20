<div align="center">
  <h1>avameshsystem</h1>
  <p>A web panel for Linux servers, tunnels, routed Mesh and port forwarding.</p>
  <p>Persian and English in Stable; Russian and Simplified Chinese are available in Beta.</p>
  <p>
    <a href="docs/guides/en.md">English</a> ·
    <a href="docs/guides/fa.md">فارسی</a> ·
    <a href="docs/guides/ru.md">Русский</a> ·
    <a href="docs/guides/zh-CN.md">简体中文</a>
  </p>
  <p><a href="https://soheil819.github.io/avameshsystem/">Project site</a> · <a href="https://soheil819.github.io/avameshsystem/fa/">وب‌سایت آوامش‌سیستم</a> · <a href="https://github.com/soheil819/avameshsystem/releases/latest">Latest stable: epsilon.23</a> · <a href="https://github.com/soheil819/avameshsystem/releases/tag/epsilon.24">Beta: epsilon.24</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

![AvaMeshSystem dashboard with sample server data](docs/media/panel-overview-en.jpg)

## What you can manage

| Area | Capabilities |
| --- | --- |
| **Linux servers** | Enroll nodes over SSH, install or update remote managers, and monitor reachability, service versions and CPU, memory, swap, disk and network activity. |
| **Tunnels** | Create paired endpoints, inspect health, latency, MTU and traffic, run speed tests on eligible IP links, and start, stop, rebuild or remove tunnels. |
| **Routed Mesh** | View the topology and world map, preview routes across active L3 links, and apply a WireGuard Mesh overlay over eligible active L3 links. |
| **Forwarding and proxy lines** | Configure HAProxy TCP listeners with healthy tunnel or Mesh destinations. Import VLESS, VMess and Trojan outbounds into managed Xray and bind TCP or UDP forwarding through those lines. |
| **MCP** | View node and Mesh status, and submit scoped tunnel requests that an administrator reviews in the HTTPS panel. |
| **Telegram** | The built-in bot and Mini App support monitoring, reports and role-gated tunnel, forwarding and update controls. |

The panel manages Backhaul TUN, Pango Core, WireGuard, OpenVPN and native Linux tunnel families including GRE, IPIP, GRETAP, Geneve, VXLAN, SIT, FoU, L2TPv3 and IPsec/ESP. The language guides list the exact modes and distinguish API-supported profiles from options in the web form.

[View the tunnel inventory screenshot](docs/screenshots/tunnels.jpg)

## Easy install with curl (no Git clone)

Run on Debian 12+ or Ubuntu 24.04+ with systemd. The installer uses APT and requires Python 3.11+. Run as an ordinary user with sudo access. Public release downloads do not require a GitHub login.

Before running a command, obtain the release allowed-signers file from an independently trusted source. Save it as `$HOME/avaTUN-release-allowed-signers` or set `AVAMESH_ALLOWED_SIGNERS` to its path. You need `curl`, GNU `tar`, and OpenSSH `ssh-keygen` with signature verification. The one-liners verify the archive before extraction or sudo; they do not pipe code from `main` into a shell.

**Stable `epsilon.23`**

```bash
( set -eu; umask 077; tag=epsilon.23; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

**Beta (opt-in) `epsilon.24`**

```bash
( set -eu; umask 077; tag=epsilon.24; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

For Beta updates after installation, choose **Beta** under **Settings → Panel update**. Changing the channel does not install or roll back a release. To inspect the verified archive before privileged installation, use the [download-and-verify steps](docs/github-updates.md#review-a-release-before-installation).

The installer updates APT package metadata, installs runtime dependencies, and starts the panel on TCP 8765. Save the randomly generated initial `admin` password shown in the terminal. Linux amd64 builds include the Backhaul and Pango cores.

- [English operator guide](docs/guides/en.md)
- [راهنمای فارسی](docs/guides/fa.md)
- [Руководство на русском](docs/guides/ru.md)
- [简体中文运维指南](docs/guides/zh-CN.md)

## Technical references

[مرور عملیات](docs/operations-fa.md) · [MCP permissions](docs/scoped-ai-token-fa.md) · [Architecture history](outputs/architecture-plan-fa.md) · [Local preview](docs/run-local-fa.md) · [Tunnel lifecycle](docs/tunnel-lifecycle.md) · [Backhaul carriers](docs/backhaul-ip-carriers.md) · [Routed Mesh](docs/routed-mesh-fa.md) · [HAProxy stats](docs/haproxy-stats.md) · [Xray](docs/xray-proxy-lines.md) · [Telegram](docs/telegram.md) · [Updates](docs/github-updates.md)
