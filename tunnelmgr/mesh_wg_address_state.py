"""Private, durable address reservations for a WireGuard Mesh controller.

This is an address journal, not a Linux route journal. A caller must verify
all nodes and routes separately before commit or after rollback.
"""
from contextlib import contextmanager
import fcntl
import json
import os
import secrets
import stat

from mesh_wg_addresses import allocate_mesh_addresses

_NAME = "mesh-wireguard-addresses.json"
_LIMIT = 8 * 1024 * 1024


def _validate_book(book, nodes, pool):
    if (not isinstance(book,dict) or not isinstance(nodes,list)
            or not all(isinstance(node,str) and node in book for node in nodes)
            or allocate_mesh_addresses(nodes,pool,book)!=book):
        raise ValueError("Invalid Mesh address state")


def _validate(state):
    if (not isinstance(state,dict)
            or set(state)!={"revision","pool","book","active","pending"}
            or type(state["revision"]) is not int or state["revision"]<1):
        raise ValueError("Invalid Mesh address journal")
    pool=state["pool"]
    _validate_book(state["book"],state["active"],pool)
    pending=state["pending"]
    if pending is None:
        return
    if not isinstance(pending,dict) or set(pending)!={"book","active"}:
        raise ValueError("Invalid pending Mesh addresses")
    _validate_book(pending["book"],pending["active"],pool)
    if any(pending["book"].get(node)!=address for node,address in state["book"].items()):
        raise ValueError("A pending change attempted to reassign a Mesh address")


def _private_file(fd):
    entry=os.fstat(fd)
    if (not stat.S_ISREG(entry.st_mode) or entry.st_uid!=os.geteuid()
            or entry.st_mode & 0o077 or entry.st_nlink!=1):
        raise ValueError("Mesh address journal file is not private")


class MeshAddressJournal:
    def __init__(self,directory):
        self.directory=directory

    @contextmanager
    def _locked(self):
        dirfd=os.open(self.directory,os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            entry=os.fstat(dirfd)
            if entry.st_uid!=os.geteuid() or entry.st_mode & 0o077:
                raise ValueError("Mesh address journal directory is not private")
            fd=os.open(_NAME+".lock",os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK,
                       0o600,dir_fd=dirfd)
            try:
                _private_file(fd)
                fcntl.flock(fd,fcntl.LOCK_EX)
                yield dirfd
            finally:
                os.close(fd)
        finally:
            os.close(dirfd)

    @staticmethod
    def _load(dirfd):
        try:
            fd=os.open(_NAME,os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,dir_fd=dirfd)
        except FileNotFoundError:
            return None
        with os.fdopen(fd,"rb") as stream:
            _private_file(stream.fileno())
            raw=stream.read(_LIMIT+1)
        if len(raw)>_LIMIT:
            raise ValueError("Mesh address journal is oversized")
        state=json.loads(raw)
        _validate(state)
        return state

    @staticmethod
    def _save(dirfd,state):
        _validate(state)
        raw=json.dumps(state,sort_keys=True,separators=(",",":")).encode()
        if len(raw)>_LIMIT:
            raise ValueError("Mesh address journal is oversized")
        temp=_NAME+"."+secrets.token_hex(8)
        fd=os.open(temp,os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,0o600,dir_fd=dirfd)
        try:
            with os.fdopen(fd,"wb") as stream:
                stream.write(raw)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp,_NAME,src_dir_fd=dirfd,dst_dir_fd=dirfd)
            os.fsync(dirfd)
        finally:
            try:os.unlink(temp,dir_fd=dirfd)
            except FileNotFoundError:pass

    def read(self):
        with self._locked() as dirfd:
            return self._load(dirfd)

    def seed(self,pool,verified_book,active):
        """Import exact live bindings; do not infer missing existing IPs."""
        with self._locked() as dirfd:
            if self._load(dirfd) is not None:
                raise ValueError("Mesh address journal is already seeded")
            state=dict(revision=1,pool=pool,book=dict(verified_book),
                       active=sorted(active),pending=None)
            self._save(dirfd,state)
            return state

    def prepare(self,expected_revision,nodes):
        """Persist a candidate before any node is modified. Recover pending first."""
        with self._locked() as dirfd:
            state=self._load(dirfd)
            if state is None or state["revision"]!=expected_revision:
                raise ValueError("Mesh address revision changed or is not seeded")
            if state["pending"] is not None:
                raise ValueError("Recover the pending Mesh generation before reconciling")
            active=sorted(nodes)
            candidate=allocate_mesh_addresses(active,state["pool"],state["book"])
            state["revision"]+=1
            state["pending"]=dict(book=candidate,active=active)
            self._save(dirfd,state)
            return state

    def finish(self,expected_revision,observed_addresses,*,commit):
        """Commit exact verified new addresses, or confirm exact rollback."""
        if type(commit) is not bool:
            raise ValueError("Specify either commit or rollback")
        with self._locked() as dirfd:
            state=self._load(dirfd)
            if state is None or state["revision"]!=expected_revision or state["pending"] is None:
                raise ValueError("The pending Mesh revision changed")
            pending=state["pending"]
            target=pending if commit else state
            if observed_addresses!={node:target["book"][node] for node in target["active"]}:
                raise ValueError("Observed Mesh addresses do not match the requested final state")
            # A candidate address could have briefly served traffic before
            # rollback, so reserve it for its original node either way.
            state["book"]=pending["book"]
            if commit:
                state["active"]=pending["active"]
            state["pending"]=None
            state["revision"]+=1
            self._save(dirfd,state)
            return state
