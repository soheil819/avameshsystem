# GitHub updates and release channels

| Channel | Current release | Selection |
| --- | --- | --- |
| Stable | [epsilon.34](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.34) | GitHub Latest, excluding prereleases |
| Beta | Follows Stable when no newer public Beta is available | A newer public Beta if available, otherwise Stable; pilot builds are excluded |

Choose the channel in **Settings → Panel update**. Changing channels does not install an update or downgrade a newer installation. Check now to refresh the status, then explicitly confirm installation. The installed version comes from `APP_VERSION` via the panel version endpoint, not from the source branch or this table. Core and managed-node updates are separate operations. The public repository is checked every six hours and the updater stores the result in `/var/lib/tunnelmgr/github-update.json`. The public, no-store `GET /api/v1/version` endpoint supplies the version on the login screen, title, sidebar and header. Telegram administrators receive one notification for each new version and can send `/update` to refresh the check before confirming installation.

Manual release downloads and in-panel updates are public and require no GitHub token. A read-only token connected in **Settings → GitHub** is optional for higher API limits and repository statistics. Tokens are encrypted and never sent to cross-host release download redirects. Revoked or expired tokens fall back to anonymous requests.

The updater downloads the exact release archive and detached OpenSSH signature, uses the pinned allowed-signers file under `/opt/tunnelmgr/packaging`, checks that the archive version agrees with the release tag, and uses the rollback-capable updater. The updater stages the archive and extracted tree in a private root-owned directory under `/var/cache`, checks free space, and rejects unsafe directory ownership or permissions. Back up state separately; program rollback does not substitute for a data backup. For installations with older bundled dependencies, see the [Backhaul migration notes](backhaul-legacy-migration.md) and [strongSwan coexistence notes](../docs-strongswan-coexistence.md).

The standalone download-and-verify helper must come from an independently trusted checkout, requires an explicit release tag and an unprivileged user, and never starts installation. The local installer rejects an incomplete checkout rather than downloading code from a branch.

## First upgrade on a server with a small run tmpfs

Starting with epsilon.34 the updater stages archives on disk under `/var/cache` instead of `/run`. Older updaters can fail with `OSError: [Errno 28] No space left on device` even when the main disk has space. The first upgrade must use the verified bootstrap below from a disk-backed home directory. This is for an **existing installation**, not a fresh server. Back up the database/configuration first and use a maintenance window: the panel restarts, and a managed Backhaul update may restart its services. The installer uses the rollback-capable release script. No GitHub token is required.

```bash
( set -eu; f=$(mktemp); trap 'rm -f -- "$f"' EXIT; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$f" https://raw.githubusercontent.com/soheil819/avameshsystem/main/scripts/easy-install-epsilon.34.sh; printf '%s  %s\n' 3a112221a2fd938afa5fe52837987079e3a38af24784eb7960fc4ef9ad97be3b "$f" | sha256sum -c -; bash "$f" --update )
```

## Manual install or update from transferred files

Download the official `avameshsystem-epsilon.34.tar.gz` and matching `.sig` from [epsilon.34 Stable](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.34). Copy them to `/root` on the intended Linux server. The ordinary release still needs accessible APT dependencies if they are missing; it is not the independent offline package.

Use the already trusted allowed-signers file at `/opt/tunnelmgr/packaging/avaTUN-release-allowed-signers` if installed. Fresh servers may not have it. Obtain the public allowed-signers file independently from the established trusted source and check the official public key fingerprint before continuing. The detached signature and public key are safe to publish; the private signing key is never distributed.

As root, download/transfer first, then verify the exact archive digest and its signature:

```bash
cd /root
printf '%s  %s\n' d0d5967cd2a0f80c39449b8f8c34af71c30586286dab6d53d329566e0fa5cf7e avameshsystem-epsilon.34.tar.gz | sha256sum -c -
# Set this to your previously trusted file; on a fresh machine this may be /root/avaTUN-release-allowed-signers.
signers=/opt/tunnelmgr/packaging/avaTUN-release-allowed-signers
ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s avameshsystem-epsilon.34.tar.gz.sig < avameshsystem-epsilon.34.tar.gz
```

Continue only when both checks succeed and the verified ED25519 fingerprint is `SHA256:+JgewC0sXj3tr0ivaaFA4W3PmIJ5NzW26cXIbbD1Z84`. Do not skip verification. Extract into a fresh private directory on disk:

```bash
umask 077
work=$(mktemp -d /root/avamesh-epsilon34.XXXXXXXX)
tar --no-same-owner --no-same-permissions -xzf /root/avameshsystem-epsilon.34.tar.gz -C "$work"
```

Choose one command, not both. **Fresh install:**

```bash
bash "$work/avameshsystem-epsilon.34/install.sh"
```

**Existing installation:** after a verified backup and with a maintenance window, preserve the current Backhaul runtime if appropriate:

```bash
AVATUN_KEEP_ACTIVE_BACKHAUL=1 bash "$work/avameshsystem-epsilon.34/scripts/update-release.sh"
```

The independent [offline-epsilon.32](https://github.com/soheil819/avameshsystem/releases/tag/offline-epsilon.32) distribution is separate, not a newer epsilon.34 offline package.

## Upgrade a legacy epsilon.28 with no token

For historical epsilon.28 systems only, this prior updater-only bridge is documented for reference. Prefer the explicit epsilon.34 upgrade above, particularly when `/run` is small. If epsilon.28 asks for a token, the signed bridge below was designed to be run as root on the Core. It replaces only the updater, leaves the installed version and configuration intact, and lets you use the normal update button.

```bash
( set -eu; export AVAMESH_BOOTSTRAP_UPDATER_ONLY=1; f=$(mktemp); trap 'rm -f -- "$f"' EXIT; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$f" https://raw.githubusercontent.com/soheil819/avameshsystem/main/scripts/easy-install-epsilon.29.sh; printf '%s  %s\n' 8e7ea431f5082d1b8ec472b82c69989ea0291f266850a1ea6d838e840b7b4809 "$f" | sha256sum -c -; bash "$f" )
```

## Review a release before installation

For a fresh deployment, use the [verified one-line install](../README.md#easy-install-with-curl-no-git-clone). If you want to inspect the archive first, obtain the release's `scripts/install-from-github.sh` helper from an independently trusted checkout at the intended tag. As a normal user, run:

```bash
bash scripts/install-from-github.sh epsilon.34
```

For a newer Beta, when available, pass its exact release tag instead. The helper verifies the signature, extracts the archive into a private temporary directory and prints an install command. It does not install anything. Do not run a helper fetched from an unverified mutable branch.

## Release packaging

The `release/epsilon.*` audit workflow checks the exact candidate artifact. An annotated version tag carries the audited archive digest; the release workflow checks that the tag matches `APP_VERSION` and the tagged changelog, verifies byte equality with the audited archive, and publishes the signed archive. The modern filenames are `avameshsystem-${TAG}.tar.gz` and its `.sig`; the matching `avaTUN-${TAG}` names remain available for older tooling. New tags are prereleases unless explicitly marked for the stable channel. Release signing uses the repository Actions secret; the corresponding public key is pinned in the installer and the OpenSSH signature uses the `avaTUN-release@avameshsystem` namespace. The updater prefers the primary filenames and falls back to the byte-identical aliases for older releases. It compares release versions in Greek-phase order (and recognizes legacy numeric versions); only newer versions may be installed by the update action.
