# avameshsystem 运维指南

[项目主页](../../README.md) · [English](en.md) · [فارسی](fa.md) · [Русский](ru.md) · [简体中文](zh-CN.md)

当前发布版本：[`epsilon.23`](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.23) **稳定版**，[`epsilon.24`](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.24) **测试版**。测试版在波斯语和英语之外增加了俄语和简体中文面板界面。可在 **设置 → 面板语言** 中切换。

![AvaMeshSystem 面板概览，使用示例服务器数据](../media/panel-overview-en.jpg)

## 面板功能

| 页面 | 功能 |
| --- | --- |
| 概览 | 查看服务器和隧道的健康状态、拓扑和世界地图、实时 CPU、内存、Swap、磁盘、网卡收发速率、运行时间及采样时效。 |
| 服务器 | 通过 SSH 纳管节点、测试连接、安装和更新管理程序、同步依赖、查看服务及版本，并设置地理位置和每台服务器的 Telegram 资源报告。可选择直连、跳板机或 Xray 作为 SSH 路径。受管节点可查看共享清单并申请更改自身的 SSH 路径，新路径在保存前会经过测试。 |
| 隧道 | 成对创建端点，编辑配置及 MTU，查看状态、延迟和收发流量，对符合条件的 IP 链路运行 iperf3，并启动、停止、重建或删除隧道。重建会先验证两端配置、记录原状态，失败时尝试恢复。 |
| Mesh 地图 | 支持查看拓扑、预览路由、部署、验证和修复。新 Mesh 在符合条件的活动 L3 隧道上使用 WireGuard 覆盖网络。移除 Mesh 不会删除底层隧道。 |
| 端口转发 | 在控制端或受管节点设置 HAProxy TCP 监听，以隧道对端或 Mesh 地址为后端，支持权重、可选 PROXY protocol v2、健康检查和流量统计。 |
| 代理线路 | 导入和管理 Xray 出站线路，为管理 SSH 指定代理，并在控制端或受管节点上设置 TCP 或 UDP 转发。 |
| 用户和设置 | 观察者、操作员和管理员三种角色，账户密码、主题、TLS 证书、可选 TOTP、Telegram 接入和 GitHub 更新。观察者可读取有权限的数据，操作员还可创建和操作隧道。管理配置及部署需要管理员权限。 |

受管节点可以查看控制端下发的 HAProxy 与 Xray 规则以及可用的本地状态。Xray 端口显示监听仅说明本地绑定成功，需单独验证到目标服务的连通性。

![AvaMeshSystem 隧道列表，使用示例链路](../media/panel-tunnels-en.jpg)

## 隧道、代理和转发类型

| 类别 | 支持的模式 |
| --- | --- |
| Backhaul | Linux TUN 链路使用 TCP、TCPMux、X-TCPMux、WS、WSS、WSMux、WSSMux、X-WSMux 或 AnyTLS 承载。原始 IPX 使用独立封装。控制端协调创建新链路的两个端点。 |
| Pango Core | L3 TUN 支持 TCP、UDP、DNS/UDP、SSH/TCP、PGprotocol-NUM1、NUM2、NUM3；原始 IPX 支持 ICMP、IPIP、OSPF、GRE、AH、ESP 配置。L4 No-TUN 支持 TCP forward、TLS、WS、WSS、XHTTP、XHTTPS。Direct 和 Reverse 取决于模式，Dualway 仅适用于 TCP 或 UDP TUN。 |
| Linux 原生隧道 | GRE、IPIP、GRETAP、Geneve、VXLAN、6to4、ISATAP、GRE FoU、IPIP FoU、SIT FoU、L2TPv3。后端的 ERSPAN 配置用于流量镜像，当前新建表单未提供该选项。 |
| VPN 和 IPsec | WireGuard、OpenVPN、IKEv2 IPsec、UDP 封装 ESP（NAT-T）和原始 ESP。OpenConnect/ocserv 保留旧版运行代码。当前新建表单已移除 OpenConnect，配对创建 API 返回 HTTP 410。 |
| 受管 Xray | 导入 VLESS、VMess、Trojan 分享链接。为管理 SSH 提供本地 SOCKS 端点，并提供 TCP 或 UDP 监听，用于转发到指定目标。 |
| HAProxy | TCP 转发支持最少连接、轮询、源 IP、源 IP 一致性哈希、随机和首个健康后端故障切换。 |

