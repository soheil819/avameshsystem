import { ApiNetworkError } from '../shared/api';
import type { RoutedMeshStatus } from './mesh-status';

type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

type MeshMaintenanceDependencies = {
  api: ApiClient;
  getRole: () => string;
  refreshStatus: (status?: RoutedMeshStatus) => Promise<void>;
  t: (key: string, values?: Record<string, string | number>) => string;
};

export function createMeshMaintenance({ api, getRole, refreshStatus, t }: MeshMaintenanceDependencies) {
  const applyButton = document.querySelector<HTMLButtonElement>('#meshRoutedApply');
  const deleteButton = document.querySelector<HTMLButtonElement>('#meshRoutedDelete');
  const planButton = document.querySelector<HTMLButtonElement>('#meshRoutedPlan');
  const statusButton = document.querySelector<HTMLButtonElement>('#meshRoutedStatus');
  const output = document.querySelector<HTMLElement>('#meshRoutedPlanResult');
  const jobButton = document.querySelector<HTMLButtonElement>('#meshApplyJob');
  let deleting = false;

  jobButton?.addEventListener('click', async () => {
    if (!output || getRole() !== 'admin') return;
    try {
      const job = await api('/api/v1/mesh/routed-apply-status');
      if (!['queued', 'running'].includes(job.state)) {
        output.textContent = job.error || (job.state === 'completed' ? 'آخرین عملیات Mesh تکمیل شد.' : 'عملیات فعالی وجود ندارد.');
        return;
      }
      const detail = [job.owner, phaseLabel(job.phase), job.pid && 'PID ' + job.pid].filter(Boolean).join(' · ');
      output.textContent = detail;
      if (!job.cancel_requested && window.confirm(detail + '\nلغو این عملیات در اولین نقطهٔ امن درخواست شود؟')) {
        await api('/api/v1/mesh/routed-apply-cancel', { method: 'POST', body: JSON.stringify({id: job.id}) });
        output.textContent = 'درخواست لغو ثبت شد. مرحلهٔ جاری یا بازگردانی تغییرات ممکن است زمان ببرد.';
      }
    } catch (error) {
      output.textContent = error instanceof Error ? error.message : String(error);
    }
  });

  function phaseLabel(phase: string): string {
    const [key, ...values] = phase.split(':');
    if (key === 'mesh.apply.phase.activate_ipsec_link') {
      return t(key, { server: values[0] || '', link: values.slice(1).join(':') });
    }
    if (key === 'mesh.plan.phase.read_profile' || key === 'mesh.status.phase.read_profile' || key === 'mesh.delete.phase.delete_profile') {
      return t(key, { server: values[0] || '', profile: values.slice(1).join(':') });
    }
    const server = values.join(':');
    return t(key, server ? { server } : undefined);
  }

  function syncRole(): void {
    const canManage = getRole() === 'admin';
    if (jobButton) jobButton.hidden = !canManage;
    if (applyButton) applyButton.hidden = !canManage;
    if (deleteButton) deleteButton.hidden = !canManage;
  }

  applyButton?.addEventListener('click', async () => {
    if (getRole() !== 'admin' || !output || !applyButton) return;
    if (!window.confirm(
      'اعمال Mesh روی همهٔ سرورهای ثبت‌شده پروفایل IPsec و BGP را به‌روزرسانی می‌کند و ممکن است مسیرهای فعلی لحظه‌ای جابه‌جا شوند. ادامه بدهم؟',
    )) return;

    const controls = [applyButton, deleteButton, planButton].filter(
      (button): button is HTMLButtonElement => Boolean(button),
    );
    controls.forEach((button) => { button.disabled = true; });
    output.className = 'mesh-routed-result';
    output.textContent = t('mesh.apply.started');
    try {
      const started = await api('/api/v1/mesh/routed-apply', { method: 'POST', body: '{}' });
      let failures = 0;
      while (true) {
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        try {
          const operation = await api('/api/v1/mesh/routed-apply-status', {
            method: 'POST', body: JSON.stringify({id: started.id}),
          }) as { state: string; phase?: string; result?: { nodes?: number; links?: number; status?: RoutedMeshStatus; cleanup_warnings?: unknown[] }; error?: string };
          failures = 0;
          if (operation.state === 'completed') {
            const result = operation.result || {};
            const cleanupWarningCount = result.cleanup_warnings?.length || 0;
            await refreshStatus(result.status);
            const verified = result.status?.applied === true;
            const summary = document.createElement('p');
            summary.textContent = `Mesh روی ${result.nodes || 0} سرور و ${result.links || 0} لینک اعمال شد${verified && cleanupWarningCount === 0 ? '؛ تأیید نهایی موفق بود' : `؛ وضعیت کامل تأیید نشد${cleanupWarningCount ? ` و ${cleanupWarningCount} مورد پاک‌سازی باقی مانده` : ''}`}.`;
            if (verified && cleanupWarningCount === 0) {
              output.prepend(summary);
            } else {
              output.className = 'mesh-routed-result is-incomplete';
              output.prepend(summary);
            }
            break;
          }
          if (['failed', 'cancelled'].includes(operation.state)) throw new Error(operation.error || 'اعمال Mesh ناموفق بود.');
          if (operation.state === 'idle') {
            throw new Error(t('mesh.apply.lost'));
          }
          output.textContent = t('mesh.apply.progress', {
            phase: operation.phase ? phaseLabel(operation.phase) : phaseLabel('mesh.apply.phase.starting'),
          });
        } catch (error) {
          if (!(error instanceof ApiNetworkError)) throw error;
          failures += 1;
          if (failures >= 12) throw new Error('اتصال برای پیگیری وضعیت پایدار نیست؛ اجرای Mesh ممکن است همچنان در پس‌زمینه ادامه داشته باشد. صفحه را بازخوانی کن تا وضعیت دوباره خوانده شود.');
        }
      }
    } catch (error) {
      output.className = 'mesh-routed-result is-error';
      output.textContent = `اعمال Mesh کامل نشد: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      controls.forEach((button) => { button.disabled = false; });
    }
  });

  deleteButton?.addEventListener('click', async () => {
    if (getRole() !== 'admin') return;
    const accepted = window.confirm(
      'حذف کامل Mesh پروفایل‌های BGP، مسیر، IPsec/XFRM و WireGuard قدیمی را از پنل و سرورهای ثبت‌شده پاک می‌کند. اگر route قدیمی به لینک حذف‌شده وابسته باشد، مدیر تونل همان سرور برای cleanup امن به‌روزرسانی می‌شود. ارتباط‌های وابسته به IPهای Mesh قطع می‌شوند؛ تونل‌های اصلی حذف نمی‌شوند. ادامه بدهم؟',
    );
    if (!accepted) return;

    if (!output || !deleteButton) return;
    deleting = true;
    deleteButton.disabled = true;
    if (statusButton) statusButton.disabled = true;
    if (applyButton) applyButton.disabled = true;
    if (planButton) planButton.disabled = true;
    output.className = 'mesh-routed-result is-incomplete';
    output.textContent = 'در حال حذف مرحله‌ای Mesh از سرورها و پاک‌سازی مسیرها…';
    try {
      await api(
        '/api/v1/mesh/routed-delete', { method: 'POST', body: '{}' },
      );
      let failures = 0;
      let result: { ok: boolean; node_count?: number; upgraded_servers?: string[]; deleted_profiles?: Array<{ server: string; id: string }>; remaining_profiles?: Array<{ server: string; id: string }>; errors?: Array<{ server: string; id?: string; error: string }> } | undefined;
      while (!result) {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        try {
          const operation = await api(
            '/api/v1/mesh/routed-delete-status', { method: 'POST', body: '{}' },
          ) as { state: string; phase?: string; result?: typeof result; error?: string };
          failures = 0;
          if (operation.state === 'completed') {
            result = operation.result;
            if (!result) throw new Error('نتیجهٔ پاک‌سازی Mesh از پنل دریافت نشد.');
            break;
          }
          if (operation.state === 'failed') throw new Error(operation.error || 'پاک‌سازی Mesh ناموفق بود.');
          if (operation.state === 'idle') throw new Error('وضعیت پاک‌سازی Mesh در پنل موجود نیست.');
          output.textContent = t('mesh.delete.progress', {
            phase: operation.phase ? phaseLabel(operation.phase) : phaseLabel('mesh.delete.phase.starting'),
          });
        } catch (error) {
          if (!(error instanceof ApiNetworkError)) throw error;
          failures += 1;
          if (failures >= 12) throw new Error('اتصال برای پیگیری پاک‌سازی Mesh پایدار نیست؛ عملیات ممکن است همچنان در پس‌زمینه ادامه داشته باشد.');
        }
      }
      if (!result) throw new Error('نتیجهٔ پاک‌سازی Mesh از پنل دریافت نشد.');
      if (!result.ok) {
        const details = [...(result.errors || []), ...(result.remaining_profiles || []).map((item) => ({
          ...item, error: 'پروفایل هنوز باقی مانده است',
        }))].map((item) => `${item.server}${item.id ? `/${item.id}` : ''}: ${item.error}`).join(' · ');
        throw new Error(details || 'پاک‌سازی Mesh کامل نشد؛ وضعیت سرورها را بررسی کن.');
      }
      const count = result.deleted_profiles?.length || 0;
      const upgrades = result.upgraded_servers?.length ? ` · مدیر تونل ${result.upgraded_servers.length} سرور همگام شد` : '';
      output.textContent = `Mesh از ${result.node_count || 0} سرور پاک شد؛ ${count} پروفایل حذف شد${upgrades}. تونل‌های اصلی دست‌نخورده‌اند.`;
      await refreshStatus();
    } catch (error) {
      output.className = 'mesh-routed-result is-error';
      output.textContent = `حذف Mesh کامل نشد: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      deleting = false;
      deleteButton.disabled = false;
      if (statusButton) statusButton.disabled = false;
      if (applyButton) applyButton.disabled = false;
      if (planButton) planButton.disabled = false;
    }
  });

  output?.addEventListener('click', (event) => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-mesh-reapply]');
    if (!target || getRole() !== 'admin' || !applyButton || applyButton.disabled) return;
    applyButton.click();
  });

  syncRole();
  return { syncRole, isDeleting: () => deleting };
}
