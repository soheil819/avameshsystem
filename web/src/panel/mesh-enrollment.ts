import { panelText, setPanelText } from '../shared/language/panel';
import type { RoutedMeshStatus } from './mesh-status';

type Client = (path: string, options: RequestInit) => Promise<any>;
type Row = { id: string; host: string; state: string; outcome: string };
type Review = { nodes: Row[]; ticket?: string; generation: string; result?: string; continue_ticket?: string };
type ReadyResult = { mode: string; endpoints?: number; generation: string; nodes?: Row[]; ticket: string };

const states: Record<string, string> = {
  enabled: panelText('panel.authorized'),
  disabled: panelText('panel.notAuthorized'),
  unsafe: panelText('panel.theAuthorizationFileOrItsDirectory'),
  tools: panelText('panel.checkTheWgIpAndPing'),
  identity: panelText('panel.invalidRegisteredManagementIdentity'),
  pin: panelText('panel.hostKeyNotVerifiedAgainstCore'),
  destination: panelText('panel.unsupportedDestinationOrConnectionMethod'),
  incompatible: panelText('panel.incompatibleNodeManagerVersionOrResponse'),
  unknown: panelText('panel.unknownStatusCheckConnectivityHostKey'),
};

const outcomes: Record<string, string> = {
  complete: panelText('panel.allNodesAuthorized'),
  interrupted: panelText('panel.authorizationStoppedBeforeMeshWasApplied'),
  changed: panelText('panel.conditionsOrInventoryChangedMeshWasn'),
  cancelled: panelText('panel.cancelledBeforeApplyingMeshExistingAuthorizations'),
};

