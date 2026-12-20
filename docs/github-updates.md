# GitHub updates and release channels

| Channel | Current release | Selection |
| --- | --- | --- |
| Stable | [epsilon.23](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.23) | GitHub Latest, excluding prereleases |
| Beta | [epsilon.24](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.24) | A newer public Beta if available, otherwise Stable; pilot builds are excluded |

Choose the channel in **Settings → Panel update**. Changing channels does not install an update or downgrade a newer installation. Check now to refresh the status, then explicitly confirm installation. The installed version comes from `APP_VERSION` via the panel version endpoint, not from the source branch or this table. Core and managed-node updates are separate operations.

Manual release downloads are public. The **panel updater** still requires a GitHub token connected in **Settings → GitHub**: scope a fine-grained token to this repository with read-only **Metadata**, **Contents**, and **Issues**. The panel encrypts the saved token and the updater removes it before following a cross-host release download redirect. Never paste the token into chat or set it in an install command. Telegram admins can use `/update` to check and explicitly confirm an offered update.

The updater downloads the exact release archive and detached OpenSSH signature, uses the pinned allowed-signers file under `/opt/tunnelmgr/packaging`, checks that the archive version agrees with the release tag, and uses the rollback-capable updater. Back up state separately; program rollback does not substitute for a data backup. For installations with older bundled dependencies, see the [Backhaul migration notes](backhaul-legacy-migration.md) and [strongSwan coexistence notes](../docs-strongswan-coexistence.md).

## Review a release before installation

For a fresh deployment, use the [verified one-line install](../README.md#easy-install-with-curl-no-git-clone). If you want to inspect the archive first, obtain the release's `scripts/install-from-github.sh` helper from an independently trusted checkout at the intended tag. As a normal user, run:

```bash
bash scripts/install-from-github.sh epsilon.23
```

For Beta, pass `epsilon.24` instead. The helper verifies the signature, extracts the archive into a private temporary directory and prints an install command. It does not install anything. Do not run a helper fetched from an unverified mutable branch.

## Release packaging

The `release/epsilon.*` audit workflow checks the exact candidate artifact. An annotated version tag carries the audited archive digest; the release workflow checks that the tag matches `APP_VERSION` and the tagged changelog, verifies byte equality with the audited archive, and publishes the signed archive. The modern filenames are `avameshsystem-${TAG}.tar.gz` and its `.sig`; the matching `avaTUN-${TAG}` names remain available for older tooling. New tags are prereleases unless explicitly marked for the stable channel.
