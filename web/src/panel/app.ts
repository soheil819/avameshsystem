import { createMmdBilling, createMmdRepresentative } from './ava-mmd-billing';
import {createAvaBillingPage} from './ava-billing';
import { createSelfRouteControls } from './self-route';
import { createAuthentication } from './auth';
import { createAdminWalletEditor, createAvaManager, createAvaWalletAdmin } from './ava-manager';
import { escapeHtml as esc } from '../shared/html';
import { createAiTokens } from './ai-tokens';
import { createPageNavigator, labels } from './navigation';
import { requestJson } from '../shared/api';
import { createGithubFeatures } from './github';
import { createTelegramSettings } from './telegram-settings';
import { createPanelTlsSettings } from './panel-tls';
import { createAvaService } from './ava-service';
import { createMfaSecurity } from './mfa';
import { createForwardFeature } from './forward-feature';
import { createAccountsFeature } from './accounts';
import { createAvaSubscriptions } from './ava-subscriptions';
import { createPasarGuardDirectory } from './pasarguard-directory';
import { createProxyFeatures, proxyServicePresentation } from './proxy-features';
import { createServerUpdates } from './server-update';
import { createTunnelActions } from './tunnel-actions';
import { createTunnelLiveStatus, liveSnapshotCanApply, liveSnapshotIsNewer, type MonitorCursor, type TunnelLiveSnapshot } from './tunnel-live-status';
import { createServerManagement } from './server-management';
import { createServerRenderer, type SharedServerView } from './server-rendering';
import { createResourceReport } from './resource-report';
import { createOverviewGlobe } from './overview-globe';
import { createOverviewResources, overviewServerCounts } from './overview-resources';
import { renderTrafficDashboard } from './traffic-dashboard';
import { createMeshMaintenance } from './mesh-maintenance';
import { parseRoutedMeshEnvelope, readRoutedMeshStatus, type RoutedMeshStatus } from './mesh-status';
import { readRoutedMeshPlan } from './mesh-plan';
import { meshViewport } from './mesh-viewport';
import { activeTunnelOn, endpointUrl, makePeerConfig, nextHealthPort, secretUrl, tunnelConfigUrl, updateEndpointUrl, validIPv4 } from './tunnel-config';
import type { TunnelConfig, TunnelDirection } from './tunnel-config';
import { pendingTunnelDesiredLabel, speedTestEligible, statusPill, tunnelEndpointIp, tunnelInactiveReason, tunnelSpeedTestText, tunnelTrafficCell, tunnelType } from './tunnel-presenters';
import type { ForwardRule, ForwardService, TunnelRecord } from './forward-model';

type RuntimeRecord = { id: string; telegram_resources_enabled?: boolean; telegram_resource_metrics?: string[]; [key: string]: any };
type RuntimeServer = RuntimeRecord & { host: string; name?: string; user: string };
type RuntimeStatus = RuntimeRecord & { reachable?: boolean; app_version?: string; tunnels?: TunnelRecord[]; resources?: Record<string, any> };
type RuntimeLine = RuntimeRecord & { protocol: string; address: string; port: number; private_ready?: boolean; runtime_only?: boolean; installed?: boolean | null; listening?: boolean | null };
type RuntimeProxySnapshot = { items: RuntimeLine[]; forwards?: RuntimeRecord[]; service?: RuntimeProxyService | null; read_only?: boolean; failed?: boolean };
type RuntimeProxyService = { active?: boolean; state?: string; inventory_available?: boolean };
type RuntimeForwardSnapshot = { items: ForwardRule[]; service?: ForwardService | null; server_id?: string; read_only?: boolean; failed?: boolean };
type RuntimePosition = { x: number; y: number };
type MeshNode = { id: string; name: string; host: string; registered: boolean; location: string; kind?: string };
type RoutedMeshLink = { id: string; a: string; b: string; active?: boolean; locals?: Record<string, string>; label?: string };
type MeshEdge = { id: string; source: string; target: string; items?: TunnelRecord[]; kind?: string; active?: boolean; locals?: Record<string, string>; label?: string; unresolved?: boolean };
type MeshPairGroup = { key: string; a: string; b: string; tunnelEdges: MeshEdge[]; meshLinks: MeshEdge[]; tunnelIds: string[]; count: number; up: number; down: number; status: 'good' | 'partial' | 'down' | 'unknown' };
type SharedMeshSnapshot = SharedServerView & { source?: string; tunnels?: TunnelRecord[]; mesh_nodes?: Array<{ id: string; mesh_ip?: string; active?: boolean; routes?: number }>; mesh_links?: RoutedMeshLink[]; positions?: Record<string, RuntimePosition> };
type SharedMeshView = { available?: boolean; snapshot?: SharedMeshSnapshot };
type RuntimeState = {
 [key: string]: any;
 tunnels: TunnelRecord[];
 servers: RuntimeServer[];
 serverStatus: RuntimeStatus[];
 serverUpdateProgress: Record<string,{label:string;idleLabel:string;phase:'running'|'done';succeeded?:boolean}>;
 forwards: ForwardRule[];
 proxyLines: RuntimeLine[];
 proxyForwards: RuntimeRecord[];
 proxyStatusHost?: string;
 proxyReadOnly?: boolean;
 proxyStatusError?: boolean;
 xrayStatus: RuntimeProxyService | null;
 proxyXrayStatus: RuntimeProxyService | null;
 meshProxyForwards: RuntimeRecord[];
 role: string;
 page: string;
 routedMesh: RoutedMeshStatus | null;
 routedMeshBusy: boolean;
 haproxy: ForwardService | null;
 forwardStatusServer?: string;
 forwardReadOnly?: boolean;
 forwardStatusError?: boolean;
 panelUpdateStatus: { state?: string; latest_version?: string; update_available?: boolean } | null;
 username: string | null;
 mfaStatus: { required?: boolean; enabled?: boolean } | null;
 mfaChallenge: string | null;
 localGeo: { latitude?: number | string; longitude?: number | string; city?: string; country_name?: string } | null;
 sharedMeshView: SharedMeshSnapshot | null;
};
const routedMeshCacheKey='avatun.routed-mesh-status.v2';
function loadCachedRoutedMeshStatus():RoutedMeshStatus|null{try{const value=JSON.parse(localStorage.getItem(routedMeshCacheKey)||'null');return value&&Array.isArray(value.nodes)?value:null}catch{return null}}
function saveCachedRoutedMeshStatus(status:RoutedMeshStatus):void{try{localStorage.setItem(routedMeshCacheKey,JSON.stringify(status))}catch{}}
const $=<T extends Element = any>(s:string):T=>document.querySelector(s) as T,$$=<T extends Element = any>(s:string):T[]=>[...document.querySelectorAll<T>(s)],state:RuntimeState={tunnels:[],servers:[],serverStatus:[],serverUpdateProgress:{},sharedMeshView:null,meshLayout:{},localGeo:null,localGeoBusy:false,localGeoCheckedAt:0,forwards:[],proxyLines:[],proxyForwards:[],meshProxyForwards:[],routedMesh:loadCachedRoutedMeshStatus(),routedMeshBusy:false,xrayStatus:null,proxyXrayStatus:null,haproxy:null,panelUpdateStatus:null,role:'viewer',page:'overview',busy:false,mfaChallenge:null,mfaStatus:null,username:null};
const aiTokens = createAiTokens(document.querySelector<HTMLElement>('#aiTokensCard'), () => !$('#app').hidden && state.role === 'admin' && state.page === 'settings');
const page = createPageNavigator(state, {
 onPageChange:()=>{
  aiTokens.onPage();
  if (!panelVisible()) return;
  void refreshSelfRoute();
  syncResourceEvents();
  renderPageVisuals();
  if(state.page!=='accounts')adminWalletEditor.close();
  loadPasarGuardDirectory('admins');
  syncMmdView();
  if(canViewAvaUsers()) avaSubscriptions.open(); else avaSubscriptions.close();
  if(canViewAvaBilling()) {
   void avaBillingPage.open();
   mmdOwnerSection.hidden=false;
   if(mmdOwnerSection.open)mmdOwnerBilling.open();
  } else {
   avaBillingPage.close();
   mmdOwnerSection.hidden=true;
   mmdOwnerBilling.close();
  }
  if(!canViewAvaAdmins())avaWalletAdmin.close();
  if (state.page==='mesh') void loadRoutedMeshSnapshot();
 },
 refreshRoutedMeshStatus:()=>{if(state.page==='mesh')void loadRoutedMeshSnapshot()},
 renderOverviewGlobe:()=>renderOverviewGlobe(),
 loadMfaSecurity:()=>{void loadMfaSecurity()},
 loadPanelTls:()=>{void loadPanelTls()},
 loadAvaService:()=>{void loadAvaService()},
 loadTelegramSettings:()=>{void loadTelegramSettings()},
 loadGithubUpdate:()=>{void loadGithubUpdate()},
 loadGithubSettings:()=>{void loadGithubSettings()},
});
const { refreshSelfRoute } = createSelfRouteControls(api,()=>!$('#app').hidden&&state.role==='admin'&&state.page==='servers',()=>Boolean(state.sharedMeshView));
$('#serverRefresh')?.addEventListener('click',()=>{void refreshSelfRoute()});
const { renderServers } = createServerRenderer(state,()=>panelVersion());
let resourceEvents:EventSource|null=null;
let tunnelEventsConnected=false;
let tunnelLiveStatus:{start:()=>void;stop:()=>void}|null=null;
let latestTunnelLiveSnapshot:TunnelLiveSnapshot|null=null;
let restMonitor={tunnels:{} as MonitorCursor,servers:{} as MonitorCursor};
function stopResourceEvents():void{resourceEvents?.close();resourceEvents=null}
function applyResourceItems(items:RuntimeStatus[]):void{
 const merged=new Map(state.serverStatus.map(status=>[status.id,status]));
 for(const item of items||[])merged.set(item.id,{...(merged.get(item.id)||{}),...item});
 state.serverStatus=[...merged.values()];
 if(!panelVisible())return;
 if(state.page==='overview'){renderOverviewResources();renderOverviewServerSummary()}
 if(state.page==='traffic')renderTrafficDashboard(state);
}
function startResourceEvents():void{
 if(resourceEvents||['mfa_setup','mfa_verify'].includes(state.role))return;
 const stream=new EventSource('/api/v1/servers/resources/events');resourceEvents=stream;
 stream.addEventListener('resources',event=>{try{const data=JSON.parse((event as MessageEvent<string>).data) as {items?:RuntimeStatus[]};applyResourceItems(data.items||[])}catch(error){console.warn('resource event was invalid',error)}});
 stream.addEventListener('auth-expired',()=>{stopResourceEvents();showLogin()});
}
function panelVisible():boolean{return !document.hidden&&!$('#app').hidden&&!['mfa_setup','mfa_verify'].includes(state.role)}
function syncResourceEvents():void{
 if(panelVisible()&&['overview','traffic','servers'].includes(state.page))startResourceEvents();
 else stopResourceEvents();
}
function startLiveEvents():void{if(panelVisible()){syncResourceEvents();tunnelLiveStatus?.start()}}
function renderPageVisuals():void{
 if(state.page==='overview'){
  renderOverviewResources();renderOverviewServerSummary();renderOverviewTunnelSummary();renderOverviewGlobe();
  renderGraph($('#miniGraph'),720,330);
 }else if(state.page==='traffic')renderTrafficDashboard(state);
 else if(state.page==='tunnels'){renderTunnelCards();renderTunnelRows()}
 else if(state.page==='mesh')renderMeshGraph();
 else if(state.page==='servers')renderServers();
 else if(state.page==='accounts'&&state.role==='admin')void loadAccounts();
}
function stopLiveEvents():void{tunnelDetailGeneration++;stopResourceEvents();tunnelLiveStatus?.stop();tunnelEventsConnected=false;latestTunnelLiveSnapshot=null;restMonitor={tunnels:{},servers:{}}}
function api<T = Record<string, any>>(path:string, options:RequestInit = {}):Promise<T>{
 return requestJson<T>(path, options, (requestPath, status, payload) => {
  if(status===401 && requestPath!=='/api/v1/auth/pasarguard' && (requestPath!=='/api/v1/auth/mfa/verify'||payload.restart_login))showLogin();
  if(status===429 && requestPath==='/api/v1/auth/mfa/verify')showLogin();
 });
}
const { renderGithubUpdate, loadGithubUpdate, loadGithubSidebar, loadGithubSettings, checkPanelGithubUpdate, runPanelUpdate } = createGithubFeatures({state,api,page,panelVersion:()=>panelVersion(),refreshAll:()=>refreshAll(),renderServers:()=>renderServers()});
const { loadTelegramSettings } = createTelegramSettings(api);
const { loadPanelTls } = createPanelTlsSettings(api);
const { loadAvaService,syncMmdView,closeMmdView } = createAvaService(api,()=>!$('#app').hidden&&state.role==='admin'&&state.page==='service-users',()=>page('service-users'),
 ()=>{clearPasarGuardDirectory();loadPasarGuardDirectory('users')});
