# Updating the panel on a server with legacy Backhaul

> Historical migration detail for delta.18–delta.19. For current signed builds and the two update channels, see [GitHub updates](github-updates.md).

The panel installer verifies the release bundle and checks Backhaul ownership
under the manager lock. When an existing Backhaul unit, config, core, or
manager executable is outside the manager's ownership, it reports
`Backhaul upgrade skipped` and continues the panel update. The installed
Backhaul executables, unit and config files, and ownership records remain in
place. The installer does not stop, start, or adopt the legacy tunnels. This
also protects installations that mix managed and standalone Backhaul tunnels
because both may use the same executable.

A symbolic link at `/etc/backhaul` also triggers preservation. The installer
leaves the link and its target in place.

The installer stores the verified bundle for managed-server installs under
`/opt/tunnelmgr/vendor/backhaul-release`. A standalone service can keep using
a core under the original `/opt/tunnelmgr/vendor/backhaul` path through an
update or rollback. The panel reads the preservation marker from disk. During
rollback the installer copies the marker's presence into the restored panel's
HTML, served by the existing root route. An open delta.19 tab can read that
marker after the delta.18 version check has replaced the installation result.
The HTML contains only the presence of the warning. A successful managed
Backhaul upgrade clears the disk marker. Reload an open delta.18 panel page to
load the new interface after a successful panel update.
Replacing the shared runtime requires resolving ownership first.
A retry repeats the ownership check. An invalid manifest, unreadable manager
state, an unfinished core replacement, or a failed managed upgrade remains
an installation error. The release updater checks panel health before committing
managed Backhaul changes as its final installation step. Failed Backhaul changes
use the manager's existing rollback.

## Read-only inventory for the operator

If a legacy runtime must also be upgraded, start by checking these fields on
the server. The commands print unit paths, runtime status, file metadata and
hashes, without printing configs, state contents or command-line arguments.

```sh
systemctl list-unit-files 'backhaul*.service' --no-pager
systemctl list-units --all 'backhaul*.service' --no-pager
systemctl show 'backhaul-<ID>.service' -p FragmentPath -p DropInPaths -p ActiveState -p UnitFileState
sudo stat -c '%n %U:%G %a %s' /var/lib/backhaul-manager/state.json /usr/local/bin/backhaul
sudo sha256sum /usr/local/bin/backhaul
```

Files that are missing should be recorded as such. A unit name or a hash of
its current contents does not establish ownership. Validate ownership against
a trusted prior state backup and locally confirm which executable the unit
uses before planning a Backhaul migration.