构建路由 Mesh 时应选用符合条件的 L3 链路。ERSPAN 用于镜像流量，Pango No-TUN 工作在 L4。部分原生封装不加密。需要加密时，选用 WireGuard、OpenVPN 或 IPsec。

受管 Xray 支持 TCP/RAW、WebSocket、gRPC、HTTPUpgrade、XHTTP 和 mKCP 传输，以及 TLS 和符合条件的 REALITY 链接。HAProxy 统计及 Prometheus 指标另有说明。[HAProxy 统计](../haproxy-stats.md)

## 安装控制端

建议使用 **Debian 12 或更新版本，或 Ubuntu 24.04 或更新版本**。需要 APT 提供的 **Python 3.11+**、systemd、支持所选协议的 Linux 内核模块，以及 root 或 sudo 权限。随附的 Backhaul 与 Pango 核心为 **amd64**，受管 Xray 支持 amd64 和 arm64。主机需要访问 APT 软件源。独立安装 Xray 时还需要访问官方发布文件。

安装程序会更新 APT 软件包列表，并安装 HAProxy、WireGuard 工具、OpenVPN、strongSwan、BIRD 2、iperf3 等依赖。系统没有启用交换空间时，可能会创建 **512 MiB** 的持久 Swap 文件。若启用了 UFW，则安装程序会放行 TCP 8765。云服务商防火墙需单独配置。HAProxy 在 TCP 18404 上提供统计和 Prometheus 指标，`/metrics` 无需认证，因此应将该端口限制为监控系统访问。

### 单行安装：先验证发布包

在目标 Linux 服务器上，以具有 sudo 权限的普通用户运行下方任意一行。需要 `curl`、GNU `tar` 和支持签名验证的 OpenSSH `ssh-keygen`。请从独立可信的来源获取 `avaTUN-release-allowed-signers`，存放在主目录，或用 `AVAMESH_ALLOWED_SIGNERS` 指定路径。不要从待验证的发布包中取得用于验证的密钥。下载公开附件无需登录 GitHub。命令先验证签名，再解压并通过 sudo 启动安装程序。

**稳定版 `epsilon.23`**

