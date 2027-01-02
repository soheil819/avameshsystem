import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const web = new URL('../web/', import.meta.url);
const chrome = process.env.AVA_CHROME_BIN;
const exec = promisify(execFile);

// The real panel bundles run against synthetic, same-origin API responses only.
const fixtures = {
  'auth/session': { ok: true, role: 'admin', username: 'fixture' },
  'settings/github': { configured: true },
  'settings/telegram': { configured: true, service_state: 'active', bot_state: 'ready', admin_ids: [1] },
  'settings/panel-tls': { state: 'ready', domain: 'panel.example.test', email: 'fixture@example.test',
    port: 8765, require_https: true, certificate_expires: 'Feb 12 20:14:31 2027 GMT', message: 'گواهی نصب شد' },
  'auth/mfa': { enabled: false, required: false },
  'mesh/routed-status': { stale: false, refreshing: false, updated_at: 1700000000, age_seconds: 10,
    status: { installed: true, applied: true, state: 'verified', nodes: [{ id: 'test-edge', active: true, configured: true }],
      verified_route_count: 1, route_count: 1 } },
  'settings/theme': { layout_theme: 'glass', palette: 'coral' },
  servers: { items: [{ id: 'test-edge', name: 'لبهٔ آزمایشی', host: '192.0.2.10' }] },
  'servers/status': { items: [{ id: 'local', reachable: true, resources: {
    download_bytes_per_sec: 1e6, upload_bytes_per_sec: 2e6,
  } }] },
  'tunnels/snapshot': { items: [{ id: 'fixture-tunnel', server_id: 'local', transport: 'wireguard',
    traffic: { received_bytes: 2000, sent_bytes: 1000, total_bytes: 3000, checked_at: 1700000000 } }] },
  forwards: { items: [{ id: 'fixture-forward', server_id: 'local',
    traffic: { received_bytes: 2000, sent_bytes: 1000, total_bytes: 3000 } }] },
  'github/overview': { configured: true, stars: 2, goal_count: 1,
    goals: [{ title: 'Fixture milestone', url: 'https://github.com/soheil819/avameshsystem/milestone/1' }] },
  updates: { current_version: 'epsilon.20', state: 'current', backhaul_upgrade_skipped: false },
  version: { version: 'epsilon.20' },
};

const seed = `const params=new URLSearchParams(location.search);
if(params.has('locale')) localStorage.setItem('avatun.locale',params.get('locale'));`;

