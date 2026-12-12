# Routed Mesh: WireGuard-only design

**Status:** proposed for review. Not a deployment or production readiness sign-off.

## Decision and ownership

WireGuard is the only supported encryption and forwarding backend for new
Routed Mesh generations. Mesh Apply, periodic reconciliation, status and
cleanup must not launch `swanctl`, use VICI, modify XFRM, or start/stop any
strongSwan unit. No automatic fallback to legacy Mesh IPsec. The new design
also removes BGP, BFD and BIRD from the Mesh runtime, not just from the UI.
Existing non-Mesh routing services remain untouched.

The registered base tunnel remains owned by its existing manager. It may
itself use IPsec or another supported L3 tunnel. MMD, standalone VPN profiles,
registered base tunnels and their daemons remain unchanged by Mesh. The
first rollout retires only Mesh-managed objects with separately verified
ownership. Unknown or active legacy objects are not presumed safe to remove.

```text
Controller-planned routes + customer traffic
              |
      owned WireGuard link
              |
      pre-existing L3 tunnel
              |
       existing network path
```

## Node and link contracts

* The controller builds a generation from registered nodes and usable base
  links. A reciprocal pair has a dedicated local device, stable inside source
  and peer addresses, a bidirectional route bound to the exact device and a
  successful interface-bound probe. A missing, ambiguous or public fallback
  endpoint is an ineligible edge, not a reason to synthesize a route.
* Allocate one WireGuard interface per edge, a unique listen port and policy
  slot per node, and one non-overlapping /31 per adjacency. Carry forward
  stable router IDs and /32s; reserve disjoint switch-over test addresses for
  candidate generations. Validate local, cluster and kernel allocations
  before any writes. Keep private keys in the owning node's protected state;
  synchronize public keys only. Lab prototypes that transport private
  material must not become the general deployment path.
* Mark the outer WireGuard UDP traffic. Route marked packets only to the
  approved peer address through the base device with an explicit preferred
  source. Place a terminal prohibit/unreachable policy after the dedicated
  route, ahead of normal lookup; cover both IPv4 and IPv6. If the underlying
  path drops, the outer packet cannot fall back to the public default route.
  Check ingress against the expected device and peer endpoint as well.
* Derive overlay MTU from the lower verified inside MTU of both base ends,
  subtracting outer WireGuard overhead. Explicitly reject paths below the
  supported minimum. A small successful probe is not a substitute for
  maximum-payload tests.
* Build routes from healthy adjacencies. The controller computes per-destination
  shortest paths with positive edge costs and a stable tie break. Install only
  the explicitly owned Mesh /32s in a dedicated Linux table with exact
  next hops; no default route, management subnet, base endpoint, or unrelated
  prefixes. A terminal fail-closed lookup for the Mesh pool prevents falling
  through to a normal/default route when no eligible Mesh path exists.
* Determine health from bounded bidirectional inside-link probes, not from
  WireGuard interface state or a handshake alone. Locally withdraw failed
  next hops promptly. Switch to a backup only if its loop-free next hop is
  precomputed and verified for the same generation; otherwise withdraw and
  let the controller recompute. Loss of controller connectivity must not
  leave stale failed paths or trigger a fallback through the default route.

## Panel contract

Show **Mesh topology**, **Base tunnel**, **Link health**, **Routes**, and
**Preview / Apply**. Preview shows node, edge and reason for each failed
precondition. Health shows configured, reachable and forwarding separately.
There are no BGP, BFD, peer ASN, IPsec, XFRM or strongSwan controls or
status labels in Mesh. Existing IPsec tunnel management remains available
in its own section and is not changed by this migration.

## Apply, cutover and recovery

1. **Preflight:** read the controller and every selected node; verify tools,
   topology, bases, free slots, exact existing routes and legacy ownership.
   Classify legacy profiles by unit state, config presence, interface and
   XFRM state/policy independently; never trust the saved active flag or
   infer inactive from a failed read. Read kernel metadata without keys.
   Check recorded interface name and XFRM if_id independently; they are not
   necessarily derived from the same value.
2. **Stage:** allocate a candidate generation with independent device names,
   listen ports and policy slots. Persist operation ID and last successful
   phase before changes; use guarded create with ownership checks and make
   retries idempotent. Verify the newest handshake on each end and send
   traffic bidirectionally with interface-bound probes.
3. **Prove routing:** exercise candidate WireGuard paths in a separate
   routing table with reserved addresses. Verify exact /32s, egress devices,
   next hops and live packets. For every destination prove that each next
   hop strictly decreases rank. Test link withdrawal and recovery and prove
   no public fallback under base outage.
