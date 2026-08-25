const $=id=>document.getElementById(id);
const fmt=n=>`${Math.round(Number(n||0))} kr.`;
const today=()=>new Date().toISOString().slice(0,10);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));

const cfg=()=>({
  url:'https://ctvidfkxmuahjgmrjzgp.supabase.co',
  key:'sb_publishable__hxYrIxd53xeR3oUWXKOWA_jtJnml8O'
});

let sb=null;
let session=null;
let profile=null;
let tasks=[];
let allTasks=[];
let children=[];
let activeTask=null;

function show(id){
  ['setupView','loginView','homeView'].forEach(x=>{
    if($(x)) $(x).classList.add('hidden');
  });
  if($(id)) $(id).classList.remove('hidden');
}

function toast(msg){
  if(!$('toast')) return;
  $('toast').textContent=msg;
  $('toast').classList.remove('hidden');
  setTimeout(()=>$('toast').classList.add('hidden'),3000);
}

function initClient(){
  const c=cfg();
  if(!c.url||!c.key) return false;
  sb=supabase.createClient(c.url,c.key);
  return true;
}

function ensureV2UI(){
  const tabs=document.querySelector('.tabs');

  if(tabs && !$('dutiesTabBtn')){
    const tasksBtn=[...tabs.querySelectorAll('button')]
      .find(b=>b.dataset.tab==='tasks');

    const b=document.createElement('button');
    b.id='dutiesTabBtn';
    b.dataset.tab='duties';
    b.textContent='Faste pligter';

    if(tasksBtn) tabs.insertBefore(b,tasksBtn);
    else tabs.appendChild(b);
  }

  if(!$('duties')){
    const tasksPane=$('tasks');
    const section=document.createElement('section');
    section.id='duties';
    section.className='tabpane hidden';
    section.innerHTML=`
      <div class="card">
        <h3>Mine faste pligter</h3>
        <p class="muted">
          Her kan du se, hvad du fast skal hjælpe med.
        </p>
        <div id="dutiesList" class="stack"></div>
      </div>
    `;
    tasksPane?.parentNode.insertBefore(section,tasksPane);
  }

  if(!$('taskDescription') && $('taskSelect')){
    $('taskSelect').insertAdjacentHTML(
      'afterend',
      `<div id="taskDescription"
            class="muted"
            style="margin-top:10px;line-height:1.45"></div>`
    );
  }

  if($('admin') && !$('dutyAdminCard')){
    const firstCard=$('admin').querySelector('.card');

    firstCard?.insertAdjacentHTML('afterend',`
      <div class="card" id="dutyAdminCard">
        <h3>Faste pligter</h3>
        <p class="muted">
          Tildel en fast pligt til det valgte barn.
        </p>

        <label>
          Opgave
          <select id="dutyTaskSelect"></select>
        </label>

        <label>
          Hvor ofte
          <select id="dutyFrequency">
            <option value="daily">Dagligt</option>
            <option value="weekly" selected>Ugentligt</option>
            <option value="biweekly">Hver 14. dag</option>
            <option value="monthly">Månedligt</option>
            <option value="as_needed">Efter aftale</option>
          </select>
        </label>

        <label>
          Ekstra besked
          <input id="dutyNote"
                 placeholder="Fx senest søndag kl. 18">
        </label>

        <button id="assignDutyBtn" class="primary">
          Tildel fast pligt
        </button>

        <div id="adminDutiesList"
             class="stack"
             style="margin-top:14px"></div>
      </div>
    `);
  }
}

async function boot(){
  ensureV2UI();

  if($('deductionDate'))
    $('deductionDate').value=today();

  wireEvents();

  if(!initClient()){
    show('setupView');
    return;
  }

  const {data}=await sb.auth.getSession();
  session=data.session;

  if(!session){
    show('loginView');
    return;
  }

  await loadProfile();
}

