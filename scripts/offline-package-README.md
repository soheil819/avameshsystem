# AvaMesh offline install & update (Ubuntu amd64)

This package uses the independent offline installer. Before extracting, verify the SHA-256 and the official detached ZIP signature against an independently trusted AvaMesh release public key. A CI artifact without the official signature is a test candidate, not an official release.

Use only the exact Ubuntu version and architecture in the filename. On the server, unzip into a new directory, then run:

    sudo sh run.sh check
    sudo sh run.sh install    # fresh host
    sudo sh run.sh update     # existing host
    sudo sh run.sh            # auto-detect

The bundle contains the application, native bundled components, pinned Xray binary, and local partial mirror with the original Canonical-signed InRelease and exact Packages indexes; package bytes are verified by APT against those authenticated indexes. The system's normal APT sources are not changed. For upgrades, retain a separate recovery console and backup. Existing application backup and rollback checks remain in use; OS package changes are not a full OS rollback. The launcher refuses mismatched Ubuntu versions, architectures, and downgrades. Very old versions requiring a separate updater bootstrap are not supported. Use a standard Ubuntu server with systemd and supported kernel features.

Fresh install and updates need no external package fetches. External features (such as issuance of a Let's Encrypt certificate) still require connectivity. The fresh installer creates a local admin account and defaults to HTTPS.

## فارسی
بعد از انتقال و تأیید هش مستقل، ZIP را در پوشه‌ای جدا استخراج کنید. اول `sudo sh run.sh check`، بعد `sudo sh run.sh` (تشخیص خودکار نصب جدید یا آپدیت). در صورت نیاز `sudo sh run.sh install` یا `sudo sh run.sh update`. نسخهٔ اوبونتو و معماری باید دقیقاً با نام فایل یکی باشند. قبل از آپدیت سرویس عملیاتی نسخه پشتیبان و کنسول مستقل داشته باشید. قبل از نصب عملیاتی، امضای جداگانهٔ رسمی ZIP و هش را تأیید کنید.