export function attachMeshEnrollment(
  api: Client,
  getRole: () => string,
  apply: HTMLButtonElement,
  output: HTMLElement,
  build: (ticket: string, generation?: string) => Promise<void>,
  refreshStatus: (status?: RoutedMeshStatus) => Promise<void>,
) {
  const panel = document.createElement('section');
  panel.id = 'meshWgConsent';
  panel.hidden = true;
  panel.className = 'mesh-routed-result';
  panel.setAttribute('aria-live', 'polite');
  const summary = document.createElement('p');
  const list = document.createElement('ul');
  const actions = document.createElement('div');
  actions.className = 'mesh-routed-actions';
  const confirm = document.createElement('button');
  confirm.id = 'meshWgConfirm';
  confirm.type = 'button';
  confirm.textContent = panelText('panel.confirmAuthorizationAndApplyMesh');
  const cancel = document.createElement('button');
  cancel.id = 'meshWgCancel';
  cancel.type = 'button';
  cancel.className = 'ghost';
  cancel.textContent = panelText('panel.cancel2');
  actions.append(confirm, cancel);
  panel.append(summary, list, actions);
  output.before(panel);

  const remove = document.createElement('button');
  remove.id = 'meshRemove';
  remove.type = 'button';
  remove.className = 'ghost';
  setPanelText(remove, () => panelText('panel.deleteMesh'));
  apply.after(remove);
  setPanelText(apply, () => panelText('panel.createOrApplyMesh'));
  const plan = document.querySelector<HTMLButtonElement>('#meshRoutedPlan');
  let ticket = '';
  let next: (() => Promise<void>) | undefined;
  let running = false;
  let epoch = 0;
  let cancellable = false;
  let cancelled = false;
  let staleActiveDelete = false;

  function busy(value: boolean) {
    apply.disabled = remove.disabled = value;
    if (plan) plan.disabled = value;
  }

  function sync() {
    remove.hidden = getRole() !== 'admin';
    if (remove.hidden) {
      ++epoch;
      next = undefined;
      running = false;
      cancellable = false;
      cancelled = false;
      staleActiveDelete = false;
      panel.hidden = true;
      list.replaceChildren();
      busy(false);
    }
  }

  function show(data: Pick<Review, 'nodes' | 'ticket' | 'result'>) {
    list.replaceChildren();
    for (const row of data.nodes) {
      const item = document.createElement('li');
      item.dataset.nodeId = row.id;
      const name = document.createElement('bdi');
      name.dir = 'ltr';
      name.textContent = row.id + (row.host ? ' · ' + row.host : '');
      const detail = row.outcome === 'created' ? ` ${panelText('panel.enabledByThisRequest')}`
        : row.outcome === 'uncertain' ? ` ${panelText('panel.activationUnconfirmed')}`
        : !data.result && data.ticket && row.state === 'disabled' ? ` ${panelText('panel.pendingActivation')}`
        : row.state === 'enabled' ? ` ${panelText('panel.alreadyEnabled')}` : '';
      item.append(name, ' — ' + (states[row.state] || states.unknown) + detail);
      list.append(item);
    }
  }

  function markFailedNode(message: string) {
    const prefix = message.includes(' — ') ? message.split(' — ')[0] : '';
    const targetId = prefix === 'Core (local)' ? 'local' : prefix;
    if (!targetId) return;
    for (const item of Array.from(list.querySelectorAll<HTMLLIElement>('li'))) {
      if (item.dataset.nodeId === targetId && item.dataset.readinessCheckFailed !== 'true') {
        item.dataset.readinessCheckFailed = 'true';
        item.append(` ${panelText('panel.readinessCheckFailed2')}`);
      }
    }
  }

  const post = (operation: string, body: object) => api('/api/v1/mesh/wg-consent-' + operation,
    { method: 'POST', body: JSON.stringify(body) });

  function ask(label: string, key: string, action: () => Promise<void>, dismissOnly = false) {
    ticket = key;
    next = action;
    confirm.textContent = label;
    cancel.textContent = dismissOnly ? panelText('panel.close') : panelText('panel.cancel2');
    actions.hidden = cancel.disabled = confirm.hidden = false;
  }

  async function step(fn: () => Promise<void>) {
    if (running || getRole() !== 'admin') return;
    const request = ++epoch;
    running = true;
    cancelled = false;
    staleActiveDelete = false;
    next = undefined;
    panel.hidden = false;
    actions.hidden = true;
    busy(true);
    try {
      await fn();
    } catch (error) {
      if (request === epoch) {
        const warning = cancellable ? ` ${panelText('panel.checkTheFinalStatusAgain')}` : '';
        const message = (error instanceof Error ? error.message : panelText('panel.connectionLost')) + warning;
        markFailedNode(message);
        summary.textContent = message;
        list.querySelectorAll('input').forEach(input => { input.value = ''; });
      }
    } finally {
      if (request === epoch) {
        cancellable = running = false;
        if (!next) {
          actions.hidden = true;
          busy(false);
        }
      }
    }
  }

  async function identities(done: () => Promise<void>) {
    const request = epoch;
    list.replaceChildren();
    summary.textContent = panelText('panel.checkingCoreSTrustedKeysAnd');
    const data = await post('identities', {});
    if (request !== epoch) return;
    if (!data.ticket) return done();
    void post('cancel', { ticket: data.ticket }).catch(() => {});
    summary.textContent = panelText('panel.someNodesLackRegisteredSshIdentities');
    for (const row of data.nodes) {
      if (!row.unknown) continue;
      const item = document.createElement('li');
      item.textContent = row.id + (row.via ? ` ${panelText('panel.via')} ` + row.via : '');
      list.append(item);
    }
    const go = document.createElement('button');
    go.type = 'button';
    go.textContent = panelText('panel.importHostKeysUnderServers');
    go.addEventListener('click', () => {
      document.querySelector<HTMLElement>('[data-page="servers"]')?.click();
      const trust = document.querySelector<HTMLDetailsElement>('#serverMeshTrust');
      if (trust) {
        trust.open = true;
        trust.scrollIntoView({ block: 'center' });
      }
    });
    const row = document.createElement('li');
    row.append(go);
    list.append(row);
  }

  async function checkReadyAndAsk(expectedGeneration: string, reviewedNodes: Row[]) {
    const request = epoch;
    summary.textContent = panelText('panel.allNodesAuthorizedCheckingPrivateRoute');
    let check: ReadyResult;
    try {
      check = await post('ready', { generation: expectedGeneration });
    } catch (error) {
      if (request !== epoch) return;
      const message = error instanceof Error ? error.message : panelText('panel.readinessCheckFailed3');
      markFailedNode(message);
      summary.textContent = `${panelText('panel.readinessCheckStoppedBeforeApplyingMesh')} ` + message;
      return;
    }
    if (request !== epoch) return;
    if (check.nodes?.length) show({ nodes: check.nodes });
    else show({ nodes: reviewedNodes });
    if (check.generation !== expectedGeneration) {
      if (check.ticket) void post('cancel', { ticket: check.ticket }).catch(() => {});
      summary.textContent = panelText('panel.inventoryOrGenerationChangedStoppedBefore');
      return;
    }
    summary.textContent = check.mode === 'existing'
      ? panelText('panel.allNodeIdentitiesPermissionsAndExisting')
      : `${panelText('panel.verifiedIdentityAuthorizationAndReadinessFor')} ` + (check.endpoints || 0) + ` ${panelText('panel.tunnelEndpointsAcrossAllNodesApply')}`;
    ask(panelText('panel.confirmAuthorizationAndApplyMesh'), check.ticket, async () => {
      panel.hidden = true;
      await build(check.ticket, check.generation);
    });
  }

  async function unifiedBuild() {
    const request = epoch;
    list.replaceChildren();
    summary.textContent = panelText('panel.checkingNodeIdentityReadinessAndAuthorization');
    const data: Review = await post('review', {});
    if (request !== epoch) return;
    show(data);
    if (!data.ticket) {
      if (!data.nodes.every(row => row.state === 'enabled')) {
        summary.textContent = panelText('panel.readinessChecksStoppedBeforeMeshWas');
        return;
      }
      return checkReadyAndAsk(data.generation, data.nodes);
    }
    summary.textContent = panelText('panel.allNodesCheckedYourConfirmationApplies');
    ask(panelText('panel.confirmAuthorizationAndApplyMesh'), data.ticket, async () => {
      const active = epoch;
      cancellable = true;
      cancelled = false;
      actions.hidden = false;
      confirm.hidden = true;
      cancel.disabled = false;
      summary.textContent = panelText('panel.step1Of2AuthorizingMesh');
      const result: Review = await post('enable', { ticket, generation: data.generation, confirm: true });
      if (active !== epoch) return;
      show(result);
      if (cancelled || result.result !== 'complete' || !result.continue_ticket || result.generation !== data.generation) {
        if (result.continue_ticket) void post('cancel', { ticket: result.continue_ticket }).catch(() => {});
        cancellable = false;
        actions.hidden = true;
        summary.textContent = (cancelled ? outcomes.cancelled : outcomes[result.result || ''])
          || panelText('panel.authorizationIncompleteMeshWasnTApplied');
        return;
      }
      ticket = result.continue_ticket;
      summary.textContent = panelText('panel.step2Of2AllNodes');
      let check: ReadyResult;
      try {
        check = await post('ready', { ticket: result.continue_ticket, generation: data.generation, confirm: true });
      } catch (error) {
        if (active !== epoch) return;
        cancellable = false;
        actions.hidden = true;
        const message = error instanceof Error ? error.message : panelText('panel.readinessCheckFailed3');
        markFailedNode(message);
        summary.textContent = `${panelText('panel.readinessCheckStoppedBeforeApplyingMesh')} ` + message;
        return;
      }
      if (active !== epoch) return;
      if (cancelled) {
        if (check.ticket) void post('cancel', { ticket: check.ticket }).catch(() => {});
        cancellable = false;
        actions.hidden = true;
        summary.textContent = panelText('panel.cancelledBeforeApplyingMeshRegisteredPermissions');
        return;
      }
      if (check.generation !== data.generation) {
        if (check.ticket) void post('cancel', { ticket: check.ticket }).catch(() => {});
        cancellable = false;
        actions.hidden = true;
        summary.textContent = panelText('panel.inventoryOrGenerationChangedStoppedBefore');
        return;
      }
      cancellable = false;
      actions.hidden = true;
      panel.hidden = true;
      await build(check.ticket, check.generation);
    });
  }

  const labels: Record<string, string> = {
    empty: panelText('panel.noEntries'), ready: panelText('panel.ready'), blocked: panelText('panel.ownershipOrRollbackCapabilityUnverified'),
    removed: panelText('panel.removed'), restored: panelText('panel.restored'), untouched: panelText('panel.unchanged'), uncertain: panelText('panel.outcomeUnknownReviewRequired'),
  };

  async function deletion(scope: string, op = 'preview') {
    const request = epoch;
    summary.textContent = op === 'preview' ? panelText('panel.checkingResourceOwnershipAndRollbackOptions')
      : op === 'remove' && scope === 'active'
        ? panelText('panel.checkingTheDeletionRequestThePanel')
        : panelText('panel.workingOnVerifiedResources');
    let result;
    try {
      result = await post(op, op === 'preview' ? { scope } : { scope, ticket, confirm: true });
    } catch (error) {
      if (request === epoch && scope === 'active') staleActiveDelete = true;
      if (op === 'remove' && error instanceof Error && error.message === 'عملیات Mesh در حال اجرا است. پس از پایان دوباره بررسی کنید.') {
        throw new Error(panelText('panel.aMeshOperationIsRunningThis'));
      }
      throw error;
    }
    if (request !== epoch) return;
    list.replaceChildren();
    for (const row of result.nodes) {
      const item = document.createElement('li');
      const name = document.createElement('bdi');
      name.dir = 'ltr';
      name.textContent = [row.id, row.host, ...row.items].join(' · ');
      item.append(name, ' — ' + labels[row.state] + (row.boot ? ` ${panelText('panel.includesRecoverySettingsForStartup')}` : ''));
      list.append(item);
    }
    if (result.ticket) {
      const active = scope === 'active';
      staleActiveDelete = active;
      summary.textContent = (active ? panelText('panel.deletingTheActiveMeshDisconnectsAll') : panelText('panel.onlyVerifiedInactiveIpsecMeshRecords'))
        + ` ${panelText('panel.eachNodeKeepsAPrivateRollback')}`;
      ask(active ? panelText('panel.confirmActiveMeshDeletion') : panelText('panel.confirmLegacyCleanup'), result.ticket, () => deletion(scope, 'remove'));
    } else if (result.undo) {
      summary.textContent = (scope === 'active' ? panelText('panel.activeWireguardMeshDeleted') : panelText('panel.inactiveLegacyMeshRecordsCleared'))
        + ` ${panelText('panel.youHaveThreeMinutesToRestore')}`;
      ask(panelText('panel.restoreTheseChanges'), result.undo, () => deletion(scope, 'restore'), true);
    } else {
      if (op === 'preview') {
        summary.textContent = result.nodes.some((row: { state: string }) => row.state === 'blocked')
          ? panelText('panel.deletionStoppedBecauseANodeCheck')
          : panelText('panel.nothingToDeleteInThisScope');
      } else {
        summary.textContent = result.result === 'restored' ? panelText('panel.restoreConfirmed')
          : panelText('panel.operationIncompleteReviewEachNodeAnd');
      }
    }
    if (op !== 'preview') void refreshStatus(result.status).catch(() => {});
  }

  function onStatus(status: RoutedMeshStatus) {
    const noActiveMesh = status.wireguard_removed === true
      || (!status.stale && (status.installed === false || status.state === 'legacy'));
    if (!running && staleActiveDelete && noActiveMesh) {
      staleActiveDelete = false;
      next = undefined;
      ticket = '';
      list.replaceChildren();
      actions.hidden = panel.hidden = true;
    }
  }

  remove.addEventListener('click', () => step(async () => {
    summary.textContent = panelText('panel.chooseWhatToDeletePreviewingMakes');
    list.replaceChildren();
    const scope = document.createElement('select');
    scope.id = 'meshRemoveScope';
    scope.setAttribute('aria-label', panelText('panel.meshDeletionScope'));
    scope.add(new Option(panelText('panel.inactiveLegacyMeshRecords'), 'legacy'));
    scope.add(new Option(panelText('panel.entireActiveWireguardMesh'), 'active'));
    const item = document.createElement('li');
    item.append(scope);
    list.append(item);
    ask(panelText('panel.previewDeletion'), '', async () => {
      const chosen = scope.value;
      if (chosen === 'active') await deletion(chosen);
      else await identities(() => deletion(chosen));
    });
  }));

  apply.addEventListener('click', () => step(() => identities(() => unifiedBuild())));
  confirm.addEventListener('click', () => { if (next) void step(next); });
  cancel.addEventListener('click', async () => {
    if (getRole() !== 'admin' || (running && !cancellable)) return;
    const request = epoch;
    cancelled = true;
    cancel.disabled = confirm.hidden = true;
    next = undefined;
    summary.textContent = panelText('panel.requestingCancellation');
    try {
      if (ticket) await post('cancel', { ticket });
      if (request === epoch && !running) summary.textContent = panelText('panel.cancelledPermissionsAreUnchangedAndMesh');
    } catch {
      if (request === epoch && !running) summary.textContent = panelText('panel.cancellationUnconfirmedCheckStatusAgain');
    } finally {
      if (request === epoch && !running) {
        actions.hidden = true;
        if (list.querySelector('input, select')) list.replaceChildren();
        busy(false);
      }
    }
  });
  sync();
  return { sync, onStatus, remove, hide: () => { panel.hidden = true; } };
}
