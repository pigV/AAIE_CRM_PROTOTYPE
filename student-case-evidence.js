'use strict';

function studentCaseRoute(type,studentId,cycleId = '') {
  return ['casework',type,studentId,cycleId].filter(Boolean).map(encodeURIComponent).join('/');
}

function studentCasePage(type,studentId,cycleId) {
  const module = {transfer:'student-cases',progression:'progression-cases'}[type];
  if (!module || !opHasModule(module) || !opHasModule('students')) return denied();
  if (type === 'transfer') {
    return cycleId ? studentTransferCasePage(studentId,cycleId) : studentTransferIntakePage(studentId);
  }
  if (!studentId) return studentCaseModuleEntry(type);
  return studentProgressionCasePage(studentId,cycleId);
}

function studentCaseModuleEntry(type) {
  if (!opHasModule('students') || !opHasModule(type==='transfer'?'student-cases':'progression-cases')) return '';
  const rows = DEMO.students.flatMap(student=>{
    const detail = stuDetail(student.id);
    if (!detail || student.deleted) return [];
    return stuCycles(student,detail).filter(cycle=>type==='transfer' ? cycle.transferSource : cycle.progressionCase).map(cycle=>[
      link(student.name,studentCaseRoute(type,student.id,cycle.id),'small'),esc(student.id),esc(cycle.id),
      esc(type==='transfer' ? stuTransferCaseOwner(student.id,cycle.id) : student.owner),
    ]);
  });
  const title = type==='transfer'?'转学案件及来源合同':'升学案件及申请轮次';
  const actions = link('从学生档案办理','students','primary') + (type==='transfer' ? link('转学建案及验收档案','casework/transfer','small') : '');
  return finCard(title,rows.length ? finTable(['学生','学生号','申请轮次','负责人'],rows) : '<p>在学生档案选择学生后建立案件。</p>',actions);
}

function studentCaseEnrolments(ctx) {
  return ctx.detail.enrolment ??= {past:[],events:[]};
}

function studentCaseEnrolmentHistory(ctx,action,before,after,reason) {
  const registry = studentCaseEnrolments(ctx);
  const actor = opActor();
  (registry.events ??= []).unshift({action,date:aaieIntakeDay(),actor:actor.name,cycleId:String(ctx.cycle.id),
    before:before?.school || '',after:after?.school || '',reason});
  opEvent('学生学籍',action,ctx.key,reason);
}

function studentCaseCurrentSchool(ctx) {
  const registry = studentCaseEnrolments(ctx);
  return registry.current?.school || ctx.record.currentSchool || '';
}

function studentCaseConfirmCurrent(ctx,values) {
  const registry = studentCaseEnrolments(ctx);
  const reason = String(values.note || '').trim();
  const school = String(values.school || '').trim();
  const date = values.date ? aaieAdmissionReviewedDate(values.date,'当前学校开始日期') : registry.current?.date;
  if (!school || !reason) throw new Error('请填写当前学校和核对依据。');
  if (date && date > aaieIntakeDay()) throw new Error('当前学籍的开始日期不能在将来。');
  if (registry.upcoming || ctx.record.transitions.some(row=>row.status==='pending')) {
    throw new Error('有待入读转换，请先处理，再更正当前学籍。');
  }
  const before = registry.current || (ctx.record.currentSchool ? {school:ctx.record.currentSchool} : null);
  const revised = {...before, id:before?.id || 'ENROL-'+ctx.student.id+'-'+ctx.cycle.id,school,date,reason,cycleId:ctx.cycle.id,
    confirmedAt:aaieIntakeDay(),confirmedBy:opActor().name,
    year:String(values.year || before?.year || before?.yearLevel || ctx.student.grade || ''),course:String(values.course || before?.course || '')};
  registry.current = revised;
  ctx.record.currentSchool = school;
  studentCaseEnrolmentHistory(ctx,before?'更正当前学籍':'确认当前学籍',before,revised,reason);
  return '核对当前学校 · '+school+' · '+reason;
}