async function loadProfile(){
  const {data,error}=await sb
    .from('profiles')
    .select('*')
    .eq('id',session.user.id)
    .single();

  if(error){
    toast('Kunne ikke hente profil');
    show('loginView');
    return;
  }

  profile=data;

  show('homeView');

  $('logoutBtn')?.classList.remove('hidden');

  if($('hello'))
    $('hello').textContent=`Hej ${profile.display_name||''}`;

  if($('rolePill'))
    $('rolePill').textContent=
      profile.role==='admin'?'ADMIN':'BARN';

  if(profile.role==='admin')
    $('adminTabBtn')?.classList.remove('hidden');

  await refreshAll();
}

async function refreshAll(){
  await Promise.all([
    loadTaskBank(),
    loadChildren(),
    loadActiveTask()
  ]);

  await Promise.all([
    renderOverview(),
    renderDeductions(),
    renderHistory(),
    renderDuties()
  ]);

  if(profile.role==='admin')
    await renderAdmin();
}

async function loadTaskBank(){
  const {data,error}=await sb
    .from('task_bank')
    .select('*')
    .order('sort_order');

  if(error){
    toast('Kunne ikke hente opgaver');
    return;
  }

  allTasks=data||[];
  tasks=allTasks.filter(t=>t.active);

  if($('taskSelect')){
    const bonusTasks=tasks.filter(
      t=>String(t.type||'').toLowerCase()!=='fast'
    );

    $('taskSelect').innerHTML=bonusTasks.map(t=>`
      <option value="${t.id}">
        ${esc(t.category)} · ${esc(t.name)} ·
        ${Number(t.hourly_rate||0)} kr/t ·
        min. ${Number(t.start_price||0)} kr.
      </option>
    `).join('');

    renderSelectedTaskDescription();
  }

  if($('dutyTaskSelect')){
    $('dutyTaskSelect').innerHTML=tasks.map(t=>`
      <option value="${t.id}">
        ${esc(t.category)} · ${esc(t.name)}
      </option>
    `).join('');
  }
}

function renderSelectedTaskDescription(){
  if(!$('taskDescription')||!$('taskSelect')) return;

  const t=allTasks.find(
    x=>String(x.id)===String($('taskSelect').value)
  );

  if(!t){
    $('taskDescription').innerHTML='';
    return;
  }

  $('taskDescription').innerHTML=`
    <strong>${esc(t.name)}</strong><br>
    ${esc(t.description||'Ingen beskrivelse')}<br>
    <small>
      ${esc(t.difficulty||'')} ·
      ${Number(t.hourly_rate||0)} kr/t ·
      startpris ${Number(t.start_price||0)} kr. ·
      billeder: ${esc(t.photo_requirement||'Ingen krav')}
    </small>
  `;
}

async function loadChildren(){
  const {data,error}=await sb
    .from('profiles')
    .select('*')
    .eq('role','child')
    .order('display_name');

  if(error){
    children=[];
    return;
  }

  children=data||[];

  if(profile.role==='admin' && $('adminChildSelect')){
    const old=$('adminChildSelect').value;

    $('adminChildSelect').innerHTML=children.map(c=>`
      <option value="${c.id}">
        ${esc(c.display_name)}
      </option>
    `).join('');

    if(children.some(c=>c.id===old))
      $('adminChildSelect').value=old;
  }
}

function weekStart(d=new Date()){
  const x=new Date(d);
  const day=(x.getDay()+6)%7;
  x.setHours(0,0,0,0);
  x.setDate(x.getDate()-day);
  return x;
}

function weekEnd(d=new Date()){
  const x=weekStart(d);
  x.setDate(x.getDate()+6);
  x.setHours(23,59,59,999);
  return x;
}

function recurringApplies(ded,from,to){
  const start=new Date(ded.start_date+'T00:00:00');

  if(start>to) return false;

  if(
    ded.end_date &&
    new Date(ded.end_date+'T23:59:59')<from
  ) return false;

  if(ded.repeat_rule==='weekly') return true;

  if(ded.repeat_rule==='monthly'){
    const day=Math.min(
      Number(ded.day_of_month||1),28
    );

    let x=new Date(from);
    x.setHours(0,0,0,0);

    while(x<=to){
      if(x.getDate()===day && x>=start)
        return true;
      x.setDate(x.getDate()+1);
    }
  }

  return false;
}

