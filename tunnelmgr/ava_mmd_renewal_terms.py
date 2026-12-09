"""Pure MMD renewal math. No remote writes or payment side effects."""
from dataclasses import dataclass

from ava_mmd import MmdError

DAY_MS = 86_400_000
GIB = 1 << 30
MAX_SAFE = (1 << 53) - 1
MAX_TOMAN = 10**12


def _integer(value, low, high):
    return type(value) is int and low <= value <= high


@dataclass(frozen=True)
class RenewalTerms:
    days: int
    gb: int
    expiry_before_ms: int | None
    expiry_after_ms: int | None
    quota_before_bytes: int | None
    quota_after_bytes: int | None


def terms(days, gb, *, expiry_ms, quota_bytes, now_ms):
    if not (_integer(days, 0, 366) and _integer(gb, 0, 10000) and (days or gb)):
        raise MmdError(400, 'تعداد روز یا حجم تمدید معتبر نیست.')
    if not _integer(now_ms, 1, MAX_SAFE):
        raise MmdError(503, 'زمان سرور معتبر نیست.')
    new_expiry = new_quota = None
    if days:
        if not _integer(expiry_ms, -MAX_SAFE, MAX_SAFE) or expiry_ms == 0:
            raise MmdError(409, 'زمان نامحدود یا نامشخص قابل تمدید نیست.')
        # Negative expiry is a duration that starts on first use; keep it relative.
        new_expiry = expiry_ms - days * DAY_MS if expiry_ms < 0 else max(now_ms, expiry_ms) + days * DAY_MS
        if not _integer(new_expiry, -MAX_SAFE, MAX_SAFE):
            raise MmdError(409, 'تاریخ جدید خارج از محدوده است.')
    if gb:
        if not _integer(quota_bytes, 1, MAX_SAFE - gb * GIB):
            raise MmdError(409, 'حجم نامحدود یا نامشخص قابل افزایش نیست.')
        new_quota = quota_bytes + gb * GIB
    return RenewalTerms(days, gb, expiry_ms if days else None, new_expiry,
                        quota_bytes if gb else None, new_quota)


def total_toman(plan, *, day_price, gb_price):
    for amount, rate in ((plan.days, day_price), (plan.gb, gb_price)):
        if amount and not _integer(rate, 0, MAX_TOMAN):
            raise MmdError(409, 'تعرفهٔ این مورد هنوز تنظیم نشده یا معتبر نیست.')
    total = plan.days * (day_price if plan.days else 0) + plan.gb * (gb_price if plan.gb else 0)
    if not _integer(total, 0, MAX_TOMAN):
        raise MmdError(409, 'مبلغ فاکتور خارج از محدوده است.')
    return total