function studentCaseScheduleEnrolment(ctx,values) {
  const registry = studentCaseEnrolments(ctx);
  const from = registry.current || (ctx.record.currentSchool ? {school:ctx.record.currentSchool} : null);
  const to = String(values.school || '').trim();
  const reason = String(values.note || '').trim();
  const date = aaieAdmissionReviewedDate(values.date,'转换生效日期',true);
  if (!['transfer','progression'].includes(ctx.cycle.type) || !from || registry.upcoming ||
      ctx.record.transitions.some(row=>row.status==='pending')) {
    throw new Error('需要活动的转学或升学轮次、当前学籍且没有待生效转换。');
  }
  if (ctx.cycle.type==='transfer' && ctx.cycle.transferSource) {
    const accepted = aaieAdmissionFinal(ctx.record);
    const offer = accepted && ctx.record.offers.find(row=>row.id===accepted.offerId);
    if (!offer || opSchoolNormal(offer.name)!==opSchoolNormal(to)) throw new Error('待入读学校须与当前接受的转学分支一致。');
  }
  if (!to || from.school.toLowerCase()===to.toLowerCase() || !reason) throw new Error('请填写不同的待入读学校和依据。');
  if (from.date && date<from.date) throw new Error('转换时间不能早于当前学籍开始日期。');
  const row = {id:++ctx.record.sequence,from:from.school,to,date,reason,status:'pending',previous:{...from}};
  ctx.record.transitions.push(row);
  registry.upcoming = {school:to,date,reason,cycleId:ctx.cycle.id,transitionId:row.id,
    year:String(values.year || ctx.student.grade || ''),course:String(values.course || '')};
  studentCaseEnrolmentHistory(ctx,'登记待入读',from,registry.upcoming,reason);
  return '登记待入读 · '+to;
}

function studentCaseChangeEnrolment(ctx,operation,id,values) {
  const registry = studentCaseEnrolments(ctx);
  const row = ctx.record.transitions.find(item=>item.id===id);
  if (!row) throw new Error('找不到属于本轮的转换。');
  const reason = String(values.note || '').trim();
  if (operation === 'reverse-transition') {
    if (!reason) throw new Error('请填写冲正原因。');
    if (row.status === 'reversed') return '';
    if (row.status!=='applied' || !row.previous || registry.current?.transitionId!==row.id ||
        String(registry.current.cycleId)!==String(ctx.cycle.id) || registry.upcoming) {
      throw new Error('转换后的学籍已变化，当前不能冲正。');
    }
    const promoted = registry.current;
    registry.current = {...row.previous};
    registry.upcoming = {...promoted};
    registry.past = registry.past.filter(item=>item.transitionId!==row.id || String(item.endedByCycle)!==String(ctx.cycle.id));
    Object.assign(row,{status:'reversed',reverseReason:reason});
    ctx.record.currentSchool = row.from;
    studentCaseEnrolmentHistory(ctx,'冲正学籍转换',promoted,registry.current,reason);
    return '冲正学籍转换 · '+row.from;
  }
  if (row.status!=='pending' || registry.upcoming?.transitionId!==id ||
      String(registry.upcoming.cycleId)!==String(ctx.cycle.id)) throw new Error('待入读记录已变化。');
  const upcoming = registry.upcoming;
  if (operation==='cancel-transition') {
    if (!reason) throw new Error('请填写取消原因。');
    Object.assign(row,{status:'cancelled',cancelReason:reason});
    delete registry.upcoming;
    studentCaseEnrolmentHistory(ctx,'取消待入读',upcoming,registry.current,reason);
    return '取消待入读 · '+row.to;
  }
  if (!values.ack) return '';
  if (row.date > aaieIntakeDay()) throw new Error('尚未到生效日期，不能提前转换。');
  if (studentCaseCurrentSchool(ctx)!==row.from) throw new Error('当前学籍已变化，请核对后再切换。');
  registry.past.push({...row.previous,endedOn:row.date,transitionId:id,endedByCycle:ctx.cycle.id});
  registry.current = upcoming;
  delete registry.upcoming;
  row.status = 'applied';
  ctx.record.currentSchool = row.to;
  studentCaseEnrolmentHistory(ctx,'确认学校转换生效',row.previous,upcoming,row.reason);
  return '确认学校转换生效 · '+row.to;
}

function studentCaseEnrolmentCard(ctx) {
  if (!opHasModule('coe')) return '';
  const registry = studentCaseEnrolments(ctx);
  const all = (registry.events || []).filter(item=>ctx.live || item.cycleId===String(ctx.cycle.id));
  const rows = all.map(item=>[esc(item.date),esc(item.cycleId),esc(item.action),esc(item.before||'—'),
    esc(item.after||'—'),esc(item.reason),esc(item.actor)]);
  return rows.length ? finCard('学籍更正与转换历史',finTable(['日期','轮次','动作','前值','结果','依据','操作人'],rows)) : '';
}

