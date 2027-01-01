import { panelLocale, panelText } from '../shared/language/panel';
type Token = { id: string; label: string; nodes: string[]; execute: string[]; outbound_refs?: string[]; outbound_targets?: string[]; expires_at: number };
type Inventory = { nodes: string[]; execute: string[]; outbound_refs?: string[]; items: Token[] };
type Proposal = { id: string; state: string; can_approve?: boolean; operation: string; nodes: string[]; parameters: Record<string, unknown>; expires_at: number };
const names: Record<string, string> = {
  'tunnel.create': panelText('panel.ipipAndGreLegacyPermission'),
  'haproxy.forward.set': panelText('panel.createHaproxyPortForwardsToInternal'),
  'haproxy.forward.delete': panelText('panel.deleteInternalMeshPortForwardsBetween'),
  'xray.outbound.set': panelText('panel.createOutboundsOnCoreFromSelected'),
  'xray.outbound.delete': panelText('panel.deleteAiOutboundsCreatedForThis'),
  'xray.outbound.import': panelText('panel.registerNewOutboundLinksOnCore'),
};
const tunnels: Record<string, string> = {
  backhaul: 'Backhaul (TUN/TCP)', pango: 'Pango (TUN/TCP)', wireguard: 'WireGuard', openvpn: 'OpenVPN',
  gre: 'GRE', ipip: 'IPIP', gretap: 'GRETAP', geneve: 'Geneve', vxlan: 'VXLAN',
  'sit-6to4': 'SIT 6to4', 'sit-isatap': 'SIT ISATAP', 'gre-fou': 'GRE / FoU',
  'ipip-fou': 'IPIP / FoU', 'sit-fou': 'SIT / FoU', l2tpv3: 'L2TPv3',
  'ipsec-ikev2': 'IPsec IKEv2', 'ipsec-esp-udp': 'IPsec ESP/UDP', esp: 'ESP',
};
const isTunnel = (scope: string) => scope.startsWith('tunnel.create:');
const scopeLabel = (scope: string) => isTunnel(scope) ? (tunnels[scope.slice(14)] || scope) : (names[scope] || scope);

