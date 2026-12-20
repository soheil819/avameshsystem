<div dir="rtl">

# راهنمای مدیریت avameshsystem

[صفحهٔ پروژه](../../README.md) · [English](en.md) · [فارسی](fa.md) · [Русский](ru.md) · [简体中文](zh-CN.md)

نسخهٔ فعلی پایدار [`epsilon.23`](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.23) و نسخهٔ آزمایشی [`epsilon.24`](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.24) است. بتا زبان روسی و چینی ساده‌شده را کنار فارسی و انگلیسی به خود پنل اضافه می‌کند. زبان از **تنظیمات ← زبان پنل** عوض می‌شود.

![داشبورد آوا مش با داده‌های نمونهٔ سرورها](../media/panel-overview.jpg)

## امکانات پنل

| صفحه | امکانات |
| --- | --- |
| نمای کلی | وضعیت سرورها و تونل‌ها، توپولوژی و نقشهٔ جهان، مصرف لحظه‌ای CPU، RAM، Swap و دیسک، سرعت ارسال و دریافت رابط شبکه، زمان روشن‌بودن و وضعیت آخرین نمونه. |
| سرورها | ثبت و آزمون اتصال SSH، نصب و ارتقای مدیریت‌کنندهٔ نود، همگام‌سازی وابستگی‌ها، مشاهدهٔ وضعیت سرویس‌ها و نسخه، تعیین موقعیت و گزارش منابع تلگرام برای هر سرور. مسیر SSH می‌تواند مستقیم، از سرور واسط یا از خط Xray باشد. نود مدیریت‌شده فهرست مشترک را می‌بیند و می‌تواند تغییر مسیر SSH خودش را درخواست کند. مسیر پیش از ذخیره آزمایش می‌شود. |
| تونل‌ها | ساخت دو سر، ویرایش پیکربندی و MTU، بررسی سلامت و تأخیر، وضعیت سرویس و حجم دریافت و ارسال، تست iperf3 برای لینک‌های واجد شرایط و عملیات شروع، توقف، راه‌اندازی مجدد و حذف. بازسازی ابتدا هر دو پیکربندی را اعتبارسنجی می‌کند، وضعیت قبلی را ثبت می‌کند و در صورت شکست برای بازگرداندن آن تلاش می‌کند. |
| نقشهٔ Mesh | نمایش توپولوژی، پیش‌نمایش، اعمال، تأیید و ترمیم مسیرها. Mesh جدید، WireGuard را روی تونل‌های فعال و مناسب لایهٔ ۳ به‌کار می‌گیرد. حذف مسیرهای Mesh، تونل‌های پایه را حذف نمی‌کند. |
| پورت‌فوروارد | شنوندهٔ TCP با HAProxy در مرکز یا نود، مقصد از همتای تونل یا آدرس Mesh، وزن، PROXY protocol v2 اختیاری، پایش سلامت و شمارندهٔ ترافیک. |
| خطوط پروکسی | واردکردن خروجی Xray، استفاده از آن برای SSH و ساخت فوروارد TCP یا UDP در مرکز یا نود. |
| کاربران و تنظیمات | نقش‌های مشاهده‌گر، اپراتور و مدیر، گذرواژه، تم، گواهی TLS، TOTP اختیاری و اتصال تلگرام و گیت‌هاب. مشاهده‌گر به وضعیت مجاز دسترسی دارد، اپراتور می‌تواند تونل بسازد و اداره کند و تنظیمات مدیریتی و استقرار با نقش مدیر انجام می‌شود. |

در نودهای مدیریت‌شده، قوانین HAProxy و Xray اعمال‌شده از مرکز فقط برای مشاهده هستند. در صورت دسترسی، وضعیت محلی هم نمایش داده می‌شود. شنود Xray اتصال به مقصد را تأیید نمی‌کند. اتصال مقصد را جداگانه آزمایش کنید.

![فهرست تونل‌های آوا مش با لینک‌های نمونه](../media/panel-tunnels.jpg)

## پروتکل‌ها و حالت‌های پشتیبانی‌شده

