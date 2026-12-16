"""Encrypted server-side storage used by the panel assistant."""
import os
from pathlib import Path
import stat
import tempfile


class CredentialStore:
    """Separate from installed code and SQLite backups; never stores plaintext."""
    def __init__(self, state_dir, name):
        self.root = Path(state_dir) / name
        self.blob = self.root / "credential.enc"
        self.wrapping_key = self.root / "wrapping.key"

    def _directory(self, create=False):
        if create:
            try:
                self.root.mkdir(mode=0o700)
            except FileExistsError:
                pass
            else:
                self._sync_dir(self.root.parent)
        info = self.root.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise OSError("Unsafe credential directory")

    def _read(self, path, limit):
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            info = os.fstat(stream.fileno())
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                    or stat.S_IMODE(info.st_mode) != 0o600 or not 0 < info.st_size <= limit):
                raise OSError("Unsafe credential file")
            data = stream.read(limit + 1)
            if not 0 < len(data) <= limit:
                raise OSError("Invalid credential file")
            return data

    @staticmethod
    def _sync_dir(path):
        fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    def _write(self, path, data, *, replace):
        fd, name = tempfile.mkstemp(prefix=".new-", dir=self.root)
        temp = Path(name)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            if replace:
                os.replace(temp, path)
            else:
                os.link(temp, path, follow_symlinks=False)
            self._sync_dir(self.root)
        finally:
            temp.unlink(missing_ok=True)

    def wrapping_cipher(self, create=False):
        from cryptography.fernet import Fernet
        try:
            key = self._read(self.wrapping_key, 64)
        except FileNotFoundError:
            if not create:
                raise
            # Never create a new wrapping key over an existing credential.
            try:
                self.blob.lstat()
            except FileNotFoundError:
                pass
            else:
                raise OSError("Credential needs its original wrapping key") from None
            try:
                self._write(self.wrapping_key, Fernet.generate_key(), replace=False)
            except FileExistsError:
                pass
            key = self._read(self.wrapping_key, 64)
        return Fernet(key)