export function createAiTokens(element: HTMLElement | null, canUse: () => boolean) {
  if (!element) return { onPage() {}, close() {} };
  const root = element;
  const el = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>('[data-ai="' + key + '"]')!;
  const form = el<HTMLFormElement>('issue');
  const issue = el<HTMLButtonElement>('submit');
  const message = el('message');
  const secret = el<HTMLInputElement>('token');
  let generation = 0;
  let request = 0;
  const text = <K extends keyof HTMLElementTagNameMap>(tag: K, value: string) =>
    Object.assign(document.createElement(tag), {textContent: value});
  const stamp = (value: number) => new Date(value * 1000).toLocaleString(panelLocale());
  function clear() { secret.value = ''; el('reveal').hidden = true; }
  function close() {
    generation++;
    request++;
    clear();
    form.reset();
    issue.disabled = true;
    message.textContent = '';
    for (const key of ['nodes', 'operations', 'tunnels', 'outbound-refs', 'tokens', 'proposals']) el(key).replaceChildren();
  }
  async function api<T>(path: string, body?: unknown): Promise<T> {
    const options: RequestInit = {cache: 'no-store', credentials: 'same-origin'};
    if (body !== undefined) Object.assign(options, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
    });
    const reply = await fetch('/api/v1/admin/ai/' + path, options);
    if (!reply.ok) throw new Error('request_failed');
    return await reply.json() as T;
  }
  function options(key: string, values: string[], name: string) {
    const host = el(key);
    const checked = new Set([...host.querySelectorAll<HTMLInputElement>('input:checked')].map(node => node.value));
    host.replaceChildren();
    for (const value of values) {
      const input = Object.assign(document.createElement('input'), {
        type: 'checkbox', name, value, checked: checked.has(value),
      });
      const label = document.createElement('label');
      label.className = 'ai-token-option';
      const caption = text('span', name === 'nodes' && value === 'local' ? panelText('panel.coreServer2') : name === 'execute' ? scopeLabel(value) : value);
      if (isTunnel(value) || name === 'outbound_refs' || (name === 'nodes' && value !== 'local')) caption.dir = 'ltr';
      label.append(input, caption);
      host.append(label);
    }
  }
  function syncOutboundSources() {
    const setGranted = !!form.querySelector<HTMLInputElement>('input[value="xray.outbound.set"]:checked');
    el('outbound-group').hidden = !setGranted;
    el('outbound-refs').querySelectorAll<HTMLInputElement>('input').forEach(input => { input.disabled = !setGranted; });
    const importGranted = !!form.querySelector<HTMLInputElement>('input[value="xray.outbound.import"]:checked');
    el('outbound-import-group').hidden = !importGranted;
    el<HTMLTextAreaElement>('outbound-targets').disabled = !importGranted;
  }
  form.addEventListener('change', syncOutboundSources);
  const fail = () => { message.textContent = panelText('panel.requestFailedCheckYourAdministratorSession'); };
  async function load() {
    if (!canUse()) return;
    if (location.protocol !== 'https:') { message.textContent = panelText('panel.tokenManagementRequiresHttps'); return; }
    const turn = ++request;
    try {
      const [inventory, proposals] = await Promise.all([
        api<Inventory>('tokens'), api<{items: Proposal[]}>('proposals'),
      ]);
      if (turn !== request || !canUse()) return;
      options('nodes', inventory.nodes, 'nodes');
      options('operations', inventory.execute.filter(key => !isTunnel(key)), 'execute');
      options('tunnels', inventory.execute.filter(isTunnel), 'execute');
      options('outbound-refs', inventory.outbound_refs ?? [], 'outbound_refs');
      el('outbound-empty').hidden = !!inventory.outbound_refs?.length;
      syncOutboundSources();
      el('tunnel-group').hidden = !inventory.execute.some(isTunnel);
      issue.disabled = !inventory.nodes.length;
      el('tokens').replaceChildren();
      for (const row of inventory.items) {
        const name = text('strong', row.label);
        const info = text('p', row.nodes.join(`${panelText('panel.listSeparator')} `) + ` ${panelText('panel.expires')} ` + stamp(row.expires_at));
        info.className = 'help';
        const scope = text('p', row.execute.length ? row.execute.map(scopeLabel).join(`${panelText('panel.listSeparator')} `) : panelText('panel.noDirectExecutionPermissions'));
        scope.className = 'help';
        const remove = text('button', panelText('panel.revokeToken'));
        remove.type = 'button'; remove.className = 'danger';
        remove.addEventListener('click', async () => {
          if (!canUse() || !window.confirm(panelText('panel.revokeTheTokenForThisConnection'))) return;
          const current = generation;
          remove.disabled = true;
          try {
            await api('tokens/' + encodeURIComponent(row.id) + '/revoke', {});
            if (generation === current && canUse()) { clear(); await load(); }
          } catch { if (generation === current && canUse()) { remove.disabled = false; fail(); } }
        });
        const item = document.createElement('li');
        item.className = 'ai-token-entry';
        item.append(name, info, scope);
        if (row.outbound_refs?.length) {
          const refs = text('p', `${panelText('panel.outboundSources')} ` + row.outbound_refs.join(`${panelText('panel.listSeparator')} `));
          refs.className = 'help'; item.append(refs);
        }
        if (row.outbound_targets?.length) {
          const targets = text('p', `${panelText('panel.allowedDestinationsForNewLinks2')} ` + row.outbound_targets.join(`${panelText('panel.listSeparator')} `));
          targets.className = 'help'; item.append(targets);
        }
        item.append(remove);
        el('tokens').append(item);
      }
      if (!inventory.items.length) el('tokens').append(text('li', panelText('panel.noActiveTokens')));
      el('proposals').replaceChildren();
      for (const item of proposals.items) {
        const line = text('li', item.operation + ' · ' + item.nodes.join(`${panelText('panel.listSeparator')} `) + ` ${panelText('panel.until')} ` + stamp(item.expires_at));
        const details = text('pre', JSON.stringify(item.parameters, null, 2));
        details.dir = 'ltr'; line.append(details);
        const statuses = {
          proposal_only: 'panel.mcpProposalOnly', applied: 'panel.mcpApplied', running: 'panel.mcpRunning',
          rejected: 'panel.mcpRejected', needs_verification: 'panel.mcpNeedsVerification',
        } as const;
        line.append(text('p', panelText((Object.prototype.hasOwnProperty.call(statuses, item.state) && statuses[item.state as keyof typeof statuses]) || 'panel.mcpProposalOnly')));
        if (item.can_approve && item.operation === 'tunnel.create' && /^[a-f0-9]{24}$/.test(item.id)) {
          const apply = text('button', panelText('panel.mcpApproveTunnel'));
          apply.type = 'button';
          apply.addEventListener('click', async () => {
            if (apply.disabled || !canUse() || !window.confirm(panelText('panel.mcpConfirmTunnel') +
                '\n' + JSON.stringify(item.parameters, null, 2))) return;
            apply.disabled = true;
            const current = generation;
            try {
              await api('proposals/' + encodeURIComponent(item.id) + '/approve', {});
              if (generation === current && canUse()) { message.textContent = panelText('panel.mcpApplied'); await load(); }
            } catch {
              if (generation === current && canUse()) {
                message.textContent = panelText('panel.mcpApprovalUnconfirmed');
                await load();
              }
            }
          });
          line.append(apply);
        }
        el('proposals').append(line);
      }
      if (!proposals.items.length) el('proposals').append(text('li', panelText('panel.noActiveProposals')));
    } catch { if (turn === request && canUse()) fail(); }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (issue.disabled || !canUse()) return;
    clear();
    const data = new FormData(form);
    const nodes = data.getAll('nodes'), execute = data.getAll('execute'), refs = data.getAll('outbound_refs');
    if (!nodes.length) { message.textContent = panelText('panel.selectAtLeastOneNode'); return; }
    if (execute.some(op => String(op).startsWith('xray.outbound.')) && !nodes.includes('local')) {
      message.textContent = panelText('panel.selectCoreToAllowOutbounds'); return;
    }
    if (execute.includes('xray.outbound.set') && !refs.length) {
      message.textContent = panelText('panel.selectAtLeastOneOutboundSource'); return;
    }
    const targets = String(data.get('outbound_targets') || '').split(/[\n,،]/).map(value => value.trim()).filter(Boolean);
    if (execute.includes('xray.outbound.import') && (!targets.length || targets.length > 16)) {
      message.textContent = panelText('panel.enter1To16DestinationsWith'); return;
    }
    const current = generation;
    issue.disabled = true;
    try {
      const row = await api<{token: string}>('tokens', {label: data.get('label'), nodes,
        can_plan: data.has('can_plan'), execute, hours: Number(data.get('hours')),
        ...(execute.includes('xray.outbound.set') ? {outbound_refs: refs} : {}),
        ...(execute.includes('xray.outbound.import') ? {outbound_targets: targets} : {}),
      });
      if (generation !== current || !canUse()) return;
      secret.value = row.token; el('reveal').hidden = false; secret.select();
      message.textContent = panelText('panel.tokenCreated');
      await load();
    } catch { if (generation === current && canUse()) fail(); }
    finally { if (generation === current && canUse()) issue.disabled = false; }
  });
  el('copy').addEventListener('click', async () => {
    if (!secret.value || !canUse()) return;
    const current = generation;
    try { await navigator.clipboard.writeText(secret.value); if (generation === current && canUse()) message.textContent = panelText('panel.tokenCopied'); }
    catch { if (generation === current && canUse()) { secret.select(); message.textContent = panelText('panel.copyTheTokenFromTheField'); } }
  });
  el('tunnel-all').addEventListener('click', () => {
    const selected = [...el('tunnels').querySelectorAll<HTMLInputElement>('input')];
    const check = selected.some(input => !input.checked);
    selected.forEach(input => { input.checked = check; });
  });
  el('clear').addEventListener('click', clear);
  el('reload').addEventListener('click', () => { clear(); void load(); });
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', event => { if (event.persisted && canUse()) void load(); });
  return { onPage: () => canUse() ? void load() : close(), close };
}