async function getWeekData(userId){
  const from=weekStart();
  const to=weekEnd();

  const f=from.toISOString();
  const t=to.toISOString();

  const [
    {data:bonus},
    {data:one},
    {data:rec},
    {data:p}
  ]=await Promise.all([
    sb.from('task_logs')
      .select('*')
      .eq('user_id',userId)
      .eq('status','approved')
      .gte('finished_at',f)
      .lte('finished_at',t),

    sb.from('deductions')
      .select('*')
      .eq('user_id',userId)
      .eq('repeat_rule','none')
      .gte('start_date',from.toISOString().slice(0,10))
      .lte('start_date',to.toISOString().slice(0,10)),

    sb.from('deductions')
      .select('*')
      .eq('user_id',userId)
      .neq('repeat_rule','none')
      .eq('active',true),

    sb.from('task_logs')
      .select('*')
      .eq('user_id',userId)
      .eq('status','pending')
      .gte('finished_at',f)
      .lte('finished_at',t)
  ]);

  const prof=
    children.find(c=>c.id===userId)||profile;

  const base=Number(prof.base_allowance||0);

  const approved=(bonus||[])
    .reduce((s,x)=>
      s+Number(
        x.approved_amount||
        x.calculated_amount||
        0
      ),0);

  let ded=(one||[])
    .reduce((s,x)=>s+Number(x.amount||0),0);

  for(const x of rec||[]){
    if(recurringApplies(x,from,to))
      ded+=Number(x.amount||0);
  }

  const pending=(p||[])
    .reduce((s,x)=>
      s+Number(x.calculated_amount||0),0);

  return {
    base,
    approved,
    ded,
    pending,
    total:base+approved-ded
  };
}

async function renderOverview(){
  const target=
    profile.role==='child'
      ?profile.id
      :(
        $('adminChildSelect')?.value||
        children[0]?.id||
        profile.id
      );

  const w=await getWeekData(target);

  if($('baseAllowance'))
    $('baseAllowance').textContent=fmt(w.base);

  if($('bonusAmount'))
    $('bonusAmount').textContent=fmt(w.approved);

  if($('deductionAmount'))
    $('deductionAmount').textContent='− '+fmt(w.ded);

  if($('pendingAmount'))
    $('pendingAmount').textContent=fmt(w.pending);

  if($('balance'))
    $('balance').textContent=fmt(w.total);
}

async function loadActiveTask(){
  if(profile.role!=='child'){
    activeTask=null;
    renderActiveTask();
    return;
  }

  const {data}=await sb
    .from('task_logs')
    .select('*,task_bank(*)')
    .eq('user_id',profile.id)
    .eq('status','active')
    .order('started_at',{ascending:false})
    .limit(1);

  activeTask=data?.[0]||null;
  renderActiveTask();
}

async function renderActiveTask(){
  if(!$('activeTaskBox')) return;

  if(!activeTask){
    $('activeTaskBox').textContent=
      'Ingen aktiv opgave.';

    if($('finishTaskBtn'))
      $('finishTaskBtn').disabled=true;

    return;
  }

  $('finishTaskBtn').disabled=false;

  const img=await signedPhoto(
    activeTask.before_photo_url
  );

  $('activeTaskBox').innerHTML=`
    <strong>
      ${esc(activeTask.task_bank?.name||'Opgave')}
    </strong><br>

    <small>
      Startet
      ${new Date(
        activeTask.started_at
      ).toLocaleString('da-DK')}
      · ${esc(activeTask.area||'')}
    </small>

    ${img?
      `<img class="photo" src="${img}">`
      :''
    }
  `;
}

async function uploadPhoto(file,userId){
  if(!file) return null;

  const ext=(
    file.name.split('.').pop()||'jpg'
  ).toLowerCase();

  const path=
    `${userId}/${Date.now()}-`+
    `${Math.random()
      .toString(36)
      .slice(2)}.${ext}`;

  const {error}=await sb.storage
    .from('task-photos')
    .upload(path,file,{
      upsert:false,
      contentType:file.type
    });

  if(error) throw error;

  return path;
}

