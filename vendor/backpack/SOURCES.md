# BackPack runtime sources

The shipped Linux amd64 runtime is based on
[BackPack v2.1.0, commit 9bb4a4af1ebe7ff862df57c4c42f5415d432ae79](https://github.com/AminMGMT/BackPack/tree/9bb4a4af1ebe7ff862df57c4c42f5415d432ae79)
with [the included AvaMesh patch](backpack-v2.1.0-avamesh-tun-and-trust.patch).
Apply it to the upstream checkout and build the root Go package on Linux
amd64 with Go 1.26.12, CGO enabled and the libpcap development headers.
The Python integration and its tests are in this archive.

Unmodified helpers and their versioned upstream sources:

- [sing-box 1.14.2](https://github.com/SagerNet/sing-box/tree/v1.14.2).
- [NaiveProxy 154.0.8037.49-5](https://github.com/klzgrad/naiveproxy/tree/v154.0.8037.49-5).
- [Xray-core 26.3.27](https://github.com/XTLS/Xray-core/tree/v26.3.27).

See the individual license files in [licenses](licenses/) and the
checked-in SHA256SUMS for the installed artifacts.
