Warning: truncated output (original token count: 16935)
Total output lines: 860

## avaTUN beta.39

- مسیرهای ثابت Mesh با متریک بالاتر نصب می‌شوند تا مسیر BGP سالم بر آن‌ها اولویت داشته باشد؛ BIRD هم مسیرهای ثابت مدیریت‌شده را به‌عنوان مسیر قابل‌اعتماد وارد نمی‌کند.
- باز کردن نقشه دیگر وضعیت زندهٔ Mesh را از سرورها نمی‌خواند. آخرین وضعیت موفق در همان مرورگر کش می‌شود و فقط «بازخوانی Mesh» خواندن زنده را اجرا می‌کند.

## avaTUN beta.38 · مسیر جایگزین SSH و انتظار محدود Mesh

- اگر اتصال SSH مستقیم به یک سرور در مرحلهٔ برقراری شکست بخورد، پنل می‌تواند از حداکثر دو سرور ثبت‌شده و در دسترس به‌عنوان jump host عبور کند و مسیر موفق را برای تلاش‌های بعدی ترجیح دهد.
- درخواست‌های تغییردهنده فقط در خطاهای پیش از اجرای فرمان روی سرور از مسیر جایگزین استفاده می‌کنند؛ timeout مبهمِ فرمان‌های تغییردهنده تکرار نمی‌شود.
- انتظار خواندن طرح و وضعیت زندهٔ Mesh برای قفل عملیات به یک دقیقه محدود شد تا درخواست خواندن برای همیشه معطل نماند.

## avaTUN beta.37 · انتخاب درست مبدأ و مسیر Mesh

- پروفایل مسیر Mesh حالا همهٔ مسیرهای محاسبه‌شده را نصب می‌کند و IP Mesh همان سرور را به‌عنوان مبدأ ترجیحی می‌گذارد؛ ارتباط به IPهای Mesh از خود سرور هم بدون تعیین دستی مبدأ پاسخ می‌گیرد.
- وضعیت Mesh فقط وقتی «اعمال‌شده» گزارش می‌شود که پیکربندی route، لینک‌ها و گره‌ها با طرح فعلی همخوان باشد.

## avaTUN beta.36 · اعتبارسنجی پیش از اعمال Mesh

- همهٔ پروفایل‌های تولیدشده روی سرور مقصد پیش از هر تغییر زنده اعتبارسنجی می‌شوند؛ خطا دقیقاً نام سرور و پروفایل را نشان می‌دهد و از شروع اعمال نیمه‌کاره جلوگیری می‌کند.
- وضعیت اعتبارسنجی هر سرور در پنل نمایش داده می‌شود.

## avaTUN beta.35 · مذاکرهٔ خودکار IPsec Mesh

- برای Mesh روی زیرساخت IPsec IKEv2، UDP encapsulation دیگر اجباری نیست؛ strongSwan فقط در صورت تشخیص NAT از UDP/4500 استفاده می‌کند. این کار از گیرکردن لینک‌هایی جلوگیری می‌کند که مسیر مستقیم UDP/4500 در آن‌ها به یک سمت نمی‌رسد.
- سایر لینک‌های Mesh رفتار قبلی خود را حفظ می‌کنند.

## avaTUN beta.34 · بازیابی CHILD_SA گیرکرده

- پیش از تلاش مجدد برای CHILD_SA، IKE_SA نیمه‌کارهٔ همان لینک پاک می‌شود تا مذاکرهٔ تازه از وضعیت `CONNECTING` قبلی استفاده نکند.
- حلقهٔ reconciliation روی سرورهای Slave که موجودی مرکزی Mesh ندارند اجرا نمی‌شود؛ خطای تکراری inventory در لاگ آن‌ها حذف شد.

## avaTUN beta.33 · ترمیم قابل‌اقدام Mesh

- وضعیت قطع CHILD_SA و اختلاف پیکربندی سرورها جداگانه در پنل توضیح داده می‌شود.
- برای لینک‌های نیازمند تلاش مجدد یا تنظیمات ناهماهنگ، مدیر پنل می‌تواند اعمال Mesh را از همان وضعیت آغاز کند؛ اجرای موجود پیش از تغییرات تأیید می‌گیرد.

## avaTUN beta.32 · پاک‌سازی مطمئن‌تر Mesh

- مهلت توقف پروفایل‌های XFRM Mesh به ۱۲۰ ثانیه افزایش یافت تا پایان پاک‌سازی strongSwan و رابط XFRM باعث timeout زودهنگام و باقی‌ماندن پروفایل نشود.
- پیام‌های پرتکرار خواندن وضعیت هنگام حذف Mesh مهار شدند و دکمهٔ بازخوانی تا پایان حذف غیرفعال می‌شود.

## avaTUN beta.31 · پایدارسازی ارتباط SSH با سرورها

