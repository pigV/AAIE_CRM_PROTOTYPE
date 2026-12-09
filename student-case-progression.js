'use strict';

const STUDENT_PROGRESSION_STAGES = [
  '规划', '准备材料', '申请准备', '申请已递交', '收到 Offer', '已接受 Offer', '入学准备', '办理完成',
];
const STUDENT_PROGRESSION_TYPES = {school_progression:'中小学升学', higher_education:'高等教育升学'};
const STUDENT_PROGRESSION_COURSES = {
  secondary:'中学', foundation:'预科', diploma:'文凭', bachelor:'本科', postgraduate:'研究生', other:'其他',
};
const STUDENT_PROGRESSION_OFFER_TYPES = {conditional:'有条件', unconditional:'无条件', packaged:'打包课程', other:'其他'};
const STUDENT_PROGRESSION_DOCUMENTS = {
  signed_offer:'已签 Offer', payment_receipt:'付款凭证', coe:'CoE',
  latest_transcript:'最新成绩单', oshc:'OSHC 保单',
};
const STUDENT_PROGRESSION_STATUS = {
  draft:'规划草稿', active:'正在办理', operational:'办理完成 · 业务周期仍开启', closed:'已结案', cancelled:'已停用',
};

function studentProgressionRoute(studentId, cycleId = '') {
  return 'casework/progression/' + encodeURIComponent(studentId) + (cycleId ? '/' + encodeURIComponent(cycleId) : '');
}

function studentProgressionActor(write = false) {
  const actor = opActor();
  if (!actor || !opHasModule('students',actor) || !opHasModule('progression-cases',actor)) return null;
  return write && !['管理员','经理','顾问'].includes(actor.role) ? null : actor;
}

function studentProgressionStudent(studentId) {
  const student = studentById(studentId);
  const detail = student && stuDetail(studentId);
  return !student || student.deleted || !detail || detail.profile?.application_service === 'visa_only' ? null : {student,detail};
}

function studentProgressionList(detail) {
  return detail.progressionCases || [];
}

function studentProgressionText(raw, label, max = 200) {
  const value = String(raw ?? '').trim();
  if (!value || value.length > max) throw new Error('请填写' + label + '，最多 ' + max + ' 字。');
  return value;
}

function studentProgressionDate(raw, label) {
  const value = studentProgressionText(raw,label,10);
  const date = new Date(value + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) {
    throw new Error('请填写有效的' + label + '。');
  }
  return value;
}

function studentProgressionSource(detail, caseRecord, sourceId) {
  const contract = detail.contracts.find(row => row.id === sourceId);
  const belongs = !studentProgressionList(detail).some(row => row.id !== caseRecord.id && row.sourceId === sourceId);
  return contract?.contract_type === 'LocalStudentApplicationContract' && belongs &&
    !contract.voided_at && !contract.deleted_at && !['Voided','Deleted','Cancelled','Revoked','Expired'].includes(contract.status) ? contract : null;
}

function studentProgressionGate(detail, caseRecord, sourceId = caseRecord.sourceId) {
  if (caseRecord.businessType === 'higher_education') {
    return sourceId ? {allowed:false,label:'合同归属不匹配'} : {allowed:true,label:'高等教育升学无需合同'};
  }
  if (!sourceId) return {allowed:false,label:'等待建立或关联升学合同'};
  const contract = studentProgressionSource(detail,caseRecord,sourceId);
  if (!contract) return {allowed:false,label:'合同归属不匹配或已失效'};
  if (contract.status === 'FullyExecuted') return {allowed:true,label:'合同已完成'};
  return {allowed:false,label:contract.status === 'ParentSigned' ? '等待 AAIE 完成合同签章' : '等待家长签署合同'};
}

function studentProgressionAdmissionBlocked(context, tab = '') {
  if (!context?.cycle?.progressionCase) return false;
  const item = studentProgressionList(context.detail).find(row => row.id === context.cycle.progressionCase);
  return !item || !studentProgressionGate(context.detail,item).allowed || ['offers','enrolment','followup'].includes(tab);
}

function studentProgressionAdmissionPanel(context, tab) {
  if (!context?.cycle?.progressionCase || !['offers','enrolment','followup'].includes(tab)) return null;
  if (!studentProgressionActor()) return aaieAdmissionCard('升学办理',
    aaieAdmissionRow('当前账号无权查看本轮升学记录','查看权限由升学案件模块管理。'));
  const item = studentProgressionList(context.detail).find(row=>row.id === context.cycle.progressionCase);
  if (!item) return null;
  return aaieAdmissionCard('本轮升学工作区',
    aaieAdmissionRow(STUDENT_PROGRESSION_STAGES[item.stage],studentProgressionGate(context.detail,item).label,
      STUDENT_PROGRESSION_STATUS[item.status]),
    link('进入本轮升学工作区',studentProgressionRoute(context.student.id,context.cycle.id),'primary')) +
    studentProgressionCaseCards(context.student,context.detail,item,false,studentProgressionGate(context.detail,item));
}

function studentProgressionAdmissionSummary(context) {
  if (!context?.cycle?.progressionCase || !studentProgressionActor()) return null;
  const item = studentProgressionList(context.detail).find(row=>row.id === context.cycle.progressionCase);
  if (!item) return null;
  return {stage:STUDENT_PROGRESSION_STAGES[item.stage],finalSchools:item.targets.filter(row=>row.final).map(row=>row.school).join('、')};
}

function studentProgressionActiveCycle(student, detail) {
  const active = stuCycles(student,detail).filter(row => row.status === 'active');
  if (active.length > 1) throw new Error('学生存在多个活动周期，请先核对周期归属。');
  return active[0];
}

