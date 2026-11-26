"""HAProxy balancing choices shared by panel validation and config rendering."""

import hashlib

BALANCING_ALGORITHMS = {
    "roundrobin": ("roundrobin",),
    "leastconn": ("leastconn",),
    "source": ("source",),
    "consistent": ("source", "hash-type consistent"),
    "random": ("random",),
    "first": ("first",),
}


def is_balancing_algorithm(value: object) -> bool:
    return isinstance(value, str) and value in BALANCING_ALGORITHMS


def haproxy_balance_directives(value: str) -> tuple[str, ...]:
    """Return safe backend directives for a validated algorithm key."""
    try:
        return BALANCING_ALGORITHMS[value]
    except KeyError as error:
        raise ValueError("invalid HAProxy balancing algorithm") from error


def stable_server_id(identity: str) -> int:
    """Give consistent-hash rings an order-independent ID for each backend."""
    value = int.from_bytes(hashlib.sha256(identity.encode("utf-8")).digest()[:4], "big") & 0x7fffffff
    return value or 1
