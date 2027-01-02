# Go migration — phase 1

Base: epsilon.26 (8404384). This local branch does not update a server,
activate a service, modify a tunnel, publish a release or change the panel API.

## Scope

- Port the read-only HAProxy managed-rule inventory parser to Go.
- Port Mesh manager version comparison to Go. The comparison does not install
  anything; equal/newer versions remain unchanged.
- Both implementations live in a standard-library-only Go package and a
  read-only CLI. HAProxy writes, routing and reconciliation, authentication,
  databases and credentials still use the existing code.

Python remains the reference in this phase. The optional shadow bridge runs
only when `AVAMESH_GO_READONLY_SHADOW=1` is set and a root-owned, non-writable,
non-symlink executable exists at `/opt/tunnelmgr/libexec/avamesh-readonly`,
including trusted ancestors. No executable is installed or enabled by the
installer. The Python adapter alone can be packaged. For inventory, only the
managed forwarding block is passed using stdin, not the unmanaged config
or the statistics credentials. Matching results are accepted; native errors,
timeouts, missing/untrusted executable and mismatches leave Python authoritative.
Errors do not produce an empty inventory or a version upgrade decision.
Python runtimes may format some unusual IPv6 addresses differently; the gate
preserves the original result. No speed improvement is claimed while both
implementations execute.

## Local verification

From this checkout, using a local Go toolchain (Go 1.23 or newer):

```sh
go test ./internal/readonly ./cmd/avamesh-readonly
go build -o /tmp/avamesh-readonly ./cmd/avamesh-readonly
python3 scripts/check-go-readonly-parity.py /tmp/avamesh-readonly
python3 scripts/check-mesh-version.py
python3 scripts/check-haproxy-stats.py
```

The parity harness uses synthetic configs and versions only and tests real
Python entry points, default-off behavior, redaction, trust gate, timeout and
mismatch fallback. It does not read or modify live configs or contact nodes.

## Next phase

Use an isolated Linux test node and the same production Python version for
shadow comparison. Measure throughput, CPU, subprocess overhead and parity
on sanitized generated fixtures; keep Python as the only authority for
HAProxy writes and update decisions. Switch read-only operations individually
only after successful Linux verification and retain a tested rollback.
There is no production deployment or release in this phase.