function studentProgressionTakeoverEligible(student, detail, cycle) {
  if (cycle?.type !== 'initial' || !cycle.parentLink || cycle.caseId || cycle.progressionCase) return false;
  const parent = stuParentLinks().find(row => row.id === cycle.parentLink && row.student === student.id);
  if (!parent) return false;
  if (typeof studentTransferIntakeInitialIsEmpty === 'function') return studentTransferIntakeInitialIsEmpty(student,detail,cycle);
  const record = AAIE_ADMISSIONS.get(student.id + '/' + cycle.id);
  return !['reports','applications','offers','acceptances','payments','documents','visas'].some(key => record?.[key]?.length) &&
    !['contracts','plans','offers','coe','visas','payments','documents'].some(key =>
      (detail[key] || []).some(row => String(row.cycleId ?? row.application_cycle_id ?? '') === String(cycle.id)));
}

function studentProgressionHistory(student, detail, item, message) {
  const actor = studentProgressionActor(true);
  item.events.unshift({message,actor:actor.name,date:stuIsoToday()});
  stuCycleHistory(detail,'升学 #' + item.sequence,'',message);
  const ctx = item.cycleId && aaieAdmissionContext(student.id,item.cycleId);
  if (ctx) ctx.record.notices.unshift({title:message, actor:actor.name, module:'progression-cases', date:stuIsoToday()});
  audit(message,student.id);
}

function studentProgressionOpenCycle(student, detail, item, active, direct) {
  const cycles = stuCycles(student,detail);
  let cycle = active;
  if (!direct || !cycle) {
    if (active) {
      Object.assign(active,{status:'closed',outcome:'superseded_by_progression',closedAt:stuIsoToday()});
      if (typeof studentCaseCloseLinks === 'function') studentCaseCloseLinks(student,active);
    }
    const id = String(Math.max(0,...cycles.map(row=>Number(row.id) || 0)) + 1);
    cycle = {id,status:'active'};
    cycles.push(cycle);
  }
  Object.assign(cycle,{
    type:'progression',educationStream:item.businessType === 'higher_education' ? 'higher_education' : 'school_education',
    progressionCase:item.id,caseId:item.id,stage:STUDENT_PROGRESSION_STAGES[item.stage],
  });
  item.cycleId = cycle.id;
  item.status = 'active';
  item.currentEnrolment = detail.enrolment?.current?.confirmedAt ? detail.enrolment.current : null;
  student.lifecycle = 'progression';
  student.stage = cycle.stage;
  const record = aaieAdmissionContext(student.id,cycle.id).record;
  record.currentSchool = item.currentEnrolment?.school || '';
}

function studentProgressionTarget(values, id) {
  return {
    id,school:studentProgressionText(values.targetSchool,'目标学校'),course:studentProgressionText(values.course,'课程名称'),
    courseType:Object.hasOwn(STUDENT_PROGRESSION_COURSES,values.courseType) ? values.courseType : 'secondary',
    start:studentProgressionDate(values.start,'预计开学日期'), offers:[], documents:[],final:false,status:'planning',
  };
}

function studentProgressionCreate(studentId, values, draft = false) {
  const actor = studentProgressionActor(true);
  if (!actor) throw new Error('当前账号没有建立升学记录的权限。');
  const context = studentProgressionStudent(studentId);
  if (!context) throw new Error('学生不存在或不适用升学业务。');
  const {student,detail} = context;
  const active = studentProgressionActiveCycle(student,detail);
  if (!draft && active && !studentProgressionTakeoverEligible(student,detail,active)) {
    throw new Error('学生仍有活动周期。请先核对旧轮归属，办理完成或结案后再开新轮。');
  }
  if (draft && studentProgressionList(detail).some(row=>row.status === 'draft')) throw new Error('已有升学草稿，请继续处理。');
  if (!Object.hasOwn(STUDENT_PROGRESSION_TYPES,values.businessType)) throw new Error('请明确升学业务类型。');
  const sequence = studentProgressionList(detail).length + 1;
  const record = {
    id:'PROG-' + student.id + '-' + sequence, sequence, businessType:values.businessType, owner:actor.name,
    status:'draft',stage:0,sourceId:'',sourceCandidateId:values.sourceId || '',currentSchool:detail.enrolment?.current?.school ||
      studentProgressionText(values.currentSchool,'当前学校'),
    currentYear:studentProgressionText(values.currentYear,'当前年级'),graduation:studentProgressionDate(values.graduation,'预计毕业日期'),
    targets:[studentProgressionTarget(values,'1')], segments:[], materials:[], documents:[],events:[],evidenceSequence:0,
  };
  if (record.sourceCandidateId && (!studentProgressionSource(detail,record,record.sourceCandidateId) ||
      record.businessType !== 'school_progression')) throw new Error('来源合同归属不匹配。');
  if (studentProgressionGate(detail,record,record.sourceCandidateId).allowed) record.sourceId = record.sourceCandidateId;
  if (!draft) studentProgressionOpenCycle(student,detail,record,active,true);
  (detail.progressionCases ||= []).push(record);
  studentProgressionHistory(student,detail,record,draft ? '建立升学草稿' : (active ? '升学已建案并接管无业务事实的首次申请周期' : '升学已建案并启动申请周期'));
  return record;
}

function studentProgressionCurrentDocument(collection, role) {
  return collection.findLast(row=>row.role === role && row.current);
}