- درخواست‌های SSH هم‌زمان به یک سرور در صف اجرا می‌شوند تا مانیتورینگ و اعمال Mesh باعث ازدحام اتصال‌های اولیه نشوند.
- قطع اتصال در مرحلهٔ KEX با وقفهٔ محدود دوباره امتحان می‌شود؛ خطاهای احراز هویت یا فرمان راه دور همچنان بی‌درنگ گزارش می‌شوند.

## avaTUN beta.30 · جلوگیری از مذاکرهٔ هم‌زمان IKE در Mesh

- برای Meshهایی که زیرساختشان IKEv2 است، یک همتا به‌عنوان آغازگر ثابت انتخاب می‌شود؛ همتای دیگر CHILD_SA را نمی‌آغازد و منتظر مذاکرهٔ همان همتا می‌ماند.
- پس از ریستارت یا بازیابی CHILD_SA، هر دو سمت دیگر هم‌زمان برای همان IKE_SA درخواست نمی‌فرستند.

## avaTUN beta.29 · تشخیص و بازیابی CHILD_SA قطع‌شده

- وضعیت لینک Mesh IPsec از CHILD_SA نصب‌شده در strongSwan سنجیده می‌شود، نه فقط فعال‌بودن سرویس systemd.
- اگر سرویس one-shot فعال بماند ولی CHILD_SA از بین رفته باشد، اعمال Mesh مذاکرهٔ SA را دوباره آغاز می‌کند.

## avaTUN beta.28 · Mesh روی تونل‌های IKEv2

- Mesh IKE برای لینک‌هایی که زیرساختشان IPsec IKEv2 است از آدرس‌های بیرونی همتای همان تونل استفاده می‌کند؛ بسته‌های IKE خود strongSwan از سیاست XFRM عبور نمی‌کنند و از آدرس selector داخلی، مذاکرهٔ Mesh بی‌پاسخ می‌ماند.
- تونل‌های اصلی دست‌نخورده می‌مانند؛ هر لینک Mesh همچنان CHILD_SA و XFRM interface مستقل خودش را دارد.

## avaTUN beta.27 · همگام‌سازی asset پنل با API Mesh

- فایل‌های JavaScript پنل از سورس بازسازی شدند؛ beta.26 کدهای جدید job وضعیت/پیش‌نمایش/حذف را در bundle منتشرشده نداشت.
- URL bundle پنل نسخه‌دار شد تا پس از ارتقا فایل قبلی cache نشود.
- workflow انتشار، bundleهای پنل را بازسازی و سازگاری خروجی با فایل‌های commitشده را بررسی می‌کند.

## avaTUN beta.26 · رفع کش نسخه و پیش‌نمایش Mesh

- برچسب cache فایل‌های پنل با نسخهٔ انتشار هماهنگ شد تا مرورگر پس از به‌روزرسانی کد قدیمی رابط را نگه ندارد.
- خواندن inventory برای پیش‌نمایش مسیر Mesh هم به job پس‌زمینه منتقل شد و مرحلهٔ خواندن شبکه و پروفایل هر نود را نمایش می‌دهد.

## avaTUN beta.25 · بارگذاری پایدار وضعیت Mesh

- خواندن وضعیت Mesh در job پس‌زمینه انجام می‌شود و پنل پیشرفت بررسی توپولوژی و پروفایل هر سرور را نمایش می‌دهد؛ پاسخ HTTP دیگر برای خواندن‌های طولانی SSH باز نمی‌ماند.
- پس از اعمال Mesh، پنل از وضعیت تأییدشدهٔ همان عملیات استفاده می‌کند و هشدارهای پاک‌سازی باقی‌مانده را درست گزارش می‌دهد.

## avaTUN beta.24 · حفظ مسیر Mesh هنگام افت لینک IPsec

- وابستگی سرویس مسیرهای Mesh به لینک‌های XFRM از `Requires` به `Wants` تغییر کرد؛ لینک‌ها هنگام شروع مرتب می‌شوند، ولی خاموشی یک لینک دیگر سرویس مسیرهای باقی‌مانده را متوقف نمی‌کند.
- نصب beta.24 وابستگی‌های باقی‌مانده از نسخهٔ قبلی را هم بدون restart سرویس‌ها به‌صورت اتمی مهاجرت می‌دهد.
- وضعیت فعال‌بودن BGP/BFD و اتصال گراف سالم در بررسی نهایی حفظ می‌شود؛ لینک‌های غیرفعال همچنان در پنل جداگانه گزارش می‌شوند.

## avaTUN beta.23 · حفظ Mesh متصل هنگام افت یک لینک

- بررسی نهایی Mesh بر اتصال گراف مسیرهای سالم، BGP/BFD و فعال‌بودن سرویس‌های مسیریابی تکیه می‌کند؛ لینک‌های افزونهٔ از دست‌رفته دیگر کل استقرار را بی‌جهت rollback نمی‌کنند.
- وضعیت هر لینک و اختلاف پیکربندی همچنان جداگانه در پنل نمایش داده می‌شود.

