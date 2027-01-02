# Release notes

For production, see [epsilon.34 Stable](https://github.com/soheil819/avameshsystem/releases/tag/epsilon.34). Persian, English, Russian and Simplified Chinese are available in Stable. The complete history of shipped releases is on [GitHub Releases](https://github.com/soheil819/avameshsystem/releases). The entries below preserve the release changelog from the Stable source history.

## epsilon.35

### Import compatibility diagnostics (maintenance)

- Recognize Shadowsocks SIP002 AEAD link syntax offline and return a clear compatibility message without storing credentials or creating a managed outbound.
- Reject unsupported DNS tunnel profile imports clearly and without starting a service or echoing private connection details.
- Isolate HAProxy statistics regression fixtures from the real panel database. Existing routing, SSH management, installed tunnels, and update signing requirements are unchanged.
- This maintenance release does not enable Shadowsocks transport, DNS tunnel engines, or additional proxy load-balancing pools.

## epsilon.34

### Disk-backed signed update staging (Stable)

- Stage the downloaded and verified release in a private root-owned directory under `/var/cache`, not the small `/run` tmpfs. Validate every parent directory against unsafe ownership, mode and symlinks.
- Check free space before writing the archive and extracting the signed source, and show a clear capacity error before the installer starts. Signature validation and rollback behavior remain unchanged.
- Existing installations with a small `/run` must perform the first upgrade using the official signed archive on disk; the corrected updater applies to later upgrades.

### فارسی

- انتقال فایل موقت آپدیت از فضای محدود `/run` به پوشهٔ خصوصی root در `/var/cache` و بررسی امنیت مالکیت و همهٔ مسیرهای والد.
- بررسی فضای آزاد قبل از ذخیره و استخراج بسته؛ در صورت کمبود فضا، قبل از اجرای اینستالر پیام روشن نمایش داده می‌شود. امضا و رول‌بک همچنان الزامی است.
- روی سرورهای دارای `/run` کوچک، نخستین ارتقا با بستهٔ رسمی امضاشده روی دیسک انجام شود؛ سپس آپدیتر اصلاح‌شده در ارتقاهای بعدی استفاده خواهد شد.

## epsilon.33

### BackPack manual speed-test feedback (Stable)

- Preserve the running state across live table refreshes and display the direct result or error in the tunnel row.
- Require the registered reciprocal BackPack TUN endpoints and verify their reported local addresses before using the existing manual speed test. No tunnel configuration or traffic routing is changed.
- Retain the prior stable release fixes and signed-update workflow.

### فارسی

- حفظ وضعیت در حال تست با بازخوانی زندهٔ جدول و نمایش مستقیم نتیجه یا خطا در ردیف تونل.
- بررسی تطابق آدرس داخلی و ثبت دو سمت تونل BackPack قبل از اجرای تست دستی موجود، بدون تغییر مسیر ترافیک.
- حفظ اصلاحات پایدار قبلی و به‌روزرسانی امضاشده.

## epsilon.32

### SSH management status and proxy profiles (Stable)

- Refresh the server card immediately on a successful manual SSH test and on reachability changes from the resource stream; retain separate managed-panel service and tunnel status.
- Add node-bound SOCKS5 private-network and certificate-verified HTTPS proxy profiles for SSH management of registered nodes with trusted host keys. Do not change tunnel forwarding or traffic routing. A failed management proxy connection does not fall back to another path.
- Keep existing Xray share-link, latency checks, installation and signed-update behavior.

### فارسی

- نمایش فوری نتیجهٔ تست SSH و تغییر وضعیت سرورها بدون انتظار برای پایان چرخهٔ مانیتورینگ؛ وضعیت سرویس پنل و تونل جداست.
- افزودن SOCKS5 در شبکهٔ خصوصی و HTTPS با بررسی گواهی برای SSH مدیریتی نود ثبت‌شده با کلید میزبان مورد اعتماد؛ بدون تغییر مسیر ترافیک تونل.
- حفظ تنظیمات و رفتار به‌روزرسانی امضاشده و خطوط Xray قبلی.

## epsilon.31

### Proxy inventory and line latency (Stable)

- Fix the proxy lines page so saved lines and forwards are rendered on entry and refreshed with the inventory. Writes remain locked while inventory is loading or unavailable.
- Add a manual per-line HTTPS latency check through its existing verified local Xray listener. It reports response time in milliseconds without creating a listener, changing the line, exposing credentials, or falling back to a direct connection.
- Preserve the prior stable release fixes and existing installation settings.

### فارسی

- رفع باگ نمایش خطوط و فورواردهای پروکسی ثبت‌شده هنگام ورود به صفحه و بازخوانی داده‌ها.
- افزودن پینگ دستی هر خط بر اساس زمان پاسخ HTTPS از مسیر واقعی همان خط، بدون تغییر تنظیمات یا ایجاد شنونده جدید.
- حفظ اصلاحات و تنظیمات نسخه‌های پایدار قبلی.

## epsilon.30

### Backhaul IPX endpoint interface correction (Stable)

- Resolve the real IPv4 interface independently for both Backhaul IPX endpoints before provisioning. A shared default such as eth0 is no longer blindly copied to a peer using ens3.
- Refuse a missing or ambiguous real local IPv4 before modifying either endpoint; preserve explicit interface selection when it actually owns that address.
- Keep epsilon.29 signed public updates, installation permissions, optional HTTPS, and managed-node bundle fixes.

### فارسی

- اصلاح تشخیص رابط بیرونی IPX برای هر سمت Backhaul به‌صورت مستقل؛ مثلاً eth0 و ens3 بر اساس IPv4 واقعی شناسایی می‌شوند.
- اگر IP واقعی روی رابط فعال نباشد یا چند رابط مبهم باشد، قبل از ساخت تونل پیام مشخص نمایش داده می‌شود.
- تمامی اصلاحات نسخه ۲۹ حفظ شده‌اند.

## epsilon.29

### Easy installation and access policy (Stable)

- Fix fresh installations launched as root with a restrictive umask; explicitly provision traversable application directories without widening the data or secret directories.
- Offer an HTTP or HTTPS choice on fresh interactive installations. HTTP is opt-in for trusted test networks; secure non-interactive defaults and existing installations are preserved. No forced HTTPS when HTTP is selected.
- Print the working panel URL or exact SSH bootstrap instructions instead of a public HTTP URL which redirects to unconfigured TLS.
- Extend signed fresh-install and reboot checks to cover both access policies and restricted umask.
- Public GitHub release checks and signed downloads work without a token; an optional read-only token can raise API limits, and expired tokens fall back to anonymous access.
- Fix fresh central-to-managed installation: explicitly provision the Backhaul distribution ancestors, validate the entire manifest before sending the archive, and verify service-user readability in the installed guest.
- Keep epsilon.28 managed-node installer, rollback, Go helpers, and Mesh improvements.

### فارسی

- رفع خطای دسترسی نصب روی سرور تازه با umask محدود، بدون تغییر دسترسی داده و کلیدها.
- انتخاب HTTP یا HTTPS هنگام نصب؛ HTTP بدون اجبار ریدایرکت برای شبکهٔ تست و تنظیم نصب‌های قبلی بدون تغییر.
- نمایش آدرس واقعی پنل یا دستور اتصال اولیه SSH وقتی گواهی TLS تنظیم نشده است.
- بررسی نصب و راه‌اندازی مجدد با هر دو حالت دسترسی و حفظ اصلاحات نسخه ۲۸.
- بررسی و دانلود آپدیت عمومی بدون توکن؛ توکن فقط برای افزایش سقف درخواست اختیاری است.
- رفع بسته ناقص Backhaul ارسالی از مستر تازه به اسلیو؛ تأیید چک‌سام و دسترسی فایل‌ها پیش از انتقال.

## epsilon.28

### Managed-node installer hotfix (Stable)

- Include the native Go installer, checksums and both Linux architectures in the installed controller distribution and every managed-node update bundle.
- Verify the staged Go distribution before taking snapshots or stopping panel services; refuse incomplete controller bundles before transfer.
- Atomically restore running executables in vendor directories (Pango and BackPack), `bin` and `libexec`, without stopping the running tunnel processes. Replace Pango atomically during install and skip identical binaries.
- Test the actual managed-server bundle entry point and nested active executable rollback, and verify the installed controller distribution in the disposable VM.
- Retain all epsilon.27 monitoring, Go-primary and Mesh recovery improvements.

### فارسی

- اصلاح نصب و به‌روزرسانی اسلیو از پنل مرکزی: فایل نصب Go و باینری‌های amd64 و arm64 همراه چک‌سام ارسال می‌شوند.
- بررسی کامل بسته قبل از توقف سرویس پنل؛ بستهٔ ناقص نصب نمی‌شود.
- بازگردانی ایمن باینری‌های فعال Pango و BackPack بدون توقف فرایندهای تونل، و جایگزینی اتمی Pango هنگام نصب.
- همهٔ بهبودهای Go و Mesh نسخهٔ epsilon.27 حفظ شده‌اند.

## epsilon.27

### Native Go read-only migration and Mesh resilience (Stable)

- Use a native Go-first engine for HAProxy managed-rule inspection, forwarding statistics, interface/IPsec byte counters and traffic sample preparation; retain a bounded emergency Python fallback. The existing HAProxy daemon and SQLite traffic history remain unchanged.
- Compare manager versions without treating equal or newer nodes as needing an update.
- Batch Mesh verification by node and retry transient read-only probe failures; distinguish unknown observations from confirmed failure.
- Preserve armed Mesh leases across reboot and restore missing, exactly owned route selectors and fail-closed terminal metadata without rebuilding tunnels. The guard refuses foreign or incomplete destination tables.
- Include native Linux amd64 and arm64 helpers in the release; unsupported architectures retain the reference implementation.

### فارسی

- انتقال خواندن قوانین HAProxy، آمار فوروارد، شمارنده‌های رابط و IPsec و آماده‌سازی نمونه‌های ترافیک به Go، با حفظ مسیر اضطراری و تاریخچه SQLite.
- بهبود پایش Mesh با نمونه‌گیری گروهی هر نود، تلاش مجدد برای خطاهای گذرا و تفکیک وضعیت نامشخص از قطع واقعی.
- بازیابی خودکار Mesh ثبت‌شده پس از بوت و ترمیم قانون انتخاب جدول و مسیر محافظتی بدون بازسازی تانل.
- انتشار رسمی برای Linux amd64 و arm64 با حفظ امکان بازگشت به نسخه پیشین.

## epsilon.26

### BackPack and Mesh (Beta)

- Add the separate BackPack v2.1.0 tunnel engine to the panel, with 32 selectable presets subject to Linux capabilities and carrier requirements.
- Package and verify the BackPack runtime, panel modules and pinned helpers on Linux amd64, including updates initiated from the controller.
- Allow verified IPv4 BackPack links such as XGRE in the WireGuard Mesh preview. Adding a new BackPack carrier to an existing Mesh requires explicit Apply; existing paths do not change on preview.
- Fix the BackPack consent checkbox layout on desktop and mobile.
- Reject a duplicate managed IPIP outer address pair before creating either endpoint.
- Beta validation included XGRE on two managed nodes, with 15 Mesh links active and all 42 routes verified. This does not imply live validation of every preset.

### فارسی

- موتور مستقل BackPack با ۳۲ حالت آزمایشی به پنل اضافه شد. امکان ساخت هر حالت به قابلیت‌های نود و پیش‌نیازهای همان حامل بستگی دارد.
- نصب و به‌روزرسانی از کور، ماژول‌ها و موتور BackPack را همراه ابزارهای لازم برای Linux amd64 نصب و بررسی می‌کند.
- تونل IPv4 تأییدشدهٔ BackPack مثل XGRE در پیش‌نمایش Mesh دیده می‌شود. برای اضافه‌کردن مسیر جدید به Mesh موجود باید «ساخت/اعمال Mesh» را بزنید.
- چیدمان تیک تأیید BackPack روی موبایل و دسکتاپ اصلاح شد.
- اگر جفت آدرس بیرونی IPIP از قبل در یک تونل ثبت‌شده به کار رفته باشد، پنل قبل از ساخت هشدار می‌دهد.
- در تست XGRE روی دو نود، ۱۵ لینک Mesh فعال و ۴۲ مسیر تأیید شد. همهٔ حالت‌ها روی نود واقعی تست نشده‌اند.

## epsilon.24

### Panel languages (Beta)

- Added Russian (Русский) and Simplified Chinese (简体中文) to the panel language selector. Change languages in Settings; the choice is stored per browser.
- Localized navigation, forms, monitoring, status messages, and the MCP setup guide. Cached Mesh and settings statuses relocalize without resetting input fields.
- Verified language switching and startup on desktop and mobile layouts, and checked all ten Core panel tabs and eighteen tunnel form variants without applying network changes.
- This is a prerelease. epsilon.23 remains the latest stable version.

### فارسی

- روسی (Русский) و چینی ساده‌شده (简体中文) به زبان‌های پنل اضافه شدند. انتخاب زبان از تنظیمات انجام می‌شود و در همان مرورگر ذخیره می‌شود.
- منوها، فرم‌ها، وضعیت‌های پایش و راهنمای MCP ترجمه شدند. با تغییر زبان، وضعیت‌های ذخیره‌شدهٔ مش و تنظیمات هم تازه می‌شوند، بدون اینکه فرم‌ها پاک شوند.
- تعویض زبان در دسکتاپ و موبایل و هر ده تب و هجده حالت فرم تونل روی Core بررسی شدند. این انتشار بتاست و epsilon.23 همچنان نسخهٔ پایدار است.

## epsilon.23

### MCP connection

- Add a dedicated MCP tab for administrators, with Persian and English connection guides and one Codex connector for macOS, Linux and Windows.
- Read node, tunnel and Mesh status with scoped tokens. Codex can request a new tunnel between registered nodes; only the token issuer can run the exact saved request by approving it in the HTTPS web panel. This connector does not execute proposals directly.
- Keep credentials in the operating system's credential store: Keychain, Secret Service or Windows Credential Manager. Linux needs an active, unlocked Secret Service session; no plaintext credential fallback is provided.

This stable release also includes the Mesh reliability fixes from epsilon.21 and the monitoring improvements from epsilon.22.

### فارسی

- تب «اتصال MCP» با راهنمای فارسی و انگلیسی برای macOS، Linux و Windows اضافه شد.
- Codex وضعیت نودها، تونل‌ها و مش را می‌خواند و می‌تواند درخواست ساخت تونل ثبت کند. ساخت تونل فقط با تأیید صادرکنندهٔ توکن در پنل انجام می‌شود.
- توکن در مخزن امن سیستم ذخیره می‌شود. در لینوکس سرویس Secret Service باید فعال و باز باشد.
- اصلاحات پایداری مش و بهبودهای پایش نسخه‌های epsilon.21 و epsilon.22 در این انتشار رسمی گنجانده شده‌اند.

## epsilon.22

- Reuse the bounded worker pool between remote inventory refreshes instead of recreating workers each round.
- Group read-only tunnel health checks into bounded requests per remote node. Preserve the existing probe behavior and treat missing or unverified replies as unknown rather than confirmed link failures.
- Use the existing node-side monitoring service for grouped checks without loading the complete panel on every request. No changes to tunnel or HAProxy configuration.

## epsilon.21

- Treat missing SSH inventory from a Mesh participant as unknown, not as tunnel removal. Keep the last measured link and route counts marked stale until they can be checked again, and still report confirmed tunnel removals and failures.
- Check the active Mesh address and route selector before recording a new route update as pending. If live state is missing, leave the update retryable once that state is restored, and preserve any existing receipt for exact replay.

## epsilon.20

- Redesign the admin panel navigation, overview, tables and settings in the existing Neon and Atlas themes. Add Glass, with a readable opaque fallback when reduced transparency is requested or blur is unsupported.
- Support all eight existing accent palettes across all three themes. Save the selected theme and palette per account without changing existing preferences.
- Apply the selected language to the web panel’s controls and live content, including traffic counters, status cards, and the GitHub sidebar. Preserve user-entered names and raw diagnostics.
- Carry forward the epsilon.19 updater fixes: preserve existing Backhaul services when their ownership or permissions do not match, and atomically restore running binaries during rollback.

## epsilon.19

- Keep existing Backhaul services running when older files fail the installer's ownership or permissions checks. Skip Backhaul reconciliation without weakening those checks, and allow the panel update to finish.
- Restore application binaries atomically on rollback, including when Xray is still running. Leave identical binaries untouched.
- Ensure the rollback backup directory has the ownership required by retention and manual restore.

## epsilon.18

- Add a Stable/Beta selector for signed updates; existing installations default to Stable. New releases are prereleases unless explicitly marked stable.

- Cap retained node logs at a 1 GiB budget (768 MiB for the system journal, 256 MiB for HAProxy log retention). Do not truncate open log files or change the policy on external-MMD coexistence hosts.
- Take rollback snapshots on managed-node updates and retain the two most recent distinct versions after a successful update.
- List rollback snapshots and restore a selected application version from the root CLI. Manual restore requires confirmation, keeps the current database and MFA, and reapplies the previous application if health checks fail.

## epsilon.17

- Certbot is optional for issuing panel HTTPS certificates. Node installs and updates no longer install it automatically or apply Certbot pins from older central panels.
- Existing certificates and renewal timers are unchanged. Update the central panel first, then retry the affected nodes.

## epsilon.16

- Remove PasarGuard and MMD connections, provider account sign-in, and Ava subscription wrappers from AvaMeshSystem. Existing Ava wrapper links stop working after upgrade; replace them with links from the original providers.
- Remove renewal requests, pricing, wallets, invoices, and receipt submission and review from the admin panel, API, and Telegram Mini App. Native AvaMesh accounts and network administration remain available.
- Add an explicit, dry-run-first tool for purging historical Ava financial records. Installing the update does **not** delete existing data or backups. See the [upgrade and migration notes](https://github.com/soheil819/avameshsystem/blob/epsilon.16/docs/ava-service-subscriptions.md).
- Add a read-only network status chart and expandable details for tunnels and Mesh links in the panel assistant. It reads local panel data without sending it to the model.

## epsilon.15

- دستیار مدیر پنل با API سازگار با OpenAI، آدرس و مدل قابل‌انتخاب، فهرست خودکار مدل‌ها و پشتیبانی از Chat Completions و Responses.
- تاریخچهٔ گفتگو به‌ازای هر حساب مدیر رمزگذاری و پس از ۷ روز حذف می‌شود. کلید مدل، لینک خصوصی Outbound و تأییدهای قبلی وارد تاریخچه نمی‌شوند.
- ساخت تونل و عملیات محدود HAProxy از دستیار پس از تأیید مدیر؛ حذف یا بازسازی جفت‌تونل بومی با بررسی دو سمت. اگر عملیات دیگری مشغول باشد، پیش‌نمایش تا پایان مهلت باقی می‌ماند. موفقیت بازسازی جدا از سلامت مسیر گزارش می‌شود.
- توکن‌های قابل‌لغو با مجوز و دامنهٔ جدا برای اتصال سرویس‌ها، و ثبت خصوصی Outbound روی Core از کادر گفتگو بدون ارسال لینک به مدل.
- جست‌وجوی کاربران PasarGuard و MMD در کل فهرست همگام‌شده پیش از صفحه‌بندی؛ بارگذاری مستقل قوانین فوروارد هر سرور.
- رمزگذاری WireGuard، MTU و لایهٔ زیرین Mesh در این آپدیت تغییر نکرده‌اند.

## epsilon.14

- مسیر اختصاصی هر همتای WireGuard پس از برگشت تونل پایه خودکار برمی‌گردد؛ بررسی دوره‌ای هر نود، رویدادهای از دست‌رفته را جبران می‌کند. مسیرهای موجود و کلیدها دست نمی‌خورند.
- اگر توقف تونل IPIP یا IPIP-FoU در کرنل کامل نشود، پیکربندی ذخیره‌شده حفظ می‌شود و عملیات از حذف یا بازسازی ناامن همان رابط خودداری می‌کند.
- محافظ توقف، گیر کرنل را برطرف نمی‌کند و پیکربندی‌هایی را که قبلاً حذف شده‌اند خودکار بازنمی‌گرداند.

## epsilon.13

- مسیر اختصاصی WireGuard پس از برگشت تونل پایه به‌صورت خودکار برمی‌گردد؛ اگر رویداد بازگشت از دست برود، هر نود دوباره بررسی می‌کند.
- بازیابی فقط مسیر گمشدهٔ تحت مالکیت Mesh را اضافه می‌کند و لینک، کلیدها و مسیرهای موجود را تغییر نمی‌دهد.

## epsilon.12

- حذف دکمهٔ دستی «بررسی IPsec» از فهرست سرورها؛ بررسی خودکار هنگام به‌روزرسانی حفظ شده است.
- نصب و به‌روزرسانی روی هر میزبان با قفل مشترک انجام می‌شود تا دو عملیات هم‌زمان فایل‌های نصب را تغییر ندهند.
- پنل دیگر وضعیت تازهٔ تونل‌ها و سرورها را با رویداد قدیمی جایگزین نمی‌کند.
- هر ریلیز epsilon فقط پس از تطبیق با بستهٔ ممیزی‌شدهٔ همان کامیت منتشر می‌شود. تست‌های بازسازی پس از تغییر IP و ارتقای Backhaul هم به‌روز شدند.

## epsilon.11

- همگام‌سازی عضویت WireGuard Mesh پس از تغییر تونل پایه، با حفظ بازه‌های IP فعال.
- نودهای مدیریتی ایزوله به Mesh جدید اضافه نمی‌شوند؛ حذف کامل Mesh سوابق مسیر نودهای ایزوله را نیز لحاظ می‌کند.
- حذف تأییدشدهٔ Mesh بر همگام‌سازی خودکار اولویت دارد؛ نتیجه در پنل‌های باز نمایش داده می‌شود و وضعیت قدیمی رد می‌شود.

## epsilon.10

- ریکانسیل Mesh روی تونل پایهٔ تأییدشدهٔ جدید، بدون بازسازی مش یا تغییر IP و کلید لینک‌های موجود.
- حذف لینک Mesh وابسته به تونل پایهٔ حذف‌شده، فقط پس از تأیید نبودن تونل و بررسی مسیرهای جایگزین. تونل موقتاً قطع‌شده خودکار پاک نمی‌شود.
- استفاده از هویت‌های SSH تأییدشده، پشتیبانی از مسیر پایهٔ L2TPv3 تأییدشده و محدود کردن عبور ترافیک به رابط‌های متعلق به Mesh.

## epsilon.09

- ساخت Mesh در یک جریان: بررسی خودکار هویت و آمادگی، ثبت مجوزهای لازم و اعمال پس از یک تأیید مدیر.
- لغو یا شکست پیش از اعمال متوقف می‌شود؛ وضعیت هر نود در پنل نمایش داده می‌شود.

## epsilon.08

- دکمهٔ «ساخت / اعمال Mesh» هویت نودها و واسطه‌های ثبت‌شده، مجوزها و آمادگی مسیرهای خصوصی را یک‌جا بررسی می‌کند. برای میزبان ناشناس، اثر انگشت مستقل در خود پنل تأیید می‌شود.
- تأیید نهایی شبکه به همان نشست، فهرست نودها و مسیرهای بررسی‌شده محدود است. تغییر هویت یا مسیر، درخواست را متوقف می‌کند.
- «حذف Mesh» با پیش‌نمایش و تأیید مجزا برای سوابق غیرفعال IPsec و مش فعال WireGuard، گزارش هر نود و امکان بازگردانی. ساخت مش دیگر سوابق قدیمی را خودکار حذف نمی‌کند.

## epsilon.07

- فعال‌سازی گروهی مجوز WireGuard Mesh از پنل مدیر، با تأیید صریح و گزارش هر میزبان.
- بررسی آمادگی فقط‌خواندنی است و فعال‌سازی، Apply یا تغییر مسیر را اجرا نمی‌کند.
- برای فعال‌سازی گروهی، نسخهٔ سازگار و هویت SSH تأییدشدهٔ میزبان‌ها لازم است.

## epsilon.06

- بررسی آمادگی ساخت مش جدید در پنل و نمایش نود و شرط ناموفق در مسیر عادی Apply.
- فعال‌سازی صریح و محلی WireGuard Mesh با دسترسی root روی هر نود. نصب به‌تنهایی مجوز نمی‌دهد.
- بررسی مسیر مستقیم و آدرس خصوصی دو سر تونل ثبت‌شده پیش از ساخت کلید و پروفایل.

## epsilon.05

- نمایش وضعیت مش بر پایهٔ آزمون لینک‌ها و مسیرهای WireGuard، بدون خواندن وضعیت strongSwan مش قدیمی.
- Apply مجدد برای مش WireGuard نصب‌شده، بدون تعویض کلید یا تخصیص دوبارهٔ IP.
- بازیابی پس از ری‌استارت و بایگانی برگشت‌پذیر مسیریابی قدیمی، تنها پس از تأیید جایگزین و در حالت آزمایشی.
- نصب پنل قابلیت آزمایشی مش را خودکار فعال نمی‌کند؛ تونل‌ها و سرویس‌های فعال باید جداگانه بررسی شوند.

## epsilon.04

- گزارش مرحله، نود، شناسهٔ لینک و دستهٔ خطای خواندن وضعیت Mesh، بدون نمایش خروجی خام سرویس یا تغییر تونل‌های پایه و MMD.

## epsilon.03

- اصلاح مسیر قفل Mesh IPsec برای اعمال و رول‌بک در محیط محدودشدهٔ systemd، بدون تغییر تنظیمات MMD.

## epsilon.02

- جداسازی محیط اجرای آپدیتر از پوشهٔ قابل‌نوشتن سرویس پنل و اجرای ایزولهٔ پایتون در مراحل دارای دسترسی ریشه.
- اعتبارسنجی و قالب‌بندی مواد PEM پروفایل‌های OpenVPN، هنگام ثبت پروفایل و پیش از تولید پیکربندی.
- حذف اجرای کد دانلودشده از شاخهٔ اصلی در نصاب اولیه؛ آماده‌سازی بستهٔ نسخهٔ مشخص با تأیید امضا، سپس نصب صریح و جداگانه.

## epsilon.01

- بازطراحی رابط وب با حفظ کرهٔ زمین و نقشهٔ مش؛ نمای کلی، منوها، جدول تونل‌ها و جهت‌نمایش شمارنده‌ها خواناتر شده‌اند.
- بازطراحی مینی‌اپ تلگرام و افزودن فهرست سرویس‌ها، تمدید و رسیدها با مجوزهای جداگانه برای هر حساب تلگرام.
- استفاده از آیکون‌ها و جایگاه ذخیره‌شدهٔ سرورها در نقشهٔ مش پنل، بدون تغییر توپولوژی یا جابه‌جایی خودکار.

## delta.31 · جدا کردن به‌روزرسانی پنل از آمادگی IPsec

- روی اسلیوهای دارای آوامش و چیدمان شناخته‌شدهٔ MMD، نبود موتور اختصاصی strongSwan مانع به‌روزرسانی خود پنل نمی‌شود. به سرویس، فایل‌ها و پورت‌های MMD دست زده نمی‌شود.
- «بررسی IPsec» وضعیت به‌روزرسانی پنل و امکان ساخت تونل جدید IKEv2 را جداگانه نشان می‌دهد. ساخت تونل تا زمان آماده بودن موتور اختصاصی در هر دو سمت مسدود می‌ماند.
- چیدمان‌های ناشناخته همچنان مسدودند. این نسخه تونل‌های موجود را مهاجرت نمی‌دهد.

## delta.30 · به‌روزرسانی پنل آوامش کنار MMD

- روی سروری که آوامش نصب شده و strongSwan جداگانهٔ آوا واقعاً قابل اجراست، تداخل شناخته‌شدهٔ MMD دیگر مانع آپدیت پنل نمی‌شود. به بسته‌ها، سرویس و فایل‌های MMD و پورت‌های آن دست زده نمی‌شود.
- اگر چیدمان ناشناخته باشد یا نسخهٔ جداگانه کامل نباشد، محافظ قبل از تغییر سرویس‌ها نصب را متوقف می‌کند. تونل‌های قدیمی IPsec خودکار مهاجرت نمی‌کنند.
- بستهٔ ارسالی Core به اسلیو شامل فایل‌های لازم برای آپدیت و راه‌اندازی نسخهٔ جدید است.

## delta.29 · پورت اختصاصی برای تونل‌های جدید IKEv2

- Tunnel Manager برای هر جفت تونل جدید IKEv2 یک پورت آزاد UDP را به‌صورت تصادفی روی هر دو سرور انتخاب می‌کند. در صورت تداخل هنگام شروع، پورت دیگری امتحان می‌شود.
- پنل پس از تأیید عبور ترافیک در هر دو جهت موفقیت را اعلام می‌کند. اگر تست شکست بخورد، ساخت تونل جدید بازگردانده می‌شود.
- برای این قابلیت هر دو سمت باید به نسخهٔ جدید به‌روزرسانی شوند و فایروال مسیر به پورت انتخاب‌شده اجازه بدهد. تونل‌های موجود و پورت‌های پیش‌فرض MMD دست‌نخورده می‌مانند. محافظ نصب delta.28 همچنان فعاله و این نسخه مهاجرت خودکار روی میزبان دارای تداخل انجام نمی‌دهد.

## delta.28 · محافظ تداخل strongSwan در به‌روزرسانی اسلیو

- پنل اصلی قبل از ارسال بستهٔ نصب، مسیر کتابخانه‌های strongSwan و مالک پورت‌های IKE را روی اسلیو بررسی می‌کند. در صورت تداخل با MMD یا یک نصب جداگانه، عملیات پیش از تغییر سرویس‌ها متوقف می‌شود.
- دکمهٔ «بررسی IPsec» در بخش سرورها یک بررسی خواندنی اجرا می‌کند و علت تداخل را نشان می‌دهد. نبود تداخل در این بررسی، سلامت تونل را تضمین نمی‌کند.
- نصب‌کننده strongSwan فعال را برای بررسی VICI خودکار ری‌استارت نمی‌کند. این نسخه مهاجرت یا راه‌اندازی هم‌زمان دو سرویس IPsec را خودکار انجام نمی‌دهد.

## delta.27 · اشتراک‌های MMD و اصلاح کپی لینک

- کاربران پاسارگارد از فهرستی که در پس‌زمینه همگام می‌شود نمایش داده می‌شوند. تغییر لینک پاسارگارد در درخواست بعدی اعمال می‌شود، بدون اینکه آدرس آوای ذخیره‌شدهٔ کاربر عوض شود. لینک لغوشده دوباره فعال نمی‌شود.
- پنل مرکز از اتصال HTTPS به MMD، همگام‌سازی کاربران، لینک خصوصی اشتراک و نمایش حجم و زمان پشتیبانی می‌کند.
- مسیر درخواست تمدید MMD و بررسی دستی رسید برای مدیر و نماینده اضافه شده است.
- کپی و QR لینک آوا در پاسارگارد و MMD اصلاح شد. اگر مرورگر کپی خودکار را رد کند، لینک برای کپی دستی در دسترس می‌ماند.

## delta.26 · پنل نمایندگان و تمدید سرویس آوا

- اتصال پاسارگارد با ثبت آدرس، وضعیت اتصال و نگهداری کلید سمت سرور در به‌روزرسانی‌ها.
- همگام‌سازی کاربران و مدیران سرویس، ساخت لینک اشتراک آوا و QR آفلاین.
- پنل مستقل نمایندگان: کاربران من، تمدیدها و رسیدها، کیف پول، تعرفه فروش و تنظیمات ظاهر.
- کیف پول تومانی، تعرفه‌های جداگانه حجم و زمان، قیمت صفر و رعایت کف نرخ نماینده.
- درخواست تمدید و شارژ کیف پول با بررسی رسید، تأیید یا رد و ثبت سوابق.

## delta.25 · کاهش مصرف CPU و حافظهٔ پنل

- کاهش اتصال‌های SQLite هنگام ثبت آمار ترافیک و خواندن گزارش‌ها.
- نمونه‌برداری سبک‌تر از سرورها و کاهش درخواست‌های تکراری پنل در پس‌زمینه.
- فاصلهٔ بررسی سلامت تونل‌ها بدون تغییر باقی مانده است.
- رفع قطع زودهنگام اتصال هنگام خروج از حساب روی HTTPS.
- رفع خطای دسترسی به کش Python هنگام ساخت بستهٔ به‌روزرسانی نودها.

## delta.24 · ورود ماندگار مدیر و هشدارهای آواکلاینت

- آواکلاینت می‌تواند بعد از ورود موفق مدیر، با کلید جداگانهٔ همین گوشی نشست را بازیابی کند. خروج، تغییر اطلاعات امنیتی یا لغو نقش مدیر این دسترسی را لغو می‌کند.
- قطعی و بازیابی سرورها و تونل‌ها، پس از تأیید پایش، در بخش هشدارهای آواکلاینت در دسترس است. اعلان گوشی مستقیم از پنل مرکزی خوانده می‌شود و به Firebase وابسته نیست.
- رفتار هشدارهای تلگرام و روش ورود عادی پنل وب تغییر نکرده است.

## delta.23 · بارگذاری سریع‌تر پنل

- فایل‌های عمومی پنل، شامل HTML، جاوااسکریپت، CSS و نقشه‌های SVG، در صورت پشتیبانی مرورگر با gzip ارسال می‌شوند. حجم انتقال جاوااسکریپت اصلی در تست از حدود ۳۹۶ به ۸۲ کیلوبایت رسید.
- مرورگر نسخهٔ فایل‌های ثابت را با ETag بررسی می‌کند و اگر محتوا تغییر نکرده باشد، آن را دوباره دانلود نمی‌کند.
- صفحهٔ ورود و پاسخ‌های API همچنان no-store هستند؛ احراز هویت، HTTPS و TOTP تغییری نکرده‌اند.

## delta.22 · اصلاح نمایش و سرعت پنل

- جدول تونل‌ها بدون پوشاندن MTU، پینگ و وضعیت نمایش داده می‌شود. داده‌های پایه از یک درخواست دسته‌ای می‌آیند؛ جزئیات اضافی در پس‌زمینه بار می‌گیرند و نبود نمونهٔ ترافیک از صفر واقعی جداست.
- قوانین فوروارد، سرورهای مدیریت‌شده و خطوط پروکسی پیش از فرم‌ها دیده می‌شوند؛ برچسب‌های بلند فوروارد دیگر روی کنترل وزن نمی‌افتند.
- نقشهٔ Mesh در نمای اولیه و بازنشانی با حاشیه در کادر جا می‌شود. کارت‌های ترافیک واکنش‌گرا هستند و واحدهای عددی به‌درستی در متن راست‌به‌چپ قرار می‌گیرند.
- شمارنده‌های نمای کلی از یک منبع مشترک استفاده می‌کنند. رنگ متن راهنما و حالت انتخاب تم واضح‌تر شده و بازخوانی داده‌ها از به‌روزرسانی نسخه جدا نام‌گذاری شده است.
- نصب هنگام ثبت سرور انتخابی است و به‌صورت پیش‌فرض فعال نیست؛ عملیات لغو دسترسی از سایر دکمه‌های حساب جدا شده است.

## delta.21 · رفع خطای به‌روزرسانی در نبود سرویس Backhaul

- فهرست خالی Backhaul در نسخه‌های جدید systemd دیگر باعث توقف و بازگشت آپدیت پنل نمی‌شود.
- خطاهای واقعی systemd و حفاظت از سرویس‌های Backhaul خارج از مدیریت پنل همچنان برقرارند.

## delta.20 · انتظار پایدار برای سلامت پنل پس از به‌روزرسانی

- پس از راه‌اندازی دوبارهٔ پنل، بررسی سلامت با فاصلهٔ دوثانیه‌ای تکرار می‌شود؛ خطاهای اتصالِ تلاش‌های ناموفق فقط اگر مهلت نهایی تمام شود گزارش می‌شوند.
- مهلت کلی برای خواندن پاسخ‌های GitHub، از جمله بدنهٔ خطای rate limit، اعمال می‌شود؛ اگر alarm دیگری در فرایند فعال باشد، درخواست پیش از شروع رد می‌شود.
- شکست commit مربوط به Backhaul مرحلهٔ امن شکست را گزارش می‌کند، بدون ثبت آرگومان‌های فرمان یا مسیر/محتوای تنظیمات.
- deadline شروع systemd برای کل updater برابر ۲۷۰۰ ثانیه است؛ از بودجهٔ ۵۱۰ ثانیه‌ای metadata، دانلود و بررسی امضا و حداکثر ۲۰۸ ثانیه health loop، ۱۹۸۲ ثانیه برای مراحل دیگر می‌ماند. مهلت توقف جداگانهٔ ۹۰۰ ثانیه‌ای برای اجرای rollback پس از SIGTERM است؛ اسکریپت نصب پیش از خروج snapshot را برمی‌گرداند.
- ارتقا از updater نصب‌شدهٔ `delta.19` با یک سرویس systemd جداگانه ادامه می‌یابد: کد updater از آرشیو امضاشده stage می‌شود، UI تا پایان handoff وضعیت installing می‌بیند و bootstrap همان مسیر نصب/rollback را با deadline جدید اجرا می‌کند.

## delta.19 · ادامهٔ به‌روزرسانی پنل در کنار Backhaul قدیمی

- بررسی مالکیت زیر قفل نصب انجام می‌شود. در حضور Backhaul قدیمی که مالکیتش ثبت نشده، نصب پنل و بستهٔ ارسالی آن ادامه پیدا می‌کند و سرویس، تنظیمات و فایل اجرایی Backhaul موجود حفظ می‌شوند.
- Backhaul مدیریت‌شده از مسیر اعتبارسنجی و rollback خود به‌روزرسانی می‌شود. نصب‌کننده ارتقای سراسری بسته‌های سیستم و حذف فایل‌های اجرایی Backhaul در مسیرهای قدیمی را انجام نمی‌دهد.
- به‌روزرسانی Backhaul پس از تأیید سلامت پنل انجام می‌شود. حفظ نسخهٔ قدیمی Backhaul در وضعیت پنل هم نمایش داده می‌شود، از جمله هنگام ارتقا از `delta.18`.
- کلید GitHub پیش از تغییر بسته‌ها دریافت می‌شود. مسیر پیوندی تنظیمات Backhaul حفظ می‌شود و بازگردانی پنل هشدار مربوط به Backhaul قدیمی را پاک نمی‌کند.
- بستهٔ Backhaul برای سرورهای مدیریت‌شده در مسیری جداگانه نصب می‌شود تا فایل اجرایی مشترک با سرویس قدیمی حفظ شود. تب باز مدیر پس از rollback به `delta.18` هشدار Backhaul را از نشانگر پایدار می‌خواند، حتی اگر بررسی بعدی GitHub خطای نصب را پاک کرده باشد.

## delta.18 · تکمیل بستهٔ Backhaul در نصب و آپدیت سرورهای مدیریت‌شده

- فایل `vendor/backhaul/README.md` همراه با manifest به مسیر نصب‌شده کپی می‌شود تا بررسی checksum بستهٔ ارسالی به سرورهای مدیریت‌شده کامل باشد.

## delta.17 · یکسان‌سازی نام بستهٔ انتشار با نام مخزن

- نسخهٔ اجرایی به delta.17 ارتقا یافت.
- نام آرشیو و دارایی امضاشدهٔ انتشار با نام مخزن، `avameshsystem-${TAG}`، هماهنگ شد؛ مصرف‌کننده‌های به‌روزرسانی و نصب نیز همان نام را می‌خوانند.

## delta.16 · بازسازی امن تونل‌ها و مقصدهای HAProxy پس از تغییر IP اسلیو

- بازسازی جفت تونل‌های Backhaul و Pango با ثبت وضعیت، rollback و retry امن پس از پذیرش IP جدید.
- بررسی و به‌روزرسانی مقصدهای داخلی HAProxy پس از بازسازی؛ حفظ مقصدهای سفارشی، Mesh و تونل‌های نامرتبط.
- نمایش مرحلهٔ بازنویسی و خطای pending در پنل و افزودن آزمون‌های شکست و retry.

## delta.15 · پاکسازی امن رابط OpenVPN DCO هنگام بازسازی تونل

- نوع لینک کرنل `ovpn` به‌عنوان رابط متعلق به OpenVPN DCO شناخته می‌شود؛ حذف رابط همچنان فقط برای پروفایل OpenVPN مجاز است و guard نوع برای دیگر تونل‌ها پابرجاست.
- آزمون regression تأیید می‌کند رابط DCO پذیرفته شود و نوع نامرتبط همچنان رد شود.

## delta.14 · بازیابی امن نتیجهٔ نامعلوم بازنویسی IP

- خطای قطع ارتباط هنگام تلاش دوباره، نتیجه را «نامعلوم» اعلام می‌کند و وضعیت سرور را تازه می‌کند؛ اگر تازه‌سازی هم شکست بخورد، اپراتور راه بررسی دستی را می‌بیند.
- درخواست‌های retry هم‌زمان برای یک سرور سریالی می‌شوند؛ تکرار پس از تکمیل، بدون بازسازی دوبارهٔ تونل‌ها پاسخ تکمیل‌شده می‌دهد.
- آزمون regression برای اجرای هم‌زمان و replay پس از حذف رکورد معوق.

## delta.13 · بازسازی جفت تونل و فوروارد هنگام تغییر IP سرور

- IP دلخواه تونل و پیکربندی هر دو endpoint پیش از اعمال به‌صورت مرکزی و با مجوزهای فایل خصوصی ثبت می‌شود؛ خطای IKE یا rollback دیگر آن را از دست نمی‌دهد.
- پس از preflight موفق SSH، جفت کامل هر تونل وابسته با journal خصوصی و پیکربندی هر دو سمت از نو ساخته می‌شود؛ شناسه، secret، interface، IP داخلی و role حفظ می‌شوند.
- بعد از بازسازی تونل‌ها فقط backendهای غیر-Mesh که دقیقاً با IP قدیمی برابرند به IP جدید تغییر می‌کنند؛ مقصدهای Mesh شناسه‌محور، آدرس‌های خصوصی همسایه و سایر backendها دست‌نخورده می‌مانند.
- خطای endpoint یا اعمال فوروارد، IP پذیرفته‌شده را rollback نمی‌کند؛ وضعیت pending، خطا و retry در API و پنل در دسترس است و runtime در حالت pending تأییدنشده نشان داده می‌شود.
- آزمون regression برای شکست endpoint دوم و بازیابی از journal، حفظ مشخصات pair، تطبیق دقیق backend، و شکست/بازیابی apply فوروارد.

## delta.10 · حذف امن مسیرهای IPX نامعتبر

- ویرایش یا حذف یک قانون فوروارد با مسیر نامعتبر در قانون دیگری متوقف نمی‌شود؛ مقصدهای IPX غیرقابل‌دسترسیِ قوانین ویرایش‌نشده از پیکربندی اجرایی HAProxy کنار گذاشته می‌شوند و تنظیم ذخیره‌شده برای اصلاح بعدی باقی می‌ماند.
- مسیرهای داخل قانونی که کاربر اکنون ویرایش می‌کند همچنان باید از رابط TUN قابل‌دسترسی باشند؛ پیام پنل قانون ذخیره‌شده و مسیرهای فعال‌نشده را مشخص می‌کند.
- آزمون‌های regression حذف مسیر stale و رد مقصد peer فعلی وقتی route کرنل از رابط مورد انتظار نیست.

## delta.09 · مدیریت پاسخ تهی موجودی فوروارد

- از پاسخ تهی موجودی تونل هنگام حذف یا ویرایش Rule خطای `'NoneType' object has no attribute 'get'` ساخته نمی‌شود؛ نوشتن با Ruleهای ذخیره‌شده ادامه می‌یابد و اعتبارسنجی HAProxy نتیجه را کنترل می‌کند.
- پاسخ تهی بررسی مسیر به‌صورت مسیر نامعلوم مدیریت می‌شود و مقصد سفارشی بدون شواهد مسیر تغییر نمی‌کند.
- افزودن آزمون regression برای پاسخ تهی موجودی و بررسی مسیر هنگام حذف/ویرایش مقصد قدیمی.

## delta.08 · ترمیم مسیرهای stale فوروارد IPX

- مقصدهای legacy تونل IPX با route خارج از TUN به peer زنده اصلاح می‌شوند؛ مقصد سفارشیِ قابل‌دسترسی از همان TUN حفظ می‌شود.
- پیش از ایجاد، ویرایش، حذف یا تغییر وضعیت Rule، موجودی زنده refresh می‌شود تا Ruleهای stale دیگر عملیات را قفل نکنند.
- افزودن بررسی route فقط‌خواندنی روی میزبان HAProxy و آزمون‌های regression برای دو Rule قدیمی، حذف یکی از Ruleها و refresh بدون transition موجودی.

## delta.07 · همگام‌سازی مقصد فوروارد با IP تونل

- به‌روزرسانی مقصد peer در HAProxy هنگام تغییر IP داخلی تونل IPX، با حفظ پورت و گزینه‌های backend و نگهداری مقصدهای سفارشی.
- refresh موجودی و تغییر آدرس سرور مدیریت‌شده، endpointهای منطبق را همگام می‌کند و Mesh را برای reconcile فوری در صف می‌گذارد.
- افزودن تست‌های regression برای تغییر peer، حفظ مقصد سفارشی و نبود تطبیق ایمن پس از تغییر tunnel ID.

## delta.06 · تازه‌سازی پایدار cache نقشهٔ Mesh

- وضعیت نقشهٔ Mesh از cache مرکزی با زمان آخرین بررسی، سن داده و خطای refresh نمایش داده می‌شود تا بازشدن پنل منتظر خواندن طولانی سرورها نماند.
- refreshهای هم‌زمان یکی می‌شوند، refresh پس‌زمینهٔ دوره‌ای و warmup پس از راه‌اندازی اضافه شده و snapshot موفق قبلی هنگام خطای refresh حفظ می‌شود.
- دکمهٔ بازخوانی Mesh درخواست تازه‌سازی مرکزی می‌دهد و پس از آماده‌شدن snapshot، دادهٔ تازه را در نقشه و کارت وضعیت نشان می‌دهد.

## delta.05 · هماهنگی نسخهٔ پنل و انتشار پایدار

- یکسان‌سازی نمایش نسخه در عنوان تب، صفحهٔ ورود، سربرگ و نشان نسخه از منبع runtime پنل.
- ارائهٔ نسخه از مسیر عمومی بدون cache و استفادهٔ updater از همان APP_VERSION نصب‌شده.
- اعتبارسنجی تطبیق tag انتشار، نسخهٔ runtime و سرآیند changelog پیش از ساخت بسته.

## delta.04 · اصلاح بررسی نسخهٔ منتشرشدهٔ GitHub

- بررسی به‌جای نسخهٔ شاخهٔ `main`، آخرین Release پایدار و واقعی GitHub را می‌خواند.
- شناسهٔ commit و tag همان Release برای دریافت آرشیو و اعتبارسنجی امضا بررسی می‌شوند.
- مستندات مسیر بررسی و انتشار GitHub به‌روز شد.

## delta.01 · رفع پایداری restart تونل‌های IPsec

- جلوگیری از هم‌زمانی stop/start در teardown رابط‌های XFRM و انتظار محدود تا حذف واقعی رابط.
- افزایش مهلت‌های systemd و API برای تکمیل transaction بازسازی IPsec و fail-closed در timeout.
- اضافه‌شدن regression checks آفلاین برای cleanup، retry و timeout و گزارش بررسی مسیر restart.

## gamma.32 · نمایش نقشهٔ Mesh و اصلاح خوانایی

- انتقال کارت عملیات مسیریابی به زیر نقشه تا بوم Mesh در ابتدای صفحه دیده شود.
- افزایش کنتراست اعداد خلاصهٔ Mesh در اطلس و فاصله‌گذاری دکمه‌های انتخاب چیدمان.

## gamma.31 · نام‌گذاری چیدمان‌ها و خوانایی برچسب‌ها

- نام‌گذاری روشن گزینه‌های «نئون» و «اطلس» در انتخاب‌گر چیدمان.
- هم‌نسخه‌سازی فایل رابط تولیدشده برای نمایش درست نام‌های چیدمان.
- افزایش کنتراست برچسب‌های نوع تونل، نسخه و موقعیت سرورها در تم اطلس.

## gamma.29 · فعال‌سازی پالت رنگ در اطلس

- اعمال رنگ تأکیدی پالت انتخاب‌شده روی دکمه‌ها، نشانگر ناوبری و بازخورد انتخاب چیدمان اطلس.
- ثابت ماندن زمینه‌ها و رنگ متن خنثی اطلس هنگام تغییر پالت.

## gamma.28 · نمایش نام تونل در نقشهٔ نمای کلی

- نمایش شناسهٔ هر تونل با کنتراست بالاتر کنار نوع و تأخیر آن.
- افزایش فاصلهٔ برچسب‌های مسیرهای موازی در نقشهٔ نمای کلی.

## gamma.27 · اصلاح کرهٔ اطلس و خوانایی

- حفظ کرهٔ سه‌بعدی و استفاده از نقشهٔ SVG ارسالی فقط به‌عنوان بافت سطح آن.
- حذف زمینهٔ نارنجی ناخواسته از گزینه‌های رنگ و کنترل‌های تم اطلس.
- افزایش خوانایی نام مسیرها و سرورها در صفحهٔ پورت‌فوروارد.

## gamma.26 · نقشهٔ اطلس و خوانایی رابط

- در چیدمان اطلس، نقشهٔ سه‌بعدی با SVG جغرافیایی تخت جایگزین شد؛ نشانگرهای سرورها و مسیر تونل‌ها روی نقشه باقی ماندند.
- کنتراست برچسب‌های سرور، جزئیات Mesh و پس‌زمینهٔ نقشهٔ توپولوژی بهتر شد.

## gamma.25 · اصلاح پالت اطلس

- Align the optional Atlas theme with the approved warm neutral palette, reserve terracotta for limited actions, and restore contrast across tables, headings, and navigation.

## gamma.24 · رفع بارگذاری تم اطلس

- Serve the Atlas stylesheet through the authenticated panel's explicit static asset routes so the layout selector takes effect.

## gamma.23 · تم چیدمان اطلس

- Add an independently selectable Atlas layout theme while preserving existing palettes, the live globe, and server artwork.

## gamma.22 · نمونهٔ تجربهٔ تازهٔ avameshsystem

- Add an interactive Persian-first operations prototype with the network globe and existing server SVG artwork retained.

## gamma.21
- فرم انتخاب مسیر SSH اسلیو با باز کردن صفحهٔ سرورها مستقل از همگام‌سازی کل پنل بارگیری می‌شود.
- اگر گزینه‌های مسیر هنوز از مرکز نرسیده باشند، پنل وضعیت انتظار را نشان می‌دهد. روش انتخاب و آزمایش مسیر تغییر نکرده است.

## gamma.20
- بخش سرورها در پنل اسلیو اکنون فهرست کامل شبکه، نسخهٔ پنل، وضعیت و تعداد تونل‌ها را از همگام‌سازی مرکزی نشان می‌دهد. مدیریت بقیهٔ گره‌ها همچنان فقط از پنل مرکزی انجام می‌شود.
- مدیر اسلیو می‌تواند مسیر SSH پنل مرکزی به همان اسلیو را مستقیم، از طریق سرور واسط یا از طریق اوتباند Xray انتخاب کند. مسیر جدید فقط پس از آزمون موفق ذخیره می‌شود. برای این قابلیت، مرکز و اسلیو هر دو باید به gamma.20 یا بالاتر به‌روزرسانی شوند.

## gamma.19
- پورت‌هایی که Xray مدیریت‌شده از قبل در اختیار دارد، هنگام اعمال فوروارد جدید تداخل محسوب نمی‌شوند. تداخل با پردازش‌ها و کانتینرهای دیگر همچنان مسدود می‌شود.
- وقتی Xray اعمال فوروارد را رد کند، پنل خطای واقعی را نشان می‌دهد و ثبت فوروارد ناموفق را برمی‌گرداند.

## gamma.18
- پنل هر اسلیو قوانین HAProxy اعمال‌شده روی همان سرور را همراه با وضعیت شنود، سلامت مقصدها و آمار قابل‌دسترسی نشان می‌دهد.
- پنل هر اسلیو خط‌ها و فورواردهای Xray فعال روی همان سرور را بدون نمایش لینک یا اعتبارنامهٔ محرمانه نشان می‌دهد. شنود محلی به معنی تأیید اتصال به مقصد نیست.
- قوانین اعمال‌شده از پنل مرکزی روی اسلیو فقط قابل مشاهده‌اند تا تنظیمات عملیاتی بازنویسی نشوند.

## gamma.17
- فعال‌سازی TOTP برای مدیران اختیاری شد؛ حساب‌هایی که TOTP فعال دارند همچنان برای ورود به کد نیاز دارند.
- اجبار HTTPS به‌صورت پیش‌فرض برقرار است و با `TUNNELMGR_REQUIRE_HTTPS=0` در سرویس پنل قابل برداشتن است. تنظیم و تأیید TOTP همچنان به HTTPS نیاز دارد.
- تنظیمات پنل وضعیت اجبار HTTPS را نمایش می‌دهد و تست ورود و احراز هویت به پروژه اضافه شد.

## gamma.16
- پس از ورود یا بازیابی نشست، تم حساب پیش از نمایش پنل بارگیری می‌شود تا رنگ پیش‌فرض برای لحظه‌ای دیده نشود.

## gamma.15 (prerelease)
- بازیابی فایل کامل `tunnelctl.py` پس از انتشار نسخهٔ ناقص gamma.14 که مانع اجرای پنل و rollback آپدیت می‌شد.

## gamma.14 (prerelease)
- بستهٔ gamma.14 به‌دلیل محتوای ناقص `tunnelctl.py` قابل اجرا نبود و با gamma.15 جایگزین شد.

## gamma.12
- حذف سرور، فورواردهای HAProxy و Xray وابسته را از سرورهای شنود، مقصدهای Mesh و تونل‌های شناخته‌شده پاک می‌کند؛ هنگام راه‌اندازی هم ارجاع‌های باقی‌مانده از حذف‌های قدیمی را جمع می‌کند.
- آمار ترافیک، تست سرعت، تنظیم گزارش منابع، وضعیت زنده و جایگاه Mesh مربوط به سرور حذف‌شده هم پاک می‌شوند؛ خطاهای پاک‌سازی سرویس‌های بیرونی در پاسخ حذف گزارش می‌شوند.
- gamma.12 prerelease است؛ gamma.17 نسخهٔ پایدار Latest است.

## gamma.11
- نصب اسلیو فقط وقتی موفق گزارش می‌شود که نسخهٔ اجراشده از خود اسلیو با نسخهٔ مورد انتظار برابر باشد؛ نتیجهٔ تأییدشده پس از refresh حفظ می‌شود و نسخهٔ پنل مرکزی دیگر به‌جای نسخهٔ اسلیو نمایش داده نمی‌شود.
- gamma.11 اکنون prerelease است و gamma.17 نسخهٔ پایدار Latest محسوب می‌شود.

## gamma.10
- gamma.10 اکنون prerelease است و gamma.17 نسخهٔ پایدار Latest محسوب می‌شود.
- حذف‌کننده سرویس مسیریابی Mesh را پیش از تونل‌ها متوقف می‌کند و عبارت `REMOVE AVAMESHSYSTEM` را نیز برای تأیید می‌پذیرد.

## gamma.08
- دستورهای الگوریتم توازن HAProxy با پیشوند معتبر `balance` تولید می‌شوند تا اعمال فورواردها روی HAProxy 2.8 رد نشود.

## gamma.07
- الگوریتم‌های HAProxy برای فوروارد TCP شامل Random و هش پایدار بر اساس IP مبدأ شدند؛ هش پایدار برای مقصدها شناسهٔ ثابت می‌سازد تا با تغییر فهرست مقصدها جابه‌جایی اتصال‌ها کمتر شود.
- انتخاب الگوریتم و توضیح رفتارش در پنل و Mini App به‌روز شد؛ نصب‌کنندهٔ نودها نیز ماژول مشترک الگوریتم‌ها را نصب می‌کند.

## gamma.06
- وضعیت تونل‌ها با رویداد زندهٔ پایش سرورها به کارت‌ها، خلاصه و نقشه می‌رسد؛ قطع سرور، لینک‌های Mesh وابسته را هم فوراً قطع نشان می‌دهد.
- حذف پروفایل Mesh در فایل‌سیستم `/run` فقط‌خواندنی به‌خاطر باقی‌ماندن دایرکتوری موقت متوقف نمی‌شود؛ خطاهای پاک‌سازی runtime در گزارش سرویس ثبت می‌شوند.

## gamma.05
- لینک Mesh روی تونل‌های IPsec از آدرس‌های عمومی زیرلایه برای IKE استفاده می‌کند؛ دیگر به آدرس داخلی IPsec که strongSwan از تونل پایه مستثنا می‌کند وصل نمی‌شود.

## gamma.04
- Fixes Pango remote endpoint creation responses so the central controller recognizes successful endpoint setup and proceeds to create the peer.

## gamma.03
- بستهٔ نصب نودهای مدیریت‌شده اکنون هستهٔ Pango را هم ارسال می‌کند؛ اسکریپت نصب در اسلیو دیگر به‌خاطر نبودن `vendor/pango/bin/pangutunnel` متوقف نمی‌شود.

## gamma.02
- نصب و همگام‌سازی وابستگی‌های اسلیو هنگام اشغال قفل apt/dpkg با انتظار محدود و تلاش دوباره ادامه می‌یابد؛ پردازش بسته‌بندیِ دیگر متوقف نمی‌شود.
- نصب‌کنندهٔ نودهای Pango را همراه `privd.py` کپی می‌کند و پیش از راه‌اندازی سرویس، import ماژول‌های مدیریتی را بررسی می‌کند.

## beta.65
- نصب پنل و نصب نود از پنل مرکزی پیش از بررسی نسخهٔ Python، فهرست apt را تازه و بسته‌های موجود را ارتقا می‌دهند تا نسخهٔ Python ارائه‌شده در مخازن نود نصب شود.

## beta.64
- پیشرفت آپدیت هر سرور در state رابط نگه داشته می‌شود تا بازسازی دوره‌ای جدول، نوار نصب را پاک نکند؛ مرحله و نتیجهٔ نهایی هم حفظ می‌شود.

## beta.63
- کارت منابع با Server-Sent Events از هر نمونهٔ تازه به‌روزرسانی می‌شود و دیگر در چرخهٔ بازخوانی ۱۰ثانیه‌ای صفحه دوباره ساخته نمی‌شود. اتصال زنده پس از پایان نشست بسته می‌شود.

## beta.62
- اتصال SSH مدیریت سرورها با OpenSSH ControlMaster به‌مدت ۱۰ دقیقه باز می‌ماند و درخواست‌های پنل از همان اتصال چندکاناله استفاده می‌کنند؛ اتصال احراز هویت گذرواژه‌ای موقت مستثناست.

## beta.61
- درخواست زندهٔ منابع دیگر پشت قفل SSH عملیات تونل صف نمی‌کشد؛ کارت‌های منابع با تحمل تأخیرهای شبکه تا ۴۵ ثانیه پایدار می‌مانند.

## beta.60
- رفع خطای دسترسی به وضعیت سراسری در توابع داخلی پایش منابع؛ نمونهٔ سرور مرکزی و نتیجهٔ مستقل هر نود دوباره منتشر می‌شود.

## beta.59
- پایش منابع هر سرور مستقل شد؛ قطع SSH یک نود دیگر انتشار وضعیت بقیه را متوقف نمی‌کند. پاسخ ناموفق، همان سرور را قطع ثبت می‌کند و کارت‌های قدیمی پس از ۲۰ ثانیه با برچسب دادهٔ قدیمی نمایش داده می‌شوند.

## beta.58
- اعمال فورواردر HAProxy دیگر در هر تغییر، `systemctl enable` تکراری اجرا نمی‌کند؛ enable لازم تا ۳۰ ثانیه فرصت دارد و timeout پیش از جایگزینی فایل تنظیمات، خطای روشن و قابل‌تکرار می‌دهد.

## beta.57
- بررسی پروفایل‌های Mesh در هر نود به یک درخواست دسته‌ای تبدیل شد تا خواندن وضعیت و آشتی خودکار لینک‌های جدید، قفل Mesh را مدت طولانی نگه ندارد.

## beta.56
- reconcile تونل قبل از اعمال Mesh موجودی واقعی دو سر تونل را تازه می‌کند؛ بعد از راه‌اندازی پنل نیز اختلاف Mesh آماده به‌صورت خودکار reconcile می‌شود.

## beta.55
- Mesh-status خواندن زنده تا چهار دقیقه برای قفل reconcile صبر می‌کند تا timeout یک‌دقیقه‌ای هنگام همگام‌سازی مسیرها باعث نمایش نقشهٔ قدیمی نشود.

## beta.54

- اعتبارسنجی مقصد Mesh دیگر وجود route یا رابط WireGuard را پیش‌شرط اعمال HAProxy نمی‌داند؛ health-check خود HAProxy فقط backend قطع‌شده را down می‌کند.

## beta.53

- ساخت پورت‌فوروارد Mesh دیگر به سلامت کل Mesh یا وضعیت همهٔ لینک‌ها وابسته نیست؛ موقع اعمال فقط route مقصد از سرور شنونده بررسی می‌شود.
- آماده‌سازی وضعیت Mesh پس از راه‌اندازی مجدد تا تکمیل موجودی سرورها صبر می‌کند.

## beta.52

- فایل اعتبارسنجی مقصد Mesh در نصب‌کنندهٔ پنل و نودهای راه دور هم نصب می‌شود؛ نبودن آن دیگر پایش Mesh را مختل نمی‌کند.

## beta.51

- مسیر runtime قفل HAProxy پیش از اجرای نصب‌کننده ساخته می‌شود؛ به‌روزرسانی تمیز beta.50 به بعد، پیش از راه‌اندازی سرویس هم بدون خطای فایل‌سیستم انجام می‌شود.

## beta.50

- قفل تغییر تنظیمات HAProxy به دایرکتوری runtime مجاز سرویس امن منتقل شد؛ ذخیرهٔ پورت‌فوروارد دیگر به‌خاطر فقط‌خواندنی بودن `/run/lock` شکست نمی‌خورد.
- تنظیمات موجود HAProxy و symlink کاربر حفظ می‌شود؛ فقط بلوک‌های علامت‌گذاری‌شدهٔ پنل جایگزین می‌شوند و مالکیت و مجوز فایل نیز نگه داشته می‌شود.
- اعتبارسنجی مقصد Mesh از وضعیت زنده و تازه استفاده می‌کند، به‌جای اسکن مجدد همهٔ سرورها هنگام ذخیرهٔ فورواردر.
- پاک‌سازی پروفایل شبکه پس از timeout فقط وقتی ادامه پیدا می‌کند که رابط مدیریت‌شده واقعاً حذف شده باشد.

## beta.43

- رویدادهای ساخت و حذف تونل روی نودهای راه دور نیز Mesh را برای همگام‌سازی در صف قرار می‌دهند. رویداد حین Apply پس از پایان کار جاری پردازش می‌شود.
- Apply دستی و خودکار در پردازش جدا اجرا می‌شود. مدیر می‌تواند از نقشه، مالک و مرحلهٔ عملیات را ببیند و لغو کنترل‌شده درخواست کند.
- بازخوانی دستی Mesh، ذخیرهٔ وضعیت مشترک و انتخاب مسیر جایگزین SSH اصلاح شد. خواندن نقشه از موجودی پایش‌شده استفاده می‌کند.
- عملیات نوشتن روی مسیر جایگزینی که قبلاً با خواندن موفق شده، یک‌بار ارسال می‌شود.

## beta.42

- همگام‌سازی خودکار Mesh فقط از پنل مرکزی اجرا می‌شود؛ سرویس‌های محلی slave دیگر برای موجودی چندسرورهٔ ناموجود تلاش نمی‌کنند.
- تشخیص دوره‌ای اختلاف Mesh و رویدادهای ساخت/حذف تونل از یک صف مشترک عبور می‌کنند؛ تلاش مجدد تا آزادشدن عملیات جاری ادامه پیدا می‌کند.

## beta.41

- مسیرهای BGP نصب‌شده در Linux حالا IP Mesh همان سرور را به‌عنوان مبدأ پیش‌فرض دارند؛ ping و ارتباط به IPهای Mesh دیگر به `ping -I` وابسته نیست.
- تغییر شناسهٔ تونل‌های ثبت‌شده در پایش دوره‌ای هم رویداد همگام‌سازی Mesh ایجاد می‌کند؛ اگر رویداد ساخت تونل پیش از تازه‌شدن موجودی برسد، پس از مشاهدهٔ تونل جدید دوباره اعمال می‌شود.

## beta.40

- نصب‌کنندهٔ پنل حالا ماژول مسیر جایگزین SSH را هم کپی می‌کند؛ نبودن این فایل باعث بالا نیامدن سرویس و rollback به نسخهٔ قبلی می‌شد.

## beta.39

- مسیرهای ثابت Mesh با متریک بالاتر نصب می‌شوند تا مسیر BGP سالم بر آن‌ها اولویت داشته باشد؛ BIRD هم مسیرهای ثابت مدیریت‌شده را به‌عنوان مسیر قابل‌اعتماد وارد نمی‌کند.
- باز کردن نقشه دیگر وضعیت زندهٔ Mesh را از سرورها نمی‌خواند. آخرین وضعیت موفق در همان مرورگر کش می‌شود و فقط «بازخوانی Mesh» خواندن زنده را اجرا می‌کند.

## beta.38 · مسیر جایگزین SSH و انتظار محدود Mesh

- اگر اتصال SSH مستقیم به یک سرور در مرحلهٔ برقراری شکست بخورد، پنل می‌تواند از حداکثر دو سرور ثبت‌شده و در دسترس به‌عنوان jump host عبور کند و مسیر موفق را برای تلاش‌های بعدی ترجیح دهد.
- درخواست‌های تغییردهنده فقط در خطاهای پیش از اجرای فرمان روی سرور از مسیر جایگزین استفاده می‌کنند؛ timeout مبهمِ فرمان‌های تغییردهنده تکرار نمی‌شود.
- انتظار خواندن طرح و وضعیت زندهٔ Mesh برای قفل عملیات به یک دقیقه محدود شد تا درخواست خواندن برای همیشه معطل نماند.

## beta.37 · انتخاب درست مبدأ و مسیر Mesh

- پروفایل مسیر Mesh حالا همهٔ مسیرهای محاسبه‌شده را نصب می‌کند و IP Mesh همان سرور را به‌عنوان مبدأ ترجیحی می‌گذارد؛ ارتباط به IPهای Mesh از خود سرور هم بدون تعیین دستی مبدأ پاسخ می‌گیرد.
- وضعیت Mesh فقط وقتی «اعمال‌شده» گزارش می‌شود که پیکربندی route، لینک‌ها و گره‌ها با طرح فعلی همخوان باشد.

## beta.36 · اعتبارسنجی پیش از اعمال Mesh

- همهٔ پروفایل‌های تولیدشده روی سرور مقصد پیش از هر تغییر زنده اعتبارسنجی می‌شوند؛ خطا دقیقاً نام سرور و پروفایل را نشان می‌دهد و از شروع اعمال نیمه‌کاره جلوگیری می‌کند.
- وضعیت اعتبارسنجی هر سرور در پنل نمایش داده می‌شود.

## beta.35 · مذاکرهٔ خودکار IPsec Mesh

- برای Mesh روی زیرساخت IPsec IKEv2، UDP encapsulation دیگر اجباری نیست؛ strongSwan فقط در صورت تشخیص NAT از UDP/4500 استفاده می‌کند. این کار از گیرکردن لینک‌هایی جلوگیری می‌کند که مسیر مستقیم UDP/4500 در آن‌ها به یک سمت نمی‌رسد.
- سایر لینک‌های Mesh رفتار قبلی خود را حفظ می‌کنند.

## beta.34 · بازیابی CHILD_SA گیرکرده

- پیش از تلاش مجدد برای CHILD_SA، IKE_SA نیمه‌کارهٔ همان لینک پاک می‌شود تا مذاکرهٔ تازه از وضعیت `CONNECTING` قبلی استفاده نکند.
- حلقهٔ reconciliation روی سرورهای Slave که موجودی مرکزی Mesh ندارند اجرا نمی‌شود؛ خطای تکراری inventory در لاگ آن‌ها حذف شد.

## beta.33 · ترمیم قابل‌اقدام Mesh

- وضعیت قطع CHILD_SA و اختلاف پیکربندی سرورها جداگانه در پنل توضیح داده می‌شود.
- برای لینک‌های نیازمند تلاش مجدد یا تنظیمات ناهماهنگ، مدیر پنل می‌تواند اعمال Mesh را از همان وضعیت آغاز کند؛ اجرای موجود پیش از تغییرات تأیید می‌گیرد.

## beta.32 · پاک‌سازی مطمئن‌تر Mesh

- مهلت توقف پروفایل‌های XFRM Mesh به ۱۲۰ ثانیه افزایش یافت تا پایان پاک‌سازی strongSwan و رابط XFRM باعث timeout زودهنگام و باقی‌ماندن پروفایل نشود.
- پیام‌های پرتکرار خواندن وضعیت هنگام حذف Mesh مهار شدند و دکمهٔ بازخوانی تا پایان حذف غیرفعال می‌شود.

## beta.31 · پایدارسازی ارتباط SSH با سرورها

- درخواست‌های SSH هم‌زمان به یک سرور در صف اجرا می‌شوند تا مانیتورینگ و اعمال Mesh باعث ازدحام اتصال‌های اولیه نشوند.
- قطع اتصال در مرحلهٔ KEX با وقفهٔ محدود دوباره امتحان می‌شود؛ خطاهای احراز هویت یا فرمان راه دور همچنان بی‌درنگ گزارش می‌شوند.

## beta.30 · جلوگیری از مذاکرهٔ هم‌زمان IKE در Mesh

- برای Meshهایی که زیرساختشان IKEv2 است، یک همتا به‌عنوان آغازگر ثابت انتخاب می‌شود؛ همتای دیگر CHILD_SA را نمی‌آغازد و منتظر مذاکرهٔ همان همتا می‌ماند.
- پس از ریستارت یا بازیابی CHILD_SA، هر دو سمت دیگر هم‌زمان برای همان IKE_SA درخواست نمی‌فرستند.

## beta.29 · تشخیص و بازیابی CHILD_SA قطع‌شده

- وضعیت لینک Mesh IPsec از CHILD_SA نصب‌شده در strongSwan سنجیده می‌شود، نه فقط فعال‌بودن سرویس systemd.
- اگر سرویس one-shot فعال بماند ولی CHILD_SA از بین رفته باشد، اعمال Mesh مذاکرهٔ SA را دوباره آغاز می‌کند.

## beta.28 · Mesh روی تونل‌های IKEv2

- Mesh IKE برای لینک‌هایی که زیرساختشان IPsec IKEv2 است از آدرس‌های بیرونی همتای همان تونل استفاده می‌کند؛ بسته‌های IKE خود strongSwan از سیاست XFRM عبور نمی‌کنند و از آدرس selector داخلی، مذاکرهٔ Mesh بی‌پاسخ می‌ماند.
- تونل‌های اصلی دست‌نخورده می‌مانند؛ هر لینک Mesh همچنان CHILD_SA و XFRM interface مستقل خودش را دارد.

## beta.27 · همگام‌سازی asset پنل با API Mesh

- فایل‌های JavaScript پنل از سورس بازسازی شدند؛ beta.26 کدهای جدید job وضعیت/پیش‌نمایش/حذف را در bundle منتشرشده نداشت.
- URL bundle پنل نسخه‌دار شد تا پس از ارتقا فایل قبلی cache نشود.
- workflow انتشار، bundleهای پنل را بازسازی و سازگاری خروجی با فایل‌های commitشده را بررسی می‌کند.

## beta.26 · رفع کش نسخه و پیش‌نمایش Mesh

- برچسب cache فایل‌های پنل با نسخهٔ انتشار هماهنگ شد تا مرورگر پس از به‌روزرسانی کد قدیمی رابط را نگه ندارد.
- خواندن inventory برای پیش‌نمایش مسیر Mesh هم به job پس‌زمینه منتقل شد و مرحلهٔ خواندن شبکه و پروفایل هر نود را نمایش می‌دهد.

## beta.25 · بارگذاری پایدار وضعیت Mesh

- خواندن وضعیت Mesh در job پس‌زمینه انجام می‌شود و پنل پیشرفت بررسی توپولوژی و پروفایل هر سرور را نمایش می‌دهد؛ پاسخ HTTP دیگر برای خواندن‌های طولانی SSH باز نمی‌ماند.
- پس از اعمال Mesh، پنل از وضعیت تأییدشدهٔ همان عملیات استفاده می‌کند و هشدارهای پاک‌سازی باقی‌مانده را درست گزارش می‌دهد.

## beta.24 · حفظ مسیر Mesh هنگام افت لینک IPsec

- وابستگی سرویس مسیرهای Mesh به لینک‌های XFRM از `Requires` به `Wants` تغییر کرد؛ لینک‌ها هنگام شروع مرتب می‌شوند، ولی خاموشی یک لینک دیگر سرویس مسیرهای باقی‌مانده را متوقف نمی‌کند.
- نصب beta.24 وابستگی‌های باقی‌مانده از نسخهٔ قبلی را هم بدون restart سرویس‌ها به‌صورت اتمی مهاجرت می‌دهد.
- وضعیت فعال‌بودن BGP/BFD و اتصال گراف سالم در بررسی نهایی حفظ می‌شود؛ لینک‌های غیرفعال همچنان در پنل جداگانه گزارش می‌شوند.

## beta.23 · حفظ Mesh متصل هنگام افت یک لینک

- بررسی نهایی Mesh بر اتصال گراف مسیرهای سالم، BGP/BFD و فعال‌بودن سرویس‌های مسیریابی تکیه می‌کند؛ لینک‌های افزونهٔ از دست‌رفته دیگر کل استقرار را بی‌جهت rollback نمی‌کنند.
- وضعیت هر لینک و اختلاف پیکربندی همچنان جداگانه در پنل نمایش داده می‌شود.

## beta.22 · جلوگیری از نصب تکراری و رقابت پیکربندی

- هنگام اعمال Mesh، مدیر تونل فقط روی نودهای قدیمی یا با نسخهٔ نامشخص به‌روزرسانی می‌شود.
- نوشتن پیکربندی HAProxy با قفل مشترک و فایل موقت یکتا انجام می‌شود تا نصب و تغییرهای هم‌زمان روی یکدیگر ننویسند.

## beta.21 · بازیابی دسترسی پس از نصب و عیب‌یابی Mesh

- نصب‌کننده ماژول تشخیص خطای نهایی Mesh را با مجوز خواندن مناسب برای سرویس پنل نصب می‌کند.
- بررسی نهایی Mesh علت ناموفق‌بودن هر نود و لینک را در گزارش عملیات ثبت می‌کند.
- مسیر جایگزین BGP/BFD هنگام خرابی یک لینک مستقل ارزیابی می‌شود و لینک خراب برای تلاش مجدد باقی می‌ماند.

## beta.20 · مسیر جایگزین Mesh هنگام خرابی لینک

- لینک خراب IPsec به‌صورت جدا از گراف فعال کنار گذاشته می‌شود؛ استقرار ادامه می‌یابد اگر مسیرهای باقی‌مانده همهٔ نودها را وصل کنند.
- سلامت مش با پیوستگی مسیرهای BGP/BFD سنجیده می‌شود، نه سالم‌بودن همهٔ لینک‌های افزونه.
- rollback پیکربندی BGP قبلی را بدون توقف BIRD برمی‌گرداند؛ لینک IPsec ناموفق برای تلاش مجدد علامت‌گذاری می‌شود.

## beta.19 · فعال‌سازی idempotent لینک IPsec

- اگر سمت اول، CHILD_SA را روی هر دو peer برقرار کرده باشد، سمت دوم نصب‌شدن همان SA را تشخیص می‌دهد و درخواست duplicate نمی‌فرستد.
- خطای `CAP_DAC_OVERRIDE` مربوط به plugin اختیاری strongSwan است؛ علت شکست گزارش‌شده، initiate دوبارهٔ CHILD_SA موجود بود.

## beta.18 · اصلاح سربرگ نسخه و cache رابط

- سربرگ صفحهٔ ورود، عنوان مرورگر و نشانی cache فایل‌های ثابت با نسخهٔ جاری هماهنگ شدند.
- fallback نمایش نسخهٔ پنل هم به beta.18 به‌روز شد.

## beta.17 · نمایش پیشرفت دقیق لینک‌های Mesh

- مرحلهٔ فعال‌سازی IPsec اکنون پیشرفت را برای هر سرور و لینک جداگانه گزارش می‌کند تا پنل روی یک عنوان کلی ثابت نماند.
- متن انتظار دیگر کاربر را به باز نگه‌داشتن صفحه ملزم نمی‌کند و آغاز و پیشرفت عملیات از ماژول زبان fa/en می‌آید.

## beta.16 · بارگذاری هم‌زمان تنظیمات دو سر IPsec

- پیش از شروع مذاکره، تنظیم IPsec همهٔ لینک‌ها روی هر دو سر در strongSwan بارگذاری می‌شود؛ لینک‌ها دیگر پیش از آماده‌شدن پیکربندی peer آغاز نمی‌شوند.
- مرحلهٔ بارگذاری مستقل و قابل‌پیگیری است؛ شروع CHILD_SA فقط پس از آماده‌شدن تنظیمات دو طرف انجام می‌شود.

## beta.15 · نمایش درست خطای واقعی Apply Mesh

- خطای HTTP یا اجرای Mesh دیگر به‌خاطر وجود کلمهٔ `network` در متن خطا به‌اشتباه قطع ارتباط مرورگر تشخیص داده نمی‌شود؛ فقط خطای واقعی fetch موقتاً retry می‌شود.

## beta.14 · صف‌بندی امن Apply در زمان refresh Mesh

- Apply دیگر هنگام اجرای خواندن وضعیت Mesh یا reconcile خودکار با خطای تداخل فوری شکست نمی‌خورد؛ تا چهار دقیقه برای آزاد شدن قفل مشترک منتظر می‌ماند.
- پنل مرحلهٔ انتظار برای آزاد شدن قفل را به فارسی و انگلیسی نمایش می‌دهد؛ اگر قفل بیش از چهار دقیقه مشغول بماند، خطای روشن و قابل اقدام می‌دهد.

## beta.13 · بازیابی وضعیت عملیات Mesh

- worker اعمال Mesh اکنون خطاهای غیرعادی و خروج زودهنگام را به وضعیت نهایی تبدیل می‌کند تا پنل در حالت «در حال اعمال» گیر نکند.
- مرحلهٔ جاری از ماژول زبان fa/en ترجمه می‌شود و وضعیت idle پس از گم‌شدن job به پیام روشن تبدیل می‌شود.

## beta.12 · اجرای پس‌زمینهٔ اعمال Mesh

- اعمال IPsec/BGP در پس‌زمینه اجرا می‌شود و پنل وضعیت و نتیجه را پیگیری می‌کند؛ قطع پاسخ مرورگر، اجرای طولانی روی سرورها را دیگر به‌اشتباه ناموفق نشان نمی‌دهد.

## beta.11 · استفاده از IPXهای TCP و ICMP در Mesh

- فیلتر قدیمی که IPXهای غیر UDP را از توپولوژی Mesh کنار می‌گذاشت حذف شد؛ این پروفایل‌ها بسته‌های IP را داخل قاب خود عبور می‌دهند و UDP داخلی را محدود نمی‌کنند.

## beta.10 · پیام دقیق محدودیت IPX در Mesh

- هشدار پروفایل‌های Backhaul IPX حالا نیاز UDP برای IPsec/IKEv2 را بیان می‌کند؛ برچسب‌های نقشه نیز IPsec/BGP Mesh را نشان می‌دهند.

## beta.09 · نصب ماژول وضعیت Mesh

- ماژول وضعیت خالی Mesh در فهرست نصب نسخهٔ مرکزی و نودها قرار گرفت.

## beta.08 · نمایش صحیح Mesh حذف‌شده

- وقتی هیچ پروفایل Mesh نصب نیست، وضعیت زنده به‌جای نمایش routeهای مورد انتظار، Mesh پاک‌شده را نشان می‌دهد و کارت‌های route ناپدید می‌شوند.

## beta.07 · ارتقای نودهای route یتیم

- فقط مدیرهای beta.06 به‌بالا به‌عنوان پشتیبان پاک‌سازی routeهای یتیم شناخته می‌شوند؛ نودهای beta.05 هنگام حذف Mesh ارتقا می‌یابند.

## beta.06 · حذف کامل routeهای یتیم Mesh

- حذف پروفایل route دیگر مسیر حذف لینک را اشتباهاً صدا نمی‌زند و به فیلد interface ناموجود دسترسی نمی‌گیرد.
- هنگام حذف، فقط مدیرهای راه‌دوری که از پاک‌سازی routeهای یتیم پشتیبانی نمی‌کنند به‌روزرسانی می‌شوند.

## beta.05 · حذف routeهای Mesh با وابستگی گمشده

- پاک‌سازی `rmesh-routes` دیگر به فایل لینک‌هایی که قبلاً حذف شده‌اند وابسته نیست؛ routeها، آدرس Mesh، forwarding و stateهای rp_filter مدیریت‌شده پاک می‌شوند.
- پیش از حذف، مدیر تونل سرورهای راه‌دوری که route یتیم دارند به نسخهٔ دارای پاک‌سازی امن هماهنگ می‌شود.
- پنل این همگام‌سازی را در تأیید حذف و نتیجهٔ عملیات اعلام می‌کند.

## beta.04 · هماهنگی پیش‌نمایش و تغییرات Mesh

- ساخت پیش‌نمایش Mesh با اعمال، reconcile و حذف پروفایل‌ها سریالی می‌شود تا خواندن پروفایل در میانهٔ تغییر به خطای «Unknown profile or action» نخورد.
- خطاهای خواندن inventory حالا نام سرور و پروفایل را نشان می‌دهند تا عیب‌یابی دقیق‌تر باشد.
- یک بررسی هم‌زمانی برای جلوگیری از ورود پیش‌نمایش دوم در میانهٔ پیش‌نمایش فعال اضافه شد.

## alpha.15 · نقشهٔ مشترک با رابط پایدار

- نمایش نقشه بر پایهٔ رابط قبلاً تأییدشده بازسازی شد و انتقال چیدمان بین مرورگرها و پنل‌های اسلیو حفظ شد.

## alpha.14 · چیدمان مشترک نقشهٔ Mesh

- جای سرورها روی نقشه در پنل مرکزی ذخیره می‌شود و مرورگرهای دیگر همان مختصات را می‌گیرند.
- snapshot مرکزی مختصات را هم به پنل‌های اسلیو می‌فرستد تا چیدمان نقشه در همه‌جا یکسان بماند.

## alpha.13 · نمایش نقشهٔ Mesh مرکزی روی اسلیوها

- مرکزی snapshot بدون اطلاعات محرمانهٔ توپولوژی Mesh را هنگام تغییر و هر پنج دقیقه برای سرورهای ثبت‌شده می‌فرستد.
- پنل اسلیو snapshot را امن ذخیره می‌کند و آن را به‌صورت نقشهٔ فقط‌خواندنی نمایش می‌دهد.

## alpha.12 · حذف بررسی کلید میزبان SSH

- اتصال SSH پنل به سرورها و jump hostها دیگر کلید میزبان را اعتبارسنجی نمی‌کند؛ پس از rebuild، کلید جدید باعث توقف اتصال نمی‌شود.

## alpha.11 · کلید امضا در بستهٔ نصب سرور

- بستهٔ نصب workerهای راه‌دور حالا کلید عمومی امضای ریلیز را هم شامل می‌شود؛ نصب‌کننده دیگر به‌دلیل نبود `packaging/avaTUN-release-allowed-signers` متوقف نمی‌شود.
- پیش از ساخت بسته، وجود کلید عمومی بررسی می‌شود تا خطای مسیر فایل زود و روشن گزارش شود.

## alpha.10 · IPv6 برای رابط SIT FoU

- اگر میزبان IPv6 را به‌طور پیش‌فرض خاموش کرده باشد، هنگام ساخت تونل فقط IPv6 روی رابط مجازی IPv6‌دار فعال می‌شود؛ تنظیم سراسری سرور تغییر نمی‌کند.
- اگر کرنل اجازهٔ IPv6 روی رابط را ندهد، خطای روشن‌تری از شکست مبهم `ip address add` نمایش داده می‌شود.

## alpha.09 · امضای مستقل ریلیز و خطای SIT FoU

- آرشیوهای ریلیز با کلید SSH جداگانه امضا و پیش از نصب با کلید عمومی ثابت‌شده بررسی می‌شوند؛ وابستگی به GitHub artifact attestations حذف شد تا انتشار مخزن خصوصی ممکن باشد.
- بررسی و دریافت به‌روزرسانی از GitHub خصوصی با توکن رمزگذاری‌شدهٔ پنل انجام می‌شود؛ توکن هنگام تغییر میزبان از درخواست دانلود آرشیو حذف می‌شود.
- فرم SIT FoU وقتی IPv6 داخلی وارد نشده، پیام روشن می‌دهد؛ اعتبارسنجی پروفایل نیز به‌جای خطای مبهم `inner_local` علت را توضیح می‌دهد.

## alpha.08 · ویرایش درست رابط تونل Geneve

- فرم ویرایش رابط را از بخش همان نوع تونل می‌خواند؛ فیلد هم‌نام Backhaul دیگر باعث ارسال رابط پیش‌فرض `tun1` برای Geneve نمی‌شود.

## alpha.07 · جداسازی کامل رنج تونل از Mesh

- تخصیص آدرس تونل‌های جدید دیگر از `10.240.0.0/12` استفاده نمی‌کند؛ رنج‌های خودکار تونل از `172.30.0.0/15` و `192.168.240.0/20` هستند.
- نمایش جزئیات تونل، آدرس سمت peer را از `tun_remote` سمت محلی می‌خواند تا هنگام قطع بودن health probe، IP دو سر اشتباهاً یکسان دیده نشود.

## alpha.06 · رزرو رنج Mesh

- رنج ثبت‌شدهٔ Mesh در تخصیص خودکار آدرس تونل‌ها رزرو می‌شود؛ IPIP/GRE/Backhaul و تونل‌های مشابه نمی‌توانند از آن آدرس بگیرند.
- ساخت یا ویرایش WireGuard، OpenVPN و OpenConnect با subnet هم‌پوشان با Mesh رد می‌شود و خطای روشن برمی‌گرداند.
- فهرست پروفایل شبکه در پنل و سرورهای راه‌دور، رنج Mesh فعال را برای تخصیص ایمن تونل در اختیار قرار می‌دهد.

## alpha.05 · همگام‌سازی سریع‌تر Mesh

- پایش توپولوژی Mesh هر ۱۵ ثانیه اجرا می‌شود و تغییر پایدار پس از دو مشاهده reconcile می‌شود؛ محدودیت ۵ دقیقه‌ای بین تلاش‌ها به backoff سی‌ثانیه‌ای برای خطاهای reconcile کاهش یافت.
- وضعیت up/down هر لینک وارد اثرانگشت توپولوژی شد و قطع یک لینک دیگر مانع همگام‌سازی مسیرهای جایگزین نمی‌شود.
- در مسیر خطای timeout بررسی UFW، نبود import `sys` می‌توانست reconcile را با `NameError` متوقف کند؛ مسیر خطا هم اصلاح شد تا محدودیت یا هنگ UFW پاک‌سازی Mesh را متوقف نکند.
- بررسی firewall فقط وقتی اجرا می‌شود که سرویس UFW واقعاً active باشد؛ سرورهایی که UFW ندارند یا آن را غیرفعال کرده‌اند از timeoutهای تکراری `ufw status` عبور می‌کنند.

## alpha.04 · اتصال GitHub و دسترسی‌پذیری Mesh

- اتصال مخزن خصوصی GitHub از تنظیمات پنل با Fine-grained token فقط‌خواندنی؛ توکن با Fernet رمزگذاری و در فایل خصوصی پنل نگهداری می‌شود.
- ستاره‌های مخزن و Goalهای باز مبتنی بر GitHub Milestones در پایین منوی کناری با لینک مستقیم به GitHub نمایش داده می‌شوند؛ داده‌ها هر ۵ دقیقه تازه می‌شوند.
- مدیریت Mesh بازطراحی شد: نقشهٔ مسیرهای گروه‌بندی‌شده، پنل جزئیات و ماتریس ارتباط‌ها در کنار SVGهای سرور پروژه.

## alpha.03 · پایداری حذف تونل و نمایش Mesh

- چیدمان وضعیت Mesh به کارت‌های جداگانهٔ سرورها و خلاصهٔ شبکه تبدیل شد؛ نمایش پاسخ نامعتبر API نیز خطای روشن‌تری می‌دهد.
- مقدار مسیر‌یاب IP پیش از بازسازی HAProxy مقداردهی می‌شود تا بررسی backendهای IPX به UnboundLocalError نرسد.
- UFW فقط برای پروفایل‌های Mesh بررسی می‌شود؛ نبودن یا گیرکردن فرمان UFW عملیات حذف تونل‌های دیگر را متوقف نمی‌کند.

## alpha.02 · فوروارد به مقصدهای Mesh

- HAProxy می‌تواند مقصد را با IP Mesh گره انتخابی بگیرد؛ سیستم route فعال را روی سرور شنونده بررسی می‌کند.
- backendهای Mesh در فهرست پاک‌سازی تونل‌ها باقی می‌مانند و وضعیت سلامت HAProxy را مستقل از تونل‌ها نشان می‌دهند.

## alpha.01 · آغاز نسخه‌بندی فازی

- نسخهٔ جاری پروژه از اینجا با قالب کد فاز و شمارهٔ دور ثبت می‌شود؛ این نخستین نسخه alpha.01 است.
- پیش‌نمایش routed Mesh، پیاده‌سازی WireGuard زیرلایه، routeهای چندمسیره و محدودسازی firewall اضافه شد.
- Backhaul IPX با profile نوع UDP می‌تواند زیرلایهٔ WireGuard باشد؛ profileهای دیگر که UDP را عبور نمی‌دهند فقط یک‌بار به‌صورت اطلاع‌رسانی کنار گذاشته می‌شوند.

## 2.0.0 · نسخهٔ پایدار

- تثبیت نسخهٔ 2.0.0 به‌عنوان نسخهٔ پایدار در آن زمان.
- حذف سکشن مسیریابی جفتی BGP/OSPF و API، پروفایل‌های FRR و وابستگی نصب آن؛ طراحی Mesh چندسروری برای بازطراحی آینده کنار گذاشته شده است.
- حذف بررسی مخصوص route profile از اعتبارسنجی مقصدهای HAProxy؛ امکان استفاده از مسیرهای IP که سیستم‌عامل از قبل دارد حفظ شد.

## 1.0.0.13 · تأیید مستقیم نسخهٔ اسلیو

- نتیجهٔ نصب موفق، نسخهٔ نصب‌شده را مستقیم به پنل برمی‌گرداند؛ رابط برای اعلام موفقیت به snapshot کش‌شدهٔ پایش وابسته نیست.

## 1.0.0.12 · اصلاح به‌روزرسانی اسلیو و نمایش پیشرفت

- برای اسلیوهای دارای توزیع یا نسخهٔ Ubuntu/Debian متفاوت، نسخهٔ بسته‌ها از مخازن سازگار همان اسلیو انتخاب می‌شود؛ نسخهٔ مرکزی فقط روی همان انتشار سیستم‌عامل و در صورت موجودبودن در مخزن اعمال می‌شود.
- نوار به‌روزرسانی اسلیو دیگر درصد حدسی نشان نمی‌دهد و خطای نصب حتی وقتی شمارهٔ نسخه از قبل برابر است، به‌عنوان موفقیت نمایش داده نمی‌شود.

## 1.0.0.11 · همگام‌سازی وابستگی‌های اسلیو

- هنگام نصب یا به‌روزرسانی اسلیو، نسخهٔ بسته‌های Debian موردنیاز با سرور مرکزی مقایسه و در صورت دسترسی در مخازن اسلیو، نسخهٔ دقیق مرکزی نصب می‌شود؛ نسخهٔ ناموجود با خطای مشخص گزارش می‌شود.
- تنظیمات `/etc/haproxy` پیش از همگام‌سازی HAProxy نسخهٔ پشتیبان می‌شود و پس از آن عیناً بازگردانده می‌شود.
- Xray Core مدیریت‌شده فقط در مسیر اختصاصی `/opt/tunnelmgr/bin/xray` همگام می‌شود؛ فایل‌ها و سرویس‌های Xray خارج از این مسیر دست‌نخورده می‌مانند.

## 1.0.0.10 · حذف secretهای Backhaul

- هنگام حذف دائمی تونل Backhaul، فایل secret مدیریت‌شده (`token` یا `psk`) و نسخهٔ حفظ‌شدهٔ آن از `/etc/backhaul/secrets` نیز روی همان سرور پاک می‌شوند.
- حذف از پنل، مسیر مدیریت اسلیو و ابزار استقرار به پاک‌سازی سمت سرور متصل شد؛ بازسازی یا به‌روزرسانی تونل secret را حفظ می‌کند.

## 1.0.0.9 · پاک‌سازی خودکار مسیرهای HAProxy

- هنگام حذف تونل، مسیرهای وابسته از قوانین HAProxy همان سرور حذف می‌شوند؛ اگر قانون مسیر دیگری داشته باشد حفظ می‌شود و اگر خالی بماند خود قانون هم حذف می‌شود.
- پیش از ذخیرهٔ قانون HAProxy، ارجاع‌های قدیمی به تونل‌های حذف‌شده پاک‌سازی می‌شوند تا ویرایش قانون‌های دیگر هم شکست نخورد.
- در حالت Failover، اگر مسیر اصلی حذف شود، یک مسیر باقی‌مانده به‌عنوان اصلی ارتقا می‌یابد.

## 1.0.0.8 · بسته‌بندی اسلیوها

- اسکریپت `tunnelmgr` در نصب مرکزی به مسیر اسکریپت‌های پنل کپی می‌شود تا در بستهٔ ارسالی برای اسلیوها نیز موجود باشد.

## 1.0.0.7 · تکمیل به‌روزرسانی اسلیوها

- اسکریپت `tunnelmgr` به بستهٔ ارسالی از پنل مرکزی افزوده شد تا نصب روی اسلیوها بدون خطای `cannot stat` کامل شود.

## 1.0.0.6 · مدیریت حساب‌های پنل

- فرمان `tunnelmgr` برای مدیریت حساب‌ها نصب می‌شود و به دیتابیس سرویس پنل وصل است.
- ساخت دوبارهٔ نام کاربری موجود پیام راهنما می‌دهد؛ برای تغییر نقش از `account edit` و برای گذرواژه از `account password` استفاده کنید.
- تغییر نقش و گذرواژه با `account edit NAME --role ROLE` و `--set-password` امکان‌پذیر است.
- راهنمای ورود، فرمان کامل ساخت مدیر نخست را نمایش می‌دهد.

## 1.0.0.5 · نمایش حجم تبادل

- نمایش حجم دریافتی، ارسالی و مجموع بایت‌های هر تونل در پنل و Telegram Mini App؛ شمارش از یک سمت تونل انجام می‌شود تا دو بار شمرده نشود.
- نمایش حجم ورودی و خروجی برای هر قانون پورت HAProxy با استفاده از آمار listener همان پورت.
- نگهداری جمع شمارنده‌ها در دیتابیس محلی و ادامهٔ شمارش پس از ری‌استارت سرویس یا صفرشدن شمارندهٔ خام.

## 1.0.0.4 · انتشار پایدار

- انتخاب تصادفی پورت‌های UDP برای L2TPv3 و بررسی bind آزاد بودن هر پورت روی endpoint مربوطه از پنل مرکزی، پیش از ساخت تونل.

## 1.0.0.3 · انتشار پایدار

- رفرش جداگانهٔ تنظیمات گزارش تلگرام برای به‌روزشدن سریع دکمه‌های سرورها.
- فعال‌کردن HTTPS با گواهی خودامضا به‌صورت پیش‌فرض و هدایت HTTP به HTTPS.
- نمایش پیوستهٔ وضعیت نصب به‌روزرسانی پنل و گزارش خطا یا پایان نصب.

## 1.0.0.2 · انتشار پایدار

- افزودن نصب تک‌دستوری از GitHub با نصب خودکار پیش‌نیازهای راستی‌آزمایی و بررسی attestation ریلیز پیش از اجرا.
- به‌روزرسانی شمارهٔ نسخهٔ پنل، ربات و Mini App به 1.0.0.2.

## 1.0.0.1 · انتشار پایدار

- افزودن اسکریپت حذف پنل با تأیید صریح؛ سرویس‌ها و اینترفیس‌های مدیریت‌شدهٔ همین میزبان را متوقف می‌کند و بسته‌های مشترک، فایروال و سرویس‌های نامرتبط را حفظ می‌کند.
- اصلاح تشخیص و مقایسهٔ نسخه‌های چهارقسمتی در به‌روزرسان خودکار.

## 0.2.49 · انتقال امنیت حساب به تنظیمات

- قراردادن مدیریت MFA داخل صفحهٔ تنظیمات و حذف ورودی مستقل از منو؛ پیوند قدیمی `#security` نیز به تنظیمات هدایت می‌شود.

## 0.2.48 · اصلاح ردشدن کدهای MFA

- اصلاح ترتیب آرگومان‌های اعتبارسنج TOTP؛ کدهای برنامه و عملیات کد بازیابی اکنون با آخرین گام مصرف‌شده مقایسه می‌شوند.

## 0.2.47 · حفظ وضعیت MFA در به‌روزرسانی پنل

- ذخیرهٔ امن snapshot از secret رمز‌شدهٔ MFA، کلید رمزنگاری و کدهای بازیابی پیش از ارتقا؛ بازگردانی آن پیش از راه‌اندازی سرویس جدید.
- اجرای نصب با سرویس پنل و ربات متوقف تا بازیابی وضعیت MFA کامل شود.
- جلوگیری از ساخت کلید رمزنگاری جایگزین وقتی حساب MFA فعال دارد و کلید اصلی گم شده است.

## 0.2.46 · روشن‌کردن خطای کد TOTP و حفظ چالش ورود

- تشخیص جداگانهٔ کد TOTP مصرف‌شده از کد نامعتبر.
- نگه‌داشتن فرم و چالش ورود پس از خطای کد تا کاربر بتواند کد تازه را در همان ورود امتحان کند.

## 0.2.45 · دسترسی حساب ماشینی ربات تلگرام با MFA مدیرها

- نگه‌داشتن الزام MFA برای مدیرهای انسانی و مجازکردن حساب اختصاصی `avatun-telegram` برای نشست‌های API ربات.
- حساب ربات همچنان با گذرواژهٔ تصادفی و فهرست مجاز مدیران تلگرام محافظت می‌شود.

## 0.2.44 · اصلاح ورودی QR برنامهٔ احراز هویت

- ارسال URI به ورودی استاندارد `qrencode`؛ گزینهٔ `--read-from` برای مسیر فایل است و `-` در آن به‌عنوان نام فایل تفسیر می‌شد.

## 0.2.43 · ورود دومرحله‌ای با برنامهٔ TOTP

- افزودن ورود سازگار با Google Authenticator، QR راه‌اندازی و تأیید کد پیش از صدور نشست کامل.
- اجباری‌کردن MFA برای مدیرها؛ امکان فعال‌سازی اختیاری برای کاربران دیگر.
- افزودن کدهای بازیابی یک‌بارمصرف، چرخاندن کدها و بازنشانی مدیریتی MFA.
- نگهداری رمز‌شدهٔ secretهای TOTP و افزودن `qrencode` و `python3-cryptography` به نصب‌کننده.
- محدودکردن ورود و تنظیم MFA به HTTPS؛ مدیر تازه‌وارد می‌تواند ابتدا HTTPS پنل را تنظیم کند.

## 0.2.42 · تنظیم چیدمان گرهٔ پروکسی

- کوچک‌تر کردن آیکون گیت‌وی و قراردادن نام، نشانی و شمار مسیرها بالای آن.

## 0.2.41 · هم‌اندازه‌کردن گرهٔ خط پروکسی با سرورها

- بزرگ‌کردن گیت‌وی SVG در Mesh و نمایش نام و نشانی خط زیر آیکون، هم‌راستا با گره‌های سرور.

## 0.2.40 · آیکون خط پروکسی در Mesh

- افزودن آیکون دروازهٔ ترافیک ارسالی به گرهٔ خط Xray روی نقشه.

## 0.2.39 · جابه‌جایی گره‌های پروکسی در نقشه Mesh

- امکان جابه‌جایی گره‌های خط Xray با کشیدن روی نقشه و ذخیرهٔ جای آن‌ها.
- بزرگ‌تر شدن بوم نقشهٔ Mesh و تنظیم بازهٔ جابه‌جایی متناسب با ابعاد جدید.

## 0.2.38 · نمایش خط‌های پروکسی در نقشه Mesh

- نمایش همهٔ خط‌های Xray به‌صورت گره و مسیرهای فوروارد از هر سرور تا خط و مقصد در نقشه Mesh.
- دریافت فورواردهای همهٔ سرورها برای ساخت توپولوژی کامل؛ کلیک روی مسیر پروکسی صفحهٔ خطوط پروکسی را باز می‌کند.

## 0.2.37 · نصب مستقل Xray و بررسی تداخل پورت

- نصب Xray Core نسخهٔ ثابت با checksum در مسیر اختصاصی پنل؛ فایل‌ها و سرویس‌های Xray و x-ui موجود تغییر نمی‌کنند.
- بسته‌بندی Core از سرور مرکزی هنگام به‌روزرسانی سرورهای مدیریت‌شده، برای نصب بدون نیاز به دسترسی GitHub از سرور مقصد.
- رد کردن فوروارد در صورت اشغال بودن IP، پورت و پروتکل شنود و اعلام سرویس مالک؛ در rollback سرویس موجود دست‌نخورده می‌ماند.

## 0.2.36 · خط‌های خروجی Xray و مسیر SSH انتخابی

- افزودن مدیریت لینک‌های VLESS، VMess و Trojan با نگهداری محرمانهٔ اطلاعات اتصال.
- افزودن فوروارد TCP/UDP از طریق خط انتخابی روی سرور مرکزی یا هر سرور مدیریت‌شده.
- امکان عبور SSH به سرورهای انتخابی از خط Xray؛ مسیر پیش‌فرض شبکه تغییر نمی‌کند.
- افزودن سرویس Xray مدیریت‌شده با آزمون کانفیگ و بازگردانی در صورت خطای راه‌اندازی.
- امکان شنود روی پورت‌های پایین ۱۰۲۴ با capability محدود به سرویس Xray فراهم شد.

## 0.2.35 · حفظ listener مشترک GRE-FoU

- Keep a FoU UDP listener registered while another active tunnel profile on the same server still uses the same protocol and port.
- Pass the profile identity through rollback cleanup so a failed start cannot remove another tunnel's shared listener.

## 0.2.34 · انتظار آماده‌شدن تونل پیش از تست سرعت

- Wait for both tunnel peers to answer over their inner path before starting iperf3.
- Retry transient zero-throughput and listener-start failures up to three times, cleaning up each temporary listener.

## 0.2.33 · سنجش و اعمال گروهی MTU

- Wire the all-tunnels MTU button to a sequential per-tunnel probe and coordinated two-endpoint apply.
- Show progress and a per-tunnel success or failure result; cap every applied automatic MTU at 1400.

## 0.2.32 · محدودیت MTU و آزمون سرعت

- Cap automatically recommended tunnel MTU at 1400, even when path discovery reports a larger value.
- Run iperf3 without omitting its first second, which returned zero throughput on the Finland → tofin-1 L2TPv3 path.

## 0.2.31 · پردازش پیام‌های webhook

- Process webhook updates on the bot's main thread so its SQLite state is accessed safely.

## 0.2.30 · دریافت پیام با webhook

- Use the domain entered in panel TLS settings to configure a secured Telegram webhook on port 8443. The bot switches automatically after the certificate is issued or renewed; before TLS is ready, polling remains active.

## 0.2.29 · تلاش دوبارهٔ ویجت

- Remove the Telegram widget delivery cooldown so each `/start` retries widget delivery immediately.

## 0.2.28 · محافظت از پیام‌های ربات

- Protect native Telegram bot messages from forwarding and saving, matching the existing widget protection.

## 0.2.27 · رنگ‌بندی گسترده‌تر تم‌ها

- Extend the selected palette across the page background, navigation, cards, forms, notices, tables and mesh canvas.
- Keep status colors and readable foreground text stable while tinting each section with the selected theme.
- Use the Telegram HTML widget console for status and navigation screens, with native text fallback for unsupported chats.

## 0.2.26 · بازطراحی تم‌های رنگی

- Replace the broad gradient theme override with eight restrained accent palettes; keep panel surfaces, navigation layout and neutral actions consistent.
- Remove oversized palette glows, improve text contrast and migrate existing browser selections to the new palette set.

## 0.2.25 · beta19 · نخستین نسخهٔ آزمایش عملی

- Add 12 selectable neon accent palettes to dashboard settings; the chosen palette is saved per browser and the default layout remains intact.
- Carry forward the 0.2.24 IPsec peer-routing fix and the recent Backhaul, VXLAN/Geneve allocation, and mesh improvements into the practical test release.

## 0.2.24

- Install and remove table 220 inner-peer routes for managed IPsec profiles so unbound traffic selects the tunnel source address and matches XFRM policies.
- Verify the route fix with Finland↔Germany ESP-over-UDP and three successful pings in each direction.

## 0.2.23

- Automatically allocate VXLAN/Geneve interfaces, conflict-free private /30 addresses, unique VNIs and UDP ports after inspecting both servers.
- Include active network addresses, routes, interfaces, UDP listeners and saved network profiles in central collision checks.

## 0.2.22

- Back up and detach managed Backhaul tunnel configs during core upgrades, then restore, validate and restart enabled tunnels transactionally.
- Keep the existing core and manager in place until the replacement is verified; roll back the core and tunnel state if installation fails.

## 0.2.21

- Apply neon colors and lighting while keeping the existing layout.

## 0.2.20

- Add Mesh map zoom controls and subtle depth shading to tunnel paths.

## 0.2.19

- Allow vertical as well as horizontal globe rotation; automatically place server labels to prevent overlaps.

## 0.2.18

- Use the supplied equirectangular world map as the overview globe texture.

## 0.2.17

- Add a GeoIP globe with server positions and tunnel routes to the overview.

## 0.2.16 · beta17

- Restore strongSwan table 220 routing during IPsec profile startup and bind speed tests to the actual inner source IP.
- Allocate unique TUN names, private inner addresses and health ports for each Backhaul IPX pair.
- Skip rollback deletion when a failed endpoint was never registered, preserving the original startup error.
- Verified german-core to toger-1 IPsec ping and bidirectional iperf3, plus simultaneous Finland IPX links to tofin-1 and tofin-2.

## 0.2.15 · beta16

- Real TUN IP links over all Backhaul stream carriers, including TCPMux and TLS/WebSocket variants.
- Central two-endpoint address/interface allocation, paired creation and legacy edit migration.
- Complete reproducible offline core source, namespace ping and HAProxy forwarding checks.

## 0.2.14

- Rebuild tunnel edits and restarts as one controller transaction: read and validate both endpoint configs, fully remove both managed endpoints, then create both from scratch with the responder first.
- Explicitly stop/disable the tunnel service and clean leftover interfaces even for inactive/failed units; keep shared service templates and physical interfaces protected. Make L2TP cleanup idempotent and remove IPsec loopback addresses with their actual `/32` prefix.
- Keep saved keys, shared secrets, interface names and internal addresses during restart. Retain interface/address values during native edits unless explicitly changed, and preserve paired WireGuard/OpenVPN credentials.
- Save private recovery journals before teardown and restore both previous endpoint configs on failure. Report incomplete cleanup/rollback rather than silently treating it as success.
- Route web, MTU edits, and Telegram restarts through the coordinated rebuild path for every supported tunnel transport.
- Add HAProxy statistics on `0.0.0.0:18404/stats` and the built-in Prometheus exporter at `/metrics` to every managed HAProxy configuration, including stats-only servers. Keep authentication in private runtime configuration and transfer it to managed nodes during installation.

## 0.2.13

- Make only the Telegram resources screen a live per-server card with CPU/RAM/disk/swap meters, upload/download rates, sample age, and 15-second refresh.
- Use the dedicated resources HTML widget where permitted by Telegram. If widget delivery is rejected, refresh the native card automatically in the same message instead.
- Add server paging, pause/resume, ten-minute live sessions, stable server selection, and cancellation on leaving resources. Persist widget query state and keep scoped resource cards restricted to their selected server.

## 0.2.12

- Redesign the Telegram bot around native, single-message screens: a compact home, named server/tunnel selectors, scoped details, pagination, timestamps, and consistent back/home/refresh controls.
- Add dedicated server selection for HAProxy, guided forms with cancellation and stale-step protection, escaped HTML display, and automatic conversion of decimal digits to ASCII.
- Persist user-bound callback buttons across restarts and consume operational confirmations atomically. Run confirmed operations in background workers, report partial results, and never replay interrupted mutations.
- Keep HTML widgets as an explicit experiment under settings instead of attempting them during normal navigation. Preserve monitoring, daily reports, GitHub update notifications, and viewer/admin authorization.

## 0.2.11

- Replace the permanent global Telegram widget disable flag with a five-minute retry cooldown scoped to each bot token and private chat. Show the actual delivery rejection in the fallback menu and retain manual retry.
- Send a fresh widget when its HTML layout changes, and check both HTML byte and compressed-size limits before delivery.
- Consume fallback operation confirmations once; repair overview refresh and forward cancellation routes, and restore report navigation in the fallback menu.
- Add regression coverage for widget delivery, cooldown expiry, user isolation, layout upgrades, and fallback confirmations. Telegram may still reject widget delivery with `INPUT_MEDIA_WIDGET_NOT_ALLOWED`; these changes do not grant Telegram-side permissions.

## 0.2.10

- Gracefully handle Telegram rejecting HTML widgets for this bot and keep `/start` usable with an inline-keyboard interface.
- Preserve server, tunnel, resource, forwarding, update, and confirmation flows in the fallback interface; allow an admin to retry widget delivery later.

## 0.2.9

- Consolidate Telegram bot navigation into one interactive HTML widget message for overview, servers, tunnels, resources, forwards, reports, audit, and updates.
- Add server-scoped tunnel and resource views, safer confirmation flows, and in-widget status refreshes.
- Queue GitHub update checks without blocking Telegram widget queries; run tunnel, forwarding, and panel update operations in the background and publish their result back into the widget.
- Keep text-based prompts for HAProxy rule creation and editing, where the widget interface has no text-entry field.

## 0.2.8

- Increase separation between tunnel labels for parallel links in the Mesh map.

## 0.2.7

- Add a manual per-tunnel iperf3 speed test button in the tunnel list; rerunning updates the saved bidirectional throughput result.

## 0.2.6

- Install iperf3 with the server installer and automatically measure TCP throughput in both directions after tunnel creation or reconfiguration.
- Show the latest approximate throughput in the tunnel table and cards.
- Show Backhaul TUN/IPX internal addresses read from the actual TUN interfaces, and use those addresses for reachability checks.

## 0.2.5

- Generate tunnel-specific default IKE identities so multiple IPsec tunnels between the same servers cannot select the wrong CHILD_SA traffic selectors.
- Install StrongSwan's extra crypto and charon plugin bundles so `ctr`, `ccm`, and `curl` are available on minimal installs and upgrades.
- Report `TS_UNACCEPTABLE` and `NO_PROPOSAL_CHOSEN` directly, without optional plugin warnings obscuring the cause.

## 0.2.4

- Allocate a random free WireGuard interface after checking both servers, use it on both peers, and preserve saved interfaces when editing. The form no longer accepts a physical interface name for WireGuard.

## 0.2.3

- Disable StrongSwan `start_action` for generated IPsec children because the network profile explicitly invokes `swanctl --initiate`; this prevents a duplicate CHILD_SA request from tearing down an otherwise established tunnel.

## 0.2.2

- Detect the resolved StrongSwan library path and add narrowly scoped AppArmor read/map rules for VICI, libstrongswan, and StrongSwan plugins before enabling `strongswan.service`.

## 0.2.1

- Create and update paired IPsec tunnels with the responder endpoint first, then start the initiator after the responder configuration is loaded.

## 0.2.0
- Fix remote tunnel allocation, resource, network inventory, and MTU requests to call helpers through the imported tunnel manager module.

## 0.1.70
- Add a GitHub panel updater action to the central server row and a visible admin notice when a newer version is available.
- Check GitHub after admin login and refresh the stored update status while the panel remains open; retain the six-hour systemd check.

## 0.1.69
- Read each managed tunnel's local and peer IP from its actual network interface and send health pings through that interface.
- Probe IPsec using its configured inner addresses and source IP because these profiles assign addresses to loopback instead of creating a tunnel device.
- Show tunnel interface addresses and ping state in the Mesh map without assuming every link is a TUN device.

## 0.1.68
- Install and activate the VICI-capable `charon-systemd` daemon required by `swanctl`; stop the legacy starter unit when migrating.
- Fail with a direct VICI socket error instead of exposing `swanctl` usage output.

## 0.1.67
- Make managed HAProxy TCP forwards listen on `127.0.0.1` in addition to their selected address. IPv4 wildcard and loopback listeners already cover localhost.
- Reject ambiguous duplicate localhost ports when multiple managed rules would claim the same loopback port.
- Point the GitHub bootstrap installer at the canonical `main` branch.

## 0.1.66

- Include Backhaul TUN/IPX links in the forwarder when their peer address is known or can be supplied, and validate that the backend route uses the selected IPX interface.

## 0.1.65

- Prefer free L2TPv3 UDP ports outside each server's ephemeral range, and fall back to an unbound port when the OS reserves the entire usable range.

## 0.1.64

- Automatically allocate conflict-free L2TPv3 tunnel/session IDs and UDP ports after inspecting both servers; keep the chosen values while editing.
- Install the StrongSwan systemd daemon when neither supported service exists and start the unit actually installed on each server.

## 0.1.63

- Automatically generate and share a strong PSK for paired IPsec tunnels, derive default IKE identities from each peer's outer IP, and keep existing secrets when editing.

## 0.1.62

- Allow `AF_NETLINK` in the panel service sandbox so IP address and route inspection works inside systemd.

## 0.1.61

- Include the retrying `ip` JSON helper in delegated code so the central panel can read allocation snapshots from managed servers.

## 0.1.60

- Retry transient `ip` network-snapshot failures and include the command's stderr when the address or route dump still fails.

## 0.1.59

- Check the `main` branch for panel self-updates so published releases are visible to the central panel updater.

## 0.1.58

- Prepare the kernel modules used by WireGuard, TUN/OpenVPN, GRE, IPIP, GRETAP, Geneve, VXLAN, SIT, FoU, L2TPv3, and IPsec/ESP during installation and after reboot.
- Load each tunnel type's required modules before starting its native profile.

## 0.1.57

- Load required FoU/IP tunnel modules before starting native FoU profiles and configure them for automatic loading after reboot.
- Include the exact failing `ip` command in RTNETLINK errors to make tunnel startup failures diagnosable.

## 0.1.56

- Read live addresses from each tunnel interface on both endpoints, show the internal pair on the mesh, and ping the peer IP through that TUN interface.
- Stop treating Backhaul IPX outer addresses as tunnel health targets; probe IPX using the live TUN peer address instead.

## 0.1.55

- Show Backhaul TUN/IPX outer endpoint IPs on mesh links and probe the configured peer IP from the configured local source IP.
- Show inner TUN peer IPs and their measured ping on mesh links; make missing or incomplete address pairs explicit.

## 0.1.54

- Show the auto-assignment behavior in native tunnel forms and make allocator-owned interface and inner IP fields read-only where the central panel assigns them.
- Convert Unicode decimal digits to ASCII English digits in typed fields and visible UI text, including pasted content and dynamically rendered values.

## 0.1.53

- Allocate a random unused native tunnel interface and a conflict-free private /30 after checking addresses, routes, and managed tunnels on both selected servers.
- Route native tunnel create and edit through a coordinated two-server operation with rollback if either endpoint fails.
- Fix native GRE stop/update ordering so an existing interface is removed before the start-time collision check; verify cleanup before replacing a profile.
- Report the actual non-RFC1918 prefix in routing validation errors.

## 0.1.52

- Read native tunnel interface names from the native form so the Backhaul `eth0` field cannot be used for GRE/IPIP devices.
- Validate Backhaul IPX outer IPv4 addresses before submitting the tunnel and reject CIDR suffixes with a clear form error.
- Reject occupied native tunnel interface names, avoid Apport crash-report noise, and include the actual `ip`/`tc` error in the service journal.
- Make the panel update action always visible and have one click check GitHub before offering installation; simplify the Telegram update confirmation to one install action.

## 0.1.51

- Hide the panel public IP field unless the central panel server is a tunnel endpoint, and leave it blank until supplied.
- Keep Telegram server, tunnel, and resource status in native message widgets; log Telegram's reason when widget delivery falls back.

## 0.1.50

- Ignore stale TUN/TCP peer addresses in Backhaul IPX requests; IPX uses only the configured outer IP addresses.

## 0.1.49

- Include `github-update.py` in managed-server bootstrap bundles so slave installers receive every file referenced by the installer.

## 0.1.48

- Every installer run stops Backhaul services, removes previous installed Backhaul cores and manager entry points, installs the manifest-verified bundled core, and restarts previously active managed tunnels while preserving tunnel configs and state.
- First-time Telegram settings now create the missing bot configuration and a dedicated internal panel account automatically; saving valid bot credentials enables the bot service.
- GRE and other native network profiles start through a non-blocking systemd request and remain registered while network dependencies are still activating, instead of being rolled back by a 12-second wait timeout.
- A six-hour GitHub version checker reports new versions in the panel and Telegram; admins can review and confirm a background update from either interface.

## 0.1.47

- Bootstrap missing Backhaul manager state only when canonical managed configs/units are absent, then replace the mismatched core with the manifest-verified build using its exact current checksum as the guard.

## 0.1.46

- Repair legacy Backhaul manager states that lack a recorded core checksum by reconciling against the bundled manifest-verified core with an exact current-checksum guard.

## 0.1.45

- Repair managed Backhaul installations whose installed core checksum no longer matches manager state. The installer now replaces it only with the bundled, manifest-verified core and passes the exact current checksum as a guard; managed tunnels are preserved or the update fails safely.

## 0.1.44

- Fixed Backhaul repair on partially installed servers: when the verified Backhaul core exists but the manager command is missing, installation restores only the missing manager entry point and preserves the existing core, state, tunnel configs, and service units.

## 0.1.40

- هماهنگ‌کردن نقشهٔ «شبکه در یک نگاه» با نقشهٔ Mesh؛ استفاده از تصویرهای SVG سرورها، پس‌زمینه، مسیرهای رنگی و نشان وضعیت یکسان.
- نمایش نام، IP، تعداد تونل و آنلاین‌بودن هر سرور در نقشهٔ نمای کلی.

## 0.1.39

- Added a live Telegram server status widget with online state, tunnel count, installed version, service status, selected server details, and 15-second refresh.
- Renamed the Telegram home buttons to “وضعیت تونل‌ها” and “فورواردر”.

## 0.1.38

- Added Telegram live widgets for tunnel health and HAProxy forwarding rules, with periodic refresh and status summaries.
- Added admin-only HAProxy and TCP port-forward management in Telegram: guided create/edit, listener and backend ports, balancing method, PROXY protocol, health-check options, tunnel pool selection, weights, and primary/backup roles.
- Added confirmation before deleting a forwarding rule; enable/disable remains a confirmed action. All changes use the panel's validated forwarding API and are recorded in the operation audit.
- Added `/haproxy` and `/tunnel_list` bot commands and updated the documented Telegram controls.

## 0.1.37

- رفع خطای نحوی در اسکریپت پنل که ارسال فرم ورود را متوقف می‌کرد.
- فرم ورود در حالت خطای جاوااسکریپت هم گذرواژه را داخل نشانی مرورگر نمی‌فرستد.

## 0.1.36

- Fixed panel loading when legacy URL query parameters are present; credential query parameters are cleared by redirect.
- Redacted password, token, and secret query values from API access logs.

## 0.1.35

- Fixed the Telegram live resource widget so CPU, RAM, disk, and swap percentages use the correct metric keys instead of rendering as zero.

## 0.1.34

- منابع سرورها اکنون به شکل ویجت تعاملی و زنده داخل پیام خصوصی ربات تلگرام نمایش داده می‌شوند.
- CPU، RAM، دیسک، Swap و نرخ دانلود/آپلود در یک کارت جمع‌وجور برای هر سرور نمایش داده می‌شود؛ پیمایش بین سرورها، تازه‌سازی دستی و تازه‌سازی خودکار ۱۵ ثانیه‌ای اضافه شد.
- درخواست‌های ویجت به کاربران مجاز و چت خصوصی محدود شده‌اند و پاسخ خطا نیز در همان ویجت نمایش داده می‌شود.

## 0.1.33

- Corrected Python 3.14 HTTPS handler construction for the IPv4-only Telegram transport and verified bot startup behavior.

## 0.1.32

- Fixed slow Telegram bot responses on IPv4-only servers by forcing Telegram HTTPS connections to use IPv4 instead of waiting for unreachable IPv6 routes.
- Replaced the Telegram settings token suffix with a live service/bot readiness indicator and a short post-save status check that reports startup, ready, retrying, or stopped state.
- Added a secret-free bot health status file and exposed its freshness and systemd state through the restricted settings API.

## 0.1.31

- The Telegram bot now reads network snapshots from one authenticated panel endpoint and processes waiting updates before monitoring work, reducing command response delay.
- Added admin-only panel settings for replacing the Telegram bot token and editing numeric Telegram administrator IDs. Tokens are never returned to the browser; saving writes the protected server config and restarts the bot service.
- Extended the restricted privileged helper only for validated Telegram settings, with atomic config replacement and preserved viewer/panel credentials.

## 0.1.30

- Added a private Telegram management bot with server resources, tunnel status, confirmed two-sided operations, live diagnostics, and HAProxy controls.
- Added persistent outage/recovery and high-resource alerts, daily reports, viewer/admin roles, and operation audit records.
- Added a monitored tunnel snapshot API and reversible HAProxy rule enable/disable actions.
- Included the optional Telegram service in the installer.

## 0.1.29

- Connected Mesh cables underneath the server SVGs so transparent margins cannot leave detached endpoints.

## 0.1.28

- Tightened Mesh node hit areas, label spacing, and cable anchors around the SVG artwork.
- Backfilled GeoIP locations for existing servers so Iranian nodes use the Iran SVG.
- Persisted automatic/manual GeoIP choices and retried unresolved lookups in the background.

## 0.1.27

- Replaced Mesh server artwork with the supplied central, Iran, and abroad SVG designs.
- Added static SVG asset serving for the Mesh map.

## 0.1.26

- Switched GeoIP to ipwho.is and added ipapi.co as a fallback provider, so a rate limit or outage from one service does not immediately disable country detection.

## 0.1.25

- Reduced the Mesh server illustrations and their status indicators to half size while keeping server labels readable.
- Added automatic Iran / abroad classification using GeoIP when adding or editing managed servers; administrators can turn detection off and select the map location manually.
- GeoIP checks resolve hostnames to a public IP and cache country results for one hour. Failed lookups keep the selected location and show the reason.

## 0.1.24

- Uses the supplied HTML/CSS server structures and exact 3D transforms inside the SVG Mesh canvas, including the central server indicators and all regional tier details.
- Keeps the map connectors and node interactions in SVG while isolating the embedded artwork styles from the rest of the dashboard.

## 0.1.23

- Replaced hand-drawn server SVGs with the supplied HTML/CSS isometric tier designs for Iran, overseas, and central servers.

## 0.1.22

- Corrected the SVG LED matrix projection so it stays inside each server roof, tightened the tier spacing to match the supplied perspective, and moved node labels below the server artwork.

## 0.1.21

- Matched the central server icon to the supplied four-tier isometric design, with a roof LED matrix, cyan and amber indicators, and amber side bars.

## 0.1.20

- Matched the Iran and overseas server icons to the supplied isometric designs: compact three-tier Iran appliance and larger four-tier overseas rack, both with an 8×8 roof matrix and illuminated side details.

## 0.1.19

- Refined Mesh server icons: six-layer rack for overseas nodes, compact three-layer appliance for Iran, and anchored status indicators.

# Changelog

## 0.1.18

### Isometric Mesh server artwork

- Replaced flat Mesh server cards with custom isometric SVG server illustrations. The central panel uses a compute cube, servers in Iran use a compact three-layer appliance with a top indicator grid, and servers abroad use a taller rack.
- Added a persistent Iran / abroad location selector when adding or editing a managed server; the Mesh map uses this metadata to choose its illustration.
- Kept nodes selectable and draggable, retained tunnel labels and click-to-edit links, and recalculated link anchors for the illustrated node sizes.
- Moved the saved Mesh layout to a new version so the new artwork opens in a clean, readable arrangement while remaining manually movable.

## 0.1.17

### Explicit Backhaul IPX source address controls

- Added an opt-in source-address toggle for raw IPX tunnels.
- Added separate source IP fields for server A and server B; each side's expected peer source is paired automatically when building the opposite endpoint.
- Existing IPX tunnel edit forms translate the saved source settings into the new A/B fields.
- The source-address inputs remain limited to raw IPX, and enabling the feature requires at least one source IP.

## 0.1.16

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