const { runServerUpdate, showServerUpdateDialog } = createServerUpdates({state,api,panelVersion:()=>panelVersion(),refreshAll:()=>refreshAll()});
const { loadMfaSecurity } = createMfaSecurity({state,api,page,refreshAll:()=>refreshAll()});
function showTunnelProgress(message:string):void{$('#tunnelProgressLabel').textContent=message;$('#tunnelProgress').hidden=false}
function hideTunnelProgress(){$('#tunnelProgress').hidden=true}
function errorMessage(error:unknown):string{return error instanceof Error?error.message:String(error)}
const { showLogin, signed, finishAuthentication } = createAuthentication({
 state,
 api,
 page,
 loadMfaSecurity,
 refreshAll,
 loadGithubSidebar,
 checkPanelGithubUpdate,
 renderGithubUpdate,
 panelVersion,
 onSigned:()=>{startLiveEvents();loadPasarGuardDirectory('users')},
 onLogout:()=>{aiTokens.close();closeMmdView();clearPasarGuardDirectory();avaSubscriptions.close();avaBillingPage.close();mmdOwnerSection.hidden=true;mmdOwnerBilling.close();avaWalletAdmin.close();adminWalletEditor.close();avaManager.close();stopLiveEvents()},
});
tunnelLiveStatus=createTunnelLiveStatus(snapshot=>{
 const tunnels=liveSnapshotCanApply(snapshot,restMonitor.tunnels),servers=liveSnapshotCanApply(snapshot,restMonitor.servers);
 if(tunnels||servers)applyTunnelLiveSnapshot(snapshot,{tunnels,servers});
},showLogin,(connected)=>{
 tunnelEventsConnected=connected;
 if(!connected)latestTunnelLiveSnapshot=null;
 if(!$('#app').hidden)$('#connection').textContent=connected?'● پایش زندهٔ تونل‌ها فعال است':'● اتصال زندهٔ تونل قطع شد؛ تلاش دوباره…';
});
$('#nav').onclick=(e:MouseEvent)=>{const b=(e.target as Element|null)?.closest<HTMLElement>('[data-page]');if(b?.dataset.page)page(b.dataset.page)};$$<HTMLElement>('[data-goto]').forEach(b=>b.onclick=()=>{if(b.dataset.goto)page(b.dataset.goto)});$('#refresh').onclick=refreshAll;$('#meshRefresh').onclick=()=>{void refreshAll();void refreshRoutedMeshStatus()};$('#tunnelRefresh').onclick=refreshAll;
const routedMeshCard=document.createElement('div');routedMeshCard.className='card mesh-routed-card';routedMeshCard.innerHTML='<div class="mesh-routed-head"><div class="mesh-routed-copy"><h2>مسیریابی بین سرورها</h2><p>مش WireGuard روی تونل‌های فعال موجود ساخته می‌شود.</p></div><div class="mesh-routed-actions"><button class="ghost" id="meshRoutedStatus">بازخوانی Mesh</button><button class="ghost" id="meshRoutedPlan">ساخت پیش‌نمایش مسیر</button><button id="meshRoutedApply" hidden>اعمال Mesh روی سرورها</button><button class="ghost" id="meshApplyJob" hidden>پیگیری عملیات Mesh</button></div></div><div id="meshRoutedPlanResult" class="mesh-routed-result">برای خواندن وضعیت زنده، «بازخوانی Mesh» را بزن. آخرین snapshot سرور مرکزی هنگام بازشدن نقشه نمایش داده می‌شود.</div>';const meshSection=document.querySelector('[data-page-view="mesh"] .mesh-redesign');if(meshSection){const meshWorkspace=meshSection.querySelector('.mesh-workspace');if(meshWorkspace)meshSection.insertBefore(routedMeshCard,meshWorkspace.nextSibling);else meshSection.append(routedMeshCard)}
const meshLegendItem=document.createElement('span');meshLegendItem.innerHTML='<i class="legend-line routed-mesh-key"></i> لینک مش';document.querySelector('.mesh-redesign .mesh-legend')?.prepend(meshLegendItem);
$('#meshRoutedPlan').onclick=async()=>{const button=$('#meshRoutedPlan'),output=$('#meshRoutedPlanResult');button.disabled=true;output.textContent='در حال خواندن وضعیت تونل‌ها و شبکه‌های سرورها…';try{const plan=await readRoutedMeshPlan(api,(phase)=>{output.textContent=`در حال تهیهٔ پیش‌نمایش Mesh: ${meshStatusPhaseLabel(phase)}…`});const routes=plan.nodes.map(node=>`<details><summary><b>${esc(node.id)}</b> · ${node.routes.length} مسیر · mesh <code>${esc(node.mesh_ip)}</code></summary><ul>${node.routes.map(route=>`<li><code>${esc(route.prefix)}</code> ← ${route.nexthops.map(hop=>`${esc(hop.via)} (${esc(hop.interface)})`).join('، ')}</li>`).join('')}</ul></details>`).join('');const warnings=(plan.warnings||[]).map(item=>`<li>${esc(item.server||item.tunnel||'شبکه')}: ${esc(item.reason)}</li>`).join('');const excluded=(plan.excluded_nodes||[]).map(id=>esc(id==='local'?'Core':id)).join('، ');const notices=(plan.notices||[]).map(item=>`<li>${esc(item.tunnel)} (${(item.servers||[]).map(esc).join('، ')}): ${esc(item.reason)}</li>`).join('');output.innerHTML=`<p><b>${plan.ready?'شبکهٔ مسیرپذیر آماده است':'پیش‌نمایش ناقص است'}</b> · ${plan.nodes.length} سرور · ${plan.eligible_tunnel_count} لینک L3 · ${plan.disconnected.length} زوج جدا از هم</p>${excluded?`<p>نودهای بدون مسیر پایه، خارج از Mesh: ${excluded}</p>`:''}${routes}${warnings?`<p>موارد نیازمند بررسی:</p><ul>${warnings}</ul>`:''}${notices?`<p>لینک‌های کنارگذاشته‌شده (صرفاً اطلاع):</p><ul>${notices}</ul>`:''}`;}catch(error){output.textContent=`ساخت پیش‌نمایش ناموفق بود: ${errorMessage(error)}`}finally{button.disabled=false}};
function meshStatusPhaseLabel(phase?:string):string{const[ key,...parts ]=String(phase||'mesh.status.phase.check_topology').split(':');return window.avatunLanguage?.t(key,{server:parts[0]||'',profile:parts.slice(1).join(':')})||key}
function meshStatusRepairHtml(status:RoutedMeshStatus):string {
 const ids=new Set(status.retryable_links||[]);
 if(!ids.size)return '';
 const name=(id:string)=>id==='local'?'سرور مرکزی':state.servers.find(server=>server.id===id)?.name||id;
 const affected=(status.links||[]).filter(link=>ids.has(link.id)).map(link=>`${name(link.a)} ↔ ${name(link.b)}`).join('، ');
 return `<div class="mesh-routed-issue"><span>${affected?`آزمون اتصال WireGuard برای ${esc(affected)} ناموفق بود`:`آزمون اتصال ${ids.size} لینک WireGuard ناموفق بود`}</span></div>`;
}
function rememberRoutedMeshStatus(status:RoutedMeshStatus,merge=false):boolean{
 const current=state.routedMesh;
 if(current?.publication!=null&&status.publication!=null&&status.publication<current.publication)return false;
 state.routedMesh=merge?{...(current||{nodes:[]}),...status,wireguard_removed:status.wireguard_removed}:status;
 saveCachedRoutedMeshStatus(state.routedMesh);
 return true;
}
function renderRoutedMeshStatus(status:RoutedMeshStatus|null,cached=false):void{if(status&&!cached)meshMaintenance.onStatus(status);const output=$('#meshRoutedPlanResult');if(output&&!meshMaintenance.isDeleting()){if(!status){output.className='mesh-routed-result';output.textContent='هنوز وضعیتی ذخیره نشده است. برای خواندن وضعیت زنده، «بازخوانی Mesh» را بزن.'}else if(status.wireguard_removed){output.className='mesh-routed-result';output.textContent='مش فعال WireGuard حذف شد؛ وضعیت نهایی نودها در حال بازخوانی است.'}else if(status.installed===false){output.className='mesh-routed-result is-incomplete';output.innerHTML=`<div class="mesh-routed-overview"><b>مش ساخته نشده است</b><span>هیچ پروفایل مش روی سرورها پیدا نشد</span>${cached?'<span class="pill warn">آخرین وضعیت ذخیره‌شده در این مرورگر</span>':''}</div>`}else if(Array.isArray(status.nodes)){const nodeCards=status.nodes.map((node)=>`<div class="mesh-routed-node"><b><bdi dir="ltr">${esc(node.id)}</bdi></b><code dir="ltr">${esc(node.mesh_ip)}</code><span class="pill ${node.active?'up':'down'}">${node.active===true?'مسیر تأیید شد':node.active===false?'مسیر تأیید نشد':'بررسی نشده'}</span></div>`).join(''),stale=status.stale_profiles?.length||0,routeDrift=status.nodes.filter((node)=>!node.configured).length,drift=stale?`${stale} پروفایل قدیمی باقی مانده`:routeDrift?`پیکربندی Mesh روی ${routeDrift} سرور با طرح فعلی همگام نیست`:'',age=status.age_seconds==null?'':`${Math.floor(status.age_seconds/60)} دقیقه پیش`,freshness=status.refreshing?'<span class="pill">در حال به‌روزرسانی در سرور مرکزی…</span>':status.stale?'<span class="pill warn">دادهٔ ذخیره‌شده قدیمی است</span>':status.updated_at?`<span class="mesh-routed-freshness">آخرین بررسی ${esc(age||'همین حالا')}</span>`:'';output.className=`mesh-routed-result ${status.applied?'is-ready':'is-incomplete'}${status.stale?' is-stale':''}`;output.innerHTML=`<div class="mesh-routed-overview"><span class="pill ${status.applied?'up':'warn'}">${status.state==='legacy'?'مش قدیمی؛ مهاجرت انجام نشده':status.state==='mixed'?(status.forwarding_verified?'مسیرهای WireGuard تأیید شد؛ مش قدیمی باقی است':'مهاجرت مش کامل نیست'):status.state==='unknown'?'وضعیت مش قابل تأیید نیست':status.applied?'مسیرهای مش WireGuard تأیید شد':'مسیرهای مش کامل تأیید نشد'}</span><span>${status.node_count??status.nodes.length} سرور</span><span>${status.active_link_count??0} از ${status.link_count??status.links?.length??0} لینک Mesh</span><span>${status.verified_route_count??0} از ${status.route_count??0} مسیر تأیید شد</span>${freshness}${status.last_error?`<span class="pill down">خطای آخرین به‌روزرسانی: ${esc(status.last_error)}</span>`:''}${cached?'<span class="pill warn">کش مرورگر</span>':''}${status.excluded_nodes?.length?`<span class="pill">خارج از Mesh: ${esc(status.excluded_nodes.map(id=>id==='local'?'Core':id).join('، '))}</span>`:''}${drift?`<span class="pill warn">${esc(drift)}</span>`:''}</div>${meshStatusRepairHtml(status)}<div class="mesh-routed-nodes">${nodeCards}</div>`}}renderMeshGraph();if(state.page==='forwards')renderForwards()}
let meshSnapshotRequest:Promise<boolean>|null=null;
function loadRoutedMeshSnapshot():Promise<boolean>{if(meshSnapshotRequest)return meshSnapshotRequest;meshSnapshotRequest=(async()=>{const output=$('#meshRoutedPlanResult');try{const snapshot=parseRoutedMeshEnvelope(await api('/api/v1/mesh/routed-status'));if(snapshot.status&&Array.isArray(snapshot.status.nodes)){rememberRoutedMeshStatus({...snapshot.status,stale:snapshot.stale,refreshing:snapshot.refreshing,updated_at:snapshot.updated_at??undefined,age_seconds:snapshot.age_seconds,last_error:snapshot.last_error});renderRoutedMeshStatus(state.routedMesh);if(snapshot.refreshing)void pollRoutedMeshCache()}else if(output){output.className='mesh-routed-result';output.textContent=snapshot.refreshing?'در حال آماده‌سازی نقشهٔ Mesh در سرور مرکزی…':'هنوز snapshotی آماده نیست؛ خواندن پس‌زمینه آغاز شد.';if(snapshot.refreshing)void pollRoutedMeshCache()}return true}catch(error){if(state.routedMesh){state.routedMesh={...state.routedMesh,stale:true};renderRoutedMeshStatus(state.routedMesh,true)}if(output){output.className=state.routedMesh?'mesh-routed-result is-incomplete is-stale':'mesh-routed-result is-error';if(!state.routedMesh)output.textContent=`دریافت snapshot Mesh ناموفق بود: ${errorMessage(error)}`}return false}})();meshSnapshotRequest=meshSnapshotRequest.finally(()=>{meshSnapshotRequest=null});return meshSnapshotRequest}
let meshCachePollRequest:Promise<void>|null=null;
function pollRoutedMeshCache():Promise<void>{if(meshCachePollRequest)return meshCachePollRequest;meshCachePollRequest=(async()=>{for(let attempt=0;attempt<30&&state.page==='mesh';attempt++){await new Promise(resolve=>window.setTimeout(resolve,2000));try{const snapshot=parseRoutedMeshEnvelope(await api('/api/v1/mesh/routed-status'));if(snapshot.status&&Array.isArray(snapshot.status.nodes)){rememberRoutedMeshStatus({...snapshot.status,stale:snapshot.stale,refreshing:snapshot.refreshing,updated_at:snapshot.updated_at??undefined,age_seconds:snapshot.age_seconds,last_error:snapshot.last_error});renderRoutedMeshStatus(state.routedMesh)}if(!snapshot.refreshing&&!state.routedMesh?.wireguard_removed)return}catch{return}}})();meshCachePollRequest=meshCachePollRequest.finally(()=>{meshCachePollRequest=null});return meshCachePollRequest}
async function refreshRoutedMeshStatus(verifiedStatus?:RoutedMeshStatus,live=true):Promise<void>{
 if(!live){
  if(verifiedStatus)state.routedMesh=verifiedStatus;
  renderRoutedMeshStatus(state.routedMesh,!!state.routedMesh);
  return;
 }
 if(verifiedStatus){
  if(rememberRoutedMeshStatus(verifiedStatus))renderRoutedMeshStatus(state.routedMesh);
  if(verifiedStatus.stale&&state.page==='mesh')void pollRoutedMeshCache();
  return;
 }
 if(state.routedMeshBusy)return;
 const button=$('#meshRoutedStatus'),output=$('#meshRoutedPlanResult');
 state.routedMeshBusy=true;
 if(button)button.disabled=true;
 if(output&&!meshMaintenance.isDeleting())output.textContent='در حال درخواست تازه‌سازی cache Mesh از سرور مرکزی…';
 const readLive=async()=>{
  const status=await readRoutedMeshStatus(api,(phase)=>{
   if(output&&!meshMaintenance.isDeleting())output.textContent=`در حال خواندن وضعیت Mesh: ${meshStatusPhaseLabel(phase)}…`;
  });
  rememberRoutedMeshStatus({...status,stale:false,refreshing:false,updated_at:Math.floor(Date.now()/1000),age_seconds:0,last_error:null});
  renderRoutedMeshStatus(state.routedMesh);
 };
 try{
  try{
   await api('/api/v1/mesh/routed-status',{method:'POST',body:'{}'});
   if(!await loadRoutedMeshSnapshot())await readLive();
   else if(state.page==='mesh')await pollRoutedMeshCache();
  }catch{await readLive()}
 }catch(error){
  if(output&&!meshMaintenance.isDeleting()){
   output.className=state.routedMesh?'mesh-routed-result is-incomplete is-stale':'mesh-routed-result is-error';
   output.textContent=`تازه‌سازی وضعیت Mesh ناموفق بود: ${errorMessage(error)}${state.routedMesh?' · cache موجود نمایش داده می‌شود.':''}`;
  }
  renderMeshGraph();
  if(state.page==='forwards')renderForwards();
 }finally{
  state.routedMeshBusy=false;
  if(button)button.disabled=false;
 }
}
const meshMaintenance=createMeshMaintenance({api,getRole:()=>state.role,refreshStatus:(status?:RoutedMeshStatus)=>refreshRoutedMeshStatus(status),t:(key,values)=>window.avatunLanguage?.t(key,values)||key});
$('#meshRoutedStatus').onclick=()=>{void refreshRoutedMeshStatus()};
const { renderForwards } = createForwardFeature({state,api,refreshAll:()=>refreshAll(),renderProxyLines:()=>renderProxyLines(),tunnelType});
function renderOverviewServerSummary():void{
 const {total,online}=overviewServerCounts(topologyServers(),state.serverStatus);
 $('#serverCount').textContent=String(total);
 $('#serverUp').textContent=online===null?'—':String(online);
 $('#overviewHeroServers').textContent=$('#serverUp').textContent;
}
function renderOverviewTunnelSummary():void{
 const groups=new Map<string,TunnelRecord[]>();
 for(const tunnel of state.tunnels){const group=groups.get(tunnel.id)||[];group.push(tunnel);groups.set(tunnel.id,group)}
 const rows=[...groups].slice(0,6).map(([id,all])=>{
  const peer=all.find(tunnel=>String(tunnel.server_id||'local')!=='local'),server=peer&&state.servers.find(item=>item.id===peer.server_id),label=server?.id||peer?.server_id||all.find(tunnel=>tunnel.server_id==='local')?.metadata?.outer_peer||'سرور مقابل',host=server?.host||peer?.metadata?.outer_local||'',type=[...new Set(all.map(tunnelType))].join(' + '),up=all.filter(tunnel=>tunnel.health?.state==='up').length,erspan=all.some(tunnel=>tunnel.metadata?.transport==='erspan'),monitorOnly=all.every(tunnel=>tunnel.health?.state==='monitor-only'),active=all.every(tunnel=>tunnel.live?.active!==false),health=up===all.length||(erspan&&up>0)?statusPill({state:'up'},active):monitorOnly?statusPill({state:'monitor-only'},active):up?'<span class="pill warn">پایش یک‌طرفه</span>':statusPill({state:'down'},active,tunnelInactiveReason(all)),rtts=all.map(tunnel=>tunnel.health?.rtt_ms).filter(value=>value!=null);
  return `<tr><td class="code"><bdi dir="ltr">${esc(id)}</bdi></td><td><bdi dir="ltr">${esc(type)}</bdi></td><td>${esc(label)}${host?`<br><small class="code"><bdi dir="ltr">${esc(host)}</bdi></small>`:''}</td><td>${health}</td><td class="code"><bdi dir="ltr">${rtts.length?esc(Math.max(...rtts))+' ms':'—'}</bdi></td></tr>`;
 });
 $('#overviewTunnels').innerHTML=rows.join('')||'<tr><td colspan="5" class="empty">تونلی برای پایش نیست.</td></tr>';
}
function applyTunnelLiveSnapshot(snapshot:TunnelLiveSnapshot, scope={tunnels:true,servers:true}):void{
 latestTunnelLiveSnapshot=snapshot;
 const updates=new Map((snapshot.tunnels||[]).map(item=>[`${item.server_id||'local'}|${item.id}`,item]));
 const servers=new Map((snapshot.servers||[]).map(server=>[server.id,server]));
 const merge=(tunnel:TunnelRecord):TunnelRecord=>{
  const update=updates.get(`${tunnel.server_id||'local'}|${tunnel.id}`);
  if(update)return {...tunnel,...(update.health?{health:update.health}:{}),...(update.live?{live:update.live}:{})};
  if(servers.get(String(tunnel.server_id||'local'))?.reachable===false)return {...tunnel,health:{state:'down',reachable:false,checked_at:snapshot.checked_at,probe_error:'سرور مقابل در دسترس نیست'},live:{active:false}};
  return tunnel;
 };
 if(scope.tunnels&&!state.sharedMeshView)state.tunnels=state.tunnels.map(merge);
 if(scope.servers)state.serverStatus=state.serverStatus.map(server=>{const live=servers.get(server.id);return {...server,...(live?.reachable!==undefined?{reachable:live.reachable}:{}),...(server.tunnels?{tunnels:server.tunnels.map(merge)}:{})}});
 if(scope.tunnels&&!state.sharedMeshView&&snapshot.mesh&&rememberRoutedMeshStatus(snapshot.mesh,true)&&state.page==='mesh'){
  if(!meshMaintenance.isDeleting()&&!meshMaintenance.isBuilding())renderRoutedMeshStatus(state.routedMesh);
  if(snapshot.mesh.wireguard_removed)void pollRoutedMeshCache();
 }
 $('#tunnelCount').textContent=String(new Set(state.tunnels.map(tunnel=>tunnel.id)).size);
 $('#tunnelUp').textContent=String(new Set(state.tunnels.filter(tunnel=>!tunnel.desired_update?.pending&&tunnel.health?.state==='up').map(tunnel=>tunnel.id)).size);
 if (state.page==='overview'){renderOverviewServerSummary();renderOverviewTunnelSummary()}
 else if (state.page==='tunnels'){renderTunnelCards();renderTunnelRows()}
 else if (state.page==='mesh')renderMeshGraph();
 else if (state.page==='servers')renderServers();
}
let tunnelDetailGeneration=0;
function loadLocalTunnelDetails(inventory:TunnelRecord[],generation:number):void{
 const pending=inventory.filter(row=>String(row.server_id||'local')==='local').map(row=>row.id);
 const work=async()=>{
  while(pending.length&&generation===tunnelDetailGeneration&&!state.sharedMeshView&&!$('#app').hidden){
   const id=pending.shift()!;
   const detail=await api<TunnelRecord>('/api/v1/tunnels/'+encodeURIComponent(id),{signal:AbortSignal.timeout(6000)}).catch(()=>null);
   if(!detail||generation!==tunnelDetailGeneration||state.sharedMeshView||$('#app').hidden)continue;
   state.tunnels=state.tunnels.map(row=>row.server_id==='local'&&row.id===id?{
    ...row,live:detail.live??row.live,interface_addresses:detail.interface_addresses??row.interface_addresses,
    tun_addresses:detail.tun_addresses??row.tun_addresses,
   }:row);
  }
 };
 if(!pending.length)return;
 void Promise.all(Array.from({length:Math.min(4,pending.length)},work)).then(()=>{
  if(generation!==tunnelDetailGeneration||state.sharedMeshView||$('#app').hidden)return;
  if(state.page==='tunnels')renderTunnelRows();
  if(state.page==='overview')renderOverviewTunnelSummary();
 });
}
async function refreshAll(){meshMaintenance.syncRole();if(state.busy)return;state.busy=true;const generation=++tunnelDetailGeneration;$('#connection').textContent='در حال همگام‌سازی…';try{const mapOnly=state.page==='mesh';const proxyHost=$('#proxyForwardServer')?.value||'local';const forwardHost=$('#forwardServer')?.value||'local';const [t,s,ss,ff,df,pl,pf,mf,mv,ml]=await Promise.all([api<MonitorCursor & {items:TunnelRecord[]}>('/api/v1/tunnels/snapshot'),api<{items:RuntimeServer[]}>('/api/v1/servers'),api<MonitorCursor & {items:RuntimeStatus[]}>('/api/v1/servers/status').catch(():MonitorCursor & {items:RuntimeStatus[]}=>({items:[]})),!mapOnly&&state.role==='admin'?api<RuntimeForwardSnapshot>('/api/v1/forwards?view=host-status&server_id='+encodeURIComponent(forwardHost)).catch(():RuntimeForwardSnapshot=>({items:[],service:null,failed:true})):Promise.resolve(null),!mapOnly&&state.role==='admin'?api<{items:ForwardRule[]}>('/api/v1/forwards').catch(()=>({items:[]})):Promise.resolve({items:[]}),state.role==='admin'?api<RuntimeProxySnapshot>(mapOnly?'/api/v1/proxy-lines?view=map':'/api/v1/proxy-lines?view=host-status').catch(():RuntimeProxySnapshot=>({items:[],service:null,failed:true})):Promise.resolve(null),!mapOnly&&state.role==='admin'&&proxyHost!=='local'?api<{items:RuntimeRecord[];service?:RuntimeProxyService}>('/api/v1/proxy-forwards?server_id='+encodeURIComponent(proxyHost)).catch(()=>({items:[],service:{state:'unreachable'}})):Promise.resolve(null),state.role==='admin'?api<{items:RuntimeRecord[]}>('/api/v1/proxy-forwards?server_id=all').catch(()=>({items:[]})):Promise.resolve({items:[]}),api<SharedMeshView>('/api/v1/mesh/shared-view').catch(():SharedMeshView=>({available:false})),api<{positions?:Record<string,RuntimePosition>}>('/api/v1/mesh/layout').catch(()=>null)]);const previousStatus=new Map(state.serverStatus.map(value=>[value.id,value]));
const settingsByServer=new Map(s.items.map(value=>[value.id,value]));
state.serverStatus=ss.items.map(value=>{
  const previous=previousStatus.get(value.id),settings=settingsByServer.get(value.id);
  return {...value,resources:previous?.resources,
    telegram_resources_enabled:value.telegram_resources_enabled??settings?.telegram_resources_enabled??previous?.telegram_resources_enabled,
    telegram_resource_metrics:value.telegram_resource_metrics??settings?.telegram_resource_metrics??previous?.telegram_resource_metrics};
});
state.tunnels=t.items;state.servers=s.items;state.dashboardForwards=df.items||[];if(ff){state.forwards=ff.items||[];state.haproxy=ff.service||null;state.forwardStatusServer=ff.server_id||forwardHost;state.forwardReadOnly=Boolean(ff.read_only);state.forwardStatusError=Boolean(ff.failed)}if(pl){state.proxyLines=pl.items||[];if(!mapOnly){state.xrayStatus=pl.service||null;state.proxyReadOnly=Boolean(pl.read_only);state.proxyStatusError=Boolean(pl.failed)||pl.service?.inventory_available!==true;state.proxyStatusHost=proxyHost;state.proxyForwards=proxyHost==='local'?pl.forwards||[]:pf?.items||[];state.proxyXrayStatus=proxyHost==='local'?state.xrayStatus:pf?.service||null;}}state.meshProxyForwards=mf.items||[];state.sharedMeshView=mv?.available&&mv?.snapshot?.source==='central'?mv.snapshot:null;if(state.sharedMeshView){const snap=state.sharedMeshView;state.tunnels=snap.tunnels||[];state.routedMesh={nodes:snap.mesh_nodes||[],links:snap.mesh_links||[]};if(mapOnly){state.proxyLines=[];state.meshProxyForwards=[]}meshPositions={...(snap.positions||{})}}else if(ml){const positions=ml.positions||{};if(Object.keys(positions).length)meshPositions={...positions}}render();
restMonitor={
 tunnels:{monitor_epoch:t.monitor_epoch,revision:t.revision},
 servers:{monitor_epoch:ss.monitor_epoch,revision:ss.revision},
};
const live=latestTunnelLiveSnapshot;
if(tunnelEventsConnected&&live){
 const newerTunnels=liveSnapshotIsNewer(live,t),newerServers=liveSnapshotIsNewer(live,ss);
 if(newerTunnels||newerServers)applyTunnelLiveSnapshot(live,{tunnels:newerTunnels,servers:newerServers});
}
if(!mapOnly&&!state.sharedMeshView&&['tunnels','overview'].includes(state.page))loadLocalTunnelDetails(state.tunnels,generation);void refreshLocalGeo();$('#connection').textContent=tunnelEventsConnected?'● پایش زندهٔ تونل‌ها فعال است':'● پایش فعال · منابع زنده، وضعیت تونل هر ۱۰ ثانیه';$('#globalError').textContent=''}catch(e){$('#connection').textContent='● اتصال ناموفق';$('#globalError').textContent=errorMessage(e)}finally{state.busy=false}}
async function refreshLocalGeo(){if(state.localGeoBusy||Date.now()-state.localGeoCheckedAt<300000)return;state.localGeoBusy=true;try{const result=await api('/api/v1/geoip/local');state.localGeo=result;renderOverviewGlobe()}catch{}finally{state.localGeoBusy=false;state.localGeoCheckedAt=Date.now()}}
const { renderOverviewResources } = createOverviewResources({ state, getPositions:()=>meshPositions });
const { renderOverviewGlobe } = createOverviewGlobe(state);
function renderProxyLines(){
 const endpoint=(host:string,port:number)=>host?.includes(':')?`[${host}]:${port??''}`:`${host??''}:${port??''}`;
 const pill=(label:string,up=false)=>`<span class="pill ${up?'up':'warn'}">${esc(label)}</span>`;
 const status=(item:RuntimeRecord,service:RuntimeProxyService|null,isLine=false)=>{
  if(isLine&&item.private_ready===false)return pill('تنظیمات خصوصی در دسترس نیست');
  if(item.installed===false)return pill('اعمال نشده');
  if(['inactive','failed'].includes(service?.state||''))return pill('سرویس متوقف');
  if(item.listening===true)return pill('شنود فعال',true);
  if(item.listening===false)return pill('شنود تأیید نشد');
  if(item.installed)return pill('اعمال‌شده · اتصال مقصد تست نشده');
  return pill('وضعیت نامشخص');
 };
 const localStatus=$('#xrayServiceState');
 const localInventory=proxyServicePresentation(state.xrayStatus,{
  inventoryError:state.proxyStatusError,
  configuredCount:state.proxyStatusHost==='local'?state.proxyLines.length+state.proxyForwards.length:undefined,
 });
 localStatus.className='pill '+localInventory.tone;
 localStatus.textContent='Xray روی این سرور: '+localInventory.label;
 const notice=$('#proxyInventoryNotice');
 notice.hidden=!state.proxyReadOnly&&!state.proxyStatusError;
 notice.textContent=state.proxyStatusError?'خواندن وضعیت کامل Xray روی این سرور ممکن نشد.'
  :'خط‌ها و فورواردهای اعمال‌شده از پنل دیگر اینجا فقط نمایش داده می‌شوند. برای تغییر از همان پنل استفاده کن.';
 const lineSelect=$('#proxyForwardLine'),selectedLine=lineSelect.value;
 lineSelect.innerHTML='<option value="">انتخاب خط</option>'+state.proxyLines.filter(line=>!line.runtime_only&&line.private_ready!==false).map(line=>`<option value="${esc(line.id)}">${esc(line.id)} · ${esc(line.protocol)} · ${esc(endpoint(line.address,line.port))}</option>`).join('');
 lineSelect.value=selectedLine;
 const serverSelect=$('#proxyForwardServer'),selectedServer=serverSelect.value;
 serverSelect.innerHTML='<option value="local">این سرور</option>'+state.servers.map(server=>`<option value="${esc(server.id)}">${esc(server.id)} · ${esc(server.host)}</option>`).join('');
 serverSelect.value=[...serverSelect.options].some(option=>option.value===selectedServer)?selectedServer:'local';
 const localLocked=Boolean(state.proxyReadOnly||state.proxyStatusError);
 const setReadOnly=(selector:string,readOnly:boolean)=>{const button=$<HTMLButtonElement>(selector);button.dataset.readOnly=String(readOnly);button.disabled=readOnly||button.dataset.busy==='true'};
 setReadOnly('#proxyLineSubmit',localLocked);
 setReadOnly('#proxyForwardSubmit',serverSelect.value==='local'&&localLocked);
 $('#proxyLineRows').innerHTML=state.proxyLines.map(line=>`<tr><td class="code">${esc(line.id)}<br><small>${esc(line.label||'')}</small></td><td>${esc(line.protocol)}</td><td class="code">${esc(endpoint(line.address,line.port))}</td><td>${status(line,state.xrayStatus,true)}</td><td>${line.runtime_only||localLocked||line.private_ready===false?'<small>فقط نمایش</small>':`<button class="danger" data-proxy-line-delete="${esc(line.id)}">حذف</button>`}</td></tr>`).join('')||`<tr><td colspan="5" class="empty">${state.proxyStatusError?'فهرست خط‌ها در دسترس نیست.':'روی این سرور خطی تعریف نشده است.'}</td></tr>`;
 const selected=state.proxyStatusHost===serverSelect.value,forwardService=selected?state.proxyXrayStatus:null;
 const forwardBadge=$('#proxyForwardServiceState');
 const forwardInventory=serverSelect.value==='local'&&selected?localInventory:proxyServicePresentation(forwardService,{pending:!selected});
 forwardBadge.className='pill '+forwardInventory.tone;
 forwardBadge.textContent='Xray روی سرور شنود: '+forwardInventory.label;
 const items=selected?state.proxyForwards:[];
 $('#proxyForwardRows').innerHTML=items.map(item=>{
  const serverId=item.server_id||'local';
  const readOnly=Boolean(item.runtime_only||(serverId==='local'&&localLocked));
  return `<tr><td class="code">${esc(item.id)}</td><td>${esc(serverId==='local'?'این سرور':serverId)}</td><td class="code">${esc(endpoint(item.listen_ip,item.listen_port))} · ${esc(String(item.network||'').toUpperCase())}</td><td class="code">${esc(endpoint(item.target_host,item.target_port))}</td><td>${esc(item.line_id)}</td><td>${status(item,forwardService)}</td><td>${readOnly?'<small>فقط نمایش</small>':`<button class="danger" data-proxy-forward-delete="${esc(item.id)}" data-server="${esc(serverId)}">حذف</button>`}</td></tr>`;
 }).join('')||`<tr><td colspan="7" class="empty">${!selected?'در حال دریافت فهرست…':(serverSelect.value==='local'?state.proxyStatusError:!forwardService||forwardService.state==='unreachable')?'فهرست فورواردها در دسترس نیست.':'روی این سرور فوروارد Xray ثبت نشده است.'}</td></tr>`;
}
function pendingFailureNotice(id:string):string{const label=pendingTunnelDesiredLabel(state.tunnels.filter(tunnel=>tunnel.id===id));return label?`\nIP مطلوب (هنوز اعمال‌نشده): ${label} · runtime تأیید نشده است.`:''}
function render(){
 const ids=new Set(state.tunnels.map(t=>t.id)),up=new Set(state.tunnels.filter(t=>!t.desired_update?.pending&&t.health?.state==='up').map(t=>t.id));
 $('#tunnelCount').textContent=String(ids.size);$('#tunnelUp').textContent=String(up.size);
 if(state.page!=='servers')renderServers();
 const serverOptions='<option value="local">سرور پنل</option>'+state.servers.map(s=>`<option value="${esc(s.id)}">${esc(s.id)} · ${esc(s.host)}</option>`).join('');for(const [sel,def] of [[$('#serverASelect'),'local'],[$('#serverBSelect'),state.servers[0]?.id||'']]){const old=sel.value;sel.innerHTML=serverOptions;sel.value=[...sel.options].some(o=>o.value===old)?old:def}const forwardServer=$('#forwardServer'),oldForwardServer=forwardServer.value;forwardServer.innerHTML='<option value="local">'+(state.sharedMeshView?'این سرور':'سرور مرکزی پنل')+'</option>'+state.servers.map(s=>`<option value="${esc(s.id)}">${esc(s.id)} · ${esc(s.host)}</option>`).join('');forwardServer.value=[...forwardServer.options].some(o=>o.value===oldForwardServer)?oldForwardServer:'local';$('#nav [data-page=forwards]').hidden=state.role!=='admin';$('#nav [data-page=settings]').hidden=state.role!=='admin';$('#nav [data-page=proxy-lines]').hidden=state.role!=='admin';if(panelVisible())renderPageVisuals()}