## avaTUN beta.22 · جلوگیری از نصب تکراری و رقابت پیکربندی

- هنگام اعمال Mesh، مدیر تونل فقط روی نودهای قدیمی یا با نسخهٔ نامشخص به‌روزرسانی می‌شود.
- نوشتن پیکربندی HAProxy با قفل مشترک و فایل موقت یکتا انجام می‌شود تا نصب و تغییرهای هم‌زمان روی یکدیگر ننویسند.

## avaTUN beta.21 · بازیابی دسترسی پس از نصب و عیب‌یابی Mesh

- نصب‌کننده ماژول تشخیص خطای نهایی Mesh را با مجوز خواندن مناسب برای سرویس پنل نصب می‌کند.
- بررسی نهایی Mesh علت ناموفق‌بودن هر نود و لینک را در گزارش عملیات ثبت می‌کند.
- مسیر جایگزین BGP/BFD هنگام خرابی یک لینک مستقل ارزیابی می‌شود و لینک خراب برای تلاش مجدد باقی می‌ماند.

## avaTUN beta.20 · مسیر جایگزین Mesh هنگام خرابی لینک

- لینک خراب IPsec به‌صورت جدا از گراف فعال کنار گذاشته می‌شود؛ استقرار ادامه می‌یابد اگر مسیرهای باقی‌مانده همهٔ نودها را وصل کنند.
- سلامت مش با پیوستگی مسیرهای BGP/BFD سنجیده می‌شود، نه سالم‌بودن همهٔ لینک‌های افزونه.
- rollback پیکربندی BGP قبلی را بدون توقف BIRD برمی‌گرداند؛ لینک IPsec ناموفق برای تلاش مجدد علامت‌گذاری می‌شود.

## avaTUN beta.19 · فعال‌سازی idempotent لینک IPsec

- اگر سمت اول، CHILD_SA را روی هر دو peer برقرار کرده باشد، سمت دوم نصب‌شدن همان SA را تشخیص می‌دهد و درخواست duplicate نمی‌فرستد.
- خطای `CAP_DAC_OVERRIDE` مربوط به plugin اختیاری strongSwan است؛ علت شکست گزارش‌شده، initiate دوبارهٔ CHILD_SA موجود بود.

## avaTUN beta.18 · اصلاح سربرگ نسخه و cache رابط

- سربرگ صفحهٔ ورود، عنوان مرورگر و نشانی cache فایل‌های ثابت با نسخهٔ جاری هماهنگ شدند.
- fallback نمایش نسخهٔ پنل هم به beta.18 به‌روز شد.

## avaTUN beta.17 · نمایش پیشرفت دقیق لینک‌های Mesh

- مرحلهٔ فعال‌سازی IPsec اکنون پیشرفت را برای هر سرور و لینک جداگانه گزارش می‌کند تا پنل روی یک عنوان کلی ثابت نماند.
- متن انتظار دیگر کاربر را به باز نگه‌داشتن صفحه ملزم نمی‌کند و آغاز و پیشرفت عملیات از ماژول زبان fa/en می‌آید.

## avaTUN beta.16 · بارگذاری هم‌زمان تنظیمات دو سر IPsec

- پیش از شروع مذاکره، تنظیم IPsec همهٔ لینک‌ها روی هر دو سر در strongSwan بارگذاری می‌شود؛ لینک‌ها دیگر پیش از آماده‌شدن پیکربندی peer آغاز نمی‌شوند.
- مرحلهٔ بارگذاری مستقل و قابل‌پیگیری است؛ شروع CHILD_SA فقط پس از آماده‌شدن تنظیمات دو طرف انجام می‌شود.

## avaTUN beta.15 · نمایش درست خطای واقعی Apply Mesh

- خطای HTTP یا اجرای Mesh دیگر به‌خاطر وجود کلمهٔ `network` در متن خطا به‌اشتباه قطع ارتباط مرورگر تشخیص داده نمی‌شود؛ فقط خطای واقعی fetch موقتاً retry می‌شود.

## avaTUN beta.14 · صف‌بندی امن Apply در زمان refresh Mesh

- Apply دیگر هنگام اجرای خواندن وضعیت Mesh یا reconcile خودکار با خطای تداخل فوری شکست نمی‌خورد؛ تا چهار دقیقه برای آزاد شدن قفل مشترک منتظر می‌ماند.
- پنل مرحلهٔ انتظار برای آزاد شدن قفل را به فارسی و انگلیسی نمایش می‌دهد؛ اگر قفل بیش از چهار دقیقه مشغول بماند، خطای روشن و قابل اقدام می‌دهد.

## avaTUN beta.13 · بازیابی وضعیت عملیات Mesh

- worker اعمال Mesh اکنون خطاهای غیرعادی و خروج زودهنگام را به وضعیت نهایی تبدیل می‌کند تا پنل در حالت «در حال اعمال» گیر نکند.
- مرحلهٔ جاری از ماژول زبان fa/en ترجمه می‌شود و وضعیت idle پس از گم‌شدن job به پیام روشن تبدیل می‌شود.