async function signedPhoto(path){
  if(!path) return null;

  const {data,error}=await sb.storage
    .from('task-photos')
    .createSignedUrl(path,3600);

  if(error) return null;

  return data.signedUrl;
}

async function startTask(){
  if(profile.role!=='child') return;

  if(activeTask){
    toast('Du har allerede en opgave i gang');
    return;
  }

  const t=tasks.find(
    x=>String(x.id)===
       String($('taskSelect').value)
  );

  if(!t) return;

  try{
    const before=await uploadPhoto(
      $('beforePhoto').files[0],
      profile.id
    );

    if(
      String(t.photo_requirement||'')
        .toLowerCase()
        .includes('før') &&
      !before
    ){
      toast('Denne opgave kræver før-billede');
      return;
    }

    const {error}=await sb
      .from('task_logs')
      .insert({
        user_id:profile.id,
        task_id:t.id,
        area:$('taskArea').value.trim(),
        started_at:new Date().toISOString(),
        before_photo_url:before,
        status:'active'
      });

    if(error) throw error;

    toast('Stemplet ind');

    $('beforePhoto').value='';

    await loadActiveTask();

  }catch(e){
    toast(e.message||'Fejl ved start');
  }
}

async function finishTask(){
  if(!activeTask) return;

  try{
    const after=await uploadPhoto(
      $('afterPhoto').files[0],
      profile.id
    );

    if(
      String(
        activeTask.task_bank
          ?.photo_requirement||''
      )
      .toLowerCase()
      .includes('efter') &&
      !after
    ){
      toast('Denne opgave kræver efter-billede');
      return;
    }

    const end=new Date();
    const start=new Date(activeTask.started_at);

    const minutes=Math.max(
      1,
      Math.round((end-start)/60000)
    );

    const hourly=Number(
      activeTask.task_bank?.hourly_rate||0
    );

    const min=Number(
      activeTask.task_bank?.start_price||0
    );

    const calc=Math.max(
      min,
      minutes/60*hourly
    );

    const {error}=await sb
      .from('task_logs')
      .update({
        finished_at:end.toISOString(),
        after_photo_url:after,
        duration_minutes:minutes,
        calculated_amount:
          Math.round(calc*100)/100,
        status:'pending'
      })
      .eq('id',activeTask.id);

    if(error) throw error;

    toast(
      `Stemplet ud · ${minutes} min · `+
      `ca. ${fmt(calc)} afventer godkendelse`
    );

    $('afterPhoto').value='';

    await refreshAll();

  }catch(e){
    toast(e.message||
      'Fejl ved afslutning');
  }
}

function frequencyName(v){
  return ({
    daily:'Dagligt',
    weekly:'Ugentligt',
    biweekly:'Hver 14. dag',
    monthly:'Månedligt',
    as_needed:'Efter aftale'
  })[v]||v||'';
}

async function renderDuties(){
  if(!$('dutiesList')) return;

  if(profile.role==='admin'){
    $('dutiesList').innerHTML=
      '<div class="muted">Vælg et barn under Admin for at administrere faste pligter.</div>';
    return;
  }

  const {data,error}=await sb
    .from('duty_assignments')
    .select('*,task_bank(*)')
    .eq('user_id',profile.id)
    .eq('active',true)
    .order('created_at');

  if(error){
    $('dutiesList').innerHTML=
      '<div class="muted">Kunne ikke hente faste pligter.</div>';
    return;
  }

  $('dutiesList').innerHTML=(data||[])
    .map(d=>`
      <div class="item">
        <h4>${esc(
          d.task_bank?.name||'Fast pligt'
        )}</h4>

        <small>
          ${esc(
            d.task_bank?.category||''
          )}
          · ${frequencyName(d.frequency)}
        </small>

        <p>
          ${esc(
            d.task_bank?.description||
            'Ingen beskrivelse'
          )}
        </p>

        ${
          d.note
            ?`<div class="muted">
                <strong>Besked:</strong>
                ${esc(d.note)}
              </div>`
            :''
        }
      </div>
    `).join('')
    ||
    '<div class="muted">Du har ingen faste pligter tildelt endnu.</div>';
}

