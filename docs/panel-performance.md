# Panel performance review

> Earlier performance review. [epsilon.22](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.22) added reused workers, grouped health checks and a lightweight node-side monitoring path; these are also in epsilon.23 and epsilon.24. They do not change tunnel forwarding settings.

## Changes
- SQLite schema setup and legacy data migrations run once per on-disk database version,
  not on each request. Reads of report preferences no longer write default values.
- Traffic counters are written in batches and loaded once per collection. A counter reset
  still adds the fresh sample; an alternate tunnel endpoint cannot take ownership.
- Resource polling keeps the two-second target while viewed and backs off to ten seconds
  when idle. The same SSH transport runs a small standalone sampler without importing
  the management panel on the slave. Tunnel/health probe cadence is unchanged.
- Identical live updates reuse one serialized frame; client disconnects no longer emit
  redundant tracebacks. A browser tab does not keep streams and periodic work active when hidden.
- Full browser snapshots run every 30 seconds with a healthy live stream and still use
  the ten-second fallback when it is unavailable. The active view is rendered on demand.
- Expired ephemeral authentication records are swept. Logout consumes its bounded request
  body before closing TLS, preventing a reset from replacing the successful response.

## Reproduce the synthetic comparison on Linux
Run against a copy of the pre-change panel source:
```bash
git show <baseline-commit>:tunnelmgr/tunnelctl.py >/tmp/avamesh-prev.py
python3 scripts/benchmark-panel-perf.py /tmp/avamesh-prev.py
python3 scripts/check-panel-performance.py
```

A test with 240 synthetic tunnels and eight managed-server records used 4,000 vs.
210 SQLite connections per mixed workload. Median CPU time for that workload was
about 1.64 seconds vs. 0.036 seconds. For a single local launch of the code normally
sent to a slave for a resource sample, resident memory was about 43 vs. 9 MiB,
measured immediately after collecting the sample. This excludes SSH network time,
does not measure idle processes on production, and is not a forecast of the fleet's
overall CPU or memory reduction. Compare before and after deployment on the same
host and comparable load to verify the real gain.
