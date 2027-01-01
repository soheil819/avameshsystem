import type { SshCheck } from './server-ssh-status';
import { panelHtml, panelLocale, panelText, setPanelText } from '../shared/language/panel';
import { showConnection } from './connection-indicator';
import { createSelfRouteControls } from './self-route';
import { createAuthentication } from './auth';
import { escapeHtml as esc } from '../shared/html';
import { createAiTokens } from './ai-tokens';
import { createPanelAssistant } from './assistant';
import { createPageNavigator, labels } from './navigation';
import { requestJson } from '../shared/api';
import { createGithubFeatures } from './github';
import { createTelegramSettings } from './telegram-settings';
import { createPanelTlsSettings } from './panel-tls';
import { createMfaSecurity } from './mfa';
import { createForwardFeature } from './forward-feature';
import { createAccountsFeature } from './accounts';
import { createProxyFeatures, proxyServicePresentation, type ProxyPingResult } from './proxy-features';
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
import { createTunnelSpeedtestTracker, tunnelSpeedtestKey } from './tunnel-speedtest-state';
import { pendingTunnelDesiredLabel, speedTestEligible, statusPill, tunnelEndpointIp, tunnelInactiveReason, tunnelSpeedTestText, tunnelTrafficCell, tunnelType } from './tunnel-presenters';
import type { ForwardRule, ForwardService, TunnelRecord } from './forward-model';

