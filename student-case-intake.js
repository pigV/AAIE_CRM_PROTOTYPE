'use strict';

const TRANSFER_INTAKE_TYPE = 'TransferApplicationContract';
const TRANSFER_INTAKE_SOURCE_NAMES = {new_transfer:'新学生转学',aaie_existing:'AAIE 在读学生'};
const TRANSFER_INTAKE_RATES = Object.freeze({
  new_transfer:Object.freeze({id:'DEMO-TRANSFER-NEW-V1',cents:240000}),
  aaie_existing:Object.freeze({id:'DEMO-TRANSFER-EXISTING-V1',cents:120000}),
});
const TRANSFER_INTAKE_INACTIVE = new Set(['Voided','Deleted','Revoked','Superseded','Withdrawn']);
const TRANSFER_INTAKE_YEAR_LEVELS = Array.from({length:12},(_, index)=>'Year '+(index+1));
const TRANSFER_INTAKE_TERMS = Array.from({length:4},(_, index)=>'Term '+(index+1));

function studentTransferIntakeRoute(studentId, cycleId) {
  return ['casework','transfer',studentId,cycleId].filter(Boolean).map(encodeURIComponent).join('/');
}

function studentTransferIntakeCanWrite() {
  const actor = opActor();
  return ['管理员','经理','顾问'].includes(actor?.role) &&
    opHasModule('students',actor) && opHasModule('student-cases',actor);
}

function studentTransferIntakeStudent(student, detail) {
  if (!student || !detail || stuDetail(student.id) !== detail || studentById(student.id) !== student ||
      student.type === '高等教育' || detail.profile?.application_service === 'visa_only') {
    throw new Error('此学生档案不能建立中小学转学记录。');
  }
}

function studentTransferIntakeOwnCycle(row, cycle) {
  const id = row.cycleId ?? row.applicationCycleId ?? row.application_cycle_id;
  return id != null && String(id) === String(cycle.id);
}

function studentTransferIntakeInitialIsEmpty(student, detail, cycle) {
  if (cycle.type !== 'initial' || cycle.caseId || cycle.sourceStudentCaseId) return false;
  const record = AAIE_ADMISSIONS.get(student.id+'/'+cycle.id);
  const collections = ['reports','applications','offers','acceptances','payments','documents','visas','higherPlans','higherApplications'];
  if (collections.some(key=>record?.[key]?.length)) return false;
  const studentRecords = ['plans','offers','coe','visas','payments'];
  if (studentRecords.some(key=>detail[key]?.some(row=>studentTransferIntakeOwnCycle(row,cycle) ||
      (stuCycles(student,detail).length === 1 && (row.cycleId ?? row.applicationCycleId ?? row.application_cycle_id) == null)))) return false;
  const finance = FIN_BILLING.cases.get('CASE-'+student.id+'-'+cycle.id);
  return !finance?.fees.length && !finance?.payments.length &&
    !finBillingHistoryFor(student.id,cycle.id).length;
}

function studentTransferIntakeCurrent(detail) {
  const current = detail.enrolment?.current;
  return (Array.isArray(current) ? current : [current]).filter(Boolean);
}

function studentTransferIntakeConfirmedCurrent(detail) {
  const rows = studentTransferIntakeCurrent(detail);
  return rows.length === 1 && rows[0].id && rows[0].confirmedAt && rows[0].confirmedBy ? rows[0] : null;
}

