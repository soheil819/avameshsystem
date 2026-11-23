# Supplied PenguTunnel core

This directory contains the Linux amd64 PenguTunnel 6.2.1 binary supplied by
the avaMeshSystem operator in `PenguTunnel-6.2.1-Offline-Fix1-linux-amd64`.
The operator-selected build is retained byte-for-byte and verified against
`SHA256SUMS` before use. The bundle README describes this local build as patched
for offline activation; this repository does not patch or alter the executable.

The avaMeshSystem adapter writes core TOML and systemd units under its own
managed paths. It does not run the supplied interactive installer, rewrite
existing PenguTunnel installations, or change host firewall policy.

The binary is x86-64 Linux only. The supplied shell installer could not run on
the developer's macOS/arm64 host; the core itself is not executed during local
development. Linux integration tests are required before production use.

The panel adapter supports the core's TUN transports and IPX profiles, plus its
No-TUN TCP forward, TLS, WebSocket, and XHTTP transports. It writes matching
transport/security/tuning/forward sections, allocates endpoint ports, validates
both endpoints before creating either service, and rolls back a partially
created pair. TUN pairs can join routed Mesh and HAProxy backend selection;
No-TUN pairs have no interface and are not route backends. Host auto-tuning is
opt-in in the panel because the core may change global kernel settings.

The supplied binary was smoke-tested directly on the Finland/Germany hosts with
an isolated TCP TUN pair, bidirectional ping, and HTTP over the tunnel. The
panel adapter was deployed to the central panel as `gamma.01`; the central
health endpoint and served version title were verified after restart. Creating
a Pango tunnel from the live panel has not yet been tested.
