"""Transactional fresh-generation apply for the experimental Mesh backend.

Transport, guarded create/delete, and live verification are supplied by the
controller. Nothing in this layer upgrades a host or migrates a legacy Mesh.
"""
from __future__ import annotations

import re

_LINK_ID = re.compile(r"rmesh-wg-[a-f0-9]{8}\Z")


class MeshWireGuardApplyError(RuntimeError):
    def __init__(self, phase, incomplete=()):
        self.phase = phase
        self.incomplete = tuple(incomplete)
        suffix = "; cleanup needs review" if incomplete else ""
        super().__init__("Mesh WireGuard apply failed at "+phase+suffix)


def apply_fresh_generation(profiles, *, inventory, validate, create, start,
                           read, delete, verify_links, verify_forwarding,
                           progress=lambda phase: None):
    """Apply with no deletes other than rollback of this generation.

    `create` must be create-only and `delete` must atomically compare the
    expected saved profile before removing it. `read` returns None only for a
    proven 404; transport errors must raise. Hold the controller apply lock
    throughout. Each mutating callback must raise on uncertain acknowledgments.
    """
    if not isinstance(profiles,dict) or not 2<=len(profiles)<=128:
        raise ValueError("Invalid fresh Mesh generation")
    peer_profiles=[];bgp_profiles=[];routes_profiles=[]
    safe_node=re.compile(r"[a-z0-9][a-z0-9_-]{0,47}\Z")
    for node in sorted(profiles):
        if not isinstance(node,str) or not safe_node.fullmatch(node):
            raise ValueError("Invalid Mesh node")
        configs=profiles[node]
        links=[]
        for ident,cfg in configs.items():
            kind=cfg.get("kind")
            row=node,ident,cfg
            if _LINK_ID.fullmatch(ident) and kind=="mesh-wireguard":
                links.append(ident);peer_profiles.append(row)
            elif ident=="rmesh-bgp" and kind=="mesh-bgp":
                bgp_profiles.append(row)
            elif ident=="rmesh-routes" and kind=="routes" and cfg.get("routes")==[]:
                routes_profiles.append(row)
            else:
                raise ValueError("A fresh generation cannot own a base or legacy profile")
        if not links or set(configs)!={*links,"rmesh-routes","rmesh-bgp"}:
            raise ValueError("Mesh node profiles are incomplete")
        if configs["rmesh-routes"].get("requires")!=sorted(links):
            raise ValueError("Mesh route dependencies must match the new owned links")

    phase="preflight"
    attempted=[]
    try:
        progress(phase)
        for node in sorted(profiles):
            # Reject unknown inventory as well as an actually installed Mesh.
            if inventory(node)!=[]:
                raise RuntimeError("The host already has Mesh state or its inventory is unknown")
        for row in peer_profiles+bgp_profiles+routes_profiles:
            validate(*row)

        def apply(rows):
            for node,ident,config in rows:
                progress(phase)
                attempted.append((node,ident,config))
                create(node,ident,config)
            for node,ident,_ in rows:
                progress(phase)
                start(node,ident)

        phase="stage_links"
        apply(peer_profiles)
        phase="verify_links"
        progress(phase)
        if verify_links(profiles) is not True:
            raise RuntimeError("Mesh link forwarding is not verified")
        phase="stage_bgp"
        apply(bgp_profiles)
        phase="stage_routes"
        apply(routes_profiles)
        phase="verify_forwarding"
        progress(phase)
        if verify_forwarding(profiles) is not True:
            raise RuntimeError("Mesh forwarding is not verified")
        return {"ok":True,"nodes":len(profiles),"link_endpoints":len(peer_profiles)}
    except Exception:
        incomplete=[]
        for node,ident,cfg in reversed(attempted):
            try:
                current=read(node,ident)
                if current is None:
                    continue
                if current!=cfg:
                    incomplete.append((node,ident))
                    continue
                delete(node,ident,cfg)
            except Exception:
                incomplete.append((node,ident))
        # Never surface raw errors or complete profile bodies with private keys.
        raise MeshWireGuardApplyError(phase,incomplete) from None
