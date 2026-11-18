type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

type MeshMaintenanceDependencies = {
  api: ApiClient;
  getRole: () => string;
  refreshStatus: () => Promise<void>;
};

export function createMeshMaintenance({ api, getRole, refreshStatus }: MeshMaintenanceDependencies) {
  const applyButton = document.querySelector<HTMLButtonElement>('#meshRoutedApply');
  const deleteButton = document.querySelector<HTMLButtonElement>('#meshRoutedDelete');
  const planButton = document.querySelector<HTMLButtonElement>('#meshRoutedPlan');
  const output = document.querySelector<HTMLElement>('#meshRoutedPlanResult');

  function syncRole(): void {
    const canManage = getRole() === 'admin';
    if (applyButton) applyButton.hidden = !canManage;
    if (deleteButton) deleteButton.hidden = !canManage;
  }

  deleteButton?.addEventListener('click', async () => {
    if (getRole() !== 'admin') return;
    const accepted = window.confirm(
      'حذف کامل Mesh پروفایل‌های BGP، مسیر، IPsec/XFRM و WireGuard قدیمی را از پنل و سرورهای ثبت‌شده پاک می‌کند. اگر route قدیمی به لینک حذف‌شده وابسته باشد، مدیر تونل همان سرور برای cleanup امن به‌روزرسانی می‌شود. ارتباط‌های وابسته به IPهای Mesh قطع می‌شوند؛ تونل‌های اصلی حذف نمی‌شوند. ادامه بدهم؟',
    );
    if (!accepted) return;

    if (!output || !deleteButton) return;
    deleteButton.disabled = true;
    if (applyButton) applyButton.disabled = true;
    if (planButton) planButton.disabled = true;
    output.className = 'mesh-routed-result is-incomplete';
    output.textContent = 'در حال حذف مرحله‌ای Mesh از سرورها و پاک‌سازی مسیرها…';
    try {
      const result = await api(
        '/api/v1/mesh/routed-delete', { method: 'POST', body: '{}' },
      ) as { ok: boolean; node_count?: number; upgraded_servers?: string[]; deleted_profiles?: Array<{ server: string; id: string }>; remaining_profiles?: Array<{ server: string; id: string }>; errors?: Array<{ server: string; id?: string; error: string }> };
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
      deleteButton.disabled = false;
      if (applyButton) applyButton.disabled = false;
      if (planButton) planButton.disabled = false;
    }
  });

  syncRole();
  return { syncRole };
}
