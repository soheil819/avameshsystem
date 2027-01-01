import { panelLocale, panelText, setPanelText } from '../shared/language/panel';
import { readNetworkVisual, renderNetworkVisual } from './assistant-network-visual';
import { wantsNetworkVisual } from './assistant-visual-intent';

type Settings = {configured:boolean;model:string;base_url:string;api_mode:string};
type Turn = {role:'user'|'assistant';content:string};
type TranscriptTurn = Turn | {role:'panel';content:string};
type Proposal = {id:string;operation:string;parameters:Record<string,unknown>;expires_at:number};
type HistoryItem = {created:number;message:string;reply:string};
type SavedHistory = {entries:HistoryItem[];before:number|null;settings?:Settings};
type Page = 'settings'|'assistant'|null;

export function createPanelAssistant(view:()=>Page) {
  const part=<T extends HTMLElement=HTMLElement>(name:string)=>document.querySelector<T>('[data-assist="'+name+'"]')!;
  const key=part<HTMLInputElement>('key'), model=part<HTMLInputElement>('model');
  const base=part<HTMLInputElement>('base-url'), mode=part<HTMLSelectElement>('api-mode');
  const modelList=part<HTMLSelectElement>('model-list'), catalog=part('model-catalog'), modelStatus=part('model-status');
  const message=part<HTMLTextAreaElement>('message'), transcript=part('transcript');
  const settingsStatus=part('settings-status'), chatStatus=part('chat-status');
  const preview=part('preview'), details=part('details');
  const older=part<HTMLButtonElement>('older-history');
  const visual=part<HTMLButtonElement>('network-visual');
  let historyBefore:number|null=null;
  const controls=(where:HTMLElement,locked:boolean)=>where.querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('button,input,select,textarea')
    .forEach(el=>{el.disabled=locked;});
  let active:Page=null, generation=0, busy=false, configured=false, settingsReady=false, history:Turn[]=[], pending:Proposal|null=null, request:AbortController|null=null;
  let lastPanelResult='';
  const resultQuery=/^(?:شد|انجام شد|اعمال شد|نتیجه(?: چی شد)?|چی شد|بازسازی شد|حذف شد|ثبت شد|did it work|did it complete)[\s؟?!\u200e\u200f.]*$/iu;
  let savedBase='', discoveryGeneration=0, discoveryTimer:number|undefined, discoveryRequest:AbortController|null=null;
  const secret=/(?:\bgsk_[a-z0-9_-]+|\bsk-[a-z0-9_-]{8,}|\bava_ai_[a-z0-9._-]+|\b(?:vless|vmess|trojan|ss|ssr):\/\/|\bBearer\s+\S+)/i;
  const tunnelErrors:Record<string,string>=Object.assign(Object.create(null),{
    proposal_not_found:panelText('panel.thisPreviewHasExpiredIfYou'),
    execution_busy:panelText('panel.anotherOperationIsRunningThisConfirmation'),
    assistant_settings_changed:panelText('panel.assistantSettingsChangedNothingRanRequest'),
    assistant_inventory_changed:panelText('panel.theNodeListChangedNothingRan'),
    inventory_changed:panelText('panel.theNodeListChangedNothingRan'),
    tunnel_preview_changed:panelText('panel.invalidPreviewNothingRanRequestA'),
    protected_tunnel:panelText('panel.theAssistantCanTDeleteOr'),
    tunnel_pair_not_verified:panelText('panel.couldnTVerifyTheLiveSettings'),
    tunnel_endpoints_do_not_match:panelText('panel.couldnTVerifyThatTheseEndpoints'),
    native_tunnel_pair_required:panelText('panel.thisOperationCurrentlySupportsOnlyNative'),
    tunnel_update_pending:panelText('panel.thisTunnelHasPendingChangesCheck'),
    tunnel_used_by_mesh:panelText('panel.meshDependsOnThisTunnelYou'),
    tunnel_used_by_forward:panelText('panel.portForwardingDependsOnThisTunnel'),
    mesh_dependency_not_verified:panelText('panel.couldnTVerifyMeshDependenciesNothing'),
    tunnel_changed_since_preview:panelText('panel.tunnelSettingsChangedSinceThePreview'),
    tunnel_change_busy:panelText('panel.anotherNetworkOperationIsRunningTry'),
  });
  async function api<T>(path:string, signal:AbortSignal, body?:unknown):Promise<T>{
    const options:RequestInit={credentials:'same-origin',cache:'no-store',signal};
    if(body!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const res=await fetch('/api/v1/admin/assistant/'+path,options);
    if(!res.ok){
      const error=await res.json().catch(()=>({})) as {error?:unknown};
      const known=['provider_key_or_access','provider_endpoint_or_model','provider_incomplete_response','provider_refused','sensitive_chat_content','provider_new_key_required','invalid_provider_base_url','public_outbound_target_required','outbound_dns_unavailable'];
      throw new Error(typeof error.error==='string'&&(known.includes(error.error)||Object.prototype.hasOwnProperty.call(tunnelErrors,error.error))?error.error:String(res.status));
    }
    return await res.json() as T;
  }
  function appendInline(where:HTMLElement, line:string) {
    // A limited text-only format; model output never goes through innerHTML.
    const fragments=line.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g);
    fragments.forEach((value,i)=>{
      if(!value)return;
      if(i%2===0){where.append(document.createTextNode(value));return;}
      const isCode=value.startsWith('`'), inline=document.createElement(isCode?'code':'strong');
      inline.dir='auto';inline.textContent=isCode?value.slice(1,-1):value.slice(2,-2);where.append(inline);
    });
  }
  function formatReply(host:HTMLElement,value:string) {
    let list:HTMLOListElement|HTMLUListElement|null=null, lines:string[]=[];
    const flush=()=>{if(!lines.length)return;const paragraph=document.createElement('p');paragraph.dir='auto';
      appendInline(paragraph,lines.join('\n'));host.append(paragraph);lines=[];};
    for(const line of value.split(/\r?\n/)){
      if(!line.trim()){flush();list=null;continue;}
      const bullet=line.match(/^\s*(?:[-–—•*]|(\d{1,3})[.)])\s+(.+)$/);
      if(bullet){
        flush();
        const kind=bullet[1]?'ol':'ul';
        if(!list||list.localName!==kind){
          list=document.createElement(kind);list.dir='auto';
          if(bullet[1]&&list instanceof HTMLOListElement)list.start=Number(bullet[1]);
          host.append(list);
        }
        const item=document.createElement('li');item.dir='auto';appendInline(item,bullet[2]);list.append(item);continue;
      }
      list=null;
      const title=line.match(/^\s*#{1,4}\s+(.+)$/);
      if(title){flush();const heading=document.createElement('p');heading.dir='auto';heading.className='assistant-subhead';
        appendInline(heading,title[1]);host.append(heading);continue;}
      lines.push(line);
    }
    flush();
  }
  function messageNode(turn:TranscriptTurn):HTMLLIElement {
    const li=document.createElement('li'), label=document.createElement('strong'), content=document.createElement('div');
    li.dataset.role=turn.role;label.className='assistant-who';label.textContent=turn.role==='user'?panelText('panel.you'):turn.role==='panel'?panelText('panel.panelResult'):panelText('panel.assistant');
    content.className='assistant-body';
    if(turn.role==='assistant')formatReply(content,turn.content);
    else{const paragraph=document.createElement('p');paragraph.dir='auto';paragraph.textContent=turn.content;content.append(paragraph);}
    li.append(label,content);return li;
  }
  function display(turn:TranscriptTurn) {
    const li=messageNode(turn);transcript.append(li);
    if(turn.role==='assistant'&&li.offsetHeight>transcript.clientHeight*.92){
      const offset=li.getBoundingClientRect().top-transcript.getBoundingClientRect().top+transcript.scrollTop;
      transcript.scrollTop=Math.max(0,offset-8);
    }else transcript.scrollTop=transcript.scrollHeight;
  }
  function clearDiscovery(){
    discoveryGeneration++;discoveryRequest?.abort();discoveryRequest=null;
    if(discoveryTimer!==undefined){clearTimeout(discoveryTimer);discoveryTimer=undefined;}
    modelList.replaceChildren();catalog.hidden=true;modelStatus.textContent='';
  }
  function canDiscover(){
    const address=base.value.trim(), value=key.value.trim();
    return active==='settings'&&active===view()&&settingsReady&&location.protocol==='https:'
      &&address.startsWith('https://')&&base.validity.valid&&(value.length>=8||(!value&&configured&&address===savedBase));
  }
  async function loadModels(){
    if(!canDiscover()||busy)return;
    const generation=discoveryGeneration, controller=new AbortController();
    discoveryRequest=controller;
    const isCurrent=()=>generation===discoveryGeneration&&active==='settings'&&active===view();
    const address=base.value.trim(), api_key=key.value.trim();
    modelStatus.textContent=panelText('panel.loadingModels');update();
    try {
      const result=await api<{models:string[];truncated:boolean}>('models',controller.signal,
        {base_url:address,...(api_key?{api_key}:{})});
      if(!isCurrent())return;
      if(!result.models.length){
        modelStatus.textContent=panelText('panel.theServiceReturnedNoModelsEnter');return;
      }
      const hint=new Option('', '');hint.disabled=true;
      setPanelText(hint, () => panelText('panel.selectAModel'));
      modelList.replaceChildren(hint,...result.models.map(id=>new Option(id,id)));
      modelList.value=result.models.includes(model.value)?model.value:'';
      catalog.hidden=false;
      setPanelText(modelStatus, () => result.truncated
        ?panelText('panel.onlySomeModelsAreShownEnter')
        :panelText('panel.modelsCount', { count: result.models.length.toLocaleString(panelLocale()) }));
    }catch(error){
      if(!isCurrent())return;
      const code=error instanceof Error?error.message:'';
      modelStatus.textContent=code==='provider_key_or_access'
        ?panelText('panel.theServiceRejectedTheKeyFor')
        :code==='429'?panelText('panel.serviceRateLimitReachedRefreshLater')
        :code==='invalid_provider_base_url'||code==='public_outbound_target_required'
          ?panelText('panel.enterAPublicHttpsUrlEnding')
          :panelText('panel.couldnTLoadTheModelList');
    }finally{if(isCurrent()){discoveryRequest=null;update();}}
  }
  function queueModels(){
    clearDiscovery();
    if(canDiscover())discoveryTimer=window.setTimeout(()=>{discoveryTimer=undefined;void loadModels();},350);
    update();
  }
  function clear(){
    generation++;request?.abort();request=null;busy=false;configured=false;settingsReady=false;pending=null;history=[];lastPanelResult='';
    clearDiscovery();savedBase='';
    key.value=message.value='';details.textContent='';preview.hidden=true;
    historyBefore=null;older.hidden=true;transcript.replaceChildren();model.value=base.value='';mode.value='chat_completions';settingsStatus.textContent=chatStatus.textContent='';
    controls(part('settings-form'),true);controls(part('chat-form'),true);controls(preview,true);
    active=null;
  }
  function update() {
    controls(part('settings-form'),busy||!settingsReady);
    part<HTMLButtonElement>('test').disabled=busy||!configured;
    part<HTMLButtonElement>('clear').disabled=busy||!configured;
    part<HTMLButtonElement>('reload-models').disabled=busy||!!discoveryRequest||!canDiscover();
    controls(part('chat-form'),busy||!configured||!!pending);
    controls(preview,busy||!pending);
    older.disabled=busy||!!pending;
    if(visual)visual.disabled=busy||!!pending||active!=='assistant'||location.protocol!=='https:';
    part('setup-link').hidden=configured;
  }
  function current(turn:number){return generation===turn&&active===view()&&location.protocol==='https:';}
  async function run<T>(path:string,body:unknown,status:HTMLElement,done:(result:T)=>void,failed?:(code:string)=>void){
    if(busy||!active||active!==view()||location.protocol!=='https:')return;
    const turn=generation, controller=new AbortController();request=controller;
    busy=true;status.textContent=panelText('panel.working2');update();
    try {
      const result=await api<T>(path,controller.signal,body);
      if(!current(turn))return;
      status.textContent='';done(result);
    } catch (error) {
      if(!current(turn))return;
      const code=error instanceof Error?error.message:'';
      status.textContent=tunnelErrors[code]||(code==='provider_key_or_access'?panelText('panel.checkTheApiKeyAndModel')
        :code==='provider_endpoint_or_model'?panelText('panel.thisModelOrApiTypeIs')
        :code==='provider_new_key_required'?panelText('panel.enterTheProviderSKeyFor')
        :code==='invalid_provider_base_url'||code==='public_outbound_target_required'?panelText('panel.enterAPublicHttpsUrlEnding2')
        :code==='outbound_dns_unavailable'?panelText('panel.thePanelServerCouldnTResolve')
        :code==='provider_incomplete_response'?panelText('panel.theModelResponseWasIncompleteTry')
        :code==='provider_refused'?panelText('panel.theModelDidnTRespondNothing')
        :code==='sensitive_chat_content'?panelText('panel.keepKeysPasswordsPrivateAddressesAnd')
        :code==='429'?panelText('panel.serviceQuotaOrRateLimitReached')
        :code==='403'?panelText('panel.invalidAdministratorAccessOrHttpsSession')
        :code==='409'?panelText('panel.theStateChangedOrTheRequest')
        :panelText('panel.requestFailedCheckYourConnectionAnd'));
      failed?.(code);
    } finally {if(current(turn)){request=null;busy=false;update();}}
  }
  function settings(value:Settings){
    settingsReady=true;configured=value.configured===true;
    model.value=value.model;base.value=value.base_url;mode.value=value.api_mode;
    savedBase=value.base_url;
    if(active==='settings')queueModels();
    setPanelText(settingsStatus, () => configured?panelText('panel.connectionSavedTheKeyWonT'):panelText('panel.modelConnectionNotYetConfigured'));
    if(!configured)chatStatus.textContent=panelText('panel.configureAModelInSettingsBefore');
  }
  function showHistory(saved:SavedHistory,prepend=false){
    const previousHeight=transcript.scrollHeight, previousTop=transcript.scrollTop;
    const batch=document.createDocumentFragment();
    for(const entry of saved.entries){
      const recorded=Number.isFinite(entry.created)?new Date(entry.created*1000):null;
      const user=messageNode({role:'user',content:entry.message});
      if(recorded&&Number.isFinite(+recorded)){
        const time=document.createElement('time');
        time.dateTime=recorded.toISOString();
        time.className='assistant-history-time';
        time.textContent=recorded.toLocaleString(panelLocale());
        user.insertBefore(time,user.lastChild);
      }
      batch.append(user,messageNode({role:'assistant',content:entry.reply}));
    }
    if(prepend)transcript.prepend(batch);else transcript.append(batch);
    transcript.scrollTop=prepend?previousTop+transcript.scrollHeight-previousHeight:transcript.scrollHeight;
    historyBefore=saved.before;older.hidden=historyBefore===null;
    // Previously saved text is displayed only; never send it to the provider.
  }
  older.onclick=()=>{
    if(historyBefore===null||pending)return;
    void run<SavedHistory>('history',{before:historyBefore},chatStatus,result=>showHistory(result,true));
  };
  function onPage(){
    const next=view();
    if(next===active)return;
    clear();active=next;if(!active)return;
    if(location.protocol!=='https:'){
      (active==='settings'?settingsStatus:chatStatus).textContent=panelText('panel.theAssistantRequiresHttps');return;
    }
    if(active==='settings'){
      void run<Settings>('settings',undefined,settingsStatus,settings);
    }else{
      void run<SavedHistory>('history',undefined,chatStatus,result=>{
        if(result.settings)settings(result.settings);
        showHistory(result);
      },()=>{
        // Preserve conversational availability if saved messages cannot be read.
        queueMicrotask(()=>{if(active==='assistant'&&view()==='assistant')
          void run<Settings>('settings',undefined,chatStatus,result=>{
            settings(result);
            if(configured)chatStatus.textContent=panelText('panel.couldnTLoadHistoryYouCan');
          });
        });
      });
    }
  }
  function saveSettings(body:object, label:string){
    void run<Settings>('settings',body,settingsStatus,result=>{
      settings(result);settingsStatus.textContent=label;
    });
  }
  part<HTMLFormElement>('settings-form').onsubmit=event=>{
    event.preventDefault();
    clearDiscovery();
    const api_key=key.value.trim();key.value='';
    saveSettings({action:'save',model:model.value.trim(),base_url:base.value.trim(),api_mode:mode.value,...(api_key?{api_key}:{})},panelText('panel.settingsSaved'));
  };
  base.addEventListener('input',()=>{
    // A draft key typed for another address must not follow URL edits.
    key.value='';queueModels();
  });
  key.addEventListener('input',event=>{
    if((event as InputEvent).inputType==='insertFromPaste'||!event.isTrusted){queueModels();return;}
    clearDiscovery();update();
  });
  key.addEventListener('change',()=>{if(!discoveryRequest)queueModels();});
  part<HTMLButtonElement>('reload-models').onclick=()=>{clearDiscovery();void loadModels();};
  modelList.onchange=()=>{if(modelList.value)model.value=modelList.value;};
  model.oninput=()=>{modelList.value=Array.from(modelList.options).some(option=>option.value===model.value)?model.value:'';};
  part<HTMLButtonElement>('test').onclick=()=>void run<{ok:boolean}>('test',{},settingsStatus,result=>{
    settingsStatus.textContent=result.ok?panelText('panel.connectedToTheModelService'):panelText('panel.connectionUnverified');
  });
  part<HTMLButtonElement>('clear').onclick=()=>{
    if(!confirm(panelText('panel.removeTheSavedModelServiceKey')))return;
    clearDiscovery();key.value='';saveSettings({action:'clear'},panelText('panel.savedKeyRemoved'));
  };
  async function showNetworkVisual(prompt?: string) {
    if (busy || pending || active !== "assistant" || view() !== "assistant" || location.protocol !== "https:") return;
    const turn = generation, controller = new AbortController();
    request = controller;
    const timeout = window.setTimeout(() => controller.abort(), 9e3);
    busy = true;
    chatStatus.textContent = panelText('panel.gettingStatusFromThePanel');
    update();
    try {
      const data = await readNetworkVisual(controller.signal);
      if (!current(turn)) return;
      if (prompt) display({ role: "user", content: prompt });
      const row = messageNode({ role: "panel", content: "" });
      row.querySelector(".assistant-body")?.replaceChildren(renderNetworkVisual(data));
      transcript.append(row);
      transcript.scrollTop = transcript.scrollHeight;
      chatStatus.textContent = "";
    } catch {
      if (current(turn)) chatStatus.textContent = panelText('panel.couldnTGetNetworkStatusFrom');
    } finally {
      clearTimeout(timeout);
      if (current(turn)) {
        request = null;
        busy = false;
        update();
      }
    }
  }
  if (visual) visual.onclick = () => void showNetworkVisual();
  part<HTMLFormElement>('chat-form').onsubmit=event=>{
    event.preventDefault();
    if(!configured||pending||busy||active!=='assistant')return;
    const content=message.value.trim();if(!content)return;
    const links=[...content.matchAll(/(?:vless|vmess|trojan):\/\/[^\s]+/gi)];
    if(links.length){
      const link=links[0][0], target=content.replace(link,'').trim()
        .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim();
      if(links.length!==1||! /^(?:روی\s+)?(?:core|local|کور|سرور\s+مرکزی)(?:\s+(?:ست|ثبت|اضافه)\s+کن)?[.!؟]?$/i.test(target)){
        chatStatus.textContent=panelText('panel.forPrivateRegistrationIncludeOneLink');return;
      }
      const id='outbound-'+crypto.randomUUID().slice(0,8);
      message.value='';
      void run<{proposal:Proposal}>('outbound',{id,link,server_id:'local'},chatStatus,result=>showProposal(result.proposal));
      return;
    }
    if(content.length>1600){chatStatus.textContent=panelText('panel.messagesCanContainUpTo1');return;}
    if(secret.test(content)){chatStatus.textContent=panelText('panel.keepKeysTokensAndConnectionLinks');return;}
    if(wantsNetworkVisual(content)){
      message.value='';
      void showNetworkVisual(content);
      return;
    }
    if(lastPanelResult&&resultQuery.test(content)){
      message.value='';chatStatus.textContent='';
      display({role:'user',content});display({role:'panel',content:lastPanelResult});
      return;
    }
    message.value='';
    void run<{reply:string;proposal?:Proposal;history_saved?:boolean}>('chat',{message:content,history},chatStatus,result=>{
      const response=[{role:'user',content},{role:'assistant',content:result.reply}] as const;
      response.forEach(display);
      history=[...history,...response].slice(-8).map(turn=>({...turn,content:turn.content.slice(0,1200)}));
      if(result.proposal)showProposal(result.proposal);
      if(result.history_saved===false)chatStatus.textContent=panelText('panel.replyReceivedButCouldnTBe');
    },()=>{message.value=content;});
  };
  function showProposal(proposal:Proposal) {
    lastPanelResult='';pending=proposal;preview.hidden=false;
    const isDelete=proposal.operation==='tunnel.delete', isRebuild=proposal.operation==='tunnel.rebuild';
    part('preview-title').textContent=isDelete?panelText('panel.deleteBothTunnelEndpoints'):isRebuild?panelText('panel.rebuildTheTunnelWithItsCurrent'):panelText('panel.proposedChange');
    part('preview-warning').textContent=isDelete?panelText('panel.deletionIsPermanentConfirmingWonT'):
      isRebuild?panelText('panel.bothEndsWillBeRebuiltFrom'):
      panelText('panel.reviewTheDetailsSelectConfirmAnd');
    part('apply').textContent=isDelete?panelText('panel.confirmDeletion'):isRebuild?panelText('panel.confirmRebuild'):panelText('panel.confirmAndRun');
    details.textContent=proposal.operation+'\n'+JSON.stringify(proposal.parameters,null,2);
    const expiry=new Date(proposal.expires_at*1000);
    part('expires').textContent=Number.isFinite(+expiry)?`${panelText('panel.confirmBy')} `+expiry.toLocaleTimeString(panelLocale()):'';
    preview.scrollIntoView({block:'nearest'});
  }
  function resolve(action:'apply'|'cancel'){
    const proposal=pending;
    if(!proposal||busy||active!=='assistant')return;
    const closePreview=()=>{pending=null;preview.hidden=true;details.textContent='';};
    const id=typeof proposal.parameters.id==='string'?' ('+proposal.parameters.id+')':'';
    const operation=proposal.operation==='tunnel.rebuild'?panelText('panel.rebuildTunnel'):proposal.operation==='tunnel.delete'?panelText('panel.deleteTunnel'):panelText('panel.actions');
    const report=(content:string)=>{
      lastPanelResult=operation+id+': '+content;
      chatStatus.textContent='';
      display({role:'panel',content:lastPanelResult});
    };
    if(action==='apply'&&proposal.expires_at<=Date.now()/1000){
      closePreview();report(panelText('panel.confirmationExpiredNothingRanRequestA'));update();return;
    }
    void run<{state?:string;ok?:boolean}>(action,{id:proposal.id},chatStatus,result=>{
      closePreview();report(action==='cancel'
        ? result.ok?panelText('panel.proposalRejectedNothingChanged'):panelText('panel.rejectionUnverified')
        : result.state==='applied'
          ? proposal.operation==='tunnel.rebuild'
            ?panelText('panel.thePanelConfirmedBothEndpointsWere')
            :panelText('panel.thePanelConfirmedTheOperationRan')
          :panelText('panel.theOutcomeIsUncertainCheckThe'));
    },code=>{
      if((code==='tunnel_change_busy'||code==='execution_busy')&&proposal.expires_at>Date.now()/1000){
        lastPanelResult=operation+id+panelText('panel.stillPendingThePanelIsBusy');
        chatStatus.textContent=lastPanelResult;
        return;
      }
      closePreview();report(tunnelErrors[code]||(action==='apply'
        ?panelText('panel.noDefinitiveResponseFromThePanel')
        :panelText('panel.thePanelDidnTConfirmThe')));
    });
    chatStatus.textContent=action==='apply'?panelText('panel.confirmationSentWaitingForThePanel'):panelText('panel.rejectingProposal');
  }
  part<HTMLButtonElement>('apply').onclick=()=>resolve('apply');
  part<HTMLButtonElement>('cancel').onclick=()=>resolve('cancel');
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',event=>{if(event.persisted)onPage();});
  return {onPage,clear};
}
