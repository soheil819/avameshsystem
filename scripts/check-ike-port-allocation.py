from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tunnelmgr'))
from ike_port_allocation import allocate_verified_port, plan_ike_port, PORT_FIRST, PORT_LAST

class IKEPortTests(unittest.TestCase):
    roles = {'a': 'client', 'b': 'server'}
    listeners = {'a': 45028, 'b': 45028}

    @staticmethod
    def deterministic(seq, n):
        assert len(seq) == n
        return seq

    def test_selects_first_shuffled_port_free_on_both(self):
        calls = []
        def check(host, ports):
            calls.append((host, ports))
            return set(ports) - ({PORT_FIRST+1} if host=='a' else {PORT_FIRST+2})
        x = plan_ike_port(self.roles, self.listeners, {PORT_FIRST}, check,
                         random_sample=self.deterministic)
        self.assertEqual(x.public_udp_port, PORT_FIRST+3)
        self.assertEqual(x.initiator_natt_port, 45028)
        self.assertEqual((x.initiator,x.responder),('a','b'))
        self.assertTrue(x.force_encap)
        self.assertEqual([x[0] for x in calls], ['b','a'])
        self.assertNotIn(500,calls[0][1])
        self.assertNotIn(4500,calls[0][1])

    def test_rejects_missing_endpoint_capability_and_untrusted_probe(self):
        with self.assertRaisesRegex(RuntimeError,'No verified'):
            plan_ike_port(self.roles, {'a':45028}, set(), lambda *_: [])
        with self.assertRaisesRegex(RuntimeError,'No free'):
            plan_ike_port(self.roles, self.listeners,
                         range(PORT_FIRST+2,PORT_LAST+1), lambda *_: [4500,65000],
                         random_sample=self.deterministic)

    def test_role_reversal_keeps_server_as_public_receiver(self):
        x = plan_ike_port({'a':'server','b':'client'}, {'a':45028,'b':45029},[],
                         lambda _,ports:ports,random_sample=self.deterministic)
        self.assertEqual((x.initiator,x.responder,x.initiator_natt_port),('b','a',45029))

    def test_handles_reservation_race_and_emits_correct_configs(self):
        calls = []
        def reserve(plan):
            calls.append(plan.public_udp_port)
            return "owner-lease" if len(calls)>1 else None
        plan, lease = allocate_verified_port(self.roles,self.listeners,[],lambda _,ports:ports,
                                             reserve,lambda p,l:True,lambda l:None,
                                             random_sample=self.deterministic)
        self.assertEqual(calls, [PORT_FIRST,PORT_FIRST+1])
        self.assertEqual(lease,"owner-lease")
        self.assertEqual(plan.swanctl_port_options(), {
            'a': {'encap':'yes','local_port':45028,'remote_port':PORT_FIRST+1},
            'b': {'encap':'yes'},
        })

    def test_verification_failure_releases_owned_lease(self):
        released = []
        with self.assertRaisesRegex(RuntimeError,'did not pass'):
            allocate_verified_port(self.roles,self.listeners,[],lambda _,ports:ports,
                                   lambda p:'owner-lease',lambda p,l:False,released.append,
                                   random_sample=self.deterministic)
        self.assertEqual(released, ['owner-lease'])

if __name__ == '__main__':
    unittest.main()