## avaTUN beta.12 · اجرای پس‌زمینهٔ اعمال Mesh

- اعمال IPsec/BGP در پس‌زمینه اجرا می‌شود و پنل وضعیت و نتیجه را پیگیری می‌کند؛ قطع پاسخ مرورگر، اجرای طولانی روی سرورها را دیگر به‌اشتباه ناموفق نشان نمی‌دهد.

## avaTUN beta.11 · استفاده از IPXهای TCP و ICMP در Mesh

- فیلتر قدیمی که IPXهای غیر UDP را از توپولوژی Mesh کنار می‌گذاشت حذف شد؛ این پروفایل‌ها بسته‌های IP را داخل قاب خود عبور می‌دهند و UDP داخلی را محدود نمی‌کنند.

## avaTUN beta.10 · پیام دقیق محدودیت IPX در Mesh

- هشدار پروفایل‌های Backhaul IPX حالا نیاز UDP برای IPsec/IKEv2 را بیان می‌کند؛ برچسب‌های نقشه نیز IPsec/BGP Mesh را نشان می‌دهند.

## avaTUN beta.09 · نصب ماژول وضعیت Mesh

- ماژول وضعیت خالی Mesh در فهرست نصب نسخهٔ مرکزی و نودها قرار گرفت.

## avaTUN beta.08 · نمایش صحیح Mesh حذف‌شده

- وقتی هیچ پروفایل Mesh نصب نیست، وضعیت زنده به‌جای نمایش routeهای مورد انتظار، Mesh پاک‌شده را نشان می‌دهد و کارت‌های route ناپدید می‌شوند.

## avaTUN beta.07 · ارتقای نودهای route یتیم

- فقط مدیرهای beta.06 به‌بالا به‌عنوان پشتیبان پاک‌سازی routeهای یتیم شناخته می‌شوند؛ نودهای beta.05 هنگام حذف Mesh ارتقا می‌یابند.

## avaTUN beta.06 · حذف کامل routeهای یتیم Mesh

- حذف پروفایل route دیگر مسیر حذف لینک را اشتباهاً صدا نمی‌زند و به فیلد interface ناموجود دسترسی نمی‌گیرد.
- هنگام حذف، فقط مدیرهای راه‌دوری که از پاک‌سازی routeهای یتیم پشتیبانی نمی‌کنند به‌روزرسانی می‌شوند.

## avaTUN beta.05 · حذف routeهای Mesh با وابستگی گمشده

- پاک‌سازی `rmesh-routes` دیگر به فایل لینک‌هایی که قبلاً حذف شده‌اند وابسته نیست؛ routeها، آدرس Mesh، forwarding و stateهای rp_filter مدیریت‌شده پاک می‌شوند.
- پیش از حذف، مدیر تونل سرورهای راه‌دوری که route یتیم دارند به نسخهٔ دارای پاک‌سازی امن هماهنگ می‌شود.
- پنل این همگام‌سازی را در تأیید حذف و نتیجهٔ عملیات اعلام می‌کند.

## avaTUN beta.04 · هماهنگی پیش‌نمایش و تغییرات Mesh

- ساخت پیش‌نمایش Mesh با اعمال، reconcile و حذف پروفایل‌ها سریالی می‌شود تا خواندن پروفایل در میانهٔ تغییر به خطای «Unknown profile or action» نخورد.
- خطاهای خواندن inventory حالا نام سرور و پروفایل را نشان می‌دهند تا عیب‌یابی دقیق‌تر باشد.
- یک بررسی هم‌زمانی برای جلوگیری از ورود پیش‌نمایش دوم در میانهٔ پیش‌نمایش فعال اضافه شد.

## avaTUN alpha.15 · نقشهٔ مشترک با رابط پایدار

- نمایش نقشه بر پایهٔ رابط قبلاً تأییدشده بازسازی شد و انتقال چیدمان بین مرورگرها و پنل‌های اسلیو حفظ شد.

## avaTUN alpha.14 · چیدمان مشترک نقشهٔ Mesh

- جای سرورها روی نقشه در پنل مرکزی ذخیره می‌شود و مرورگرهای دیگر همان مختصات را می‌گیرند.
- snapshot مرکزی مختصات را هم به پنل‌های اسلیو می‌فرستد تا چیدمان نقشه در همه‌جا یکسان بماند.

## avaTUN alpha.13 · نمایش نقشهٔ Mesh مرکزی روی اسلیوها

- مرکزی snapshot بدون اطلاعات محرمانهٔ توپولوژی Mesh را هنگام تغییر و هر پنج دقیقه برای سرورهای ثبت‌شده می‌فرستد.
- پنل اسلیو snapshot را امن ذخیره می‌کند و آن را به‌صورت نقشهٔ فقط‌خواندنی نمایش می‌دهد.