const checks = `
const result = document.createElement('output');
result.id = 'locale-smoke-result';
document.body.append(result);
const assert = (ok, detail) => { if (!ok) throw Error(detail); };
const waitFor = async (check) => {
  for (let i=0;i<80;i++) {
    if(check()) return;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('Timed out waiting for the real panel');
};
const read = selector => document.querySelector(selector)?.textContent || '';
const click = page => document.querySelector('#nav [data-page="'+page+'"]').click();
const traffic = () => read('#trafficDashboard');
const arabic = /[\\u0600-\\u06ff]/u;
try {
  if(new URLSearchParams(location.search).get('check')==='chinese-boot') {
    await waitFor(()=>traffic().includes('fixture-forward') && /[\u4e00-\u9fff]/u.test(read('#githubSidebarStatus')));
    assert(document.documentElement.lang==='zh-Hans' && document.documentElement.dir==='ltr', 'Stored Chinese locale did not load at startup');
    assert(read('#pageTitle').includes('流量统计') && traffic().includes('实时速率'), 'Chinese heading or traffic did not render on startup');
    result.textContent='PASS';
  } else if(new URLSearchParams(location.search).get('check')==='russian-boot') {
    await waitFor(()=>traffic().includes('fixture-forward') && read('#githubSidebarStatus').includes('Открытые этапы'));
    assert(document.documentElement.lang==='ru' && document.documentElement.dir==='ltr', 'Stored Russian locale did not load at startup');
    assert(read('#pageTitle').includes('Трафик') && traffic().includes('Текущая скорость'), 'Russian heading or traffic did not render on startup');
    result.textContent='PASS';
  } else {
  await waitFor(()=>traffic().includes('fixture-forward') && read('#githubSidebarStatus').includes('milestone'));
  assert(document.documentElement.dir==='ltr', 'English did not set LTR');
  for(const copy of ['Received','Sent','Live rate','Tunnels','Port forwards']) {
    assert(traffic().toLowerCase().includes(copy.toLowerCase()), 'Missing English traffic label: '+copy);
  }
  assert(traffic().includes('لبهٔ آزمایشی'), 'A server name was translated or removed');
  assert(!arabic.test(traffic().replaceAll('لبهٔ آزمایشی','')), 'Traffic still has Persian panel copy');
  for(const page of ['overview','mesh','servers','tunnels','forwards','proxy-lines','accounts','assistant','mcp','settings']){
    click(page);
    const section = document.querySelector('[data-page-view="'+page+'"]');
    assert(section && !section.hidden && !arabic.test(read('#pageTitle')), 'English navigation: '+page);
  }
  click('tunnels');
  document.querySelector('#newTunnel').click();
  const pick = (selector, value) => {
    const field = document.querySelector(selector);
    field.value = value;
    field.dispatchEvent(new Event('change'));
  };
  pick('#transport','backpack');
  assert(!document.querySelector('#backpackFields').hidden, 'BackPack fields missing');
  assert(document.querySelector('#nativeFields').hidden && document.querySelector('#backhaulFields').hidden &&
    document.querySelector('#pangoFields').hidden, 'Other tunnel fields exposed for BackPack');
  const carrierSelect=document.querySelector('#backpackMode');
  assert(carrierSelect.options.length===32, 'BackPack catalog is incomplete');
  assert(!carrierSelect.querySelector('[value=udp]').disabled, 'UDP datagram adapter missing');
  pick('#backpackMode','udp');
  assert(Number(document.querySelector('[name=backpack_mtu]').value)===1120, 'UDP did not get datagram-safe MTU');
  pick('#backpackMode','direct-spoof');
  assert(!document.querySelector('#backpackSourceAField').hidden && document.querySelector('[name=backpack_source_b]').required, 'Raw source ownership inputs missing');
  pick('#backpackMode','vision');
  assert(!document.querySelector('#backpackCoverField').hidden && document.querySelector('#backpackCoverConsent').required, 'Vision cover confirmation missing');
  assert(!carrierSelect.querySelector('[value=direct-pck]').disabled, 'Direct PCK not available in the lab panel');
  pick('#backpackMode','gre');
  assert(!document.querySelector('#backpackPlainField').hidden && document.querySelector('#backpackPlainConsent').required, 'Missing unencrypted-link consent');
  assert(document.querySelector('#backpackPortField').hidden, 'GRE must not request a port');
  pick('#backpackMode','direct-sni');
  assert(!document.querySelector('#backpackSniField').hidden && document.querySelector('[name=backpack_sni_domain]').required, 'Missing Direct SNI hostname');
  pick('#serverASelect','local');
  pick('#serverBSelect','test-edge');
  pick('#direction','reverse');
  pick('#tunnelForm [name=id]','fixture-bp');
  pick('#panelHost','192.0.2.9');
  pick('[name=backpack_carrier]','tcpmux');
  document.querySelector('#submitTunnel').click();
  await waitFor(()=>read('#tunnelError').includes('Connectivity is not verified'));
  document.querySelector('#closeTunnel').click();
  click('mcp');
  assert(read('#mcpGuideTitle').includes('Connect Codex'), 'MCP guide title did not localize');
  const platforms = [...document.querySelectorAll('[data-mcp-platform]')];
  assert(platforms.map(e=>e.dataset.mcpPlatform).join(',')==='macos,linux,windows', 'Missing platform guide');
  for(const [name, detail] of [['macos','Keychain'], ['linux','Secret Service'], ['windows','Credential Manager']]) {
    const guide = document.querySelector('[data-mcp-platform="'+name+'"]');
    guide.open = true;
    assert(guide.innerText.includes(detail) && guide.innerText.includes('codex mcp add'), 'Missing secure setup for '+name);
    guide.open = false;
  }

  assert(read('[data-page-view=mcp]').includes('Approve') || read('[data-page-view=mcp]').includes('approve'), 'Missing MCP approval guidance');
  click('settings');
  const uiLanguage = document.querySelector('#uiLanguage');
  uiLanguage.value = 'fa';
  uiLanguage.dispatchEvent(new Event('change'));
  assert(document.documentElement.dir==='rtl' && read('#pageTitle').includes('تنظیمات'), 'Persian direction or title');
  click('traffic');
  assert(traffic().includes('دریافت') && arabic.test(read('#githubSidebarStatus')), 'Cached dynamic copy did not switch to Persian');
  click('settings');
  uiLanguage.value='en';
  uiLanguage.dispatchEvent(new Event('change'));
  assert(localStorage.getItem('avatun.locale')==='en', 'Language not persisted');
  click('traffic');
  assert(!arabic.test(traffic().replaceAll('لبهٔ آزمایشی','')) &&
    !arabic.test(read('#githubSidebarStatus')), 'Dynamic copy stayed Persian after switching back');

  click('settings');
  assert([...uiLanguage.options].some(o=>o.value==='ru' && o.textContent==='Русский'), 'Russian language option missing');
  uiLanguage.value='ru';
  uiLanguage.dispatchEvent(new Event('change'));
  assert(document.documentElement.lang==='ru' && document.documentElement.dir==='ltr', 'Russian document locale or direction');
  assert(localStorage.getItem('avatun.locale')==='ru' && read('#pageTitle').includes('Настройки'), 'Russian selection not saved or translated');
  assert(read('.language-card').includes('Язык панели'), 'Russian language card missing');
  uiLanguage.value='en';
  uiLanguage.dispatchEvent(new Event('change'));
  await waitFor(()=>read('#githubSettingsState').includes('Connected')&&read('#panelTlsState').includes('HTTPS enabled')&&read('#telegramSettingsState').includes('Bot active'));
  const adminInput=document.querySelector('#telegramSettingsForm [name=admin_ids]');
  adminInput.value='1234';
  uiLanguage.value='ru';
  uiLanguage.dispatchEvent(new Event('change'));
  assert(read('#githubSettingsState').includes('Подключено') && read('#mfaSecurityInfo').includes('двухфакторную'), 'Settings statuses stayed in the previous language');
  assert(read('#panelTlsMessage').includes('Сертификат установлен') && read('#panelTlsState').includes('HTTPS активен'), 'TLS status was not relocalized');
  assert(read('#telegramSettingsState').includes('Бот активен') && adminInput.value==='1234', 'Telegram language switch reset the form or left stale copy');
  click('mesh');
  await waitFor(()=>read('#meshRoutedPlanResult').includes('Маршрут подтверждён'));
  window.avatunLanguage.set('en');
  assert(read('#meshRoutedPlanResult').includes('Route verified'), 'Mesh snapshot stayed in Russian after switching');
  window.avatunLanguage.set('ru');
  assert(read('#meshRoutedPlanResult').includes('Маршрут подтверждён') && read('#meshRoutedApply').includes('Создать'), 'Mesh snapshot or action stayed in English');
  for(const [page,label] of [['overview','Обзор'],['tunnels','Туннели'],['forwards','Переадресация портов'],['servers','Серверы'],['traffic','Трафик'],['mcp','Подключение MCP']]) {
    click(page);
    assert(read('#pageTitle').includes(label), 'Missing Russian page title: '+page);
  }
  assert(read('#mcpGuideTitle').includes('Подключение Codex'), 'Missing Russian MCP copy');
  click('traffic');
  for(const label of ['Получено','Отправлено','Текущая скорость','Переадресация портов']) {
    assert(traffic().includes(label), 'Missing live Russian traffic copy: '+label);
  }
  assert(traffic().includes('لبهٔ آزمایشی') && read('#githubSidebarStatus').includes('Открытые этапы: 1'), 'Dynamic Russian resources or server-name preservation');
  assert(window.avatunLanguage.t('panel.deleteBothEndsOfTunnel',{id:'demo-1'}).includes('demo-1'), 'Missing Russian interpolated value');
  assert(window.avatunLanguage.t('panel.defaultZoom')==='100%', 'Untranslated technical value should remain unchanged');
  click('settings');
  assert([...uiLanguage.options].some(o=>o.value==='zh-Hans'&&o.textContent==='简体中文'), 'Chinese language option missing');
  uiLanguage.value='zh-Hans';
  uiLanguage.dispatchEvent(new Event('change'));
  assert(document.documentElement.lang==='zh-Hans' && document.documentElement.dir==='ltr' && localStorage.getItem('avatun.locale')==='zh-Hans', 'Chinese selector state not persisted');
  assert(read('#pageTitle')==='设置' && read('.language-card').includes('面板语言'), 'Chinese settings labels missing');
  assert(read('#githubSettingsState').includes('已连接') && read('#panelTlsMessage').includes('证书已安装'), 'Cached status did not relocalize to Chinese');
  for(const [page,label] of [['overview','概览'],['mesh','Mesh 拓扑图'],['traffic','流量统计'],['servers','服务器'],['tunnels','隧道'],['forwards','端口转发'],['proxy-lines','代理线路'],['accounts','面板管理员'],['assistant','AvaMesh 助手'],['mcp','MCP 连接']]){
    click(page);
    assert(read('#pageTitle')===label,'Missing Chinese navigation title: '+page);
  }
  assert(read('#mcpGuideTitle').includes('Codex'), 'Chinese MCP guide missing');
  click('traffic');
  assert(traffic().includes('实时速率')&&traffic().includes('接收量')&&traffic().includes('لبهٔ آزمایشی'), 'Chinese traffic counters or source names changed');
  click('settings');
  uiLanguage.value='fa';
  uiLanguage.dispatchEvent(new Event('change'));
  assert(document.documentElement.dir==='rtl' && read('#pageTitle').includes('تنظیمات'), 'Could not switch from Russian to Persian');
  result.textContent='PASS';
  }
} catch(error) {result.textContent=error.message;}
`;