function renderTunnelCards(){const groups=new Map<string,TunnelRecord[]>();for(const t of state.tunnels){const id=t.id||'unknown',list=groups.get(id)||[];list.push(t);groups.set(id,list)}const query=($('#meshSearch')?.value||'').trim().toLocaleLowerCase('fa-IR'),cards=[...groups].filter(([id,all])=>!query||`${id} ${all.map(tunnelType).join(' ')} ${all.map(t=>state.servers.find(server=>server.id===t.server_id)?.name||t.server_id||'سرور مرکزی').join(' ')} ${all.map(t=>t.metadata?.peer||t.metadata?.outer_peer||'').join(' ')}`.toLocaleLowerCase('fa-IR').includes(query)).map(([id,all])=>{const nodes=[...new Map(all.map(t=>[String(t.server_id||'local'),t])).values()],local=nodes.find(t=>String(t.server_id||'local')==='local')||nodes[0],remote=nodes.find(t=>t!==local),server=remote&&state.servers.find(s=>s.id===remote.server_id),host=server?.host||remote?.metadata?.outer_local||remote?.metadata?.peer||local?.metadata?.outer_peer||local?.metadata?.peer||'مقصد ثبت‌شده',serverName=server?.name||server?.id||remote?.server_id||'مقصد تونل',pairKey=remote?[String(local?.server_id||'local'),String(remote.server_id||'local')].sort().join('|'):'',type=[...new Set(all.map(tunnelType))].join(' + '),desiredLabel=pendingTunnelDesiredLabel(all),pending=Boolean(all.some(t=>t.desired_update?.pending)),isUp=!pending&&all.some(t=>t.health?.state==='up'),live=all.every(t=>t.live?.active!==false),rtts=all.map(t=>t.health?.rtt_ms).filter(x=>x!=null),rtt=rtts.length?Math.max(...rtts):null,localIp=tunnelEndpointIp(local)||'—',remoteIp=tunnelEndpointIp(remote)||local?.health?.interface_peer_ip||local?.health?.tun_peer_ip||'—',direction=tunnelType(local).startsWith('Backhaul')?(local?.mode==='client'?'دایرکت':'ریورس'):'دوطرفه',status=pending?'<span class="pill warn">IP مطلوب اعمال‌نشده · runtime تأییدنشده</span>':statusPill({state:isUp?'up':all.some(t=>t.health?.state==='down')?'down':'monitor-only'},live,tunnelInactiveReason(all)),menus=`<select aria-label="عملیات تونل ${esc(id)} روی همه سرورها" data-tunnel="${esc(id)}"><option value="">عملیات تونل</option><option value="edit">ویرایش تنظیمات</option><option value="logs">گزارش سرویس</option><option value="start">شروع هر دو سمت</option><option value="restart">بازسازی و راه‌اندازی مجدد هر دو سمت</option><option value="stop">توقف هر دو سمت</option><option value="delete">حذف هر دو سمت</option></select>`;return `<article class="tunnel-card ${isUp?'':'is-down'}"><div class="tunnel-card-top"><button type="button" class="tunnel-peer mesh-pair-select" ${pairKey?`data-mesh-select-pair="${esc(pairKey)}"`:"disabled"}><span class="tunnel-led"></span><span class="tunnel-peer-name">${esc(serverName)}</span><span class="tunnel-peer-host">${esc(host)}</span></button><div class="tunnel-badges"><span class="tunnel-badge">${esc(type)}</span><span class="tunnel-badge type">${esc(direction)}</span></div></div><div class="tunnel-card-bottom"><div class="tunnel-metrics">${status}<span>${rtt===null?'—':esc(rtt)+' ms'}</span><span class="muted">${esc(id)}</span></div><div class="tunnel-detail"><b>موجودی فعلی:</b> <span dir="ltr">${esc(localIp)}</span> ⇄ <span dir="ltr">${esc(remoteIp)}</span></div>${pending?`<div class="tunnel-detail"><b>IP مطلوب (اعمال‌نشده):</b> ${esc(desiredLabel||'هنوز اعمال نشده')}</div>`:''}</div><div class="tunnel-card-actions">${menus}</div></article>`}).join('');$('#tunnelCards').innerHTML=cards||`<div class="empty">${query?'تونلی با این جست‌وجو پیدا نشد.':'هنوز تونلی ثبت نشده است.'}</div>`}
const meshLayoutKey='tunnelmgr.mesh.layout.v2',meshZoomStorage='tunnelmgr.mesh.zoom.v1';
const mesh3dStorage='tunnelmgr.mesh.3d.v1';
let mesh3d=(()=>{try{return localStorage.getItem(mesh3dStorage)!=='false'}catch{return true}})();
function applyMesh3d(){const canvas=$('.mesh-canvas'),button=$('#mesh3dToggle');canvas?.classList.toggle('is-3d',mesh3d);if(button){button.textContent=mesh3d?'حالت دوبعدی':'حالت سه‌بعدی';button.setAttribute('aria-pressed',String(mesh3d))}}
let meshPositions:Record<string,RuntimePosition>=(()=>{try{return JSON.parse(localStorage.getItem(meshLayoutKey)||'{}') as Record<string,RuntimePosition>}catch{return {}}})();
let meshZoom=(()=>{try{const z=Number(localStorage.getItem(meshZoomStorage));return Number.isFinite(z)&&z>=.55&&z<=1.4?z:1}catch{return 1}})();
function setMeshZoom(value:number):void{meshZoom=Math.round(Math.max(.55,Math.min(1.4,value))*100)/100;try{localStorage.setItem(meshZoomStorage,String(meshZoom))}catch{}renderMeshGraph()}
let meshLayoutSaveTimer=0;
async function syncMeshLayout(){if(!['admin','operator'].includes(state.role)||state.sharedMeshView)return;const validIds=new Set(['local',...state.servers.map(server=>String(server.id))]),positions=Object.fromEntries(Object.entries(meshPositions).filter(([id,point])=>validIds.has(id)&&point&&Number.isFinite(Number(point.x))&&Number.isFinite(Number(point.y))).map(([id,point])=>[id,{x:Math.max(0,Math.min(1520,Number(point.x))),y:Math.max(0,Math.min(5000,Number(point.y)))}]));try{const saved=await api('/api/v1/mesh/layout',{method:'POST',body:JSON.stringify({positions})});state.meshLayout=saved.positions||positions;return true}catch(error){console.warn('Mesh layout sync failed:',error);return false}}
function saveMeshPositions(sync=false){try{localStorage.setItem(meshLayoutKey,JSON.stringify(meshPositions))}catch{}if(sync&&!state.sharedMeshView&&['admin','operator'].includes(state.role)){clearTimeout(meshLayoutSaveTimer);meshLayoutSaveTimer=setTimeout(()=>void syncMeshLayout(),350)}}
function meshTunnelTone(items:TunnelRecord[]):string{
 const types=[...new Set(items.map(tunnelType))].join(' ');
 if(/WireGuard|OpenVPN|Backhaul/.test(types))return 'vpn';
 if(/IPsec|ESP/.test(types))return 'secure';
 return 'gre';
}
function renderMeshSummary(edges:MeshEdge[]):void{
 const online=1+state.serverStatus.filter(x=>x.id!=='local'&&x.reachable).length;
 const tunnelEdges=edges.filter(e=>!e.kind),healthy=tunnelEdges.filter(e=>(e.items||[]).some(t=>t.health?.state==='up')).length;
 const meshEdges=edges.filter(e=>e.kind==='routed-mesh'),meshActive=meshEdges.filter(e=>e.active).length;
 const rtts=tunnelEdges.flatMap(e=>(e.items||[]).map(t=>Number(t.health?.rtt_ms)).filter(Number.isFinite));
 const avg=rtts.length?(rtts.reduce((a,b)=>a+b,0)/rtts.length).toFixed(1)+' ms':'—';
 $('#meshSummary').innerHTML=`<div class="mesh-stat"><div><span class="mesh-stat-label">سرورهای آنلاین</span><b>${online} از ${state.servers.length+1}</b></div><i class="mesh-stat-icon">▣</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">لینک‌های WireGuard Mesh</span><b>${state.routedMesh?`${meshActive} از ${meshEdges.length}`:'خواندن وضعیت…'}</b></div><i class="mesh-stat-icon">⟷</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">تونل‌های زیرساخت برقرار</span><b>${healthy} از ${tunnelEdges.length}</b></div><i class="mesh-stat-icon">●</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">خط‌ها · فورواردها</span><b>${state.proxyLines.length} · ${state.meshProxyForwards.length}</b></div><i class="mesh-stat-icon">◷</i></div>`;
}
function meshNodeLayout(kind:string):{height:number;y:number;labelY:number;top:number;bottom:number}{
 const height=kind==='iran'?165:kind==='central'?230:197.5;
 return {height,y:-height/2,labelY:height/2-2,top:-height/2+4,bottom:height/2+66};
}
function meshServerArt(kind:string):string{
 const layout=meshNodeLayout(kind);
 return `<image class="mesh-node-art" href="/assets/mesh-${kind}.svg" x="-100" y="${layout.y}" width="200" height="${layout.height}" preserveAspectRatio="xMidYMid meet"/>`;
}
function meshEdgeInnerStatus(edge:MeshEdge):{addresses:string;probe:string;kind:string}{
 const items=edge.items||[],a=items.find(t=>String(t.server_id||'local')===edge.source),b=items.find(t=>String(t.server_id||'local')===edge.target),ah=a?.health||{},bh=b?.health||{},left=ah.interface_local_ip||ah.tun_local_ip||bh.interface_peer_ip||bh.tun_peer_ip||'',right=bh.interface_local_ip||bh.tun_local_ip||ah.interface_peer_ip||ah.tun_peer_ip||'',addresses=left&&right?`${left} ⇄ ${right}`:left||right||'',health=items.map(t=>t.health||{}),rtts=health.map(h=>Number(h.rtt_ms)).filter(Number.isFinite),states=health.map(h=>h.state||'');
 let probe=states.includes('down')||states.includes('error')?'پینگ ناموفق':rtts.length?`پینگ ${Math.max(...rtts).toFixed(1)} ms`:states.includes('up')?'پروب برقرار':addresses?'در انتظار پینگ':'پینگ ممکن نیست';
 if(!addresses)probe='IP داخلی رابط پیدا نشد · پینگ ممکن نیست';
 else if(!(left&&right))probe='جفت IP داخلی رابط ناقص · پینگ نامطمئن';
 return {addresses:addresses||'IP داخلی رابط پیدا نشد',probe,kind:'داخلی'};
}
let meshPairGroups:MeshPairGroup[]=[];
function meshSearchNodeIds(allNodes:MeshNode[],groups:MeshPairGroup[]):Set<string>{
 const query=($('#meshSearch')?.value||'').trim().toLocaleLowerCase('fa-IR');
 if(!query)return new Set(allNodes.map(node=>node.id));
 const matches=new Set(allNodes.filter(node=>`${node.name} ${node.id} ${node.host} ${state.routedMesh?.nodes?.find((item)=>item.id===node.id)?.mesh_ip||''}`.toLocaleLowerCase('fa-IR').includes(query)).map(node=>node.id));
 for(const group of groups){const tunnelHit=group.tunnelIds?.some(id=>id.toLocaleLowerCase('fa-IR').includes(query)||state.tunnels.filter(tunnel=>tunnel.id===id).some(tunnel=>tunnelType(tunnel).toLocaleLowerCase('fa-IR').includes(query)))||group.meshLinks?.some(link=>String(link.label||'WireGuard Mesh').toLocaleLowerCase('fa-IR').includes(query));if(tunnelHit){matches.add(group.a);matches.add(group.b)}}
 if(!matches.size)return matches;
 const direct=new Set(matches);for(const group of groups)if(direct.has(group.a)||direct.has(group.b)){matches.add(group.a);matches.add(group.b)}
 return matches;
}
function renderMeshMatrix(allNodes:MeshNode[]):void{
 const box=$('#meshMatrixView');if(!box)return;
 const visible=meshSearchNodeIds(allNodes,meshPairGroups),nodes=allNodes.filter(node=>visible.has(node.id));
 const groupByKey=new Map(meshPairGroups.map(group=>[group.key,group]));
 const rows=nodes.map(a=>`<tr><th scope="row" title="${esc(a.name)}"><button class="mesh-matrix-server ${selectedMeshNode===a.id?'selected':''}" type="button" data-mesh-select-node="${esc(a.id)}">${esc(a.name)}</button></th>${nodes.map(b=>{if(a.id===b.id)return '<td><button class="mesh-matrix-cell" type="button" disabled aria-label="همان سرور">—</button></td>';const group=groupByKey.get([a.id,b.id].sort().join('|'));if(!group)return '<td><button class="mesh-matrix-cell" type="button" disabled aria-label="ارتباطی ثبت نشده">·</button></td>';const selected=selectedMeshPair===group.key&&!selectedMeshNode;return `<td><button class="mesh-matrix-cell ${group.status} ${selected?'selected':''}" type="button" data-mesh-select-pair="${esc(group.key)}" aria-label="${esc(a.name)} و ${esc(b.name)}: ${group.count} تونل، ${group.up} برقرار">${group.count}</button></td>`}).join('')}</tr>`).join('');
 const headings=nodes.map(node=>`<th scope="col" title="${esc(node.name)}"><button class="matrix-col-label ${selectedMeshNode===node.id?'selected':''}" type="button" data-mesh-select-node="${esc(node.id)}">${esc(node.name)}</button></th>`).join('');
 box.innerHTML=nodes.length?`<table class="mesh-matrix" aria-label="ماتریس ارتباط ${nodes.length} سرور"><thead><tr><th scope="col" class="matrix-corner">سرور / کد رنگ</th>${headings}</tr></thead><tbody>${rows}</tbody></table>`:'<div class="empty">سروری با این جست‌وجو پیدا نشد.</div>';
}
function topologyServers(){return state.sharedMeshView ? (state.sharedMeshView.nodes || []).filter(node=>node.id!=='local') : state.servers}
function renderMeshGraph():void{
 const svg=$<SVGSVGElement>('#meshGraph');const shared=!!state.sharedMeshView,root=document.querySelector('[data-page-view="mesh"] .mesh-redesign');root?.classList.toggle('shared-mesh-mode',shared);svg.classList.toggle('shared-readonly',shared);document.querySelectorAll<HTMLElement>('[data-page-view="mesh"] .mesh-tools,[data-page-view="mesh"] .mesh-view-toolbar,[data-page-view="mesh"] .mesh-hint,.mesh-routed-card').forEach(el=>el.hidden=shared);const inspector=$('#meshInspector');if(inspector)inspector.hidden=shared;
 const records=new Map<string,TunnelRecord[]>(),nodes=new Map<string,MeshNode>();
 const addNode=(id:string,name:string,host:string,registered=true,location='abroad'):void=>{if(!nodes.has(id))nodes.set(id,{id,name,host,registered,location})};
 addNode('local','سرور مرکزی',$('#panelHost').value.trim()||'سرور پنل');
 for(const server of topologyServers())addNode(server.id,server.name||server.id,server.host,true,server.location||'abroad');
 for(const tunnel of state.tunnels){const list=records.get(tunnel.id)||[];list.push(tunnel);records.set(tunnel.id,list)}
 const edges=[];
 for(const [id,items] of records){
  const endpoints=[...new Map(items.map(t=>[String(t.server_id||'local'),t])).values()];
  if(endpoints.length>1){for(let i=1;i<endpoints.length;i++)edges.push({id,source:String(endpoints[0].server_id||'local'),target:String(endpoints[i].server_id||'local'),items})}
  else{const item=endpoints[0],source=String(item.server_id||'local'),meta=item.metadata||{};let host=meta.outer_peer||meta.peer||'';if(host.includes(':'))host=host.split(':')[0];let target=[...nodes.values()].find(n=>n.host===host)?.id;if(!target){target=host?'peer-'+host:'peer-'+id;addNode(target,host||'Peer نامشخص',host||'آدرس ثبت‌نشده',false)}edges.push({id,source,target,items,unresolved:!nodes.get(target)?.registered})}
 }
 for(const link of state.routedMesh?.links||[]){if(!nodes.has(link.a)||!nodes.has(link.b))continue;const inner=link.locals||{};edges.push({id:'mesh-'+link.id,source:link.a,target:link.b,kind:'routed-mesh',active:link.active??undefined,locals:inner,label:`WireGuard Mesh · ${inner[link.a]||'—'} ⇄ ${inner[link.b]||'—'}`})}
 const lineNodes=new Map<string,string>();
 const ensureLineNode=(lineId:string):string=>{const id='proxy-line:'+lineId;let node=nodes.get(id);if(!node){const line=state.proxyLines.find(item=>item.id===lineId);node={id,name:'Xray · '+lineId,host:line?`${line.protocol} · ${line.address}:${line.port}`:'خط Xray ثبت‌نشده',registered:false,location:'abroad',kind:'proxy-line'};nodes.set(id,node)}lineNodes.set(lineId,id);return id};
 for(const line of state.proxyLines){const target=ensureLineNode(line.id);edges.push({id:'proxy-line:'+line.id,source:'local',target,kind:'proxy-line',label:`خط ${line.id} · ${line.protocol} · ${line.address}:${line.port}`})}
 const normalizedHost=(value:unknown):string=>String(value||'').trim().toLowerCase().replace(/^\[|\]$/g,'');
 for(const forward of state.meshProxyForwards){const lineId=forward.line_id||forward.proxy_line_id;if(!lineId)continue;const lineNode=ensureLineNode(lineId),source=String(forward.server_id||'local');if(!nodes.has(source))continue;const targetHost=String(forward.target_host||'مقصد نامشخص'),matched=[...nodes.values()].find(node=>node.registered&&normalizedHost(node.host)===normalizedHost(targetHost));let target=matched?.id;if(!target){target='proxy-target:'+source+':'+forward.id;if(!nodes.has(target))nodes.set(target,{id:target,name:'مقصد · '+(forward.id||''),host:`${targetHost}:${forward.target_port||''}`,registered:false,location:'abroad',kind:'proxy-target'})}edges.push({id:'proxy-forward:'+forward.id+':via',source,target:lineNode,kind:'proxy-forward',label:`${source==='local'?'مرکزی':source} → خط ${lineId}`});edges.push({id:'proxy-forward:'+forward.id+':target',source:lineNode,target,kind:'proxy-forward',label:`${forward.id} · ${String(forward.network||'tcp').toUpperCase()} ${forward.listen_port} → ${targetHost}:${forward.target_port}`})}
 const servers=[...nodes.values()].filter(node=>node.registered),groups=new Map<string,Omit<MeshPairGroup,'tunnelIds'|'count'|'up'|'down'|'status'>>();
 for(const edge of edges){if(edge.kind&&edge.kind!=='routed-mesh')continue;if(!nodes.get(edge.source)?.registered||!nodes.get(edge.target)?.registered)continue;const key=[edge.source,edge.target].sort().join('|');let group=groups.get(key);if(!group){group={key,a:edge.source,b:edge.target,tunnelEdges:[],meshLinks:[]};groups.set(key,group)}if(edge.kind==='routed-mesh')group.meshLinks.push(edge);else group.tunnelEdges.push(edge)}
 meshPairGroups=[...groups.values()].map(group=>{const tunnelIds=[...new Set(group.tunnelEdges.map(edge=>edge.id))],tunnelHealth=tunnelIds.map((id)=>state.tunnels.filter(tunnel=>tunnel.id===id)),upTunnels=tunnelHealth.filter(items=>items.some(tunnel=>tunnel.health?.state==='up')).length,downTunnels=tunnelHealth.filter(items=>items.length&&items.every(tunnel=>['down','error'].includes(tunnel.health?.state||''))).length,upMesh=group.meshLinks.filter(link=>link.active===true).length,count=tunnelIds.length+group.meshLinks.length,up=upTunnels+upMesh,down=downTunnels+group.meshLinks.filter(link=>link.active===false).length,status:MeshPairGroup['status']=up===count?'good':up?'partial':down===count?'down':'unknown';return {...group,tunnelIds,count,up,down,status}});
 if(selectedMeshPair&&!groups.has(selectedMeshPair))selectedMeshPair=null;
 const W=1520,H=Math.max(940,920+Math.max(0,servers.length-8)*14),cx=W/2,cy=H/2,ring=Math.max(1,servers.length-1),rx=Math.min(630,Math.max(390,ring*190/(2*Math.PI))),ry=Math.min(420,Math.max(270,ring*150/(2*Math.PI))),defaultPos=new Map([['local',{x:cx,y:cy}]]);
 servers.filter(node=>node.id!=='local').forEach((node,index,arr)=>{const angle=arr.length===1?Math.PI:-Math.PI/2+2*Math.PI*index/arr.length;defaultPos.set(node.id,{x:cx+Math.cos(angle)*rx,y:cy+Math.sin(angle)*ry})});
 for(const node of servers){const saved=meshPositions[node.id];if(!saved||!Number.isFinite(Number(saved.x))||!Number.isFinite(Number(saved.y)))meshPositions[node.id]=defaultPos.get(node.id)||{x:cx,y:cy};else meshPositions[node.id]={x:Math.max(115,Math.min(W-115,Number(saved.x))),y:Math.max(125,Math.min(H-125,Number(saved.y)))}}
 const positions=new Map<string,RuntimePosition>(servers.map(node=>[node.id,meshPositions[node.id]||{x:cx,y:cy}])),visible=meshSearchNodeIds(servers,meshPairGroups),visibleGroups=meshPairGroups.filter(group=>visible.has(group.a)&&visible.has(group.b));
 // Fit the unfiltered scene so polling and search do not move the camera.
 const shownNodeText=new Map(servers.map(node=>{
  const label=Array.from(node.name||node.id),host=Array.from(node.host||''),meshIp=state.routedMesh?.nodes?.find(item=>item.id===node.id)?.mesh_ip||'';
  return [node.id,{label:label.length>25?label.slice(0,23).join('')+'…':label.join(''),host:host.length>48?host.slice(0,47).join('')+'…':host.join(''),meshIp}] as const;
 }));
 const viewportNodes=servers.map(node=>({...positions.get(node.id)!,...shownNodeText.get(node.id)!}));
 let body='';
 for(const group of visibleGroups){const a=positions.get(group.a),b=positions.get(group.b),nodeA=nodes.get(group.a),nodeB=nodes.get(group.b);if(!a||!b||!nodeA||!nodeB)continue;const selected=selectedMeshPair===group.key&&!selectedMeshNode,dx=b.x-a.x,dy=b.y-a.y,length=Math.max(1,Math.hypot(dx,dy)),nx=-dy/length,ny=dx/length,mx=(a.x+b.x)/2+nx*16,my=(a.y+b.y)/2+ny*16,d=`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`,label=`${group.count} تونل · ${group.up} برقرار`,width=Math.max(126,Math.min(210,label.length*7.2+28)),status=group.status==='good'?'up':group.status==='down'?'down':group.status==='partial'?'partial':'unknown';body+=`<g class="mesh-link grouped ${status} ${selected?'selected':''}" data-mesh-select-pair="${esc(group.key)}" tabindex="0" role="button" aria-label="${esc(nodeA.name)} و ${esc(nodeB.name)}، ${group.count} تونل، ${group.up} برقرار"><title>${esc(nodeA.name)} ↔ ${esc(nodeB.name)} · ${label}</title><path class="mesh-edge-hit" d="${d}"/><path class="mesh-edge grouped ${status}" d="${d}"/><rect class="mesh-edge-label-bg grouped" x="${mx-width/2}" y="${my-17}" width="${width}" height="34" rx="12"/><text class="mesh-edge-label grouped" x="${mx}" y="${my+1}">${esc(label)}</text></g>`}
 for(const node of servers){if(!visible.has(node.id))continue;const point=positions.get(node.id);if(!point)continue;const local=node.id==='local',kind=local?'central':node.location==='iran'?'iran':'abroad',status=local?'online':state.serverStatus.find((item)=>item.id===node.id)?.reachable===true?'online':state.serverStatus.find((item)=>item.id===node.id)?.reachable===false?'offline':'unknown',text=shownNodeText.get(node.id)!,selected=selectedMeshNode===node.id;body+=`<g class="mesh-node-card-wrap ${selected?'selected':''}" data-mesh-drag="${esc(node.id)}" data-node="${esc(node.id)}" tabindex="0" role="button" aria-label="انتخاب ${esc(node.name)} ${esc(node.host)}"><title>${esc(node.name)} · ${esc(node.host||'')}</title><g transform="translate(${point.x} ${point.y})"><rect x="-88" y="-112" width="176" height="192" fill="transparent" pointer-events="all"/><g transform="translate(0 -56) scale(.5)">${meshServerArt(kind)}</g><circle class="mesh-node-status ${status}" cx="67" cy="-102" r="5"/><text class="mesh-node-label" x="0" y="9">${esc(text.label)}</text><text class="mesh-node-host" x="0" y="28">${esc(text.host)}</text>${text.meshIp?`<text class="mesh-node-meship" x="0" y="45">Mesh · ${esc(text.meshIp)}</text>`:''}<text class="mesh-node-meta" x="0" y="${text.meshIp?62:47}">${meshPairGroups.filter(group=>group.a===node.id||group.b===node.id).length} ارتباط · ${local?'پنل فعال':status==='online'?'آنلاین':status==='offline'?'قطع':'در انتظار پایش'}</text></g></g>`}
 if(!visibleGroups.length&&!visible.size)body+=`<text class="mesh-empty-label" x="${cx}" y="${cy}">سروری با این جست‌وجو پیدا نشد.</text>`;else if(!visibleGroups.length)body+=`<text class="mesh-empty-label" x="${cx}" y="${cy}">برای این سرورها ارتباطی ثبت نشده است.</text>`;
 svg.dataset.width=String(W);svg.dataset.height=String(H);svg.setAttribute('viewBox',meshViewport(W,H,viewportNodes,meshZoom).join(' '));svg.innerHTML=body;
 const zoomValue=$('#meshZoomValue');if(zoomValue)zoomValue.textContent=Math.round(meshZoom*100).toLocaleString('fa-IR')+'٪';saveMeshPositions();renderMeshMatrix(servers);renderMeshSummary(edges);renderMeshInspector();
}