## avaTUN alpha.12 · حذف بررسی کلید میزبان SSH

- اتصال SSH پنل به سرورها و jump hostها دیگر کلید میزبان را اعتبارسنجی نمی‌کند؛ پس از rebuild، کلید جدید باعث توقف اتصال نمی‌شود.

## avaTUN alpha.11 · کلید امضا در بستهٔ نصب سرور

- بستهٔ نصب workerهای راه‌دور حالا کلید عمومی امضای ریلیز را هم شامل می‌شود؛ نصب‌کننده دیگر به‌دلیل نبود `packaging/avaTUN-release-allowed-signers` متوقف نمی‌شود.
- پیش از ساخت بسته، وجود کلید عمومی بررسی می‌شود تا خطای مسیر فایل زود و روشن گزارش شود.

## avaTUN alpha.10 · IPv6 برای رابط SIT FoU

- اگر میزبان IPv6 را به‌طور پیش‌فرض خاموش کرده باشد، هنگام ساخت تونل فقط IPv6 روی رابط مجازی IPv6‌دار فعال می‌شود؛ تنظیم سراسری سرور تغییر نمی‌کند.
- اگر کر…6935 tokens truncated…N 0.2.9

- Consolidate Telegram bot navigation into one interactive HTML widget message for overview, servers, tunnels, resources, forwards, reports, audit, and updates.
- Add server-scoped tunnel and resource views, safer confirmation flows, and in-widget status refreshes.
- Queue GitHub update checks without blocking Telegram widget queries; run tunnel, forwarding, and panel update operations in the background and publish their result back into the widget.
- Keep text-based prompts for HAProxy rule creation and editing, where the widget interface has no text-entry field.

## avaTUN 0.2.8

- Increase separation between tunnel labels for parallel links in the Mesh map.

## avaTUN 0.2.7

- Add a manual per-tunnel iperf3 speed test button in the tunnel list; rerunning updates the saved bidirectional throughput result.

## avaTUN 0.2.6

- Install iperf3 with the server installer and automatically measure TCP throughput in both directions after tunnel creation or reconfiguration.
- Show the latest approximate throughput in the tunnel table and cards.
- Show Backhaul TUN/IPX internal addresses read from the actual TUN interfaces, and use those addresses for reachability checks.

## avaTUN 0.2.5

- Generate tunnel-specific default IKE identities so multiple IPsec tunnels between the same servers cannot select the wrong CHILD_SA traffic selectors.
- Install StrongSwan's extra crypto and charon plugin bundles so `ctr`, `ccm`, and `curl` are available on minimal installs and upgrades.
- Report `TS_UNACCEPTABLE` and `NO_PROPOSAL_CHOSEN` directly, without optional plugin warnings obscuring the cause.

## avaTUN 0.2.4

- Allocate a random free WireGuard interface after checking both servers, use it on both peers, and preserve saved interfaces when editing. The form no longer accepts a physical interface name for WireGuard.

## avaTUN 0.2.3

- Disable StrongSwan `start_action` for generated IPsec children because the network profile explicitly invokes `swanctl --initiate`; this prevents a duplicate CHILD_SA request from tearing down an otherwise established tunnel.

## avaTUN 0.2.2

- Detect the resolved StrongSwan library path and add narrowly scoped AppArmor read/map rules for VICI, libstrongswan, and StrongSwan plugins before enabling `strongswan.service`.

## avaTUN 0.2.1

- Create and update paired IPsec tunnels with the responder endpoint first, then start the initiator after the responder configuration is loaded.

## avaTUN 0.2.0
- Fix remote tunnel allocation, resource, network inventory, and MTU requests to call helpers through the imported tunnel manager module.

## avaTUN 0.1.70
- Add a GitHub panel updater action to the central server row and a visible admin notice when a newer version is available.
- Check GitHub after admin login and refresh the stored update status while the panel remains open; retain the six-hour systemd check.

## avaTUN 0.1.69
- Read each managed tunnel's local and peer IP from its actual network interface and send health pings through that interface.
- Probe IPsec using its configured inner addresses and source IP because these profiles assign addresses to loopback instead of creating a tunnel device.
- Show tunnel interface addresses and ping state in the Mesh map without assuming every link is a TUN device.

## avaTUN 0.1.68
- Install and activate the VICI-capable `charon-systemd` daemon required by `swanctl`; stop the legacy starter unit when migrating.
- Fail with a direct VICI socket error instead of exposing `swanctl` usage output.

## avaTUN 0.1.67
- Make managed HAProxy TCP forwards listen on `127.0.0.1` in addition to their selected address. IPv4 wildcard and loopback listeners already cover localhost.
- Reject ambiguous duplicate localhost ports when multiple managed rules would claim the same loopback port.
- Point the GitHub bootstrap installer at the canonical `main` branch.

## avaTUN 0.1.66

