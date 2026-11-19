"""Secret-free explanations for a failed final Mesh verification."""
from __future__ import annotations


def verification_failures(status: dict) -> list[str]:
    failures = []
    if not status.get('ready'):
        failures.append('live Mesh graph is disconnected')
    for node in status.get('nodes', []):
        ident = str(node.get('id', 'unknown'))
        if not node.get('configured'):
            failures.append(f'{ident}: saved profiles differ from the live plan')
        elif not node.get('active'):
            failures.append(f'{ident}: routing services are inactive')
    for link in status.get('links', []):
        if not link.get('active'):
            failures.append(f"{link.get('id', 'unknown')}: IPsec/BGP/BFD link is inactive")
    for profile in status.get('stale_profiles', []):
        failures.append(f"{profile.get('server')}/{profile.get('id')}: obsolete profile remains")
    return failures or ['live Mesh health requirements were not satisfied']