async function renderAdminDuties(){
  if(!$('adminDutiesList')) return;

  const uid=
    $('adminChildSelect')?.value;

  if(!uid){
    $('adminDutiesList').innerHTML=
      '<div class="muted">Vælg et barn.</div>';
    return;
  }

  const {data,error}=await sb
    .from('duty_assignments')
    .select('*,task_bank(*)')
    .eq('user_id',uid)
    .eq('active',true)
    .order('created_at');

  if(error){
    $('adminDutiesList').innerHTML=
      '<div class="muted">Kunne ikke hente pligter.</div>';
    return;
  }

  $('adminDutiesList').innerHTML=(data||[])
    .map(d=>`
      <div class="item">
        <h4>
          ${esc(d.task_bank?.name||'Pligt')}
        </h4>

        <small>
          ${frequencyName(d.frequency)}
        </small>

        ${
          d.note
            ?`<p>${esc(d.note)}</p>`
            :''
        }

        <button
          class="mini danger"
          onclick="removeDuty('${d.id}')">
          Fjern pligt
        </button>
      </div>
    `).join('')
    ||
    '<div class="muted">Ingen faste pligter til dette barn.</div>';
}

async function assignDuty(){
  const uid=$('adminChildSelect')?.value;
  const taskId=$('dutyTaskSelect')?.value;

  if(!uid){
    toast('Vælg et barn');
    return;
  }

  if(!taskId){
    toast('Vælg en opgave');
    return;
  }

  const {error}=await sb
    .from('duty_assignments')
    .insert({
      user_id:uid,
      task_id:taskId,
      frequency:
        $('dutyFrequency').value,
      note:
        $('dutyNote').value.trim(),
      active:true,
      created_by:profile.id
    });

  if(error){
    toast(error.message);
    return;
  }

  $('dutyNote').value='';

  toast('Fast pligt tildelt');

  await renderAdminDuties();
}

async function removeDuty(id){
  if(!confirm('Fjern denne faste pligt?'))
    return;

  const {error}=await sb
    .from('duty_assignments')
    .delete()
    .eq('id',id);

  if(error)
    toast(error.message);
  else{
    toast('Pligt fjernet');
    await renderAdminDuties();
  }
}

async function renderDeductions(){
  const uid=
    profile.role==='child'
      ?profile.id
      :(
        $('adminChildSelect')?.value||
        children[0]?.id
      );

  if(!uid){
    $('deductionsList').innerHTML=
      '<div class="card muted">Ingen børn oprettet endnu.</div>';
    return;
  }

  const {data}=await sb
    .from('deductions')
    .select('*')
    .eq('user_id',uid)
    .order('created_at',{
      ascending:false
    });

  $('deductionsList').innerHTML=
    (data||[]).map(d=>`
      <div class="item">
        <div class="itemhead">
          <div>
            <h4>${esc(
              d.note||'Fradrag'
            )}</h4>

            <small>
              ${
                d.repeat_rule==='none'
                  ?'Engangsfradrag'
                  :d.repeat_rule==='weekly'
                    ?'Fast ugentligt'
                    :'Fast månedligt'
              }
              · fra ${d.start_date}
            </small>
          </div>

          <div class="money negative">
            − ${fmt(d.amount)}
          </div>
        </div>

        ${
          d.repeat_rule!=='none'
            ?`<small>
                ${d.active
                  ?'Aktiv'
                  :'Deaktiveret'}
              </small>`
            :''
        }
      </div>
    `).join('')
    ||
    '<div class="card muted">Ingen fradrag endnu.</div>';
}

