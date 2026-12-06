# Tunnel rebuild lifecycle

Edits and restarts use one controller transaction for exactly two managed
endpoints. Restart keeps the saved configuration; edits use the submitted
configuration while preserving credentials when appropriate.

1. Read both current configs and check endpoint identity, transport, inverse
   addresses, shared keys, and role pairing.
2. Validate both configs on their respective servers before changing either.
3. Save both old and desired configs in a private `rebuild-journals` file under
   the controller data directory. Checkpoints are written atomically, mode 0600.
4. Stop and disable each managed service, explicitly clean its resources, remove
   its profile/unit registration and owned interface, then remove its inventory
   row. Both endpoints must finish this phase before creation starts.
5. Create both endpoints from scratch, responder before initiator when roles
   apply, and register their new state.
6. On failure, remove attempted replacements and restore both saved configs.
   An unsuccessful rollback retains the recovery journal and reports the failed sides.
   For edits, the submitted desired state also remains in a separate private
   `pending-tunnel-updates` record, even when rollback succeeds. This record is
   the controller's desired config; runtime health remains unknown/down until a
   retry succeeds and health verification confirms it.

Backhaul secrets are reused and are not deleted during rebuild. A restart never
reuses a running interface: it recreates the device using its saved name and IPs.
Native edits retain the saved interface/address values unless explicitly changed.
The shared systemd templates and global StrongSwan daemon belong to multiple
profiles; cleanup removes the target instance, not those shared services.

The web UI uses `/api/v1/tunnels/rebuild` for paired config/MTU edits and
`/api/v1/tunnels/ID/restart` for restarts. Requests include both server IDs.
The central API also coordinates links whose endpoints are both remote.
Each endpoint needs the updated lifecycle code and privileged helper. An old or
unreachable endpoint fails validation before teardown starts.

If an update fails after validation, the response reports a partial apply and
does not claim the tunnel is up. The admin-only
`GET /api/v1/tunnels/ID/pending-update` returns the pending phase and a
secret-redacted desired config. `POST /api/v1/tunnels/ID/retry-update` retries
that config on both endpoints, including endpoints absent after an incomplete
rollback. The pending record is removed only after both desired configs are
created successfully. Records are atomically written with mode 0600 in a
mode-0700 directory under the controller data directory; they can contain
credentials and must remain private. The primary inventory responses
`GET /api/v1/tunnels`, `/api/v1/tunnels/snapshot`, and
`GET /api/v1/servers/status` also attach a secret-free `desired_update` field
to affected endpoints. The tunnel table shows the requested IP separately
from the current inventory value and replaces the normal health badge with
“IP update unapplied · runtime unverified” until retry succeeds.

# Managed server address changes

`POST /api/v1/servers` with `action: "update-host"` or
`"update-connection"` changes a managed server's SSH host after validating the
new connection. When the host value changes, the panel scans tunnel
configurations on the local manager and every managed server, rewrites matching
old host addresses, and updates/recreates each affected endpoint. SSH preflight
for the new host and dependent SSH paths runs before the central connection
record is accepted. After acceptance, endpoint, forward refresh, or Mesh
reconciliation failures never restore the old host and never roll back
successful endpoint rewrites. A private central `server_host_rewrites` record
keeps the old and desired addresses, pending phase, last error, and attempt
count; it contains no tunnel credentials. Server connection inventory continues
to show the accepted desired host while this record exists. This is an explicit
panel update path; the monitor does not discover an external public-IP change by
itself.

`GET /api/v1/servers/host-rewrites` lists pending rewrite diagnostics (admin
only), and `POST /api/v1/servers/{server_id}/host-rewrite/retry` rediscovers and
applies remaining endpoint, forward-inventory, and Mesh work. The retry endpoint
is idempotent and removes the pending record only after all steps finish. The
update response returns `rewrite_state: "pending"` and an error when the new
host was accepted but follow-up work remains; this state does not assert tunnel
or service health.

After endpoint changes, the panel probes the fresh tunnel inventory, refreshes
matching HAProxy tunnel backend peer addresses, and queues routed Mesh
reconciliation. The regular inventory monitor also refreshes HAProxy peer
addresses when it observes a changed live peer IP. Tunnel-backed rules remain
bound by server and tunnel ID; a disappeared ID is pruned when an administrator
creates or updates a forward. A replacement ID has no safe automatic match in
the current tunnel metadata, so it is not guessed from an interface name or
transport alone.

Checks:

```sh
python3 scripts/check-tunnel-lifecycle.py
python3 scripts/check-forward-refresh.py
python3 scripts/check-telegram.py
# Root on Linux; uses disposable namespaces and no live tunnel profiles:
python3 scripts/check-tunnel-lifecycle-netns.py
```
