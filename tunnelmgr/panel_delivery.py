"""Helpers for delivering public panel assets and live event frames.

The HTTP handler continues to choose which responses may be cached or compressed.
This module owns only encoding and revision caching, not HTTP/auth policy.
"""
import gzip
import hashlib
import json
import threading
from functools import lru_cache


class LatestEventFrame:
    def __init__(self,event):
        self.prefix=f'event: {event}\ndata: '.encode('ascii')
        self.revision=None
        self.payload=None
        self.lock=threading.Lock()

    def encode(self,revision,build):
        with self.lock:
            if self.revision==revision:return self.payload
            payload=self.prefix+json.dumps(build(),ensure_ascii=False,separators=(',',':')).encode()+b'\n\n'
            if self.revision is None or revision>self.revision:
                self.revision,self.payload=revision,payload
            return payload

def _accepts_static_gzip(value):
    """Honor an explicit gzip preference over wildcard encoding."""
    quality={}
    for entry in value.lower().split(','):
        coding, *parameters=entry.split(';')
        coding=coding.strip()
        if coding not in ('gzip','*'):continue
        weight=1.0
        for parameter in parameters:
            name, sep, raw=parameter.strip().partition('=')
            if name.strip()!='q':continue
            try:weight=float(raw.strip()) if sep else 0
            except ValueError:weight=0
        quality[coding]=max(quality.get(coding,0),weight if 0<=weight<=1 else 0)
    return quality.get('gzip',quality.get('*',0))>0

@lru_cache(maxsize=24)
def _static_variants(body):
    etag='W/"'+hashlib.sha256(body).hexdigest()+'"'
    packed=gzip.compress(body,compresslevel=5,mtime=0)
    return etag,packed if len(packed)<len(body) else None