function studentProgressionReadiness(detail, item) {
  const blockers = [];
  const finals = item.targets.filter(target=>target.final);
  const owns = row => row?.caseId === item.id && row.cycleId === item.cycleId;
  if (!finals.length) blockers.push('尚未选定最终学校');
  for (const target of finals) {
    const accepted = target.offers.find(row=>row.status === 'accepted' && owns(row) && row.targetId === target.id);
    if (!accepted) blockers.push(target.school + ' · 最终 Offer 尚未接受');
    for (const role of ['signed_offer','payment_receipt','coe']) {
      const document = studentProgressionCurrentDocument(target.documents,role);
      const ready = owns(document) && document.targetId === target.id && (document.status === 'confirmed' ||
        (role === 'payment_receipt' && document.status === 'not_applicable' && document.reason));
      if (!ready) blockers.push(target.school + ' · ' + STUDENT_PROGRESSION_DOCUMENTS[role] + '尚未确认');
    }
  }
  const caseHasDocument = role => {
    const row = studentProgressionCurrentDocument(item.documents,role);
    return owns(row) && row.status === 'confirmed';
  };
  if (!caseHasDocument('oshc')) blockers.push('新 OSHC 保单尚未确认');
  if (!caseHasDocument('latest_transcript')) blockers.push('最新成绩单尚未在准备材料阶段确认');
  for (const material of item.materials.filter(row=>row.required && !owns(row.evidence))) {
    blockers.push('必需申请材料未确认 · ' + material.name);
  }
  if (!item.currentEnrolment || item.currentEnrolment !== detail.enrolment?.current) blockers.push('当前就读学校权威记录尚未确认');
  const transition = item.transition;
  const readyTransition = owns(transition) && transition.status === 'pending' &&
    detail.enrolment?.upcoming?.transitionId === transition.id && detail.enrolment.upcoming.cycleId === item.cycleId &&
    transition.previous === item.currentEnrolment && finals.some(target=>target.id === transition.targetId && target.school === transition.to);
  if (!readyTransition || !transition.date) blockers.push('待入读学校、转换日期或有效的学校转换尚未确认');
  return blockers;
}

function studentProgressionFile(raw) {
  if (raw && typeof raw !== 'string' && !raw.size) throw new Error('请选择非空的模拟文件。');
  const filename = studentProgressionText(typeof raw === 'string' ? raw : raw?.name,'模拟文件',250);
  if (!/\.(pdf|jpe?g|png)$/i.test(filename)) throw new Error('请选择 PDF、JPG 或 PNG。');
  return filename;
}

function studentProgressionEvidence(item, role, file, target, reason = '') {
  const collection = target ? target.documents : item.documents;
  const previous = studentProgressionCurrentDocument(collection,role);
  if (previous) previous.current = false;
  const row = {id:item.id + '-DOC-' + ++item.evidenceSequence, caseId:item.id,cycleId:item.cycleId,
    targetId:target?.id || '',role,file,reason, status:reason ? 'not_applicable' : 'confirmed',current:true};
  collection.push(row);
  return row;
}

function studentProgressionCloseCycle(student, detail, item, cycle, reason, outcome) {
  if (item.transition?.status === 'pending' && outcome !== 'completed' && outcome !== 'granted' && outcome !== 'refused') {
    item.transition.status = 'cancelled';
    if (detail.enrolment?.upcoming?.transitionId === item.transition.id) delete detail.enrolment.upcoming;
  }
  Object.assign(cycle,{status:'closed',closedAt:stuIsoToday(),outcome,stage:STUDENT_PROGRESSION_STAGES[item.stage]});
  Object.assign(item,{status:['cancelled','withdrawn'].includes(outcome) ? 'cancelled' : 'closed',outcome,reason});
  student.updated = stuIsoToday();
  if (typeof studentCaseCloseLinks === 'function') studentCaseCloseLinks(student,cycle);
}

