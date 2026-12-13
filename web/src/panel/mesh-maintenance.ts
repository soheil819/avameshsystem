import { attachMeshEnrollment } from './mesh-enrollment';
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
  const planButton = document.querySelector<HTMLButtonElement>('#meshRoutedPlan');
  const output = document.querySelector<HTMLElement>('#meshRoutedPlanResult');
  const jobButton = document.querySelector<HTMLButtonElement>('#meshApplyJob');

  const readiness = document.createElement('button');
  readiness.type = 'button';
  readiness.id = 'meshWgReadiness';
  readiness.className = 'ghost';
  readiness.textContent = 'بررسی آمادگی ساخت مش جدید';
  applyButton?.before(readiness);
  // Keep actionable errors visible across background Mesh status refreshes.
  const notice = document.createElement('div');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  output?.before(notice);
  const enrollment = applyButton && output ? attachMeshEnrollment(api, getRole, applyButton, readiness, output) : null;
  enrollment?.button.addEventListener('click', () => {
    notice.hidden = true;
    notice.textContent = '';
  });

  readiness.addEventListener('click', async () => {
    if (getRole() !== 'admin' || !applyButton || applyButton.disabled) return;
    enrollment?.hide();
    applyButton.disabled = readiness.disabled = true;
    notice.hidden = false;
    notice.className = 'mesh-routed-result';
    notice.textContent = 'در حال بررسی مجوزها و مسیرهای داخلی تونل‌های موجود…';
    try {
      const check = await api('/api/v1/mesh/routed-wireguard-preflight', { method: 'POST', body: '{}' });
      if (check.ok !== true) throw new Error('نتیجهٔ بررسی قابل تأیید نیست.');
      notice.className = 'mesh-routed-result is-ready';
      notice.textContent = `مجوز و مسیرهای داخلی روی ${check.nodes} نود و ${check.verified_endpoints} سر تونل تأیید شد. برای ساخت، «اعمال Mesh» را بزنید.`;
    } catch (error) {
      notice.className = 'mesh-routed-result is-error';
      notice.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      applyButton.disabled = readiness.disabled = false;
    }
  });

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
    enrollment?.sync();
    const canManage = getRole() === 'admin';
    if (jobButton) jobButton.hidden = !canManage;
    readiness.hidden = !canManage;
    notice.hidden = !canManage || !notice.textContent;
    if (applyButton) applyButton.hidden = !canManage;
  }

  applyButton?.addEventListener('click', async () => {
    if (getRole() !== 'admin' || !output || !applyButton || applyButton.disabled) return;
    if (!window.confirm(
      'Mesh با WireGuard روی تونل‌های فعال ساخته می‌شود. اگر مش قبلی فعال باشد یا وضعیتش مشخص نباشد، اعمال بدون تغییر متوقف می‌شود. ادامه بدهم؟',
    )) return;

    notice.textContent = '';
    notice.hidden = true;
    enrollment?.hide();
    const controls = [applyButton, planButton, readiness, enrollment?.button].filter(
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
          }) as { state: string; phase?: string; result?: { nodes?: number; links?: number; status?: RoutedMeshStatus; forwarding_verified?: boolean; cleanup_warnings?: unknown[] }; error?: string };
          failures = 0;
          if (operation.state === 'completed') {
            const result = operation.result || {};
            const cleanupWarningCount = result.cleanup_warnings?.length || 0;
            await refreshStatus(result.status);
            const verified = result.forwarding_verified === true;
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
      output.textContent = '';
      notice.hidden = false;
      notice.className = 'mesh-routed-result is-error';
      notice.textContent = `اعمال Mesh کامل نشد: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      controls.forEach((button) => { button.disabled = false; });
    }
  });

  output?.addEventListener('click', (event) => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-mesh-reapply]');
    if (!target || getRole() !== 'admin' || !applyButton || applyButton.disabled) return;
    applyButton.click();
  });

  syncRole();
  return { syncRole, isDeleting: () => false };
}
