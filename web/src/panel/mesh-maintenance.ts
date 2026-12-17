import { panelText } from '../shared/language/panel';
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
  let building = false;

  // Keep actionable errors visible across background Mesh status refreshes.
  const notice = document.createElement('div');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  output?.before(notice);
  const enrollment = applyButton && output ? attachMeshEnrollment(api, getRole, applyButton, output, build, refreshStatus) : null;
  for (const control of [enrollment?.remove, applyButton]) control?.addEventListener('click', () => {
    notice.hidden = true;
    notice.textContent = '';
  });

  jobButton?.addEventListener('click', async () => {
    if (!output || getRole() !== 'admin') return;
    try {
      const job = await api('/api/v1/mesh/routed-apply-status');
      if (!['queued', 'running'].includes(job.state)) {
        output.textContent = job.error || (job.state === 'completed' ? panelText('panel.latestMeshCreationOrSyncComplete') : panelText('panel.noOperationInProgress'));
        return;
      }
      const detail = [job.owner, phaseLabel(job.phase), job.pid && 'PID ' + job.pid].filter(Boolean).join(' · ');
      output.textContent = detail;
      if (!job.cancel_requested && window.confirm(detail + `\n${panelText('panel.requestCancellationAtTheNextSafe')}`)) {
        await api('/api/v1/mesh/routed-apply-cancel', { method: 'POST', body: JSON.stringify({id: job.id}) });
        output.textContent = panelText('panel.cancellationRequestedTheCurrentStepOr');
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
    notice.hidden = !canManage || !notice.textContent;
    if (applyButton) applyButton.hidden = !canManage;
  }

  async function build(ticket: string, generation?: string) {
    if (getRole() !== 'admin' || !output || !applyButton) return;
    building = true;
    notice.textContent = '';
    notice.hidden = true;
    enrollment?.hide();
    const controls = [applyButton, planButton, enrollment?.remove].filter(
      (button): button is HTMLButtonElement => Boolean(button),
    );
    controls.forEach((button) => { button.disabled = true; });
    output.className = 'mesh-routed-result';
    output.textContent = t('mesh.apply.started');
    try {
      const payload = generation ? { ticket, generation, confirm: true } : { ticket, confirm: true };
      const started = await api('/api/v1/mesh/routed-apply', { method: 'POST', body: JSON.stringify(payload) });
      let failures = 0;
      while (true) {
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        try {
          const operation = await api('/api/v1/mesh/routed-apply-status', {
            method: 'POST', body: JSON.stringify({id: started.id}),
          }) as { state: string; phase?: string; result?: { nodes?: number; links?: number; excluded_nodes?: string[]; status?: RoutedMeshStatus; forwarding_verified?: boolean; cleanup_warnings?: unknown[] }; error?: string };
          failures = 0;
          if (operation.state === 'completed') {
            const result = operation.result || {};
            const cleanupWarningCount = result.cleanup_warnings?.length || 0;
            await refreshStatus(result.status);
            const verified = result.forwarding_verified === true;
            const summary = document.createElement('p');
            summary.textContent = panelText('panel.meshAppliedServersLinks', { v0: result.nodes || 0, v1: result.links || 0, v2: verified && cleanupWarningCount === 0 ? panelText('panel.finalVerificationPassed') : panelText('panel.verificationIncomplete', { value: cleanupWarningCount ? ` ${panelText('panel.andCleanupTasksRemain', { value: cleanupWarningCount })}` : '' }) });
            const excluded = result.excluded_nodes || result.status?.excluded_nodes || [];
            if (excluded.length) {
              summary.textContent += ` ${panelText('panel.nodesOutsideThisMesh')} ` + excluded.map(id => id === 'local' ? 'Core' : id).join(`${panelText('panel.listSeparator')} `) + '.';
            }
            if (verified && cleanupWarningCount === 0) {
              output.prepend(summary);
            } else {
              output.className = 'mesh-routed-result is-incomplete';
              output.prepend(summary);
            }
            break;
          }
          if (['failed', 'cancelled'].includes(operation.state)) throw new Error(operation.error || panelText('panel.couldnTApplyMesh'));
          if (operation.state === 'idle') {
            throw new Error(t('mesh.apply.lost'));
          }
          output.textContent = t('mesh.apply.progress', {
            phase: operation.phase ? phaseLabel(operation.phase) : phaseLabel('mesh.apply.phase.starting'),
          });
        } catch (error) {
          if (!(error instanceof ApiNetworkError)) throw error;
          failures += 1;
          if (failures >= 12) throw new Error(panelText('panel.connectionUnstableMeshMayStillBe'));
        }
      }
    } catch (error) {
      output.textContent = '';
      notice.hidden = false;
      notice.className = 'mesh-routed-result is-error';
      notice.textContent = panelText('panel.meshApplicationIncomplete', { value: error instanceof Error ? error.message : String(error) });
    } finally {
      building = false;
      controls.forEach((button) => { button.disabled = false; });
    }
  }

  output?.addEventListener('click', (event) => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-mesh-reapply]');
    if (!target || getRole() !== 'admin' || !applyButton || applyButton.disabled) return;
    applyButton.click();
  });

  syncRole();
  return { syncRole, onStatus: (status: RoutedMeshStatus) => enrollment?.onStatus(status), isDeleting: () => false, isBuilding: () => building };
}