function studentProgressionAction(studentId, caseId, operation, values) {
  if (!studentProgressionActor(true)) throw new Error('当前账号没有执行升学操作的权限。');
  const context = studentProgressionStudent(studentId);
  if (!context) throw new Error('学生档案不可办理。');
  const {student,detail} = context;
  const item = studentProgressionList(detail).find(row=>row.id === caseId);
  if (!item || ['closed','cancelled'].includes(item.status)) throw new Error('历史升学记录只读。');
  const cycle = studentProgressionActiveCycle(student,detail);
  const ownsLiveCycle = cycle?.progressionCase === item.id && cycle?.id === item.cycleId;
  const gate = studentProgressionGate(detail,item);
  if (operation === 'bind') {
    if (item.status !== 'draft' && !ownsLiveCycle) throw new Error('历史升学记录只读。');
    if (item.businessType !== 'school_progression' || item.sourceId) throw new Error('此升学记录不能变更已绑定合同。');
    const source = studentProgressionSource(detail,item,values.sourceId);
    if (!source) throw new Error('来源合同归属不匹配。');
    const sourceGate = studentProgressionGate(detail,item,source.id);
    if (!sourceGate.allowed) throw new Error(sourceGate.label);
    item.sourceId = source.id;
    return studentProgressionHistory(student,detail,item,'已关联升学合同 ' + source.id);
  }
  if (operation === 'cancel' && item.status === 'draft') {
    const reason = studentProgressionText(values.reason,'取消原因',500);
    Object.assign(item,{status:'cancelled',reason});
    return studentProgressionHistory(student,detail,item,'取消升学草稿 · ' + reason);
  }
  if (operation === 'activate') {
    if (item.status !== 'draft') {
      if (item.status === 'active' && ownsLiveCycle) return;
      throw new Error('只有升学草稿可以激活。');
    }
    if (!gate.allowed) throw new Error(gate.label);
    if (cycle && !studentProgressionTakeoverEligible(student,detail,cycle)) throw new Error('学生仍有不可接管的活动周期。');
    if (cycle && values.takeover !== 'on') throw new Error('请确认结束符合接管条件的首次申请周期。');
    studentProgressionOpenCycle(student,detail,item,cycle,false);
    return studentProgressionHistory(student,detail,item,cycle ? '激活升学并将无业务事实的旧轮归入历史' : '激活升学业务周期');
  }
  if (!ownsLiveCycle || item.status === 'draft') throw new Error('当前升学记录没有可办理的活动轮次。');
  if (operation === 'close' || operation === 'cancel') {
    if (operation === 'cancel' && item.status !== 'active') throw new Error('已完成办理的升学须使用结案入口。');
    if (operation === 'close' && item.status !== 'operational') throw new Error('请先确认升学办理完成。');
    const reason = studentProgressionText(values.reason,operation === 'close' ? '关闭原因或签证结论' : '停用原因',500);
    const outcome = operation === 'cancel' ? 'cancelled' : values.outcome;
    if (!['completed','granted','refused','cancelled'].includes(outcome) || operation === 'close' && outcome === 'cancelled') {
      throw new Error('请选择有效结案结果。');
    }
    studentProgressionCloseCycle(student,detail,item,cycle,reason,outcome);
    return studentProgressionHistory(student,detail,item,(operation === 'close' ? '关闭升学周期' : '停用升学') + ' · ' + reason);
  }
  if (item.status !== 'active') throw new Error('当前办理已完成，证据只读。');
  if (!gate.allowed) throw new Error('合同门槛未满足 · ' + gate.label);
  const target = item.targets.find(row=>row.id === values.targetId);
  const requireTarget = () => {
    if (!target) throw new Error('申请目标不属于本升学记录。');
  };
  let message;
  switch (operation) {
    case 'stage': {
      if (item.stage >= STUDENT_PROGRESSION_STAGES.length - 2) throw new Error('请使用完成核对入口。');
      cycle.stage = STUDENT_PROGRESSION_STAGES[++item.stage];
      student.stage = cycle.stage;
      message = '推进至' + cycle.stage;
      break;
    }
    case 'segment-add': {
      const next = studentProgressionTarget(values,String(item.segments.length + 1));
      const end = values.end ? studentProgressionDate(values.end,'预计结束日期') : '';
      if (end && end < next.start) throw new Error('结束日期须在开学日期当日或之后。');
      item.segments.push({school:next.school,course:next.course,courseType:next.courseType,start:next.start,end,packaged:values.packaged === 'on'});
      message = '添加升学路径分段 · ' + next.course;
      break;
    }
    case 'target-add': {
      const next = studentProgressionTarget(values,String(item.targets.length + 1));
      item.targets.push(next);
      message = '添加目标学校 · ' + next.school;
      break;
    }
    case 'target-submit':
      requireTarget();
      if (target.status !== 'planning') throw new Error('这个目标已经有递交或录取记录。');
      target.status = 'submitted';
      message = '登记学校申请递交 · ' + target.school;
      break;
    case 'final-select':
    case 'final-remove': {
      requireTarget();
      const select = operation === 'final-select';
      if (select === target.final) return;
      if (select && item.targets.filter(row=>row.final).length >= 3) throw new Error('最终升学方案最多选择三个目标。');
      target.final = select;
      if (!select && item.transition?.targetId === target.id && item.transition.status === 'pending') {
        item.transition.status = 'cancelled';
        item.transition.cancelReason = '已撤销最终目标';
        if (detail.enrolment?.upcoming?.transitionId === item.transition.id) delete detail.enrolment.upcoming;
      }
      message = (select ? '确认最终目标 · ' : '撤销最终目标 · ') + target.school;
      break;
    }
    case 'offer-add': {
      requireTarget();
      if (!Object.hasOwn(STUDENT_PROGRESSION_OFFER_TYPES,values.offerType)) throw new Error('请选择 Offer 类型。');
      const file = studentProgressionFile(values.file);
      const evidence = studentProgressionEvidence(item,'offer',file,target);
      target.offers.push({id:evidence.id, caseId:item.id,cycleId:item.cycleId,targetId:target.id,
        type:values.offerType,file,status:'received'});
      if (target.status !== 'accepted') target.status = 'offer_received';
      message = '登记 Offer · ' + target.school + ' · ' + file;
      break;
    }
    case 'offer-accept': {
      requireTarget();
      const offer = target.offers.find(row=>row.id === values.offerId);
      if (!offer) throw new Error('Offer 不属于当前目标。');
      if (offer.status === 'accepted') return;
      target.offers.filter(row=>row.status === 'accepted').forEach(row=>{row.status = 'received';});
      offer.status = 'accepted';
      target.status = 'accepted';
      message = '接受 Offer · ' + target.school + ' · ' + offer.file;
      break;
    }
    case 'evidence': {
      const role = values.role;
      if (!Object.hasOwn(STUDENT_PROGRESSION_DOCUMENTS,role)) throw new Error('材料类型无效。');
      const forTarget = ['signed_offer','payment_receipt','coe'].includes(role);
      if (forTarget && !target?.final) throw new Error('请先确认该材料的最终学校归属。');
      if (role === 'latest_transcript' && item.stage !== 1) throw new Error('请在准备材料阶段核对最新成绩单。');
      if (values.disposition === 'not_applicable' && role !== 'payment_receipt') throw new Error('该材料必须有凭据。');
      const reason = values.disposition === 'not_applicable' ? studentProgressionText(values.reason,'无需付款原因',500) : '';
      const file = reason ? '' : studentProgressionFile(values.file);
      const evidence = studentProgressionEvidence(item,role,file,forTarget ? target : null,reason);
      if (['coe','oshc'].includes(role)) {
        const records = aaieAdmissionContext(student.id,item.cycleId).record.documents;
        const kind = role === 'coe' ? 'COE' : 'OSHC';
        records.filter(row=>row.caseId === item.id && row.kind === kind && row.targetId === evidence.targetId)
          .forEach(row=>{row.historical = true;});
        records.push({...evidence,kind,start:forTarget ? target.start : undefined,
          name:forTarget ? target.school : undefined,historical:false});
      }
      message = '确认' + STUDENT_PROGRESSION_DOCUMENTS[role] + ' · ' + (forTarget ? target.school + ' · ' : '') + (file || reason);
      break;
    }
    case 'material-add': {
      const name = studentProgressionText(values.name,'材料名称');
      if (item.materials.some(row=>row.name === name)) throw new Error('已存在同名申请材料。');
      item.materials.push({id:String(item.materials.length + 1),name,required:values.required === 'yes',evidence:null});
      message = '添加申请材料 · ' + name;
      break;
    }
    case 'material-verify': {
      const material = item.materials.find(row=>row.id === values.materialId);
      if (!material) throw new Error('材料不属于当前升学记录。');
      const file = studentProgressionFile(values.file);
      material.evidence = {id:item.id + '-DOC-' + ++item.evidenceSequence,caseId:item.id,cycleId:item.cycleId,file};
      message = '核对申请材料 · ' + material.name + ' · ' + file;
      break;
    }
    case 'current': {
      const school = studentProgressionText(values.school,'当前就读学校');
      const reason = studentProgressionText(values.reason,'当前学校核对依据',500);
      const date = studentProgressionDate(values.date,'当前学校开始就读日期');
      const enrolment = detail.enrolment ||= {past:[]};
      if (enrolment.current && enrolment.current.school !== school) throw new Error('当前学校与档案权威就读记录不一致。');
      if (date > stuIsoToday()) throw new Error('当前就读学校开始日期不能在将来。');
      if (enrolment.upcoming) throw new Error('请先处理待生效的学校转换。');
      enrolment.current = {...enrolment.current,id:enrolment.current?.id || 'ENROL-' + item.id,school,reason,date,
        confirmedAt:stuIsoToday(),confirmedBy:studentProgressionActor(true).name};
      item.currentEnrolment = enrolment.current;
      const ctx = aaieAdmissionContext(student.id,item.cycleId);
      ctx.record.currentSchool = school;
      if (typeof studentCaseEnrolmentHistory === 'function') studentCaseEnrolmentHistory(ctx,'核对升学当前学籍',null,item.currentEnrolment,reason);
      message = '核对当前就读学校 · ' + school;
      break;
    }
    case 'transition-add': {
      requireTarget();
      if (!target.final) throw new Error('待入读学校须归属于已确认的最终目标。');
      if (!item.currentEnrolment || item.currentEnrolment !== detail.enrolment?.current) throw new Error('请先确认当前学校。');
      if (detail.enrolment.upcoming || item.transition?.status === 'pending') throw new Error('已有待生效的学校转换。');
      const date = studentProgressionDate(values.date,'转换生效日期');
      if (item.currentEnrolment.date && date < item.currentEnrolment.date) throw new Error('转换日期不能早于当前学校就读日期。');
      if (item.currentEnrolment.school === target.school) throw new Error('当前学校与待入读学校必须分开记录。');
      const ctx = aaieAdmissionContext(student.id,item.cycleId);
      const reason = studentProgressionText(values.reason,'转换依据',500);
      const transition = {id:++ctx.record.sequence,targetId:target.id,to:target.school,from:item.currentEnrolment.school,
        previous:item.currentEnrolment,caseId:item.id,cycleId:item.cycleId,date,reason,status:'pending'};
      item.transition = transition;
      detail.enrolment.upcoming = {school:target.school,date,reason,cycleId:item.cycleId,transitionId:transition.id,course:target.course};
      ctx.record.transitions.push(transition);
      if (typeof studentCaseEnrolmentHistory === 'function') studentCaseEnrolmentHistory(ctx,'登记升学待入读',item.currentEnrolment,detail.enrolment.upcoming,reason);
      message = '建立学校转换 · ' + target.school + ' · ' + date;
      break;
    }
    case 'transition-cancel':
      if (item.transition?.status !== 'pending') throw new Error('本轮没有待生效的转换。');
      item.transition.cancelReason = studentProgressionText(values.reason,'转换取消原因',500);
      item.transition.status = 'cancelled';
      if (detail.enrolment?.upcoming?.transitionId === item.transition.id) delete detail.enrolment.upcoming;
      message = '取消本轮学校转换';
      break;
    case 'complete': {
      const reason = studentProgressionText(values.reason,'完成说明',500);
      const blockers = studentProgressionReadiness(detail,item);
      if (blockers.length) throw new Error(blockers.join('；'));
      item.stage = STUDENT_PROGRESSION_STAGES.length - 1;
      item.status = 'operational';
      cycle.stage = STUDENT_PROGRESSION_STAGES[item.stage];
      student.stage = cycle.stage;
      aaieAdmissionContext(student.id,item.cycleId).record.completed = true;
      message = '确认升学办理完成 · ' + reason;
      break;
    }
    default: throw new Error('无效升学操作。');
  }
  studentProgressionHistory(student,detail,item,message);
  return message;
}