let selectedMeshNode:string|null = null;
let selectedMeshPair:string|null = null;
let meshView:'map'|'matrix'|'list' = 'map';
let wireSource:string|null = null;
let dragNode:string|null = null;
let editingTunnel: { id: string; transport: string; endpoints: string[]; configs: TunnelConfig[] } | null = null;
const mesh = $<SVGSVGElement>('#meshGraph');
function meshTunnelOperation(id:string):string{
 if(!['admin','operator'].includes(state.role))return '';
 return `<select aria-label="عملیات تونل ${esc(id)}" data-tunnel="${esc(id)}"><option value="">عملیات</option><option value="edit">ویرایش</option><option value="logs">گزارش سرویس</option><option value="start">شروع</option><option value="restart">راه‌اندازی مجدد</option><option value="stop">توقف</option><option value="delete">حذف</option></select>`;
}
function renderMeshTunnelDetail(id:string,peerName:string|null,pairKey:string|null):string{
 const endpoints=state.tunnels.filter(tunnel=>tunnel.id===id),states=endpoints.map(tunnel=>tunnel.health?.state||'unknown'),upCount=states.filter(value=>value==='up').length,downCount=states.filter(value=>value==='down'||value==='error').length,status=upCount===states.length&&states.length?'up':upCount&&downCount?'partial':upCount?'warn':downCount===states.length&&states.length?'down':'unknown',statusText=status==='up'?'برقرار':status==='partial'?'ناقص':status==='warn'?'یک‌طرفه':status==='down'?'قطع':'نامشخص',pings=endpoints.map(tunnel=>Number(tunnel.health?.rtt_ms)).filter(Number.isFinite),local=endpoints.find(tunnel=>String(tunnel.server_id||'local')==='local')||endpoints[0],remote=endpoints.find(tunnel=>String(tunnel.server_id||'local')!=='local')||endpoints[1],localIp=tunnelEndpointIp(local)||local?.health?.interface_local_ip||'—',remoteIp=String(local?.metadata?.tun_remote||'').split('/')[0]||tunnelEndpointIp(remote)||local?.health?.interface_peer_ip||local?.health?.tun_peer_ip||'—',type=[...new Set(endpoints.map(tunnelType))].join(' + '),peerAction=pairKey?`<button type="button" class="mesh-detail-peer" data-mesh-select-pair="${esc(pairKey)}">${esc(peerName||id)}</button>`:`<strong>${esc(peerName||id)}</strong>`;
 return `<article class="mesh-detail-tunnel"><div>${peerAction}<small>${esc(type)} · پینگ ${pings.length?Math.max(...pings).toFixed(1)+' ms':'—'}</small></div><span class="pill ${status==='up'?'up':status==='down'?'down':status==='partial'?'warn':''} mesh-detail-status">${statusText}</span><code>${esc(localIp)} ⇄ ${esc(remoteIp)}</code>${meshTunnelOperation(id)}</article>`;
}
function renderMeshInspector():void{
 const box=$('#meshInspector'),selectedGroup=meshPairGroups.find(group=>group.key===selectedMeshPair);
 if(selectedMeshPair&&!selectedGroup)selectedMeshPair=null;
 if(selectedGroup&&!selectedMeshNode){
  const a=state.servers.find(server=>server.id===selectedGroup.a),b=state.servers.find(server=>server.id===selectedGroup.b),name=(id:string)=>id==='local'?'سرور مرکزی':state.servers.find(server=>server.id===id)?.name||id,displayTypes=[...new Set(selectedGroup.tunnelIds.flatMap(id=>state.tunnels.filter(tunnel=>tunnel.id===id).map(tunnelType)).concat(selectedGroup.meshLinks.map(()=> 'WireGuard Mesh')))],items=selectedGroup.tunnelIds.map(id=>renderMeshTunnelDetail(id,id,null)).join(''),routes=selectedGroup.meshLinks.map(link=>`<article class="mesh-detail-tunnel"><div><strong>WireGuard Mesh</strong><small>لینک شبکهٔ بین دو سرور</small></div><span class="pill ${link.active?'up':'down'} mesh-detail-status">${link.active===true?'برقرار':link.active===false?'تأیید نشد':'بررسی نشده'}</span><code>${esc(link.locals?.[selectedGroup.a]||a?.mesh_ip||'—')} ⇄ ${esc(link.locals?.[selectedGroup.b]||b?.mesh_ip||'—')}</code></article>`).join(''),up=selectedGroup.up;
  box.className='mesh-inspector';box.innerHTML=`<div class="mesh-inspector-title"><small>ارتباط گروه‌بندی‌شده</small><strong>${esc(name(selectedGroup.a))} ↔ ${esc(name(selectedGroup.b))}</strong><div class="mesh-inspector-types">${displayTypes.map(type=>`<span class="mesh-type-chip">${esc(type)}</span>`).join('')||'<span class="mesh-type-chip">بدون نوع تونل</span>'}</div></div><div class="mesh-inspector-summary"><b>${selectedGroup.count} تونل · ${up} برقرار</b><span>${selectedGroup.count-up} قطع یا نامشخص</span></div><div class="mesh-detail-list">${items}${routes}</div>`;
 }else if(selectedMeshNode){
  const local=selectedMeshNode==='local',server=state.servers.find(item=>item.id===selectedMeshNode),status=state.serverStatus.find(item=>item.id===selectedMeshNode),meshNode=state.routedMesh?.nodes?.find(item=>item.id===selectedMeshNode),name=local?'سرور مرکزی':server?.name||server?.id||selectedMeshNode,host=local?($('#panelHost').value.trim()||'سرور پنل'):server?.host||'آدرس ثبت‌نشده',groups=meshPairGroups.filter(group=>group.a===selectedMeshNode||group.b===selectedMeshNode),tunnelRows=groups.flatMap(group=>group.tunnelIds.map(id=>({id,group}))).map(({id,group})=>renderMeshTunnelDetail(id,`${group.a===selectedMeshNode?state.servers.find(item=>item.id===group.b)?.name||group.b:state.servers.find(item=>item.id===group.a)?.name||group.a}`,group.key)).join(''),routeRows=groups.flatMap(group=>group.meshLinks.map(link=>{const peer=group.a===selectedMeshNode?group.b:group.a,ip=link.locals?.[selectedMeshNode as string]||meshNode?.mesh_ip||'—',peerIp=link.locals?.[peer]||'—';return `<article class="mesh-detail-tunnel"><div><button type="button" class="mesh-detail-peer" data-mesh-select-pair="${esc(group.key)}">${esc(state.servers.find(item=>item.id===peer)?.name||peer)}</button><small>WireGuard Mesh · ping —</small></div><span class="pill ${link.active?'up':'down'} mesh-detail-status">${link.active===true?'برقرار':link.active===false?'تأیید نشد':'بررسی نشده'}</span><code>${esc(ip)} ⇄ ${esc(peerIp)}</code></article>`})).join(''),up=groups.reduce((total,group)=>total+group.up,0),total=groups.reduce((total,group)=>total+group.count,0),reachable=local?'پنل فعال':status?.reachable===true?'SSH متصل':status?.reachable===false?'SSH قطع':'در انتظار پایش';
  box.className='mesh-inspector';box.innerHTML=`<div class="mesh-inspector-title"><small>سرور انتخاب‌شده</small><strong>${esc(name)}</strong><code dir="ltr">${esc(host)}</code></div><div class="mesh-inspector-summary"><b>${esc(reachable)}</b><span>${groups.length} همسایه · ${total} تونل</span></div>${meshNode?`<div class="mesh-inspector-summary"><small>IP Mesh</small><b dir="ltr">${esc(meshNode.mesh_ip)}</b><span>${meshNode.active?'مسیرها فعال':'مسیرها قطع'} · ${meshNode.routes} مسیر</span></div>`:''}<div class="mesh-inspector-summary"><span>${up} برقرار · ${Math.max(0,total-up)} قطع یا نامشخص</span></div><div class="mesh-detail-list">${tunnelRows}${routeRows||''}</div>`;
 }else{
  const quickNodes=[{id:'local',name:'سرور مرکزی'},...state.servers.map(s=>({id:s.id,name:s.name||s.id}))];
  const chips=quickNodes.map(n=>{const st=n.id==='local'?true:state.serverStatus.find(x=>x.id===n.id)?.reachable;const tone=st===true?'up':st===false?'down':'';return `<button type="button" class="ghost mesh-quick-node" data-mesh-select-node="${esc(n.id)}"><span class="mesh-quick-dot ${tone}" aria-hidden="true"></span><span>${esc(n.name)}</span></button>`}).join('');
  box.className='mesh-inspector empty';box.innerHTML=`<div class="mesh-inspector-empty-head"><span class="mesh-inspector-icon" aria-hidden="true">⌖</span><div class="mesh-inspector-copy"><small>بازرس توپولوژی</small><b>یک گره یا پیوند را انتخاب کن</b><span>روی هر سرور یا خط در نقشه کلیک کن، یا از فهرست زیر انتخاب کن.</span></div></div><div class="mesh-quick-nodes" role="group" aria-label="انتخاب سریع سرور">${chips}</div>`;return;
 }
 if(!['admin','operator'].includes(state.role))return;
 const button=document.createElement('button');button.className='ghost mesh-connect'+(wireSource?' connect-active':'');button.textContent=wireSource?'لغو سیم‌کشی':'سیم‌کشی از این سرور';button.onclick=()=>{wireSource=wireSource?null:selectedMeshNode;renderMeshInspector()};if(selectedMeshNode)box.append(button);
 if(wireSource){const note=document.createElement('span');note.className='mesh-wire-note';note.textContent='گره مقصد را روی نقشه انتخاب کن';box.append(note)}
}
function selectMeshPair(key:string):void{if(!meshPairGroups.some(group=>group.key===key))return;selectedMeshPair=key;selectedMeshNode=null;wireSource=null;renderMeshGraph()}
function setMeshView(view:string):void{if(!['map','matrix','list'].includes(view))return;meshView=view as 'map'|'matrix'|'list';document.querySelectorAll<HTMLElement>('[data-mesh-view]').forEach(button=>{const active=button.dataset.meshView===view;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active))});$('#meshMapView').hidden=view!=='map';$('#meshMatrixView').hidden=view!=='matrix';$('#meshListView').hidden=view!=='list';if(view==='map')applyMesh3d()}
function selectMeshNode(id:string):void {
    if (wireSource && id !== wireSource) {
        $('#serverASelect').value = wireSource;
        $('#serverBSelect').value = id;
        wireSource = null;
        openTunnel();
    }
    selectedMeshNode = id;
    selectedMeshPair = null;
    renderMeshGraph();
}
const meshExplorer=document.querySelector<HTMLElement>('.mesh-redesign');
meshExplorer?.addEventListener('click',(event:MouseEvent)=>{
 const target=event.target instanceof Element?event.target:null;if(!target)return;
 const tab=target.closest<HTMLElement>('[data-mesh-view]');if(tab?.dataset.meshView){setMeshView(tab.dataset.meshView);return}
 const node=target.closest<HTMLElement>('[data-mesh-select-node]');if(node?.dataset.meshSelectNode){selectMeshNode(node.dataset.meshSelectNode);return}
 const pair=target.closest<HTMLElement>('[data-mesh-select-pair]');if(pair?.dataset.meshSelectPair){event.preventDefault();selectMeshPair(pair.dataset.meshSelectPair)}
});
meshExplorer?.addEventListener('keydown',(event:KeyboardEvent)=>{const target=event.target instanceof Element?event.target:null;const pair=target?.closest<HTMLElement>('[data-mesh-select-pair]');if(pair?.dataset.meshSelectPair&&['Enter',' '].includes(event.key)){event.preventDefault();selectMeshPair(pair.dataset.meshSelectPair)}});
$('#meshSearch').addEventListener('input',()=>{renderMeshGraph();renderTunnelCards()});
setMeshView(meshView);
mesh.addEventListener('keydown', (event:KeyboardEvent) => {
    const target=event.target instanceof Element?event.target:null;if(!target)return;
    const proxyLink=target.closest('[data-proxy-link]');if(proxyLink&&['Enter',' '].includes(event.key)){event.preventDefault();page('proxy-lines');return}
    const link = target.closest<HTMLElement>('[data-tunnel-id]');
    if (link && link.dataset.tunnelId && link.dataset.source && link.dataset.target && ['Enter',' '].includes(event.key)) { event.preventDefault(); openTunnelEdit(link.dataset.tunnelId,link.dataset.source,link.dataset.target); return; }
    const node = target.closest<HTMLElement>('[data-node]');
    if (node?.dataset.node && ['Enter',' '].includes(event.key)) { event.preventDefault(); selectMeshNode(node.dataset.node); }
});
mesh.addEventListener('click', (event:MouseEvent) => {
    const target=event.target instanceof Element?event.target:null;if(!target)return;
    const proxyLink=target.closest('[data-proxy-link]');if(proxyLink){page('proxy-lines');return}
    const link=target.closest<HTMLElement>('[data-tunnel-id]');
    if(link?.dataset.tunnelId&&link.dataset.source&&link.dataset.target)openTunnelEdit(link.dataset.tunnelId,link.dataset.source,link.dataset.target);
});
type MeshDragState={id:string;node:SVGElement;registered:boolean;startX:number;startY:number;x:number;y:number;moved:boolean};
let meshDrag:MeshDragState|null = null;
mesh.addEventListener('pointerdown', (event:PointerEvent) => {
    const node = event.target instanceof Element?event.target.closest<SVGElement>('[data-mesh-drag]'):null;
    if (!node || state.sharedMeshView || event.button !== 0 || !['admin','operator'].includes(state.role)) return;
    const matrix=mesh.getScreenCTM();if(!matrix)return;const point = new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    const id=node.dataset.meshDrag;if(!id)return;const current=meshPositions[id]||{x:0,y:0};
    meshDrag={id,node,registered:node.hasAttribute('data-node'),startX:point.x,startY:point.y,x:current.x,y:current.y,moved:false};
    mesh.setPointerCapture(event.pointerId);
});
mesh.addEventListener('pointermove', (event:PointerEvent) => {
    if(!meshDrag)return;
    const matrix=mesh.getScreenCTM();if(!matrix)return;const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    const dx=point.x-meshDrag.startX,dy=point.y-meshDrag.startY;
    if(Math.hypot(dx,dy)>5){meshDrag.moved=true;meshDrag.node.style.pointerEvents='none'}
    if(meshDrag.moved)meshDrag.node.setAttribute('transform',`translate(${dx} ${dy})`);
});
mesh.addEventListener('pointerup', (event:PointerEvent) => {
    if(!meshDrag)return;
    const drag=meshDrag;meshDrag=null;
    const target=drag.registered?document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-node]')?.dataset.node:null;
    drag.node.style.pointerEvents='';
    if(drag.moved&&target&&target!==drag.id){drag.node.removeAttribute('transform');wireSource=drag.id;selectMeshNode(target);return}
    if(drag.moved){const matrix=mesh.getScreenCTM();if(!matrix)return;const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse()),width=Number(mesh.dataset.width)||1520,height=Number(mesh.dataset.height)||1000;meshPositions[drag.id]={x:Math.max(130,Math.min(width-130,drag.x+point.x-drag.startX)),y:Math.max(70,Math.min(height-90,drag.y+point.y-drag.startY))};saveMeshPositions(true);renderMeshGraph();if(drag.registered)selectMeshNode(drag.id)}
    else if(drag.registered)selectMeshNode(drag.id);
});
mesh.addEventListener('pointercancel',()=>{if(meshDrag?.node){meshDrag.node.removeAttribute('transform');meshDrag.node.style.pointerEvents=''}meshDrag=null});
$('#meshZoomOut').onclick=()=>setMeshZoom(meshZoom-.1);$('#meshZoomIn').onclick=()=>setMeshZoom(meshZoom+.1);$('#meshZoomReset').onclick=()=>setMeshZoom(1);$('#meshAutoLayout').onclick=()=>{meshPositions={};renderMeshGraph();saveMeshPositions(true)};$('#mesh3dToggle').onclick=()=>{mesh3d=!mesh3d;try{localStorage.setItem(mesh3dStorage,String(mesh3d))}catch{}applyMesh3d()};applyMesh3d();

