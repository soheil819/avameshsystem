import type { TunnelRecord } from './forward-model';

type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type TunnelState = { tunnels: TunnelRecord[] };
type SpeedtestResult = { state?: string; error?: string; a_to_b_mbps?: number; b_to_a_mbps?: number };

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function uniqueEndpoints(tunnels: TunnelRecord[], id: string): TunnelRecord[] {
  return [...new Map(tunnels.filter((tunnel) => tunnel.id === id).map((tunnel) => [String(tunnel.server_id || 'local'), tunnel])).values()];
}

export function createTunnelActions(
  api: ApiClient,
  state: TunnelState,
  openTunnelEdit: (id: string, source: string, target: string) => Promise<void>,
  refreshAll: () => Promise<void>,
): { runTunnelSpeedtest: (id: string, serverA: string, serverB: string) => Promise<SpeedtestResult> } {
  async function operate(event: Event): Promise<void> {
    const target = event.target instanceof Element ? event.target : null;
    const select = target?.closest<HTMLSelectElement>('[data-tunnel]');
    if (!select || !select.value) return;
    const id = select.dataset.tunnel || '';
    const operation = select.value;
    select.value = '';
    const endpoints = state.tunnels.filter((tunnel) => tunnel.id === id);
    if (operation === 'edit') {
      const ids = [...new Set(endpoints.map((tunnel) => String(tunnel.server_id || 'local')))];
      if (ids.length !== 2) { window.alert('برای ویرایش باید تنظیمات هر دو سمت تونل در دسترس باشد.'); return; }
      await openTunnelEdit(id, ids[0], ids[1]);
      return;
    }
    if (operation === 'logs') {
      const reports = await Promise.allSettled(endpoints.map(async (tunnel) => {
        const serverId = String(tunnel.server_id || 'local');
        const path = serverId === 'local'
          ? `/api/v1/tunnels/${encodeURIComponent(id)}/logs`
          : `/api/v1/servers/${encodeURIComponent(serverId)}/tunnels/${encodeURIComponent(id)}/logs`;
        const result = await api(path) as { logs?: string };
        return `${serverId}\n${result.logs || '(بدون گزارش)'}\n`;
      }));
      const text = reports.map((result, index) => result.status === 'fulfilled' ? result.value : `${String(endpoints[index]?.server_id || 'local')}\n${messageFrom(result.reason)}`).join('\n');
      window.alert(text.slice(-24000) || 'گزارشی برای این تونل موجود نیست.');
      return;
    }
    if (operation === 'delete' && !window.confirm(`هر دو سر تونل ${id} حذف شوند؟`)) return;
    select.disabled = true;
    const errors: string[] = [];
    if (operation === 'restart') {
      try {
        await api(`/api/v1/tunnels/${encodeURIComponent(id)}/restart`, {
          method: 'POST',
          body: JSON.stringify({ servers: [...new Set(endpoints.map((tunnel) => String(tunnel.server_id || 'local')))] }),
        });
      } catch (error) { errors.push(messageFrom(error) || 'خطا'); }
    } else {
      const results = await Promise.allSettled(endpoints.map(async (tunnel) => {
        const serverId = String(tunnel.server_id || 'local');
        const url = serverId === 'local'
          ? `/api/v1/tunnels/${encodeURIComponent(id)}/${operation}`
          : `/api/v1/servers/${encodeURIComponent(serverId)}/tunnels/${encodeURIComponent(id)}/${operation}`;
        await api(url, { method: 'POST', body: '{}' });
      }));
      errors.push(...results.filter((result): result is PromiseRejectedResult => result.status === 'rejected').map((result) => messageFrom(result.reason) || 'خطا'));
    }
    if (errors.length) window.alert(`عملیات ناموفق بود: ${errors.join('؛ ')}`);
    select.disabled = false;
    await refreshAll();
  }

  async function runSpeedtest(id: string, serverA: string, serverB: string): Promise<SpeedtestResult> {
    try {
      return await api(`/api/v1/tunnels/${encodeURIComponent(id)}/speedtest`, {
        method: 'POST', body: JSON.stringify({ id, server_a: serverA, server_b: serverB }),
      }) as SpeedtestResult;
    } catch (error) { return { state: 'error', error: messageFrom(error) }; }
  }

  for (const selector of ['#tunnelCards', '#tunnelRows', '#meshInspector']) {
    document.querySelector<HTMLElement>(selector)?.addEventListener('change', (event) => { void operate(event); });
  }
  document.querySelector<HTMLElement>('#tunnelRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLButtonElement>('[data-tunnel-speedtest]');
    if (!button) return;
    const id = button.dataset.tunnelSpeedtest || '';
    const endpoints = uniqueEndpoints(state.tunnels, id);
    if (endpoints.length !== 2) { window.alert('برای تست سرعت باید هر دو سمت تونل در پنل در دسترس باشند.'); return; }
    button.disabled = true;
    button.textContent = 'در حال تست…';
    try {
      const result = await runSpeedtest(id, String(endpoints[0].server_id || 'local'), String(endpoints[1].server_id || 'local'));
      await refreshAll();
      if (result.state === 'error') window.alert(`تست سرعت انجام نشد: ${result.error || 'خطای نامشخص'}`);
      else if (result.state === 'unsupported') window.alert('این نوع تونل IP داخلی قابل آزمون ندارد.');
    } catch (error) { window.alert(`تست سرعت انجام نشد: ${messageFrom(error)}`); }
    finally { if (button.isConnected) { button.disabled = false; button.textContent = 'تست دستی'; } }
  });

  return { runTunnelSpeedtest: runSpeedtest };
}