function studentProgressionButton(label, student, item, operation, fields, values = {}, kind = 'small') {
  return finButton(label, () => finForm(label, fields, input =>
    studentProgressionAction(student.id,item.id,operation,{...input,...values})), kind);
}

function studentProgressionSchoolFields(label) {
  return inputField(label,'targetSchool','',{required:true}) +
    aaieAdmissionSelect('课程类型','courseType',Object.entries(STUDENT_PROGRESSION_COURSES)) +
    inputField('课程名称','course','',{required:true}) +
    inputField('预计开学日期','start','',{type:'date',required:true});
}

function studentProgressionSourceChoices(detail, item) {
  return [['','请选择升学合同'],...detail.contracts.filter(row=>studentProgressionSource(detail,item,row.id)).map(row=>
    [row.id,(row.documentNo || row.id) + ' · ' + studentProgressionGate(detail,{...item,businessType:'school_progression'},row.id).label])];
}

function studentProgressionNewButton(student, detail, draft) {
  const label = draft ? '建立升学草稿' : '新建升学记录';
  return finButton(label, () => finForm(label,
    aaieAdmissionSelect('业务类型','businessType',[['','请选择'],...Object.entries(STUDENT_PROGRESSION_TYPES)]) +
    aaieAdmissionSelect('对应升学合同（可后续关联）','sourceId',studentProgressionSourceChoices(detail,{})) +
    inputField('当前学校','currentSchool',detail.enrolment?.current?.school || (student.school === '待确认' ? '' : student.school),{required:true}) +
    inputField('当前年级','currentYear',student.grade || '',{required:true}) +
    inputField('预计毕业日期','graduation','',{type:'date',required:true}) +
    studentProgressionSchoolFields('第一个目标学校'), input => {
      const item = studentProgressionCreate(student.id,input,draft);
      location.hash = studentProgressionRoute(student.id,item.cycleId);
      return draft ? '升学草稿已保存。' : '升学记录与活动周期已建立。';
    },draft ? '保存草稿' : '建立升学记录'),draft ? 'small' : 'primary');
}

