# گزارش بررسی restart تونل‌های XFRM/IPsec

> گزارش تاریخی آزمون IPsec/XFRM؛ نتیجه‌ها را به WireGuard Mesh فعلی یا سرور تولید تعمیم ندهید.

## دامنه

مسیر restart پروفایل‌های Mesh از API پنل تا `tunnelmgr-network@…service`، helper سطح‌بالا و cleanup رابط XFRM بررسی شد. هیچ سرور زنده یا secret استفاده نشد.

## یافته‌ها

- API پنل برای درخواست مستقیم پروفایل، helper را هم‌زمان صدا می‌زند؛ ولی `privd.py` اتصال‌های Unix را در یک حلقه و ترتیبی پردازش می‌کند. مسیر بازسازی جفت تونل نیز زیر `NATIVE_PAIR_LOCK` است و دو endpoint را پشت‌سرهم تغییر می‌دهد. شواهدی از ارسال موازی stop/restart از این مسیرها پیدا نشد. systemd نیز jobهای یک unit را در همان unit هماهنگ می‌کند.
- restart پروفایل از `systemctl restart` با timeout سی‌ثانیه‌ای استفاده می‌کرد. cleanup XFRM شامل terminate کردن SA، بارگذاری مجدد تنظیمات StrongSwan و حذف رابط است؛ پس client می‌توانست قبل از پایان transaction برگردد، درحالی‌که job systemd ادامه داشت. این ناهماهنگی retry را محتمل می‌کرد.
- restart سرویس اصلی `tunnelmgr.service` در مسیر cleanup رابط XFRM نیست. واحد آن `ExecStop` مخصوص حذف XFRM ندارد؛ cleanup در واحد جداگانهٔ پروفایل شبکه اجرا می‌شود. از کد، شواهدی از شروع سرویس اصلی پیش از cleanup پروفایل به دست نیامد.
- پیام kernel با `Usage count` منفی با خطای teardown هم‌زمان است، اما به‌تنهایی علت را اثبات نمی‌کند. cleanup باید تا ناپدیدشدن SA و رابط kernel صبر کند و در timeout عملیات را ناموفق گزارش کند، نه اینکه شروع مجدد را موفق اعلام کند.

## تغییرهای این patch

- برای stop/start واحد پروفایل شبکه سقف ۱۲۰ ثانیه تعیین شد.
- restart پروفایل XFRM تا ۲۴۰ ثانیه و درخواست API آن تا ۲۷۰ ثانیه فرصت دارد؛ سقف‌ها bounded هستند و لایهٔ بالاتر از عملیات systemd زودتر برنمی‌گردد.
- cleanup ابتدا تا ۲۰ ثانیه انتظار می‌کشد تا strongSwan دیگر SA گزارش نکند، سپس فقط آدرس متعلق به پروفایل را حذف می‌کند و حذف رابط را با timeout و بررسی حضور sysfs تأیید می‌کند. مسیرهای Mesh متعلق به سرویس routing هستند؛ qdisc یا route نامرتبط پاک نمی‌شود.
- stop و start هر پروفایل XFRM با قفل فایل بین‌پردازه‌ای سری می‌شوند. در timeout، cleanup با خطای روشن متوقف می‌شود تا restart موفق زودهنگام گزارش نشود.

## بررسی‌ها

- `scripts/check-ipsec-restart-timeout.py`: موفق.
- `scripts/check-ipsec-cleanup-regression.py`: شش تست موفق.
- `scripts/check-mesh-runtime-retry.py`: موفق.
- `scripts/check-tunnel-lifecycle.py`: هر ۲۲ تست موفق.
- `scripts/check-mesh-systemd.py` و `scripts/check-mesh-cleanup.py`: موفق.
- بررسی زندهٔ systemd/kernel و بازتولید پیام kernel انجام نشد.
- timeout فراخوانی `ip link del` حد اجرای فرایند userspace را محدود می‌کند؛ رفتار unregister داخل kernel فقط روی میزبان Linux قابل تأیید است.