type RuntimeRecord = { id: string; telegram_resources_enabled?: boolean; telegram_resource_metrics?: string[]; [key: string]: any };
type RuntimeServer = RuntimeRecord & { host: string; name?: string; user: string };
type RuntimeStatus = RuntimeRecord & { reachable?: boolean; app_version?: string; tunnels?: TunnelRecord[]; resources?: Record<string, any> };
type RuntimeLine = RuntimeRecord & { protocol: string; address: string; port: number; private_ready?: boolean; runtime_only?: boolean; management_server_id?: string; management_host?: string; installed?: boolean | null; listening?: boolean | null };
type RuntimeProxySnapshot = { items: RuntimeLine[]; forwards?: RuntimeRecord[]; service?: RuntimeProxyService | null; read_only?: boolean; failed?: boolean };
type RuntimeProxyService = { active?: boolean; state?: string; inventory_available?: boolean };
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
 serverSshChecks: Map<string,SshCheck>;
 serverUpdateProgress: Record<string,{label:string;idleLabel:string;phase:'running'|'done';succeeded?:boolean}>;
 forwards: ForwardRule[];
 proxyLines: RuntimeLine[];
 proxyPings: Map<string,ProxyPingResult>;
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
const $=<T extends Element = any>(s:string):T=>document.querySelector(s) as T,$$=<T extends Element = any>(s:string):T[]=>[...document.querySelectorAll<T>(s)],state:RuntimeState={tunnels:[],servers:[],serverStatus:[],serverSshChecks:new Map(),serverUpdateProgress:{},sharedMeshView:null,meshLayout:{},localGeo:null,localGeoBusy:false,localGeoCheckedAt:0,forwards:[],proxyLines:[],proxyPings:new Map(),proxyForwards:[],meshProxyForwards:[],routedMesh:loadCachedRoutedMeshStatus(),routedMeshBusy:false,xrayStatus:null,proxyXrayStatus:null,haproxy:null,panelUpdateStatus:null,role:'viewer',page:'overview',busy:false,mfaChallenge:null,mfaStatus:null,username:null};
const manualSpeedtests=createTunnelSpeedtestTracker();
const aiTokens = createAiTokens(document.querySelector<HTMLElement>('#aiTokensCard'), () => !$('#app').hidden && state.role === 'admin' && state.page === 'mcp');
const assistant = createPanelAssistant(() => !$('#app').hidden && state.role === 'admin' && (state.page === 'settings' || state.page === 'assistant') ? state.page : null);
const page = createPageNavigator(state, {
 onPageChange:()=>{
  aiTokens.onPage();
  assistant.onPage();
  if(!panelVisible()||state.page!=='forwards')stopForwardLoad();
  if (!panelVisible()) return;
  if(state.page==='forwards')void loadForwards();
  if(state.page==='proxy-lines'&&state.role==='admin')void refreshAll();
  void refreshSelfRoute();
  syncResourceEvents();
  renderPageVisuals();
  if (state.page==='mesh') void loadRoutedMeshSnapshot();
 },
 refreshRoutedMeshStatus:()=>{if(state.page==='mesh')void loadRoutedMeshSnapshot()},
 renderOverviewGlobe:()=>renderOverviewGlobe(),
 loadMfaSecurity:()=>{void loadMfaSecurity()},
 loadPanelTls:()=>{void loadPanelTls()},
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
 let reachabilityChanged=false;
 for(const item of items||[]){
  const previous=merged.get(item.id);
  if(item.reachable!==undefined&&item.reachable!==previous?.reachable)reachabilityChanged=true;
  merged.set(item.id,{...(previous||{}),...item});
 }
 state.serverStatus=[...merged.values()];
 if(!panelVisible())return;
 if(state.page==='overview'){renderOverviewResources();renderOverviewServerSummary()}
 if(state.page==='traffic')renderTrafficDashboard(state);
 if(state.page==='servers'&&reachabilityChanged)renderServers();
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
 else if(state.page==='forwards')renderForwards();
 else if(state.page==='proxy-lines'&&state.role==='admin')renderProxyLines();
 else if(state.page==='accounts'&&state.role==='admin')void loadAccounts();
}
function stopLiveEvents():void{tunnelDetailGeneration++;stopResourceEvents();tunnelLiveStatus?.stop();tunnelEventsConnected=false;latestTunnelLiveSnapshot=null;restMonitor={tunnels:{},servers:{}}}
function api<T = Record<string, any>>(path:string, options:RequestInit = {}):Promise<T>{
 return requestJson<T>(path, options, (requestPath, status, payload) => {
  if(status===401 && (requestPath!=='/api/v1/auth/mfa/verify'||payload.restart_login))showLogin();
  if(status===429 && requestPath==='/api/v1/auth/mfa/verify')showLogin();
 });
}
const { renderGithubUpdate, loadGithubUpdate, loadGithubSidebar, loadGithubSettings, checkPanelGithubUpdate, runPanelUpdate, localizeGithubStatus } = createGithubFeatures({state,api,page,panelVersion:()=>panelVersion(),refreshAll:()=>refreshAll(),renderServers:()=>renderServers()});
const { loadTelegramSettings } = createTelegramSettings(api);
const { loadPanelTls } = createPanelTlsSettings(api);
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
 onSigned:()=>{startLiveEvents()},
 onLogout:()=>{manualSpeedtests.clear();state.proxyPings.clear();state.serverSshChecks.clear();stopForwardLoad(true);assistant.clear();aiTokens.close();stopLiveEvents()},
});
tunnelLiveStatus=createTunnelLiveStatus(snapshot=>{
 const tunnels=liveSnapshotCanApply(snapshot,restMonitor.tunnels),servers=liveSnapshotCanApply(snapshot,restMonitor.servers);
 if(tunnels||servers)applyTunnelLiveSnapshot(snapshot,{tunnels,servers});
},showLogin,(connected)=>{
 tunnelEventsConnected=connected;
 if(!connected)latestTunnelLiveSnapshot=null;
 if(!$('#app').hidden)showConnection(connected ? 'live' : 'retrying');
});
$('#nav').onclick=(e:MouseEvent)=>{const b=(e.target as Element|null)?.closest<HTMLElement>('[data-page]');if(b?.dataset.page)page(b.dataset.page)};$$<HTMLElement>('[data-goto]').forEach(b=>b.onclick=()=>{if(b.dataset.goto)page(b.dataset.goto)});$('#refresh').onclick=refreshAll;$('#meshRefresh').onclick=()=>{void refreshAll();void refreshRoutedMeshStatus()};$('#tunnelRefresh').onclick=refreshAll;
const routedMeshCard=document.createElement('div');routedMeshCard.className='card mesh-routed-card';routedMeshCard.innerHTML=`<div class="mesh-routed-head"><div class="mesh-routed-copy"><h2><span data-i18n="panel.routingBetweenServers"></span></h2><p><span data-i18n="panel.wireguardMeshUsesExistingActiveTunnels"></span></p></div><div class="mesh-routed-actions"><button class="ghost" id="meshRoutedStatus"><span data-i18n="panel.refreshMesh"></span></button><button class="ghost" id="meshRoutedPlan"><span data-i18n="panel.previewRoutes"></span></button><button id="meshRoutedApply" hidden><span data-i18n="panel.applyMeshToServers"></span></button><button class="ghost" id="meshApplyJob" hidden><span data-i18n="panel.trackMeshOperation"></span></button></div></div><div id="meshRoutedPlanResult" class="mesh-routed-result"><span data-i18n="panel.theMapOpensWithTheLatest"></span></div>`;const meshSection=document.querySelector('[data-page-view="mesh"] .mesh-redesign');if(meshSection){const meshWorkspace=meshSection.querySelector('.mesh-workspace');if(meshWorkspace)meshSection.insertBefore(routedMeshCard,meshWorkspace.nextSibling);else meshSection.append(routedMeshCard)}
const meshLegendItem=document.createElement('span');meshLegendItem.innerHTML=`<i class="legend-line routed-mesh-key"></i> <span data-i18n="panel.meshLink"></span>`;document.querySelector('.mesh-redesign .mesh-legend')?.prepend(meshLegendItem);
$('#meshRoutedPlan').onclick=async()=>{const button=$('#meshRoutedPlan'),output=$('#meshRoutedPlanResult');button.disabled=true;output.textContent=panelText('panel.readingTunnelStatusAndServerNetworks');try{const plan=await readRoutedMeshPlan(api,(phase)=>{output.textContent=panelText('panel.preparingMeshPreview', { value: meshStatusPhaseLabel(phase) })});const routes=plan.nodes.map(node=>`<details><summary><b>${esc(node.id)}</b> ${panelHtml('panel.routesMesh', { value: node.routes.length })} <code>${esc(node.mesh_ip)}</code></summary><ul>${node.routes.map(route=>`<li><code>${esc(route.prefix)}</code> ← ${route.nexthops.map(hop=>`${esc(hop.via)} (${esc(hop.interface)})`).join(`${panelText('panel.listSeparator')} `)}</li>`).join('')}</ul></details>`).join('');const warnings=(plan.warnings||[]).map(item=>`<li>${esc(item.server||item.tunnel||panelText('panel.network'))}: ${esc(item.reason)}</li>`).join('');const excluded=(plan.excluded_nodes||[]).map(id=>id==='local'?'Core':id).join(`${panelText('panel.listSeparator')} `);const notices=(plan.notices||[]).map(item=>`<li>${esc(item.tunnel)} (${(item.servers||[]).map(esc).join(`${panelText('panel.listSeparator')} `)}): ${esc(item.reason)}</li>`).join('');output.innerHTML=`<p><b>${plan.ready?panelText('panel.routedNetworkReady'):panelText('panel.incompletePreview')}</b> ${panelHtml('panel.serversLayer3LinksDisconnectedPairs', { servers: plan.nodes.length, links: plan.eligible_tunnel_count, pairs: plan.disconnected.length })}</p>${excluded?`<p>${panelHtml('panel.nodesWithoutABaseRouteExcluded', { value: excluded })}</p>`:''}${routes}${warnings?`<p>${panelHtml('panel.needsReview')}</p><ul>${warnings}</ul>`:''}${notices?`<p>${panelHtml('panel.excludedLinksForReference')}</p><ul>${notices}</ul>`:''}`;}catch(error){output.textContent=panelText('panel.couldnTCreatePreview', { value: errorMessage(error) })}finally{button.disabled=false}};
function meshStatusPhaseLabel(phase?:string):string{const[ key,...parts ]=String(phase||'mesh.status.phase.check_topology').split(':');return window.avatunLanguage?.t(key,{server:parts[0]||'',profile:parts.slice(1).join(':')})||key}
function meshStatusRepairHtml(status:RoutedMeshStatus):string {
 const ids=new Set(status.retryable_links||[]);
 if(!ids.size)return '';
 const name=(id:string)=>id==='local'?panelText('panel.coreServer2'):state.servers.find(server=>server.id===id)?.name||id;
 const affected=(status.links||[]).filter(link=>ids.has(link.id)).map(link=>`${name(link.a)} ↔ ${name(link.b)}`).join(`${panelText('panel.listSeparator')} `);
 return `<div class="mesh-routed-issue"><span>${affected?panelText('panel.wireguardConnectivityTestFailedFor', { value: esc(affected) }):panelText('panel.wireguardLinksThatFailedTheConnectivity', { value: ids.size })}</span></div>`;
}
function rememberRoutedMeshStatus(status:RoutedMeshStatus,merge=false):boolean{
 const current=state.routedMesh;
 if(current?.publication!=null&&status.publication!=null&&status.publication<current.publication)return false;
 state.routedMesh=merge?{...(current||{nodes:[]}),...status,wireguard_removed:status.wireguard_removed}:status;
 saveCachedRoutedMeshStatus(state.routedMesh);
 return true;
}
let routedMeshPresentation:{status:RoutedMeshStatus|null;cached:boolean;node:ChildNode|null}|null=null;
function renderRoutedMeshStatus(status:RoutedMeshStatus|null,cached=false,localeOnly=false):void{if(status&&!cached&&!localeOnly)meshMaintenance.onStatus(status);const output=$('#meshRoutedPlanResult');if(output&&!meshMaintenance.isDeleting()){if(!status){output.className='mesh-routed-result';output.textContent=panelText('panel.noSavedStatusYetSelectRefresh')}else if(status.wireguard_removed){output.className='mesh-routed-result';output.textContent=panelText('panel.activeWireguardMeshRemovedRefreshingNode')}else if(status.installed===false){output.className='mesh-routed-result is-incomplete';output.innerHTML=`<div class="mesh-routed-overview"><b>${panelHtml('panel.meshHasnTBeenCreated')}</b><span>${panelHtml('panel.noMeshProfilesFoundOnThe')}</span>${cached?`<span class="pill warn">${panelHtml('panel.latestStatusSavedInThisBrowser')}</span>`:''}</div>`}else if(Array.isArray(status.nodes)){const nodeCards=status.nodes.map((node)=>`<div class="mesh-routed-node"><b><bdi dir="ltr">${esc(node.id)}</bdi></b><code dir="ltr">${esc(node.mesh_ip)}</code><span class="pill ${node.active?'up':'down'}">${node.active===true?panelText('panel.routeVerified'):node.active===false?panelText('panel.routeUnverified'):panelText('panel.unchecked')}</span></div>`).join(''),stale=status.stale_profiles?.length||0,routeDrift=status.nodes.filter((node)=>!node.configured).length,drift=stale?panelText('panel.remainingLegacyProfiles', { count: stale }):routeDrift?panelText('panel.serversWithMeshSettingsOutOf', { value: routeDrift }):'',age=status.age_seconds==null?'':panelText('panel.minAgo', { minutes: Math.floor(status.age_seconds/60) }),freshness=status.refreshing?`<span class="pill">${panelHtml('panel.updatingOnCore')}</span>`:status.stale?`<span class="pill warn">${panelHtml('panel.savedDataIsOutOfDate')}</span>`:status.updated_at?`<span class="mesh-routed-freshness">${panelHtml('panel.lastChecked', { value: age||panelText('panel.justNow') })}</span>`:'';output.className=`mesh-routed-result ${status.applied?'is-ready':'is-incomplete'}${status.stale?' is-stale':''}`;output.innerHTML=`<div class="mesh-routed-overview"><span class="pill ${status.applied?'up':'warn'}">${status.state==='legacy'?panelText('panel.legacyMeshMigrationPending'):status.state==='mixed'?(status.forwarding_verified?panelText('panel.wireguardRoutesVerifiedLegacyMeshRemains'):panelText('panel.meshMigrationIncomplete')):status.state==='unknown'?panelText('panel.couldnTVerifyMeshStatus'):status.applied?panelText('panel.wireguardMeshRoutesVerified'):panelText('panel.someMeshRoutesAreUnverified')}</span><span>${panelHtml('panel.servers2', { count: status.node_count??status.nodes.length })}</span><span>${panelHtml('panel.meshLinksOf', { active: status.active_link_count??0, total: status.link_count??status.links?.length??0 })}</span><span>${panelHtml('panel.routesVerifiedOf', { verified: status.verified_route_count??0, total: status.route_count??0 })}</span>${freshness}${status.last_error?`<span class="pill down">${panelHtml('panel.lastUpdateFailed', { value: status.last_error })}</span>`:''}${cached?`<span class="pill warn">${panelHtml('panel.browserCache')}</span>`:''}${status.excluded_nodes?.length?`<span class="pill">${panelHtml('panel.outsideMesh', { value: status.excluded_nodes.map(id=>id==='local'?'Core':id).join(`${panelText('panel.listSeparator')} `) })}</span>`:''}${drift?`<span class="pill warn">${esc(drift)}</span>`:''}</div>${meshStatusRepairHtml(status)}<div class="mesh-routed-nodes">${nodeCards}</div>`}routedMeshPresentation={status,cached,node:output.firstChild}}renderMeshGraph();if(state.page==='forwards')renderForwards()}
let meshSnapshotRequest:Promise<boolean>|null=null;
function loadRoutedMeshSnapshot():Promise<boolean>{if(meshSnapshotRequest)return meshSnapshotRequest;meshSnapshotRequest=(async()=>{const output=$('#meshRoutedPlanResult');try{const snapshot=parseRoutedMeshEnvelope(await api('/api/v1/mesh/routed-status'));if(snapshot.status&&Array.isArray(snapshot.status.nodes)){rememberRoutedMeshStatus({...snapshot.status,stale:snapshot.stale,refreshing:snapshot.refreshing,updated_at:snapshot.updated_at??undefined,age_seconds:snapshot.age_seconds,last_error:snapshot.last_error});renderRoutedMeshStatus(state.routedMesh);if(snapshot.refreshing)void pollRoutedMeshCache()}else if(output){output.className='mesh-routed-result';output.textContent=snapshot.refreshing?panelText('panel.preparingTheMeshMapOnCore'):panelText('panel.noSnapshotYetCollectingDataIn');if(snapshot.refreshing)void pollRoutedMeshCache()}return true}catch(error){if(state.routedMesh){state.routedMesh={...state.routedMesh,stale:true};renderRoutedMeshStatus(state.routedMesh,true)}if(output){output.className=state.routedMesh?'mesh-routed-result is-incomplete is-stale':'mesh-routed-result is-error';if(!state.routedMesh)output.textContent=panelText('panel.couldnTLoadTheMeshSnapshot', { value: errorMessage(error) })}return false}})();meshSnapshotRequest=meshSnapshotRequest.finally(()=>{meshSnapshotRequest=null});return meshSnapshotRequest}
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
 if(output&&!meshMaintenance.isDeleting())output.textContent=panelText('panel.requestingAMeshCacheRefreshFrom');
 const readLive=async()=>{
  const status=await readRoutedMeshStatus(api,(phase)=>{
   if(output&&!meshMaintenance.isDeleting())output.textContent=panelText('panel.readingMeshStatus', { value: meshStatusPhaseLabel(phase) });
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
   output.textContent=panelText('panel.couldnTRefreshMeshStatus', { v0: errorMessage(error), v1: state.routedMesh?` ${panelText('panel.showingCachedData')}`:'' });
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
const { renderForwards, loadForwards, stopForwardLoad } = createForwardFeature({state,api,isOpen:()=>panelVisible()&&state.page==='forwards'&&state.role==='admin',refreshAll:()=>refreshAll(),renderProxyLines:()=>renderProxyLines(),tunnelType});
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
  const peer=all.find(tunnel=>String(tunnel.server_id||'local')!=='local'),server=peer&&state.servers.find(item=>item.id===peer.server_id),label=server?.id||peer?.server_id||all.find(tunnel=>tunnel.server_id==='local')?.metadata?.outer_peer||panelText('panel.peerServer'),host=server?.host||peer?.metadata?.outer_local||'',type=[...new Set(all.map(tunnelType))].join(' + '),up=all.filter(tunnel=>tunnel.health?.state==='up').length,erspan=all.some(tunnel=>tunnel.metadata?.transport==='erspan'),monitorOnly=all.every(tunnel=>tunnel.health?.state==='monitor-only'),active=all.every(tunnel=>tunnel.live?.active!==false),health=up===all.length||(erspan&&up>0)?statusPill({state:'up'},active):monitorOnly?statusPill({state:'monitor-only'},active):up?`<span class="pill warn">${panelHtml('panel.oneWayMonitoring')}</span>`:statusPill({state:'down'},active,tunnelInactiveReason(all)),rtts=all.map(tunnel=>tunnel.health?.rtt_ms).filter(value=>value!=null);
  return `<tr><td class="code"><bdi dir="ltr">${esc(id)}</bdi></td><td><bdi dir="ltr">${esc(type)}</bdi></td><td>${esc(label)}${host?`<br><small class="code"><bdi dir="ltr">${esc(host)}</bdi></small>`:''}</td><td>${health}</td><td class="code"><bdi dir="ltr">${rtts.length?esc(Math.max(...rtts))+' ms':'—'}</bdi></td></tr>`;
 });
 $('#overviewTunnels').innerHTML=rows.join('')||`<tr><td colspan="5" class="empty">${panelHtml('panel.noTunnelsToMonitor')}</td></tr>`;
}
function applyTunnelLiveSnapshot(snapshot:TunnelLiveSnapshot, scope={tunnels:true,servers:true}):void{
 latestTunnelLiveSnapshot=snapshot;
 const updates=new Map((snapshot.tunnels||[]).map(item=>[`${item.server_id||'local'}|${item.id}`,item]));
 const servers=new Map((snapshot.servers||[]).map(server=>[server.id,server]));
 const merge=(tunnel:TunnelRecord):TunnelRecord=>{
  const update=updates.get(`${tunnel.server_id||'local'}|${tunnel.id}`);
  if(update)return {...tunnel,...(update.health?{health:update.health}:{}),...(update.live?{live:update.live}:{})};
  if(servers.get(String(tunnel.server_id||'local'))?.reachable===false)return {...tunnel,health:{state:'down',reachable:false,checked_at:snapshot.checked_at,probe_error:panelText('panel.peerServerUnavailable')},live:{active:false}};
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
async function refreshAll(){meshMaintenance.syncRole();if(state.page==='forwards')void loadForwards();if(state.busy)return;state.busy=true;const generation=++tunnelDetailGeneration;showConnection('syncing');try{const mapOnly=state.page==='mesh';const proxyHost=$('#proxyForwardServer')?.value||'local';const [t,s,ss,df,pl,pf,mf,mv,ml]=await Promise.all([api<MonitorCursor & {items:TunnelRecord[]}>('/api/v1/tunnels/snapshot'),api<{items:RuntimeServer[]}>('/api/v1/servers'),api<MonitorCursor & {items:RuntimeStatus[]}>('/api/v1/servers/status').catch(():MonitorCursor & {items:RuntimeStatus[]}=>({items:[]})),!mapOnly&&state.role==='admin'?api<{items:ForwardRule[]}>('/api/v1/forwards').catch(()=>({items:[]})):Promise.resolve({items:[]}),state.role==='admin'?api<RuntimeProxySnapshot>(mapOnly?'/api/v1/proxy-lines?view=map':'/api/v1/proxy-lines?view=host-status').catch(():RuntimeProxySnapshot=>({items:[],service:null,failed:true})):Promise.resolve(null),!mapOnly&&state.role==='admin'&&proxyHost!=='local'?api<{items:RuntimeRecord[];service?:RuntimeProxyService}>('/api/v1/proxy-forwards?server_id='+encodeURIComponent(proxyHost)).catch(()=>({items:[],service:{state:'unreachable'}})):Promise.resolve(null),state.role==='admin'?api<{items:RuntimeRecord[]}>('/api/v1/proxy-forwards?server_id=all').catch(()=>({items:[]})):Promise.resolve({items:[]}),api<SharedMeshView>('/api/v1/mesh/shared-view').catch(():SharedMeshView=>({available:false})),api<{positions?:Record<string,RuntimePosition>}>('/api/v1/mesh/layout').catch(()=>null)]);const previousStatus=new Map(state.serverStatus.map(value=>[value.id,value]));
const settingsByServer=new Map(s.items.map(value=>[value.id,value]));
state.serverStatus=ss.items.map(value=>{
  const previous=previousStatus.get(value.id),settings=settingsByServer.get(value.id);
  return {...value,resources:previous?.resources,
    telegram_resources_enabled:value.telegram_resources_enabled??settings?.telegram_resources_enabled??previous?.telegram_resources_enabled,
    telegram_resource_metrics:value.telegram_resource_metrics??settings?.telegram_resource_metrics??previous?.telegram_resource_metrics};
});
state.tunnels=t.items;state.servers=s.items;state.dashboardForwards=df.items||[];if(pl){state.proxyLines=pl.items||[];if(!mapOnly){state.xrayStatus=pl.service||null;state.proxyReadOnly=Boolean(pl.read_only);state.proxyStatusError=Boolean(pl.failed)||pl.service?.inventory_available!==true;state.proxyStatusHost=proxyHost;state.proxyForwards=proxyHost==='local'?pl.forwards||[]:pf?.items||[];state.proxyXrayStatus=proxyHost==='local'?state.xrayStatus:pf?.service||null;}}state.meshProxyForwards=mf.items||[];state.sharedMeshView=mv?.available&&mv?.snapshot?.source==='central'?mv.snapshot:null;if(state.sharedMeshView){const snap=state.sharedMeshView;state.tunnels=snap.tunnels||[];state.routedMesh={nodes:snap.mesh_nodes||[],links:snap.mesh_links||[]};if(mapOnly){state.proxyLines=[];state.meshProxyForwards=[]}meshPositions={...(snap.positions||{})}}else if(ml){const positions=ml.positions||{};if(Object.keys(positions).length)meshPositions={...positions}}render();
restMonitor={
 tunnels:{monitor_epoch:t.monitor_epoch,revision:t.revision},
 servers:{monitor_epoch:ss.monitor_epoch,revision:ss.revision},
};
const live=latestTunnelLiveSnapshot;
if(tunnelEventsConnected&&live){
 const newerTunnels=liveSnapshotIsNewer(live,t),newerServers=liveSnapshotIsNewer(live,ss);
 if(newerTunnels||newerServers)applyTunnelLiveSnapshot(live,{tunnels:newerTunnels,servers:newerServers});
}
if(!mapOnly&&!state.sharedMeshView&&['tunnels','overview'].includes(state.page))loadLocalTunnelDetails(state.tunnels,generation);void refreshLocalGeo();showConnection(tunnelEventsConnected ? 'live' : 'polling');$('#globalError').textContent=''}catch(e){showConnection('failed');$('#globalError').textContent=errorMessage(e)}finally{state.busy=false}}
async function refreshLocalGeo(){if(state.localGeoBusy||Date.now()-state.localGeoCheckedAt<300000)return;state.localGeoBusy=true;try{const result=await api('/api/v1/geoip/local');state.localGeo=result;renderOverviewGlobe()}catch{}finally{state.localGeoBusy=false;state.localGeoCheckedAt=Date.now()}}
const { renderOverviewResources } = createOverviewResources({ state, getPositions:()=>meshPositions });
const { renderOverviewGlobe } = createOverviewGlobe(state);
function renderProxyLines(){
 const endpoint=(host:string,port:number)=>host?.includes(':')?`[${host}]:${port??''}`:`${host??''}:${port??''}`;
 const pill=(label:string,up=false)=>`<span class="pill ${up?'up':'warn'}">${esc(label)}</span>`;
 const status=(item:RuntimeRecord,service:RuntimeProxyService|null,isLine=false)=>{
  if(isLine&&item.private_ready===false)return pill(panelText('panel.privateSettingsUnavailable'));
  if(item.installed===false)return pill(panelText('panel.notApplied'));
  if(['inactive','failed'].includes(service?.state||''))return pill(panelText('panel.serviceStopped'));
  if(item.listening===true)return pill(panelText('panel.listening'),true);
  if(item.listening===false)return pill(panelText('panel.listenerUnverified'));
  if(item.installed)return pill(panelText('panel.appliedDestinationConnectionUntested'));
  return pill(panelText('panel.statusUnknown'));
 };
 const localStatus=$('#xrayServiceState');
 const inventoryPending=!state.proxyStatusHost;
 const localInventory=proxyServicePresentation(state.xrayStatus,{
  pending:inventoryPending,
  inventoryError:state.proxyStatusError,
  configuredCount:state.proxyStatusHost==='local'?state.proxyLines.length+state.proxyForwards.length:undefined,
 });
 localStatus.className='pill '+localInventory.tone;
 localStatus.textContent=`${panelText('panel.xrayOnThisServer')} `+localInventory.label;
 const notice=$('#proxyInventoryNotice');
 notice.hidden=!state.proxyReadOnly&&!state.proxyStatusError;
 notice.textContent=state.proxyStatusError?panelText('panel.couldnTRetrieveTheFullXray')
  :panelText('panel.linesAndForwardsManagedByAnother');
 const lineSelect=$('#proxyForwardLine'),selectedLine=lineSelect.value;
 lineSelect.innerHTML=`<option value="">${panelHtml('panel.selectALine')}</option>`+state.proxyLines.filter(line=>!line.runtime_only&&line.private_ready!==false&&!line.management_server_id&&!['socks5','https'].includes(line.protocol)).map(line=>`<option value="${esc(line.id)}">${esc(line.id)} · ${esc(line.protocol)} · ${esc(endpoint(line.address,line.port))}</option>`).join('');
 lineSelect.value=selectedLine;
 const managementSelect=$<HTMLSelectElement>('#proxyManagementServer');
 if(managementSelect){const prior=managementSelect.value;managementSelect.innerHTML=`<option value="">${panelHtml('panel.sshProxyNotApplicable')}</option>`+state.servers.map(server=>`<option value="${esc(server.id)}">${esc(server.id)} · ${esc(server.host)}</option>`).join('');managementSelect.value=prior;}
 const serverSelect=$('#proxyForwardServer'),selectedServer=serverSelect.value;
 serverSelect.innerHTML=`<option value="local">${panelHtml('panel.thisServer')}</option>`+state.servers.map(server=>`<option value="${esc(server.id)}">${esc(server.id)} · ${esc(server.host)}</option>`).join('');
 serverSelect.value=[...serverSelect.options].some(option=>option.value===selectedServer)?selectedServer:'local';
 const localLocked=Boolean(inventoryPending||state.proxyReadOnly||state.proxyStatusError);
 const setReadOnly=(selector:string,readOnly:boolean)=>{const button=$<HTMLButtonElement>(selector);button.dataset.readOnly=String(readOnly);button.disabled=readOnly||button.dataset.busy==='true'};
 setReadOnly('#proxyLineSubmit',localLocked);
 setReadOnly('#proxyForwardSubmit',serverSelect.value==='local'&&localLocked);
 const pingAction=(line:RuntimeLine)=>{
  if(line.management_server_id||['socks5','https'].includes(line.protocol))return `<small>${panelHtml('panel.sshManagementOnly')}</small>`;
  const key=`${line.id}:${line.created_at||''}`,result=state.proxyPings.get(key);
  const enabled=!inventoryPending&&!state.proxyStatusError&&!line.runtime_only&&line.private_ready===true&&line.installed===true&&line.listening===true;
  const text=result?.status==='ok'?panelText('panel.pingMs',{value:result.latency_ms??0}):result?.status==='busy'?panelText('panel.testing'):result?.status==='failed'?panelText('panel.pingFailed'):result?.status==='unavailable'?panelText('panel.pingUnavailable'):'';
  return `<button type="button" class="ghost" data-proxy-line-ping="${esc(line.id)}" data-proxy-ping-key="${esc(key)}" title="${panelHtml('panel.proxyPingHint')}" ${enabled&&result?.status!=='busy'?'':'disabled'}>${panelHtml('panel.ping')}</button>${text?` <small role="status">${esc(text)}</small>`:''}`;
 };
 $('#proxyLineRows').innerHTML=state.proxyLines.map(line=>`<tr><td class="code">${esc(line.id)}<br><small>${esc(line.label||'')}</small></td><td>${esc(line.protocol)}${line.management_server_id?`<br><small>${panelHtml('panel.sshManagementOnly')} · ${esc(line.management_server_id)}</small>`:''}</td><td class="code">${esc(endpoint(line.address,line.port))}</td><td>${status(line,state.xrayStatus,true)}</td><td>${pingAction(line)} ${line.runtime_only||localLocked||line.private_ready===false?`<small>${panelHtml('panel.readOnly')}</small>`:`<button class="danger" data-proxy-line-delete="${esc(line.id)}">${panelHtml('panel.delete')}</button>`}</td></tr>`).join('')||`<tr><td colspan="5" class="empty">${inventoryPending?panelText('panel.loadingList'):state.proxyStatusError?panelText('panel.lineListUnavailable'):panelText('panel.noLinesConfiguredOnThisServer')}</td></tr>`;
 const selected=state.proxyStatusHost===serverSelect.value,forwardService=selected?state.proxyXrayStatus:null;
 const forwardBadge=$('#proxyForwardServiceState');
 const forwardInventory=serverSelect.value==='local'&&selected?localInventory:proxyServicePresentation(forwardService,{pending:!selected});
 forwardBadge.className='pill '+forwardInventory.tone;
 forwardBadge.textContent=`${panelText('panel.xrayOnTheListeningServer')} `+forwardInventory.label;
 const items=selected?state.proxyForwards:[];
 $('#proxyForwardRows').innerHTML=items.map(item=>{
  const serverId=item.server_id||'local';
  const readOnly=Boolean(item.runtime_only||(serverId==='local'&&localLocked));
  return `<tr><td class="code">${esc(item.id)}</td><td>${esc(serverId==='local'?panelText('panel.thisServer'):serverId)}</td><td class="code">${esc(endpoint(item.listen_ip,item.listen_port))} · ${esc(String(item.network||'').toUpperCase())}</td><td class="code">${esc(endpoint(item.target_host,item.target_port))}</td><td>${esc(item.line_id)}</td><td>${status(item,forwardService)}</td><td>${readOnly?`<small>${panelHtml('panel.readOnly')}</small>`:`<button class="danger" data-proxy-forward-delete="${esc(item.id)}" data-server="${esc(serverId)}">${panelHtml('panel.delete')}</button>`}</td></tr>`;
 }).join('')||`<tr><td colspan="7" class="empty">${!selected?panelText('panel.loadingList'):(serverSelect.value==='local'?state.proxyStatusError:!forwardService||forwardService.state==='unreachable')?panelText('panel.forwardListUnavailable'):panelText('panel.noXrayForwardsConfiguredOnThis')}</td></tr>`;
}
function pendingFailureNotice(id:string):string{const label=pendingTunnelDesiredLabel(state.tunnels.filter(tunnel=>tunnel.id===id));return label?`\n${panelText('panel.requestedIpPendingRuntimeUnverified', { value: label })}`:''}
function render(){
 const ids=new Set(state.tunnels.map(t=>t.id)),up=new Set(state.tunnels.filter(t=>!t.desired_update?.pending&&t.health?.state==='up').map(t=>t.id));
 $('#tunnelCount').textContent=String(ids.size);$('#tunnelUp').textContent=String(up.size);
 if(state.page!=='servers')renderServers();
 const serverOptions=`<option value="local">${panelHtml('panel.panelServer')}</option>`+state.servers.map(s=>`<option value="${esc(s.id)}">${esc(s.id)} · ${esc(s.host)}</option>`).join('');for(const [sel,def] of [[$('#serverASelect'),'local'],[$('#serverBSelect'),state.servers[0]?.id||'']]){const old=sel.value;sel.innerHTML=serverOptions;sel.value=[...sel.options].some(o=>o.value===old)?old:def}const forwardServer=$('#forwardServer'),oldForwardServer=forwardServer.value;forwardServer.innerHTML='<option value="local">'+(state.sharedMeshView?panelText('panel.thisServer'):panelText('panel.coreServer'))+'</option>'+state.servers.map(s=>`<option value="${esc(s.id)}">${esc(s.id)} · ${esc(s.host)}</option>`).join('');forwardServer.value=[...forwardServer.options].some(o=>o.value===oldForwardServer)?oldForwardServer:'local';$('#nav [data-page=forwards]').hidden=state.role!=='admin';$('#nav [data-page=settings]').hidden=state.role!=='admin';$('#nav [data-page=proxy-lines]').hidden=state.role!=='admin';if(panelVisible())renderPageVisuals()}
function renderTunnelCards(){const groups=new Map<string,TunnelRecord[]>();for(const t of state.tunnels){const id=t.id||'unknown',list=groups.get(id)||[];list.push(t);groups.set(id,list)}const query=($('#meshSearch')?.value||'').trim().toLocaleLowerCase(panelLocale()),cards=[...groups].filter(([id,all])=>!query||`${id} ${all.map(tunnelType).join(' ')} ${all.map(t=>state.servers.find(server=>server.id===t.server_id)?.name||t.server_id||panelText('panel.coreServer2')).join(' ')} ${all.map(t=>t.metadata?.peer||t.metadata?.outer_peer||'').join(' ')}`.toLocaleLowerCase(panelLocale()).includes(query)).map(([id,all])=>{const nodes=[...new Map(all.map(t=>[String(t.server_id||'local'),t])).values()],local=nodes.find(t=>String(t.server_id||'local')==='local')||nodes[0],remote=nodes.find(t=>t!==local),server=remote&&state.servers.find(s=>s.id===remote.server_id),host=server?.host||remote?.metadata?.outer_local||remote?.metadata?.peer||local?.metadata?.outer_peer||local?.metadata?.peer||panelText('panel.registeredDestination'),serverName=server?.name||server?.id||remote?.server_id||panelText('panel.tunnelDestination'),pairKey=remote?[String(local?.server_id||'local'),String(remote.server_id||'local')].sort().join('|'):'',type=[...new Set(all.map(tunnelType))].join(' + '),desiredLabel=pendingTunnelDesiredLabel(all),pending=Boolean(all.some(t=>t.desired_update?.pending)),isUp=!pending&&all.some(t=>t.health?.state==='up'),live=all.every(t=>t.live?.active!==false),rtts=all.map(t=>t.health?.rtt_ms).filter(x=>x!=null),rtt=rtts.length?Math.max(...rtts):null,localIp=tunnelEndpointIp(local)||'—',remoteIp=tunnelEndpointIp(remote)||local?.health?.interface_peer_ip||local?.health?.tun_peer_ip||'—',direction=tunnelType(local).startsWith('Backhaul')?(local?.mode==='client'?panelText('panel.direct'):panelText('panel.reverse')):panelText('panel.bidirectional'),status=pending?`<span class="pill warn">${panelHtml('panel.pendingIpChangeRuntimeUnverified')}</span>`:statusPill({state:isUp?'up':all.some(t=>t.health?.state==='down')?'down':'monitor-only'},live,tunnelInactiveReason(all)),menus=`<select aria-label="${panelHtml('panel.actionsForTunnelOnAllServers', { id: id })}" data-tunnel="${esc(id)}"><option value="">${panelHtml('panel.tunnelActions')}</option><option value="edit">${panelHtml('panel.editSettings')}</option><option value="logs">${panelHtml('panel.serviceLogs')}</option><option value="start">${panelHtml('panel.startBothEnds')}</option><option value="restart">${panelHtml('panel.rebuildAndRestartBothEnds')}</option><option value="stop">${panelHtml('panel.stopBothEnds')}</option><option value="delete">${panelHtml('panel.deleteBothEnds')}</option></select>`;return `<article class="tunnel-card ${isUp?'':'is-down'}"><div class="tunnel-card-top"><button type="button" class="tunnel-peer mesh-pair-select" ${pairKey?`data-mesh-select-pair="${esc(pairKey)}"`:"disabled"}><span class="tunnel-led"></span><span class="tunnel-peer-name">${esc(serverName)}</span><span class="tunnel-peer-host">${esc(host)}</span></button><div class="tunnel-badges"><span class="tunnel-badge">${esc(type)}</span><span class="tunnel-badge type">${esc(direction)}</span></div></div><div class="tunnel-card-bottom"><div class="tunnel-metrics">${status}<span>${rtt===null?'—':esc(rtt)+' ms'}</span><span class="muted">${esc(id)}</span></div><div class="tunnel-detail"><b>${panelHtml('panel.currentInventory')}</b> <span dir="ltr">${esc(localIp)}</span> ⇄ <span dir="ltr">${esc(remoteIp)}</span></div>${pending?`<div class="tunnel-detail"><b>${panelHtml('panel.requestedIpPending')}</b> ${esc(desiredLabel||panelText('panel.pending'))}</div>`:''}</div><div class="tunnel-card-actions">${menus}</div></article>`}).join('');$('#tunnelCards').innerHTML=cards||`<div class="empty">${query?panelText('panel.noTunnelsMatchYourSearch'):panelText('panel.noTunnelsYet')}</div>`}
const meshLayoutKey='tunnelmgr.mesh.layout.v2',meshZoomStorage='tunnelmgr.mesh.zoom.v1';
const mesh3dStorage='tunnelmgr.mesh.3d.v1';
let mesh3d=(()=>{try{return localStorage.getItem(mesh3dStorage)!=='false'}catch{return true}})();
function applyMesh3d(){const canvas=$('.mesh-canvas'),button=$('#mesh3dToggle');canvas?.classList.toggle('is-3d',mesh3d);if(button){setPanelText(button,()=>mesh3d?panelText('panel.view2d'):panelText('panel.view3d'));button.setAttribute('aria-pressed',String(mesh3d))}}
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
 $('#meshSummary').innerHTML=`<div class="mesh-stat"><div><span class="mesh-stat-label">${panelHtml('panel.onlineServers')}</span><b>${panelHtml('panel.countOfTotal', { count: online, total: state.servers.length+1 })}</b></div><i class="mesh-stat-icon">▣</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">${panelHtml('panel.wireguardMeshLinks')}</span><b>${state.routedMesh?panelText('panel.countOfTotal', { count: meshActive, total: meshEdges.length }):panelText('panel.checkingStatus')}</b></div><i class="mesh-stat-icon">⟷</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">${panelHtml('panel.activeUnderlyingTunnels')}</span><b>${panelHtml('panel.upOfTotal', { count: healthy, total: tunnelEdges.length })}</b></div><i class="mesh-stat-icon">●</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">${panelHtml('panel.linesForwards')}</span><b>${state.proxyLines.length} · ${state.meshProxyForwards.length}</b></div><i class="mesh-stat-icon">◷</i></div>`;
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
 let probe=states.includes('down')||states.includes('error')?panelText('panel.pingFailed'):rtts.length?panelText('panel.pingMs', { value: Math.max(...rtts).toFixed(1) }):states.includes('up')?panelText('panel.probeSuccessful'):addresses?panelText('panel.waitingForPing'):panelText('panel.pingUnavailable');
 if(!addresses)probe=panelText('panel.noInternalInterfaceIpFoundPing');
 else if(!(left&&right))probe=panelText('panel.missingInternalInterfaceAddressPingUnreliable');
 return {addresses:addresses||panelText('panel.internalInterfaceIpMissing'),probe,kind:panelText('panel.internal')};
}
let meshPairGroups:MeshPairGroup[]=[];
function meshSearchNodeIds(allNodes:MeshNode[],groups:MeshPairGroup[]):Set<string>{
 const query=($('#meshSearch')?.value||'').trim().toLocaleLowerCase(panelLocale());
 if(!query)return new Set(allNodes.map(node=>node.id));
 const matches=new Set(allNodes.filter(node=>`${node.name} ${node.id} ${node.host} ${state.routedMesh?.nodes?.find((item)=>item.id===node.id)?.mesh_ip||''}`.toLocaleLowerCase(panelLocale()).includes(query)).map(node=>node.id));
 for(const group of groups){const tunnelHit=group.tunnelIds?.some(id=>id.toLocaleLowerCase(panelLocale()).includes(query)||state.tunnels.filter(tunnel=>tunnel.id===id).some(tunnel=>tunnelType(tunnel).toLocaleLowerCase(panelLocale()).includes(query)))||group.meshLinks?.some(link=>String(link.label||'WireGuard Mesh').toLocaleLowerCase(panelLocale()).includes(query));if(tunnelHit){matches.add(group.a);matches.add(group.b)}}
 if(!matches.size)return matches;
 const direct=new Set(matches);for(const group of groups)if(direct.has(group.a)||direct.has(group.b)){matches.add(group.a);matches.add(group.b)}
 return matches;
}
function renderMeshMatrix(allNodes:MeshNode[]):void{
 const box=$('#meshMatrixView');if(!box)return;
 const visible=meshSearchNodeIds(allNodes,meshPairGroups),nodes=allNodes.filter(node=>visible.has(node.id));
 const groupByKey=new Map(meshPairGroups.map(group=>[group.key,group]));
 const rows=nodes.map(a=>`<tr><th scope="row" title="${esc(a.name)}"><button class="mesh-matrix-server ${selectedMeshNode===a.id?'selected':''}" type="button" data-mesh-select-node="${esc(a.id)}">${esc(a.name)}</button></th>${nodes.map(b=>{if(a.id===b.id)return `<td><button class="mesh-matrix-cell" type="button" disabled aria-label="${panelHtml('panel.sameServer')}">—</button></td>`;const group=groupByKey.get([a.id,b.id].sort().join('|'));if(!group)return `<td><button class="mesh-matrix-cell" type="button" disabled aria-label="${panelHtml('panel.noConnections')}">·</button></td>`;const selected=selectedMeshPair===group.key&&!selectedMeshNode;return `<td><button class="mesh-matrix-cell ${group.status} ${selected?'selected':''}" type="button" data-mesh-select-pair="${esc(group.key)}" aria-label="${panelHtml('panel.andTunnelsUp', { first: a.name, second: b.name, tunnels: group.count, up: group.up })}">${group.count}</button></td>`}).join('')}</tr>`).join('');
 const headings=nodes.map(node=>`<th scope="col" title="${esc(node.name)}"><button class="matrix-col-label ${selectedMeshNode===node.id?'selected':''}" type="button" data-mesh-select-node="${esc(node.id)}">${esc(node.name)}</button></th>`).join('');
 box.innerHTML=nodes.length?`<table class="mesh-matrix" aria-label="${panelHtml('panel.connectionMatrixServers', { count: nodes.length })}"><thead><tr><th scope="col" class="matrix-corner">${panelHtml('panel.serverColorKey')}</th>${headings}</tr></thead><tbody>${rows}</tbody></table>`:`<div class="empty">${panelHtml('panel.noServersMatchYourSearch')}</div>`;
}
function topologyServers(){return state.sharedMeshView ? (state.sharedMeshView.nodes || []).filter(node=>node.id!=='local') : state.servers}
function renderMeshGraph():void{
 const svg=$<SVGSVGElement>('#meshGraph');const shared=!!state.sharedMeshView,root=document.querySelector('[data-page-view="mesh"] .mesh-redesign');root?.classList.toggle('shared-mesh-mode',shared);svg.classList.toggle('shared-readonly',shared);document.querySelectorAll<HTMLElement>('[data-page-view="mesh"] .mesh-tools,[data-page-view="mesh"] .mesh-view-toolbar,[data-page-view="mesh"] .mesh-hint,.mesh-routed-card').forEach(el=>el.hidden=shared);const inspector=$('#meshInspector');if(inspector)inspector.hidden=shared;
 const records=new Map<string,TunnelRecord[]>(),nodes=new Map<string,MeshNode>();
 const addNode=(id:string,name:string,host:string,registered=true,location='abroad'):void=>{if(!nodes.has(id))nodes.set(id,{id,name,host,registered,location})};
 addNode('local',panelText('panel.coreServer2'),$('#panelHost').value.trim()||panelText('panel.panelServer'));
 for(const server of topologyServers())addNode(server.id,server.name||server.id,server.host,true,server.location||'abroad');
 for(const tunnel of state.tunnels){const list=records.get(tunnel.id)||[];list.push(tunnel);records.set(tunnel.id,list)}
 const edges=[];
 for(const [id,items] of records){
  const endpoints=[...new Map(items.map(t=>[String(t.server_id||'local'),t])).values()];
  if(endpoints.length>1){for(let i=1;i<endpoints.length;i++)edges.push({id,source:String(endpoints[0].server_id||'local'),target:String(endpoints[i].server_id||'local'),items})}
  else{const item=endpoints[0],source=String(item.server_id||'local'),meta=item.metadata||{};let host=meta.outer_peer||meta.peer||'';if(host.includes(':'))host=host.split(':')[0];let target=[...nodes.values()].find(n=>n.host===host)?.id;if(!target){target=host?'peer-'+host:'peer-'+id;addNode(target,host||panelText('panel.unknownPeer'),host||panelText('panel.unregisteredAddress'),false)}edges.push({id,source,target,items,unresolved:!nodes.get(target)?.registered})}
 }
 for(const link of state.routedMesh?.links||[]){if(!nodes.has(link.a)||!nodes.has(link.b))continue;const inner=link.locals||{};edges.push({id:'mesh-'+link.id,source:link.a,target:link.b,kind:'routed-mesh',active:link.active??undefined,locals:inner,label:`WireGuard Mesh · ${inner[link.a]||'—'} ⇄ ${inner[link.b]||'—'}`})}
 const lineNodes=new Map<string,string>();
 const ensureLineNode=(lineId:string):string=>{const id='proxy-line:'+lineId;let node=nodes.get(id);if(!node){const line=state.proxyLines.find(item=>item.id===lineId);node={id,name:'Xray · '+lineId,host:line?`${line.protocol} · ${line.address}:${line.port}`:panelText('panel.unregisteredXrayLine'),registered:false,location:'abroad',kind:'proxy-line'};nodes.set(id,node)}lineNodes.set(lineId,id);return id};
 for(const line of state.proxyLines){const target=ensureLineNode(line.id);edges.push({id:'proxy-line:'+line.id,source:'local',target,kind:'proxy-line',label:panelText('panel.line2', { v0: line.id, v1: line.protocol, v2: line.address, v3: line.port })})}
 const normalizedHost=(value:unknown):string=>String(value||'').trim().toLowerCase().replace(/^\[|\]$/g,'');
 for(const forward of state.meshProxyForwards){const lineId=forward.line_id||forward.proxy_line_id;if(!lineId)continue;const lineNode=ensureLineNode(lineId),source=String(forward.server_id||'local');if(!nodes.has(source))continue;const targetHost=String(forward.target_host||panelText('panel.unknownDestination')),matched=[...nodes.values()].find(node=>node.registered&&normalizedHost(node.host)===normalizedHost(targetHost));let target=matched?.id;if(!target){target='proxy-target:'+source+':'+forward.id;if(!nodes.has(target))nodes.set(target,{id:target,name:`${panelText('panel.destination2')} `+(forward.id||''),host:`${targetHost}:${forward.target_port||''}`,registered:false,location:'abroad',kind:'proxy-target'})}edges.push({id:'proxy-forward:'+forward.id+':via',source,target:lineNode,kind:'proxy-forward',label:panelText('panel.line3', { v0: source==='local'?panelText('panel.core'):source, v1: lineId })});edges.push({id:'proxy-forward:'+forward.id+':target',source:lineNode,target,kind:'proxy-forward',label:`${forward.id} · ${String(forward.network||'tcp').toUpperCase()} ${forward.listen_port} → ${targetHost}:${forward.target_port}`})}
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
 for(const group of visibleGroups){const a=positions.get(group.a),b=positions.get(group.b),nodeA=nodes.get(group.a),nodeB=nodes.get(group.b);if(!a||!b||!nodeA||!nodeB)continue;const selected=selectedMeshPair===group.key&&!selectedMeshNode,dx=b.x-a.x,dy=b.y-a.y,length=Math.max(1,Math.hypot(dx,dy)),nx=-dy/length,ny=dx/length,mx=(a.x+b.x)/2+nx*16,my=(a.y+b.y)/2+ny*16,d=`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`,label=panelText('panel.tunnelsUp', { count: group.count, up: group.up }),width=Math.max(126,Math.min(210,label.length*7.2+28)),status=group.status==='good'?'up':group.status==='down'?'down':group.status==='partial'?'partial':'unknown';body+=`<g class="mesh-link grouped ${status} ${selected?'selected':''}" data-mesh-select-pair="${esc(group.key)}" tabindex="0" role="button" aria-label="${panelHtml('panel.andTunnelsUp2', { first: nodeA.name, second: nodeB.name, tunnels: group.count, up: group.up })}"><title>${esc(nodeA.name)} ↔ ${esc(nodeB.name)} · ${label}</title><path class="mesh-edge-hit" d="${d}"/><path class="mesh-edge grouped ${status}" d="${d}"/><rect class="mesh-edge-label-bg grouped" x="${mx-width/2}" y="${my-17}" width="${width}" height="34" rx="12"/><text class="mesh-edge-label grouped" x="${mx}" y="${my+1}">${esc(label)}</text></g>`}
 for(const node of servers){if(!visible.has(node.id))continue;const point=positions.get(node.id);if(!point)continue;const local=node.id==='local',kind=local?'central':node.location==='iran'?'iran':'abroad',status=local?'online':state.serverStatus.find((item)=>item.id===node.id)?.reachable===true?'online':state.serverStatus.find((item)=>item.id===node.id)?.reachable===false?'offline':'unknown',text=shownNodeText.get(node.id)!,selected=selectedMeshNode===node.id;body+=`<g class="mesh-node-card-wrap ${selected?'selected':''}" data-mesh-drag="${esc(node.id)}" data-node="${esc(node.id)}" tabindex="0" role="button" aria-label="${panelHtml('panel.select', { name: node.name, host: node.host })}"><title>${esc(node.name)} · ${esc(node.host||'')}</title><g transform="translate(${point.x} ${point.y})"><rect x="-88" y="-112" width="176" height="192" fill="transparent" pointer-events="all"/><g transform="translate(0 -56) scale(.5)">${meshServerArt(kind)}</g><circle class="mesh-node-status ${status}" cx="67" cy="-102" r="5"/><text class="mesh-node-label" x="0" y="9">${esc(text.label)}</text><text class="mesh-node-host" x="0" y="28">${esc(text.host)}</text>${text.meshIp?`<text class="mesh-node-meship" x="0" y="45">Mesh · ${esc(text.meshIp)}</text>`:''}<text class="mesh-node-meta" x="0" y="${text.meshIp?62:47}">${panelHtml('panel.connections', { count: meshPairGroups.filter(group=>group.a===node.id||group.b===node.id).length, status: local?panelText('panel.panelActive'):status==='online'?panelText('panel.online'):status==='offline'?panelText('panel.down'):panelText('panel.waitingForMonitoringData') })}</text></g></g>`}
 if(!visibleGroups.length&&!visible.size)body+=`<text class="mesh-empty-label" x="${cx}" y="${cy}">${panelHtml('panel.noServersMatchYourSearch')}</text>`;else if(!visibleGroups.length)body+=`<text class="mesh-empty-label" x="${cx}" y="${cy}">${panelHtml('panel.noConnectionsRegisteredForTheseServers')}</text>`;
 svg.dataset.width=String(W);svg.dataset.height=String(H);svg.setAttribute('viewBox',meshViewport(W,H,viewportNodes,meshZoom).join(' '));svg.innerHTML=body;
 const zoomValue=$('#meshZoomValue');if(zoomValue)zoomValue.textContent=Math.round(meshZoom*100).toLocaleString(panelLocale())+panelText('panel.percent');saveMeshPositions();renderMeshMatrix(servers);renderMeshSummary(edges);renderMeshInspector();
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
 return `<select aria-label="${panelHtml('panel.actionsForTunnel', { id: id })}" data-tunnel="${esc(id)}"><option value="">${panelHtml('panel.actions')}</option><option value="edit">${panelHtml('panel.edit')}</option><option value="logs">${panelHtml('panel.serviceLogs')}</option><option value="start">${panelHtml('panel.start')}</option><option value="restart">${panelHtml('panel.restart')}</option><option value="stop">${panelHtml('panel.stop')}</option><option value="delete">${panelHtml('panel.delete')}</option></select>`;
}
function renderMeshTunnelDetail(id:string,peerName:string|null,pairKey:string|null):string{
 const endpoints=state.tunnels.filter(tunnel=>tunnel.id===id),states=endpoints.map(tunnel=>tunnel.health?.state||'unknown'),upCount=states.filter(value=>value==='up').length,downCount=states.filter(value=>value==='down'||value==='error').length,status=upCount===states.length&&states.length?'up':upCount&&downCount?'partial':upCount?'warn':downCount===states.length&&states.length?'down':'unknown',statusText=status==='up'?panelText('panel.up'):status==='partial'?panelText('panel.partial'):status==='warn'?panelText('panel.oneWay'):status==='down'?panelText('panel.down'):panelText('panel.unknown'),pings=endpoints.map(tunnel=>Number(tunnel.health?.rtt_ms)).filter(Number.isFinite),local=endpoints.find(tunnel=>String(tunnel.server_id||'local')==='local')||endpoints[0],remote=endpoints.find(tunnel=>String(tunnel.server_id||'local')!=='local')||endpoints[1],localIp=tunnelEndpointIp(local)||local?.health?.interface_local_ip||'—',remoteIp=String(local?.metadata?.tun_remote||'').split('/')[0]||tunnelEndpointIp(remote)||local?.health?.interface_peer_ip||local?.health?.tun_peer_ip||'—',type=[...new Set(endpoints.map(tunnelType))].join(' + '),peerAction=pairKey?`<button type="button" class="mesh-detail-peer" data-mesh-select-pair="${esc(pairKey)}">${esc(peerName||id)}</button>`:`<strong>${esc(peerName||id)}</strong>`;
 return `<article class="mesh-detail-tunnel"><div>${peerAction}<small>${panelHtml('panel.ping2', { type: type, ping: pings.length?Math.max(...pings).toFixed(1)+' ms':'—' })}</small></div><span class="pill ${status==='up'?'up':status==='down'?'down':status==='partial'?'warn':''} mesh-detail-status">${statusText}</span><code>${esc(localIp)} ⇄ ${esc(remoteIp)}</code>${meshTunnelOperation(id)}</article>`;
}
function renderMeshInspector():void{
 const box=$('#meshInspector'),selectedGroup=meshPairGroups.find(group=>group.key===selectedMeshPair);
 if(selectedMeshPair&&!selectedGroup)selectedMeshPair=null;
 if(selectedGroup&&!selectedMeshNode){
  const a=state.servers.find(server=>server.id===selectedGroup.a),b=state.servers.find(server=>server.id===selectedGroup.b),name=(id:string)=>id==='local'?panelText('panel.coreServer2'):state.servers.find(server=>server.id===id)?.name||id,displayTypes=[...new Set(selectedGroup.tunnelIds.flatMap(id=>state.tunnels.filter(tunnel=>tunnel.id===id).map(tunnelType)).concat(selectedGroup.meshLinks.map(()=> 'WireGuard Mesh')))],items=selectedGroup.tunnelIds.map(id=>renderMeshTunnelDetail(id,id,null)).join(''),routes=selectedGroup.meshLinks.map(link=>`<article class="mesh-detail-tunnel"><div><strong>WireGuard Mesh</strong><small>${panelHtml('panel.networkLinkBetweenTwoServers')}</small></div><span class="pill ${link.active?'up':'down'} mesh-detail-status">${link.active===true?panelText('panel.up'):link.active===false?panelText('panel.unverified'):panelText('panel.unchecked')}</span><code>${esc(link.locals?.[selectedGroup.a]||a?.mesh_ip||'—')} ⇄ ${esc(link.locals?.[selectedGroup.b]||b?.mesh_ip||'—')}</code></article>`).join(''),up=selectedGroup.up;
  box.className='mesh-inspector';box.innerHTML=`<div class="mesh-inspector-title"><small>${panelHtml('panel.groupedConnection')}</small><strong>${esc(name(selectedGroup.a))} ↔ ${esc(name(selectedGroup.b))}</strong><div class="mesh-inspector-types">${displayTypes.map(type=>`<span class="mesh-type-chip">${esc(type)}</span>`).join('')||`<span class="mesh-type-chip">${panelHtml('panel.noTunnelType')}</span>`}</div></div><div class="mesh-inspector-summary"><b>${panelHtml('panel.tunnelsUp2', { count: selectedGroup.count, up: up })}</b><span>${panelHtml('panel.downOrUnknown', { value: selectedGroup.count-up })}</span></div><div class="mesh-detail-list">${items}${routes}</div>`;
 }else if(selectedMeshNode){
  const local=selectedMeshNode==='local',server=state.servers.find(item=>item.id===selectedMeshNode),status=state.serverStatus.find(item=>item.id===selectedMeshNode),meshNode=state.routedMesh?.nodes?.find(item=>item.id===selectedMeshNode),name=local?panelText('panel.coreServer2'):server?.name||server?.id||selectedMeshNode,host=local?($('#panelHost').value.trim()||panelText('panel.panelServer')):server?.host||panelText('panel.unregisteredAddress'),groups=meshPairGroups.filter(group=>group.a===selectedMeshNode||group.b===selectedMeshNode),tunnelRows=groups.flatMap(group=>group.tunnelIds.map(id=>({id,group}))).map(({id,group})=>renderMeshTunnelDetail(id,`${group.a===selectedMeshNode?state.servers.find(item=>item.id===group.b)?.name||group.b:state.servers.find(item=>item.id===group.a)?.name||group.a}`,group.key)).join(''),routeRows=groups.flatMap(group=>group.meshLinks.map(link=>{const peer=group.a===selectedMeshNode?group.b:group.a,ip=link.locals?.[selectedMeshNode as string]||meshNode?.mesh_ip||'—',peerIp=link.locals?.[peer]||'—';return `<article class="mesh-detail-tunnel"><div><button type="button" class="mesh-detail-peer" data-mesh-select-pair="${esc(group.key)}">${esc(state.servers.find(item=>item.id===peer)?.name||peer)}</button><small>WireGuard Mesh · ping —</small></div><span class="pill ${link.active?'up':'down'} mesh-detail-status">${link.active===true?panelText('panel.up'):link.active===false?panelText('panel.unverified'):panelText('panel.unchecked')}</span><code>${esc(ip)} ⇄ ${esc(peerIp)}</code></article>`})).join(''),up=groups.reduce((total,group)=>total+group.up,0),total=groups.reduce((total,group)=>total+group.count,0),reachable=local?panelText('panel.panelActive'):status?.reachable===true?panelText('panel.sshConnected'):status?.reachable===false?panelText('panel.sshDisconnected'):panelText('panel.waitingForMonitoringData');
  box.className='mesh-inspector';box.innerHTML=`<div class="mesh-inspector-title"><small>${panelHtml('panel.selectedServer')}</small><strong>${esc(name)}</strong><code dir="ltr">${esc(host)}</code></div><div class="mesh-inspector-summary"><b>${esc(reachable)}</b><span>${panelHtml('panel.neighborsTunnels', { neighbors: groups.length, tunnels: total })}</span></div>${meshNode?`<div class="mesh-inspector-summary"><small>IP Mesh</small><b dir="ltr">${esc(meshNode.mesh_ip)}</b><span>${panelHtml('panel.routes', { status: meshNode.active?panelText('panel.routesActive'):panelText('panel.routesDown'), count: meshNode.routes ?? 0 })}</span></div>`:''}<div class="mesh-inspector-summary"><span>${panelHtml('panel.upDownOrUnknown', { up: up, down: Math.max(0,total-up) })}</span></div><div class="mesh-detail-list">${tunnelRows}${routeRows||''}</div>`;
 }else{
  const quickNodes=[{id:'local',name:panelText('panel.coreServer2')},...state.servers.map(s=>({id:s.id,name:s.name||s.id}))];
  const chips=quickNodes.map(n=>{const st=n.id==='local'?true:state.serverStatus.find(x=>x.id===n.id)?.reachable;const tone=st===true?'up':st===false?'down':'';return `<button type="button" class="ghost mesh-quick-node" data-mesh-select-node="${esc(n.id)}"><span class="mesh-quick-dot ${tone}" aria-hidden="true"></span><span>${esc(n.name)}</span></button>`}).join('');
  box.className='mesh-inspector empty';box.innerHTML=`<div class="mesh-inspector-empty-head"><span class="mesh-inspector-icon" aria-hidden="true">⌖</span><div class="mesh-inspector-copy"><small>${panelHtml('panel.topologyInspector')}</small><b>${panelHtml('panel.selectANodeOrLink')}</b><span>${panelHtml('panel.selectAServerOrLineOn')}</span></div></div><div class="mesh-quick-nodes" role="group" aria-label="${panelHtml('panel.quickServerSelection')}">${chips}</div>`;return;
 }
 if(!['admin','operator'].includes(state.role))return;
 const button=document.createElement('button');button.className='ghost mesh-connect'+(wireSource?' connect-active':'');button.textContent=wireSource?panelText('panel.cancelConnection'):panelText('panel.connectFromThisServer');button.onclick=()=>{wireSource=wireSource?null:selectedMeshNode;renderMeshInspector()};if(selectedMeshNode)box.append(button);
 if(wireSource){const note=document.createElement('span');note.className='mesh-wire-note';note.textContent=panelText('panel.selectTheDestinationNodeOnThe');box.append(note)}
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
 if(pair.length!==2)throw Error(panelText('panel.bothEndpointsMustBeRegisteredAnd'));
 const configs=await Promise.all(pair.map(t=>api<TunnelConfig>(tunnelConfigUrl(String(t.server_id||'local'),id))));
 const transport=String(configs[0]?.['transport']||configs[0]?.['kind']||pair[0].metadata?.transport||'');
 if(!transport)throw Error(panelText('panel.couldnTReadTheTunnelType'));
 const hosts=configs.map((c,i)=>String(c['outer_local']||pair[i]?.metadata?.outer_local||'').replace(/^\[|\]$/g,''));
 const peerHosts=configs.map((c,i)=>String(c['outer_peer']||pair[i]?.metadata?.outer_peer||'').replace(/^\[|\]$/g,''));
 const hostA=hosts[0]||peerHosts[1],hostB=hosts[1]||peerHosts[0];
 if(!hostA||!hostB)throw Error(panelText('panel.couldnTFindBothExternalIps'));
 const measured=await api<{mtu:number}>('/api/v1/tunnels/mtu-probe',{method:'POST',body:JSON.stringify({server_a:String(pair[0].server_id||'local'),server_b:String(pair[1].server_id||'local'),host_a:hostA,host_b:hostB,transport})});
 const mtu=Math.min(1400,Number(measured.mtu));if(!Number.isFinite(mtu)||mtu<576)throw Error(panelText('panel.invalidMeasuredMtu', { value: measured.mtu }));
 const changed=Object.fromEntries(pair.map((t,i)=>{const cfg:TunnelConfig={...configs[i],transport};if(transport==='backhaul')cfg['tun_mtu']=mtu;else cfg['mtu']=mtu;return [String(t.server_id||'local'),cfg]}));
 await api('/api/v1/tunnels/rebuild',{method:'POST',body:JSON.stringify({id,operation:'update',servers:Object.keys(changed),configs:changed})});
 return {...measured,mtu};
}
async function measureAllTunnelMtus(){
 const button=$('#measureAllMtu'),message=$('#mtuBatchMessage');if(!button||button.disabled)return;
 const groups=new Map<string,TunnelRecord[]>();for(const t of state.tunnels){const list=groups.get(t.id)||[];list.push(t);groups.set(t.id,list)}
 if(!groups.size){message.textContent=panelText('panel.noTunnelsToMeasure');return}
 button.disabled=true;const results=[];let index=0;
 try{for(const [id,endpoints] of groups){index++;message.textContent=panelText('panel.measuringPathAndApplyingMtuTo', { v0: id, v1: index, v2: groups.size });try{const result=await measureAndApplyTunnelMtu(id,endpoints);results.push({id,ok:true,mtu:result.mtu})}catch(error){results.push({id,ok:false,error:errorMessage(error)||panelText('panel.unknownError')})}message.textContent=panelText('panel.measuringPathAndApplyingMtuTo2', { v0: id, v1: index, v2: groups.size, v3: results.filter(x=>x.ok).length, v4: results.filter(x=>!x.ok).length });}}
 finally{button.disabled=false;message.textContent=panelText('panel.mtuChecksCompleteSucceededFailedN', { v0: results.filter(x=>x.ok).length, v1: results.filter(x=>!x.ok).length, v2: results.map(x=>x.ok?panelText('panel.appliedMtuToBothEnds', { v0: x.id, v1: x.mtu ?? '—' }):`✗ ${x.id}: ${x.error}`).join('\n') });await refreshAll()}
}
$('#measureAllMtu').addEventListener('click',measureAllTunnelMtus);
let renderTunnelRows=():void=>{
 const groups=new Map<string,TunnelRecord[]>();
 for(const tunnel of state.tunnels){const group=groups.get(tunnel.id)||[];group.push(tunnel);groups.set(tunnel.id,group)}
 const html=[...groups].map(([id,all])=>{
  const local=all.find(tunnel=>String(tunnel.server_id||'local')==='local')||all[0];if(!local)return '';
  const remote=all.find(tunnel=>tunnel!==local),server=remote&&state.servers.find(item=>item.id===remote.server_id),src=local.server_id==='local'?panelText('panel.coreServer2'):(state.servers.find(item=>item.id===local.server_id)?.id||local.server_id),dst=server?.id||remote?.server_id||local.metadata?.outer_peer||local.metadata?.peer||panelText('panel.unknownDestination'),hosts=[local.metadata?.outer_local,server?.host||remote?.metadata?.outer_local||local.metadata?.outer_peer].filter(Boolean),ipA=tunnelEndpointIp(local),ipB=tunnelEndpointIp(remote)||local.health?.interface_peer_ip||local.health?.tun_peer_ip||'',ips=[ipA,ipB].filter(Boolean).join(' ⇄ ')||'—',ipLines=ipA&&ipB?`<span class="tunnel-ip-stack"><bdi dir="ltr">${esc(ipA)}</bdi><bdi dir="ltr" class="tunnel-ip-peer">⇄ ${esc(ipB)}</bdi></span>`:`<bdi dir="ltr">${esc(ips)}</bdi>`,desiredLabel=pendingTunnelDesiredLabel(all),pending=Boolean(all.some(tunnel=>tunnel.desired_update?.pending)),ipCell=pending?`<small>${panelHtml('panel.currentInventory')} <bdi dir="ltr">${esc(ips)}</bdi></small><br><span class="pill warn">${panelHtml('panel.requestedIpPending2')} <bdi dir="ltr">${esc(desiredLabel||panelText('panel.inConfigurationDetails'))}</bdi></span>`:ipLines,mtu=all.map(tunnel=>tunnel.metadata?.mtu||tunnel.metadata?.tun_mtu||tunnel.mtu).find(value=>Number(value)>0)||'—',type=[...new Set(all.map(tunnelType))].join(' + '),isUp=all.some(tunnel=>tunnel.health?.state==='up'),active=all.every(tunnel=>tunnel.live?.active!==false),rtt=all.map(tunnel=>tunnel.health?.rtt_ms).filter(value=>value!=null),canSpeedTest=Boolean(remote&&String(local.server_id||'local')!==String(remote.server_id||'local')&&speedTestEligible(all)),status=pending?`<span class="pill warn" title="${panelHtml('panel.requestedConfigurationSavedRuntimeStillUnverified')}">${panelHtml('panel.ipChangePendingRuntimeUnverified')}</span>`:statusPill({state:isUp?'up':all.some(tunnel=>tunnel.health?.state==='down')?'down':'monitor-only'},active,tunnelInactiveReason(all)),speedView=manualSpeedtests.read(tunnelSpeedtestKey(all)),speedRunning=speedView?.state==='running',speedText=tunnelSpeedTestText(all,speedView),speedCell=`<div class="tunnel-speed-cell"><bdi dir="auto" class="code tunnel-speed-value" role="status" aria-live="polite">${esc(speedText)}</bdi><button type="button" class="ghost tunnel-speedtest" data-tunnel-speedtest="${esc(id)}" ${speedRunning?'disabled':canSpeedTest?'':`disabled title="${panelHtml('panel.thisTunnelTypeHasNoTestable')}"`}>${panelHtml(speedRunning?'panel.testing':'panel.testManually')}</button></div>`,menus=`<select aria-label="${panelHtml('panel.actionsForTunnelOnAllServers', { id: id })}" data-tunnel="${esc(id)}"><option value="">${panelHtml('panel.tunnelActions')}</option><option value="edit">${panelHtml('panel.editSettings')}</option><option value="logs">${panelHtml('panel.serviceLogs')}</option><option value="mtu">${panelHtml('panel.measureAndApplyMtu')}</option><option value="start">${panelHtml('panel.startBothEnds')}</option><option value="restart">${panelHtml('panel.rebuildAndRestartBothEnds')}</option><option value="stop">${panelHtml('panel.stopBothEnds')}</option><option value="delete">${panelHtml('panel.deleteBothEnds')}</option></select>`;
  return `<tr class="tunnel-row"><td data-label="${panelHtml('panel.id')}" class="code"><bdi dir="ltr">${esc(id)}</bdi></td><td data-label="${panelHtml('panel.servers')}"><div class="tunnel-endpoints-cell"><strong>${esc(src)} ⇄ <bdi dir="ltr">${esc(dst)}</bdi></strong><small class="code"><bdi dir="ltr">${esc(hosts.join(' ⇄ ')||panelText('panel.noIpRegistered'))}</bdi></small></div></td><td data-label="${panelHtml('panel.type')}"><bdi dir="ltr">${esc(type)}</bdi></td><td data-label="${panelHtml('panel.direction')}" class="tunnel-dir-cell">${tunnelType(local).startsWith('Backhaul')?(local.mode==='client'?panelText('panel.direct'):panelText('panel.reverse')):panelText('panel.bidirectional')}</td><td data-label="${panelHtml('panel.internalIp')}" class="code">${ipCell}</td><td data-label="MTU" class="code"><bdi dir="ltr">${esc(mtu)}${mtu==='—'?'':' B'}</bdi></td><td data-label="${panelHtml('panel.status')}">${status}</td><td data-label="${panelHtml('panel.ping')}" class="code"><bdi dir="ltr">${rtt.length?esc(Math.max(...rtt))+' ms':'—'}</bdi></td><td data-label="${panelHtml('panel.dataTransferred')}" class="traffic-cell">${tunnelTrafficCell(all.find(tunnel=>tunnel.traffic)?.traffic)}</td><td data-label="${panelHtml('panel.speed')}" class="tunnel-speed-td">${speedCell}</td><td data-label="${panelHtml('panel.actions')}" class="tunnel-actions-td">${menus}</td></tr>`
 }).join('');
 $('#tunnelRows').innerHTML=html||`<tr><td colspan="11" class="empty">${panelHtml('panel.noTunnelsYet')}</td></tr>`
};
function renderGraph(element:Element|null,w:number,h:number):void{
 if(!element)return;const svg=element as SVGSVGElement;
 const W=1100,nodes=new Map<string,MeshNode>();
 const add=(id:string,name:string,host:string,registered=true,location='abroad'):void=>{if(!nodes.has(id))nodes.set(id,{id,name,host,registered,location})};
 add('local',panelText('panel.coreServer2'),$('#panelHost')?.value.trim()||panelText('panel.panelServer'));
 for(const s of topologyServers())add(s.id,s.name||s.id,s.host,true,s.location||'abroad');
 const groups=new Map<string,TunnelRecord[]>();
 for(const t of state.tunnels){const id=t.id||'unknown',list=groups.get(id)||[];if(!list.some(x=>String(x.server_id||'local')===String(t.server_id||'local')))list.push(t);groups.set(id,list)}
 const edges=[];
 for(const [id,items] of groups){
  if(items.length>1){for(let i=1;i<items.length;i++)edges.push({id,items,source:String(items[0].server_id||'local'),target:String(items[i].server_id||'local')});continue}
  const item=items[0],source=String(item.server_id||'local'),meta=item.metadata||{};let host=String(meta.outer_peer||meta.peer||'');
  if(host.startsWith('[')){const end=host.indexOf(']');if(end>=0)host=host.slice(1,end)}else if((host.match(/:/g)||[]).length===1)host=host.slice(0,host.lastIndexOf(':'));
  let target=[...nodes.values()].find(n=>n.host===host)?.id;
  if(!target){target=host?'peer-'+host:'peer-'+id;add(target,host||panelText('panel.unknownPeer'),host||panelText('panel.noAddressRegistered'),false)}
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
  const local=node.id==='local',kind=local?'central':node.location==='iran'?'iran':'abroad',serverState=state.serverStatus.find(s=>s.id===node.id),status=local?'online':serverState?.reachable===true?'online':serverState?.reachable===false?'offline':'unknown',title=(node.name||node.id).length>23?(node.name||node.id).slice(0,21)+'…':(node.name||node.id),connected=edges.filter(e=>e.source===node.id||e.target===node.id).length,layout=meshNodeLayout(kind),labelY=layout.labelY,liveLabel=local?panelText('panel.panelActive'):status==='online'?panelText('panel.online'):status==='offline'?panelText('panel.down'):panelText('panel.waitingForMonitoringData');
  body+=`<g class="mesh-node-card-wrap"><title>${esc(node.name||node.id)} · ${esc(node.host||'')}</title><g transform="translate(${p.x} ${p.y}) scale(.78)"><rect x="-120" y="${layout.top}" width="240" height="${layout.bottom-layout.top}" fill="transparent" pointer-events="all"/>${meshServerArt(kind)}<circle class="mesh-node-status ${status}" cx="80" cy="${layout.top+12}" r="4"/><text class="mesh-node-label" x="0" y="${labelY}">${esc(title)}</text><text class="mesh-node-host" x="0" y="${labelY+22}">${esc(node.host||'')}</text><text class="mesh-node-meta" x="0" y="${labelY+42}">${panelHtml('panel.tunnelCountAndStatus', { count: connected, status: liveLabel })}</text></g></g>`;
 }
 if(!edges.length)body+=`<text class="mesh-empty-label" x="${W/2}" y="${H-35}">${panelHtml('panel.noTunnelLinksRegisteredYet')}</text>`;
 svg.innerHTML=body;
}
const { runTunnelSpeedtest } = createTunnelActions(api,state,(id:string,source:string,target:string)=>openTunnelEdit(id,source,target),()=>refreshAll(),manualSpeedtests,()=>{if(panelVisible()&&state.page==='tunnels')renderTunnelRows()});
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
createProxyFeatures(api,()=>refreshAll(),state.proxyPings,()=>{if(panelVisible()&&state.page==='proxy-lines'&&state.role==='admin')renderProxyLines()});
const { openResourceReportDialog } = createResourceReport({
 getSettings:(id)=>state.serverStatus.find(item=>item.id===id)||state.servers.find(item=>item.id===id),
 api,
 refreshAll:()=>refreshAll(),
});
createServerManagement({state,api,refreshAll:()=>refreshAll(),renderServers:()=>{if(panelVisible()&&state.page==='servers')renderServers()},runPanelUpdate:()=>runPanelUpdate(),runServerUpdate:(id,button)=>runServerUpdate(id,button),showServerUpdateDialog,openResourceReportDialog});
function setTunnelDialogMode(edit:boolean):void{
 $('#tunnelDialogTitle').textContent=edit?panelText('panel.editTunnel'):panelText('panel.createTunnel2');
 $('#tunnelDialogHelp').textContent=edit?panelText('panel.changesApplyToThisTunnelOn'):panelText('panel.chooseTheTunnelTypeAndDirection');
 $('#submitTunnel').textContent=edit?panelText('panel.saveChanges'):panelText('panel.createAndStart');
 $('#tunnelForm [name=id]').readOnly=edit;
 $('#nativeFields [name=interface]').readOnly=edit;
 $('#transport').disabled=edit;$('#backhaulCarrier').disabled=edit;$('#backhaulEncap').disabled=edit;
 $('#serverASelect').disabled=edit;
 $('#serverBSelect').disabled=edit;
}
function openTunnel(){void loadPangoCapabilities();editingTunnel=null;hideTunnelProgress();$('#submitTunnel').disabled=false;$('#submitTunnel').textContent=panelText('panel.createAndStart');$('#tunnelForm').reset();setTunnelDialogMode(false);$('#tunnelError').className='error';$('#tunnelError').textContent='';$('#tunnelDialog').hidden=false;updateTunnelOuterDefaults();updatePanelHostVisibility();$('#direction').dispatchEvent(new Event('change'));$('#transport').dispatchEvent(new Event('change'));updateBackhaulFields();updatePangoFields()}
function closeTunnelDialog(){editingTunnel=null;hideTunnelProgress();$('#submitTunnel').disabled=false;$('#tunnelError').className='error';setTunnelDialogMode(false);$('#tunnelDialog').hidden=true}
async function openTunnelEdit(id:string,source:string,target:string):Promise<void>{
 if(!['admin','operator'].includes(state.role))return;
 await loadPangoCapabilities();
 const pair=[...new Set([source,target])].filter(Boolean);
 if(pair.length!==2||pair.some(s=>s!=='local'&&!state.servers.some(x=>x.id===s))){alert(panelText('panel.registerBothServersInThePanel'));return}
 try{
  const configs=await Promise.all(pair.map(server=>api(tunnelConfigUrl(server,id))));
  const primary=configs[0],transport=primary.transport;
  if(transport==='backpack'){window.alert(panelText('panel.backpackCreateOnly'));return}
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
 }catch(error){editingTunnel=null;setTunnelDialogMode(false);alert(`${panelText('panel.couldnTReadTunnelSettings')} `+errorMessage(error))}
}
$('#newTunnel').onclick=openTunnel;$('#closeTunnel').onclick=closeTunnelDialog;$('#tunnelDialog').onclick=(e:MouseEvent)=>{if(e.target===e.currentTarget)closeTunnelDialog()};
function tunnelEndpointHost(id:string):string{if(id==='local')return $('#panelHost').value.trim();return state.servers.find(x=>x.id===id)?.host||''}
function speedtestNotice(result:{state?:string;a_to_b_mbps?:number;b_to_a_mbps?:number;error?:string}|null|undefined):string{return result?.state==='unsupported'?'':result?.state==='complete'?` ${panelText('panel.estimatedSpeedABAndB', { v0: Number(result.a_to_b_mbps).toFixed(2), v1: Number(result.b_to_a_mbps).toFixed(2) })}`:result?.error?` ${panelText('panel.speedTestSkipped', { value: result.error })}`:''}
function updatePanelHostVisibility(){const required=$('#serverASelect').value==='local'||$('#serverBSelect').value==='local',field=$('#panelHostField'),input=$('#panelHost');if(field)field.hidden=!required;if(input)input.required=required}
function updateTunnelOuterDefaults(){const a=tunnelEndpointHost($('#serverASelect').value),b=tunnelEndpointHost($('#serverBSelect').value);if(a)$('#nativeFields [name=outer_local]').value=a;if(b)$('#nativeFields [name=outer_peer]').value=b}
$('#serverASelect').onchange=()=>{updateTunnelOuterDefaults();updatePanelHostVisibility()};$('#serverBSelect').onchange=()=>{updateTunnelOuterDefaults();updatePanelHostVisibility()};$('#panelHost').oninput=()=>{if($('#serverASelect').value==='local'||$('#serverBSelect').value==='local')updateTunnelOuterDefaults()};
$('#direction').onchange=(e:Event)=>{const client=(e.target as HTMLSelectElement).value==='direct';$('#backhaulFields [name="endpoint"]').value='0.0.0.0:18443';$('#backhaulFields [name="endpoint"]').previousElementSibling.textContent=panelText('panel.responderListenAddress');$('#nativeFields [name=role]').value=client?'client':'server'};
function updateBackhaulFields(){const carrier=$('#backhaulCarrier').value,tun=true,ipx=carrier==='tun'&&$('#backhaulEncap')?.value==='ipx',tls=['wss','wssmux','anytls'].includes(carrier),ws=['ws','wss','wsmux','wssmux','xwsmux'].includes(carrier),spoof=$('#backhaulSpoofEnabled')?.checked===true;$$('.bh-encap').forEach(x=>x.hidden=carrier!=='tun');$$('.bh-tun').forEach(x=>x.hidden=!tun||ipx);$$('.bh-ipx').forEach(x=>x.hidden=!ipx);$$('.bh-spoof-value,.bh-spoof-note').forEach(x=>x.hidden=!ipx||!spoof);$$('.bh-tun-name,.bh-mtu').forEach(x=>x.hidden=!tun);$$('.bh-listen').forEach(x=>x.hidden=ipx);$$('.bh-carrier').forEach(x=>x.hidden=tun);$$('.bh-tls').forEach(x=>x.hidden=!tls);$$('.bh-ws').forEach(x=>x.hidden=!ws);const auto=$('#auto_mtu');if(auto){auto.disabled=!tun||ipx;if(auto.disabled)auto.checked=false;auto.closest('.field')?.classList.toggle('disabled',auto.disabled)}$('#backhaulHint').textContent=ipx?panelText('panel.ipxUsesRawPacketsOnA'):tun?panelText('panel.thePanelAssignsInternalIpsAnd'):panelText('panel.forTransportCarriersEnterTheService')}let pangoModeCapabilities:Array<{id:string;transports:string[]}>=[];function updatePangoFields(){const type=$('#pangoType')?.value||'tun',transport=$('#pangoTransport')?.value||'tcp',isPango=$('#transport')?.value==='pango',opts=$$('#pangoTransport option'),tunOptions=pangoModeCapabilities.find((mode)=>mode.id==='tun')?.transports||['tcp','udp','ipx','dns','ssh','PGprotocol-NUM1','PGprotocol-NUM2','PGprotocol-NUM3'];for(const option of opts){const tun=tunOptions.includes(option.value);option.hidden=type==='tun'?!tun:tun;option.disabled=option.hidden}if($('#pangoTransport').selectedOptions[0]?.hidden){const first=pangoModeCapabilities.find((mode)=>mode.id===type)?.transports?.[0];if(first)$('#pangoTransport').value=first}const selected=$('#pangoTransport').value,dual=isPango&&type==='tun'&&['tcp','udp'].includes(selected);$$('.pango-tun').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='tun');$$('.pango-ipx').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='tun'||selected!=='ipx');$$('.pango-l4').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun');$$('.pango-global').forEach((el:HTMLElement)=>el.hidden=!isPango);const web=['ws','wss'].includes(selected),xhttp=['xhttp','xhttps'].includes(selected),tls=['tls','wss','xhttps'].includes(selected),reach=$('#pango_reach_mode'),spoof=reach?.value==='spoof'||reach?.value==='cdnspoof',cdn=reach?.value==='cdn'||reach?.value==='cdnspoof';$$('.pango-l4-web').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!web);$$('.pango-l4-xhttp').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!xhttp);$$('.pango-l4-tls').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!tls);$$('.pango-l4-cdn').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!cdn);$$('.pango-l4-spoof').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun'||!spoof);if(reach){for(const option of Array.from(reach.options as HTMLOptionsCollection) as HTMLOptionElement[]){const cdnAllowed=['ws','wss','xhttp','xhttps'].includes(selected),spoofAllowed=selected!=='tcpfwd'&&$('#direction').value==='direct',restricted=((option.value==='cdn'||option.value==='cdnspoof')&&!cdnAllowed)||((option.value==='spoof'||option.value==='cdnspoof')&&!spoofAllowed);option.hidden=restricted;option.disabled=restricted}if(reach.selectedOptions[0]?.disabled)reach.value='simple'}$$('.pango-tun-note').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='tun');$$('.pango-l4-note').forEach((el:HTMLElement)=>el.hidden=!isPango||type!=='no-tun');$$('.pango-port').forEach((el:HTMLElement)=>el.hidden=!isPango||dual);$$('.pango-dual').forEach((el:HTMLElement)=>el.hidden=!dual);$$('.pango-direction').forEach((el:HTMLElement)=>el.hidden=!dual);if(!dual&&$('#direction').value==='dualway')$('#direction').value='direct';$('#pangoFields').hidden=!isPango;}async function loadPangoCapabilities(){try{const caps=await api<{modes:Array<{id:string;transports:string[]}>;ipx_profiles:string[]}>('/api/v1/tunnels/pango-capabilities');pangoModeCapabilities=caps.modes||[];const select=$('#pangoTransport'),labels:Record<string,string>={tcp:'TCP',udp:'UDP',ipx:panelText('panel.rawIpx'),dns:'DNS mimicry',ssh:'SSH mimicry','PGprotocol-NUM1':'PGprotocol-NUM1','PGprotocol-NUM2':'PGprotocol-NUM2','PGprotocol-NUM3':'PGprotocol-NUM3',tcpfwd:'TCP Forward',tls:'TLS',ws:'WebSocket',wss:'WebSocket TLS',xhttp:'XHTTP',xhttps:'XHTTPS'};select.replaceChildren(...pangoModeCapabilities.flatMap((mode)=>mode.transports.map((value)=>{const option=document.createElement('option');option.value=value;option.textContent=labels[value]||value;return option})));const profile=$('#pango_ipx_profile');profile.replaceChildren(...(caps.ipx_profiles||[]).map((value)=>{const option=document.createElement('option');option.value=value;option.textContent=value.toUpperCase();return option}));updatePangoFields()}catch(error){console.warn('Could not load bundled Pango capabilities',error)}}
function updateBackpackFields(){
 const selected=$('#backpackMode').selectedOptions[0],
       isBackpack=$('#transport').value==='backpack',
       plain=isBackpack&&selected?.dataset.plain==='true',
       consent=$('#backpackPlainConsent');
 $('#backpackPlainField').hidden=!plain;
 consent.required=plain;
 const sniField=$('#backpackSniField'),sniInput=sniField.querySelector('input');
 const mode=selected?.value||'tcp';
 const sni=isBackpack&&['direct-sni','xhttp','vision'].includes(mode);
 const coverField=$('#backpackCoverField'),cover=$('#backpackCoverConsent'),vision=isBackpack&&mode==='vision';
 coverField.hidden=!vision;cover.required=vision;cover.disabled=!vision;
 if(!vision)cover.checked=false;
 $('#backpackHelpersNotice').hidden=!isBackpack||!['native','xhttp','vision'].includes(mode);
 for(const id of ['#backpackSourceAField','#backpackSourceBField']){
   const field=$(id),input=field.querySelector('input'),raw=isBackpack&&mode==='direct-spoof';
   field.hidden=!raw;input.required=raw;input.disabled=!raw;
 }
 const mtu=$('#backpackFields [name=backpack_mtu]');
 if(isBackpack&&mode==='udp'){
  mtu.max=1120;if(Number(mtu.value)>1120)mtu.value='1120';
 }else{if(Number(mtu.max)===1120&&mtu.value==='1120')mtu.value='1280';mtu.max=1400;}

 sniField.hidden=!sni;sniInput.required=sni;sniInput.disabled=!sni;

 if(!plain)consent.checked=false;
 const port=$('#backpackPortField');
 port.hidden=selected?.dataset.net==='none';
 const input=port.querySelector('input');
 input.disabled=!isBackpack||port.hidden;
 if(port.hidden)input.value='';
}
$('#backpackMode').onchange=()=>{$('#backpackPlainConsent').checked=false;updateBackpackFields()};
$('#pangoType').onchange=updatePangoFields;$('#pangoTransport').onchange=updatePangoFields;$('#pango_reach_mode').onchange=updatePangoFields;$('#direction').addEventListener('change',updatePangoFields);$('#backhaulCarrier').onchange=updateBackhaulFields;$('#backhaulEncap').onchange=updateBackhaulFields;$('#backhaulSpoofEnabled').onchange=updateBackhaulFields;
$('#nativeFields [name=encap]').onchange=()=>$('#transport').dispatchEvent(new Event('change'));$('#transport').addEventListener('change',(e:Event)=>{if((e.target as HTMLSelectElement).value!=='backhaul')$('#auto_mtu').disabled=false});$('#transport').onchange=(e:Event)=>{const kind=(e.target as HTMLSelectElement).value,native=!['backhaul','pango','backpack'].includes(kind),wireguardAuto=kind==='wireguard';$('#nativeFields [name=interface]').readOnly=Boolean(editingTunnel)||wireguardAuto;const wgPeerInterface=$('#nativeFields .native-extra[data-for=\"wireguard\"] input[name=peer_interface]');if(wgPeerInterface){wgPeerInterface.readOnly=Boolean(editingTunnel)||wireguardAuto;if(wireguardAuto)wgPeerInterface.placeholder=panelText('panel.randomInterfaceAssignedAfterCheckingBoth')}$('#direction').parentElement.hidden=kind==='wireguard';if(kind==='wireguard'&&$('#nativeFields [name=interface]').value==='tun1')$('#nativeFields [name=interface]').value='wg0';if(kind==='openvpn'&&$('#nativeFields [name=interface]').value==='tun1')$('#nativeFields [name=interface]').value='ovpn0';if(kind==='openconnect'&&$('#nativeFields [name=interface]').value==='tun1')$('#nativeFields [name=interface]').value='oc0';if(kind!=='openconnect'&&$('#nativeFields [name=interface]').value==='oc0')$('#nativeFields [name=interface]').value='tun1';if(kind!=='openvpn'&&$('#nativeFields [name=interface]').value==='ovpn0')$('#nativeFields [name=interface]').value='tun1';if(kind!=='wireguard'&&$('#nativeFields [name=interface]').value==='wg0')$('#nativeFields [name=interface]').value='tun1';$('#nativeFields').hidden=!native;$('#backhaulFields').hidden=kind!=='backhaul';$('#backpackFields').hidden=kind!=='backpack';updateBackpackFields();const autoField=$('#auto_mtu')?.closest('.field');if(autoField)autoField.hidden=kind==='backpack';$('#nativeFields').hidden=!native||kind==='pango';$('#pangoFields').hidden=kind!=='pango';updatePangoFields();const ident=$('#tunnelForm [name=id]');ident.maxLength=native?41:48;ident.pattern=native?'[a-z0-9][a-z0-9_-]{0,40}':'[a-z0-9][a-z0-9_-]{0,47}';$$('.native-extra').forEach((el:HTMLElement)=>{const show=(el.dataset.for||'').split(',').includes(kind);el.hidden=!show;el.querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select').forEach((x)=>x.required=show&&(['fou_port','vni','erspan_index','wg_port','openvpn_port','openconnect_port','encap'].includes(x.name)||(kind==='esp'&&['spi','peer_spi','enc_key','auth_key','peer_enc_key','peer_auth_key'].includes(x.name)))&&!(kind==='l2tpv3'&&$('#nativeFields [name=encap]').value==='ip'&&['udp_sport','udp_dport'].includes(x.name))&&!(['geneve','vxlan'].includes(kind)&&['vni','port'].includes(x.name)))});const autoVxlan=['geneve','vxlan'].includes(kind);for(const name of ['vni','port']){const input=$(`#nativeFields [name=${name}]`);if(input){input.readOnly=autoVxlan;input.placeholder=autoVxlan?panelText('panel.assignedAfterCheckingBothServers'):''}}const ipv6=['sit-fou','sit-isatap'].includes(kind),openconnect=kind==='openconnect',autoPair=['gre','ipip','gretap','gre-fou','ipip-fou','l2tpv3','ipsec-ikev2','ipsec-esp-udp','esp','geneve','vxlan','sit-isatap'].includes(kind),innerLocal=$('#nativeFields [name="inner_local"]'),innerPeer=$('#nativeFields [name="inner_peer"]');innerLocal.readOnly=autoPair;innerPeer.readOnly=autoPair;innerLocal.placeholder=autoPair?panelText('panel.generatedAfterCheckingBothServers'):ipv6?'2001:db8:1::1/64':openconnect?'10.250.0.2/30':'10.250.0.1/30';innerPeer.placeholder=autoPair?panelText('panel.generatedAfterCheckingBothServers'):ipv6?'2001:db8:1::2/64':openconnect?'10.250.0.1/30':'10.250.0.2/30';const dir=$('#direction').value;$('#nativeFields [name=role]').value=dir==='direct'?'client':'server';$('#formHint').textContent=['ipsec-ikev2','ipsec-esp-udp'].includes(kind)?panelText('panel.thePanelAssignsInternalIpsIke'):kind==='wireguard'?panelText('panel.thePanelGeneratesTheInterfaceAnd'):kind==='openvpn'?panelText('panel.thePanelGeneratesAndSecurelyTransfers'):kind==='sit-isatap'?panelText('panel.thePanelChoosesAnAvailablePrivate'):kind==='sit-fou'?panelText('panel.enterDistinctInternalIpv6AddressesWith'):kind==='openconnect'?panelText('panel.ocservOpenconnectUsesMutualCertificateAuthentication'):['geneve','vxlan'].includes(kind)?panelText('panel.thePanelChecksBothServersFor'):autoPair?panelText('panel.coreChecksAddressesAndRoutesOn'):kind==='erspan'?panelText('panel.erspanIsOneWaySpecifyThe'):kind==='l2tpv3'?panelText('panel.swapThePeerIdsAndUdp'):kind.endsWith('-fou')?panelText('panel.useTheSameFouPortAt'):panelText('panel.swapLocalAndPeerValuesAt')};
async function listEndpointTunnels(server:string):Promise<TunnelRecord[]>{if(server==='local'){const result=await api('/api/v1/tunnels') as {items?:TunnelRecord[]};return result.items||[]}const result=await api(`/api/v1/servers/${encodeURIComponent(server)}/tunnels`) as {items?:{items?:TunnelRecord[]}};return result.items?.items||[]}
$('#tunnelForm').onsubmit=async (e:SubmitEvent)=>{
 e.preventDefault();
 const f=new FormData(e.currentTarget as HTMLFormElement),editing=Boolean(editingTunnel),transport=String(editing?editingTunnel?.transport:f.get('transport')||'native'),native=transport!=='backhaul'&&transport!=='pango',direction=String(f.get('direction')||'direct') as TunnelDirection,serverA=String(editing?editingTunnel?.endpoints[0]:f.get('server_a')||''),serverB=String(editing?editingTunnel?.endpoints[1]:f.get('server_b')||''),id=String(editing?editingTunnel?.id:f.get('id')||''),submit=$('#submitTunnel');
 if(transport==='sit-fou'&&(!String(f.get('inner_local')||'').trim()||!String(f.get('inner_peer')||'').trim())){$('#tunnelError').textContent=panelText('panel.forSitFouEnterLocalAnd');return}
 if(serverA===serverB){$('#tunnelError').textContent=panelText('panel.chooseTwoDifferentServersForA');return}
 const hostA=tunnelEndpointHost(serverA),hostB=tunnelEndpointHost(serverB);
 if(!hostA||!hostB){$('#tunnelError').textContent=panelText('panel.enterAnIpAddressOrHostname2');return}
 let autoMtu=null;const mtuApplicable=native||(f.get('carrier')!=='tun'||f.get('encapsulation')!=='ipx'),autoMtuEnabled=!editing&&!['pango','backpack'].includes(transport)&&mtuApplicable&&f.get('auto_mtu')==='on';if(autoMtuEnabled){const status=$('#mtuStatus');submit.disabled=true;showTunnelProgress(panelText('panel.measuringPathMtuFromBothServers'));$('#tunnelError').textContent='';try{const measured=await api('/api/v1/tunnels/mtu-probe',{method:'POST',body:JSON.stringify({server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,transport})});autoMtu=Math.min(1400,Number(measured.mtu));status.textContent=panelText('panel.suggestedMtuPathsOverhead', { v0: autoMtu, v1: measured.path_mtu_a, v2: measured.path_mtu_b, v3: measured.overhead, v4: measured.method_a, v5: measured.method_b });$('#tunnelError').textContent=panelText('panel.measuredPathMtu', { value: autoMtu });hideTunnelProgress()}catch(error){hideTunnelProgress();$('#tunnelError').textContent=`${panelText('panel.mtuDetectionFailed')} `+errorMessage(error)+` ${panelText('panel.turnOffAutomaticCalculationToEnter')}`;submit.disabled=false;return}}
 if(transport==='backpack'){
  if(editing){$('#tunnelError').textContent=panelText('panel.backpackCreateOnly');return}
  submit.disabled=true;$('#tunnelError').textContent='';showTunnelProgress(panelText('panel.backpackCreating'));
  try{
   const request={id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,direction,
    backpack_carrier:String(f.get('backpack_carrier')||'tcp'),
    listen_port:Number(f.get('backpack_listen_port'))||null,mtu:Number(f.get('backpack_mtu'))||1280,
    allow_unencrypted:f.get('backpack_allow_unencrypted')==='on',sni_domain:String(f.get('backpack_sni_domain')||''),
    source_a:String(f.get('backpack_source_a')||''),source_b:String(f.get('backpack_source_b')||''),
    cover_authorized:f.get('backpack_cover_authorized')==='on'};
   await api('/api/v1/tunnels/backpack-pair',{method:'POST',body:JSON.stringify(request)});
   $('#tunnelError').className='notice';$('#tunnelError').textContent=panelText('panel.backpackCreatedUnverified');
   submit.textContent=panelText('panel.done');
   try{await refreshAll()}catch(error){console.warn(error)}
  }catch(error){$('#tunnelError').textContent=errorMessage(error);submit.disabled=false}
  finally{hideTunnelProgress()}
  return
 }
 if(transport==='pango'){
  const pangoType=String(f.get('pango_type')||'tun'),pangoTransport=String(f.get('pango_transport')||'tcp'),forwardPorts=String(f.get('pango_forward_ports')||'').split(',').map(x=>x.trim()).filter(Boolean);
  if(pangoType==='no-tun'&&!forwardPorts.length){$('#tunnelError').textContent=panelText('panel.enterTheServerSideForwardingPorts');return}
  const reachMode=String(f.get('pango_reach_mode')||'simple'),request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,direction,pango_type:pangoType,pango_transport:pangoTransport,listen_port:Number(f.get('pango_listen_port'))||null,peer_port:Number(f.get('pango_peer_port'))||null,listen_port_a:Number(f.get('pango_listen_a'))||null,listen_port_b:Number(f.get('pango_listen_b'))||null,pool:Number(f.get('pango_pool'))||2,tun_mtu:Number(f.get('pango_mtu'))||1400,ipx_profile:String(f.get('pango_ipx_profile')||'icmp'),outer_interface:String(f.get('pango_outer_interface')||''),algorithm:String(f.get('pango_algorithm')||'aes-256-gcm'),license_key:String(f.get('pango_license_key')||''),license_server:String(f.get('pango_license_server'))==='b'?serverB:serverA,forward_ports:forwardPorts,l4_direction:direction,l4_header:String(f.get('pango_l4_header')||''),ws_path:String(f.get('pango_ws_path')||'/ws'),xhttp_path:String(f.get('pango_xhttp_path')||'/xhttp'),sni:String(f.get('pango_sni')||''),tls_fingerprint:String(f.get('pango_tls_fingerprint')||'chrome'),reach_mode:reachMode,cdn_domain:String(f.get('pango_cdn_domain')||''),edge_ip:String(f.get('pango_edge_ip')||''),xhttp_cdn:f.get('pango_xhttp_cdn')==='on',sni_spoof_names:String(f.get('pango_sni_spoof_names')||''),sni_spoof_ttl:Number(f.get('pango_sni_spoof_ttl'))||0,sni_spoof_strict:f.get('pango_sni_spoof_strict')==='on',auto_tuning:f.get('pango_auto_tuning')==='on',tuning_profile:String(f.get('pango_tuning_profile')||'balance'),workers:Number(f.get('pango_workers'))||0,stream_window:Number(f.get('pango_stream_window'))||0};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?panelText('panel.updatingBothPangoEndpoints'):panelText('panel.allocatingResourcesAndCreatingBothPango'));
  try{const result=await api('/api/v1/tunnels/pango-pair',{method:'POST',body:JSON.stringify(request)});const allocatedPorts=Object.entries(result.configs||{}).map(([sid,cfg]:[string,any])=>cfg.listen_port?`${sid}:${cfg.listen_port}`:'').filter(Boolean).join(`${panelText('panel.listSeparator')} `);let speedNotice='';if(pangoType==='tun'&&pangoTransport!=='ipx'){showTunnelProgress(panelText('panel.pangoTunnelCreatedTestingInternalIps'));try{speedNotice=speedtestNotice(await runTunnelSpeedtest(id,serverA,serverB))}catch(error){speedNotice=` ${panelText('panel.speedTestSkipped2')} `+errorMessage(error)}}hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(pangoType==='tun'?panelText('panel.pangoCreatedInterfaceAndInternalIp', { v0: pangoTransport, v1: result.configs?.[serverA]?.tun_name||panelText('panel.automatic'), v2: allocatedPorts||panelText('panel.automatic') }):panelText('panel.pangoNoTunCreatedThisMode'))+speedNotice;await refreshAll();submit.disabled=true;submit.textContent=panelText('panel.done')}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 if(transport==='openconnect'){
  const request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,inner_local:f.get('inner_local'),inner_peer:f.get('inner_peer'),interface:f.get('interface')||'oc0',peer_interface:f.get('peer_interface')||'oc1',port:Number(f.get('openconnect_port'))||443,mtu:autoMtu||Number(f.get('mtu'))||1350,direction};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?panelText('panel.updatingOpenconnectOnBothServers'):panelText('panel.settingUpOpenconnectOnBothServers'));
  try{const result=await api('/api/v1/tunnels/openconnect-pair',{method:'POST',body:JSON.stringify(request)});hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=editing?panelText('panel.openconnectUpdated'):panelText('panel.openconnectCreatedPoolOpenTcpAnd', { v0: result.pool, v1: result.tcp_udp_port });await refreshAll();submit.disabled=true;submit.textContent=panelText('panel.done')}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 if(transport==='openvpn'){
  const request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,inner_local:f.get('inner_local'),inner_peer:f.get('inner_peer'),interface:f.get('interface')||'ovpn0',peer_interface:f.get('peer_interface')||'ovpn1',port:Number(f.get('openvpn_port'))||1194,mtu:autoMtu||Number(f.get('mtu'))||1400,direction};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?panelText('panel.updatingOpenvpnOnBothServers'):panelText('panel.generatingCertificatesAndStartingOpenvpn'));
  try{const result=await api('/api/v1/tunnels/openvpn-pair',{method:'POST',body:JSON.stringify(request)});showTunnelProgress(panelText('panel.tunnelReadyTestingSpeedInBoth'));const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(editing?panelText('panel.openvpnUpdated'):panelText('panel.openvpnCreatedOpenUdpPortOn', { value: result.udp_port }))+speedtestNotice(speed);await refreshAll();submit.disabled=true;submit.textContent=panelText('panel.done')}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 if(transport==='wireguard'){
  const request={action:editing?'update':'create',id,server_a:serverA,server_b:serverB,host_a:hostA,host_b:hostB,inner_local:f.get('inner_local'),inner_peer:f.get('inner_peer'),interface:f.get('interface')||'wg0',peer_interface:f.get('peer_interface')||'wg1',port:Number(f.get('wg_port'))||51820,keepalive:Number(f.get('keepalive'))||0,mtu:autoMtu||Number(f.get('mtu'))||1400,direction};
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?panelText('panel.updatingWireguardOnBothServers'):panelText('panel.generatingKeysAndStartingWireguard'));
  try{const result=await api('/api/v1/tunnels/wireguard-pair',{method:'POST',body:JSON.stringify(request)});showTunnelProgress(panelText('panel.tunnelReadyTestingSpeedInBoth'));const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(editing?panelText('panel.bothWireguardPeersUpdated'):panelText('panel.wireguardCreatedOpenUdpPortOn', { value: result.udp_port }))+speedtestNotice(speed);await refreshAll();submit.disabled=true;submit.textContent=panelText('panel.done')}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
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
  if(encapsulation==='ipx'&&f.get('spoof_enabled')==='on'){const spoofA=String(f.get('spoof_source_a')||'').trim(),spoofB=String(f.get('spoof_source_b')||'').trim();if(!spoofA&&!spoofB){$('#tunnelError').textContent=panelText('panel.enterASpoofedIpForServer');return}if(spoofA)a.spoof_source=spoofA;if(spoofB)a.expected_peer_source=spoofB}
  a.tun_mtu=Number(f.get('tun_mtu'))|| (secretKind==='psk'?1320:1400);
  a.accept_udp=selectedCarrier==='tcp'&&f.get('accept_udp')==='on';a.proxy_protocol=!['tun','ws'].includes(selectedCarrier)&&f.get('proxy_protocol')==='on';
  if(editing){a.secret_managed=editingTunnel?.configs[0].secret_managed===true;a.secret_file=editingTunnel?.configs[0].secret_file||`/etc/backhaul/secrets/${id}.${secretKind}`}
  else if(f.get('secret_file')){a.secret_file=String(f.get('secret_file')).trim();a.secret_managed=false}
  else{const bytes=new Uint8Array(32);window.crypto.getRandomValues(bytes);a.secret_file=`/etc/backhaul/secrets/${id}.${secretKind}`;a.secret_managed=true;sharedSecret=secretKind==='psk'?btoa(String.fromCharCode(...bytes)):[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('')}
  const listen=String(f.get('endpoint')||'0.0.0.0:18443'),port=listen.slice(listen.lastIndexOf(':')+1);
  if(selectedCarrier!=='tun'&&(!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535)){if(direction==='reverse'){ $('#tunnelError').textContent=panelText('panel.listeningPortMustBeBetween1');return}}

  if(carrier==='tun'&&encapsulation==='ipx'&&(!validIPv4(a.local_ip)||!validIPv4(a.peer_ip))){ $('#tunnelError').textContent=panelText('panel.enterPlainExternalIpv4AddressesFor');return }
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
  $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?panelText('panel.checkingBothServersAndAllocatingA'):panelText('panel.checkingBothServersAndAllocatingA2'));
  try{const result=await api('/api/v1/tunnels/native-pair',{method:'POST',body:JSON.stringify(request)});showTunnelProgress(panelText('panel.tunnelReadyTestingSpeedInBoth'));const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();const udpNotice=transport==='l2tpv3'&&result.udp_ports?.length?` ${panelText('panel.openUdpPortsOnBothFirewalls', { value: result.udp_ports.join(` ${panelText('panel.and')} `) })}`:['gre-fou','ipip-fou','sit-fou'].includes(transport)&&result.fou_port?` ${panelText('panel.openFouUdpPortOnBoth', { value: result.fou_port })}`:'';$('#tunnelError').className='notice';$('#tunnelError').textContent=panelText('panel.interfaceInternalIpsBothEndpointsChecked', { v0: editing?panelText('panel.tunnelUpdated'):panelText('panel.tunnelCreated'), v1: result.interface||'—', v2: result.inner_local||'—', v3: result.inner_peer||'—', v4: ['vxlan','geneve'].includes(transport)?` ${panelText('panel.vniOpenUdpPortOnBoth', { v0: result.vni, v1: result.port })}`:'', v5: udpNotice, v6: speedtestNotice(speed) });await refreshAll();submit.disabled=true;submit.textContent=panelText('panel.done')}catch(error){hideTunnelProgress();if(editing)await refreshAll();$('#tunnelError').textContent=errorMessage(error)+pendingFailureNotice(id);submit.disabled=false}return;
 }
 const rows=[{server:serverA,data:a},{server:serverB,data:b}],ordered=rows.sort((x,y)=>(x.data.mode==='server'?-1:1)-(y.data.mode==='server'?-1:1));
 $('#tunnelError').textContent='';submit.disabled=true;showTunnelProgress(editing?panelText('panel.cleaningUpBothEndpointsAndRebuilding'):panelText('panel.creatingBothEndpointsServiceChecksMay'));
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
   if(occupied.length)throw Error(panelText('panel.idAlreadyExistsOnCheckOr', { v0: id, v1: occupied.join(` ${panelText('panel.and')} `) }));
   if(!native&&a.secret_managed){for(const server of [serverA,serverB]){await api(secretUrl(server),{method:'POST',body:JSON.stringify({id,action:'create',kind:a.encapsulation==='ipx'?'psk':'token',value:sharedSecret})});createdSecrets.push({server,kind:a.carrier==='tun'&&a.encapsulation==='ipx'?'psk':'token'})}}
   attempted.push(serverA,serverB);
   const result=await api('/api/v1/tunnels/backhaul-pair',{method:'POST',body:JSON.stringify({id,servers:[serverA,serverB],configs:{[serverA]:a,[serverB]:b}})});Object.assign(a,result.configs[serverA]);Object.assign(b,result.configs[serverB]);created.push(serverA,serverB);
  }catch(error){
   // A remote request may time out or return a startup warning after the tunnel
   // was already installed. Reconcile both endpoints before rolling anything back.
   showTunnelProgress(panelText('panel.aRequestFailedCheckingTheActual'));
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
    hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=panelText('panel.tunnelIsRegisteredAndActiveOn', { value: id });
    submit.disabled=true;submit.textContent=panelText('panel.created');await refreshAll();return;
   }
   const cleanupTargets=[...new Set([...created,...observed.map(item=>item.server_id)])];
   const rollback=await Promise.allSettled(cleanupTargets.map(server=>api(endpointUrl(server,transport,id,'delete'),{method:'POST',body:'{}'}))),secretsRollback=await Promise.allSettled(createdSecrets.map(({server,kind})=>api(secretUrl(server),{method:'POST',body:JSON.stringify({id,action:'delete',kind})}))),failed=rollback.some(x=>x.status==='rejected')||secretsRollback.some(x=>x.status==='rejected');
   const cleanupMessage=!attempted.length?` ${panelText('panel.noChangesMadeToTheServers')} `:bothPresent?` ${panelText('panel.bothEndpointsWereRegisteredButAt')} `:' · ';
   hideTunnelProgress();$('#tunnelError').textContent=errorMessage(error)+cleanupMessage+(failed?panelText('panel.cleanupIncompleteCheckBothServers'):panelText('panel.registeredEndpointsCleanedUp'));submit.disabled=false;await refreshAll();return;
  }
 }
 showTunnelProgress(panelText('panel.tunnelReadyTestingSpeedInBoth'));const speed=await runTunnelSpeedtest(id,serverA,serverB);hideTunnelProgress();$('#tunnelError').className='notice';$('#tunnelError').textContent=(editing?panelText('panel.tunnelSettingsSavedOnBothServers'):panelText('panel.tunnelCreatedAndStartedOnBoth', { value: id }))+speedtestNotice(speed);submit.disabled=true;submit.textContent=panelText('panel.done');await refreshAll();
};
const { loadAccounts } = createAccountsFeature(api,state);
showLogin();
void loadPanelVersion();
// Preserve protected deep links until the session role is known.
const hash=location.hash.slice(1);
api('/api/v1/auth/session').then(async d=>{
 if(!d.ok)return;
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
// Repaint cached UI data in the new locale without resetting filters or fetching again.
document.addEventListener('avatun:localechange',()=>{
 if(!panelVisible())return;
 localizeGithubStatus();
 const shown=routedMeshPresentation,output=$('#meshRoutedPlanResult');
 if(state.page==='mesh'&&shown&&output?.firstChild===shown.node&&!state.routedMeshBusy&&!meshMaintenance.isBuilding()&&!meshMaintenance.isDeleting()){
  renderRoutedMeshStatus(shown.status,shown.cached,true);
 }else if(state.page!=='accounts')renderPageVisuals();
});
let lastAutoRefresh=performance.now();
document.addEventListener('visibilitychange',()=>{
 if(!panelVisible()){stopForwardLoad();stopLiveEvents();return}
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