function studentProgressionFileField(label, required = true) {
  return '<label>' + esc(label) + '<input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png"' + (required ? ' required' : '') + '></label>';
}

function studentProgressionShowTarget(student, item, target, write) {
  const action = (label, operation, fields, values = {}) =>
    studentProgressionButton(label,student,item,operation,fields,{targetId:target.id,...values});
  const planning = write && target.status === 'planning' ? action('登记递交','target-submit',
    '<p class="wide">确认此目标准备妥当且已向学校递交。</p>') : '';
  const selection = write ? action(target.final ? '撤销最终目标' : '确认最终目标',target.final ? 'final-remove' : 'final-select',
    '<p class="wide">' + esc(target.final ? '撤销后，材料将继续保留，关联的待生效学校转换会取消。' : '确认列入最终升学方案。最多可选三个目标。') + '</p>') : '';
  const register = write ? action('登记 Offer','offer-add',
    aaieAdmissionSelect('Offer 类型','offerType',Object.entries(STUDENT_PROGRESSION_OFFER_TYPES)) + studentProgressionFileField('Offer 文件')) : '';
  const offers = target.offers.map(offer=>aaieAdmissionRow(
    offer.file,STUDENT_PROGRESSION_OFFER_TYPES[offer.type],offer.status === 'accepted' ? '已接受' : '已收到',
    write && offer.status !== 'accepted' ? action('接受 Offer','offer-accept','<p class="wide">核对录取文件与当前目标学校。</p>',{offerId:offer.id}) : '',
  )).join('');
  const evidence = target.final || target.documents.some(row=>row.role !== 'offer') ?
    ['signed_offer','payment_receipt','coe'].map(role => {
      const label = STUDENT_PROGRESSION_DOCUMENTS[role];
      const document = studentProgressionCurrentDocument(target.documents,role);
      const upload = write && target.final ? action('确认' + label,'evidence',studentProgressionFileField(label),{role}) : '';
      const exemption = write && target.final && role === 'payment_receipt' ? action('登记无需付款','evidence',
        inputField('无需付款原因','reason','',{required:true,textarea:true,wide:true}),{role,disposition:'not_applicable'}) : '';
      const history = target.documents.filter(row=>row.role === role && !row.current);
      const heading = aaieAdmissionRow(label,document?.file || document?.reason || '尚未登记',
        document?.status === 'not_applicable' ? '无需付款' : document ? '已确认' : '待确认',upload + exemption);
      return heading + (history.length ? '<details><summary>历史' + esc(label) + '</summary><ul>' +
        history.map(row=>'<li>' + esc(row.file || row.reason) + ' · ' + esc(row.id) + '</li>').join('') + '</ul></details>' : '');
    }).join('') : '';
  const status = {planning:'规划中',submitted:'已递交',offer_received:'已收到 Offer',accepted:'已接受 Offer'}[target.status];
  const stages = aaieAdmissionRow(target.course,STUDENT_PROGRESSION_COURSES[target.courseType] + ' · ' + target.start + ' · ' + status,
    target.final ? '最终目标' : '',planning + selection);
  return aaieAdmissionCard(target.school,stages + offers + evidence,register);
}