4. **Cutover:** verify all participating nodes before moving traffic. For
   each destination, compute and validate a transition order in which the
   forwarding graph stays acyclic at every intermediate step. For a failed
   acknowledgement, stop and read kernel state before advancing. Where no
   safe ordering exists, surface that explicitly; do not claim hitless
   cutover or activate the candidate automatically. Keep the prior route
   manifest and processes available until verification passes.
5. **Rollback or retire:** roll back the route switch first, then remove
   only objects proven to belong to the failed candidate; never restart or
   reconfigure shared IPsec. If the previous backend was already down,
   report that explicitly rather than calling removal a service recovery.
   After the upgrade migration has verified traffic and committed, retire
   offline, independently verified Mesh profiles automatically using the
   exact saved ownership manifest. Retain protected rollback copies until
   the prescribed retention window. Never automate retirement of a live,
   changed or unverified object.

Reconciliation uses the same ownership and topology checks as Apply. It
repairs only the committed WireGuard generation, uses bounded retries and
reports the failing node, edge and phase without exposing keys. Missing
control-plane acknowledgement is uncertain, not evidence that no change
occurred; fetch actual owned state before retrying or rolling back.

## Migration automatically resumed after a signed upgrade

The package installer stages files and preserves network state. The upgraded
panel starts or resumes one Mesh migration job per saved topology after its
first successful health check, not in the installer and not on every boot.
A missing topology, unreachable node, unrelated live route collision, or any
legacy profile whose state cannot be proved blocks the job before destructive
work. Suppress the old Mesh reconciler during this job; leave existing
forwarding, base tunnel health and VPN services alone.

Persist the operation ID, generations, exact per-node object inventory and
phase acknowledgements independently of temporary process state. Restart
recovery re-reads live state, handles already-finished steps idempotently,
and resumes from the last verified phase. Once the new generation is the
committed owner and has passed the forwarding verification window, retire
only the prior generation's verified inactive Mesh objects. Save private
rollback copies of each owned profile and restore data before removal;
never wipe by prefix alone. If a legacy service is still active and cannot
be retired without touching shared StrongSwan, keep it and report the exact
blocker. Do not retry by deleting or restarting the shared service.

## Implementation and release gates

The draft already has a guarded WireGuard runtime and an opt-in lab Apply
path. Two-node Linux CI exercised real WireGuard/BIRD/BFD and systemd, retained
a pre-existing ESP/IPsec carrier through Apply and rollback, and proved
that traffic does not fall back when the carrier fails. Those tests used
BIRD and establish the transport behavior only. The new controller-planned
routing, cutover, and withdrawal behavior without BGP/BFD are **not implemented
or validated**. The opt-in prototype is not a production Apply path.

Next changes:

- [ ] Wire normal preview to report eligibility and concrete blockers, with
  zero writes. Separate configured/active/verified state in the UI.
- [ ] Implement node-owned key enrollment, persistent generation identity,
  guarded transactions and controller recovery after process or SSH loss.
- [ ] Replace BIRD/BFD with the route compiler, health checks, bounded
  candidate cutover and rollback. Remove BGP/IPsec from the Mesh UI and disable
  legacy backend writes in Mesh Apply, reconciliation and cleanup.
- [ ] Test a signed upgrade on two staging nodes, one with an active MMD VPN,
  then a three-node topology with a redundant route. Preserve the running VPN,
  base tunnel, firewall and route policy through install, Apply and rollback.
- [ ] Do an explicitly approved one-edge pilot on verified existing base
  tunnels. Expand in batches only once routes and live traffic are confirmed.
  No stable release or Core installation is authorized by this document.

Evidence: [two-node ESP test](https://github.com/soheil819/avameshsystem/actions/runs/49005659964)
and [cold legacy status regression](https://github.com/soheil819/avameshsystem/actions/runs/49008569832).

### Paused routing archive (isolated migration test only)

Once the node's borrowed WireGuard lease is armed for reboot, the dedicated old
routing units are confirmed inactive and disabled, the replacement routes and
original address are verified, and the old XFRM records are already retired,
the cold recovery module's root-only `archive-routing` action can remove the
two old Mesh routing JSON files from live inventory. It makes no systemd or
kernel changes and refuses any other old Mesh profile. It writes and checks
private byte-exact copies and a lease-bound SHA-256 receipt before unlinking
either original. Recovery verifies that receipt and both copies after a reboot,
including after an interrupted archive. `restore-routing-files` restores the
exact files without changing routing or enabling any service. Do this before
disarming. The copies are not a claim that the old XFRM transport can be safely
reactivated. This is not yet a production-wide automatic cutover.