- Include Backhaul TUN/IPX links in the forwarder when their peer address is known or can be supplied, and validate that the backend route uses the selected IPX interface.

## avaTUN 0.1.65

- Prefer free L2TPv3 UDP ports outside each server's ephemeral range, and fall back to an unbound port when the OS reserves the entire usable range.

## avaTUN 0.1.64

- Automatically allocate conflict-free L2TPv3 tunnel/session IDs and UDP ports after inspecting both servers; keep the chosen values while editing.
- Install the StrongSwan systemd daemon when neither supported service exists and start the unit actually installed on each server.

## avaTUN 0.1.63

- Automatically generate and share a strong PSK for paired IPsec tunnels, derive default IKE identities from each peer's outer IP, and keep existing secrets when editing.

## avaTUN 0.1.62

- Allow `AF_NETLINK` in the panel service sandbox so IP address and route inspection works inside systemd.

## avaTUN 0.1.61

- Include the retrying `ip` JSON helper in delegated code so the central panel can read allocation snapshots from managed servers.

## avaTUN 0.1.60

- Retry transient `ip` network-snapshot failures and include the command's stderr when the address or route dump still fails.

## avaTUN 0.1.59

- Check the `main` branch for panel self-updates so published releases are visible to the central panel updater.

## avaTUN 0.1.58

- Prepare the kernel modules used by WireGuard, TUN/OpenVPN, GRE, IPIP, GRETAP, Geneve, VXLAN, SIT, FoU, L2TPv3, and IPsec/ESP during installation and after reboot.
- Load each tunnel type's required modules before starting its native profile.

## avaTUN 0.1.57

- Load required FoU/IP tunnel modules before starting native FoU profiles and configure them for automatic loading after reboot.
- Include the exact failing `ip` command in RTNETLINK errors to make tunnel startup failures diagnosable.

## avaTUN 0.1.56

- Read live addresses from each tunnel interface on both endpoints, show the internal pair on the mesh, and ping the peer IP through that TUN interface.
- Stop treating Backhaul IPX outer addresses as tunnel health targets; probe IPX using the live TUN peer address instead.

## avaTUN 0.1.55

- Show Backhaul TUN/IPX outer endpoint IPs on mesh links and probe the configured peer IP from the configured local source IP.
- Show inner TUN peer IPs and their measured ping on mesh links; make missing or incomplete address pairs explicit.

## avaTUN 0.1.54

- Show the auto-assignment behavior in native tunnel forms and make allocator-owned interface and inner IP fields read-only where the central panel assigns them.
- Convert Unicode decimal digits to ASCII English digits in typed fields and visible UI text, including pasted content and dynamically rendered values.

## avaTUN 0.1.53

- Allocate a random unused native tunnel interface and a conflict-free private /30 after checking addresses, routes, and managed tunnels on both selected servers.
- Route native tunnel create and edit through a coordinated two-server operation with rollback if either endpoint fails.
- Fix native GRE stop/update ordering so an existing interface is removed before the start-time collision check; verify cleanup before replacing a profile.
- Report the actual non-RFC1918 prefix in routing validation errors.

## avaTUN 0.1.52

- Read native tunnel interface names from the native form so the Backhaul `eth0` field cannot be used for GRE/IPIP devices.
- Validate Backhaul IPX outer IPv4 addresses before submitting the tunnel and reject CIDR suffixes with a clear form error.
- Reject occupied native tunnel interface names, avoid Apport crash-report noise, and include the actual `ip`/`tc` error in the service journal.
- Make the panel update action always visible and have one click check GitHub before offering installation; simplify the Telegram update confirmation to one install action.

## avaTUN 0.1.51

- Hide the panel public IP field unless the central panel server is a tunnel endpoint, and leave it blank until supplied.
- Keep Telegram server, tunnel, and resource status in native message widgets; log Telegram's reason when widget delivery falls back.

## avaTUN 0.1.50

- Ignore stale TUN/TCP peer addresses in Backhaul IPX requests; IPX uses only the configured outer IP addresses.

## avaTUN 0.1.49

- Include `github-update.py` in managed-server bootstrap bundles so slave installers receive every file referenced by the installer.

## avaTUN 0.1.48

- Every installer run stops Backhaul services, removes previous installed Backhaul cores and manager entry points, installs the manifest-verified bundled core, and restarts previously active managed tunnels while preserving tunnel configs and state.
- First-time Telegram settings now create the missing bot configuration and a dedicated internal panel account automatically; saving valid bot credentials enables the bot service.
- GRE and other native network profiles start through a non-blocking systemd request and remain registered while network dependencies are still activating, instead of being rolled back by a 12-second wait timeout.
- A six-hour GitHub version checker reports new versions in the panel and Telegram; admins can review and confirm a background update from either interface.

## avaTUN 0.1.47

- Bootstrap missing Backhaul manager state only when canonical managed configs/units are absent, then replace the mismatched core with the manifest-verified build using its exact current checksum as the guard.

