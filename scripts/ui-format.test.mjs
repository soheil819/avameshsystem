import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatBytes,
  formatRate,
  formatUptime,
  resourceMeter,
  transferTrafficCell,
} from '../work/ui-format.mjs';
import {
  allServers,
  groupedTunnels,
  healthState,
  resourceOf,
  roleLabel,
  statusOf,
} from '../work/telegram-data.mjs';
import { getLocale, listLocales, registerLocale, translate } from '../work/language-registry.mjs';
import { legacyPalettes, palettes } from '../work/palette-registry.mjs';
import { safeGithubUrl } from '../work/panel-github.mjs';
import { createForwardModel } from '../work/forward-model.mjs';
import { endpointUrl, makePeerConfig, nextHealthPort, validIPv4 } from '../work/tunnel-config.mjs';
import { pendingTunnelDesiredLabel, speedTestEligible, statusPill, tunnelEndpointIp, tunnelInactiveReason, tunnelSpeedTestText, tunnelType } from '../work/tunnel-presenters.mjs';
import { renderTrafficDashboard } from '../work/traffic-dashboard.mjs';
import { parseRoutedMeshEnvelope } from '../work/mesh-status.mjs';

test('parses the central Mesh cache envelope and rejects malformed status', () => {
  const envelope = parseRoutedMeshEnvelope({
    status: { nodes: [{ id: 'central', active: true }] },
    stale: true,
    refreshing: true,
    updated_at: 1700000000,
    age_seconds: 140,
    last_error: null,
  });
  assert.equal(envelope.status.nodes[0].id, 'central');
  assert.equal(envelope.stale, true);
  assert.equal(envelope.refreshing, true);
  assert.equal(envelope.age_seconds, 140);
  assert.throws(() => parseRoutedMeshEnvelope({ status: { nodes: [] }, stale: 'yes' }));
});

test('formats byte totals and rates at unit boundaries', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatRate(1024), '1.0 KB/s');
});

test('formats uptime into minutes, hours, and days', () => {
  assert.equal(formatUptime(3599), '0 ساعت و 59 دقیقه');
  assert.equal(formatUptime(90061), '1 روز و 1 ساعت');
});

test('escapes server identifiers in traffic markup', () => {
  const markup = transferTrafficCell({
    server_id: '<edge>',
    received_bytes: 1024,
    sent_bytes: 2048,
    total_bytes: 3072,
    checked_at: 0,
  });

  assert.match(markup, /&lt;edge&gt;/);
  assert.match(markup, /1\.0 KB/);
  assert.doesNotMatch(markup, /<edge>/);
});

test('clamps resource meters and assigns the high threshold', () => {
  const markup = resourceMeter('◉', 'CPU', 120, '100%');

  assert.match(markup, /resource-fill high/);
  assert.match(markup, /100\.0٪/);
  assert.match(markup, /width:100%/);
});

test('builds Telegram server, status, resource, and tunnel views from a snapshot', () => {
  const snapshot = {
    servers: [{ id: 'edge', name: 'Edge' }],
    statuses: [{ id: 'edge', reachable: true }],
    resources: [{ id: 'edge', resources: { cpu_percent: 37 } }],
    tunnels: [{ id: 'z-link' }, { id: 'a-link' }, { id: 'a-link', server_id: 'edge' }],
  };

  assert.deepEqual(allServers(snapshot).map((server) => server.id), ['local', 'edge']);
  assert.equal(statusOf(snapshot, 'edge').reachable, true);
  assert.equal(statusOf(snapshot, 'missing').id, 'missing');
  assert.equal(resourceOf(snapshot, 'edge').cpu_percent, 37);
  assert.deepEqual(groupedTunnels(snapshot).map(([id, tunnels]) => [id, tunnels.length]), [['a-link', 2], ['z-link', 1]]);
});

test('maps tunnel health and Telegram roles to display states', () => {
  assert.equal(healthState('up'), 'ok');
  assert.equal(healthState('down'), 'bad');
  assert.equal(healthState('unknown'), 'warn');
  assert.equal(roleLabel({ role: 'admin' }), 'مدیر');
  assert.equal(roleLabel({ role: 'viewer' }), 'مشاهده‌گر');
});