function studentTransferIntakeSources(student, detail) {
  const forms = stuParentLinks().filter(row=>row.student === student.id && row.type === 'new_student_transfer' &&
    row.submittedAt && !row.revokedAt && !row.invalidatedAt && row.status === 'Submitted');
  const current = studentTransferIntakeConfirmedCurrent(detail);
  const historical = current ? stuCycles(student,detail).filter(cycle=>cycle.type === 'initial' &&
    cycle.educationStream !== 'higher_education') : [];
  const existing = historical.flatMap(cycle=>{
    const contracts = detail.contracts.filter(row=>studentTransferIntakeOwnCycle(row,cycle) &&
      row.status === 'FullyExecuted' && ['NewInternationalStudentContract','LocalStudentApplicationContract'].includes(row.contract_type))
      .map(row=>({id:row.id,label:'已签普通合同 '+row.id}));
    const record = AAIE_ADMISSIONS.get(student.id+'/'+cycle.id);
    const privateApps = (record?.applications || []).filter(row=>row.kind === 'private' &&
      ['submitted','offer_received','rejected','no_place_or_closed','withdrawn'].includes(row.status))
      .map(row=>({id:'APP-'+cycle.id+'-'+row.id,label:'已递交私校申请 · '+row.name}));
    const publicGroups = (record?.reports || []).filter(row=>row.sector === 'public' && row.group === 'submitted')
      .map(row=>({id:'GROUP-'+cycle.id+'-'+row.id,label:'已递交公校申请组 '+row.id}));
    return [...contracts,...privateApps,...publicGroups].map(item=>({
      classification:'aaie_existing',evidenceId:item.id,enrolmentId:current.id,ordinaryCycleId:cycle.id,
      label:item.label+' · 当前学籍 '+current.id,
    }));
  });
  return {conflicting:forms.length > 0 && existing.length > 0, options:[
    ...forms.map(form=>({classification:'new_transfer',evidenceId:form.id,label:'已提交转学报名 '+form.id})),
    ...existing,
  ]};
}

function studentTransferIntakeEvidence(student, detail, evidenceId) {
  const {conflicting,options} = studentTransferIntakeSources(student,detail);
  if (conflicting) throw new Error('已提交转学报名与已有在读及历史申请证据冲突，请核对来源。');
  const matches = options.filter(row=>String(row.evidenceId) === String(evidenceId));
  if (matches.length !== 1) throw new Error('报名或历史证据的归属无效，请核对学生和来源。');
  return matches[0];
}

function studentTransferIntakeLatest(detail) {
  const latest = detail.contracts.find(row=>row.contract_type === TRANSFER_INTAKE_TYPE &&
    !['Voided','Deleted'].includes(row.status));
  return latest && !TRANSFER_INTAKE_INACTIVE.has(latest.status) ? latest : null;
}

function studentTransferIntakeRate(detail, classification) {
  const rule = TRANSFER_INTAKE_RATES[classification];
  if (!rule || detail.transferPricing?.status === 'unavailable') {
    throw new Error('没有生效且唯一的转学收费规则。');
  }
  return rule;
}

function studentTransferIntakeIsManaged(contract) {
  return contract?.contract_type === TRANSFER_INTAKE_TYPE && Boolean(contract.transferIntake);
}

function studentTransferIntakeRequireSignable(student, detail, contract) {
  studentTransferIntakeStudent(student,detail);
  const authority = contract?.transferIntake;
  if (!detail.contracts.includes(contract) || contract !== studentTransferIntakeLatest(detail) ||
      contract.contract_type !== TRANSFER_INTAKE_TYPE || authority?.studentId !== student.id ||
      authority.contractId !== contract.id || authority.state !== 'verified' || contract.cycleId) {
    throw new Error('合同归属不匹配，或来源已被使用。');
  }
  const evidence = studentTransferIntakeEvidence(student,detail,authority.evidenceId);
  if (evidence.classification !== authority.classification || evidence.enrolmentId !== authority.enrolmentId ||
      evidence.ordinaryCycleId !== authority.ordinaryCycleId) throw new Error('报名或历史来源已变化，请复核合同。');
  const rate = studentTransferIntakeRate(detail,authority.classification);
  if (rate.id !== authority.ruleVersion || contract.currency !== 'AUD' ||
      finBillingMinor(contract.fee,'合同费用') !== rate.cents ||
      finBillingMinor(contract.discount,'优惠金额',{zero:true}) !== 0) {
    throw new Error('签约费用与转学收费规则不符。');
  }
  return authority;
}

function studentTransferIntakeContractWrite() {
  return studentTransferIntakeCanWrite() && ['管理员','经理'].includes(opActor()?.role) && finCan('contract');
}