| خانواده | حالت‌ها |
| --- | --- |
| Backhaul | لینک Linux TUN با حامل TCP، TCPMux، X-TCPMux، WS، WSS، WSMux، WSSMux، X-WSMux و AnyTLS. IPX خام کپسوله‌سازی جداگانه دارد. مرکز دو سر لینک را هماهنگ می‌سازد. |
| Pango Core | حالت TUN لایهٔ ۳ روی TCP، UDP، DNS/UDP، SSH/TCP و PGprotocol-NUM1، NUM2 و NUM3، به‌علاوهٔ IPX خام با پروفایل ICMP، IPIP، OSPF، GRE، AH و ESP. حالت No-TUN لایهٔ ۴ از TCP forward، TLS، WS، WSS، XHTTP و XHTTPS پشتیبانی می‌کند. Direct و Reverse به نوع لینک بستگی دارند. Dualway فقط برای TUN روی TCP یا UDP است. |
| پروتکل‌های بومی لینوکس | GRE، IPIP، GRETAP، Geneve، VXLAN، 6to4، ISATAP، GRE FoU، IPIP FoU، SIT FoU و L2TPv3. بک‌اند از ERSPAN فقط برای آینه‌کردن ترافیک پشتیبانی می‌کند. این گزینه در فرم ساخت فعلی وجود ندارد. |
| VPN و IPsec | WireGuard، OpenVPN، IPsec کامل با IKEv2، ESP روی UDP با NAT-T و ESP خام. کد اجرای قدیمی OpenConnect/ocserv در پروژه هست، اما از فرم ساخت حذف شده و مسیر ساخت جفت آن در API پاسخ HTTP 410 می‌دهد. |
| Xray مدیریت‌شده | لینک‌های VLESS، VMess و Trojan. برای SSH یک نقطهٔ SOCKS محلی و برای فوروارد به مقصد مشخص، شنوندهٔ TCP یا UDP دارد. |
| HAProxy | فوروارد TCP با کمترین اتصال، چرخشی، IP مبدأ، هش پایدار IP مبدأ، تصادفی یا اولین مقصد سالم برای مسیر جایگزین. |

برای Mesh یک لینک واجد شرایط لایهٔ ۳ انتخاب کنید. ERSPAN ترافیک را آینه می‌کند و Pango No-TUN در لایهٔ ۴ کار می‌کند. برخی کپسوله‌سازی‌های بومی رمزنگاری ندارند. برای لینک رمزنگاری‌شده از WireGuard، OpenVPN یا IPsec استفاده کنید.

Xray مدیریت‌شده حامل‌های TCP/RAW، WebSocket، gRPC، HTTPUpgrade، XHTTP و mKCP را می‌پذیرد و از TLS و لینک‌های سازگار REALITY پشتیبانی می‌کند. مسیرهای آمار و Prometheus در راهنمای HAProxy آمده‌اند. [آمار HAProxy](../haproxy-stats.md)

## نصب روی سرور مرکزی

**Debian 12 به بعد یا Ubuntu 24.04 به بعد** با APT، **Python 3.11 یا جدیدتر**، systemd، ماژول‌های کرنل موردنیاز پروتکل و دسترسی root یا sudo را در نظر بگیرید. هسته‌های همراه Backhaul و Pango برای **amd64** هستند. Xray مدیریت‌شده از amd64 و arm64 پشتیبانی می‌کند. سرور به مخازن APT و برای نصب مستقل Xray به انتشار رسمی آن نیاز دارد.

نصب‌کننده فهرست بسته‌های APT را تازه می‌کند و وابستگی‌ها، از جمله HAProxy، WireGuard، OpenVPN، strongSwan، BIRD 2 و iperf3 را نصب می‌کند. اگر Swap فعال نباشد، ممکن است یک فایل دائمی **۵۱۲ مگابایتی** بسازد. UFW فعال قاعدهٔ TCP 8765 می‌گیرد. فایروال ارائه‌دهنده را جداگانه تنظیم کنید. HAProxy برای آمار و Prometheus روی TCP 18404 شنونده دارد. این پورت را به سامانهٔ پایش محدود کنید، چون `/metrics` احراز هویت ندارد.

### نصب تک‌خطی از بستهٔ تأییدشده

