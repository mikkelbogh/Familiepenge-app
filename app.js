
const $=id=>document.getElementById(id);
const fmt=n=>`${Math.round(Number(n||0))} kr.`;
const today=()=>new Date().toISOString().slice(0,10);
const cfg=()=>({url:'https://ctvidfkxmuahjgmrjzgp.supabase.co',key:'sb_publishable__hxYrIxd53xeR3oUWXKOWA_jtJnml8O'});
let sb=null, session=null, profile=null, tasks=[], children=[], activeTask=null;

function show(id){['setupView','loginView','homeView'].forEach(x=>$(x).classList.add('hidden'));$(id).classList.remove('hidden')}
function toast(msg){$('toast').textContent=msg;$('toast').classList.remove('hidden');setTimeout(()=>$('toast').classList.add('hidden'),2600)}
function initClient(){const c=cfg(); if(!c.url||!c.key) return false; sb=supabase.createClient(c.url,c.key); return true;}
async function boot(){
  $('deductionDate').value=today();
  if(!initClient()){show('setupView');return;}
  const {data}=await sb.auth.getSession(); session=data.session;
  if(!session){show('loginView');return;}
  await loadProfile();
}
async function loadProfile(){
  const {data,error}=await sb.from('profiles').select('*').eq('id',session.user.id).single();
  if(error){toast('Kunne ikke hente profil');show('loginView');return;}
  profile=data; show('homeView'); $('logoutBtn').classList.remove('hidden');
  $('hello').textContent=`Hej ${profile.display_name||''}`;
  $('rolePill').textContent=profile.role==='admin'?'ADMIN':'BARN';
  if(profile.role==='admin') $('adminTabBtn').classList.remove('hidden');
  await refreshAll();
}
async function refreshAll(){
  await Promise.all([loadTaskBank(),loadChildren(),loadActiveTask()]);
  await Promise.all([renderOverview(),renderDeductions(),renderHistory()]);
  if(profile.role==='admin') await renderAdmin();
}
async function loadTaskBank(){
  const {data}=await sb.from('task_bank').select('*').eq('active',true).order('sort_order');
  tasks=data||[];
  $('taskSelect').innerHTML=tasks.filter(t=>t.type!=='Fast').map(t=>`<option value="${t.id}">${t.category} · ${t.name} · ${t.hourly_rate} kr/t · min. ${t.start_price} kr.</option>`).join('');
}
async function loadChildren(){
  const {data}=await sb.from('profiles').select('*').eq('role','child').order('display_name');
  children=data||[];
  if(profile.role==='admin') $('adminChildSelect').innerHTML=children.map(c=>`<option value="${c.id}">${c.display_name}</option>`).join('');
}
function weekStart(d=new Date()){const x=new Date(d);const day=(x.getDay()+6)%7;x.setHours(0,0,0,0);x.setDate(x.getDate()-day);return x}
function weekEnd(d=new Date()){const x=weekStart(d);x.setDate(x.getDate()+6);x.setHours(23,59,59,999);return x}
function recurringApplies(ded, from, to){
  const start=new Date(ded.start_date+'T00:00:00'); if(start>to) return false;
  if(ded.end_date && new Date(ded.end_date+'T23:59:59')<from) return false;
  if(ded.repeat_rule==='weekly') return true;
  if(ded.repeat_rule==='monthly'){
    const day=Math.min(Number(ded.day_of_month||1),28);
    let x=new Date(from); x.setHours(0,0,0,0);
    while(x<=to){if(x.getDate()===day && x>=start) return true;x.setDate(x.getDate()+1)}
  }
  return false;
}
async function getWeekData(userId){
  const from=weekStart(),to=weekEnd();
  const f=from.toISOString(), t=to.toISOString();
  const [{data:bonus},{data:one},{data:rec},{data:p}]=await Promise.all([
    sb.from('task_logs').select('*').eq('user_id',userId).eq('status','approved').gte('finished_at',f).lte('finished_at',t),
    sb.from('deductions').select('*').eq('user_id',userId).eq('repeat_rule','none').gte('start_date',from.toISOString().slice(0,10)).lte('start_date',to.toISOString().slice(0,10)),
    sb.from('deductions').select('*').eq('user_id',userId).neq('repeat_rule','none').eq('active',true),
    sb.from('task_logs').select('*').eq('user_id',userId).eq('status','pending').gte('finished_at',f).lte('finished_at',t)
  ]);
  const prof=children.find(c=>c.id===userId) || profile;
  const base=Number(prof.base_allowance||0);
  const approved=(bonus||[]).reduce((s,x)=>s+Number(x.approved_amount||x.calculated_amount||0),0);
  let ded=(one||[]).reduce((s,x)=>s+Number(x.amount||0),0);
  for(const x of (rec||[])) if(recurringApplies(x,from,to)) ded+=Number(x.amount||0);
  const pending=(p||[]).reduce((s,x)=>s+Number(x.calculated_amount||0),0);
  return {base,approved,ded,pending,total:base+approved-ded};
}
async function renderOverview(){
  const target=profile.role==='child'?profile.id:($('adminChildSelect').value||children[0]?.id||profile.id);
  const w=await getWeekData(target);
  $('baseAllowance').textContent=fmt(w.base);$('bonusAmount').textContent=fmt(w.approved);$('deductionAmount').textContent='− '+fmt(w.ded);$('pendingAmount').textContent=fmt(w.pending);$('balance').textContent=fmt(w.total);
}
async function loadActiveTask(){
  if(profile.role!=='child'){activeTask=null;renderActiveTask();return;}
  const {data}=await sb.from('task_logs').select('*,task_bank(*)').eq('user_id',profile.id).eq('status','active').order('started_at',{ascending:false}).limit(1);
  activeTask=data?.[0]||null; renderActiveTask();
}
async function renderActiveTask(){
  if(!activeTask){$('activeTaskBox').textContent='Ingen aktiv opgave.';$('finishTaskBtn').disabled=true;return;}
  $('finishTaskBtn').disabled=false;
  const img=await signedPhoto(activeTask.before_photo_url);
  $('activeTaskBox').innerHTML=`<strong>${activeTask.task_bank?.name||'Opgave'}</strong><br><small>Startet ${new Date(activeTask.started_at).toLocaleString('da-DK')} · ${activeTask.area||''}</small>${img?`<img class="photo" src="${img}">`:''}`;
}
async function uploadPhoto(file,userId){
  if(!file) return null;
  const ext=(file.name.split('.').pop()||'jpg').toLowerCase();
  const path=`${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const {error}=await sb.storage.from('task-photos').upload(path,file,{upsert:false,contentType:file.type});
  if(error) throw error;
  return path;
}
async function signedPhoto(path){
  if(!path) return null;
  const {data,error}=await sb.storage.from('task-photos').createSignedUrl(path,3600);
  if(error) return null;
  return data.signedUrl;
}
async function startTask(){
  if(profile.role!=='child') return;
  if(activeTask){toast('Du har allerede en opgave i gang');return;}
  const t=tasks.find(x=>String(x.id)===String($('taskSelect').value)); if(!t)return;
  try{
    const before=await uploadPhoto($('beforePhoto').files[0],profile.id);
    if(t.photo_requirement?.includes('Før') && !before){toast('Denne opgave kræver før-billede');return;}
    const {error}=await sb.from('task_logs').insert({user_id:profile.id,task_id:t.id,area:$('taskArea').value.trim(),started_at:new Date().toISOString(),before_photo_url:before,status:'active'});
    if(error) throw error; toast('Stemplet ind');$('beforePhoto').value='';await loadActiveTask();
  }catch(e){toast(e.message||'Fejl ved start')}
}
async function finishTask(){
  if(!activeTask)return;
  try{
    const after=await uploadPhoto($('afterPhoto').files[0],profile.id);
    if(activeTask.task_bank?.photo_requirement?.includes('efter') && !after){toast('Denne opgave kræver efter-billede');return;}
    const end=new Date(); const start=new Date(activeTask.started_at);
    const minutes=Math.max(1,Math.round((end-start)/60000));
    const hourly=Number(activeTask.task_bank?.hourly_rate||0);
    const min=Number(activeTask.task_bank?.start_price||0);
    const calc=Math.max(min,minutes/60*hourly);
    const {error}=await sb.from('task_logs').update({finished_at:end.toISOString(),after_photo_url:after,duration_minutes:minutes,calculated_amount:Math.round(calc*100)/100,status:'pending'}).eq('id',activeTask.id);
    if(error) throw error; toast(`Stemplet ud · ca. ${fmt(calc)} afventer godkendelse`);$('afterPhoto').value='';await refreshAll();
  }catch(e){toast(e.message||'Fejl ved afslutning')}
}
async function renderDeductions(){
  const uid=profile.role==='child'?profile.id:($('adminChildSelect').value||children[0]?.id);
  if(!uid){$('deductionsList').innerHTML='<div class="card muted">Ingen børn oprettet endnu.</div>';return;}
  const {data}=await sb.from('deductions').select('*').eq('user_id',uid).order('created_at',{ascending:false});
  $('deductionsList').innerHTML=(data||[]).map(d=>`<div class="item"><div class="itemhead"><div><h4>${d.note||'Fradrag'}</h4><small>${d.repeat_rule==='none'?'Engangsfradrag':d.repeat_rule==='weekly'?'Fast ugentligt':'Fast månedligt'} · fra ${d.start_date}</small></div><div class="money negative">− ${fmt(d.amount)}</div></div>${d.repeat_rule!=='none'?`<small>${d.active?'Aktiv':'Deaktiveret'}</small>`:''}</div>`).join('') || '<div class="card muted">Ingen fradrag endnu.</div>';
}
async function renderHistory(){
  const uid=profile.role==='child'?profile.id:($('adminChildSelect').value||children[0]?.id);
  if(!uid){$('historyList').innerHTML='';return;}
  const {data}=await sb.from('task_logs').select('*,task_bank(name)').eq('user_id',uid).neq('status','active').order('created_at',{ascending:false}).limit(40);
  $('historyList').innerHTML=(data||[]).map(x=>`<div class="item"><div class="itemhead"><div><h4>${x.task_bank?.name||'Opgave'}</h4><small>${x.duration_minutes||0} min · ${x.status==='approved'?'Godkendt':x.status==='rejected'?'Afvist':'Afventer'}</small></div><div class="money ${x.status==='approved'?'positive':'pending'}">${fmt(x.status==='approved'?(x.approved_amount||x.calculated_amount):x.calculated_amount)}</div></div></div>`).join('') || '<div class="card muted">Ingen historik endnu.</div>';
}
async function renderAdmin(){
  await renderPendingTasks();renderChildrenSettings();renderTaskBankAdmin();
}
async function renderPendingTasks(){
  const {data}=await sb.from('task_logs').select('*,task_bank(name),profiles(display_name)').eq('status','pending').order('finished_at',{ascending:true});
  const rows=[];
  for(const x of (data||[])){
    const before=await signedPhoto(x.before_photo_url), after=await signedPhoto(x.after_photo_url);
    rows.push(`<div class="item"><h4>${x.profiles?.display_name||''} · ${x.task_bank?.name||''}</h4><small>${x.duration_minutes||0} min · beregnet ${fmt(x.calculated_amount)} · ${x.area||''}</small>${before?`<img class="photo" src="${before}">`:''}${after?`<img class="photo" src="${after}">`:''}<label>Godkendt beløb<input id="amt-${x.id}" type="number" step="1" value="${Math.round(Number(x.calculated_amount||0))}"></label><div class="row"><button class="mini success" onclick="approveTask('${x.id}')">Godkend</button><button class="mini danger" onclick="rejectTask('${x.id}')">Afvis</button></div></div>`);
  }
  $('pendingTasksList').innerHTML=rows.join('') || '<div class="muted">Ingen afventende opgaver.</div>';
}
async function approveTask(id){
  const amount=Number($(`amt-${id}`).value||0);
  const {error}=await sb.from('task_logs').update({status:'approved',approved_amount:amount,approved_at:new Date().toISOString(),approved_by:profile.id}).eq('id',id);
  if(error)toast(error.message);else{toast('Bonus godkendt');await refreshAll()}
}
async function rejectTask(id){
  const {error}=await sb.from('task_logs').update({status:'rejected',approved_amount:0,approved_at:new Date().toISOString(),approved_by:profile.id}).eq('id',id);
  if(error)toast(error.message);else{toast('Opgave afvist');await refreshAll()}
}
function renderChildrenSettings(){
  $('childrenSettings').innerHTML=children.map(c=>`<div class="item"><h4>${c.display_name}</h4><label>Grundbeløb pr. uge<input id="base-${c.id}" type="number" value="${Number(c.base_allowance||0)}"></label><button class="mini secondary" onclick="saveBase('${c.id}')">Gem</button></div>`).join('') || '<div class="muted">Ingen børneprofiler.</div>';
}
async function saveBase(id){const v=Number($(`base-${id}`).value||0);const {error}=await sb.from('profiles').update({base_allowance:v}).eq('id',id);if(error)toast(error.message);else{toast('Grundbeløb gemt');await loadChildren();await renderOverview()}}
function renderTaskBankAdmin(){
  $('taskBankAdmin').innerHTML=tasks.map(t=>`<div class="item"><h4>${t.name}</h4><small>${t.category} · ${t.difficulty}</small><div class="row"><label>Kr/t<input id="rate-${t.id}" type="number" value="${Number(t.hourly_rate||0)}"></label><label>Startpris<input id="min-${t.id}" type="number" value="${Number(t.start_price||0)}"></label></div><button class="mini secondary" onclick="saveTaskPricing('${t.id}')">Gem priser</button></div>`).join('');
}
async function saveTaskPricing(id){
  const hourly=Number($(`rate-${id}`).value||0), start=Number($(`min-${id}`).value||0);
  const {error}=await sb.from('task_bank').update({hourly_rate:hourly,start_price:start}).eq('id',id);
  if(error)toast(error.message);else{toast('Opgavepriser gemt');await loadTaskBank();renderTaskBankAdmin()}
}
async function addDeduction(){
  const uid=$('adminChildSelect').value;if(!uid){toast('Vælg et barn');return;}
  const type=$('deductionType').value, amount=Number($('deductionValue').value||0), note=$('deductionNote').value.trim(), date=$('deductionDate').value||today();
  if(amount<=0){toast('Indtast et beløb');return;}
  const payload={user_id:uid,amount,note,start_date:date,repeat_rule:type==='one_time'?'none':type,active:true,created_by:profile.id};
  if(type==='monthly')payload.day_of_month=Math.min(28,Math.max(1,Number($('monthlyDay').value||1)));
  const {error}=await sb.from('deductions').insert(payload);
  if(error)toast(error.message);else{$('deductionValue').value='';$('deductionNote').value='';toast('Fradrag oprettet');await refreshAll()}
}
async function renderChildSensitiveViews(){await renderOverview();await renderDeductions();await renderHistory()}
function switchTab(id){
  document.querySelectorAll('.tabpane').forEach(x=>x.classList.add('hidden'));$(id).classList.remove('hidden');
  document.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===id));
}
document.addEventListener('click',e=>{if(e.target.matches('.tabs button[data-tab]'))switchTab(e.target.dataset.tab)});
$('saveConfigBtn').onclick=()=>{localStorage.setItem('fp_supabase_url',$('supabaseUrl').value.trim().replace(/\/$/,''));localStorage.setItem('fp_supabase_key',$('supabaseKey').value.trim());location.reload()};
$('loginBtn').onclick=async()=>{try{const {data,error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;session=data.session;await loadProfile()}catch(e){$('loginMsg').textContent=e.message||'Login mislykkedes'}};
$('logoutBtn').onclick=async()=>{await sb.auth.signOut();location.reload()};
$('startTaskBtn').onclick=startTask;$('finishTaskBtn').onclick=finishTask;$('addDeductionBtn').onclick=addDeduction;
$('deductionType').onchange=()=> $('monthlyDayWrap').classList.toggle('hidden',$('deductionType').value!=='monthly');
$('adminChildSelect').onchange=renderChildSensitiveViews;
if('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js');
boot();
