"""Fail-closed adapter for manual MMD renewal reconciliation.

MMD's documented bulk endpoint accepts one operation and can charge a separate
provider reseller wallet; its client edit replaces a full client/memberships and
has no revision precondition. Do not send either from the Ava payment flow.
Matching current values are evidence for an operator, not proof Ava applied a
renewal; this adapter never sends a write or reports applied.
"""
from dataclasses import dataclass
from urllib.parse import quote

from ava_mmd import MmdError
from ava_mmd_provider import MmdProvider, _cookie
from ava_mmd_renewal_terms import MAX_SAFE, RenewalTerms


@dataclass(frozen=True)
class ApplyResult:
    status: str
    reason: str


def _in_range(value, minimum=0):
    return type(value) is int and minimum <= value <= MAX_SAFE


def _scoped_lookup(config, name):
    return (
        MmdProvider._billing_client_page(config, name),
        MmdProvider._api(config, 'getClientTraffics/' + quote(name, safe='')),
    )


def apply(settings, scoped_cookie, expected_identity, plan, *, lookup=None):
    """Review MMD state through an authorized scope without trying a mutation.

    The caller must supply a credential already bound to the reviewer's MMD
    identity, with the central credential allowed only for a house account
    (owner_id == 0). expected_identity keys: account_id, owner_id, name, source,
    traffic_id. Do not report the returned reason as successful fulfillment.
    """
    if not isinstance(plan, RenewalTerms):
        return ApplyResult('unsupported', 'برنامهٔ تمدید MMD معتبر نیست.')
    try:
        account_id = expected_identity['account_id']
        owner_id = expected_identity['owner_id']
        name = expected_identity['name']
        source = expected_identity['source']
        traffic_id = expected_identity['traffic_id']
        session = _cookie(scoped_cookie)
        # Compare normalized cookies so an optional "vpn-ui=" prefix cannot
        # bypass the rule against using the central session for a reseller.
        if owner_id != 0 and session == _cookie(settings['session']):
            raise ValueError()
        if (not _in_range(account_id, 1) or not _in_range(owner_id)
                or not _in_range(traffic_id, 1) or not isinstance(name, str)
                or not 1 <= len(name) <= 255 or not isinstance(source, str)
                or not source):
            raise ValueError()
        scoped = dict(settings, session=session)
    except (KeyError, TypeError, ValueError, MmdError):
        return ApplyResult('review', 'هویت حساب یا دسترسی مدیر MMD قابل تأیید نیست.')
    try:
        rows, traffic = (lookup or _scoped_lookup)(scoped, name)
        matches = [row for row in rows if isinstance(row, dict)
                   and isinstance(row.get('email'), str)
                   and row['email'].casefold() == name.casefold()]
        if len(matches) != 1 or not isinstance(traffic, dict):
            raise ValueError()
        account = matches[0]
        if (account.get('email') != name or account.get('subId') != source
                or not _in_range(account.get('id'), 1) or account['id'] != account_id
                or not _in_range(account.get('ownedByReseller'))
                or account['ownedByReseller'] != owner_id
                or not _in_range(traffic.get('id'), 1) or traffic['id'] != traffic_id
                or traffic.get('email') != name or traffic.get('subId') != source):
            raise ValueError()
        expiry, quota = traffic.get('expiryTime'), traffic.get('total')
        if (not _in_range(expiry, -MAX_SAFE) or not _in_range(quota)
                or not _in_range(account.get('expiryTime'), -MAX_SAFE)
                or not _in_range(account.get('totalGB'))
                or account['expiryTime'] != expiry or account['totalGB'] != quota):
            raise ValueError()
    except (MmdError, OSError, TypeError, ValueError):
        return ApplyResult('review', 'مالکیت یا مقادیر فعلی حساب MMD قابل تأیید نیست.')
    old = ((not plan.days or expiry == plan.expiry_before_ms)
           and (not plan.gb or quota == plan.quota_before_bytes))
    target = ((not plan.days or expiry == plan.expiry_after_ms)
              and (not plan.gb or quota == plan.quota_after_bytes))
    if target and not old:
        return ApplyResult('review', 'مقادیر درخواستی در MMD دیده شد؛ منشأ تغییر و پرداخت را دستی تطبیق دهید.')
    if not old:
        return ApplyResult('review', 'مقادیر حساب MMD پس از صدور فاکتور تغییر کرده‌اند؛ تطبیق دستی لازم است.')
    return ApplyResult('unsupported', 'تمدید خودکار امن در API فعلی MMD ممکن نیست؛ تمدید و تطبیق پرداخت را در پنل MMD دستی انجام دهید.')
