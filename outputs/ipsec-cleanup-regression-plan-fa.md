# برنامه و نتیجهٔ Regression برای cleanup‌ IPsec Mesh

> گزارش یا طرح تاریخی؛ برای نصب نسخهٔ جاری از [راهنمای پنل](../docs/guides/fa.md) استفاده کنید. نتیجه‌های آزمون فقط برای شرایط ثبت‌شده در همین سند اعتبار دارند.

## مسئله

در زمان restart، پیام kernel زیر دیده شده است:

```text
unregister_netdevice: waiting for ipsec... to become free; Usage count = negative
```

فرضیهٔ قابل‌آزمون این است که tunnelmgr پس از درخواست حذف، قبل از ناپدیدشدن واقعی XFRM device از sysfs موفقیت گزارش می‌کرد و systemd یا restart بعدی هم‌زمان وارد مسیر start می‌شد.

## قرارداد اصلاح‌شده

1. عملیات start/stop همان profile با قفل بین‌پردازه‌ای سریالی شود.
2. ابتدا IKE/CHILD SA خاتمه یابد و تا نبودن SA در خروجی StrongSwan صبر شود؛ timeout محدود و fail-closed باشد.
3. فقط address متعلق به همان profile حذف شود، سپس تنظیمات StrongSwan reload و XFRM device حذف شود.
4. بعد از `ip link del` تا ناپدیدشدن device از `/sys/class/net` صبر شود؛ ماندن device خطا است و موفقیت گزارش نمی‌شود.
5. device از قبل حذف‌شده idempotent باشد.
6. زمان systemd/API از کل بودجهٔ teardown و start کوتاه‌تر نباشد.

## تست‌های آفلاین

| تست | اثبات | محدودیت |
|---|---|---|
| `check-ipsec-cleanup-regression.py` | ordering، حذف address قبل از link، idempotent delete، fail-closed برای SA، bounded wait برای device، propagation خطای delete و serialization مسیر restart | sysfs و command boundary شبیه‌سازی شده‌اند |
| `check-ipsec-restart-timeout.py` | timeout بزرگ‌تر برای restart در `profiles.manage` | زمان‌بندی واقعی systemd اجرا نمی‌شود |
| `check-tunnel-lifecycle.py` | عدم شکستن قراردادهای cleanup/rebuild موجود | kernel و StrongSwan واقعی دخیل نیستند |
| `check-mesh-cleanup.py` و `check-mesh-route-cleanup.py` | ترتیب حذف BGP، route و link و تحمل orphan route | شبکهٔ واقعی اجرا نمی‌شود |

## اجرای fresh

همهٔ تست‌های جدول با `python3` اجرا شدند و موفق شدند: ۶ تست cleanup، تست timeout restart، ۲۲ تست lifecycle، و دو check مربوط به Mesh. `git diff --check` نیز بدون خطا بود.

## خارج از پوشش

این نتیجه ثابت نمی‌کند که رفتار unregister روی Linux kernel واقعی، نسخهٔ واقعی StrongSwan، systemd و بار هم‌زمان production بدون خطا است. برای اثبات نهایی باید روی یک Linux staging دارای XFRM/StrongSwan، با restart هم‌زمان و بررسی journal/kernel log اجرا شود؛ این مرحله عمداً انجام نشد و به سرور زنده یا راز نیاز ندارد.