function studentCaseCloseLinks(student,cycle) {
  const cycleId = String(cycle.id);
  const match = row => row.student===student.id && String(row.cycleId)===cycleId;
  for (const row of AAIE_INTAKE.contractLinks.filter(match)) {
    if (aaieContractLinkStatus(row)!=='Pending') continue;
    row.revokedAt = new Date().toISOString();
    row.linkDisposition = 'cycle_closed';
    aaieRecordEvent(row,'所属申请终止 · 链接已失效');
  }
  for (const row of AAIE_PLAN_LINKS.values()) {
    if (row.student!==student.id || String(row.cycle)!==cycleId) continue;
    const report = AAIE_ADMISSIONS.get(student.id+'/'+cycleId)?.reports.find(item=>item.id===row.report);
    if (report?.status!=='confirmed') row.revoked = true;
  }
}

function studentCaseContractEditable(student,detail,contract) {
  if (contract.transferIntake?.state==='consumed') return false;
  if (!contract.cycleId) return true;
  const cycle = stuCycles(student,detail).find(row=>String(row.id)===String(contract.cycleId));
  return Boolean(cycle && !cycle.reason && !cycle.takeoverCaseId && (!cycle.closedAt || cycle.status==='active'));
}

function studentCaseOfferCandidates(ctx,label) {
  const normalize = text => opSchoolNormal(text);
  const key = normalize(label);
  return ctx.record.schools.filter(school => {
    const catalog = OP_SCHOOLS.records.find(row=>row.id===school.resourceId);
    return [school.name,...(catalog?.aliases || [])].some(name=>normalize(name)===key);
  });
}

function studentCaseReviewOffer(ctx) {
  finForm('登记待分类 Offer',
    inputField('原件院校名称','name','',{required:true})+inputField('课程／年级','course','',{required:true})+
    inputField('收到日期','date',aaieIntakeDay(),{required:true,type:'date'})+
    '<label class="wide">Offer 原件<input name="original" type="file" accept=".pdf" required></label>',data=>{
      if (!aaieAdmissionCanOperate(ctx,'offers','new-offer') || ctx.cycle.type!=='initial' || ctx.record.higher) {
        throw new Error('此入口只适用于有权人员在有效普通申请登记原件。');
      }
      const name = String(data.name || '').trim();
      const course = String(data.course || '').trim();
      if (!name || !course || !data.original?.name || !/\.pdf$/i.test(data.original.name)) throw new Error('需填写原件名称和课程并上传 PDF。');
      const date = aaieAdmissionReviewedDate(data.date,'收到日期',true);
      const matches = studentCaseOfferCandidates(ctx,name);
      const school = matches.length===1 ? matches[0] : null;
      const row = {id:++ctx.record.sequence,name:school?.name || name,sourceName:name,course,date,
        file:data.original.name,original:data.original,status:'received',classification:school?'resolved':matches.length?'ambiguous':'unmatched',
        schoolId:school?.id,city:school?.city,sector:school?.sector};
      ctx.record.offers.push(row);
      aaieAdmissionEvent(ctx,'登记 Offer 原件 · '+row.file,state.role,'offer');
      opEvent('Offer','登记分类',ctx.key+'/'+row.id,row.classification);
      return '已保存原件及分类状态';
    },'登记原件');
}

function studentCaseClassifyOffer(ctx,offer) {
  const input = '<label>确认所属学校'+stuSelect('school','',[['','请选择'],...ctx.record.schools.map(school=>[
    String(school.id),school.name+' · '+school.city,
  ])])+'</label>';
  const label = offer.classification==='ambiguous' ? '多个同名候选' : '原名称未匹配';
  const matches = studentCaseOfferCandidates(ctx,offer.sourceName);
  finForm('核对 Offer 归属','<p class="wide">'+esc(label+' · '+offer.sourceName+' · '+offer.file)+'</p>'+
    (matches.length ? '<p class="wide">候选 '+esc(matches.map(row=>row.name).join('、'))+'</p>' : '')+
    input+inputField('原文、州或地址核对依据','reason','',{textarea:true,wide:true,required:true}),data=>{
      if (!aaieAdmissionCanOperate(ctx,'offers','new-offer') ||
          !ctx.record.offers.includes(offer) || !['ambiguous','unmatched'].includes(offer.classification)) throw new Error('原状态已变化。');
      const school = ctx.record.schools.find(row=>String(row.id)===data.school);
      const reason = String(data.reason || '').trim();
      if (!school || !reason || matches.length && !matches.some(row=>row.id===school.id)) throw new Error('请从有效候选中确认归属并填写依据。');
      Object.assign(offer,{schoolId:school.id,name:school.name,city:school.city,sector:school.sector,
        classification:'resolved',classificationReason:reason});
      aaieAdmissionEvent(ctx,'核对 Offer 归属 · '+offer.sourceName+' → '+school.name,state.role,'offer');
      opEvent('Offer','人工核对归属',ctx.key+'/'+offer.id,reason);
      return '已核对学校归属，原件仍可查看';
    },'确认归属');
}