```bash
( set -eu; umask 077; tag=epsilon.23; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

**测试版（自愿使用） `epsilon.24`**

```bash
( set -eu; umask 077; tag=epsilon.24; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

安装之后，在 **设置 → 面板更新** 中选择稳定版或测试版频道。切换频道不会自动安装或回退版本。不要将可变 `main` 分支上的脚本直接交给高权限 shell。

### 首次登录与 HTTPS

如已配置证书签发，请按该实例的 HTTPS 指南操作；Certbot 不是必需依赖。

1. 全新安装后，从终端保存随机生成的 `admin` 密码。已有账号继续使用原密码。请妥善保管安装输出。
2. 检查两个服务及本机健康接口。服务异常时，查看 `sudo journalctl -u tunnelmgr.service -u tunnelmgr-privd.service -n 100 --no-pager`。

   ```bash
   sudo systemctl is-active tunnelmgr.service tunnelmgr-privd.service
   curl -fsS http://127.0.0.1:8765/health
   ```

3. 从工作电脑运行 `ssh -N -L 8765:127.0.0.1:8765 user@panel.example.com`，将用户名和主机名替换为实际值，再打开 `http://127.0.0.1:8765`。面板默认要求直接远程访问使用 HTTPS，首次安装使用自签名证书。在 **设置 → TLS 证书** 中填写已解析到本机的域名和 ACME 联系邮箱，确保 TCP 80 空闲且可供签发及续期使用，然后签发证书。用自己的域名打开 `https://panel.example.com:8765`，并将 TCP 8765 限制为授权管理客户端访问。
4. 如需修改密码，请使用账户界面或以下命令。通过 HTTPS 在 **账户安全** 中启用 TOTP。默认情况下 TOTP 可选。若要强制管理员注册 TOTP，在 `tunnelmgr.service` 的 systemd drop-in 中设置 `TUNNELMGR_REQUIRE_ADMIN_TOTP=1`，随后重启服务。

   ```bash
   sudo -u tunnelmgr env TUNNELMGR_HOME=/var/lib/tunnelmgr \
     python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py account password admin
   ```

程序文件在 `/opt/tunnelmgr`，私有数据在 `/var/lib/tunnelmgr`，隧道配置在 `/etc/tunnelmgr`。启用机器人后，Telegram 配置位于 `/etc/avatun/telegram.json`。升级前备份并限制备份的访问权限。SSH 私钥、机器人令牌、代理分享链接和隧道凭据应保存在 Git 和日志之外。

## 纳管节点并验证链路

1. 在 **服务器** 页面输入主机、SSH 端口和账号，选择管理路径。节点的防火墙需要允许控制端或所选跳板机发起 SSH 连接。安装需要 root 或非交互式 sudo。提供管理密钥，或在纳管时输入一次 SSH 密码以安装密钥。面板不会保留密码，私钥权限为 `0600`。
2. 安装节点管理程序，确认两端运行所选的发布版本。在主机和服务商防火墙上，仅对相应对端放行所选的 IP 协议或 TCP/UDP 监听端口。
3. 在 **隧道** 中选择两端、传输方式、角色和监听端口。部分配对类型会自动分配可用的私网地址和接口。若需填写地址，请在两台主机上检查地址和子网冲突。用于转发或 Mesh 前，确认链路状态、实际对端 IP 和延迟。
4. 在 **Mesh 拓扑图** 中预览并应用路由，检查已验证的路由数量，然后测试端到端流量。HAProxy，检查应用是否监听对端或 Mesh 地址，以及后端健康状态。对于 Xray，导入单条分享链接，选择监听、网络和目标，再测试连接。

## Telegram

要使用 **Telegram 机器人**，先在 BotFather 创建机器人并取得令牌。在 **设置 → Telegram 机器人** 中输入令牌及至少一位管理员的数字 Telegram 用户 ID 后保存。面板会创建内部账号并启动服务。可添加观察者 ID 以授予只读访问。在获准的私聊中发送 `/start`。面板域名尚未配置受信任的 TLS 时，机器人使用长轮询。Webhook 和 Mini App 需要开放 TCP **8443**，证书就绪后可发送 `/app`。日志可通过 `sudo journalctl -u avatun-telegram.service` 查看。

机器人和 Mini App 可查看服务器、隧道、实时资源与活动。机器人还会发送故障、恢复通知和每日报告。管理员可确认隧道操作、管理 HAProxy 转发、查看审计记录并安装已检查的更新。[Telegram 命令和权限](../telegram.md)

## MCP、更新和卸载

以管理员身份打开 **MCP 连接**，可查看 macOS、Linux 和 Windows 的配置指南。签发限定节点范围的短期令牌。Codex 可以读取状态和提交创建隧道的请求，执行前必须由令牌签发者在 HTTPS 面板中明确批准，不会自动执行。

若通过面板更新，请连接仅针对本仓库的细粒度令牌，并赋予 **Metadata**、**Contents** 和 **Issues** 的只读权限。尽管发布附件可公开下载，面板更新器仍需要令牌。更新前请备份状态，并在设置中选择频道。 [GitHub Updates](../github-updates.md)

在要卸载的主机上进入仓库目录并运行 `sudo ./uninstall.sh`，按提示输入 `REMOVE AVAMESHSYSTEM`。卸载会停止本机受管服务并删除程序和本地状态。先备份需要保留的数据，再逐台执行。
