"""Supervise a single routed apply process and serialize it with panel reads."""
import multiprocessing
from functools import partial
import threading
import time
import uuid


class ApplyCancelled(Exception):
    pass


def _worker(send, cancel, apply, inventory, automatic):
    committed = False
    send_lock = threading.Lock()
    finished = threading.Event()

    def emit(kind, data):
        with send_lock:
            send.send((kind, data))

    def heartbeat():
        while not finished.wait(5):
            emit('heartbeat', int(time.time()))

    ticker = threading.Thread(target=heartbeat, daemon=True)
    ticker.start()

    def progress(phase):
        nonlocal committed
        # Stale profile removal is irreversible. Finish verification once it starts.
        if not committed and not phase.startswith('mesh.apply.phase.rollback:'):
            if cancel.is_set():
                raise ApplyCancelled('Mesh apply cancelled at a safe checkpoint.')
            if phase in ('mesh.apply.phase.cleanup_old','mesh.apply.phase.wireguard_commit_routes'):
                committed = True
        emit('phase', phase)

    try:
        result = apply(inventory, automatic, progress)
        emit('completed', result)
    except ApplyCancelled as error:
        emit('cancelled', str(error))
    except Exception as error:
        emit('failed', f'{type(error).__name__}: {error}'[:1200])
    finally:
        finished.set()
        ticker.join()
        send.close()


class MeshApplyJob:
    def __init__(self, lock, snapshot, apply, publish):
        self.lock = lock
        self.snapshot = snapshot
        self.apply = apply
        self.publish = publish
        self.condition = threading.Condition()
        self.context = multiprocessing.get_context('spawn')
        self.state = {'state': 'idle'}
        self.cancel_event = None
        self.history = {}

    def status(self, job_id=None):
        with self.condition:
            if job_id and self.state.get('id') != job_id:
                return dict(self.history.get(job_id, {'state': 'idle'}))
            return dict(self.state)

    def cancel(self, job_id):
        with self.condition:
            if self.state.get('id') != job_id or self.cancel_event is None:
                raise ValueError('No matching active Mesh apply.')
            self.cancel_event.set()
            self.state['cancel_requested'] = True
            return dict(self.state)

    def wait_idle(self, timeout):
        with self.condition:
            return self.condition.wait_for(lambda: self.cancel_event is None, timeout)

    def wait_result(self, job_id):
        with self.condition:
            self.condition.wait_for(lambda: job_id in self.history
                                    or self.state.get('id') != job_id)
            return self.status(job_id)

    def start(self, owner='admin', *, automatic=False, approval=None, background=False):
        with self.condition:
            while self.cancel_event is not None:
                if background:
                    raise ValueError('A Mesh apply is already running.')
                if not automatic:
                    if self.state['automatic']:
                        raise ValueError('A topology reconciliation is running.')
                    return dict(self.state)
                self.condition.wait()
            now = int(time.time())
            cancel = self.context.Event()
            self.cancel_event = cancel
            self.state = dict(id=uuid.uuid4().hex, owner=owner, automatic=automatic,
                              state='queued', phase='mesh.apply.phase.waiting_for_lock',
                              started_at=now, updated_at=now, heartbeat_at=now,
                              pid=None, cancel_requested=False, result=None, error=None)
            if not automatic or background:
                try:
                    threading.Thread(target=self._run, args=(cancel, automatic, approval), daemon=True).start()
                except Exception as exc:
                    self._finish('failed', str(exc))
                    raise
                return dict(self.state)
        return self._run(cancel, True)

    def _finish(self, state, value):
        with self.condition:
            now = int(time.time())
            self.state.update(state=state, completed_at=now, updated_at=now,
                              heartbeat_at=now, phase='mesh.apply.phase.' + state,
                              error=None if state == 'completed' else value,
                              result=value if state == 'completed' else None)
            self.history[self.state['id']] = dict(self.state)
            if len(self.history) > 8:
                del self.history[next(iter(self.history))]
            self.cancel_event = None
            self.condition.notify_all()
            return dict(self.state)

    def _run(self, cancel, automatic, approval=None):
        state, value = 'failed', 'Mesh worker exited without a result.'
        try:
            while not self.lock.acquire(timeout=1):
                with self.condition:
                    self.state['heartbeat_at'] = int(time.time())
                if cancel.is_set():
                    raise ApplyCancelled('Cancelled while waiting for the Mesh lock.')
            try:
                receive, send = self.context.Pipe(duplex=False)
                with receive, send:
                    process = self.context.Process(target=_worker, args=(
                        send, cancel, self.apply if approval is None else partial(self.apply,approval=approval), self.snapshot(), automatic))
                    process.start()
                    send.close()
                    try:
                        with self.condition:
                            self.state.update(pid=process.pid, state='running')
                        while True:
                            if receive.poll(1):
                                try:
                                    kind, data = receive.recv()
                                except EOFError:
                                    break
                                if kind == 'heartbeat':
                                    with self.condition:
                                        self.state['heartbeat_at'] = data
                                    continue
                                if kind != 'phase':
                                    state, value = kind, data
                                    break
                                with self.condition:
                                    self.state.update(phase=data, updated_at=int(time.time()))
                    finally:
                        process.join()
                        process.close()
                if state == 'completed':
                    self.publish(value)
            finally:
                self.lock.release()
        except ApplyCancelled as error:
            state, value = 'cancelled', str(error)
        except Exception as error:
            state, value = 'failed', str(error)[:1200]
        return self._finish(state, value)