function studentProgressionCaseCards(student, detail, item, write, gate) {
  if (item.status === 'draft') return '';
  const operate = write && item.status === 'active' && gate.allowed;
  const control = (label, operation, fields, values = {}, kind) =>
    operate ? studentProgressionButton(label,student,item,operation,fields,values,kind) : '';
  const stageName = STUDENT_PROGRESSION_STAGES[item.stage];
  const steps = '<p>' + STUDENT_PROGRESSION_STAGES.map((stage,index)=>
    index === item.stage ? '<strong aria-current="step">' + esc(stage) + '</strong>' : esc(stage)).join(' · ') + '</p>';
  const advance = item.stage < STUDENT_PROGRESSION_STAGES.length - 2 ? control('推进至' + STUDENT_PROGRESSION_STAGES[item.stage + 1],
    'stage','<p class="wide">当前阶段为' + esc(stageName) + '，请确认推进至下一阶段。</p>') : '';
  const segments = item.segments.map(row=>aaieAdmissionRow(row.course,row.school + ' · ' + row.start + (row.end ? ' 至 ' + row.end : ''),
    row.packaged ? '衔接下一阶段' : STUDENT_PROGRESSION_COURSES[row.courseType])).join('');
  const newSegment = control('添加路径分段','segment-add',studentProgressionSchoolFields('院校') +
    inputField('预计结束日期','end','',{type:'date'}) + aaieAdmissionCheck('与下一阶段打包衔接','packaged',false));
  const newTarget = control('添加目标学校','target-add',studentProgressionSchoolFields('目标学校'),{},'primary');
  const transcript = studentProgressionCurrentDocument(item.documents,'latest_transcript');
  const oshc = studentProgressionCurrentDocument(item.documents,'oshc');
  const transcriptButton = item.stage === 1 ? control('核对最新成绩单','evidence',studentProgressionFileField('成绩单'),{role:'latest_transcript'}) : '';
  const addMaterial = control('添加申请材料','material-add',inputField('材料名称','name','',{required:true}) +
    aaieAdmissionSelect('是否必需','required',[['yes','必需'],['no','选填']]));
  const materials = aaieAdmissionRow('最新成绩单',transcript?.file || '在准备材料阶段核对',transcript ? '已确认' : '待确认',transcriptButton) +
    item.materials.map(row=>aaieAdmissionRow(row.name,row.evidence?.file || '暂无附件',
      row.evidence ? '已核对' : row.required ? '必需 · 待确认' : '选填',
      control('核对材料','material-verify',studentProgressionFileField(row.name),{materialId:row.id}))).join('');
  const newPolicy = control('确认新 OSHC 保单','evidence',studentProgressionFileField('OSHC 保单'),{role:'oshc'});
  const current = item.currentEnrolment;
  const transition = item.transition;
  const finals = item.targets.filter(row=>row.final);
  const currentButton = control('核对当前就读学校','current',
    inputField('当前就读学校','school',current?.school || item.currentSchool,{required:true}) +
    inputField('开始就读日期','date',current?.date || '',{type:'date',required:true}) +
    inputField('核对依据','reason',current?.reason || '',{required:true,textarea:true,wide:true}));
  const transitionButton = finals.length && current && transition?.status !== 'pending' ? control('建立学校转换','transition-add',
    aaieAdmissionSelect('待入读学校','targetId',finals.map(row=>[row.id,row.school + ' · ' + row.course])) +
    inputField('转换生效日期','date','',{type:'date',required:true}) +
    inputField('转换依据','reason','',{required:true,textarea:true,wide:true})) :
    transition?.status === 'pending' ? control('取消学校转换','transition-cancel',
      inputField('转换取消原因','reason','',{required:true,textarea:true,wide:true})) : '';
  const enrolments = aaieAdmissionRow('当前就读学校',current?.school || item.currentSchool,current ? '已核对' : '待核对',currentButton) +
    aaieAdmissionRow('待入读学校',transition ? transition.to + ' · ' + transition.date : '未登记',
      transition?.status === 'pending' ? '待生效' : transition?.status === 'cancelled' ? '已取消' : '',transitionButton) +
    aaieAdmissionRow('OSHC',oshc?.file || '尚未确认新保单',oshc ? '已确认' : '待确认',newPolicy);
  const blockers = studentProgressionReadiness(detail,item);
  const blockRows = blockers.length ? '<ul>' + blockers.map(label=>'<li>' + esc(label) + '</li>').join('') + '</ul>' : '<p>完成条件已满足。</p>';
  const complete = operate ? (blockers.length ? '<button class="btn primary" disabled>确认升学办理完成</button>' :
    control('确认升学办理完成','complete',inputField('完成说明','reason','',{required:true,textarea:true,wide:true}),{},'primary')) : '';
  return aaieAdmissionCard('升学阶段',steps,advance) +
    aaieAdmissionCard('分段升学路径',segments,newSegment) +
    aaieAdmissionCard('目标学校与录取',aaieAdmissionRow('最终目标',finals.length + ' 所 · 最多 3 所'),newTarget) +
    item.targets.map(target=>studentProgressionShowTarget(student,item,target,operate)).join('') +
    aaieAdmissionCard('准备材料',materials,addMaterial) + aaieAdmissionCard('保单与学校转换',enrolments) +
    (item.status === 'active' ? aaieAdmissionCard('完成前核对',blockRows,complete) : '');
}