روی سرور مقصد با کاربر عادیِ دارای sudo اجرا کنید. به `curl`، نسخهٔ GNU از `tar` و `ssh-keygen` دارای امکان تأیید امضا نیاز دارید. فایل `avaTUN-release-allowed-signers` را از منبعی مستقل و مورداعتماد تهیه کنید و در پوشهٔ خانگی بگذارید یا مسیرش را در `AVAMESH_ALLOWED_SIGNERS` بدهید. کلید را از همان بسته‌ای که قرار است بررسی شود نگیرید. دریافت فایل عمومی به ورود گیت‌هاب نیاز ندارد. بسته قبل از استخراج و اجرای نصب با sudo تأیید می‌شود.

**پایدار `epsilon.23`**

```bash
( set -eu; umask 077; tag=epsilon.23; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

**بتا (اختیاری) `epsilon.24`**

```bash
( set -eu; umask 077; tag=epsilon.24; signers="${AVAMESH_ALLOWED_SIGNERS:-$HOME/avaTUN-release-allowed-signers}"; test -r "$signers" || { echo "Set AVAMESH_ALLOWED_SIGNERS to your independently trusted allowed-signers file." >&2; exit 1; }; work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT; archive="avameshsystem-$tag.tar.gz"; url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"; curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"; ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"; tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"; sudo bash "$work/avameshsystem-$tag/install.sh" )
```

پس از نصب، از بخش **تنظیمات ← به‌روزرسانی پنل** کانال پایدار یا بتا را انتخاب کنید. تغییر کانال خودکار نصب یا بازگشت انجام نمی‌دهد. اسکریپت شاخهٔ متغیر `main` را مستقیم با دسترسی روت اجرا نکنید.

### ورود اولیه و HTTPS

اگر صدور گواهی را تنظیم کرده‌اید، طبق راهنمای HTTPS همان نصب پیش بروید؛ Certbot وابستگی الزامی نیست.

۱. گذرواژهٔ تصادفی `admin` را از ترمینال نصب تازه بردارید و در جای امن نگه دارید. حساب‌های قبلی گذرواژهٔ فعلی‌شان را حفظ می‌کنند.

۲. سرویس‌ها و سلامت پنل را بررسی کنید. در صورت خطا، خروجی `sudo journalctl -u tunnelmgr.service -u tunnelmgr-privd.service -n 100 --no-pager` را بخوانید.

```bash
sudo systemctl is-active tunnelmgr.service tunnelmgr-privd.service
curl -fsS http://127.0.0.1:8765/health
```

۳. برای ورود اولیه از رایانهٔ خود `ssh -N -L 8765:127.0.0.1:8765 user@panel.example.com` را با نام و دامنهٔ خود اجرا کنید و `http://127.0.0.1:8765` را باز کنید. دسترسی مستقیم از شبکه به‌طور پیش‌فرض HTTPS و گواهی اولیهٔ خودامضا دارد. در **تنظیمات ← گواهی TLS** دامنه‌ای که به سرور اشاره می‌کند و ایمیل تماس ACME را وارد کنید، TCP 80 را برای صدور و تمدید آزاد و در دسترس بگذارید و گواهی صادر کنید. سپس با دامنهٔ خود به `https://panel.example.com:8765` بروید. TCP 8765 را به کاربران مجاز محدود کنید.

۴. گذرواژه را از پنل یا دستور زیر عوض کنید. TOTP در **امنیت حساب** از طریق HTTPS فعال می‌شود. پیش‌فرض اختیاری است. می‌توانید `TUNNELMGR_REQUIRE_ADMIN_TOTP=1` را در drop-in سرویس `tunnelmgr.service` تنظیم و سرویس را راه‌اندازی مجدد کنید تا ثبت TOTP برای مدیران اجباری شود.

```bash
sudo -u tunnelmgr env TUNNELMGR_HOME=/var/lib/tunnelmgr \
  python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py account password admin
```

برنامه در `/opt/tunnelmgr`، دادهٔ خصوصی در `/var/lib/tunnelmgr`، پیکربندی تونل در `/etc/tunnelmgr` و پس از فعال‌سازی، تنظیمات ربات در `/etc/avatun/telegram.json` است. پیش از ارتقا با دسترسی محدود نسخهٔ پشتیبان بگیرید. کلید خصوصی، توکن، لینک اشتراک و اسرار تونل را در Git یا لاگ قرار ندهید.

## ثبت نود و آزمون لینک