export function createPanelLocaleFixture() {
  const markup = readFileSync(new URL('index.html', web), 'utf8');
  return createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const path = url.pathname;
    if(path === '/') {
      const auto = url.searchParams.has('check');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(markup.replace('</head>', '<script>'+seed+'</script></head>')
        .replace('</body>', (auto?'<script type="module">'+checks+'</script>':'')+'</body>'));
    } else if (path.startsWith('/api/v1/') || path === '/version.json') {
      const key = path.replace('/api/v1/','').replace(/^version\.json$/,'version');
      if (key.endsWith('/events')) return res.writeHead(204).end();
      if (key==='tunnels/backpack-pair' && req.method==='POST') {
        let body='';
        req.on('data', chunk=>body+=chunk);
        req.on('end',()=>{
          const d=JSON.parse(body);
          const valid=d.id==='fixture-bp' && d.direction==='reverse' && d.server_a==='local' &&
            d.server_b==='test-edge' && d.host_a==='192.0.2.9' && d.backpack_carrier==='tcpmux' &&
            d.mtu===1280 && d.listen_port===null;
          return res.writeHead(valid?201:400,{'Content-Type':'application/json'})
            .end(JSON.stringify(valid?{ok:true,health:'unverified'}:{error:'Bad BackPack fixture request'}));
        });
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      const auth = key==='auth/session' && url.searchParams.has('logged-out') ? {ok:false} : fixtures[key];
      res.end(JSON.stringify(auth || { items: [], links: [], nodes: [] }));
    } else if (/^\/assets\/[\w.-]+$/.test(path)) {
      try {
        const types = {js:'text/javascript', css:'text/css', svg:'image/svg+xml', json:'application/json', png:'image/png', woff2:'font/woff2'};
        const data = readFileSync(new URL(path.slice(1), web));
        res.writeHead(200, { 'Content-Type': types[path.split('.').at(-1)] || 'application/octet-stream' });
        res.end(data);
      } catch { res.writeHead(404).end(); }
    } else res.writeHead(404).end();
  });
}

for (const [viewport, scenario] of [['1440,900','switch'], ['390,844','switch'], ['390,844','russian-boot'], ['390,844','chinese-boot']])
test('Persian, English, Russian and Chinese panel locales at '+viewport+' ('+scenario+')', {skip:!chrome,timeout:40000}, async()=>{
  const directory=mkdtempSync('/tmp/ava-locale-ui-');
  const server=createPanelLocaleFixture();
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const result=await exec(chrome,[
      '--headless=new','--no-sandbox','--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--user-data-dir='+directory,'--window-size='+viewport,'--virtual-time-budget=9000','--dump-dom',
      'http://127.0.0.1:'+server.address().port+'/?locale='+(scenario==='chinese-boot'?'zh-Hans':scenario==='russian-boot'?'ru':'en')+'&check='+scenario+'#traffic',
    ],{maxBuffer:8_000_000,timeout:25000});
    assert.equal(result.stdout.match(/<output id="locale-smoke-result">([^<]*)<\/output>/)?.[1],'PASS');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    rmSync(directory,{force:true,recursive:true,maxRetries:3});
  }
});
