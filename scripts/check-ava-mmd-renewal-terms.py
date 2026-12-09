#!/usr/bin/env python3
"""Check MMD amount validation, calendar rules, units, and free prices offline."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))

from ava_mmd_renewal_terms import DAY_MS, GIB, MAX_SAFE, MAX_TOMAN, MmdError, terms, total_toman

NOW=1_900_000_000_000
defaults={'now_ms':NOW,'expiry_ms':NOW+DAY_MS,'quota_bytes':5*GIB}
def t(days,gb,**overrides):
    return terms(days,gb,**{**defaults,**overrides})

p=t(3,10)
assert p.expiry_after_ms==NOW+4*DAY_MS and p.quota_after_bytes==15*GIB
assert t(3,0,expiry_ms=NOW-1).expiry_after_ms==NOW+3*DAY_MS
assert t(3,0,expiry_ms=-2*DAY_MS).expiry_after_ms==-5*DAY_MS
assert t(3,0,quota_bytes=None).quota_after_bytes is None
assert t(0,2,expiry_ms=None).expiry_after_ms is None
assert total_toman(p,day_price=0,gb_price=1000)==10000
assert total_toman(p,day_price=0,gb_price=0)==0
assert total_toman(t(0,2),day_price=None,gb_price=50)==100

def reject(expected,fn):
    try:
        fn()
    except MmdError as error:
        assert error.status==expected
    else:
        raise AssertionError('unsafe terms accepted')

for invalid in ((0,0),(True,1),('5',0),(-1,1),(0,10001)):
    reject(400,lambda:t(*invalid))
for value in (0,None,MAX_SAFE):
    reject(409,lambda:t(1,0,expiry_ms=value))
    reject(409,lambda:t(0,1,quota_bytes=value))
reject(409,lambda:total_toman(p,day_price=None,gb_price=10))
reject(409,lambda:total_toman(p,day_price=MAX_TOMAN,gb_price=0))
print('MMD renewal terms: active, expired, first-use, unlimited, free tariffs and overflow passed')