function studentTransferIntakeGenerate(student, detail, evidenceId) {
  if (!studentTransferIntakeContractWrite()) throw new Error('当前账号无权核对转学来源或生成合同。');
  studentTransferIntakeStudent(student,detail);
  const evidence = studentTransferIntakeEvidence(student,detail,evidenceId);
  if (stuCycles(student,detail).some(cycle=>cycle.type === 'transfer' && cycle.status === 'active')) {
    throw new Error('已有进行中的转学记录。');
  }
  const latest = studentTransferIntakeLatest(detail);
  if (latest && !latest.cycleId) {
    if (!studentTransferIntakeIsManaged(latest)) throw new Error('请先核对现有转学合同。');
    studentTransferIntakeRequireSignable(student,detail,latest);
    if (latest.transferIntake.evidenceId !== evidence.evidenceId) throw new Error('现有合同已保存不同来源，请核对合同归属。');
    return latest;
  }
  if (detail.contracts.some(row=>row.transferIntake?.state === 'consumed' &&
      row.transferIntake.evidenceId === evidence.evidenceId && evidence.classification === 'new_transfer')) {
    throw new Error('此转学报名已被使用。');
  }
  const rate = studentTransferIntakeRate(detail,evidence.classification);
  const id = 'CON-'+student.id+'-TRANSFER-'+(detail.contracts.length+1);
  const at = new Date().toISOString();
  const templateSnapshot = finContractTemplateSnapshot(TRANSFER_INTAKE_TYPE);
  const fee = (rate.cents/100).toFixed(2);
  templateSnapshot.fee = fee;
  const contract = {
    id,contract_type:TRANSFER_INTAKE_TYPE,status:'Draft',version:'v1',currency:'AUD',
    fee,discount:'0.00',payment_method:'支付宝',
    file_name:id+'.pdf',created_at:at.slice(0,10),signed_at:'',templateSnapshot,
    service_scopes:['school_transfer_planning_and_application','application_process_guidance_and_coordination'],
    transferSourceVerified:true,
    transferIntake:Object.freeze({id:'SOURCE-'+id,studentId:student.id,contractId:id,
      ...evidence,ruleVersion:rate.id,state:'verified',by:opActor().name,at}),
  };
  detail.contracts.unshift(contract);
  finContractNote(detail,contract,'核对转学来源并生成合同',evidence.evidenceId,rate.id);
  return contract;
}

function studentTransferIntakeEligibility(student, detail, contractId) {
  if (!studentTransferIntakeCanWrite()) throw new Error('当前账号没有创建转学案件的权限。');
  studentTransferIntakeStudent(student,detail);
  const cycles = stuCycles(student,detail);
  if (cycles.some(cycle=>cycle.type === 'transfer' && cycle.status === 'active')) throw new Error('已有进行中的转学记录，不能重复建立。');
  const active = cycles.filter(cycle=>cycle.status === 'active');
  if (active.length > 1 || active.some(cycle=>!studentTransferIntakeInitialIsEmpty(student,detail,cycle))) {
    throw new Error('已有进行中的申请周期及业务事实，不能接管。');
  }
  const contract = studentTransferIntakeLatest(detail);
  if (contract?.id !== contractId || !studentTransferIntakeIsManaged(contract)) throw new Error('当前有效转学合同归属不匹配。');
  if (contract.status !== 'FullyExecuted' || contract.archiveStatus !== 'archived' || !contract.finalDocument || !contract.transferFinalVerified) {
    throw new Error('请先完成家长签署及 AAIE 签章归档。');
  }
  const authority = studentTransferIntakeRequireSignable(student,detail,contract);
  return {contract,authority,takeover:active[0]};
}

