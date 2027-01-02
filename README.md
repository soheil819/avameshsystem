<div align="center">
  <h1>avameshsystem</h1>
  <p>A web panel for Linux servers, tunnels, routed Mesh and port forwarding.</p>
  <p>Persian, English, Russian and Simplified Chinese in Stable.</p>
  <p>
    <a href="docs/guides/en.md">English</a> ·
    <a href="docs/guides/fa.md">فارسی</a> ·
    <a href="docs/guides/ru.md">Русский</a> ·
    <a href="docs/guides/zh-CN.md">简体中文</a>
  </p>
  <p><a href="https://soheil819.github.io/avameshsystem/">Project site</a> · <a href="https://soheil819.github.io/avameshsystem/fa/">وب‌سایت آوامش‌سیستم</a> · <a href="https://github.com/soheil819/avameshsystem/releases/latest">Latest stable: epsilon.34</a> · <a href="https://github.com/soheil819/avameshsystem/releases">All releases</a> · <a href="CHANGELOG.md">Changelog</a></p>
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

Paste the single line below as root or a user with sudo access. If curl is missing, install it with `apt-get update && apt-get install -y curl ca-certificates` (use sudo when not root). No signing-key file or GitHub account is needed. The command pins the bootstrap SHA-256; the bootstrap pins the project public key and audited archive SHA-256, verifies the signature, and stops before installation if any check fails.

**Stable `epsilon.34`**

```bash
( set -eu; f=$(mktemp); trap 'rm -f -- "$f"' EXIT; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$f" https://raw.githubusercontent.com/soheil819/avameshsystem/main/scripts/easy-install-epsilon.34.sh; printf '%s  %s\n' 3a112221a2fd938afa5fe52837987079e3a38af24784eb7960fc4ef9ad97be3b "$f" | sha256sum -c -; bash "$f" )
```

Use the command above for a **fresh** installation. For an existing installation, back up configuration and state, schedule maintenance, and use the explicit [signed update command](docs/github-updates.md#first-upgrade-on-a-server-with-a-small-run-tmpfs). For a machine without access to GitHub, [transfer the signed archive and signature](docs/github-updates.md#manual-install-or-update-from-transferred-files). A standalone [offline-epsilon.32](https://github.com/soheil819/avameshsystem/releases/tag/offline-epsilon.32) package is still available separately; it is not epsilon.34.

On a fresh interactive installation, choose HTTP (test networks only) or HTTPS (secure). Existing installs keep their access mode. HTTPS requires a certificate for direct remote access.

For Beta updates after installation, choose **Beta** under **Settings → Panel update**. Changing the channel does not install or roll back a release. To inspect the verified archive before privileged installation, use the [download-and-verify steps](docs/github-updates.md#review-a-release-before-installation).

The installer installs missing runtime dependencies and starts the panel on TCP 8765. On recognized MMD hosts it does not run APT. Save the randomly generated initial `admin` password shown in the terminal. Linux amd64 builds include the Backhaul and Pango cores.

Certbot is optional. Install it from your system repositories only on a host where the panel should issue its own Let’s Encrypt certificate. It is not needed for Mesh or for HTTPS terminated outside the panel. Existing certificates and their renewal timers are left in place.

Never run an unverified script from the mutable `main` branch in a privileged shell.

- [English operator guide](docs/guides/en.md)
- [راهنمای فارسی](docs/guides/fa.md)
- [Руководство на русском](docs/guides/ru.md)
- [简体中文运维指南](docs/guides/zh-CN.md)

## Technical references

[مرور عملیات](docs/operations-fa.md) · [MCP permissions](docs/scoped-ai-token-fa.md) · [Architecture history](outputs/architecture-plan-fa.md) · [Local preview](docs/run-local-fa.md) · [Tunnel lifecycle](docs/tunnel-lifecycle.md) · [Backhaul carriers](docs/backhaul-ip-carriers.md) · [Routed Mesh](docs/routed-mesh-fa.md) · [HAProxy stats](docs/haproxy-stats.md) · [Xray](docs/xray-proxy-lines.md) · [Telegram](docs/telegram.md) · [Updates](docs/github-updates.md)

The central panel defaults to the **Stable** update channel. An administrator can select **Beta** in Settings → Panel update to see newer signed betas. To try a beta on an older panel, follow the verified install instructions above using its exact tag. Switching channels never downgrades an installed panel. New releases are marked as GitHub prereleases by default; only a release explicitly marked stable replaces GitHub Latest.
