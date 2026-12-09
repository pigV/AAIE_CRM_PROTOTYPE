'use strict';

const INTEGRATION_COMMISSION_SCHOOL = 'S-DEMO-41';

function integrationSchoolContext(ctx) {
  if (!ctx?.detail.initialIntake?.parentToken || ctx.cycle.type !== 'initial') return null;
  const final = aaieAdmissionFinal(ctx.record);
  const offer = final && ctx.record.offers.find(row => row.id === final.offerId && row.status === 'accepted');
  if (!offer || offer.schoolId !== 41) return null;
  const coe = ctx.record.documents.filter(row =>
    row.finalId === final.id && !row.historical && ['COE','COE_CAAW'].includes(row.kind)).at(-1);
  return {final,offer,coe};
}

function integrationCommissionKey(ctx) {
  return 'EC-' + ctx.student.id + '-' + ctx.cycle.id;
}

function integrationSaveEnrolment(studentId,cycleId,finalId,coeId,data) {
  const ctx = aaieAdmissionContext(studentId,cycleId);
  const current = integrationSchoolContext(ctx);
  if (!ctx?.live || !aaieAdmissionCanOperate(ctx,'enrolment','set-current') || !opHasModule('offer') || !opHasModule('payments') || !current ||
      current.final.id !== finalId || current.coe?.id !== coeId) {
    throw new Error('当前入读、文件或权限已变化，请重新核对。');
  }
  const date = finCommissionDay(data.date,current.coe.start || current.offer.date || '2000-01-01');
  const evidence = String(data.evidence || '').trim();
  const tuition = finCommissionCents(data.amount);
  if (!current.final.paid || !current.coe.reference || !evidence || tuition <= 0 || data.ack !== '1') {
    throw new Error('请核对本轮已确认的学校付款、CoE 编号、实际开学证据和学费金额。');
  }
  const previous = ctx.record.finCommencement;
  const commissionId = integrationCommissionKey(ctx);
  if (Object.values(finCommissionState.claims).some(row => row.source === commissionId)) {
    throw new Error('此项目已经申领，请在佣金档案留存更正依据。');
  }
  ctx.record.finCommencement = {date,finalId,coeId,confirmed:true,evidence};
  ctx.record.finTuition = {amount:tuition,finalId,coeId,reference:current.coe.reference,evidence};
  FIN_COMMISSION_CASES[commissionId] ??= {payer:'toorak',cycle:'首次申请 · 轮次 '+ctx.cycle.id,
    cycleId:String(ctx.cycle.id),component:commissionId,student:ctx.student.id,school:INTEGRATION_COMMISSION_SCHOOL};
  const message = previous ? '更新实际入读与学费依据' : '确认实际入读与学费依据';
  aaieAdmissionEvent(ctx,message+' · '+evidence,state.role,'coe');
  opEvent('录取与入学',message,commissionId,evidence);
  return message;
}

function integrationAdmissionSource(studentId,tab,cycleId) {
  if (!studentId || !['enrolment','offers','history'].includes(tab)) return '';
  const ctx = aaieAdmissionContext(studentId,cycleId);
  if (!ctx || !aaieAdmissionCanView(tab,ctx) || !ctx.detail.initialIntake?.parentToken) return '';
  const current = integrationSchoolContext(ctx);
  const commissionId = integrationCommissionKey(ctx);
  const contract = ctx.detail.contracts.find(row => String(row.cycleId)===String(ctx.cycle.id));
  const billing = FIN_BILLING.cases.get('CASE-'+ctx.student.id+'-'+ctx.cycle.id);
  const commencement = ctx.record.finCommencement;
  const currentEnrolment = commencement && current && commencement.finalId===current.final.id &&
    commencement.coeId===current.coe?.id ? commencement : null;
  const rows = [
    ['学生及申请轮次',esc(ctx.student.id+' / '+ctx.cycle.id)],
    ['合同',!finCan('contract') ? '—' : !contract ? '待建立' : link(esc(contract.id),'contracts/history/'+contract.id,'small')],
    ...(opHasModule('offer') ? [['最终 Offer',current ? esc('#'+current.offer.id+' · '+current.offer.file) : '待核对']] : []),
    ...(opHasModule('coe') ? [
      ['CoE',current?.coe ? esc('#'+current.coe.id+' · '+current.coe.reference) : '待核对'],
      ['实际开学',currentEnrolment ? esc(currentEnrolment.date+' · '+currentEnrolment.evidence) : '待核对'],
    ] : []),
    ['客户收费',billing && finCan('revenue')
      ? link('查看本轮收费','revenue/cases/'+ctx.student.id+'/'+ctx.cycle.id,'small') : '—'],
  ];
  const actions = [];
  if (current && opHasModule('offer') && opCan('schools')) actions.push(link('学校资料','schools/list/'+INTEGRATION_COMMISSION_SCHOOL,'small'));
  if (current?.coe && aaieAdmissionCanOperate(ctx,'enrolment','set-current') &&
      opHasModule('offer') && opHasModule('payments') && tab==='enrolment') {
    actions.push(finButton('确认实际开学及学费',() => finForm('复核本轮实际开学与学费',
      '<p class="wide">依据 '+esc(current.coe.reference)+' · '+esc(current.offer.name)+'</p>'+
      inputField('实际开学日期','date',currentEnrolment?.date || current.coe.start,{type:'date',required:true})+
      inputField('核实的学校学费（AUD）','amount',currentEnrolment ? (ctx.record.finTuition.amount/100).toFixed(2) : '',{required:true})+
      inputField('实际开学及学费来源','evidence',currentEnrolment?.evidence || '',{required:true,wide:true})+
      '<label class="wide"><input type="checkbox" name="ack" value="1" required> 已核对本轮录取、CoE、学校付款与开学证明</label>',
      data=>integrationSaveEnrolment(studentId,String(ctx.cycle.id),current.final.id,current.coe.id,data),'确认登记'),'primary'));
  }
  if (Object.hasOwn(FIN_COMMISSION_CASES,commissionId) && finCan('pilot')) {
    actions.push(link('佣金预测及申领','revenue/direct/'+commissionId,'small'));
  }
  return finCard('本轮业务来源',finTable(['对象','记录'],rows),actions.join(''));
}
