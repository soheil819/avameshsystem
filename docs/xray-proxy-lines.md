# خطوط پروکسی و Xray مدیریت‌شده

> وضعیت شنود فقط موفقیت اتصال محلی را نشان می‌دهد. اتصال به سرویس مقصد را جداگانه بررسی کنید. نسخه‌ها و نصب در [راهنمای پنل](guides/fa.md) آمده‌اند.

نصب‌کننده Xray Core نسخهٔ 26.11.9 را با SHA-256 ثابت در `/opt/tunnelmgr/bin/xray` نصب می‌کند. این نسخه و سرویس `tunnelmgr-xray.service` از Xray یا x-ui موجود جدا هستند. نصب‌کننده فایل‌های اجرایی، تنظیمات و واحدهای سرویس آن‌ها را جایگزین، خاموش یا بازنویسی نمی‌کند.

در به‌روزرسانی یک سرور از پنل، نسخهٔ Core مدیریت‌شده از سرور مرکزی داخل بستهٔ SSH فرستاده می‌شود؛ در نتیجه مقصد برای نصب به GitHub دسترسی لازم ندارد. نصب مستقل، Core را مستقیماً از انتشار رسمی Xray دریافت و آرشیو و فایل اجرایی را با checksum ثابت بررسی می‌کند.

پیش از اعمال فوروارد، پورت‌های TCP و UDP روی IPv4 و IPv6 با listenerهای سیستم و پورت‌های منتشرشدهٔ Docker مقایسه می‌شوند. اگر آدرس درخواستی wildcard باشد، listenerهای همان خانواده نیز در نظر گرفته می‌شوند. listener متعلق به سرویس `tunnelmgr-xray` هنگام جایگزینی تنظیمات خودش مستثنا است. تداخل باعث رد درخواست با آدرس، پورت و در صورت امکان نام فرایند یا container مالک می‌شود. اگر listener پس از بررسی و پیش از راه‌اندازی ایجاد شود، شکست bind باعث بازگردانی تنظیمات قبلی می‌شود؛ سرویس دیگر متوقف نمی‌شود.

این نصب، مسیر پیش‌فرض شبکه و تنظیمات Xray/x-ui دیگری را تغییر نمی‌دهد. برای اجرای هم‌زمان دو Core، پورت و IP شنودشان باید جدا باشد.

### SSH management-only proxy profiles

An administrator can register a SOCKS5 or TLS-protected HTTPS proxy for **one already registered node** on the controller. Select that node when creating the profile. The node must have an existing management identity and an independently trusted host key in the panel's Mesh trust registry or the controller's root-managed SSH trust file. The SSH route is not changed by creating the profile: select it in the node's connection editor and save only after the normal SSH test succeeds. No general port forwarding, AI outbound use, public latency probe, or tunnel/default-route change is enabled by this profile. Failed connections do not fall back to another route.

SOCKS5 is only accepted for loopback or literal private-network proxy addresses because its proxy authentication exchange is not encrypted. For external proxy services, use HTTPS with a valid certificate; certificate checks cannot be disabled. The profile's proxy credentials are stored in the existing protected proxy configuration, not shown in inventory. Before deleting the node or changing its address, detach and delete associated management-only profiles. Existing VLESS/VMess/Trojan lines retain their current behavior.