function studentProgressionCasePage(studentId, cycleId = '') {
  if (!studentProgressionActor()) return denied();
  const ctx = studentProgressionStudent(studentId);
  if (!ctx) return head('未找到学生','此学生不存在或不适用升学业务。',link('返回学生列表','students'));
  const {student,detail} = ctx;
  const cycles = stuCycles(student,detail);
  const items = studentProgressionList(detail);
  const exactCycle = cycleId ? cycles.find(cycle=>cycle.id === cycleId) : null;
  if (cycleId && !exactCycle) return head('未找到办理轮次','请核对学生和轮次。',link('返回升学记录',studentProgressionRoute(student.id)));
  const current = items.find(item=>['active','operational'].includes(item.status) && cycles.some(cycle=>cycle.id === item.cycleId && cycle.status === 'active'));
  const draft = items.find(item=>item.status === 'draft');
  const item = exactCycle ? items.find(row=>row.id === exactCycle.progressionCase) : draft || current;
  const cycle = item?.cycleId ? cycles.find(row=>row.id === item.cycleId) : exactCycle;
  const canWrite = !!studentProgressionActor(true);
  const canOperate = canWrite && (item?.status === 'draft' || cycle?.status === 'active');
  const back = link('学生档案','student/' + student.id + '/profile' + (cycle ? '/' + cycle.id : ''),'small');
  const open = !cycleId && canWrite ? studentProgressionNewButton(student,detail,false) +
    (draft ? '' : studentProgressionNewButton(student,detail,true)) : '';
  const cycleLinks = cycles.map(row=>aaieAdmissionRow('第 ' + row.id + ' 轮 · ' + stuLifecycleLabel(row.type),
    row.stage || (row.status === 'active' ? '办理中' : '历史轮次'),row.status === 'active' ? '进行中' : '已结案',
    link('查看学生轮次','student/' + student.id + '/profile/' + row.id,'small') +
    (row.progressionCase ? link('查看升学记录',studentProgressionRoute(student.id,row.id),'small') : ''))).join('');
  const drafts = items.filter(row=>!row.cycleId).map(row=>aaieAdmissionRow('升学 #' + row.sequence,row.targets[0].school +
    (row.reason ? ' · ' + row.reason : ''),STUDENT_PROGRESSION_STATUS[row.status])).join('');
  const displayHeader = head('升学办理 · ' + student.name,student.id + ' · ' + student.owner,back +
    (cycleId ? link('全部升学记录',studentProgressionRoute(student.id),'small') : '') + open);
  const trail = aaieAdmissionCard('申请轮次与草稿',cycleLinks + drafts);
  if (!item) return '<div class="admit-page">' + displayHeader + (exactCycle ? aaieAdmissionCard('升学记录',
    aaieAdmissionRow('此轮没有此工作区建立的升学记录','已有申请历史仍可从本轮学生档案查阅。')) : '') + trail + '</div>';

  const gate = studentProgressionGate(detail,item);
  const contractLink = finCan('student-contract') ? link('学生合同',
    'student/' + student.id + '/contracts' + (cycle ? '/' + cycle.id : ''),'small') : '';
  const source = item.sourceId && detail.contracts.find(row=>row.id === item.sourceId);
  const sourceLink = source && finCan('contract') ? link('查看关联合同',finContractRoute('signing',source.id),'small') : '';
  const bind = canOperate && item.businessType === 'school_progression' && !item.sourceId ? studentProgressionButton('关联升学合同',
    student,item,'bind',aaieAdmissionSelect('已完成的升学合同','sourceId',studentProgressionSourceChoices(detail,item))) : '';
  const activate = canOperate && item.status === 'draft' ? finButton('激活升学', () => finForm('激活升学',
    '<p class="wide">核对升学合同与当前活动周期。</p>' +
    aaieAdmissionCheck('如现有首次申请满足接管条件，确认将旧轮归入历史','takeover',false),
    values => {
      studentProgressionAction(student.id,item.id,'activate',values);
      location.hash = studentProgressionRoute(student.id,item.cycleId);
      return '升学周期已激活。';
    },'确认激活'),'primary') : '';
  const cancelLabel = item.status === 'draft' ? '取消升学草稿' : '停用升学';
  const cancel = canOperate && ['draft','active'].includes(item.status) ? studentProgressionButton(cancelLabel,student,item,'cancel',
    inputField(item.status === 'draft' ? '取消原因' : '停用原因','reason','',{required:true,textarea:true,wide:true})) : '';
  const close = canOperate && item.status === 'operational' ? studentProgressionButton('完成并关闭升学业务',student,item,'close',
    aaieAdmissionSelect('关闭结果','outcome',[['completed','明确无需继续签证办理'],['granted','签证已获批'],['refused','签证被拒']]) +
    inputField('关闭原因或签证结论','reason','',{required:true,textarea:true,wide:true}),{},'primary') : '';
  const admissions = item.cycleId && aaieAdmissionCanView('history',aaieAdmissionContext(student.id,item.cycleId)) ?
    link('查看本轮录取记录','admissions/' + student.id + '/history/' + item.cycleId,'small') : '';
  const summary = aaieAdmissionCard('升学 #' + item.sequence,aaieAdmissionRow(STUDENT_PROGRESSION_TYPES[item.businessType],
    [item.owner,item.currentSchool,item.currentYear,cycle ? '第 ' + cycle.id + ' 轮' : '尚未激活'].join(' · '),
    cycle?.status === 'closed' && item.status === 'active' ? '历史轮次' : STUDENT_PROGRESSION_STATUS[item.status], admissions) +
    aaieAdmissionRow('来源合同',gate.label + (item.sourceId ? ' · ' + item.sourceId : ''),'',sourceLink + contractLink + bind) +
    (item.reason ? aaieAdmissionRow('结案说明',item.reason) : ''),activate + cancel + close);
  const history = aaieAdmissionCard('办理和证据历史',item.events.map(row=>
    aaieAdmissionRow(row.message,row.actor + ' · ' + row.date)).join(''));
  return '<div class="admit-page">' + displayHeader + summary +
    studentProgressionCaseCards(student,detail,item,canOperate,gate) + history + trail +
    '<p class="demo-note">虚构业务资料。文件仅在当前会话记录名称与归属。</p></div>';
}
