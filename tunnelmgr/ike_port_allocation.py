"""Plan a random public IKEv2/NAT-T port for an isolated pair.

Availability is a snapshot, not a reservation. The caller must commit an
owner-scoped forwarding lease and positively verify the private strongSwan
NAT-T listener before advertising the port or starting either tunnel endpoint.
"""
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
import secrets

DEFAULT_IKE_PORTS = frozenset({500, 4500})
PORT_FIRST = 46000
PORT_LAST = 48999
FIRST_PROBE_SIZE = 24


@dataclass(frozen=True)
class IKEPortPlan:
    initiator: str
    responder: str
    # Public UDP forwarding port on the responder. Its backend listener is
    # service-scoped and may be a different port.
    public_udp_port: int
    # A custom destination requires the non-ESP marker on IKE_SA_INIT.
    # This is the verified private NAT-T listener, not a guessed source port.
    initiator_natt_port: int
    force_encap: bool = True

    def swanctl_port_options(self) -> dict[str, dict[str, int | str]]:
        # The responder listens on its prepared NAT-T socket behind the
        # forwarding rule, and must not match only one translated source port.
        return {
            self.initiator: {
                "encap": "yes", "local_port": self.initiator_natt_port,
                "remote_port": self.public_udp_port,
            },
            self.responder: {"encap": "yes"},
        }



def plan_ike_port(
    roles: Mapping[str, str],
    ready_natt: Mapping[str, int],
    in_use: Iterable[int],
    check_free: Callable[[str, tuple[int, ...]], Iterable[int]],
    *,
    random_sample=secrets.SystemRandom().sample,
) -> IKEPortPlan:
    if len(roles) != 2 or set(roles.values()) != {'client', 'server'}:
        raise ValueError('IKEv2 needs one initiator and one responder.')
    client = next(node for node, role in roles.items() if role == 'client')
    server = next(node for node, role in roles.items() if role == 'server')
    for node in (client, server):
        port = ready_natt.get(node)
        if type(port) is not int or not 1 <= port <= 65535 or port == 500:
            raise RuntimeError(f'No verified isolated NAT-T listener on {node}; no IKE ports were allocated.')
    exclusions = DEFAULT_IKE_PORTS | {ready_natt[client], ready_natt[server]} | set(in_use)
    candidates = [p for p in range(PORT_FIRST, PORT_LAST + 1) if p not in exclusions]
    randomized = random_sample(candidates, len(candidates))
    for pos in range(0, len(randomized), FIRST_PROBE_SIZE):
        batch = tuple(randomized[pos:pos + FIRST_PROBE_SIZE])
        # Do not trust an unsolicited port returned by an endpoint check.
        # If both endpoints reuse an address later, keeping this free on both
        # also avoids a pending lease conflict in the paired build.
        free = set(check_free(server, batch)) & set(check_free(client, batch))
        for port in batch:
            if port in free:
                return IKEPortPlan(client, server, port, ready_natt[client])
    raise RuntimeError('No free alternate IKEv2 UDP port is available on both endpoints.')


def allocate_verified_port(
    roles: Mapping[str, str],
    ready_natt: Mapping[str, int],
    in_use: Iterable[int],
    check_free: Callable[[str, tuple[int, ...]], Iterable[int]],
    reserve: Callable[[IKEPortPlan], str | None],
    verify: Callable[[IKEPortPlan, str], bool],
    release: Callable[[str], None],
    *,
    random_sample=secrets.SystemRandom().sample,
) -> tuple[IKEPortPlan, str]:
    """Reserve and verify a single pair before handing its ports to the caller.

    A reservation is an opaque ownership ID issued by the isolated-network
    backend, not a local in-memory lock. reserve() must atomically return None
    if another tunnel or service took the port after the availability checks.
    """
    excluded = set(in_use)
    for _ in range(8):
        plan = plan_ike_port(roles, ready_natt, excluded, check_free,
                             random_sample=random_sample)
        lease = reserve(plan)
        if lease is None:
            excluded.add(plan.public_udp_port)
            continue
        try:
            if not verify(plan, lease):
                raise RuntimeError('The reserved IKE forwarding route did not pass verification.')
        except Exception:
            release(lease)
            raise
        return plan, lease
    raise RuntimeError('IKEv2 ports changed during reservation; no tunnel was created.')