async function measureAndApplyTunnelMtu(id:string,endpoints:TunnelRecord[]):Promise<{mtu:number}>{
 const pair=[...new Map(endpoints.map(t=>[String(t.server_id||'local'),t])).values()];
 if(pair.length!==2)throw Error('برای سنجش MTU باید هر دو سمت تونل در پنل ثبت و در دسترس باشند.');
 const configs=await Promise.all(pair.map(t=>api<TunnelConfig>(tunnelConfigUrl(String(t.server_id||'local'),id))));
 const transport=String(configs[0]?.['transport']||configs[0]?.['kind']||pair[0].metadata?.transport||'');
 if(!transport)throw Error('نوع تونل از تنظیمات دو سمت خوانده نشد.');
 const hosts=configs.map((c,i)=>String(c['outer_local']||pair[i]?.metadata?.outer_local||'').replace(/^\[|\]$/g,''));
 const peerHosts=configs.map((c,i)=>String(c['outer_peer']||pair[i]?.metadata?.outer_peer||'').replace(/^\[|\]$/g,''));
 const hostA=hosts[0]||peerHosts[1],hostB=hosts[1]||peerHosts[0];
 if(!hostA||!hostB)throw Error('IP بیرونی هر دو سمت تونل در تنظیمات پیدا نشد.');
 const measured=await api<{mtu:number}>('/api/v1/tunnels/mtu-probe',{method:'POST',body:JSON.stringify({server_a:String(pair[0].server_id||'local'),server_b:String(pair[1].server_id||'local'),host_a:hostA,host_b:hostB,transport})});
 const mtu=Math.min(1400,Number(measured.mtu));if(!Number.isFinite(mtu)||mtu<576)throw Error(`مقدار MTU سنجیده‌شده معتبر نیست: ${measured.mtu}`);
 const changed=Object.fromEntries(pair.map((t,i)=>{const cfg:TunnelConfig={...configs[i],transport};if(transport==='backhaul')cfg['tun_mtu']=mtu;else cfg['mtu']=mtu;return [String(t.server_id||'local'),cfg]}));
 await api('/api/v1/tunnels/rebuild',{method:'POST',body:JSON.stringify({id,operation:'update',servers:Object.keys(changed),configs:changed})});
 return {...measured,mtu};
}
async function measureAllTunnelMtus(){
 const button=$('#measureAllMtu'),message=$('#mtuBatchMessage');if(!button||button.disabled)return;
 const groups=new Map<string,TunnelRecord[]>();for(const t of state.tunnels){const list=groups.get(t.id)||[];list.push(t);groups.set(t.id,list)}
 if(!groups.size){message.textContent='تونلی برای سنجش پیدا نشد.';return}
 button.disabled=true;const results=[];let index=0;
 try{for(const [id,endpoints] of groups){index++;message.textContent=`در حال سنجش مسیر و اعمال MTU تونل ${id} · ${index} از ${groups.size} · سقف ۱۴۰۰`;try{const result=await measureAndApplyTunnelMtu(id,endpoints);results.push({id,ok:true,mtu:result.mtu})}catch(error){results.push({id,ok:false,error:errorMessage(error)||'خطای نامشخص'})}message.textContent=`در حال سنجش مسیر و اعمال MTU تونل ${id} · ${index} از ${groups.size}\n${results.filter(x=>x.ok).length} موفق · ${results.filter(x=>!x.ok).length} ناموفق`;}}
 finally{button.disabled=false;message.textContent=`پایان سنجش MTU همهٔ تونل‌ها · ${results.filter(x=>x.ok).length} موفق · ${results.filter(x=>!x.ok).length} ناموفق\n${results.map(x=>x.ok?`✓ ${x.id}: MTU ${x.mtu} روی دو سمت اعمال شد`:`✗ ${x.id}: ${x.error}`).join('\n')}`;await refreshAll()}
}
$('#measureAllMtu').addEventListener('click',measureAllTunnelMtus);
let renderTunnelRows=():void=>{
 const groups=new Map<string,TunnelRecord[]>();
 for(const tunnel of state.tunnels){const group=groups.get(tunnel.id)||[];group.push(tunnel);groups.set(tunnel.id,group)}
 const html=[...groups].map(([id,all])=>{
  const local=all.find(tunnel=>String(tunnel.server_id||'local')==='local')||all[0];if(!local)return '';
  const remote=all.find(tunnel=>tunnel!==local),server=remote&&state.servers.find(item=>item.id===remote.server_id),src=local.server_id==='local'?'سرور مرکزی':(state.servers.find(item=>item.id===local.server_id)?.id||local.server_id),dst=server?.id||remote?.server_id||local.metadata?.outer_peer||local.metadata?.peer||'مقصد نامشخص',hosts=[local.metadata?.outer_local,server?.host||remote?.metadata?.outer_local||local.metadata?.outer_peer].filter(Boolean),ipA=tunnelEndpointIp(local),ipB=tunnelEndpointIp(remote)||local.health?.interface_peer_ip||local.health?.tun_peer_ip||'',ips=[ipA,ipB].filter(Boolean).join(' ⇄ ')||'—',ipLines=ipA&&ipB?`<span class="tunnel-ip-stack"><bdi dir="ltr">${esc(ipA)}</bdi><bdi dir="ltr" class="tunnel-ip-peer">⇄ ${esc(ipB)}</bdi></span>`:`<bdi dir="ltr">${esc(ips)}</bdi>`,desiredLabel=pendingTunnelDesiredLabel(all),pending=Boolean(all.some(tunnel=>tunnel.desired_update?.pending)),ipCell=pending?`<small>موجودی فعلی: <bdi dir="ltr">${esc(ips)}</bdi></small><br><span class="pill warn">IP مطلوب، هنوز اعمال‌نشده: <bdi dir="ltr">${esc(desiredLabel||'در جزئیات پیکربندی')}</bdi></span>`:ipLines,mtu=all.map(tunnel=>tunnel.metadata?.mtu||tunnel.metadata?.tun_mtu||tunnel.mtu).find(value=>Number(value)>0)||'—',type=[...new Set(all.map(tunnelType))].join(' + '),isUp=all.some(tunnel=>tunnel.health?.state==='up'),active=all.every(tunnel=>tunnel.live?.active!==false),rtt=all.map(tunnel=>tunnel.health?.rtt_ms).filter(value=>value!=null),canSpeedTest=Boolean(remote&&String(local.server_id||'local')!==String(remote.server_id||'local')&&speedTestEligible(all)),status=pending?'<span class="pill warn" title="پیکربندی مطلوب ذخیره شده ولی runtime هنوز تأیید نشده است">تغییر IP اعمال‌نشده · runtime تأییدنشده</span>':statusPill({state:isUp?'up':all.some(tunnel=>tunnel.health?.state==='down')?'down':'monitor-only'},active,tunnelInactiveReason(all)),speedText=tunnelSpeedTestText(all),speedCell=`<div class="tunnel-speed-cell"><bdi dir="ltr" class="code tunnel-speed-value">${esc(speedText)}</bdi><button type="button" class="ghost tunnel-speedtest" data-tunnel-speedtest="${esc(id)}" ${canSpeedTest?'':'disabled title="این نوع تونل IP داخلی قابل آزمون ندارد"'}>تست دستی</button></div>`,menus=`<select aria-label="عملیات تونل ${esc(id)} روی همه سرورها" data-tunnel="${esc(id)}"><option value="">عملیات تونل</option><option value="edit">ویرایش تنظیمات</option><option value="logs">گزارش سرویس</option><option value="mtu">سنجش و اعمال MTU</option><option value="start">شروع هر دو سمت</option><option value="restart">بازسازی و راه‌اندازی مجدد هر دو سمت</option><option value="stop">توقف هر دو سمت</option><option value="delete">حذف هر دو سمت</option></select>`;
  return `<tr class="tunnel-row"><td data-label="شناسه" class="code"><bdi dir="ltr">${esc(id)}</bdi></td><td data-label="سرورها"><div class="tunnel-endpoints-cell"><strong>${esc(src)} ⇄ <bdi dir="ltr">${esc(dst)}</bdi></strong><small class="code"><bdi dir="ltr">${esc(hosts.join(' ⇄ ')||'IP ثبت نشده')}</bdi></small></div></td><td data-label="نوع"><bdi dir="ltr">${esc(type)}</bdi></td><td data-label="جهت" class="tunnel-dir-cell">${tunnelType(local).startsWith('Backhaul')?(local.mode==='client'?'دایرکت':'ریورس'):'دوطرفه'}</td><td data-label="IP داخلی" class="code">${ipCell}</td><td data-label="MTU" class="code"><bdi dir="ltr">${esc(mtu)}${mtu==='—'?'':' B'}</bdi></td><td data-label="وضعیت">${status}</td><td data-label="پینگ" class="code"><bdi dir="ltr">${rtt.length?esc(Math.max(...rtt))+' ms':'—'}</bdi></td><td data-label="حجم تبادل" class="traffic-cell">${tunnelTrafficCell(all.find(tunnel=>tunnel.traffic)?.traffic)}</td><td data-label="سرعت" class="tunnel-speed-td">${speedCell}</td><td data-label="عملیات" class="tunnel-actions-td">${menus}</td></tr>`
 }).join('');
 $('#tunnelRows').innerHTML=html||'<tr><td colspan="11" class="empty">هنوز تونلی ثبت نشده است.</td></tr>'
};
function renderGraph(element:Element|null,w:number,h:number):void{
 if(!element)return;const svg=element as SVGSVGElement;
 const W=1100,nodes=new Map<string,MeshNode>();
 const add=(id:string,name:string,host:string,registered=true,location='abroad'):void=>{if(!nodes.has(id))nodes.set(id,{id,name,host,registered,location})};
 add('local','سرور مرکزی',$('#panelHost')?.value.trim()||'سرور پنل');
 for(const s of topologyServers())add(s.id,s.name||s.id,s.host,true,s.location||'abroad');
 const groups=new Map<string,TunnelRecord[]>();
 for(const t of state.tunnels){const id=t.id||'unknown',list=groups.get(id)||[];if(!list.some(x=>String(x.server_id||'local')===String(t.server_id||'local')))list.push(t);groups.set(id,list)}
 const edges=[];
 for(const [id,items] of groups){
  if(items.length>1){for(let i=1;i<items.length;i++)edges.push({id,items,source:String(items[0].server_id||'local'),target:String(items[i].server_id||'local')});continue}
  const item=items[0],source=String(item.server_id||'local'),meta=item.metadata||{};let host=String(meta.outer_peer||meta.peer||'');
  if(host.startsWith('[')){const end=host.indexOf(']');if(end>=0)host=host.slice(1,end)}else if((host.match(/:/g)||[]).length===1)host=host.slice(0,host.lastIndexOf(':'));
  let target=[...nodes.values()].find(n=>n.host===host)?.id;
  if(!target){target=host?'peer-'+host:'peer-'+id;add(target,host||'Peer نامشخص',host||'آدرس ثبت نشده',false)}
  if(target!==source)edges.push({id,items,source,target,unresolved:!nodes.get(target)?.registered});
 }
 const peers=[...nodes.values()].filter(n=>n.id!=='local');
 const columns=3,rows=Math.max(1,Math.ceil(peers.length/columns)),top=138,H=Math.max(620,svg.id==='miniGraph'?900:Number(h)||620),rowGap=rows>1?Math.min(220,(H-220)/(rows-1)):220;
 const fallback=new Map([['local',{x:130,y:H/2}]]);peers.forEach((n,i)=>{const col=i%columns,row=Math.floor(i/columns);fallback.set(n.id,{x:440+col*270,y:rows===1?H/2:Math.min(H-110,top+row*rowGap)})});
 const saved=[...nodes.values()].map(n=>meshPositions[n.id]).filter(p=>p&&Number.isFinite(Number(p.x))&&Number.isFinite(Number(p.y)));
 const savedMinX=saved.length?Math.min(...saved.map(p=>Number(p.x))):0,savedMaxX=saved.length?Math.max(...saved.map(p=>Number(p.x))):1,savedMinY=saved.length?Math.min(...saved.map(p=>Number(p.y))):0,savedMaxY=saved.length?Math.max(...saved.map(p=>Number(p.y))):1;
 const savedSpanX=Math.max(1,savedMaxX-savedMinX),savedSpanY=Math.max(1,savedMaxY-savedMinY),pos=new Map();
 for(const node of nodes.values()){
  const source=meshPositions[node.id]||fallback.get(node.id);if(!source)continue;
  const x=saved.length>1?120+(Number(source.x)-savedMinX)/savedSpanX*850:source.x,y=saved.length>1?78+(Number(source.y)-savedMinY)/savedSpanY*(H-156):source.y;
  pos.set(node.id,{x,y});
 }
 svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.style.height='';svg.style.aspectRatio=`${W}/${H}`;
 const pairTotals=new Map();for(const e of edges){const key=[e.source,e.target].sort().join('|');pairTotals.set(key,(pairTotals.get(key)||0)+1)}
 const pairIndex=new Map();let body='';
 for(const e of edges){
  const a=pos.get(e.source),b=pos.get(e.target);if(!a||!b)continue;
  const key=[e.source,e.target].sort().join('|'),idx=pairIndex.get(key)||0;pairIndex.set(key,idx+1);const total=pairTotals.get(key)||1,isOverview=svg.id==='miniGraph',offset=(idx-(total-1)/2)*(isOverview?64:34),dx=b.x-a.x,dy=b.y-a.y,len=Math.max(1,Math.hypot(dx,dy)),nx=-dy/len,ny=dx/len,midX=(a.x+b.x)/2+nx*offset*.72,midY=(a.y+b.y)/2+ny*offset*.72,c1x=a.x+(b.x-a.x)*.34+nx*offset,c1y=a.y+(b.y-a.y)*.34+ny*offset,c2x=a.x+(b.x-a.x)*.66+nx*offset,c2y=a.y+(b.y-a.y)*.66+ny*offset;
  const healthy=e.items.some((t:TunnelRecord)=>t.health?.state==='up'),known=e.items.some((t:TunnelRecord)=>['up','down'].includes(t.health?.state||'')),cls=e.unresolved?'unknown':healthy?'up':known?'down':'unknown',tone=meshTunnelTone(e.items),types=[...new Set(e.items.map(tunnelType))].join(' + '),rtts=e.items.map((t:TunnelRecord)=>Number(t.health?.rtt_ms)).filter(Number.isFinite),latency=rtts.length?` · ${Math.max(...rtts).toFixed(1)} ms`:'',label=types+latency,idLabel=e.id.length>23?e.id.slice(0,22)+'…':e.id,labelWidth=isOverview?Math.min(250,Math.max(148,idLabel.length*8.5+32,label.length*6.5+34)):Math.min(220,Math.max(128,label.length*6.2+30)),labelHeight=isOverview?42:28,labelMarkup=isOverview?`<text class="mesh-edge-label" x="${midX}" y="${midY-5}"><tspan x="${midX}" class="overview-tunnel-name">${esc(idLabel)}</tspan><tspan x="${midX}" dy="15" class="overview-tunnel-detail">${esc(label)}</tspan></text>`:`<text class="mesh-edge-label" x="${midX}" y="${midY+1}">${esc(label)}</text>`;
  body+=`<path class="mesh-edge ${cls}" d="M ${a.x} ${a.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}"/><rect class="mesh-edge-label-bg ${tone}" x="${midX-labelWidth/2}" y="${midY-labelHeight/2}" width="${labelWidth}" height="${labelHeight}" rx="${labelHeight/2}"/><circle class="mesh-label-status ${cls}" cx="${midX+labelWidth/2-11}" cy="${midY}" r="4"/>${labelMarkup}`;
 }
 for(const node of nodes.values()){
  const p=pos.get(node.id);if(!p)continue;
  const local=node.id==='local',kind=local?'central':node.location==='iran'?'iran':'abroad',serverState=state.serverStatus.find(s=>s.id===node.id),status=local?'online':serverState?.reachable===true?'online':serverState?.reachable===false?'offline':'unknown',title=(node.name||node.id).length>23?(node.name||node.id).slice(0,21)+'…':(node.name||node.id),connected=edges.filter(e=>e.source===node.id||e.target===node.id).length,layout=meshNodeLayout(kind),labelY=layout.labelY,liveLabel=local?'پنل فعال':status==='online'?'آنلاین':status==='offline'?'قطع':'در انتظار پایش';
  body+=`<g class="mesh-node-card-wrap"><title>${esc(node.name||node.id)} · ${esc(node.host||'')}</title><g transform="translate(${p.x} ${p.y}) scale(.78)"><rect x="-120" y="${layout.top}" width="240" height="${layout.bottom-layout.top}" fill="transparent" pointer-events="all"/>${meshServerArt(kind)}<circle class="mesh-node-status ${status}" cx="80" cy="${layout.top+12}" r="4"/><text class="mesh-node-label" x="0" y="${labelY}">${esc(title)}</text><text class="mesh-node-host" x="0" y="${labelY+22}">${esc(node.host||'')}</text><text class="mesh-node-meta" x="0" y="${labelY+42}">${connected} تونل · ${liveLabel}</text></g></g>`;
 }
 if(!edges.length)body+=`<text class="mesh-empty-label" x="${W/2}" y="${H-35}">هنوز پیوند تونلی در شبکه ثبت نشده است.</text>`;
 svg.innerHTML=body;
}
const { runTunnelSpeedtest } = createTunnelActions(api,state,(id:string,source:string,target:string)=>openTunnelEdit(id,source,target),()=>refreshAll());
let runtimePanelVersion='—';
function panelVersion(){return runtimePanelVersion}
async function loadPanelVersion():Promise<void>{
 try{
  const data=await api<{version?:unknown}>('/api/v1/version');
  if(typeof data.version!=='string'||!/^([a-z]+\.\d{2}|\d+(?:\.\d+){2,3})$/.test(data.version))return;
  runtimePanelVersion=data.version;
  document.title=`avameshsystem · ${runtimePanelVersion}`;
  for(const badge of document.querySelectorAll<HTMLElement>('.app-version'))badge.textContent=runtimePanelVersion;
 }catch(error){console.warn('panel version unavailable',error)}
}
createProxyFeatures(api,()=>refreshAll());
const { openResourceReportDialog } = createResourceReport({
 getSettings:(id)=>state.serverStatus.find(item=>item.id===id)||state.servers.find(item=>item.id===id),
 api,
 refreshAll:()=>refreshAll(),
});
createServerManagement({state,api,refreshAll:()=>refreshAll(),runPanelUpdate:()=>runPanelUpdate(),runServerUpdate:(id,button)=>runServerUpdate(id,button),showServerUpdateDialog,openResourceReportDialog});
function setTunnelDialogMode(edit:boolean):void{
 $('#tunnelDialogTitle').textContent=edit?'ویرایش تونل':'ساخت تونل';
 $('#tunnelDialogHelp').textContent=edit?'تنظیمات این تونل روی هر دو سرور به‌روزرسانی می‌شود.':'نوع، جهت اتصال و مشخصات دو سر تونل را وارد کنید.';
 $('#submitTunnel').textContent=edit?'ذخیره تغییرات':'ساخت و اجرا';
 $('#tunnelForm [name=id]').readOnly=edit;
 $('#nativeFields [name=interface]').readOnly=edit;
 $('#transport').disabled=edit;$('#backhaulCarrier').disabled=edit;$('#backhaulEncap').disabled=edit;
 $('#serverASelect').disabled=edit;
 $('#serverBSelect').disabled=edit;
}
function openTunnel(){void loadPangoCapabilities();editingTunnel=null;hideTunnelProgress();$('#submitTunnel').disabled=false;$('#submitTunnel').textContent='ساخت و اجرا';$('#tunnelForm').reset();setTunnelDialogMode(false);$('#tunnelError').className='error';$('#tunnelError').textContent='';$('#tunnelDialog').hidden=false;updateTunnelOuterDefaults();updatePanelHostVisibility();$('#direction').dispatchEvent(new Event('change'));$('#transport').dispatchEvent(new Event('change'));updateBackhaulFields();updatePangoFields()}
function closeTunnelDialog(){editingTunnel=null;hideTunnelProgress();$('#submitTunnel').disabled=false;$('#tunnelError').className='error';setTunnelDialogMode(false);$('#tunnelDialog').hidden=true}
async function openTunnelEdit(id:string,source:string,target:string):Promise<void>{
 if(!['admin','operator'].includes(state.role))return;
 await loadPangoCapabilities();
 const pair=[...new Set([source,target])].filter(Boolean);
 if(pair.length!==2||pair.some(s=>s!=='local'&&!state.servers.some(x=>x.id===s))){alert('ویرایش این لینک نیازمند ثبت هر دو سرور در پنل است.');return}
 try{
  const configs=await Promise.all(pair.map(server=>api(tunnelConfigUrl(server,id))));
  const primary=configs[0],transport=primary.transport;
  const form=$('#tunnelForm');form.reset();editingTunnel={id,transport,endpoints:pair,configs};
  $('#submitTunnel').disabled=false;$('#tunnelError').className='error';setTunnelDialogMode(true);$('#tunnelError').textContent='';$('#tunnelDialog').hidden=false;
  $('#serverASelect').value=pair[0];$('#serverBSelect').value=pair[1];$('#tunnelForm [name=id]').value=id;
  $('#transport').value=transport;$('#direction').value=primary.mode==='dualway'?'dualway':primary.mode==='client'?'direct':'reverse';if(transport==='pango'){$('#pangoType').value=primary.pango_type||'tun';$('#pangoTransport').value=primary.pango_transport||'tcp'}
  $('#nativeFields [name=encap]').value=primary.encap||'udp';
  $('#direction').dispatchEvent(new Event('change'));$('#transport').dispatchEvent(new Event('change'));
  $('#nativeFields [name=encap]').dispatchEvent(new Event('change'));
  updateTunnelOuterDefaults();
  for(const [name,value] of Object.entries(primary)){
   const fields:HTMLElement=transport==='backhaul'?$('#backhaulFields'):transport==='pango'?$('#pangoFields'):$('#nativeFields');
   const field=Array.from(fields.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[name]')).find((input)=>input.name===name);
   if(field&&value!==null&&value!==undefined&&['id','transport','mode','kind','server_id'].indexOf(name)<0)field.value=String(value);
  }
  if(transport==='pango'){const serverCfg=configs.find(c=>c.mode==='server')||primary;$('#pangoType').value=primary.pango_type||'tun';$('#pangoTransport').value=primary.pango_transport||'tcp';$('#pango_listen_port').value=serverCfg.listen_port||'';$('#pango_peer_port').value=(configs.find(c=>c.mode==='client')||primary).peer_port||'';$('#pango_listen_a').value=configs[0]?.listen_port||'';$('#pango_listen_b').value=configs[1]?.listen_port||'';$('#pango_pool').value=primary.pool||2;$('#pango_mtu').value=primary.tun_mtu||primary.mtu||1400;$('#pango_ipx_profile').value=primary.ipx_profile||'icmp';$('#pango_outer_interface').value=primary.interface||'';$('#pango_forward_ports').value=Array.isArray(serverCfg.forward_ports)?serverCfg.forward_ports.join(','):serverCfg.forward_ports||'';$('#pango_ws_path').value=primary.ws_path||'/ws';$('#pango_xhttp_path').value=primary.xhttp_path||'/xhttp';$('#pango_sni').value=primary.sni||'';$('#pango_tls_fingerprint').value=primary.tls_fingerprint||'chrome';$('#pango_reach_mode').value=primary.reach_mode||'simple';$('#pango_cdn_domain').value=primary.cdn_domain||'';$('#pango_edge_ip').value=primary.edge_ip||'';$('#pango_xhttp_cdn').checked=primary.xhttp_cdn===true;$('#pango_sni_spoof_names').value=primary.sni_spoof_names||'';$('#pango_sni_spoof_ttl').value=primary.sni_spoof_ttl||0;$('#pango_sni_spoof_strict').checked=primary.sni_spoof_strict===true;$('#pango_auto_tuning').checked=primary.auto_tuning===true;$('#pango_tuning_profile').value=primary.tuning_profile||'balance';$('#pango_workers').value=primary.workers||0;$('#pango_stream_window').value=primary.stream_window||0;$('#pango_l4_header').value=primary.l4_header||'';updatePangoFields()}
  $('#tunnelForm [name=id]').value=id;
  $('#tunnelForm [name=transport]').value=transport;
  $('#tunnelForm [name=direction]').value=primary.mode==='dualway'?'dualway':primary.mode==='client'?'direct':'reverse';
  if(transport==='backhaul'&&primary.encapsulation==='ipx'&&(primary.spoof_source||primary.expected_peer_source)){ $('#backhaulSpoofEnabled').checked=true;$('#tunnelForm [name=spoof_source_a]').value=primary.spoof_source||'';$('#tunnelForm [name=spoof_source_b]').value=primary.expected_peer_source||'';updateBackhaulFields() }
  if(transport==='wireguard'){
   $('#nativeFields [name=peer_interface]').value=configs[1]?.interface||'wg1';
   $('#nativeFields [name=wg_port]').value=primary.listen_port||51820;
   $('#nativeFields [name=mtu]').value=primary.mtu||1400;
   $('#nativeFields [name=keepalive]').value=primary.keepalive??25;
  }
  if(transport==='openconnect'){
   $('#nativeFields [name=peer_interface]').value=configs[1]?.interface||'oc1';
   $('#nativeFields [name=openconnect_port]').value=primary.port||443;
   $('#nativeFields [name=mtu]').value=primary.mtu||1350;
  }
  if(transport==='openvpn'){
   $('#nativeFields [name=peer_interface]').value=configs[1]?.interface||'ovpn1';
   $('#nativeFields [name=openvpn_port]').value=primary.port||1194;
   $('#nativeFields [name=mtu]').value=primary.mtu||1400;
  }
  if(transport==='backhaul'){
   const responder=configs.find(c=>c.mode==='server')||primary;
   $('#backhaulCarrier').value=primary.tun_carrier&&primary.tun_carrier!=='tcp'?primary.tun_carrier:(primary.carrier||'tun');$('#backhaulEncap').value=primary.encapsulation||'tcp';updateBackhaulFields();
   $('#backhaulFields [name=endpoint]').value=responder.listen||'0.0.0.0:18443';$('#backhaulFields [name=ports]').value=responder.ports||'';$('#backhaulFields [name=pool]').value=primary.pool||8;for(const cfg of configs){if(cfg.mode==='server'){for(const key of ['cert','key'])if(cfg[key])form.elements[key].value=cfg[key]}else{for(const key of ['ca','sni','edge'])if(cfg[key])form.elements[key].value=cfg[key]}}
  }
 }catch(error){editingTunnel=null;setTunnelDialogMode(false);alert('خواندن تنظیمات تونل ناموفق بود: '+errorMessage(error))}
}
$('#newTunnel').onclick=openTunnel;$('#closeTunnel').onclick=closeTunnelDialog;$('#tunnelDialog').onclick=(e:MouseEvent)=>{if(e.target===e.currentTarget)closeTunnelDialog()};
function tunnelEndpointHost(id:string):string{if(id==='local')return $('#panelHost').value.trim();return state.servers.find(x=>x.id===id)?.host||''}
function speedtestNotice(result:{state?:string;a_to_b_mbps?:number;b_to_a_mbps?:number;error?:string}|null|undefined):string{return result?.state==='unsupported'?'':result?.state==='complete'?` · سرعت تقریبی A→B ${Number(result.a_to_b_mbps).toFixed(2)} و B→A ${Number(result.b_to_a_mbps).toFixed(2)} Mbps`:result?.error?` · تست سرعت انجام نشد: ${result.error}`:''}
function updatePanelHostVisibility(){const required=$('#serverASelect').value==='local'||$('#serverBSelect').value==='local',field=$('#panelHostField'),input=$('#panelHost');if(field)field.hidden=!required;if(input)input.required=required}
function updateTunnelOuterDefaults(){const a=tunnelEndpointHost($('#serverASelect').value),b=tunnelEndpointHost($('#serverBSelect').value);if(a)$('#nativeFields [name=outer_local]').value=a;if(b)$('#nativeFields [name=outer_peer]').value=b}
$('#serverASelect').onchange=()=>{updateTunnelOuterDefaults();updatePanelHostVisibility()};$('#serverBSelect').onchange=()=>{updateTunnelOuterDefaults();updatePanelHostVisibility()};$('#panelHost').oninput=()=>{if($('#serverASelect').value==='local'||$('#serverBSelect').value==='local')updateTunnelOuterDefaults()};
$('#direction').onchange=(e:Event)=>{const client=(e.target as HTMLSelectElement).value==='direct';$('#backhaulFields [name="endpoint"]').value='0.0.0.0:18443';$('#backhaulFields [name="endpoint"]').previousElementSibling.textContent='آدرس شنود سمت پاسخ‌دهنده';$('#nativeFields [name=role]').value=client?'client':'server'};
function updateBackhaulFields(){const carrier=$('#backhaulCarrier').value,tun=true,ipx=carrier==='tun'&&$('#backhaulEncap')?.value==='ipx',tls=['wss','wssmux','anytls'].includes(carrier),ws=['ws','wss','wsmux','wssmux','xwsmux'].includes(carrier),spoof=$('#backhaulSpoofEnabled')?.checked===true;$$('.bh-encap').forEach(x=>x.hidden=carrier!=='tun');$$('.bh-tun').forEach(x=>x.hidden=!tun||ipx);$$('.bh-ipx').forEach(x=>x.hidden=!ipx);$$('.bh-spoof-value,.bh-spoof-note').forEach(x=>x.hidden=!ipx||!spoof);$$('.bh-tun-name,.bh-mtu').forEach(x=>x.hidden=!tun);$$('.bh-listen').forEach(x=>x.hidden=ipx);$$('.bh-carrier').forEach(x=>x.hidden=tun);$$('.bh-tls').forEach(x=>x.hidden=!tls);$$('.bh-ws').forEach(x=>x.hidden=!ws);const auto=$('#auto_mtu');if(auto){auto.disabled=!tun||ipx;if(auto.disabled)auto.checked=false;auto.closest('.field')?.classList.toggle('disabled',auto.disabled)}$('#backhaulHint').textContent=ipx?'IPX از بسته‌های خام روی رابط شبکه استفاده می‌کند؛ این حالت با شبکهٔ بیرونی IPv4 و دسترسی خام شبکه کار می‌کند و پینگ IP تونل معمولی ارائه نمی‌دهد.':tun?'IP داخلی و نام رابط پس از بررسی دو سرور خودکار انتخاب می‌شوند.':'برای carrierهای انتقال، روی سمت شنونده پورت‌مپ سرویس را وارد کن؛ این حالت رابط TUN و IP داخلی ایجاد نمی‌کند.'}let pangoModeCapabilities:Array<{id:string;transports:string[]}>=[];function updatePangoFields(){const type=$('#pangoType')?.value||'tun',transport=$('#pangoTransport')?.value||'tcp',isPango=$('#transport')?.value==='pango',opts=$$('#pangoTransport option'),tunOptions=pangoModeCapabilities.find((mode)=>mode.id==='tun')?.transports||['tcp','udp','ipx','dns','ssh','PGprotocol-NUM1','PGprotocol-NUM2','PGprotocol-NUM3'];for(const option of opts){const tun=tunOptions.includes(option.value);option.hidden=type==='tun'?!tun:tun;option.disabled=option.hidden}if($('#pangoTransport').selectedOptions[0]?.hidden){const first=pangoModeCapabilities.find((mode)=>mode.id===type)?.transports?.[0];if(first)$('#pangoTransport').value=first}const selected=$('#pangoTransport').value,dual=isPango&&type==='tun'&&['tcp','udp'].includes(selected);$$('.pango-tun').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='tun');$$('.pango-ipx').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='tun'||selected!=='ipx');$$('.pango-l4').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun');$$('.pango-global').forEach((el:HTMLElement)=>el.hidden=!isPango);const web=['ws','wss'].includes(selected),xhttp=['xhttp','xhttps'].includes(selected),tls=['tls','wss','xhttps'].includes(selected),reach=$('#pango_reach_mode'),spoof=reach?.value==='spoof'||reach?.value==='cdnspoof',cdn=reach?.value==='cdn'||reach?.value==='cdnspoof';$$('.pango-l4-web').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!web);$$('.pango-l4-xhttp').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!xhttp);$$('.pango-l4-tls').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!tls);$$('.pango-l4-cdn').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!cdn);$$('.pango-l4-spoof').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!spoof);if(reach){for(const option of Array.from(reach.options as HTMLOptionsCollection) as HTMLOptionElement[]){const cdnAllowed=['ws','wss','xhttp','xhttps'].includes(selected),spoofAllowed=selected!=='tcpfwd'&&$('#direction').value==='direct',restricted=((option.value==='cdn'||option.value==='cdnspoof')&&!cdnAllowed)||((option.value==='spoof'||option.value==='cdnspoof')&&!spoofAllowed);option.hidden=restricted;option.disabled=restricted}if(reach.selectedOptions[0]?.disabled)reach.value='simple'}$$('.pango-tun-note').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='tun');$$('.pango-l4-note').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun');$$('.pango-port').forEach((el:HTMLElement)=>el.hidden=!isPango||dual);$$('.pango-dual').forEach((el:HTMLElement)=>el.hidden=!dual);$$('.pango-direction').forEach((el:HTMLElement)=>el.hidden=!dual);if(!dual&&$('#direction').value==='dualway')$('#direction').value='direct';$('#pangoFields').hidden=!isPango;}async function loadPangoCapabilities(){try{const caps=await api<{modes:Array<{id:string;transports:string[]}>;ipx_profiles:string[]}>('/api/v1/tunnels/pango-capabilities');pangoModeCapabilities=caps.modes||[];const select=$('#pangoTransport'),labels:Record<string,string>={tcp:'TCP',udp:'UDP',ipx:'IPX خام',dns:'DNS mimicry',ssh:'SSH mimicry','PGprotocol-NUM1':'PGprotocol-NUM1','PGprotocol-NUM2':'PGprotocol-NUM2','PGprotocol-NUM3':'PGprotocol-NUM3',tcpfwd:'TCP Forward',tls:'TLS',ws:'WebSocket',wss:'WebSocket TLS',xhttp:'XHTTP',xhttps:'XHTTPS'};select.replaceChildren(...pangoModeCapabilities.flatMap((mode)=>mode.transports.map((value)=>{const option=document.createElement('option');option.value=value;option.textContent=labels[value]||value;return option})));const profile=$('#pango_ipx_profile');profile.replaceChildren(...(caps.ipx_profiles||[]).map((value)=>{const option=document.createElement('option');option.value=value;option.textContent=value.toUpperCase();return option}));updatePangoFields()}catch(error){console.warn('Could not load bundled Pango capabilities',error)}}
$('#pangoType').onchange=updatePangoFields;$('#pangoTransport').onchange=updatePangoFields;$('#pango_reach_mode').onchange=updatePangoFields;$('#direction').addEventListener('change',updatePangoFields);$('#backhaulCarrier').onchange=updateBackhaulFields;$('#backhaulEncap').onchange=updateBackhaulFields;$('#backhaulSpoofEnabled').onchange=updateBackhaulFields;
$('#nativeFields [name=encap]').onchange=()=>$('#transport').dispatchEvent(new Event('change'));$('#transport').addEventListener('change',(e:Event)=>{if((e.target as HTMLSelectElement).value!=='backhaul')$('#auto_mtu').disabled=false});$('#transport').onchange=(e:Event)=>{const kind=(e.target as HTMLSelectElement).value,native=kind!=='backhaul'&&kind!=='pango',wireguardAuto=kind==='wireguard';$('#nativeFields [name=interface]').readOnly=Boolean(editingTunnel)||wireguardAuto;const wgPeerInterface=$('#nativeFields .native-extra[data-for=\"wireguard\"] input[name=peer_interface]');if(wgPeerInterface){wgPeerInterface.readOnly=Boolean(editingTunnel)||wireguardAuto;if(wireguardAuto)wgPeerInterface.placeholder='رابط تصادفی پس از بررسی دو سرور ساخته می‌شود'}$('#direction').parentElement.hidden=kind==='wireguard';if(kind==='wireguard'&&$('#nativeFields [name=interface]').value==='tun1')$('#nativeFields [name=interface]').value='wg0';if(kind==='openvpn'&&$('#nativeFields [name=interface]').value==='tun1')$('#nativeFields [name=interface]').value='ovpn0';if(kind==='openconnect'&&$('#nativeFields [name=interface]').value==='tun1')$('#nativeFields [name=interface]').value='oc0';if(kind!=='openconnect'&&$('#nativeFields [name=interface]').value==='oc0')$('#nativeFields [name=interface]').value='tun1';if(kind!=='openvpn'&&$('#nativeFields [name=interface]').value==='ovpn0')$('#nativeFields [name=interface]').value='tun1';if(kind!=='wireguard'&&$('#nativeFields [name=interface]').value==='wg0')$('#nativeFields [name=interface]').value='tun1';$('#nativeFields').hidden=!native;$('#backhaulFields').hidden=native||kind==='pango';$('#nativeFields').hidden=!native||kind==='pango';$('#pangoFields').hidden=kind!=='pango';updatePangoFields();const ident=$('#tunnelForm [name=id]');ident.maxLength=native?41:48;ident.pattern=native?'[a-z0-9][a-z0-9_-]{0,40}':'[a-z0-9][a-z0-9_-]{0,47}';$$('.native-extra').forEach((el:HTMLElement)=>{const show=(el.dataset.for||'').split(',').includes(kind);el.hidden=!show;el.querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select').forEach((x)=>x.required=show&&(['fou_port','vni','erspan_index','wg_port','openvpn_port','openconnect_port','encap'].includes(x.name)||(kind==='esp'&&['spi','peer_spi','enc_key','auth_key','peer_enc_key','peer_auth_key'].includes(x.name)))&&!(kind==='l2tpv3'&&$('#nativeFields [name=encap]').value==='ip'&&['udp_sport','udp_dport'].includes(x.name))&&!(['geneve','vxlan'].includes(kind)&&['vni','port'].includes(x.name)))});const autoVxlan=['geneve','vxlan'].includes(kind);for(const name of ['vni','port']){const input=$(`#nativeFields [name=${name}]`);if(input){input.readOnly=autoVxlan;input.placeholder=autoVxlan?'انتخاب خودکار پس از بررسی دو سرور':''}}const ipv6=['sit-fou','sit-isatap'].includes(kind),openconnect=kind==='openconnect',autoPair=['gre','ipip','gretap','gre-fou','ipip-fou','l2tpv3','ipsec-ikev2','ipsec-esp-udp','esp','geneve','vxlan','sit-isatap'].includes(kind),innerLocal=$('#nativeFields [name="inner_local"]'),innerPeer=$('#nativeFields [name="inner_peer"]');innerLocal.readOnly=autoPair;innerPeer.readOnly=autoPair;innerLocal.placeholder=autoPair?'بعد از بررسی دو سرور، پنل خودکار می‌سازد':ipv6?'2001:db8:1::1/64':openconnect?'10.250.0.2/30':'10.250.0.1/30';innerPeer.placeholder=autoPair?'بعد از بررسی دو سرور، پنل خودکار می‌سازد':ipv6?'2001:db8:1::2/64':openconnect?'10.250.0.1/30':'10.250.0.2/30';const dir=$('#direction').value;$('#nativeFields [name=role]').value=dir==='direct'?'client':'server';$('#formHint').textContent=['ipsec-ikev2','ipsec-esp-udp'].includes(kind)?'پنل IPهای داخلی، شناسه‌های IKE، PSK مشترک و نقش دو peer را خودکار می‌سازد.':kind==='wireguard'?'رابط شبکه و کلیدهای WireGuard پس از بررسی هر دو سرور خودکار انتخاب و ساخته می‌شوند. پورت UDP باید در فایروال میزبان و ارائه‌دهنده باز باشد.':kind==='openvpn'?'گواهی‌های CA و دو peer خودکار ساخته و امن منتقل می‌شوند؛ جهت Direct/Reverse نقش client و server را تعیین می‌کند. پورت UDP در فایروال سرور شنونده باید باز باشد.':kind==='sit-isatap'?'پنل یک پیشوند IPv6 خصوصی آزاد و دو آدرس جداگانه برای دو سر ISATAP انتخاب می‌کند.':kind==='sit-fou'?'برای هر سمت یک IPv6 داخلی وارد کن؛ دو آدرس باید متفاوت و در یک پیشوند باشند، مثل 2001:db8:1::1/64 و 2001:db8:1::2/64.':kind==='openconnect'?'ocserv/OpenConnect با گواهی دوطرفه و pool ثابت /30 ساخته می‌شود؛ یک IP برای سمت server و تنها IP قابل تخصیص برای client است. پورت TCP و UDP باید در فایروال سمت سرور باز باشد.':['geneve','vxlan'].includes(kind)?'رابط، IPهای داخلی، VNI و پورت UDP پس از بررسی تداخل شبکه‌ها و پورت‌های هر دو سرور خودکار انتخاب می‌شوند؛ UDP port را در فایروال دو سرور و ارائه‌دهنده باز کن.':autoPair?'پنل مرکزی رابط تصادفی و IP داخلی خصوصی را با بررسی آدرس‌ها و مسیرهای هر دو سرور انتخاب می‌کند؛ مقدار نهایی پس از ساخت نمایش داده می‌شود.':kind==='erspan'?'ERSPAN یک‌طرفه است: رابط مبدأ را در فرستنده وارد کنید و در گیرنده خالی بگذارید.':kind==='l2tpv3'?'شناسه‌های peer و پورت‌های UDP سمت مقابل را جابه‌جا وارد کنید.':kind.endsWith('-fou')?'پورت FoU در هر دو طرف باید یکسان باشد.':'برای ساخت هر دو سر، local و peer را در سمت مقابل معکوس کنید.'};
async function listEndpointTunnels(server:string):Promise<TunnelRecord[]>{if(server==='local'){const result=await api('/api/v1/tunnels') as {items?:TunnelRecord[]};return result.items||[]}const result=await api(`/api/v1/servers/${encodeURIComponent(server)}/tunnels`) as {items?:{items?:TunnelRecord[]}};return result.items?.items||[]}
$('#tunnelForm').onsubmit=async (e:SubmitEvent)=>{
 e.preventDefault();
 const f=new FormData(e.currentTarget as HTMLFormElement),editing=Boolean(editingTunnel),transport=String(editing?editingTunnel?.transport:f.get('transport')||'native'),native=transport!=='backhaul'&&transport!=='pango',direction=String(f.get('direction')||'direct') as TunnelDirection,serverA=String(editing?editingTunnel?.endpoints[0]:f.get('server_a')||''),serverB=String(editing?editingTunnel?.endpoints[1]:f.get('server_b')||''),id=String(editing?editingTunnel?.id:f.get('id')||''),submit=$('#submitTunnel');
 if(transport==='sit-fou'&&(!String(f.get('inner_local')||'').trim()||!String(f.get('inner_peer')||'').trim())){$('#tunnelError').textContent='برای SIT FoU، آدرس IPv6 داخلی این سمت و peer را وارد کن؛ هر دو باید در یک پیشوند باشند.';return}
 if(serverA===serverB){$('#tunnelError').textContent='برای تونل دوطرفه، دو سرور متفاوت انتخاب کن.';return}
 const hostA=tunnelEndpointHost(serverA),hostB=tunnelEndpointHost(serverB);
 if(!hostA||!hostB){$('#tunnelError').textContent='IP یا نام میزبان هر دو سرور لازم است.';return}
 let autoMtu=null;const mtuApplicable=native||(f.get('carrier')!=='tun'||f.get('encapsulation')!=='ipx'),autoMtuEnabled=!editing&&transport!=='pango'&&mtuApplicable&&f.get('auto_mtu')==='on';if(autoMtuEnabled){const status=$('#mtuStatus');submit.disabled=true;showTunnelProgress('در حال سنجش MTU مسیر از هر دو سرور…');$('#tunnelError').textContent='';try{const measured=await api('/api/v1/tunnels/mtu-probe',{method:'POST',body:JSON.stringify({server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,transport})});autoMtu=Math.min(1400,Number(measured.mtu));status.textContent=`MTU پیشنهادی ${autoMtu} · مسیرها ${measured.path_mtu_a}/${measured.path_mtu_b} · سربار ${measured.overhead} · ${measured.method_a}/${measured.method_b}`;$('#tunnelError').textContent=`MTU مسیر اندازه‌گیری شد: ${autoMtu}`;hideTunnelProgress()}catch(error){hideTunnelProgress();$('#tunnelError').textContent='تشخیص MTU ناموفق بود: '+errorMessage(error)+' · می‌توانی محاسبه خودکار را خاموش و مقدار را دستی وارد کنی.';submit.disabled=false;return}}
 if(transport==='pango'){
  const pangoType=String(f.get('pango_type')||'tun'),pangoTransport=String(f.get('pango_transport')||'tcp'),forwardPorts=String(f.get('pango_forward_ports')||'').split(',').map(x=>x.trim()).filter(Boolean);
  if(pangoType==='no-tun'&&!forwardPorts.length){$('#tunnelError').textContent='برای حالت No-TUN، پورت‌های فوروارد سمت Server را وارد کن.';return}
  const reachMode=String(f.get('pango_reach_mode')||'simple'),request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,direction,pango_type:pangoType,pango_transport:pangoTransport,listen_port:Number(f.get('pango_listen_port'))||null,peer_port:Number(f.get('pango_peer_port'))||null,listen_port_a:Number(f.get('pango_listen_a'))||null,listen_port_b:Number(f.get('pango_listen_b'))||null,pool:Number(f.get('pango_pool'))||2,tun_mtu:Number(f.get('pango_mtu'))||1400,ipx_profile:String(f.get('pango_ipx_profile')||'icmp'),outer_interface:String(f.get('pango_outer_interface')||''),algorithm:String(f.get('pango_algorithm')||'aes-256-gcm'),license_key:String(f.get('pango_license_key')||''),license_server:String(f.get('pango_license_server'))==='b'?serverB:serverA,forward_ports:forwardPorts,l4_direction:direction,l4_header:String(f.get('pango_l4_header')||''),ws_path:String(f.get('pango_ws_path')||'/ws'),xhttp_path:String(f.get('pango_xhttp_path')||'/xhttp'),sni:String(f.get('pango_sni')||''),tls_fingerprint:String(f.get('pango_tls_fingerprint')||'chrome'),reach_mode:reachMode,cdn_domain:String(f.get('pango_cdn_domain')||''),edge_ip:String(f.get('pango_edge_ip')||''),xhttp_cdn:f.get('pango_xhttp_cdn')==='on',sni_spoof_names:String(f.get('pango_sni_spoof_names')||''),sni_spoof_ttl:Number(f.get('pango_sni_spoof_ttl'))||0,sni_spoof_strict:f.get('pango_sni_spoof_strict')==='on',auto_tuning:f.get('pango_auto_tuning')==='on',tuning_profile:String(f.get('pango_tuning_profile')||'balance'),workers:Number(f.get('pango_workers'))||0,stream_window:Number(f.get('pango_stream_window'))||0};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?'در حال به‌روزرسانی دو سمت Pango…':'در حال تخصیص منابع و ساخت دو سمت Pango…');
  try{const result=await api('/api/v1/tunnels/pango-pair',{method:'POST',body:JSON.stringify(request)});const allocatedPorts=Object.entries(result.configs||{}).map(([sid,cfg]:[string,any])=>cfg.listen_port?`${sid}:${cfg.listen_port}`:'').filter(Boolean).join('، ');let speedNotice='';if(pangoType==='tun'&&pangoTransport!=='ipx'){showTunnelProgress('تونل Pango ساخته شد؛ در حال سنجش IP داخلی دوطرفه…');try{speedNotice=speedtestNotice(await runTunnelSpeedtest(id,serverA,serverB))}catch(error){speedNotice=' · سنجش سرعت اجرا نشد: '+errorMessage(error)}}hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(pangoType==='tun'?`Pango ${pangoTransport} ساخته شد · رابط ${result.configs?.[serverA]?.tun_name||'خودکار'} و IP داخلی تخصیص یافت · پورت شنود ${allocatedPorts||'خودکار'}. پورت تخصیص‌یافته را در firewall سرور شنونده باز کن.`:'Pango No-TUN ساخته شد؛ این حالت به‌وسیلهٔ فوروارد داخلی هسته کار می‌کند و در Mesh/HAProxy قابل استفاده نیست.')+speedNotice;await refreshAll();submit.disabled=true;submit.textContent='انجام شد'}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 if(transport==='openconnect'){
  const request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,inner_local:f.get('inner_local'),inner_peer:f.get('inner_peer'),interface:f.get('interface')||'oc0',peer_interface:f.get('peer_interface')||'oc1',port:Number(f.get('openconnect_port'))||443,mtu:autoMtu||Number(f.get('mtu'))||1350,direction};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?'در حال به‌روزرسانی OpenConnect روی دو سرور…':'در حال ساخت OpenConnect روی دو سرور…');
  try{const result=await api('/api/v1/tunnels/openconnect-pair',{method:'POST',body:JSON.stringify(request)});hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=editing?'OpenConnect به‌روزرسانی شد.':`OpenConnect ساخته شد · pool ${result.pool} · پورت TCP/UDP ${result.tcp_udp_port} را در فایروال سمت سرور باز کن. پنجره را خودت ببند.`;await refreshAll();submit.disabled=true;submit.textContent='انجام شد'}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 if(transport==='openvpn'){
  const request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,inner_local:f.get('inner_local'),inner_peer:f.get('inner_peer'),interface:f.get('interface')||'ovpn0',peer_interface:f.get('peer_interface')||'ovpn1',port:Number(f.get('openvpn_port'))||1194,mtu:autoMtu||Number(f.get('mtu'))||1400,direction};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?'در حال به‌روزرسانی OpenVPN روی دو سرور…':'در حال ساخت گواهی و راه‌اندازی OpenVPN…');
  try{const result=await api('/api/v1/tunnels/openvpn-pair',{method:'POST',body:JSON.stringify(request)});showTunnelProgress('تونل آماده شد؛ در حال سنجش سرعت دوطرفه…');const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(editing?'OpenVPN به‌روزرسانی شد.':`OpenVPN ساخته شد · پورت UDP ${result.udp_port} را در فایروال سرور شنونده و ارائه‌دهنده باز کن. پنجره را خودت ببند.`)+speedtestNotice(speed);await refreshAll();submit.disabled=true;submit.textContent='انجام شد'}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 if(transport==='wireguard'){
  const request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,inner_local:f.get('inner_local'),inner_peer:f.get('inner_peer'),interface:f.get('interface')||'wg0',peer_interface:f.get('peer_interface')||'wg1',port:Number(f.get('wg_port'))||51820,keepalive:Number(f.get('keepalive'))||0,mtu:autoMtu||Number(f.get('mtu'))||1400,direction};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?'در حال به‌روزرسانی WireGuard روی دو سرور…':'در حال ساخت کلیدها و راه‌اندازی WireGuard…');
  try{const result=await api('/api/v1/tunnels/wireguard-pair',{method:'POST',body:JSON.stringify(request)});showTunnelProgress('تونل آماده شد؛ در حال سنجش سرعت دوطرفه…');const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(editing?'تنظیمات هر دو همتای WireGuard به‌روزرسانی شد.':`WireGuard ساخته شد · پورت UDP ${result.udp_port} را در فایروال هر دو سرور و فایروال ارائه‌دهنده باز کن. پنجره را خودت ببند.`)+speedtestNotice(speed);await refreshAll();submit.disabled=true;submit.textContent='انجام شد'}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 const a:TunnelConfig={id,transport,mode:direction==='direct'?'client':'server'};let b:TunnelConfig,sharedSecret:string|null=null;
 if(native){
  for(const k of ['outer_local','outer_peer','inner_local','inner_peer','key','vni','port','erspan_index','erspan_key','mirror_interface','fou_port','tunnel_id','peer_tunnel_id','session_id','peer_session_id','encap','udp_sport','udp_dport','role','local_id','remote_id','psk','spi','peer_spi','enc_key','auth_key','peer_enc_key','peer_auth_key','mtu'])if(f.get(k)!==null&&f.get(k)!=='')a[k]=['mtu','key','vni','port','erspan_index','erspan_key','fou_port','tunnel_id','peer_tunnel_id','session_id','peer_session_id','udp_sport','udp_dport','spi','peer_spi'].includes(k)?Number(f.get(k)):f.get(k);
  a.interface=String($('#nativeFields [name="interface"]').value||'tun1').trim();if(autoMtu)a.mtu=autoMtu;a.outer_local=f.get('outer_local')||hostA;a.outer_peer=f.get('outer_peer')||hostB;
  if(['gre','gretap','gre-fou'].includes(transport)&&!a.key)a.key=window.crypto?.getRandomValues?window.crypto.getRandomValues(new Uint32Array(1))[0]||1:Math.floor(Math.random()*4294967295)+1;
  b=makePeerConfig(a,transport,direction);
 }else{
  const selectedCarrier=String(f.get('carrier')||'tun'),carrier='tun',encapsulation=selectedCarrier==='tun'?String(f.get('encapsulation')||'tcp'):'tcp',secretKind=carrier==='tun'&&encapsulation==='ipx'?'psk':'token';
  a.carrier=carrier;a.encapsulation=encapsulation;if(encapsulation!=='ipx')a.tun_carrier=selectedCarrier==='tun'?'tcp':selectedCarrier;
  for(const k of ['tun_local','tun_remote','tun_name','health_port','local_ip','peer_ip','interface','ipx_profile','ports','pool','cert','key','ca','sni','edge','source_bind']){const value=f.get(k);if(value!==null&&value!=='')a[k]=k==='source_bind'?String(value).split(',').map(x=>x.trim()).filter(Boolean):['health_port','pool'].includes(k)?Number(value):String(value).trim()}
  if(encapsulation==='ipx'&&f.get('spoof_enabled')==='on'){const spoofA=String(f.get('spoof_source_a')||'').trim(),spoofB=String(f.get('spoof_source_b')||'').trim();if(!spoofA&&!spoofB){$('#tunnelError').textContent='برای فعال‌کردن تغییر IP مبدأ، IP ساختگی سرور A یا B را وارد کن.';return}if(spoofA)a.spoof_source=spoofA;if(spoofB)a.expected_peer_source=spoofB}
  a.tun_mtu=Number(f.get('tun_mtu'))|| (secretKind==='psk'?1320:1400);
  a.accept_udp=selectedCarrier==='tcp'&&f.get('accept_udp')==='on';a.proxy_protocol=!['tun','ws'].includes(selectedCarrier)&&f.get('proxy_protocol')==='on';
  if(editing){a.secret_managed=editingTunnel?.configs[0].secret_managed===true;a.secret_file=editingTunnel?.configs[0].secret_file||`/etc/backhaul/secrets/${id}.${secretKind}`}
  else if(f.get('secret_file')){a.secret_file=String(f.get('secret_file')).trim();a.secret_managed=false}
  else{const bytes=new Uint8Array(32);window.crypto.getRandomValues(bytes);a.secret_file=`/etc/backhaul/secrets/${id}.${secretKind}`;a.secret_managed=true;sharedSecret=secretKind==='psk'?btoa(String.fromCharCode(...bytes)):[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('')}
  const listen=String(f.get('endpoint')||'0.0.0.0:18443'),port=listen.slice(listen.lastIndexOf(':')+1);
  if(selectedCarrier!=='tun'&&(!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535)){if(direction==='reverse'){ $('#tunnelError').textContent='پورت شنود باید بین 1 تا 65535 باشد.';return}}

  if(carrier==='tun'&&encapsulation==='ipx'&&(!validIPv4(a.local_ip)||!validIPv4(a.peer_ip))){ $('#tunnelError').textContent='IP بیرونی هر دو سرور را به‌صورت IPv4 خالی وارد کن؛ /CIDR مثل /24 مجاز نیست.';return }
  const modeA=direction==='direct'?'client':'server',modeB=modeA==='client'?'server':'client';a.mode=modeA;
  b=makePeerConfig(a,transport,direction);b.mode=modeB;for(const cfg of [a,b]){if(cfg.mode==='server'){delete cfg.ca;delete cfg.sni;delete cfg.edge}else{delete cfg.cert;delete cfg.key;delete cfg.accept_udp;delete cfg.proxy_protocol;delete cfg.ports}}
  if(carrier==='tun'&&encapsulation==='tcp'){
   const baseHealth=Number(f.get('health_port'))||19080;a.health_port=editing&&editingTunnel?.configs[0].health_port?Number(editingTunnel.configs[0].health_port):nextHealthPort(state.tunnels,serverA,baseHealth);b.health_port=editing&&editingTunnel?.configs[1].health_port?Number(editingTunnel.configs[1].health_port):nextHealthPort(state.tunnels,serverB,baseHealth);
  }
  if(selectedCarrier!=='tun'){
   delete a.tun_local;delete a.tun_remote;delete b.tun_local;delete b.tun_remote;delete a.tun_name;delete b.tun_name;delete a.tun_mtu;delete b.tun_mtu;delete a.health_port;delete b.health_port;
   a.ports=modeA==='server'?String(f.get('ports')||''):'';b.ports=modeB==='server'?String(f.get('ports')||''):'';
  }
  const peer=direction==='direct'?hostB:hostA,formattedPeer=peer.includes(':')&&!peer.startsWith('[')?'['+peer+']':peer;
  a[modeA==='server'?'listen':'peer']=modeA==='server'?listen:`${formattedPeer}:${port}`;
  b[modeB==='server'?'listen':'peer']=modeB==='server'?listen:`${formattedPeer}:${port}`;
 }
 if(native){
  const request={action:editing?'update':'create',id,transport,server_a:serverA,server_b:serverB,config_a:a,config_b:b};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?'در حال بررسی دو سرور و تخصیص رابط و IP آزاد برای به‌روزرسانی…':'در حال بررسی دو سرور و تخصیص رابط و IP آزاد…');
  try{const result=await api('/api/v1/tunnels/native-pair',{method:'POST',body:JSON.stringify(request)});showTunnelProgress('تونل آماده شد؛ در حال سنجش سرعت دوطرفه…');const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();const udpNotice=transport==='l2tpv3'&&result.udp_ports?.length?` · پورت‌های UDP ${result.udp_ports.join(' و ')} را در فایروال دو سر باز کن`:['gre-fou','ipip-fou','sit-fou'].includes(transport)&&result.fou_port?` · FoU UDP ${result.fou_port} را در فایروال دو سر باز کن`:'';$('#tunnelError').className='notice';$('#tunnelError').textContent=`${editing?'تونل به‌روزرسانی شد':'تونل ساخته شد'} · رابط ${result.interface||'—'} · IPهای داخلی ${result.inner_local||'—'} ⇄ ${result.inner_peer||'—'} · وضعیت هر دو سمت بررسی شد${['vxlan','geneve'].includes(transport)?` · VNI ${result.vni} · UDP ${result.port} را در فایروال دو سر باز کن`:''}${udpNotice}${speedtestNotice(speed)}.`;await refreshAll();submit.disabled=true;submit.textContent='انجام شد'}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 const rows=[{server:serverA,data:a},{server:serverB,data:b}],ordered=rows.sort((x,y)=>(x.data.mode==='server'?-1:1)-(y.data.mode==='server'?-1:1));
 $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?'در حال پاک‌سازی کامل دو سمت و ساخت دوبارهٔ تونل…':'در حال ساخت دو سمت تونل؛ بررسی سرویس تا ۲۰ ثانیه…');
 if(editing){
  try{
   await api('/api/v1/tunnels/rebuild',{method:'POST',body:JSON.stringify({id,operation:'update',servers:[serverA,serverB],configs:{[serverA]:a,[serverB]:b}})});
  }catch(error){
   hideTunnelProgress();$('#tunnelError').textContent=errorMessage(error);submit.disabled=false;await refreshAll();return;
  }
 }else{
  const created=[],createdSecrets=[],attempted=[];
  try{
   const before=await Promise.all([serverA,serverB].map(async (server):Promise<[string,TunnelRecord[]]>=>[server,await listEndpointTunnels(server)]));
   const occupied=before.filter(([server,items])=>items.some(item=>item.id===id)).map(([server])=>server);
   if(occupied.length)throw Error(`شناسهٔ ${id} از قبل روی ${occupied.join(' و ')} وجود دارد؛ ابتدا همان تونل را بررسی یا حذف کن.`);
   if(!native&&a.secret_managed){for(const server of [serverA,serverB]){await api(secretUrl(server),{method:'POST',body:JSON.stringify({id,action:'create',kind:a.encapsulation==='ipx'?'psk':'token',value:sharedSecret})});createdSecrets.push({server,kind:a.carrier==='tun'&&a.encapsulation==='ipx'?'psk':'token'})}}
   attempted.push(serverA,serverB);
   const result=await api('/api/v1/tunnels/backhaul-pair',{method:'POST',body:JSON.stringify({id,servers:[serverA,serverB],configs:{[serverA]:a,[serverB]:b}})});Object.assign(a,result.configs[serverA]);Object.assign(b,result.configs[serverB]);created.push(serverA,serverB);
  }catch(error){
   // A remote request may time out or return a startup warning after the tunnel
   // was already installed. Reconcile both endpoints before rolling anything back.
   showTunnelProgress('خطای پاسخ دریافت شد؛ در حال بررسی وضعیت واقعی دو سمت تونل…');
   const checks=await Promise.allSettled(attempted.map(async server=>{
    const items=await listEndpointTunnels(server),item=items.find(entry=>entry.id===id);
    if(!item)return null;
    const detailed=server==='local'?await api<TunnelRecord>(`/api/v1/tunnels/${encodeURIComponent(id)}`).catch(()=>item):item;
    return {...detailed,server_id:server};
   }));
   const observed=checks.flatMap(result=>result.status==='fulfilled'&&result.value?[result.value]:[]);
   const present=new Set(observed.map(item=>item.server_id));
   const bothPresent=[serverA,serverB].every(server=>present.has(server));
   const bothActive=bothPresent&&[serverA,serverB].every(server=>observed.some(item=>item.server_id===server&&activeTunnelOn(item)));
   if(bothActive){
    hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=`تونل ${id} روی هر دو سرور ثبت و فعال است. یک درخواست خطا برگرداند، اما وضعیت واقعی دو سمت تأیید شد؛ پنجره را خودت ببند.`;
    submit.disabled=true;submit.textContent='ساخته شد';await refreshAll();return;
   }
   const cleanupTargets=[...new Set([...created,...observed.map(item=>item.server_id)])];
   const rollback=await Promise.allSettled(cleanupTargets.map(server=>api(endpointUrl(server,transport,id,'delete'),{method:'POST',body:'{}'}))),secretsRollback=await Promise.allSettled(createdSecrets.map(({server,kind})=>api(secretUrl(server),{method:'POST',body:JSON.stringify({id,action:'delete',kind})}))),failed=rollback.some(x=>x.status==='rejected')||secretsRollback.some(x=>x.status==='rejected');
   const cleanupMessage=!attempted.length?' · هیچ تغییری روی سرورها انجام نشد. ':bothPresent?' · هر دو سمت ثبت شده بودند ولی دست‌کم یک سرویس فعال گزارش نشد. ':' · ';
   hideTunnelProgress();$('#tunnelError').textContent=errorMessage(error)+cleanupMessage+(failed?'پاک‌سازی کامل نشد؛ وضعیت دو سرور را بررسی کن.':'پاک‌سازی سمت‌های ثبت‌شده انجام شد.');submit.disabled=false;await refreshAll();return;
  }
 }
 showTunnelProgress('تونل آماده شد؛ در حال سنجش سرعت دوطرفه…');const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(editing?'تنظیمات تونل روی دو سرور ذخیره شد. پنجره باز می‌ماند؛ برای بستن، خودت «بستن» را بزن.':`تونل ${id} روی هر دو سرور ساخته و اجرا شد. پنجره باز می‌ماند؛ برای بستن، خودت «بستن» را بزن.`)+speedtestNotice(speed);submit.disabled=true;submit.textContent='انجام شد';await refreshAll();
};
const { loadAccounts } = createAccountsFeature(api,state);
const canViewAvaUsers=()=>!$('#app').hidden&&state.role==='admin'&&state.page==='service-users';
const avaSubscriptions=createAvaSubscriptions(api,canViewAvaUsers);
const canViewAvaBilling=()=>!$('#app').hidden&&state.role==='admin'&&state.page==='service-billing';
const avaBillingPage=createAvaBillingPage($('#avaOwnerBilling'),$('#avaOwnerBillingStatus'),api,canViewAvaBilling);
const mmdOwnerSection=$<HTMLDetailsElement>('#avaMmdOwnerSection');
const mmdOwnerBilling=createMmdBilling($('#avaMmdOwnerBilling'),'owner');
mmdOwnerSection.ontoggle=()=>{
 if(mmdOwnerSection.open&&canViewAvaBilling())mmdOwnerBilling.open();
 else mmdOwnerBilling.close();
};
const mmdRepresentative=createMmdRepresentative();