async function renderHistory(){
  const uid=
    profile.role==='child'
      ?profile.id
      :(
        $('adminChildSelect')?.value||
        children[0]?.id
      );

  if(!uid){
    $('historyList').innerHTML='';
    return;
  }

  const {data}=await sb
    .from('task_logs')
    .select('*,task_bank(name)')
    .eq('user_id',uid)
    .neq('status','active')
    .order('created_at',{
      ascending:false
    })
    .limit(40);

  $('historyList').innerHTML=
    (data||[]).map(x=>`
      <div class="item">
        <div class="itemhead">
          <div>
            <h4>
              ${esc(
                x.task_bank?.name||
                'Opgave'
              )}
            </h4>

            <small>
              ${x.duration_minutes||0} min ·
              ${
                x.status==='approved'
                  ?'Godkendt'
                  :x.status==='rejected'
                    ?'Afvist'
                    :'Afventer'
              }
            </small>
          </div>

          <div class="money ${
            x.status==='approved'
              ?'positive'
              :'pending'
          }">
            ${fmt(
              x.status==='approved'
                ?(
                  x.approved_amount||
                  x.calculated_amount
                )
                :x.calculated_amount
            )}
          </div>
        </div>
      </div>
    `).join('')
    ||
    '<div class="card muted">Ingen historik endnu.</div>';
}

async function renderAdmin(){
  await Promise.all([
    renderPendingTasks(),
    renderAdminDuties()
  ]);

  renderChildrenSettings();
  renderTaskBankAdmin();
}

async function renderPendingTasks(){
  const {data,error}=await sb
    .from('task_logs')
    .select('*,task_bank(*)')
    .eq('status','pending')
    .order('finished_at',{
      ascending:true
    });

  if(error){
    $('pendingTasksList').innerHTML=
      '<div class="muted">Kunne ikke hente afventende opgaver.</div>';
    return;
  }

  const rows=[];

  for(const x of data||[]){
    const before=
      await signedPhoto(
        x.before_photo_url
      );

    const after=
      await signedPhoto(
        x.after_photo_url
      );

    const child=
      children.find(
        c=>c.id===x.user_id
      );

    const started=
      x.started_at
        ?new Date(
          x.started_at
        ).toLocaleString('da-DK')
        :'—';

    const finished=
      x.finished_at
        ?new Date(
          x.finished_at
        ).toLocaleString('da-DK')
        :'—';

    rows.push(`
      <div class="item">
        <h4>
          ${esc(
            child?.display_name||
            'Barn'
          )}
          ·
          ${esc(
            x.task_bank?.name||
            'Opgave'
          )}
        </h4>

        <p>
          ${esc(
            x.task_bank?.description||
            ''
          )}
        </p>

        <small>
          <strong>Start:</strong>
          ${started}<br>

          <strong>Slut:</strong>
          ${finished}<br>

          <strong>Tidsforbrug:</strong>
          ${x.duration_minutes||0} min<br>

          <strong>Område:</strong>
          ${esc(x.area||'—')}<br>

          <strong>Beregnet bonus:</strong>
          ${fmt(x.calculated_amount)}
        </small>

        ${
          before
            ?`<div>
                <small>Før</small>
                <img class="photo"
                     src="${before}">
              </div>`
            :''
        }

        ${
          after
            ?`<div>
                <small>Efter</small>
                <img class="photo"
                     src="${after}">
              </div>`
            :''
        }

        <label>
          Godkendt beløb
          <input
            id="amt-${x.id}"
            type="number"
            step="1"
            value="${
              Math.round(
                Number(
                  x.calculated_amount||0
                )
              )
            }">
        </label>

        <div class="row">
          <button
            class="mini success"
            onclick="approveTask('${x.id}')">
            Godkend
          </button>

          <button
            class="mini danger"
            onclick="rejectTask('${x.id}')">
            Afvis
          </button>
        </div>
      </div>
    `);
  }

  $('pendingTasksList').innerHTML=
    rows.join('')
    ||
    '<div class="muted">Ingen afventende opgaver.</div>';
}

async function approveTask(id){
  const amount=Number(
    $(`amt-${id}`).value||0
  );

  const {error}=await sb
    .from('task_logs')
    .update({
      status:'approved',
      approved_amount:amount,
      approved_at:
        new Date().toISOString(),
      approved_by:profile.id
    })
    .eq('id',id);

  if(error)
    toast(error.message);
  else{
    toast('Bonus godkendt');
    await refreshAll();
  }
}

