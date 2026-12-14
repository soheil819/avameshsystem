const el = id => document.getElementById(id);
const form = el('issue');
const issue = form.querySelector('button');
const secret = el('token');
const reveal = el('reveal');
const message = el('message');
const text = (tag, content) => Object.assign(document.createElement(tag), {textContent: content});
const clear = () => { secret.value = ''; reveal.hidden = true; };
const stamp = value => new Date(value * 1000).toLocaleString('fa');
async function api(path, body) {
  const options = {cache: 'no-store', credentials: 'same-origin'};
  if (body !== undefined) Object.assign(options, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  });
  const reply = await fetch('/api/v1/admin/ai/' + path, options);
  const result = await reply.json();
  if (!reply.ok) throw new Error(result.error || 'request_failed');
  return result;
}
const fail = () => { message.textContent = 'درخواست انجام نشد. ورود ادمین، اتصال HTTPS و ورودی‌ها را بررسی کن.'; };
async function load() {
  const [inventory, proposals] = await Promise.all([api('tokens'), api('proposals')]);
  const checked = new Set([...el('nodes').querySelectorAll('input:checked')].map(node => node.value));
  el('nodes').replaceChildren(text('legend', 'نودهای مجاز'));
  for (const id of inventory.nodes) {
    const input = Object.assign(document.createElement('input'), {
      type: 'checkbox', name: 'nodes', value: id, checked: checked.has(id),
    });
    const label = document.createElement('label');
    label.append(input, document.createTextNode(' ' + id));
    el('nodes').append(label, document.createElement('br'));
  }
  const operations = el('exec-ops');
  const grants = new Set([...operations.querySelectorAll('input:checked')].map(input => input.value));
  operations.replaceChildren(text('legend', 'مجوز اجرای مستقیم (پیش‌فرض خاموش)'));
  const names = {'tunnel.create': 'ساخت تونل IPIP یا GRE بین دو نود ثبت‌شده',
    'haproxy.forward.set': 'ساخت پورت‌فوروارد HAProxy روی IP داخلی Mesh',
    'haproxy.forward.delete': 'حذف پورت‌فوروارد داخلی Mesh فقط بین نودهای مجاز'};
  for (const scope of inventory.execute ?? []) {
    const input = Object.assign(document.createElement('input'), {
      type: 'checkbox', name: 'execute', value: scope, checked: grants.has(scope),
    });
    const label = document.createElement('label');
    label.append(input, document.createTextNode(' ' + names[scope]));
    operations.append(label, document.createElement('br'));
  }
  issue.disabled = !inventory.nodes.length;
  el('tokens').replaceChildren();
  for (const row of inventory.items) {
    const item = text('li', row.label + ' | ' + row.nodes.join(', ') + (row.execute?.length ? ' | اجرا: ' + row.execute.join(', ') : '') + ' | تا ' + stamp(row.expires_at) + ' ');
    const revoke = text('button', 'لغو توکن');
    revoke.type = 'button';
    revoke.addEventListener('click', async () => {
      if (!window.confirm('توکن همین اتصال لغو شود؟')) return;
      revoke.disabled = true;
      try { await api('tokens/' + encodeURIComponent(row.id) + '/revoke', {}); clear(); await load(); }
      catch { revoke.disabled = false; fail(); }
    });
    item.append(revoke);
    el('tokens').append(item);
  }
  el('proposals').replaceChildren();
  for (const item of proposals.items) {
    const label = text('li', item.operation + ' | ' + item.nodes.join(', ') + ' | تا ' + stamp(item.expires_at));
    const details = text('pre', JSON.stringify(item.parameters, null, 2));
    details.dir = 'ltr'; label.append(details); el('proposals').append(label);
  }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (issue.disabled) return;
  clear();
  const data = new FormData(form);
  if (!data.getAll('nodes').length) { message.textContent = 'حداقل یک نود انتخاب کن.'; return; }
  issue.disabled = true;
  try {
    const row = await api('tokens', {label: data.get('label'), nodes: data.getAll('nodes'),
      can_plan: data.has('can_plan'), execute: data.getAll('execute'), hours: Number(data.get('hours'))});
    secret.value = row.token; reveal.hidden = false; secret.select();
    message.textContent = 'توکن ساخته شد.';
    await load();
  } catch { fail(); }
  finally { issue.disabled = false; }
});
el('copy').addEventListener('click', async () => {
  if (!secret.value) return;
  try { await navigator.clipboard.writeText(secret.value); message.textContent = 'توکن کپی شد.'; }
  catch { secret.select(); message.textContent = 'توکن را از کادر کپی کن.'; }
});
el('clear').addEventListener('click', clear);
el('reload').addEventListener('click', () => { clear(); void load().catch(fail); });
window.addEventListener('pagehide', clear);
void load().catch(fail);