function studentTransferIntakeSetup(detail, authority, values) {
  const text = value=>String(value ?? '').trim();
  const {currentSchoolName,currentYearLevel,applicationYearLevel,term} = Object.fromEntries(
    ['currentSchoolName','currentYearLevel','applicationYearLevel','term'].map(key=>[key,text(values[key])]));
  const year = Number(values.year);
  const deferred = values.deferSchool === 'yes';
  const current = studentTransferIntakeCurrent(detail);
  const confirmed = studentTransferIntakeConfirmedCurrent(detail);
  if (current.length > 1) throw new Error('存在多个当前学籍，请先核对。');
  if (deferred && authority.classification !== 'new_transfer') throw new Error('只有新学生转学可以暂缓确认当前学校。');
  if (!deferred && (!currentSchoolName || !TRANSFER_INTAKE_YEAR_LEVELS.includes(currentYearLevel) || values.acknowledgeSchool !== 'yes')) {
    throw new Error('请填写并确认当前学校和年级。');
  }
  if (!deferred && current.length && (!confirmed ||
      (confirmed.school ?? confirmed.schoolName) !== currentSchoolName ||
      (confirmed.yearLevel ?? confirmed.year) !== currentYearLevel)) throw new Error('填写内容与当前学籍不一致，请先核对。');
  if (!TRANSFER_INTAKE_YEAR_LEVELS.includes(applicationYearLevel) || !TRANSFER_INTAKE_TERMS.includes(term) ||
      !Number.isInteger(year) || year < 2000 || year > 2200) throw new Error('请检查申请年级、转学年份和学期。');
  const targets = [values.targetSchool,values.secondTargetSchool].map(text).filter(Boolean);
  if (new Set(targets.map(name=>name.toLowerCase())).size !== targets.length) throw new Error('目标学校不能重复。');
  return {currentSchoolName,currentYearLevel,applicationYearLevel,year,term,deferred,targets};
}

function studentTransferIntakeCreate(student, detail, contractId, values, submissionId) {
  if (!studentTransferIntakeCanWrite()) throw new Error('当前账号没有创建转学案件的权限。');
  studentTransferIntakeStudent(student,detail);
  if (!submissionId) throw new Error('请重新打开建案表单。');
  const cycles = stuCycles(student,detail);
  const signature = JSON.stringify([contractId,values]);
  const previous = cycles.find(cycle=>cycle.transferSubmission?.id === submissionId);
  if (previous) {
    if (previous.transferSubmission.signature !== signature) throw new Error('提交内容已变化，请重新打开表单。');
    return previous;
  }
  const {contract,authority,takeover} = studentTransferIntakeEligibility(student,detail,contractId);
  const setup = studentTransferIntakeSetup(detail,authority,values);
  const id = String(Math.max(0,...cycles.map(cycle=>Number(cycle.id) || 0))+1);
  const at = new Date().toISOString();
  const actor = opActor();
  const source = Object.freeze({...authority,state:'consumed',cycleId:id,consumedBy:actor.name,consumedAt:at});
  const cycle = {id,type:'transfer',status:'active',stage:'材料准备',caseId:'TRANSFER-'+student.id+'-'+id,
    educationStream:'school_education',openedAt:at,operator:actor.name,sourceContractId:contract.id,
    transferSource:source,transferAuthority:source,transferSetup:setup,transferSubmission:{id:submissionId,signature}};
  const bound = {...contract,cycleId:id,transferIntake:source};
  const candidateDetail = {...detail,cycles:[...cycles,cycle],
    contracts:detail.contracts.map(row=>row === contract ? bound : row)};
  const billingId = 'CASE-'+student.id+'-'+id;
  if (FIN_BILLING.cases.has(billingId)) throw new Error('新转学周期已有收费记录，请核对归属。');
  const fee = finSyncContract(student,candidateDetail,bound);
  if (!fee) {
    FIN_BILLING.cases.delete(billingId);
    throw new Error('未能建立本轮转学收费，合同归档已保留。');
  }
  if (takeover) {
    Object.assign(takeover,{status:'closed',outcome:'superseded_by_transfer',closedAt:at.slice(0,10),
      operator:actor.name,reason:'由转学周期 '+id+' 接管',takeoverCaseId:cycle.caseId});
    const priorBilling = FIN_BILLING.cases.get('CASE-'+student.id+'-'+takeover.id);
    if (priorBilling) priorBilling.supersededByCycleId = id;
    if (typeof studentCaseCloseLinks === 'function') studentCaseCloseLinks(student,takeover);
  }
  cycles.push(cycle);
  Object.assign(contract,bound);
  cycle.feeId = fee.id;
  if (!setup.deferred && !studentTransferIntakeCurrent(detail).length) {
    detail.enrolment ||= {upcoming:null,past:[],events:[]};
    detail.enrolment.current = {id:'ENROL-'+student.id+'-'+id,school:setup.currentSchoolName,
      year:setup.currentYearLevel,confirmedAt:at,confirmedBy:actor.name,cycleId:id};
  }
  const {record} = aaieAdmissionContext(student.id,id);
  record.currentSchool = setup.deferred ? '' : setup.currentSchoolName;
  for (const name of setup.targets) {
    const school = record.schools.find(row=>row.name === name) ||
      {id:'manual-'+(record.sequence+1),name,sector:'unclassified',city:student.city};
    record.branches.push({id:++record.sequence,schoolId:school.id,schoolSnapshot:{...school},name,city:school.city,status:'active'});
  }
  student.lifecycle = 'transfer';
  student.stage = cycle.stage;
  student.updated = at.slice(0,10);
  (state.stuCycle ||= {})[student.id] = id;
  stuCycleHistory(detail,'建立转学案件',takeover?.id || '',cycle.caseId+' · '+contract.id+' · '+fee.id);
  audit('建立转学案件 '+cycle.caseId,student.id);
  return cycle;
}

