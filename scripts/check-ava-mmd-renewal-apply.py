"""Synthetic check that the renewal adapter never guesses or writes."""
import pathlib
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'tunnelmgr'))
from ava_mmd import MmdError
from ava_mmd_renewal_apply import apply
from ava_mmd_renewal_terms import DAY_MS, GIB, terms


class RenewalTest(unittest.TestCase):
    def setUp(self):
        self.identity = dict(account_id=731, owner_id=4, traffic_id=884,
                             name='sample@example.net', source='A' * 40)
        self.plan = terms(2, 1, expiry_ms=10 * DAY_MS, quota_bytes=3 * GIB, now_ms=DAY_MS)
        self.settings = {'session': 'C' * 32}
        self.account = {'id': 731, 'ownedByReseller': 4, 'email': self.identity['name'],
                        'subId': self.identity['source'], 'totalGB': 3 * GIB, 'expiryTime': 10 * DAY_MS}
        self.traffic = {'id': 884, 'email': self.account['email'], 'subId': self.account['subId'],
                        'total': 3 * GIB, 'expiryTime': 10 * DAY_MS}

    def result(self, **kw):
        return apply(self.settings, 'S' * 32, self.identity, self.plan,
                     lookup=kw.get('lookup', lambda config, name: ([self.account], self.traffic)))

    def test_scoped_verify_read_only(self):
        with patch('ava_mmd_renewal_apply.MmdProvider._billing_client_page', return_value=[self.account]) as page, \
             patch('ava_mmd_renewal_apply.MmdProvider._api', return_value=self.traffic) as api:
            result = apply(self.settings, 'vpn-ui=' + 'S' * 32, self.identity, self.plan)
            self.assertEqual('unsupported', result.status)
            page.assert_called_once_with({'session': 'S' * 32}, self.identity['name'])
            api.assert_called_once_with({'session': 'S' * 32}, 'getClientTraffics/sample%40example.net')
        self.assertEqual(self.settings, {'session': 'C' * 32})

    def test_central_credential_rejected_for_reseller_before_lookup(self):
        def never(*args):
            self.fail('unexpected access with unscoped cookie')
        result = apply(self.settings, 'vpn-ui=' + 'C' * 32, self.identity, self.plan, lookup=never)
        self.assertEqual('review', result.status)

    def test_exact_target_is_not_proof_of_fulfillment(self):
        self.account['totalGB'] = self.traffic['total'] = self.plan.quota_after_bytes
        self.account['expiryTime'] = self.traffic['expiryTime'] = self.plan.expiry_after_ms
        self.assertEqual('review', self.result().status)
        self.assertIn('منشأ', self.result().reason)

    def test_partial_change_requires_manual_review(self):
        self.account['totalGB'] = self.traffic['total'] = self.plan.quota_after_bytes
        self.assertEqual('review', self.result().status)
        self.assertIn('تغییر', self.result().reason)

    def test_owner_identity_and_projection_drift(self):
        for row, key, wrong in ((self.account, 'ownedByReseller', 5), (self.account, 'id', 800),
                                (self.traffic, 'id', 885), (self.traffic, 'subId', 'B' * 40),
                                (self.traffic, 'total', 0), (self.account, 'expiryTime', True)):
            with self.subTest(key=key):
                old = row[key]
                row[key] = wrong
                self.assertEqual('review', self.result().status)
                row[key] = old

    def test_ambiguous_scoped_page_fails_closed(self):
        self.assertEqual('review', self.result(lookup=lambda *args: (
            [self.account, dict(self.account, email=self.account['email'].upper())],
            self.traffic)).status)

    def test_upstream_error_is_not_exposed_and_does_not_retry(self):
        calls = []
        def broken(*args):
            calls.append(1)
            raise MmdError(502, 'confidential upstream body')
        result = self.result(lookup=broken)
        self.assertEqual([1], calls)
        self.assertEqual('review', result.status)
        self.assertNotIn('confidential', result.reason)


if __name__ == '__main__':
    unittest.main()
