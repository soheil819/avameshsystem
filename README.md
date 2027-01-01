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
  <p><a href="https://github.com/soheil819/avameshsystem/releases/latest">Latest stable release</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

![AvaMeshSystem epsilon.02 dashboard with the network globe and Mesh overview](docs/screenshots/overview-epsilon.01.png)

## What you can manage

| Area | Capabilities |
| --- | --- |
| **Linux servers** | Enroll nodes over SSH, install or update remote managers, and monitor reachability, service versions and CPU, memory, swap, disk and network activity. |
| **Tunnels** | Create paired endpoints, inspect health, latency, MTU and traffic, run speed tests on eligible IP links, and start, stop, rebuild or remove tunnels. |
| **Routed Mesh** | View the topology and world map, preview routes across active L3 links, and apply the WireGuard Mesh overlay over eligible active L3 links. |
| **Forwarding and proxy lines** | Configure HAProxy TCP listeners with healthy tunnel or Mesh destinations. Import VLESS, VMess and Trojan outbounds into managed Xray and bind TCP or UDP forwarding through those lines. |
| **Telegram** | The built-in bot and Mini App support monitoring, reports and role-gated tunnel, forwarding and update controls. |

The panel manages Backhaul TUN, Pango Core, WireGuard, OpenVPN and native Linux tunnel families including GRE, IPIP, GRETAP, Geneve, VXLAN, SIT, FoU, L2TPv3 and IPsec/ESP. The language guides list the exact modes and distinguish API-supported profiles from options in the web form.

[View the tunnel inventory screenshot](docs/screenshots/tunnels.jpg)

## Easy install with curl (no Git clone)

On Debian or Ubuntu with systemd, use Bash as a regular user with sudo access. You'll need `curl`, `tar`, `ssh-keygen` with signature verification support, and Python 3.11+ from APT.

1. Get `avaTUN-release-allowed-signers` from an independently trusted source, or use the copy you pinned previously. Change the `signers` path below to point to that file. Do not fetch a signing key from the release you are verifying.
2. Paste this block. It downloads the signed release, verifies it, and prints the install command. It does not install anything.

```bash
(
  set -e
  umask 077
  tag=epsilon.34
  signers=/path/to/trusted/avaTUN-release-allowed-signers
  if [[ ! -f "$signers" || ! -r "$signers" ]]; then
    printf 'Set signers to your independently trusted allowed-signers file.\n' >&2
    exit 1
  fi
  work=$(mktemp -d)
  archive="avameshsystem-$tag.tar.gz"
  url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"
  curl -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"
  curl -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"
  ssh-keygen -Y verify -f "$signers" -I release@avameshsystem \
    -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"
  tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"
  installer="$work/avameshsystem-$tag/install.sh"
  test -f "$installer"
  printf 'Signature verified. Review the files, then run:\nsudo bash %q\n' "$installer"
)
```

3. Review the extracted files, then run the printed `sudo bash` command. To install a different version, replace `epsilon.34` with its exact tag from [GitHub Releases](https://github.com/soheil819/avameshsystem/releases). Never pipe a script from the mutable `main` branch into a privileged shell.

On a fresh interactive installation choose HTTP (trusted test networks only) or HTTPS (recommended). Existing installations retain their access mode.

The installer installs missing runtime dependencies and starts the panel on TCP 8765. On recognized MMD hosts it does not run APT. Save the randomly generated initial `admin` password shown in the terminal. Linux amd64 builds include the Backhaul and Pango cores.

Certbot is optional. Install it from your system repositories only on a host where the panel should issue its own Let’s Encrypt certificate. It is not needed for Mesh or for HTTPS terminated outside the panel. Existing certificates and their renewal timers are left in place.

- [English operator guide](docs/guides/en.md)
- [راهنمای فارسی](docs/guides/fa.md)
- [Руководство на русском](docs/guides/ru.md)
- [简体中文运维指南](docs/guides/zh-CN.md)

## Technical references

[Current WireGuard Mesh workflow](docs/mesh-wireguard-readiness-fa.md) · [BackPack modes and testing limits](docs/backpack-pilot.md)

[Architecture](outputs/architecture-plan-fa.md) · [Local preview](docs/run-local-fa.md) · [Tunnel lifecycle](docs/tunnel-lifecycle.md) · [Backhaul carriers](docs/backhaul-ip-carriers.md) · [Routed Mesh](docs/routed-mesh-fa.md) · [HAProxy stats](docs/haproxy-stats.md) · [Xray](docs/xray-proxy-lines.md) · [Telegram](docs/telegram.md) · [Updates](docs/github-updates.md)

The central panel defaults to the **Stable** update channel. An administrator can select **Beta** in Settings → Panel update to see newer signed betas. To try a beta on an older panel, follow the verified install instructions above using its exact tag. Switching channels never downgrades an installed panel. New releases are marked as GitHub prereleases by default; only a release explicitly marked stable replaces GitHub Latest.