async function rejectTask(id){
  const {error}=await sb
    .from('task_logs')
    .update({
      status:'rejected',
      approved_amount:0,
      approved_at:
        new Date().toISOString(),
      approved_by:profile.id
    })
    .eq('id',id);

  if(error)
    toast(error.message);
  else{
    toast('Opgave afvist');
    await refreshAll();
  }
}

function renderChildrenSettings(){
  if(!$('childrenSettings')) return;

  $('childrenSettings').innerHTML=
    children.map(c=>`
      <div class="item">
        <h4>${esc(c.display_name)}</h4>

        <label>
          Grundbeløb pr. uge
          <input
            id="base-${c.id}"
            type="number"
            value="${
              Number(
                c.base_allowance||0
              )
            }">
        </label>

        <button
          class="mini secondary"
          onclick="saveBase('${c.id}')">
          Gem grundbeløb
        </button>
      </div>
    `).join('')
    ||
    '<div class="muted">Ingen børneprofiler.</div>';
}

async function saveBase(id){
  const v=Number(
    $(`base-${id}`).value||0
  );

  const {error}=await sb
    .from('profiles')
    .update({
      base_allowance:v
    })
    .eq('id',id);

  if(error)
    toast(error.message);
  else{
    toast('Grundbeløb gemt');
    await loadChildren();
    await renderOverview();
  }
}

function renderTaskBankAdmin(){
  if(!$('taskBankAdmin')) return;

  $('taskBankAdmin').innerHTML=
    allTasks.map(t=>`
      <div class="item">
        <label>
          Opgavens navn
          <input
            id="name-${t.id}"
            value="${esc(t.name)}">
        </label>

        <label>
          Kategori
          <input
            id="category-${t.id}"
            value="${esc(t.category)}">
        </label>

        <label>
          Beskrivelse
          <textarea
            id="description-${t.id}"
            rows="4">${esc(
              t.description||''
            )}</textarea>
        </label>

        <label>
          Type
          <input
            id="type-${t.id}"
            value="${esc(t.type||'')}">
        </label>

        <label>
          Billedkrav
          <select id="photo-${t.id}">
            ${[
              'Ingen',
              'Før',
              'Efter',
              'Før + efter'
            ].map(v=>`
              <option
                value="${v}"
                ${
                  String(
                    t.photo_requirement||
                    ''
                  ).toLowerCase()===
                  v.toLowerCase()
                    ?'selected'
                    :''
                }>
                ${v}
              </option>
            `).join('')}
          </select>
        </label>

        <label>
          Sværhedsgrad
          <input
            id="difficulty-${t.id}"
            value="${esc(
              t.difficulty||''
            )}">
        </label>

        <div class="row">
          <label>
            Kr/t
            <input
              id="rate-${t.id}"
              type="number"
              step="1"
              value="${
                Number(
                  t.hourly_rate||0
                )
              }">
          </label>

          <label>
            Startpris
            <input
              id="min-${t.id}"
              type="number"
              step="1"
              value="${
                Number(
                  t.start_price||0
                )
              }">
          </label>
        </div>

        <label>
          <input
            id="active-${t.id}"
            type="checkbox"
            ${t.active?'checked':''}
            style="width:auto">
          Opgaven er aktiv
        </label>

        <button
          class="primary"
          onclick="saveTaskDetails('${t.id}')">
          Gem opgave
        </button>
      </div>
    `).join('');
}

async function saveTaskDetails(id){
  const payload={
    name:
      $(`name-${id}`).value.trim(),
    category:
      $(`category-${id}`).value.trim(),
    description:
      $(`description-${id}`).value.trim(),
    type:
      $(`type-${id}`).value.trim(),
    photo_requirement:
      $(`photo-${id}`).value,
    difficulty:
      $(`difficulty-${id}`).value.trim(),
    hourly_rate:Number(
      $(`rate-${id}`).value||0
    ),
    start_price:Number(
      $(`min-${id}`).value||0
    ),
    active:
      $(`active-${id}`).checked
  };

  if(!payload.name){
    toast('Opgaven skal have et navn');
    return;
  }

  const {error}=await sb
    .from('task_bank')
    .update(payload)
    .eq('id',id);

  if(error){
    toast(error.message);
    return;
  }

  toast('Opgaven er gemt');

  await loadTaskBank();
  renderTaskBankAdmin();
}