function studentTransferIntakeFixtures() {
  const fixtureDefinitions = [
    ['D-TR-TAKEOVER','宋清越','空白首轮'],
    ['D-TR-BLOCKED','梁沐言','已有首轮学校方案'],
    ['D-TR-EXISTING','唐昕桐','在读及历史合同'],
    ['D-TR-NOFEE','周翊宁','收费规则待核对'],
  ];
  for (const [id,name,scenario] of fixtureDefinitions) {
    if (STU_DETAILS[id] || studentById(id)) continue;
    const isExisting = id === 'D-TR-EXISTING';
    const student = {id,name,english:'Transfer Demo',avatar:name.slice(0,1),lifecycle:'initial',stage:'建档',
      school:isExisting ? '虚构当前校' : '待确认',grade:'Year 9',intake:'2027 · Term 1',type:'中小学申请',
      owner:'陈顾问',city:'Melbourne',email:id.toLowerCase()+'@example.test',phone:'',
      created_at:'2026-12-01',updated:'2026-12-08',
      stage_index:0,parent_form:isExisting ? 'Unsent' : 'Submitted'};
    const detail = stuBuildDetail(student,0);
    const formId = 'PF-'+id;
    detail.cycles = [{id:'1',type:'initial',status:isExisting ? 'closed' : 'active',stage:'建档',
      educationStream:'school_education',...(isExisting ? {closedAt:'2026-12-01',outcome:'completed'} : {parentLink:formId})}];
    detail.transferIntakeScenario = scenario;
    for (const key of ['revenue','payments','plans','offers','contracts','coe','documents','visas']) detail[key] = [];
    DEMO.students.push(student);
    STU_DETAILS[id] = detail;
    if (isExisting) {
      detail.enrolment = {current:{id:'ENROL-'+id,school:student.school,year:'Year 9',
        confirmedAt:'2026-11-30',confirmedBy:'陈顾问'},upcoming:null,past:[],events:[]};
      detail.contracts.push({id:'CON-'+id+'-ORDINARY',cycleId:'1',version:'v1',currency:'AUD',
        contract_type:'NewInternationalStudentContract',status:'FullyExecuted',paid_at:'',
        fee:'2400.00',discount:'0.00',created_at:'2026-11-15',signed_at:'2026-11-20',
        service_scopes:['study_planning_consulting'],finalDocument:'Demo-Ordinary-Final.pdf',archiveStatus:'archived'});
    } else {
      stuParentLinks().unshift({id:formId,student:id,status:'Submitted',type:'new_student_transfer',
        submittedAt:'2026-12-02T10:00:00+11:00',reportedSchool:'虚构当前校',reportedYearLevel:'Year 9'});
    }
    if (id === 'D-TR-BLOCKED') {
      const {record} = aaieAdmissionContext(id,'1');
      record.reports.push({id:'PLAN-'+id+'-1',title:'首轮学校方案',schools:[],version:1,status:'draft'});
    }
    if (id === 'D-TR-NOFEE') detail.transferPricing = {status:'unavailable'};
  }
}

