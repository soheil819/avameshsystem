# Routed Mesh: WireGuard-only design

**Status:** proposed for review. Not a deployment or production readiness sign-off.

## Decision and ownership

WireGuard is the only supported encryption and forwarding backend for new
Routed Mesh generations. Mesh Apply, periodic reconciliation, status and
cleanup must not launch `swanctl`, use VICI, modify XFRM, or start/stop any
strongSwan unit. No automatic fallback to legacy Mesh IPsec.

The registered base tunnel remains owned by its existing manager. It may
itself use IPsec or another supported L3 tunnel. MMD, standalone VPN profiles,
registered base tunnels and their daemons remain unchanged by Mesh. The
first rollout retires only Mesh-managed objects with separately verified
ownership. Unknown or active legacy objects are not presumed safe to remove.

```text
BGP/BFD + routed customer traffic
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
  supported minimum. BFD or ping at small sizes is not a substitute for
  maximum-payload tests.
* Run BGP and BFD over the WireGuard adjacency, using explicit import/export
  for the Mesh address pool. No default route, management subnet, base
  endpoint or unrelated prefixes may be exported. A link owns only its
  device, socket, policy slot and service records. A node owns its dedicated
  BIRD config, sockets and Mesh routes, not the host's default BIRD instance.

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
3. **Prove routing:** exercise candidate BGP/BFD in an isolated routing table
   and with reserved verification addresses before steering production
   traffic. Verify exact expected /32 routes, next hops and live packets;
   total route count is not evidence. Verify no public fallback under base
   outage and working withdrawal/recovery on a redundant path.
4. **Cutover:** do not touch current forwarding until all participating
   nodes confirm readiness. Switch the selected routes in a bounded window
   with a per-node saved route manifest and end-to-end checks between phases.
   Keep the prior routes and processes available for recovery until the
   verification window passes. A partial cutover is not success.
5. **Rollback or retire:** roll back the route switch first, then remove
   only objects proven to belong to the failed candidate; never restart or
   reconfigure shared IPsec. If the previous backend was already down,
   report that explicitly rather than calling removal a service recovery.
   Do not automatically delete legacy records. Retire only offline,
   independently verified Mesh profiles after a separate operator approval.

Reconciliation uses the same ownership and topology checks as Apply. It
repairs only the committed WireGuard generation, uses bounded retries and
reports the failing node, edge and phase without exposing keys. Missing
control-plane acknowledgement is uncertain, not evidence that no change
occurred; fetch actual owned state before retrying or rolling back.

## Implementation and release gates

The draft already has a guarded WireGuard runtime and an opt-in lab Apply
path. Two-node Linux CI exercised real WireGuard/BIRD/BFD and systemd, retained
a pre-existing ESP/IPsec carrier through Apply and rollback, and proved
that traffic does not fall back when the carrier fails. The draft is **not**
the normal production Apply path; the control transport and installed
multi-node migration are not fully verified.

Next changes:

- [ ] Wire normal preview to report eligibility and concrete blockers, with
  zero writes. Separate configured/active/verified state in the UI.
- [ ] Implement node-owned key enrollment, persistent generation identity,
  guarded transactions and controller recovery after process or SSH loss.
- [ ] Wire BIRD candidate/cutover/rollback and disable legacy IPsec writes
  in every Mesh entry point, including scheduled reconciliation and cleanup.
- [ ] Test a signed upgrade on two staging nodes, one with an active MMD VPN,
  then a three-node topology with a redundant route. Preserve the running VPN,
  base tunnel, firewall and route policy through install, Apply and rollback.
- [ ] Do an explicitly approved one-edge pilot on verified existing base
  tunnels. Expand in batches only once routes and live traffic are confirmed.
  No stable release or Core installation is authorized by this document.

Evidence: [two-node ESP test](https://github.com/soheil819/avameshsystem/actions/runs/49005659964)
and [cold legacy status regression](https://github.com/soheil819/avameshsystem/actions/runs/49008569832).
