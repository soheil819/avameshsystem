# avaTUN | tunnel manager web panel

**مدیریت تونل‌ها و سرورها از یک پنل وب، همراه با نقشهٔ Mesh و ربات تلگرام. نسخهٔ پایدار فعلی gamma.19.**

avaTUN پنلی برای نصب و مدیریت تونل‌های لینوکس است. سرورها را با SSH اضافه کنید، تونل‌های دوطرفه بسازید، وضعیت و منابع را ببینید و مسیرهای TCP را با HAProxy مدیریت کنید.

## نصب سریع

مخزن خصوصی است؛ checkout را با دسترسی GitHub خود بگیرید، سپس روی Debian یا Ubuntu نصب را اجرا کنید:

```sh
git clone https://github.com/soheil819/avameshsystem.git
cd avameshsystem
export GITHUB_TOKEN=توکن_فقط‌خواندنی
sudo --preserve-env=GITHUB_TOKEN bash scripts/install-from-github.sh
```

توکن Fine-grained باید فقط دسترسی **Metadata: Read-only**، **Contents: Read-only** و **Issues: Read-only** به همین مخزن داشته باشد. نصب‌کننده فایل ریلیز را با کلید SSH ثابت‌شده در سورس بررسی می‌کند و تا پیش از تأیید امضای مستقل اجرا نمی‌کند. سپس پیش‌نیازها را نصب می‌کند و نشانی پنل و اطلاعات ورود اولیه را در ترمینال نشان می‌دهد. در صورت نبود Swap، فایل Swap پایدار ۵۱۲ مگابایتی ساخته می‌شود. پورت پیش‌فرض پنل ۸۷۶۵ است.

نسخهٔ پایدار فعلی avaTUN برابر gamma.19 است. شماره‌های نسخه با نام فازهای حرفی و شمارهٔ دور دنبال می‌شوند. حجم دریافتی، ارسالی و مجموع تبادل هر تونل و هر پورت HA در پنل و Telegram Mini App نمایش داده می‌شود. HTTPS به‌صورت پیش‌فرض با گواهی خودامضا فعال است؛ برای حذف هشدار مرورگر، از تنظیمات پنل گواهی معتبر دامنه نصب کنید.

### English

avaTUN is a Linux tunnel and server management dashboard with a Mesh map, live resource monitoring, HAProxy TCP forwarding, and an optional Telegram bot. The repository is private. Clone it with GitHub access, then install on Debian or Ubuntu with a Fine-grained token that has read-only Metadata, Contents, and Issues access to this repository:

```sh
git clone https://github.com/soheil819/avameshsystem.git
cd avameshsystem
export GITHUB_TOKEN=read_only_repository_token
sudo --preserve-env=GITHUB_TOKEN bash scripts/install-from-github.sh
```

The installer prints the panel URL and initial login credentials in the terminal. Test on non-production servers before operational use.

---

See [architecture](outputs/architecture-plan-fa.md) and [local run guide](docs/run-local-fa.md). avaTUN provides a password-based web dashboard, SQLite tunnel and server inventory, SSH-based remote installation and tunnel lifecycle actions, periodic ICMP health probes, and a topology view. Backhaul TUN integration uses the regular Backhaul manager installed on each endpoint.

## Start the dashboard

```sh
python3 tunnelmgr/tunnelctl.py init
python3 tunnelmgr/tunnelctl.py account create admin --role admin
./scripts/run-local.sh
```

Passwords are stored with salted scrypt hashes. The systemd service listens on port 8765 by default. Direct remote HTTP redirects to HTTPS by default, even with the bootstrap self-signed certificate. For first setup, forward loopback securely with `ssh -L 8765:127.0.0.1:8765 user@SERVER` and open `http://127.0.0.1:8765`. Configure a trusted certificate under **Settings → TLS certificate**. Keep TCP/80 reachable for certificate issuance and renewal. The local HTTP health check remains available.

TOTP enrollment is optional, including for administrators. Existing enrolled accounts still require their second factor. Enable or disable TOTP under **Account security** over HTTPS; disabling requires the current password and a fresh TOTP code.

To change the **deployment-wide** policy, use `sudo systemctl edit tunnelmgr.service` and add the desired settings in a drop-in (the values below are the defaults):

```ini
[Service]
Environment=TUNNELMGR_REQUIRE_HTTPS=1
Environment=TUNNELMGR_REQUIRE_ADMIN_TOTP=0
```

Set `TUNNELMGR_REQUIRE_HTTPS=0` to allow direct HTTP alongside HTTPS, or `TUNNELMGR_REQUIRE_ADMIN_TOTP=1` to require administrators to enroll. Restart the panel service to apply changes. Allow HTTP only on a trusted, firewalled network: passwords and session cookies on HTTP are not encrypted. TOTP enrollment and verification still require HTTPS. If a browser has cached HSTS, revisit the trusted HTTPS URL first to clear the panel's prior HSTS policy; browser HTTPS-only settings can still force upgrades.