function studentTransferIntakeCreateDialog(student,detail,contract) {
  const {authority,takeover} = studentTransferIntakeEligibility(student,detail,contract.id);
  const current = studentTransferIntakeConfirmedCurrent(detail);
  const form = authority.classification === 'new_transfer' &&
    stuParentLinks().find(row=>row.id === authority.evidenceId);
  const years = TRANSFER_INTAKE_YEAR_LEVELS.map(level=>[level,level]);
  const submissionId = 'transfer-'+crypto.randomUUID();
  finForm('建立转学案件',
    '<p class="wide">'+esc(takeover ? '空白首轮 '+takeover.id+' 将关闭并保留历史。' : '历史申请轮次可继续回查。')+'</p>'
    + inputField('当前学校','currentSchoolName',current?.school ?? current?.schoolName ?? form?.reportedSchool ?? '')
    + '<label>当前年级'+stuSelect('currentYearLevel',current?.yearLevel ?? current?.year ?? form?.reportedYearLevel ?? '',[['','请选择'],...years])+'</label>'
    + '<label class="wide stu-option"><input type="checkbox" name="acknowledgeSchool" value="yes"> 已核对当前学校及年级</label>'
    + (authority.classification === 'new_transfer' ? '<label class="wide stu-option"><input type="checkbox" name="deferSchool" value="yes"> 当前学校和年级留待员工核对</label>' : '')
    + '<label>申请年级'+stuSelect('applicationYearLevel',student.grade,years)+'</label>'
    + inputField('转学年份','year','2027',{type:'number',min:2000,max:2200,required:true})
    + '<label>转学学期'+stuSelect('term','Term 1',TRANSFER_INTAKE_TERMS.map(term=>[term,term]))+'</label>'
    + inputField('目标学校','targetSchool','')
    + inputField('另一所目标学校（可选）','secondTargetSchool',''),
    values=>{
      const cycle = studentTransferIntakeCreate(student,detail,contract.id,values,submissionId);
      location.hash = studentTransferIntakeRoute(student.id,cycle.id);
      return '转学案件已建立，已登记本轮服务费。';
    },'确认创建');
}

function studentTransferIntakeActions(student) {
  return student && opHasModule('students') && opHasModule('student-cases') &&
    student.type !== '高等教育' && stuDetail(student.id)?.profile?.application_service !== 'visa_only'
      ? link('转学建案及合同',studentTransferIntakeRoute(student.id),'small') : '';
}

