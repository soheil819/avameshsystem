# GitHub updates

The private `soheil819/avameshsystem` repository is checked every six hours. The updater reads the `main` branch version, compares it with the installed version, and stores the result in `/var/lib/tunnelmgr/github-update.json`.

Admins can check immediately and install an available version from **Settings → avaTUN update**. Telegram admins receive one notification for each new version; send `/update` to refresh the GitHub check, then confirm the installation.

The updater uses the GitHub token already connected in **Settings → GitHub**. The token is Fernet-encrypted under `/var/lib/tunnelmgr` and must have read-only Metadata, Contents, and Issues access to this repository. It reads the private branch and release metadata through the GitHub API, downloads the archive and detached signature from private release assets, verifies the signature against the pinned key in `/opt/tunnelmgr/packaging/avaTUN-release-allowed-signers`, then checks the source version and runs the rollback-capable `scripts/update-release.sh`. The GitHub bearer token is removed before a release asset redirect leaves `api.github.com`. If no token is connected, the updater reports that it must be connected in Settings; it does not fall back to anonymous access.

Publishing a release triggers `.github/workflows/release-assets.yml`. The workflow packages the tagged source and signs it with the repository secret `AVATUN_RELEASE_SIGNING_KEY`. The private signing key is stored only in GitHub Actions secrets; the corresponding public key is pinned in the repository and copied into the installation. The updater verifies the OpenSSH signature with the `avaTUN-release@avameshsystem` namespace. GitHub artifact attestations and GitHub CLI are not required.

For a new installation from a private checkout, export a Fine-grained token with read-only Metadata, Contents, and Issues access, then run `sudo --preserve-env=GITHUB_TOKEN bash scripts/install-from-github.sh`. The installer verifies the detached signature before extracting and running the release archive.

Set `APP_VERSION` to the next Greek phase code for each published change. `gamma.21` is the current stable release. The release workflow marks `gamma.21` as Latest and publishes other newly built tags as prereleases unless the promotion rule is changed; it does not relabel already published releases. The updater orders `alpha`, `beta`, then the remaining Greek phase names; legacy numeric versions remain readable during the transition. Updates are offered only when the GitHub version is newer than the installed version.