۱. در **سرورها** آدرس، پورت و حساب SSH و مسیر مدیریت را وارد کنید. فایروال نود باید مسیر SSH مرکز یا واسط را بپذیرد. نصب به root یا sudo غیرتعاملی نیاز دارد. می‌توانید کلید مدیریت بدهید یا با واردکردن گذرواژهٔ SSH فقط در زمان ثبت، نصب کلید را انجام دهید. پنل گذرواژهٔ SSH را نگه نمی‌دارد و کلید خصوصی را با مجوز `0600` ذخیره می‌کند.

۲. نصب نود را اجرا و نسخهٔ انتخاب‌شده را در هر دو سمت بررسی کنید. ورودی پروتکل یا پورت شنوندهٔ انتخابی را میان دو همتا در فایروال سرورها و ارائه‌دهنده مجاز کنید.

۳. در **تونل‌ها** دو سر، نوع، نقش و شنونده را تعیین کنید. بعضی جفت‌ها رابط و آدرس خصوصی آزاد را خودکار انتخاب می‌کنند. اگر فرم آدرس می‌خواهد، آدرس و subnet را با هر دو میزبان تطبیق دهید. وضعیت، IP همتا و تأخیر را پیش از فوروارد یا Mesh بررسی کنید.

۴. در **نقشهٔ Mesh** مسیرها را پیش‌نمایش و اعمال کنید. سپس شمار مسیرهای تأییدشده و عبور واقعی ترافیک را بررسی کنید. در HAProxy، شنود سرویس مقصد روی آدرس همتا یا Mesh و سلامت مقصد را بررسی کنید. در Xray، یک لینک وارد کنید، شنونده، نوع شبکه و مقصد را تعیین و اتصال را آزمایش کنید.

## تلگرام

برای **ربات تلگرام** از BotFather توکن بگیرید. در **تنظیمات ← ربات تلگرام** توکن و حداقل یک شناسهٔ عددی مدیر را وارد کنید. ذخیره، حساب داخلی و سرویس را راه می‌اندازد. برای دسترسی فقط‌خواندنی، شناسهٔ مشاهده‌گر اضافه کنید. از چت خصوصی مجاز `/start` بفرستید. ربات تا آماده‌شدن TLS معتبر دامنه با polling کار می‌کند. برای webhook و Mini App، TCP **8443** را در دسترس بگذارید و پس از آماده‌شدن TLS، `/app` را بزنید. خطاها در `sudo journalctl -u avatun-telegram.service` ثبت می‌شوند.

ربات و Mini App وضعیت سرورها، تونل‌ها، منابع زنده و فعالیت را نشان می‌دهند. اعلان قطعی و بازیابی و گزارش روزانه هم از ربات می‌آید. مدیر می‌تواند عملیات تأییدشدهٔ تونل، فوروارد HAProxy، گزارش عملیات و ارتقا را مدیریت کند. [فرمان‌ها و نحوهٔ دسترسی](../telegram.md)

## اتصال MCP، ارتقا و حذف

مدیر از تب **اتصال MCP** راهنمای macOS، Linux یا Windows را می‌بیند و توکن کوتاه‌مدتِ محدود به نودهای لازم ایجاد می‌کند. Codex وضعیت را می‌خواند و درخواست ساخت تونل ثبت می‌کند. اجرا فقط با تأیید صادرکنندهٔ توکن در پنل HTTPS انجام می‌شود و اجرای خودکار دسترسی ندارد.

برای به‌روزرسانی از داخل پنل، توکن Fine-grained محدود به همین مخزن را با **Metadata**، **Contents** و **Issues** فقط‌خواندنی وصل کنید. دریافت دستی بستهٔ عمومی حساب نمی‌خواهد، اما خود به‌روزرسان پنل به توکن نیاز دارد. کانال را در تنظیمات انتخاب کنید و قبل از ارتقا از داده‌ها بکاپ بگیرید. [GitHub Updates](../github-updates.md)

برای حذف، `sudo ./uninstall.sh` را از checkout روی همان سرور اجرا کنید. برای تأیید `REMOVE AVAMESHSYSTEM` را وارد کنید. این کار سرویس‌های مدیریت‌شدهٔ محلی را متوقف و برنامه و دادهٔ محلی را حذف می‌کند. پیش از اجرا از داده‌های لازم نسخهٔ پشتیبان بگیرید.

</div>