function studentTransferIntakePage(studentId) {
  if (!opHasModule('students') || !opHasModule('student-cases')) return denied();
  studentTransferIntakeFixtures();
  const student = studentById(studentId);
  const detail = student && stuDetail(student.id);
  const examples = DEMO.students.filter(row=>stuDetail(row.id)?.transferIntakeScenario);
  const exampleLinks = examples.map(row=>link(esc(stuDetail(row.id).transferIntakeScenario+' · '+row.name),
    studentTransferIntakeRoute(row.id),'small')).join('');
  if (!studentId) return head('转学建案','从学生详情选择办理学生。',link('学生列表','students'))+
    finCard('虚构验收档案','<div class="head-actions">'+exampleLinks+'</div>');
  try { studentTransferIntakeStudent(student,detail); } catch (error) {
    return head('转学建案',error.message,link('学生列表','students'));
  }
  const cycles = stuCycles(student,detail);
  const contract = studentTransferIntakeLatest(detail);
  const sources = studentTransferIntakeSources(student,detail);
  let blocker = '';
  let createButton = '';
  try {
    const {takeover} = studentTransferIntakeEligibility(student,detail,contract?.id);
    blocker = takeover ? '合同已归档，可接管空白首轮。' : '合同已归档，可以建立新的转学案件。';
    createButton = finButton('建立转学案件',()=>studentTransferIntakeCreateDialog(student,detail,contract),'primary');
  } catch (error) {
    blocker = contract || error.message.includes('申请周期') || error.message.includes('权限')
      ? error.message : '请先核对转学来源并生成合同。';
  }
  let sourceActions = '';
  if (studentTransferIntakeContractWrite() && !sources.conflicting && sources.options.length && (!contract || contract.cycleId) &&
      !cycles.some(cycle=>cycle.type === 'transfer' && cycle.status === 'active')) {
    sourceActions = finButton('核对来源并生成合同',()=>finForm('核对转学来源',
      '<label class="wide">报名或历史证据'+stuSelect('evidenceId','',[['','请选择'],...sources.options.map(row=>[row.evidenceId,row.label])])+'</label>',
      values=>{
        studentTransferIntakeGenerate(student,detail,values.evidenceId);
        return '已按当前收费规则生成转学合同。';
      },'确认来源并生成'),'primary');
  }
  const sourceBody = sources.conflicting ? '<p>转学报名与已有在读及历史申请证据冲突，请核对原始记录。</p>'
    : sources.options.length ? '<ul>'+sources.options.map(row=>'<li>'+esc(row.label)+'</li>').join('')+'</ul>'
    : '<p>需要已提交的转学报名，或已确认的当前学籍及同一学生的普通申请证据。</p>';
  const authority = contract?.transferIntake;
  const canSeeContract = finCan('contract');
  const contractBody = contract && canSeeContract ? facts([
    ['合同号',contract.id],['合同状态',STU_CONTRACT_STATUS[contract.status] || contract.status],
    ['来源',authority ? TRANSFER_INTAKE_SOURCE_NAMES[authority.classification]+' · '+authority.evidenceId : '待核对'],
    ['收费依据',authority ? authority.ruleVersion+' · AUD '+contract.fee : '待核对'],
    ['最终版',contract.finalDocument || '待双方签署及归档'],
    ['关联轮次',contract.cycleId || '待建案'],
  ]) : '<p>'+(canSeeContract ? '尚无当前转学合同。' : '当前账号没有合同查看权限。')+'</p>';
  const contractAction = contract && canSeeContract ? link('打开转学合同','contracts/list/'+encodeURIComponent(contract.id)+'/signing','small') : '';
  const cycleRows = cycles.map(cycle=>[
    esc('第 '+cycle.id+' 轮'),esc(stuLifecycleLabel(cycle.type)),esc(cycle.status === 'active' ? '进行中' : (cycle.reason || '已关闭')),
    canSeeContract ? esc(cycle.sourceContractId || '—') : '—',
    cycle.feeId && finCan('revenue') ? link(esc(cycle.feeId),
      finBillingLocation('cases','CASE-'+student.id+'-'+cycle.id),'small') : '—',
    cycle.type === 'transfer' ? link('查看案件',studentTransferIntakeRoute(student.id,cycle.id),'small')
      : link('查看历史轮次','admissions/'+encodeURIComponent(student.id)+'/history/'+encodeURIComponent(cycle.id),'small'),
  ]);
  return '<div class="fin-page">'+head('转学建案 · '+student.name,student.id,link('返回学生档案','student/'+encodeURIComponent(student.id)+'/profile','small'))
    +finCard('来源核对',sourceBody,sourceActions)+finCard('转学合同与签章',contractBody,contractAction)
    +finCard('案件创建', '<p role="status">'+esc(blocker)+'</p>',createButton)
    +finCard('申请轮次',finTable(['轮次','类型','状态','合同','收费','操作'],cycleRows))
    +finCard('虚构验收档案','<div class="head-actions">'+exampleLinks+'</div>')+'</div>';
}