async function addDeduction(){
  const uid=
    $('adminChildSelect')?.value;

  if(!uid){
    toast('Vælg et barn');
    return;
  }

  const type=$('deductionType').value;

  const amount=Number(
    $('deductionValue').value||0
  );

  const note=
    $('deductionNote').value.trim();

  const date=
    $('deductionDate').value||
    today();

  if(amount<=0){
    toast('Indtast et beløb');
    return;
  }

  const payload={
    user_id:uid,
    amount,
    note,
    start_date:date,
    repeat_rule:
      type==='one_time'
        ?'none'
        :type,
    active:true,
    created_by:profile.id
  };

  if(type==='monthly'){
    payload.day_of_month=
      Math.min(
        28,
        Math.max(
          1,
          Number(
            $('monthlyDay').value||1
          )
        )
      );
  }

  const {error}=await sb
    .from('deductions')
    .insert(payload);

  if(error)
    toast(error.message);
  else{
    $('deductionValue').value='';
    $('deductionNote').value='';

    toast('Fradrag oprettet');

    await refreshAll();
  }
}

async function renderChildSensitiveViews(){
  await Promise.all([
    renderOverview(),
    renderDeductions(),
    renderHistory(),
    renderAdminDuties()
  ]);
}

function switchTab(id){
  document
    .querySelectorAll('.tabpane')
    .forEach(x=>
      x.classList.add('hidden')
    );

  $(id)?.classList.remove('hidden');

  document
    .querySelectorAll(
      '.tabs button'
    )
    .forEach(b=>
      b.classList.toggle(
        'active',
        b.dataset.tab===id
      )
    );
}

function wireEvents(){
  document.addEventListener(
    'click',
    e=>{
      if(
        e.target.matches(
          '.tabs button[data-tab]'
        )
      ){
        switchTab(
          e.target.dataset.tab
        );
      }
    }
  );

  if($('loginBtn')){
    $('loginBtn').onclick=async()=>{
      try{
        const {data,error}=
          await sb.auth
            .signInWithPassword({
              email:
                $('email')
                  .value
                  .trim(),
              password:
                $('password').value
            });

        if(error) throw error;

        session=data.session;

        await loadProfile();

      }catch(e){
        $('loginMsg').textContent=
          e.message||
          'Login mislykkedes';
      }
    };
  }

  if($('logoutBtn')){
    $('logoutBtn').onclick=async()=>{
      await sb.auth.signOut();
      location.reload();
    };
  }

  if($('startTaskBtn'))
    $('startTaskBtn').onclick=
      startTask;

  if($('finishTaskBtn'))
    $('finishTaskBtn').onclick=
      finishTask;

  if($('addDeductionBtn'))
    $('addDeductionBtn').onclick=
      addDeduction;

  if($('deductionType')){
    $('deductionType').onchange=()=>{
      $('monthlyDayWrap')
        ?.classList
        .toggle(
          'hidden',
          $('deductionType').value
          !=='monthly'
        );
    };
  }

  if($('adminChildSelect')){
    $('adminChildSelect').onchange=
      renderChildSensitiveViews;
  }

  if($('taskSelect')){
    $('taskSelect').onchange=
      renderSelectedTaskDescription;
  }

  if($('assignDutyBtn')){
    $('assignDutyBtn').onclick=
      assignDuty;
  }
}

window.approveTask=approveTask;
window.rejectTask=rejectTask;
window.saveBase=saveBase;
window.saveTaskDetails=saveTaskDetails;
window.removeDuty=removeDuty;

if('serviceWorker' in navigator){
  navigator.serviceWorker
    .register('./service-worker.js');
}

boot();