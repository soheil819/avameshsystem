"""Secret-free explanations for a failed final Mesh verification."""
from __future__ import annotations

from mesh_failover import mesh_graph_connected


def verification_failures(status: dict) -> list[str]:
    failures = []
    if not status.get('ready'):
        failures.append('live Mesh graph is disconnected')
    for node in status.get('nodes', []):
        ident = str(node.get('id', 'unknown'))
        if not node.get('active'):
            failures.append(f'{ident}: routing services are inactive')
    nodes = {str(node.get('id', 'unknown')) for node in status.get('nodes', [])}
    links = status.get('links', [])
    healthy = {str(link.get('id', 'unknown')) for link in links if link.get('active')}
    if not mesh_graph_connected(nodes, links, healthy):
        failures.append('healthy IPsec/BGP/BFD links do not connect every Mesh node')
    for profile in status.get('stale_profiles', []):
        failures.append(f"{profile.get('server')}/{profile.get('id')}: obsolete profile remains")
    return failures