## avaTUN 0.1.46

- Repair legacy Backhaul manager states that lack a recorded core checksum by reconciling against the bundled manifest-verified core with an exact current-checksum guard.

## avaTUN 0.1.45

- Repair managed Backhaul installations whose installed core checksum no longer matches manager state. The installer now replaces it only with the bundled, manifest-verified core and passes the exact current checksum as a guard; managed tunnels are preserved or the update fails safely.

## avaTUN 0.1.44

- Fixed Backhaul repair on partially installed servers: when the verified Backhaul core exists but the manager command is missing, installation restores only the missing manager entry point and preserves the existing core, state, tunnel configs, and service units.

## avaTUN 0.1.40

- هماهنگ‌کردن نقشهٔ «شبکه در یک نگاه» با نقشهٔ Mesh؛ استفاده از تصویرهای SVG سرورها، پس‌زمینه، مسیرهای رنگی و نشان وضعیت یکسان.
- نمایش نام، IP، تعداد تونل و آنلاین‌بودن هر سرور در نقشهٔ نمای کلی.

## avaTUN 0.1.39

- Added a live Telegram server status widget with online state, tunnel count, installed version, service status, selected server details, and 15-second refresh.
- Renamed the Telegram home buttons to “وضعیت تونل‌ها” and “فورواردر”.

## avaTUN 0.1.38

- Added Telegram live widgets for tunnel health and HAProxy forwarding rules, with periodic refresh and status summaries.
- Added admin-only HAProxy and TCP port-forward management in Telegram: guided create/edit, listener and backend ports, balancing method, PROXY protocol, health-check options, tunnel pool selection, weights, and primary/backup roles.
- Added confirmation before deleting a forwarding rule; enable/disable remains a confirmed action. All changes use the panel's validated forwarding API and are recorded in the operation audit.
- Added `/haproxy` and `/tunnel_list` bot commands and updated the documented Telegram controls.

## avaTUN 0.1.37

- رفع خطای نحوی در اسکریپت پنل که ارسال فرم ورود را متوقف می‌کرد.
- فرم ورود در حالت خطای جاوااسکریپت هم گذرواژه را داخل نشانی مرورگر نمی‌فرستد.

## avaTUN 0.1.36

- Fixed panel loading when legacy URL query parameters are present; credential query parameters are cleared by redirect.
- Redacted password, token, and secret query values from API access logs.

## avaTUN 0.1.35

- Fixed the Telegram live resource widget so CPU, RAM, disk, and swap percentages use the correct metric keys instead of rendering as zero.

## avaTUN 0.1.34

- منابع سرورها اکنون به شکل ویجت تعاملی و زنده داخل پیام خصوصی ربات تلگرام نمایش داده می‌شوند.
- CPU، RAM، دیسک، Swap و نرخ دانلود/آپلود در یک کارت جمع‌وجور برای هر سرور نمایش داده می‌شود؛ پیمایش بین سرورها، تازه‌سازی دستی و تازه‌سازی خودکار ۱۵ ثانیه‌ای اضافه شد.
- درخواست‌های ویجت به کاربران مجاز و چت خصوصی محدود شده‌اند و پاسخ خطا نیز در همان ویجت نمایش داده می‌شود.

## avaTUN 0.1.33

- Corrected Python 3.14 HTTPS handler construction for the IPv4-only Telegram transport and verified bot startup behavior.

## avaTUN 0.1.32

- Fixed slow Telegram bot responses on IPv4-only servers by forcing Telegram HTTPS connections to use IPv4 instead of waiting for unreachable IPv6 routes.
- Replaced the Telegram settings token suffix with a live service/bot readiness indicator and a short post-save status check that reports startup, ready, retrying, or stopped state.
- Added a secret-free bot health status file and exposed its freshness and systemd state through the restricted settings API.

## avaTUN 0.1.31

- The Telegram bot now reads network snapshots from one authenticated panel endpoint and processes waiting updates before monitoring work, reducing command response delay.
- Added admin-only panel settings for replacing the Telegram bot token and editing numeric Telegram administrator IDs. Tokens are never returned to the browser; saving writes the protected server config and restarts the bot service.
- Extended the restricted privileged helper only for validated Telegram settings, with atomic config replacement and preserved viewer/panel credentials.

## avaTUN 0.1.30

- Added a private Telegram management bot with server resources, tunnel status, confirmed two-sided operations, live diagnostics, and HAProxy controls.
- Added persistent outage/recovery and high-resource alerts, daily reports, viewer/admin roles, and operation audit records.
- Added a monitored tunnel snapshot API and reversible HAProxy rule enable/disable actions.
- Included the optional Telegram service in the installer.

## avaTUN 0.1.29

- Connected Mesh cables underneath the server SVGs so transparent margins cannot leave detached endpoints.

## avaTUN 0.1.28

