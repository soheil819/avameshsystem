# GitHub updates and release channels

| Channel | Current release | Selection |
| --- | --- | --- |
| Stable | [epsilon.34](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.34) | GitHub Latest, excluding prereleases |
| Beta | Follows Stable when no newer public Beta is available | A newer public Beta if available, otherwise Stable; pilot builds are excluded |

The public `soheil819/avameshsystem` repository is checked every six hours. The updater reads the latest published GitHub release tag, compares it with the installed version, and stores the result in `/var/lib/tunnelmgr/github-update.json`. The branch can lag behind a published release, so branch contents do not determine whether an installable update exists. The panel exposes its installed `APP_VERSION` through the public, no-store `GET /api/v1/version` endpoint; the page title, login brand, sidebar brand, and header badge all read that endpoint. The updater reads the same installed `APP_VERSION` declaration, so the UI does not carry a separately maintained release label.

Choose the channel in **Settings → Panel update**. Changing channels does not install an update or downgrade a newer installation. Check now to refresh the status, then explicitly confirm installation. The installed version comes from `APP_VERSION` via the panel version endpoint, not from the source branch or this table. Core and managed-node updates are separate operations.

The updater checks public releases and downloads signed public assets without a token. An optional encrypted read-only GitHub token in **Settings → GitHub** can increase API limits. Expired or unusable tokens fall back to anonymous requests. Signatures and release-commit checks remain mandatory. The signed archive and its extracted tree are staged in a private root-owned directory under `/var/cache` (not the small `/run` tmpfs); the updater checks free space before writing or extracting and refuses unsafe directory ownership or permissions.

Tokens are never sent to cross-host release download redirects.

The updater downloads the exact release archive and detached OpenSSH signature, uses the pinned allowed-signers file under `/opt/tunnelmgr/packaging`, checks that the archive version agrees with the release tag, and uses the rollback-capable updater. Back up state separately; program rollback does not substitute for a data backup. For installations with older bundled dependencies, see the [Backhaul migration notes](backhaul-legacy-migration.md) and [strongSwan coexistence notes](../docs-strongswan-coexistence.md).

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

The `release/epsilon.*` audit workflow checks the exact candidate artifact. An annotated version tag carries the audited archive digest; the release workflow checks that the tag matches `APP_VERSION` and the tagged changelog, verifies byte equality with the audited archive, and publishes the signed archive. The modern filenames are `avameshsystem-${TAG}.tar.gz` and its `.sig`; the matching `avaTUN-${TAG}` names remain available for older tooling. New tags are prereleases unless explicitly marked for the stable channel.

Set `APP_VERSION` to the next Greek phase code when publishing a software change. See [GitHub Releases](https://github.com/soheil819/avameshsystem/releases/latest) for the latest stable version. New releases publish `avameshsystem-${TAG}.tar.gz` and `.sig` as the primary assets plus byte-identical `avaTUN-${TAG}` compatibility aliases. Updaters prefer the primary names and fall back to aliases for older releases. The updater orders `alpha`, `beta`, then the remaining Greek phase names. Legacy numeric versions remain readable during the transition. Updates are offered only when the GitHub version is newer than the installed version.