function studentCaseCanConfirmTuition(ctx,doc) {
  const final = aaieAdmissionFinal(ctx.record);
  const current = ctx.record.documents.filter(row=>row.finalId===final?.id && ['COE','COE_CAAW'].includes(row.kind) &&
    !row.historical && row.validity!=='historical').at(-1);
  return aaieAdmissionCanOperate(ctx,'enrolment','new-document') && finCan('revenue') && opHasModule('offer') &&
    ctx.record.documents.includes(doc) && current===doc && Boolean(final && doc.file && doc.reference) &&
    Boolean(doc.original || ctx.detail.documents.find(row=>row.id===doc.documentId)?.original);
}

function studentCaseCoeCourses(ctx,doc) {
  const courses = doc.courseDetails || [];
  const fields = [0,1,2].map((index)=>
    '<fieldset class="wide"><legend>课程 '+(index+1)+'</legend>'+
    inputField('课程名称','course_'+index,courses[index]?.name || (index===0?doc.course || '':''))+
    inputField('课程类型','kind_'+index,courses[index]?.kind || (index===0?'主课':'语言'),{options:['主课','语言','预科']})+
    inputField('确认学费（AUD）','fee_'+index,courses[index]?(courses[index].amount/100).toFixed(2):'')+
    '</fieldset>').join('');
  finForm('确认 CoE 课程及学费',
    '<p class="wide">'+esc('原件 '+doc.file+' · CoE '+doc.reference+' · 录取依据 #'+doc.finalId)+'</p>'+
    fields+inputField('证据与确认说明','note','',{required:true,wide:true}), data=>{
      if (!studentCaseCanConfirmTuition(ctx,doc)) throw new Error('CoE 原件、录取依据或账号权限已变化，请重新打开。');
      const reason = String(data.note || '').trim();
      if (!reason) throw new Error('请填写证据与确认说明。');
      const rows = [];
      for (let index=0;index<3;index++) {
        const name = String(data['course_'+index] || '').trim();
        const price = String(data['fee_'+index] || '').trim();
        if (!name && !price) continue;
        if (!name || !price) throw new Error('每个选中的课程须填写名称与确认金额。');
        const amount = finCommissionCents(price);
        if (amount<=0) throw new Error('课程确认金额须大于零。');
        rows.push({name,kind:data['kind_'+index],amount});
      }
      if (!rows.length) throw new Error('请先核对一门或多门课程。');
      const main = rows.filter(row=>row.kind==='主课');
      if (!main.length) throw new Error('请选择主课，并将语言或预科费用单列。');
      doc.courseDetails = rows;
      (doc.tuitionHistory ??= []).unshift({rows,source:doc.file,reason,date:aaieIntakeDay(),actor:opActor().name});
      ctx.record.finTuition = {amount:main.reduce((total,row)=>total+row.amount,0),reference:doc.reference,
        coeId:doc.id,finalId:doc.finalId,evidence:reason};
      aaieAdmissionEvent(ctx,'确认 CoE 课程学费 · '+doc.reference,state.role,'coe');
      opEvent('CoE','确认课程学费',ctx.key+'/'+doc.id,reason);
      return '课程学费已确认，CoE 原件保持不变';
    },'确认课程学费');
}

function studentCaseCoeSources(ctx) {
  const docs = ctx.record.documents.filter(row=>['COE','COE_CAAW'].includes(row.kind));
  const rows = docs.flatMap(doc=>(doc.tuitionHistory || []).flatMap(history=>history.rows.map(row=>[
    esc(doc.reference||doc.id),esc(history.source),esc(row.name),esc(row.kind),finMoney(row.amount),esc(history.date+' · '+history.actor),
  ])));
  return rows.length && opHasModule('offer') && finCan('revenue') ?
    finCard('课程与确认学费历史',finTable(['CoE','原件','课程','类别','金额','确认记录'],rows)) : '';
}
