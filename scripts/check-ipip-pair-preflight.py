#!/usr/bin/env python3
"""Duplicate managed IPIP addresses must fail before an endpoint is staged."""
import pathlib, sys, unittest
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl as t

class IPIPPreflight(unittest.TestCase):
    def setUp(self):
        self.request=dict(id='mainfinline1', transport='ipip', server_a='local',server_b='fin',
            config_a=dict(id='mainfinline1',transport='ipip',outer_local='192.0.2.1',outer_peer='192.0.2.2'),
            config_b=dict(id='mainfinline1',transport='ipip',outer_local='192.0.2.2',outer_peer='192.0.2.1'))

    def test_duplicate_on_either_side_causes_zero_writes(self):
        for sid in ('local','fin'):
            cfg=self.request['config_a' if sid=='local' else 'config_b']
            occupied=dict(id='maingerline',metadata={**cfg,'transport':'ipip'})
            def snapshot(which,*args,**kwargs):
                return dict(items=[occupied] if which==sid else [],network_profiles=[])
            with self.subTest(sid=sid),patch.object(t,'server_rows',return_value=[{'id':'fin'}]), \
                 patch.object(t,'allocation_snapshot',side_effect=snapshot), \
                 patch.object(t,'allocate_pair_resources') as allocate,patch.object(t,'create_native') as create, \
                 patch.object(t,'server_remote') as remote:
                with self.assertRaisesRegex(ValueError,'already used by maingerline'):
                    t.create_native_pair(self.request)
                allocate.assert_not_called()
                create.assert_not_called()
                remote.assert_not_called()

    def test_edit_of_same_id_and_unrelated_tunnels_are_not_conflicts(self):
        c=self.request['config_a']
        t.reject_duplicate_ipip_pair('mainfinline1', [('local',c)], {
            'local':{'items':[dict(id='mainfinline1',metadata=c),dict(id='gre',metadata={**c,'transport':'gre'}),
                              dict(id='other',metadata={**c,'outer_peer':'192.0.2.3'})]}})

if __name__=='__main__':unittest.main()
