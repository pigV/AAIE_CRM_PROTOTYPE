'use strict';

const INTEGRATION_WORKBENCH_TZ = 'Australia/Melbourne';
const INTEGRATION_WORKBENCH_METRICS = {signing:'签约学生',grants:'下签',offers:'OFFER'};
const INTEGRATION_WORKBENCH_REMINDERS = new Map();
const INTEGRATION_WORKBENCH_REMINDER_TABS = {
  open:'业务待办', today:'今日', overdue:'逾期', week:'近期待办',
  snoozed:'已延后', completed:'已完成', dismissed:'已忽略', manual:'手工提醒',
};
const INTEGRATION_WORKBENCH_END_STATES = new Set(['Completed','Dismissed','Cancelled']);
let integrationWorkbenchDemoClock = null;

function integrationWorkbenchBusinessDate(value) {
  const raw=String(value??'').trim();
  const local=/^(\d{4}-\d{2}-\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;
  const match=raw.match(local);
  if(match) {
    const date=new Date(match[1]+'T00:00:00Z');
    return Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==match[1]||
      (raw.length>10&&!Number.isFinite(Date.parse(raw)))?null:match[1];
  }
  if(!/^\d{4}-\d{2}-\d{2}[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return null;
  const date=new Date(raw);
  if(Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA',{
    timeZone:INTEGRATION_WORKBENCH_TZ,year:'numeric',month:'2-digit',day:'2-digit',
  }).format(date);
}
function integrationWorkbenchShift(day,days) {
  const date=new Date(day+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}
function integrationWorkbenchWindow(period, day=integrationWorkbenchBusinessDate(integrationWorkbenchNow().toISOString())) {
  const date=new Date(day+'T00:00:00Z');
  if(period==='month') {
    const start=day.slice(0,7)+'-01';
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth()+1);
    return {start,end:date.toISOString().slice(0,10)};
  }
  const start=integrationWorkbenchShift(day,1-(date.getUTCDay()||7));
  return {start,end:integrationWorkbenchShift(start,7)};
}
function integrationWorkbenchNow() { return integrationWorkbenchDemoClock||new Date(); }
function integrationWorkbenchActor() {
  if(typeof opActor==='function') return opActor();
  return {id:state.role,role:state.role,name:state.role};
}
function integrationWorkbenchCanSource(metric) {
  if(!integrationWorkbenchActor()) return false;
  if(metric==='signing') return finCan('contract');
  if(metric==='grants') return aaieAdmissionCanView('visa')&&
    (typeof opHasModule==='function'?opHasModule('visa'):moduleAllowed('visa'));
  if(metric==='offers') return moduleAllowed('students')&&aaieAdmissionCanView('offers')&&
    (typeof opHasModule!=='function'||opHasModule('offer'));
  return false;
}
function integrationWorkbenchCanReminders() {
  if(!integrationWorkbenchActor()) return false;
  if(typeof OP_ACCOUNT_MODULES!=='undefined'&&Object.hasOwn(OP_ACCOUNT_MODULES,'reminders')) return opHasModule('reminders');
  return moduleAllowed('reminders');
}
function integrationWorkbenchRecordId(student,cycle,id) { return [student,cycle||'',id].join('~'); }
function integrationWorkbenchRouteString(...parts) { return parts.map(part=>encodeURIComponent(part)).join('/'); }
function integrationWorkbenchSourceRoute(row) {
  if(row.metric==='signing') return finContractRoute('signing',row.recordId);
  if(row.legacy) return integrationWorkbenchRouteString('student',row.student.id,'offers',row.cycle||'');
  return integrationWorkbenchRouteString('admissions',row.student.id,row.metric==='grants'?'visa':'offers',row.cycle);
}
function integrationWorkbenchRecordRoute(row) {
  return integrationWorkbenchRouteString('dashboard','record',row.metric,row.key);
}
function integrationWorkbenchStudents() {
  return DEMO.students.filter(student=>!student.deleted_at&&!student.deletedAt);
}
function integrationWorkbenchContracts() {
  return integrationWorkbenchStudents().flatMap(student=>(stuDetail(student.id)?.contracts||[]).map(contract=>({
    metric:'signing',student,source:contract,recordId:contract.id,cycle:contract.cycleId?String(contract.cycleId):'',
    key:integrationWorkbenchRecordId(student.id,contract.cycleId,contract.id),
    title:typeof finContractName==='function'?finContractName(contract):contract.contract_type,
    date:integrationWorkbenchBusinessDate(contract.fullyExecutedAt||contract.fully_executed_at),
  })));
}
function integrationWorkbenchAdmissionRows(metric) {
  if(typeof AAIE_ADMISSIONS==='undefined') return [];
  const students=new Map(integrationWorkbenchStudents().map(student=>[student.id,student]));
  return [...AAIE_ADMISSIONS].flatMap(([key,record])=>{
    const [sid,cycle]=key.split('/');
    const student=students.get(sid);
    const detail=student&&stuDetail(sid);
    if(!detail||!stuCycles(student,detail).some(row=>String(row.id)===cycle)) return [];
    return (metric==='grants'?record.visas:record.offers).map(source=>({
      metric,student,cycle,source,recordId:source.id,key:integrationWorkbenchRecordId(sid,cycle,source.id),
      title:metric==='grants'?'签证案件 · Subclass '+source.subclass:source.name,
      date:integrationWorkbenchBusinessDate(metric==='grants'?source.resultDate:(source.receivedAt||source.date)),
    }));
  });
}
function integrationWorkbenchGroup(metric,rows) {
  const sorted=rows.slice().sort((a,b)=>b.date.localeCompare(a.date)||String(b.recordId).localeCompare(String(a.recordId),'en',{numeric:true}));
  if(metric==='offers') return [...new Map(sorted.map(row=>[row.key,row])).values()].map(row=>[row]);
  const grouped=new Map();
  for(const row of sorted) {
    if(!grouped.has(row.student.id)) grouped.set(row.student.id,new Map());
    grouped.get(row.student.id).set(row.key,row);
  }
  return [...grouped.values()].map(group=>[...group.values()]);
}
function integrationWorkbenchMetric(metric,period) {
  const window=integrationWorkbenchWindow(period);
  if(!integrationWorkbenchCanSource(metric)) return {window,groups:[]};
  let rows;
  if(metric==='signing') {
    rows=integrationWorkbenchContracts().filter(({source,cycle})=>source.status==='FullyExecuted'&&
      (cycle||source.contract_type==='TransferApplicationContract')&&!source.deleted_at&&!source.voided_at);
  } else {
    rows=integrationWorkbenchAdmissionRows(metric).filter(({source})=>metric==='grants'?
      source.status==='granted'&&String(source.subclass)==='500'&&!source.parent&&Boolean(source.resultDate):
      source.state!=='INVALID_RECORD'&&!source.invalid&&!source.deleted_at&&!!source.file);
  }
  return {window,groups:integrationWorkbenchGroup(metric,rows.filter(row=>row.date&&row.date>=window.start&&row.date<window.end))};
}
function integrationDashboardHTML() {
  const cards=[];
  for(const metric of Object.keys(INTEGRATION_WORKBENCH_METRICS).filter(integrationWorkbenchCanSource)) {
    const periods=metric==='offers'?['week']:['week','month'];
    for(const period of periods) {
      const {groups}=integrationWorkbenchMetric(metric,period);
      cards.push(`<a class="aaie-queue-row" href="#dashboard/metrics/${metric}/${period}">
        <span>${period==='week'?'本周':'本月'}${esc(INTEGRATION_WORKBENCH_METRICS[metric])}</span>
        <strong>${groups.length} ${metric==='offers'?'份':'人'}</strong></a>`);
    }
  }
  const metrics=cards.length?finCard('签约、Offer 与下签',
    `<div class="aaie-stage-grid">${cards.join('')}</div>`):'';
  const reminders=integrationWorkbenchCanReminders()?finCard('业务来源提醒',
    `<p>当前有 ${integrationReminderCount()} 条可办理的来源提醒。</p>`,link('查看业务提醒','reminders')):'';
  return '<div class="integration-workbench">'+metrics+reminders+'</div>';
}
function integrationWorkbenchMetricPage(metric,period) {
  if(!Object.hasOwn(INTEGRATION_WORKBENCH_METRICS,metric)||!['week','month'].includes(period)||metric==='offers'&&period!=='week') {
    return finHeader('没有这个统计期间','请从工作台选择受支持的指标。',link('返回工作台','dashboard'));
  }
  if(!integrationWorkbenchCanSource(metric)) return denied();
  const {window,groups}=integrationWorkbenchMetric(metric,period);
  const rows=groups.map(group=>[
    esc(group[0].student.name+' · '+group[0].student.id),esc(group[0].date),
    group.map(row=>`<div>${link(esc(row.title+' · '+row.recordId),integrationWorkbenchRecordRoute(row),'small')}
      <small>${esc(row.date+' · '+(row.cycle?'第 '+row.cycle+' 轮':'未关联轮次'))}</small></div>`).join(''),
  ]);
  const tabs=(metric==='offers'?['week']:['week','month']).map(key=>
    link(key==='week'?'本周':'本月','dashboard/metrics/'+metric+'/'+key,key===period?'primary':'')).join('');
  const unit=metric==='offers'?'份':'人';
  return finHeader((period==='week'?'本周':'本月')+INTEGRATION_WORKBENCH_METRICS[metric],
    `澳大利亚墨尔本 · ${window.start} 至 ${integrationWorkbenchShift(window.end,-1)} · 共 ${groups.length} ${unit}`,
    link('返回工作台','dashboard')+tabs)+finCard('统计明细',finTable(['学生','最近日期','来源记录及轮次'],rows));
}
function integrationWorkbenchRecordPage(metric,key) {
  if(!integrationWorkbenchCanSource(metric)) return denied();
  const records=metric==='signing'?integrationWorkbenchContracts():integrationWorkbenchAdmissionRows(metric);
  const row=records.find(item=>item.key===key);
  if(!row) return finHeader('来源记录不可用','请从业务明细重新定位。',link('返回工作台','dashboard'));
  const source=row.source;
  const status=metric==='signing'?finContractStatus(source):
    ({accepted:'已接受文件',received:'已收到',withdrawn:'已撤回',granted:'已获签',refused:'拒签',lodged:'等待决定'})[source.status]||source.status;
  const proof=metric==='signing'?source.finalDocument||source.signedFile:metric==='grants'?source.resultFile:source.file;
  return finHeader(row.title,row.student.name+' · '+row.student.id,link('打开业务记录',integrationWorkbenchSourceRoute(row),'primary')+
    link('返回工作台','dashboard'))+finCard('业务来源',finTable(['属性','记录'],[
      ['学生',esc(row.student.id)],['记录编号',esc(row.recordId)],['申请轮次',esc(row.cycle||'未关联')],
      ['业务日期',esc(row.date||'—')],['当前状态',badge(status)],['当前文件',esc(proof||'—')],
    ]));
}

function integrationWorkbenchOwner(student) {
  if(typeof opAccounts!=='undefined') {
    return opAccounts.find(account=>account.active&&!account.deleted&&
      (account.id===student.consultant_id||account.name===student.owner))||
      opAccounts.find(account=>account.active&&!account.deleted&&account.role==='管理员');
  }
  return {id:'管理员',name:'管理员'};
}
function integrationWorkbenchWorkflowDay(value) {
  if(/^\d{2}\/\d{2}\/\d{4}$/.test(String(value))) {
    const [day,month,year]=value.split('/');
    return integrationWorkbenchBusinessDate(year+'-'+month+'-'+day);
  }
  return integrationWorkbenchBusinessDate(value);
}
function integrationWorkbenchLegacyOffers() {
  return integrationWorkbenchStudents().flatMap(student=>(stuDetail(student.id)?.offers||[]).filter(source=>
    source.document_type==='Offer'&&!source.deleted_at&&!source.invalid).map(source=>({
      metric:'offers',student,source,recordId:source.id,cycle:source.cycleId||'',legacy:true,
      key:integrationWorkbenchRecordId(student.id,source.cycleId,source.id),title:source.school_name,
      date:integrationWorkbenchWorkflowDay(source.offer_date),
    })));
}
function integrationWorkbenchWithdrawn(student,cycle) {
  if(!cycle) return false;
  const detail=stuDetail(student.id);
  const row=detail&&stuCycles(student,detail).find(item=>String(item.id)===String(cycle));
  return row?.status==='closed' && ['withdrawn','cancelled','cancel'].includes(row.outcome);
}
function integrationWorkbenchAlreadySigned(row) {
  const contract=row.source;
  return ['ParentSigned','FullyExecuted','Signed'].includes(contract.status)||Boolean(contract.signed_at||
    contract.fullyExecutedAt||contract.signedFile||contract.finalDocument||
    (typeof AAIE_INTAKE!=='undefined'&&AAIE_INTAKE.contractLinks.some(item=>item.contract===contract&&item.signedAt)));
}
function integrationWorkbenchOfferAccepted({source}) {
  return source.accepted===true||
    ['accepted','offeraccepted','signed','signed_received'].includes(String(source.status||source.offer_status||'').toLowerCase())||
    Boolean(source.signedFile||source.signed_offer_file_path||source.accepted_date);
}
function integrationWorkbenchReminders() {
  const stamp=integrationWorkbenchNow().toISOString();
  const today=integrationWorkbenchBusinessDate(stamp);
  const contracts=integrationWorkbenchContracts();
  const offers=[...integrationWorkbenchAdmissionRows('offers'),...integrationWorkbenchLegacyOffers()];
  const offerScope=row=>row.student.id+'/'+(row.cycle||'1');
  const accepted=new Set(offers.filter(integrationWorkbenchOfferAccepted).map(offerScope));
  const contractMap=new Map(contracts.map(row=>[row.key,row]));
  const offerMap=new Map(offers.map(row=>[row.key,row]));
  const eligible=new Set();
  function show(row,kind,title,due,trigger=due) {
    const key=[row.metric,row.key,kind,kind==='offer-expiry'?trigger:''].join('|');
    eligible.add(key);
    const cycle = stuDetail(row.student.id)?.cycles?.find(item=>String(item.id)===String(row.cycle));
    const caseOwner = cycle?.transferSource ? stuTransferCaseOwner(row.student.id,row.cycle) : '';
    const assignee = caseOwner ? opAccounts.find(account=>account.active && !account.deleted && account.name===caseOwner) :
      integrationWorkbenchOwner(row.student);
    if(!INTEGRATION_WORKBENCH_REMINDERS.has(key)) {
      INTEGRATION_WORKBENCH_REMINDERS.set(key,{
        key,kind,title,row,due,trigger,status:'Pending',assignee:assignee?.id,owner:assignee?.name||'未指派',
        created:stamp,history:[{at:stamp,note:'业务来源符合提醒条件'}],
      });
    } else {
      const existing=INTEGRATION_WORKBENCH_REMINDERS.get(key);
      existing.row=row;
      if (caseOwner && existing.assignee!==assignee?.id && !INTEGRATION_WORKBENCH_END_STATES.has(existing.status)) {
        existing.assignee=assignee?.id;
        existing.owner=assignee?.name||'未指派';
        existing.history.push({at:stamp,note:'随转学案件负责人变更'});
      }
      if(kind!=='contract-sent') {existing.due=due;existing.trigger=trigger;}
    }
  }
  for(const row of contracts) {
    const contract=row.source;
    if(!['Sent','Published'].includes(contract.status)||integrationWorkbenchAlreadySigned(row)||
      contract.voided_at||contract.deleted_at||integrationWorkbenchWithdrawn(row.student,row.cycle)) continue;
    const signedLink=typeof AAIE_INTAKE!=='undefined'?AAIE_INTAKE.contractLinks.find(item=>item.id===contract.signingLink):null;
    const sentEvent=signedLink?.events?.find(item=>item.label==='生成签署链接');
    const sent=integrationWorkbenchWorkflowDay(sentEvent?.time||contract.sent_at||contract.updated_at||contract.generated_at||contract.created_at);
    if(sent) {
      const due=integrationWorkbenchShift(sent,3);
      if(due<=today) show(row,'contract-sent','家长合同待签署',due);
    }
  }
  for(const row of offers) {
    if(!row.date||row.date>today||accepted.has(offerScope(row))||integrationWorkbenchWithdrawn(row.student,row.cycle)||
      row.source.state==='INVALID_RECORD'||row.source.invalid||row.source.deleted_at||
      ['withdrawn','rejected','expired','cancelled'].includes(String(row.source.status||'').toLowerCase())) continue;
    const expiry=integrationWorkbenchWorkflowDay(row.source.expiry||row.source.expiryDate||row.source.offer_expiry_date);
    if(!expiry) show(row,'offer-no-expiry','Offer 缺少过期时间',row.date);
    else for(const days of [14,7,3,1]) {
      const trigger=integrationWorkbenchShift(expiry,-days);
      if(trigger>=row.date) show(row,'offer-expiry','Offer 到期前 '+days+' 天提醒',expiry,trigger);
    }
  }
  for(const entry of INTEGRATION_WORKBENCH_REMINDERS.values()) {
    if(INTEGRATION_WORKBENCH_END_STATES.has(entry.status)) continue;
    const row=entry.row.metric==='signing'?contractMap.get(entry.row.key):offerMap.get(entry.row.key);
    if(row) entry.row=row;
    let reason='';
    if(row?.metric==='signing'&&integrationWorkbenchAlreadySigned(row)) reason='来源合同已记录家长签署。';
    if(row?.metric==='offers'&&accepted.has(offerScope(row))) reason='该学生已在同轮确认接受或签回 Offer。';
    if(reason) {
      entry.status='Completed'; entry.snooze=null; entry.history.push({at:stamp,note:reason});
    } else if(!eligible.has(entry.key)) {
      if(!row||row.source.invalid||row.source.state==='INVALID_RECORD'||row.source.voided_at||row.source.deleted_at||
        ['voided','deleted','revoked','cancelled'].includes(String(row.source.status||'').toLowerCase())||
        integrationWorkbenchWithdrawn(row.student,row.cycle)) {
        entry.status='Cancelled'; entry.snooze=null; entry.history.push({at:stamp,note:'来源已撤销、失效或所属档案已不存在。'});
      } else if(entry.kind==='offer-no-expiry'&&integrationWorkbenchWorkflowDay(row.source.expiry||row.source.expiryDate||row.source.offer_expiry_date)) {
        entry.status='Completed'; entry.snooze=null; entry.history.push({at:stamp,note:'来源已经补充有效期。'});
      }
    }
  }
  return [...INTEGRATION_WORKBENCH_REMINDERS.values()];
}
function integrationWorkbenchVisible(entry) {
  const actor=integrationWorkbenchActor();
  return integrationWorkbenchCanReminders()&&integrationWorkbenchCanSource(entry.row.metric)&&
    (['管理员','经理'].includes(actor.role)||entry.assignee===actor.id);
}
function integrationWorkbenchEffective(entry) {
  if(INTEGRATION_WORKBENCH_END_STATES.has(entry.status)) return entry.status;
  const now=integrationWorkbenchNow();
  if(entry.snooze&&new Date(entry.snooze)>now) return 'Snoozed';
  const today=integrationWorkbenchBusinessDate(now.toISOString());
  if(entry.due<today) return 'Overdue';
  if(entry.trigger<=today) return 'Due';
  return 'Pending';
}
const INTEGRATION_WORKBENCH_REMINDER_STATUS={
  Due:'今日到期／可处理',Overdue:'逾期',Pending:'等待提醒日',Snoozed:'已延后',
  Completed:'已完成',Dismissed:'已忽略',Cancelled:'已取消',
};
function integrationReminderCount() {
  if(!integrationWorkbenchCanReminders()) return 0;
  return integrationWorkbenchReminders().filter(entry=>integrationWorkbenchVisible(entry)&&
    ['Due','Overdue'].includes(integrationWorkbenchEffective(entry))).length;
}
function integrationWorkbenchAudit(action,entry,detail) {
  if(typeof opEvent==='function') opEvent('reminders',action,entry.key,detail);
}
function integrationWorkbenchMelbourneInstant(local) {
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)||!integrationWorkbenchBusinessDate(local)) return null;
  const localEpoch=Date.parse(local+':00Z');
  if(!Number.isFinite(localEpoch)) return null;
  const formatter=new Intl.DateTimeFormat('en-CA',{
    timeZone:INTEGRATION_WORKBENCH_TZ,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  });
  const wall=instant=>{
    const parts=Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part=>[part.type,part.value]));
    return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
  };
  let utc=localEpoch;
  for(let iteration=0;iteration<3;iteration++) utc+=localEpoch-Date.parse(wall(utc)+':00Z');
  return wall(utc)===local?new Date(utc):null;
}
function integrationWorkbenchSnooze(now,value) {
  const minutes={m30:30,h1:60,h3:180,d2:2880};
  if(value==='tomorrow') {
    const today=integrationWorkbenchBusinessDate(now.toISOString());
    return integrationWorkbenchMelbourneInstant(integrationWorkbenchShift(today,1)+'T09:00');
  }
  if(!Object.hasOwn(minutes,value)) throw new Error('请选择有效的延后时间。');
  return new Date(now.getTime()+minutes[value]*60000);
}
function integrationWorkbenchMutate(key,action,value) {
  const entry=integrationWorkbenchReminders().find(row=>row.key===key);
  if(!entry||!integrationWorkbenchVisible(entry)||!writable()) throw new Error('当前账户不能处理此提醒。');
  if(INTEGRATION_WORKBENCH_END_STATES.has(entry.status)) return '提醒已处理，状态保持不变。';
  const now=integrationWorkbenchNow(), stamp=now.toISOString();
  if(action==='snooze'||(action==='open'&&entry.kind==='contract-sent')) {
    const repeat=action==='open'?'d2':value;
    const until=integrationWorkbenchSnooze(now,repeat);
    entry.snooze=until.toISOString();
    entry.status='Snoozed';
    entry.history.push({at:stamp,note:action==='open'?'已查看来源，按合同提醒间隔延后。':'已延后至 '+entry.snooze});
    integrationWorkbenchAudit(action==='open'?'查看合同提醒并延后':'延后业务提醒',entry,entry.snooze);
  } else if(action==='open') {
    entry.history.push({at:stamp,note:'已打开来源。'});
    integrationWorkbenchAudit('打开提醒来源',entry,entry.row.recordId);
  } else if(['complete','dismiss'].includes(action)) {
    const status=action==='complete'?'Completed':'Dismissed';
    const detail=action==='complete'?'工作人员标为已完成。':'工作人员忽略此提醒。';
    for(const related of INTEGRATION_WORKBENCH_REMINDERS.values()) {
      if(related.row.key===entry.row.key&&related.kind===entry.kind&&
        !INTEGRATION_WORKBENCH_END_STATES.has(related.status)) {
        related.status=status;related.snooze=null;related.history.push({at:stamp,note:detail});
      }
    }
    integrationWorkbenchAudit('处理业务提醒',entry,detail);
  }
  if(action==='open') location.hash=integrationWorkbenchSourceRoute(entry.row);
}
function integrationWorkbenchReminderActions(entry) {
  if(INTEGRATION_WORKBENCH_END_STATES.has(entry.status)||!writable()) return link('查看来源',integrationWorkbenchSourceRoute(entry.row));
  const snooze=finButton('稍后提醒',()=>finForm('延后来源提醒',
    '<label>延后时间<select name="delay"><option value="m30">30 分钟</option><option value="h1">1 小时</option>'+
    '<option value="h3">3 小时</option><option value="tomorrow">明日上午 9 点</option></select></label>',
    data=>integrationWorkbenchMutate(entry.key,'snooze',data.delay),'确认延后'));
  const close=finButton('标为完成',()=>{integrationWorkbenchMutate(entry.key,'complete');render();});
  const ignore=finButton('忽略',()=>{integrationWorkbenchMutate(entry.key,'dismiss');render();});
  const open=finButton('打开来源',()=>integrationWorkbenchMutate(entry.key,'open'));
  return open+snooze+close+ignore;
}
function integrationWorkbenchClockControl() {
  if(integrationWorkbenchActor()?.role!=='管理员') return '';
  const now=integrationWorkbenchNow();
  const today=integrationWorkbenchBusinessDate(now.toISOString());
  const configure=finButton('设定演练时间',()=>finForm('墨尔本演练时钟',
    inputField('本地日期与时间','clock',today+'T10:00',{type:'datetime-local',required:true}),data=>{
      if(integrationWorkbenchActor()?.role!=='管理员') throw new Error('需要管理员权限。');
      const chosen=integrationWorkbenchMelbourneInstant(data.clock);
      if(!chosen) throw new Error('请选择在墨尔本存在的日期与时间。');
      integrationWorkbenchDemoClock=chosen;
    }));
  return configure+(integrationWorkbenchDemoClock?finButton('恢复当前时间',()=>{
    if(integrationWorkbenchActor()?.role!=='管理员') throw new Error('需要管理员权限。');
    integrationWorkbenchDemoClock=null;
    render();
  }):'');
}
function integrationWorkbenchReminderPage(tab,key) {
  if(!integrationWorkbenchCanReminders()) return denied();
  const items=integrationWorkbenchReminders().filter(integrationWorkbenchVisible);
  if(tab==='source') {
    const item=items.find(row=>row.key===key);
    if(!item) return finHeader('找不到可查看的提醒','请返回提醒中心重新选择。',link('返回提醒','reminders'));
    return finHeader(item.title,item.row.student.name+' · '+item.row.student.id,link('返回提醒','reminders'))+
      finCard('提醒来源',finTable(['业务','记录','轮次','截止日','状态'],[[esc(item.row.title),esc(item.row.recordId),
        esc(item.row.cycle||'—'),esc(item.due),badge(INTEGRATION_WORKBENCH_REMINDER_STATUS[integrationWorkbenchEffective(item)])]]),
      integrationWorkbenchReminderActions(item))+finCard('处理历史',finTable(['墨尔本日期','结果'],item.history.map(event=>[
        esc(integrationWorkbenchBusinessDate(event.at)),esc(event.note),
      ])));
  }
  const active=Object.hasOwn(INTEGRATION_WORKBENCH_REMINDER_TABS,tab)?tab:'open';
  const tabs=Object.entries(INTEGRATION_WORKBENCH_REMINDER_TABS).map(([id,label])=>
    link(label,'reminders/'+id,id===active?'primary':'')).join('');
  const today=integrationWorkbenchBusinessDate(integrationWorkbenchNow().toISOString());
  const filters={
    open:state=>['Overdue','Due','Pending'].includes(state),
    today:(state,item)=>['Overdue','Due','Pending'].includes(state)&&(state==='Due'||item.due===today),
    overdue:state=>state==='Overdue',
    week:(state,item)=>['Overdue','Due','Pending'].includes(state)&&item.due>=today&&item.due<=integrationWorkbenchShift(today,7),
    snoozed:state=>state==='Snoozed',completed:state=>state==='Completed',dismissed:state=>state==='Dismissed',
  };
  const heading=finHeader('提醒中心','从合同、Offer 和人工待办查看原因、归属与处理进度。',integrationWorkbenchClockControl());
  if(active==='manual') return heading+'<div class="head-actions">'+tabs+'</div>'+reminders();
  const rows=items.filter(item=>filters[active](integrationWorkbenchEffective(item),item)).sort((a,b)=>a.trigger.localeCompare(b.trigger)).map(item=>[
    link(item.title,integrationWorkbenchRouteString('reminders','source',item.key),'small'),
    esc(item.row.student.name+' · '+item.row.student.id),esc(item.row.recordId),esc(item.owner),esc(item.due),
    badge(INTEGRATION_WORKBENCH_REMINDER_STATUS[integrationWorkbenchEffective(item)]),integrationWorkbenchReminderActions(item),
  ]);
  return heading+`<div class="head-actions">${tabs}</div>`+
    finCard('来源提醒 · '+INTEGRATION_WORKBENCH_REMINDER_TABS[active],finTable(['内容','学生','来源编号','负责人','截止日','状态','操作'],rows))+
    `<p class="muted">当前业务日期 ${esc(today)}（墨尔本）。家长签后等待 AAIE 归档的记录可从工作台阶段查看。</p>`;
}
function integrationWorkbenchRoute(key,tab,id,detail) {
  if(key==='dashboard'&&['metrics','record'].includes(tab)) {
    if(!moduleAllowed('dashboard')) return denied();
    return tab==='metrics'?integrationWorkbenchMetricPage(id,detail):integrationWorkbenchRecordPage(id,detail);
  }
  if(key==='reminders') return integrationWorkbenchReminderPage(tab,id);
  return null;
}
