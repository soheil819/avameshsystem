# GitHub updates and release channels

| Channel | Current release | Selection |
| --- | --- | --- |
| Stable | [epsilon.29](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.29) | GitHub Latest, excluding prereleases |
| Beta | No newer Beta than epsilon.29; follows Stable | A newer public Beta if available, otherwise Stable; pilot builds are excluded |

Choose the channel in **Settings → Panel update**. Changing channels does not install an update or downgrade a newer installation. Check now to refresh the status, then explicitly confirm installation. The installed version comes from `APP_VERSION` via the panel version endpoint, not from the source branch or this table. Core and managed-node updates are separate operations.

Manual release downloads and in-panel updates are public and require no GitHub token. A read-only token connected in **Settings → GitHub** is optional for higher API limits and repository statistics. Tokens are encrypted and never sent to cross-host release download redirects. Revoked or expired tokens fall back to anonymous requests.

The updater downloads the exact release archive and detached OpenSSH signature, uses the pinned allowed-signers file under `/opt/tunnelmgr/packaging`, checks that the archive version agrees with the release tag, and uses the rollback-capable updater. Back up state separately; program rollback does not substitute for a data backup. For installations with older bundled dependencies, see the [Backhaul migration notes](backhaul-legacy-migration.md) and [strongSwan coexistence notes](../docs-strongswan-coexistence.md).

## Upgrade a legacy epsilon.28 with no token

If epsilon.28 asks for a token, run the signed updater-only bridge below as root on the Core. It replaces only the updater, leaves the installed version and configuration intact, and lets you use the normal update button.

```bash
( set -eu; export AVAMESH_BOOTSTRAP_UPDATER_ONLY=1; f=$(mktemp); trap 'rm -f -- "$f"' EXIT; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$f" https://raw.githubusercontent.com/soheil819/avameshsystem/main/scripts/easy-install-epsilon.29.sh; printf '%s  %s\n' 8e7ea431f5082d1b8ec472b82c69989ea0291f266850a1ea6d838e840b7b4809 "$f" | sha256sum -c -; bash "$f" )
```

## Review a release before installation

For a fresh deployment, use the [verified one-line install](../README.md#easy-install-with-curl-no-git-clone). If you want to inspect the archive first, obtain the release's `scripts/install-from-github.sh` helper from an independently trusted checkout at the intended tag. As a normal user, run:

```bash
bash scripts/install-from-github.sh epsilon.29
```

For a newer Beta, when available, pass its exact release tag instead. The helper verifies the signature, extracts the archive into a private temporary directory and prints an install command. It does not install anything. Do not run a helper fetched from an unverified mutable branch.

## Release packaging

The `release/epsilon.*` audit workflow checks the exact candidate artifact. An annotated version tag carries the audited archive digest; the release workflow checks that the tag matches `APP_VERSION` and the tagged changelog, verifies byte equality with the audited archive, and publishes the signed archive. The modern filenames are `avameshsystem-${TAG}.tar.gz` and its `.sig`; the matching `avaTUN-${TAG}` names remain available for older tooling. New tags are prereleases unless explicitly marked for the stable channel.