const canViewAvaAdmins=()=>!$('#app').hidden&&state.role==='admin'&&state.page==='accounts';
const avaWalletAdmin=createAvaWalletAdmin(api,canViewAvaAdmins,()=>void loadPasarGuardDirectory('admins'));
// Use a clean document after switching identities so old admin data cannot linger in the DOM.
const avaManager=createAvaManager(api,()=>{void api('/api/v1/auth/logout',{method:'POST',body:'{}'}).finally(showLogin);},()=>location.reload());
const adminWalletEditor=createAdminWalletEditor(api,()=>panelVisible()&&state.role==='admin'&&state.page==='accounts',()=>loadPasarGuardDirectory('admins'));
const { loadPasarGuardDirectory, clearPasarGuardDirectory } = createPasarGuardDirectory(api, (kind)=>
 !$('#app').hidden && state.role==='admin' && (kind==='users'||state.page==='accounts'),
 (id,action)=>{void avaSubscriptions.reveal(id,action)},admin=>adminWalletEditor.open(admin));
showLogin();
void loadPanelVersion();
const hash=location.hash.slice(1);
if(labels[hash])page(hash);
if(mmdRepresentative.isRoute())mmdRepresentative.start();
else api('/api/v1/auth/session').then(async d=>{
 if(!d.ok)return;
 if(d.role==='ava_manager'){avaManager.open(d.username);return;}
 state.role=d.role;
 state.username=d.username;
 void refreshRoutedMeshStatus(state.routedMesh??undefined,false);
 if(['mfa_setup','mfa_verify'].includes(state.role)){
  signed();
  page('security');
  loadMfaSecurity();
  return;
 }
 try{await window.avatunTheme?.load?.()}catch(error){console.warn('theme load failed',error)}
 // Keep the login screen visible until the account palette is applied.
 signed();
 page(labels[hash]?hash:'overview');
 refreshAll();
 void loadGithubSidebar();
 if(state.role==='admin')void checkPanelGithubUpdate().catch(error=>renderGithubUpdate({state:'error',current_version:panelVersion(),update_available:false,error:errorMessage(error)}));
}).catch(()=>{});
let lastAutoRefresh=performance.now();
document.addEventListener('visibilitychange',()=>{
 if(!panelVisible()){stopLiveEvents();return}
 startLiveEvents();
 lastAutoRefresh=performance.now();
 void refreshAll();
 void refreshSelfRoute();
});
setInterval(()=>{
 if(!panelVisible()||state.busy)return;
 const now=performance.now();
 if(now-lastAutoRefresh<(tunnelEventsConnected?30_000:10_000))return;
 lastAutoRefresh=now;void refreshAll();
},5000);
setInterval(()=>{if(panelVisible()&&state.role==='admin')void loadGithubUpdate()},60_000);
setInterval(()=>{if(panelVisible())void refreshSelfRoute()},4000);
setInterval(()=>{if(panelVisible())void loadGithubSidebar()},300_000);