- Tightened Mesh node hit areas, label spacing, and cable anchors around the SVG artwork.
- Backfilled GeoIP locations for existing servers so Iranian nodes use the Iran SVG.
- Persisted automatic/manual GeoIP choices and retried unresolved lookups in the background.

## avaTUN 0.1.27

- Replaced Mesh server artwork with the supplied central, Iran, and abroad SVG designs.
- Added static SVG asset serving for the Mesh map.

## avaTUN 0.1.26

- Switched GeoIP to ipwho.is and added ipapi.co as a fallback provider, so a rate limit or outage from one service does not immediately disable country detection.

## avaTUN 0.1.25

- Reduced the Mesh server illustrations and their status indicators to half size while keeping server labels readable.
- Added automatic Iran / abroad classification using GeoIP when adding or editing managed servers; administrators can turn detection off and select the map location manually.
- GeoIP checks resolve hostnames to a public IP and cache country results for one hour. Failed lookups keep the selected location and show the reason.

## avaTUN 0.1.24

- Uses the supplied HTML/CSS server structures and exact 3D transforms inside the SVG Mesh canvas, including the central server indicators and all regional tier details.
- Keeps the map connectors and node interactions in SVG while isolating the embedded artwork styles from the rest of the dashboard.

## avaTUN 0.1.23

- Replaced hand-drawn server SVGs with the supplied HTML/CSS isometric tier designs for Iran, overseas, and central servers.

## avaTUN 0.1.22

- Corrected the SVG LED matrix projection so it stays inside each server roof, tightened the tier spacing to match the supplied perspective, and moved node labels below the server artwork.

## avaTUN 0.1.21

- Matched the central server icon to the supplied four-tier isometric design, with a roof LED matrix, cyan and amber indicators, and amber side bars.

## avaTUN 0.1.20

- Matched the Iran and overseas server icons to the supplied isometric designs: compact three-tier Iran appliance and larger four-tier overseas rack, both with an 8×8 roof matrix and illuminated side details.

## avaTUN 0.1.19

- Refined Mesh server icons: six-layer rack for overseas nodes, compact three-layer appliance for Iran, and anchored status indicators.

# Changelog

## avaTUN 0.1.18

### Isometric Mesh server artwork

- Replaced flat Mesh server cards with custom isometric SVG server illustrations. The central panel uses a compute cube, servers in Iran use a compact three-layer appliance with a top indicator grid, and servers abroad use a taller rack.
- Added a persistent Iran / abroad location selector when adding or editing a managed server; the Mesh map uses this metadata to choose its illustration.
- Kept nodes selectable and draggable, retained tunnel labels and click-to-edit links, and recalculated link anchors for the illustrated node sizes.
- Moved the saved Mesh layout to a new version so the new artwork opens in a clean, readable arrangement while remaining manually movable.

## avaTUN 0.1.17

### Explicit Backhaul IPX source address controls

- Added an opt-in source-address toggle for raw IPX tunnels.
- Added separate source IP fields for server A and server B; each side's expected peer source is paired automatically when building the opposite endpoint.
- Existing IPX tunnel edit forms translate the saved source settings into the new A/B fields.
- The source-address inputs remain limited to raw IPX, and enabling the feature requires at least one source IP.

## avaTUN 0.1.16

### Backhaul transport choices

The tunnel form now exposes the independently rebuilt Backhaul core's supported carrier modes: TUN, TCP, TCP Mux, X-TCP Mux, WebSocket, WebSocket TLS, WebSocket Mux, WebSocket TLS Mux, X-WS Mux, and AnyTLS. The selected carrier is shown with each tunnel.

For TUN, the form distinguishes the normal TCP encapsulation (with a paired private tunnel address and health interface) from raw IPX encapsulation. IPX exposes the six available profiles: ICMP, IPIP, UDP, TCP, GRE, and BIP. The form only displays the settings relevant to the selected mode.

### Paired configuration and controls

- Direct and reverse creation now build matching client/server configurations, including peer address reversal and paired raw-source settings.
- TCP modes expose port mapping and connection-pool controls; relevant server modes expose UDP acceptance and PROXY protocol settings.
- WebSocket modes expose the edge destination, while TLS modes expose server certificate/key and client CA/SNI settings on the appropriate side.
- IPX secrets are generated and validated as a 32-byte base64 PSK. Other Backhaul modes continue to use a shared token.
- Privileged tunnel creation validates carrier names, ports, IP addresses, interface names, pool sizes, and mode-specific fields before invoking the manager.
- Existing Backhaul entries remain compatible: tunnels without an explicit carrier continue to be treated as TUN.

### Validation

The deployed Backhaul 0.1.0 core accepted all 33 generated configuration checks on the central test server: nine non-TUN carriers in both roles (18), TCP with UDP acceptance (1), TUN/TCP in both roles (2), and six IPX profiles in both roles (12). These are configuration-validation checks; they do not claim a live traffic-path test for every carrier/profile.
