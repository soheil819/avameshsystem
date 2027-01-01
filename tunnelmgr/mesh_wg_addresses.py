"""Plan WireGuard Mesh addresses without reassigning an existing identity."""
from collections.abc import Mapping
from ipaddress import IPv4Address, IPv4Network
import re
import zlib

_NODE = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")
_PRIVATE = tuple(IPv4Network(value) for value in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"))


def allocate_mesh_addresses(nodes, pool, reservations):
    """Produce a candidate address book; never modify the caller's book.

    Reservations include exact, previously committed bindings and temporarily
    absent nodes. A returning node keeps its address, and a removed node's
    address is never silently given to another. Persistence/commit and safe
    retirement are the controller's responsibility. The planner cannot infer
    an existing address from a fresh inventory; seed it from trusted state.
    """
    nodes = tuple(nodes)
    valid = lambda n: isinstance(n,str) and _NODE.fullmatch(n) is not None
    if (not 2 <= len(nodes) <= 128 or not all(map(valid,nodes))
            or len(set(nodes)) != len(nodes)):
        raise ValueError("Invalid Mesh address inventory")
    if not isinstance(reservations,Mapping) or len(reservations)>65534:
        raise ValueError("Invalid committed Mesh address book")
    block = IPv4Network(pool,strict=True)
    if not any(block.subnet_of(candidate) for candidate in _PRIVATE):
        raise ValueError("Mesh address pool must be private")
    size = block.num_addresses-2
    used = set()
    book = {}
    for node,value in reservations.items():
        if not valid(node) or not isinstance(value,str):
            raise ValueError("Invalid committed Mesh binding")
        address = IPv4Address(value)
        if address not in block or address in {block.network_address,block.broadcast_address}:
            raise ValueError("Committed Mesh address is outside the usable pool")
        if address in used:
            raise ValueError("Duplicate committed Mesh address")
        book[node] = str(address)
        used.add(address)
    if len(used) + sum(node not in book for node in nodes) > size:
        raise ValueError("Mesh pool has no room without reusing a reserved address")
    for node in sorted(nodes):
        if node in book:
            continue
        slot = zlib.crc32(node.encode("ascii")) % size
        for offset in range(len(used)+1):
            address = block.network_address + 1 + (slot+offset)%size
            if address not in used:
                book[node] = str(address)
                used.add(address)
                break
        else:
            raise ValueError("No unused Mesh address")
    return book