test('registers independent UI locales and formats translated labels', () => {
  const english = getLocale('en');
  assert.ok(english);
  assert.equal(translate(english, 'nav.overview'), 'Overview');
  assert.equal(translate(english, 'theme.count', { count: 8 }), '8 themes');
  const russian = getLocale('ru');
  assert.ok(russian);
  assert.equal(russian.direction, 'ltr');
  assert.equal(translate(russian, 'nav.overview'), 'Обзор');
  assert.equal(translate(russian, 'theme.count', { count: 8 }), 'Тем: 8');
  assert.deepEqual(Object.keys(russian.messages).sort(), Object.keys(english.messages).sort());
  assert.match(russian.messages['panel.knownHostsFile'], /known_hosts/);
  assert.match(russian.messages['panel.vlessOrVmessOrTrojan'], /vless:\/\/.*vmess:\/\/.*trojan:\/\//);
  assert.match(russian.messages['panel.65109179222Or0'], /65\.109\.179\.222.*0\.0\.0\.0/);
  const sharedTechnicalLabels = new Set([
    'panel.id', 'panel.defaultZoom', 'panel.tlsSni', 'panel.listSeparator',
    'panel.percent', 'panel.errorSeparator', 'theme.layout.classic', 'theme.layout.atlas',
    'theme.layout.glass', 'language.option.fa', 'language.option.en',
  ]);
  assert.deepEqual(Object.keys(english.messages).filter(key => english.messages[key]===russian.messages[key]).sort(),
    [...sharedTechnicalLabels].sort());
  const placeholders = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  for (const [key, value] of Object.entries(english.messages)) {
    assert.deepEqual(placeholders(russian.messages[key]), placeholders(value), key);
  }
  const chinese = getLocale('zh-Hans');
  assert.ok(chinese);
  assert.equal(chinese.direction, 'ltr');
  assert.equal(translate(chinese, 'nav.overview'), '概览');
  assert.equal(translate(chinese, 'theme.count', { count: 8 }), '8 种配色');
  assert.match(chinese.messages['panel.vlessOrVmessOrTrojan'], /vless:\/\/.*vmess:\/\/.*trojan:\/\//);
  assert.deepEqual(Object.keys(chinese.messages).sort(), Object.keys(english.messages).sort());
  for (const [key, value] of Object.entries(english.messages)) {
    assert.deepEqual(placeholders(chinese.messages[key]), placeholders(value), key);
  }
  registerLocale({ code: 'fr', name: 'Français', direction: 'ltr', messages: { 'nav.overview': 'Aperçu' } });
  assert.equal(getLocale('fr')?.messages['nav.overview'], 'Aperçu');
  assert.deepEqual(listLocales().map((locale) => locale.code), ['fa', 'en', 'ru', 'zh-Hans', 'fr']);
});

test('keeps palette data separate and validates its ids and aliases', () => {
  const ids = palettes.map((palette) => palette.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, ['teal', 'blue', 'mint', 'amber', 'coral', 'rose', 'violet', 'ice']);
  assert.equal(legacyPalettes['aqua-blue'], 'teal');
  assert.ok(palettes.every((palette) => /^#[0-9a-f]{6,8}$/i.test(palette.primary)));
});

test('only accepts repository links on github.com', () => {
  assert.equal(safeGithubUrl('https://github.com/owner/repo', 'fallback'), 'https://github.com/owner/repo');
  assert.equal(safeGithubUrl('javascript:alert(1)', 'fallback'), 'fallback');
  assert.equal(safeGithubUrl('//github.com/owner/repo', 'fallback'), 'fallback');
});

test('selects eligible tunnel and Mesh backends from typed panel state', () => {
  const model = createForwardModel({
    role: 'admin',
    servers: [],
    forwards: [],
    tunnels: [
      { id: 'native', metadata: { tun_remote: '10.0.0.2/30' } },
      { id: 'ipx', kind: 'backhaul', metadata: { transport: 'backhaul', carrier: 'tun', encapsulation: 'ipx' } },
      { id: 'pango', metadata: { manager: 'Pango', transport: 'pango', pango_type: 'tun', pango_transport: 'tcp', tun_remote: '172.30.0.2/30' } },
      { id: 'pango-l4', metadata: { manager: 'Pango', transport: 'pango', pango_type: 'no-tun', pango_transport: 'wss' } },
      { id: 'mirror', metadata: { transport: 'erspan', tun_remote: '10.0.0.3/30' } },
      { id: 'ipx', server_id: 'edge', kind: 'backhaul', metadata: { transport: 'backhaul', carrier: 'tun', encapsulation: 'ipx' }, tun_addresses: [{ local: '10.9.0.2' }] },
    ],
    serverStatus: [{ id: 'edge', tunnels: [{ id: 'edge-only' }] }],
    routedMesh: { nodes: [{ id: 'edge', mesh_ip: '10.10.0.2', active: true }] },
    haproxy: { paths: { site: { 'mesh_edge': 'UP' } } },
  });

  assert.deepEqual(model.tunnelOptions('local').map((tunnel) => tunnel.id), ['native', 'ipx', 'pango']);
  assert.equal(model.peerAddress({ id: 'ipx', kind: 'backhaul', metadata: { transport: 'backhaul', carrier: 'tun', encapsulation: 'ipx' } }, 'local'), '10.9.0.2');
  assert.deepEqual(model.tunnelList('edge').map((tunnel) => tunnel.id), ['edge-only']);
  assert.match(model.pathBadge({ id: 'site', backends: [] }, { target_type: 'mesh', node_id: 'edge' }), />UP</);
  const slaveModel = createForwardModel({
    role: 'admin', servers: [], tunnels: [], serverStatus: [], forwards: [], routedMesh: null,
    forwardStatusServer: 'local', haproxy: { active: true, paths: { site: { mesh_edge: 'DOWN' } } },
  });
  assert.match(slaveModel.pathBadge({ id: 'site', server_id: 'local', runtime_only: true, backends: [] }, { runtime_id: 'mesh_edge' }), />DOWN</);
  assert.doesNotMatch(slaveModel.pathBadge({ id: 'site', server_id: 'another-node', backends: [] }, { runtime_id: 'mesh_edge' }), />DOWN</);
});

test('builds tunnel endpoint routes and peer configs from typed helpers', () => {
  assert.equal(endpointUrl('local', 'native', 'edge'), '/api/v1/tunnels/native');
  assert.equal(endpointUrl('edge/1', 'backhaul', 'a b', 'delete'), '/api/v1/servers/edge%2F1/tunnels/a%20b/delete');
  const left = { outer_local: 'a', outer_peer: 'b', inner_local: '10.0.0.1', inner_peer: '10.0.0.2' };
  const right = makePeerConfig(left, 'gre', 'direct');
  assert.equal(left.mode, 'client');
  assert.equal(right.mode, 'server');
  assert.equal(right.outer_local, 'b');
  assert.equal(right.inner_peer, '10.0.0.1');
  assert.equal(validIPv4('192.0.2.1'), true);
  assert.equal(validIPv4('256.0.2.1'), false);
  assert.equal(nextHealthPort([
    { id: 'one', metadata: { health_port: 19080 } },
    { id: 'remote', server_id: 'edge', metadata: { health_port: 19080 } },
  ], 'local', 19080), 19081);
});

test('presents tunnel types, endpoints, and health without exposing markup input', () => {
  const tunnel = {
    id: 'site', server_id: 'edge', kind: 'backhaul',
    metadata: { transport: 'backhaul', carrier: 'tun', tun_carrier: 'wss', tun_local: '10.0.0.2/30' },
    health: { state: 'up' },
  };
  assert.equal(tunnelType(tunnel), 'Backhaul · TUN / wss');
  const pango = { id: 'pango', metadata: { manager: 'Pango', transport: 'pango', pango_type: 'tun', pango_transport: 'tcp' } };
  const pangoIpx = { id: 'pango-ipx', metadata: { manager: 'Pango', transport: 'pango', pango_type: 'tun', pango_transport: 'ipx' } };
  const pangoL4 = { id: 'pango-l4', metadata: { manager: 'Pango', transport: 'pango', pango_type: 'no-tun', pango_transport: 'wss' } };
  assert.equal(tunnelType(pango), 'Pango TUN / tcp');
  assert.equal(tunnelType(pangoL4), 'Pango No-TUN / wss');
  assert.equal(speedTestEligible([pango]), true);
  assert.equal(speedTestEligible([pangoIpx]), false);
  assert.equal(speedTestEligible([pangoL4]), false);
  assert.equal(tunnelEndpointIp(tunnel), '10.0.0.2');
  assert.equal(pendingTunnelDesiredLabel([{
    id: 'site', server_id: 'local', metadata: { inner_local: '10.0.0.1/30' },
    desired_update: { pending: true, servers: ['local', 'edge'], desired_by_server: {
      local: { inner_local: '10.0.1.1/30', inner_peer: '10.0.1.2/30', psk: 'hidden' },
      edge: { inner_local: '10.0.1.2/30', inner_peer: '10.0.1.1/30' },
    } },
  }]), 'local: 10.0.1.1/30 / 10.0.1.2/30 ⇄ edge: 10.0.1.2/30 / 10.0.1.1/30');
  assert.equal(tunnelSpeedTestText([{ ...tunnel, speedtest: { state: 'unsupported' } }]), '—');
  assert.match(statusPill({ state: 'down' }, false, '<edge>'), /&lt;edge&gt;/);
  assert.equal(tunnelInactiveReason([{ id: 'edge', metadata: { transport: 'sit-isatap', outer_local: '192.0.2.1', outer_peer: '192.0.2.2' } }, { id: 'six', metadata: { transport: 'sit-6to4', outer_local: '192.0.2.2', outer_peer: '192.0.2.1' }, live: { active: true } }]), 'تداخل SIT با تونل فعال six');
});

import { createServerRenderer, renderSharedServerRows } from '../work/server-rendering.mjs';

test('slave Servers renders central inventory, while central admin keeps management controls', () => {
  const elements = Object.fromEntries(['#serverRows','#serverForm','#serverRegistrationCard','#sharedServerNotice']
     .map(key => [key,{ innerHTML:'', hidden:false, textContent:'' }]));
  const prev = globalThis.document;
  globalThis.document = { querySelector: selector => elements[selector] || null };
  try {
    const shared = {
      generated_at: Date.now() / 1000,
      recipient_id: 'edge-1',
      nodes: [
        { id:'local', host:'سرور پنل', panel_active:true, app_version:'gamma.20', tunnel_count:2 },
        { id:'edge-1', host:'192.0.2.1', reachable:true, panel_active:true },
        { id:'edge-2', host:'192.0.2.2', reachable:false },
      ],
      tunnels: [{ server_id:'edge-1' }],
    };
    const state = {
      role:'admin', sharedMeshView:shared, servers:[], serverStatus:[], tunnels:[],
      proxyLines:[], panelUpdateStatus:null, serverUpdateProgress:{},
    };
    const {renderServers} = createServerRenderer(state, () => 'gamma.20');
    renderServers();
    let html=elements['#serverRows'].innerHTML;
    for(const item of ['سرور مرکزی','edge-1','edge-2','این سرور','gamma.20','فقط مشاهده']) {
      assert.ok(html.includes(item));
    }
    assert.match(html, /<td>1<\/td>/);
    assert.doesNotMatch(html, /data-server-action|data-resource-config|هنوز سرور مدیریت‌شده‌ای/);
    assert.equal(elements['#serverRegistrationCard'].hidden,true);
    assert.match(elements['#sharedServerNotice'].textContent,/از دید پنل مرکزی/);
    shared.generated_at=1;
    renderServers();
    assert.match(elements['#sharedServerNotice'].textContent,/قدیمی/);
    const hostile = renderSharedServerRows({nodes:[{id:'edge',host:'<script>',app_version:'<img>'}]});
    assert.doesNotMatch(hostile,/<script>|<img>/);
    state.sharedMeshView=null;
    state.servers=[{id:'edge-1',host:'192.0.2.1',user:'root'}];
    renderServers();
    html=elements['#serverRows'].innerHTML;
    assert.match(html,/data-server-action="install"/);
    assert.equal(elements['#serverRegistrationCard'].hidden,false);
    assert.equal(elements['#serverForm'].hidden,false);
    state.role='viewer';
    renderServers();
    assert.doesNotMatch(elements['#serverRows'].innerHTML,/data-server-action/);
    assert.equal(elements['#serverForm'].hidden,true);
  } finally {
    globalThis.document = prev;
  }
});

import { createSelfRouteControls } from '../work/self-route.mjs';

test('slave route choices load independently and only a managed admin sees them', async () => {
  const elements = Object.fromEntries(['#selfRouteCard','#selfRouteForm','#selfRouteChoice','#selfRouteSubmit','#selfRouteMessage']
    .map(key => [key,{hidden:true,disabled:true,options:[],addEventListener(){},replaceChildren(...items){this.options=items}}]));
  const prev=globalThis.document;
  globalThis.document={querySelector:key=>elements[key],createElement:()=>({})};
  try {
    let enabled=true, known=false, calls=0, reply;
    const {refreshSelfRoute}=createSelfRouteControls(async (path,{signal})=>{
      ++calls;
      assert.equal(path,'/api/v1/servers/self-route');
      assert.equal(signal.aborted,false);
      return reply;
    },()=>enabled,()=>known);
    reply={managed:true,available:true,offer:{current:'direct',options:['direct','jump:edge','outbound:line']}};
    await refreshSelfRoute(); // No shared topology or general panel refresh yet.
    assert.equal(calls,1);
    assert.equal(elements['#selfRouteCard'].hidden,false);
    assert.equal(elements['#selfRouteSubmit'].disabled,false);
    assert.equal(elements['#selfRouteChoice'].options.length,3);
    reply={managed:true,available:false};
    await refreshSelfRoute();
    assert.equal(elements['#selfRouteCard'].hidden,false);
    assert.equal(elements['#selfRouteSubmit'].disabled,true);
    assert.match(elements['#selfRouteMessage'].textContent,/پنل مرکزی/);
    reply={managed:false,available:false};
    await refreshSelfRoute();
    assert.equal(elements['#selfRouteCard'].hidden,true);
    known=true;
    enabled=false;
    await refreshSelfRoute();
    assert.equal(calls,3);
    assert.equal(elements['#selfRouteCard'].hidden,true);
  } finally {
    globalThis.document=prev;
  }
});


test('traffic dashboard filters selected servers and separates tunnel and forward counters', () => {
  const previous = globalThis.document;
  const listeners = new Map();
  const root = { innerHTML: '', addEventListener: (type, callback) => listeners.set(type, callback) };
  globalThis.document = { querySelector: selector => selector === '#trafficDashboard' ? root : null };
  try {
    const state = {
      servers: [{ id: 'edge', name: 'Edge server' }],
      serverStatus: [{ id: 'local', resources: { download_bytes_per_sec: 100 } }, { id: 'edge', resources: { upload_bytes_per_sec: 200 } }],
      tunnels: [{ id: 'tunnel-a', server_id: 'edge', traffic: { received_bytes: 1024, sent_bytes: 512, checked_at: 1700000000 } }],
      dashboardForwards: [{ id: 'forward-a', server_id: 'edge', traffic: { received_bytes: 2048, sent_bytes: 1024, checked_at: 1700000000 } }],
      forwards: [],
    };
    renderTrafficDashboard(state);
    assert.match(root.innerHTML, /Edge server/);
    assert.match(root.innerHTML, /تونل‌ها/);
    assert.match(root.innerHTML, /Port Forwardها/);
    assert.match(root.innerHTML, /tunnel-a/);
    assert.match(root.innerHTML, /forward-a/);
    listeners.get('change')({ target: { id: '', matches: selector => selector === '[data-traffic-server]', dataset: { trafficServer: 'edge' }, checked: false } });
    assert.doesNotMatch(root.innerHTML, /<h3>Edge server<\/h3>/);
    assert.doesNotMatch(root.innerHTML, /tunnel-a|forward-a/);
    assert.match(root.innerHTML, /سرور پنل/);
  } finally {
    globalThis.document = previous;
  }
});