The unified tunnel form lists Backhaul TUN, GRE, IPIP, GRETAP, Geneve, VXLAN, ERSPAN, 6to4, ISATAP, GRE/IPIP/SIT FoU, L2TPv3, IPsec/ESP modes, WireGuard, OpenVPN, and OpenConnect. Select direct or reverse for the endpoint role. The WireGuard, OpenVPN, and OpenConnect pair actions create coordinated endpoint configurations with per-side keys/certificates and peer addresses. OpenConnect uses ocserv and a fixed point-to-point `/31` address pair. Add Linux servers with SSH access to install or update the manager and control tunnel endpoints. During enrollment, the SSH password can bootstrap a per-server key and is then discarded; it is never stored. Uploaded or generated SSH keys are stored with mode `0600` under the controller data directory (for the installed service, `/var/lib/tunnelmgr/ssh-keys`). The health worker pings the configured peer through its tunnel interface every ten seconds. ERSPAN is reported as monitor-only because it mirrors traffic instead of carrying a bidirectional IP link.

The **Port forwarding** page manages TCP listeners with HAProxy on the panel server. Install `haproxy` on the controller, then select one or more local tunnel links; each link's peer tunnel IP becomes a backend path, with configurable weight, `leastconn`/`roundrobin`/source-affinity scheduling, and TCP health checks. The destination application must listen on those peer IPs (or on all interfaces). This page does not yet forward to LAN hosts behind a peer or balance arbitrary UDP services. On a managed node, its own panel shows HAProxy forwards already applied by the controller as read-only, with live listener and destination status when local HAProxy statistics are available.

For a two-ended link, create each endpoint on its server and reverse the local/peer addresses and peer IDs on the other side. The mesh view draws edges when the same tunnel ID is present on both servers; a combined transactional two-server wizard is not yet included.

## نصب از سورس

برای سورس موجود روی سرور، `sudo ./install.sh` همان نصب را بدون دریافت مخزن اجرا می‌کند. نصب‌کننده پیش‌نیازها و بسته‌های تونل پشتیبانی‌شده را نصب می‌کند، در صورت نبود Swap فعال یک Swap پایدار ۵۱۲ مگابایتی می‌سازد، سرویس‌ها را راه می‌اندازد و حساب اولیهٔ `admin` را ایجاد می‌کند. نشانی پنل و گذرواژهٔ تصادفی فقط در پایان ترمینال نمایش داده می‌شوند و گذرواژه در فایل متنی ذخیره نمی‌شود. برای تغییر نشانی نمایشی، `PANEL_HOST` را پیش از اجرا تنظیم کنید. اگر UFW فعال باشد، TCP پورت ۸۷۶۵ باز می‌شود؛ فایروال ارائه‌دهنده را جداگانه تنظیم کنید. HTTPS برای دسترسی مستقیم از شبکه به‌صورت پیش‌فرض اجباری است و از بخش **تنظیمات** می‌توان گواهی دامنه نصب کرد. برای شبکهٔ خصوصیِ مورد اعتماد، می‌توان اجبار را با `TUNNELMGR_REQUIRE_HTTPS=0` در سرویس پنل برداشت. فعال‌سازی TOTP برای هر حساب اختیاری است؛ حساب‌هایی که قبلاً فعالش کرده‌اند همچنان برای ورود به کد نیاز دارند.

For a source checkout already on the server, `sudo ./install.sh` runs the same installation without fetching from GitHub.

### Remove avaTUN / avaMeshSystem

Run the uninstaller from the avaTUN source directory on the host you want to
remove it from:

```sh
sudo ./uninstall.sh
```

Read the displayed scope, then type `REMOVE AVATUN` or `REMOVE AVAMESHSYSTEM` to confirm. The script
stops the panel, Telegram bot, and avaTUN-managed local tunnel services, then
removes the panel files, configuration, TLS data, and local application state.
This stops active tunnel profiles and the dedicated Mesh BIRD routing service
managed by avaTUN / avaMeshSystem on that host. It does not remove
system packages or shared services such as FRR, HAProxy, Certbot, or
StrongSwan; it preserves firewall rules, swap, kernel modules, the
`tunnelmgr` account, and avaTUN installations on remote servers. To remove a
remote installation, run its own uninstaller on that remote host.

The installer includes the supplied, checksum-verified Backhaul TUN core and its manager for Linux amd64. It installs them on first setup and preserves an already installed manager/core on later panel updates. Other CPU architectures still install avaTUN, but need a matching Backhaul core package before they can create Backhaul TUN links. The core's license and third-party notices are in `vendor/backhaul/`.

The underlying package installer is `scripts/install-preview.sh`; unlike `install.sh`, it is intended for updating an existing installation and does not create login credentials. Remote server updates transfer the same verified Backhaul assets. Existing accounts created under the former token scheme need a one-time password reset:

```sh
python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py account password admin
```

## CLI mesh deployment

`scripts/mesh-deploy.py` can apply a Backhaul TUN mesh to nodes already running the preview. It uses OpenSSH, creates per-link secrets, selects free listener/health ports and TUN interface names, and rolls back created endpoints if an edge fails.
