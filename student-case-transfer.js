'use strict';

const STU_TRANSFER_STATUS = {
  preparing:'准备中', in_progress:'办理中', paused:'已暂停', completed:'已完成',
  cancelled:'已取消', failed:'已失败', archived:'已归档',
};
const STU_TRANSFER_BRANCH_STATES = {
  application_submitted:'已递交', awaiting_interview:'等待面试', awaiting_result:'等待结果',
  interview_failed:'面试未通过', school_full:'学校额满', grades_insufficient:'成绩未达要求',
  parent_withdrawn:'家长撤回', other:'其他结果',
};
const STU_TRANSFER_TERMINAL_BRANCHES = ['interview_failed','school_full','grades_insufficient','parent_withdrawn'];
const STU_TRANSFER_ARRANGEMENTS = {guardianship:'监护',accommodation:'住宿',oshc:'OSHC',visa:'签证'};
const STU_TRANSFER_ARRANGEMENT_STATES = {existing:'沿用',updated:'更新',pending:'待核对',not_applicable:'不适用'};
const STU_TRANSFER_PAYMENT_TYPES = {deposit:'占位费',first_payment:'首期学费',other:'其他付款'};
const STU_TRANSFER_LIFECYCLE = {
  pause:'暂停', resume:'恢复办理', fail:'标记失败', cancel:'取消案件',
  complete:'确认转学完成', 'undo-completion':'撤销完成', archive:'归档', unarchive:'取消归档',
  'close-lifecycle':'关闭业务周期',
};

function stuTransferStaff(actor) {
  return actor?.active && !actor.deleted && ['管理员','经理','顾问'].includes(actor.role) &&
    opHasModule('student-cases',actor) && opHasModule('students',actor);
}

function stuTransferCaseState(ctx) {
  const r=ctx.record;
  if (!r.transferCase) {
    const namedOwner=opAccounts.find(account=>stuTransferStaff(account) && account.name===ctx.student.owner);
    const creator=opAccounts.find(account=>account.name===ctx.cycle.transferSource?.consumedBy);
    const owner=namedOwner || (stuTransferStaff(creator) && creator) || opAccountForRole('顾问');
    r.transferCase={status:r.offers.length?'in_progress':'preparing',ownerId:owner.id,
      collaborators:[],watchers:[],events:[],requirements:[],arrangements:{},materials:[]};
  }
  return r.transferCase;
}

function stuTransferCaseOwner(studentId,cycleId) {
  const ctx=aaieAdmissionContext(studentId,String(cycleId));
  if (!ctx || ctx.cycle.type!=='transfer' || !ctx.cycle.transferSource) return ctx?.student.owner || '';
  const owner=stuTransferCaseState(ctx).ownerId;
  return opAccounts.find(account=>account.id===owner)?.name || '待分派';
}

function stuTransferMayCase(ctx,actor=opActor()) {
  if (ctx?.cycle.type!=='transfer' || !stuTransferStaff(actor)) return false;
  const item=stuTransferCaseState(ctx);
  return ['管理员','经理'].includes(actor.role) || [item.ownerId,...item.collaborators].includes(actor.id);
}

function stuTransferCaseCanWrite(ctx) {
  return Boolean(ctx?.live && stuTransferMayCase(ctx) && ['preparing','in_progress'].includes(stuTransferCaseState(ctx).status));
}

function stuTransferAssignmentAllowed(ctx) {
  return stuTransferCaseCanWrite(ctx) && ['管理员','经理'].includes(opActor()?.role);
}

function stuTransferLifecycleAllowed(ctx,action) {
  if (!Object.hasOwn(STU_TRANSFER_LIFECYCLE,action) || !stuTransferMayCase(ctx)) return false;
  const c=stuTransferCaseState(ctx);
  const manager=['管理员','经理'].includes(opActor().role);
  if (action==='archive') return manager && ['completed','cancelled','failed'].includes(c.status);
  if (action==='unarchive') return manager && c.status==='archived';
  if (action==='undo-completion') return manager && c.status==='completed' && c.completion && !c.closed &&
    !ctx.cycles.some(cycle=>cycle!==ctx.cycle && cycle.status==='active');
  if (action==='close-lifecycle') return ctx.live && c.status==='completed' && !c.closed;
  if (!ctx.live) return false;
  if (action==='resume') return c.status==='paused';
  if (['cancel','fail'].includes(action)) return ['preparing','in_progress','paused'].includes(c.status);
  if (action==='pause') return c.status==='in_progress';
  return ['preparing','in_progress'].includes(c.status);
}

function stuTransferActiveAcceptance(ctx) {
  const final=aaieAdmissionFinal(ctx.record);
  return final && ctx.record.branches.some(branch=>branch.id===final.branchId && branch.status==='active') ? final : null;
}

function stuTransferPaymentStatus(ctx) {
  const final=stuTransferActiveAcceptance(ctx);
  const requirements=stuTransferCaseState(ctx).requirements.filter(row=>row.finalId===final?.id);
  const resolved=requirements.length && requirements.every(row=>row.status==='paid' || row.status==='not_applicable');
  return {final,requirements,ready:Boolean(resolved)};
}

function stuTransferSyncPayment(ctx) {
  const {final,requirements,ready}=stuTransferPaymentStatus(ctx);
  if (!final) return;
  const proof=ready && requirements.flatMap(row=>row.proofs).find(row=>row.validity==='current');
  final.paid=proof?.paymentId || undefined;
  final.paidReference=ready ? (proof?.file || '本分支付款不适用') : '';
}

function stuTransferMoney(value,label,allowZero=false) {
  const text=String(value??'').trim(), amount=Number(text);
  if (!/^\d+(\.\d{1,2})?$/.test(text) || !Number.isSafeInteger(Math.round(amount*100)) || (!allowZero && !amount)) {
    throw new Error('请输入有效的'+label+'，最多两位小数。');
  }
  return Math.round(amount*100);
}

function stuTransferCompletion(ctx) {
  const r=ctx.record, c=stuTransferCaseState(ctx);
  const {final,ready}=stuTransferPaymentStatus(ctx);
  const offer=r.offers.find(row=>row.id===final?.offerId && row.validity!=='historical' && row.valid && row.signedFile);
  const doc=r.documents.find(row=>row.finalId===final?.id && row.branchId===final?.branchId &&
    row.validity==='current' && ['COE','COE_CAAW','LetterOfConfirmation'].includes(row.kind));
  const enrolment=studentCaseEnrolments(ctx);
  const upcoming=enrolment.upcoming;
  return {
    upcoming,
    blockers:[
      [offer,'本分支有效 Offer 及已签版本'], [ready,'本分支应付金额和付款凭证'],
      [doc,'本分支有效 CoE 或确认函'], [c.materials.some(row=>row.validity==='current'),'本轮成绩单或原学校报告'],
      [enrolment.current,'权威当前学籍'],
      [offer && upcoming && String(upcoming.cycleId)===String(ctx.cycle.id) &&
        (upcoming.schoolId===offer.schoolId || upcoming.school===offer.name),'本轮最终学校的待入读学籍'],
      [stuTransferCaseOwner(ctx.student.id,ctx.cycle.id),'本案负责人'],
    ].filter(([present])=>!present).map(([,label])=>label),
    warnings:Object.keys(STU_TRANSFER_ARRANGEMENTS).filter(key=>{
      const current=c.arrangements[key]?.records.at(-1);
      return !current || current.status==='pending' || (current.status!=='not_applicable' && !current.source);
    }),
  };
}

function stuTransferTransition(ctx,action,values) {
  if (!stuTransferLifecycleAllowed(ctx,action)) throw new Error('当前状态或权限禁止此操作。');
  const c=stuTransferCaseState(ctx), status=c.status;
  const reason=String(values.reason||'').trim();
  if (['pause','cancel','fail','undo-completion','close-lifecycle'].includes(action) && !reason) throw new Error('请填写操作原因。');
  if (['complete','undo-completion','close-lifecycle'].includes(action) && !values.ack) throw new Error('请明确确认此操作。');
  if (action==='pause') Object.assign(c,{status:'paused',resumeStatus:status});
  if (action==='resume') c.status=c.resumeStatus;
  if (['cancel','fail'].includes(action)) {
    const enrolment=studentCaseEnrolments(ctx);
    const upcoming=enrolment.upcoming;
    if (upcoming && String(upcoming.cycleId)===String(ctx.cycle.id))
      studentCaseChangeEnrolment(ctx,'cancel-transition',upcoming.transitionId,{note:reason});
    c.status=action==='cancel'?'cancelled':'failed';
    Object.assign(ctx.cycle,{status:'closed',reason,closedAt:aaieIntakeDay()});
    studentCaseCloseLinks(ctx.student,ctx.cycle);
  }
  if (action==='archive') Object.assign(c,{status:'archived',terminalStatus:status});
  if (action==='unarchive') c.status=c.terminalStatus;
  if (action==='complete') {
    const {upcoming,blockers}=stuTransferCompletion(ctx);
    if (blockers.length) throw new Error('尚未满足：'+blockers.join('、')+'。');
    c.completion={previous:status,effectiveDate:upcoming.date || upcoming.effectiveDate,transitionId:upcoming.transitionId};
    c.status='completed';
  }
  if (action==='undo-completion') {
    const enrolment=studentCaseEnrolments(ctx), completion=c.completion;
    if (!enrolment.upcoming && enrolment.current?.transitionId===completion.transitionId) {
      studentCaseChangeEnrolment(ctx,'reverse-transition',completion.transitionId,{note:reason});
    } else if (!enrolment.upcoming || enrolment.upcoming.transitionId!==completion.transitionId ||
      completion.effectiveDate!==(enrolment.upcoming.date || enrolment.upcoming.effectiveDate)) {
      throw new Error('入读学籍已变更，请核对学籍后更正。');
    }
    c.status=c.completion.previous;
    c.completion=null;
  }
  if (action==='close-lifecycle') {
    if (!['completed','granted','refused'].includes(values.result)) throw new Error('请选择关闭结果。');
    c.closed=values.result;
    Object.assign(ctx.cycle,{status:'closed',closedAt:aaieIntakeDay(),reason});
    studentCaseCloseLinks(ctx.student,ctx.cycle);
  }
  return [STU_TRANSFER_LIFECYCLE[action],STU_TRANSFER_STATUS[status]+' → '+STU_TRANSFER_STATUS[c.status],reason].filter(Boolean).join(' · ');
}

function stuTransferCaseCommand(ctx,action,id,branchId,values) {
  if (Object.hasOwn(STU_TRANSFER_LIFECYCLE,action)) return stuTransferTransition(ctx,action,values);
  if (action==='apply-enrolment') {
    if (!ctx.live || !stuTransferMayCase(ctx) || stuTransferCaseState(ctx).status!=='completed' || !opHasModule('coe'))
      throw new Error('转学完成后可在生效日期确认学校转换。');
    return studentCaseChangeEnrolment(ctx,'apply-transition',id,values);
  }
  if (!stuTransferCaseCanWrite(ctx)) throw new Error('当前案件为只读或您无办理权限。');
  const r=ctx.record, c=stuTransferCaseState(ctx);
  const branch=r.branches.find(row=>row.id===branchId && row.status==='active');
  const final=stuTransferActiveAcceptance(ctx);
  const offer=r.offers.find(row=>row.id===id && row.branchId===branch?.id && row.validity!=='historical');
  const doc=r.documents.find(row=>row.id===id && row.branchId===branch?.id && row.validity==='current');
  const requirement=c.requirements.find(row=>row.id===id && row.branchId===branch?.id && row.finalId===final?.id);
  const text=(key)=>String(values[key]||'').trim();
  const required=(key,label)=>{
    const value=text(key);
    if (!value) throw new Error('请填写'+label+'。');
    return value;
  };
  const file=()=>{
    if (!values.original?.name) throw new Error('请选择本地证明文件。');
    return values.original.name;
  };
  const currentBranch=()=>{
    if (!branch || branch.id!==final?.branchId) throw new Error('请选择当前接受的转学分支。');
  };
  if (action==='add-branch') return aaieAdmissionStaffAction(ctx,'add-transfer-branch',0,values);
  if (action==='classify-branch') {
    const school=r.schools.find(row=>row.id===Number(values.school) && ['public','private'].includes(row.sector));
    if (!branch || !school || branch.schoolSnapshot?.sector!=='unclassified' || r.offers.some(row=>row.branchId===branch.id) ||
      r.branches.some(row=>row.id!==branch.id && row.schoolId===school.id && row.status==='active')) {
      throw new Error('请选择尚未绑定正式证据且没有重复分支的目标学校。');
    }
    const reason=required('reason','学校匹配依据');
    const previous=branch.name;
    Object.assign(branch,{schoolId:school.id,schoolSnapshot:school,name:school.name,city:school.city,originalLabel:previous});
    return '核对分支学校 · '+[previous,school.name,reason].join(' · ');
  }
  if (action==='branch-state') {
    if (!branch || !Object.hasOwn(STU_TRANSFER_BRANCH_STATES,values.result)) throw new Error('请选择有效的活动转学分支和状态。');
    if (branch.caseState===values.result) return '';
    const terminal=STU_TRANSFER_TERMINAL_BRANCHES.includes(values.result);
    if (terminal && final?.branchId===branch.id) throw new Error('请先切换接受学校，保留原接受依据。');
    const note=values.result==='other' || terminal ? required('reason','分支结果原因') : text('reason');
    if (values.result==='application_submitted' && !c.materials.some(row=>row.validity==='current') && !values.ack) {
      throw new Error('材料未齐，请明确确认仍需登记递交。');
    }
    branch.caseState=values.result;
    if (terminal) branch.status=values.result==='parent_withdrawn'?'withdrawn':'cancelled';
    c.status='in_progress';
    return [branch.name,STU_TRANSFER_BRANCH_STATES[values.result],note].filter(Boolean).join(' · ');
  }
  if (['offer-file','offer-replace'].includes(action)) {
    if (!branch || !opHasModule('offer') || (action==='offer-replace' && !offer)) throw new Error('Offer 的来源分支或权限不匹配。');
    if (!['public','private'].includes(branch.schoolSnapshot?.sector)) throw new Error('请先核对分支学校及公私校归属。');
    if (offer && r.offers.some(row=>row.replaces===offer.id && row.validity==='current')) throw new Error('已有候选换版，请先处理现有版本。');
    const reason=offer ? required('reason','替换原因') : '';
    const name=file();
    const date=aaieAdmissionReviewedDate(values.date,'录取日期');
    const expiry=aaieAdmissionReviewedDate(values.expiry,'有效期');
    const deposit=text('deposit');
    if (deposit) stuTransferMoney(deposit,'占位费',true);
    if (!['Offer','SignedOffer'].includes(values.reviewType) || !values.ack || (date && expiry && date>expiry)) throw new Error('请核对录取类型、学生和分支学校。');
    aaieAdmissionStaffAction(ctx,'new-offer',0,{...values,date,expiry,deposit,file:name,branch:branch.id});
    const row=r.offers.at(-1);
    Object.assign(row,{original:values.original,validity:'current',replaces:offer?.id,version:(offer?.version||0)+1});
    if (offer && final?.offerId!==offer.id) Object.assign(offer,{validity:'historical',valid:false,replacedBy:row.id,reason});
    else if (offer) row.reason=reason;
    c.status='in_progress';
    return (offer?'换版 Offer · ':'审核归档 Offer · ')+branch.name+' · '+name+(reason?' · '+reason:'');
  }
  if (['offer-valid','offer-sign','offer-history','offer-accept'].includes(action)) {
    if (!branch || !offer || !opHasModule('offer')) throw new Error('请选择本分支当前的 Offer。');
    if (action==='offer-history') {
      if (final?.offerId===offer.id) throw new Error('当前接受的 Offer 必须保留为办理依据。');
      const reason=required('reason','转为历史的原因');
      Object.assign(offer,{valid:false,validity:'historical',reason});
      return '标记 Offer 历史 · '+offer.file+' · '+reason;
    }
    if (!values.ack || (offer.expiry && offer.expiry<aaieIntakeDay())) throw new Error('请核对 Offer，超过有效期的文件不能确认或接受。');
    if (action==='offer-valid') return offer.valid ? '' : aaieAdmissionStaffAction(ctx,'validate-transfer-offer',id,values);
    if (action==='offer-sign') {
      const name=file();
      const previous=offer.signedOriginal;
      const result=aaieAdmissionStaffAction(ctx,'sign-transfer-offer',id,{...values,file:name});
      if (previous) (offer.signedHistory??=[]).push(previous);
      offer.signedOriginal=values.original;
      if (final?.offerId===id) final.signed=name;
      return result;
    }
    if (final?.branchId===branch.id && offer.replaces===final.offerId) {
      if (!offer.valid || !offer.signedFile || !values.resetPayment) throw new Error('请确认换版 Offer 和重新核对付款。');
      const reason=required('reason','接受换版原因');
      const previous=r.offers.find(row=>row.id===final.offerId);
      Object.assign(previous,{validity:'historical',valid:false,replacedBy:offer.id,reason});
      Object.assign(final,{status:'superseded',reason});
      offer.status='accepted';
      r.acceptances.push({id:++r.sequence,offerId:offer.id,branchId:branch.id,status:'active',signed:offer.signedFile});
      return '接受同分支新版 Offer · '+offer.file+' · '+reason;
    }
    return aaieAdmissionStaffAction(ctx,'select-offer',id,{...values,note:text('reason')});
  }
  if (action==='payment-requirement') {
    currentBranch();
    if (!Object.hasOwn(STU_TRANSFER_PAYMENT_TYPES,values.kind)) throw new Error('请选择付款要求类型。');
    if (c.requirements.some(row=>row.kind===values.kind && row.finalId===final.id)) return '';
    const basis=r.offers.find(row=>row.id===final.offerId);
    const extracted=values.kind==='deposit' && basis?.deposit ? stuTransferMoney(basis.deposit,'Offer 提取金额',true) : null;
    const currency=extracted!==null ? basis.depositCurrency || 'AUD' : required('currency','币种');
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('请输入三位大写币种。');
    const amount=values.amount ? stuTransferMoney(values.amount,'要求金额',true) : extracted;
    const reason=extracted!==null && amount!==extracted ? required('reason','金额更正原因') : text('reason');
    c.requirements.push({id:++r.sequence,kind:values.kind,branchId:branch.id,finalId:final.id,offerId:final.offerId,
      extracted,amount,currency,reason,status:'pending',proofs:[]});
    stuTransferSyncPayment(ctx);
    return '建立付款要求 · '+STU_TRANSFER_PAYMENT_TYPES[values.kind]+' · '+branch.name;
  }
  if (['payment-amount','payment-status','payment-proof','payment-replace','payment-detach'].includes(action)) {
    currentBranch();
    if (!requirement) throw new Error('付款要求与当前接受记录不匹配。');
    const payment=requirement;
    const proof=payment.proofs.find(row=>row.validity==='current');
    if (action==='payment-amount') {
      const amount=stuTransferMoney(values.amount,'要求金额',true);
      if (payment.amount===amount) return '';
      const reason=required('reason','金额更正原因');
      Object.assign(payment,{amount,reason,status:'pending'});
    } else if (action==='payment-status') {
      if (!['pending','paid','not_applicable','refunded'].includes(values.result)) throw new Error('请选择付款状态。');
      if (payment.status===values.result) return '';
      if (values.result==='paid' && (!proof || payment.amount===null || proof.amount<payment.amount)) {
        throw new Error('当前凭证金额尚不足以确认全额付款。');
      }
      payment.reason=values.result==='paid' ? text('reason') : required('reason','付款状态变更原因');
      payment.status=values.result;
    } else if (action==='payment-detach') {
      if (!proof) return '';
      const reason=required('reason','拆除凭证原因');
      Object.assign(proof,{validity:'historical',reason});
      Object.assign(r.payments.find(row=>row.id===proof.paymentId),{status:'detached',bindingStatus:'historical'});
      payment.status='pending';
    } else {
      if ((action==='payment-replace')!==Boolean(proof)) throw new Error('当前凭证状态已变化，请重新打开付款要求。');
      const reason=proof ? required('reason','替换凭证原因') : '';
      const amount=stuTransferMoney(values.amount,'实付金额');
      const date=aaieAdmissionReviewedDate(values.date,'付款日期',true);
      if (!values.ack) throw new Error('请核对付款学生、学校及凭证归属。');
      const name=file();
      aaieAdmissionStaffAction(ctx,'new-payment',0,{file:name,date,amount:(amount/100).toFixed(2),currency:payment.currency,
        category:STU_TRANSFER_PAYMENT_TYPES[payment.kind],payee:branch.name});
      const row=r.payments.at(-1);
      Object.assign(row,{original:values.original,status:'linked',bindingStatus:'current',requirementId:payment.id});
      if (proof) {
        Object.assign(proof,{validity:'historical',reason,replacedBy:row.id});
        Object.assign(r.payments.find(prior=>prior.id===proof.paymentId),{status:'replaced',bindingStatus:'historical'});
      }
      payment.proofs.push({paymentId:row.id,file:name,amount,date,original:values.original,validity:'current',reason});
      payment.status='pending';
    }
    stuTransferSyncPayment(ctx);
    const label={'payment-amount':'更正金额','payment-status':'核对付款状态','payment-proof':'关联付款凭证',
      'payment-replace':'替换凭证','payment-detach':'拆除凭证'}[action];
    return [label,STU_TRANSFER_PAYMENT_TYPES[payment.kind],branch.name,text('reason')].filter(Boolean).join(' · ');
  }
  if (['admission-file','admission-replace','admission-history'].includes(action)) {
    if (!branch || !opHasModule('coe')) throw new Error('入学文件的来源分支或权限不匹配。');
    if (action!=='admission-file' && !doc) throw new Error('请选择本分支的当前文件。');
    const reason=doc ? required('reason','文件更正原因') : '';
    if (action==='admission-history') {
      Object.assign(doc,{validity:'historical',reason});
      return '标记入学文件为历史 · '+doc.file+' · '+reason;
    }
    currentBranch();
    if (!stuTransferPaymentStatus(ctx).ready) throw new Error('当前接受分支的付款要求尚未满足。');
    const kind=doc?.kind || values.kind;
    if (!['COE','COE_CAAW','LetterOfConfirmation'].includes(kind) || !values.ack) throw new Error('请核对入学文件类型和分支归属。');
    if (!doc && r.documents.some(row=>row.kind===kind && row.finalId===final.id && row.validity==='current')) throw new Error('本分支已有该文件类型，请使用替换。');
    const start=aaieAdmissionReviewedDate(values.date,'入学日期',true);
    const name=file();
    const reference=required('reference','文件编号');
    r.documents.push({id:++r.sequence,kind,file:name,original:values.original,reference,start,branchId:branch.id,
      finalId:final.id,schoolId:branch.schoolId,validity:'current',version:(doc?.version||0)+1,replaces:doc?.id});
    if (doc) Object.assign(doc,{validity:'historical',reason,replacedBy:r.documents.at(-1).id});
    return (doc?'换版入学文件 · ':'审核归档入学文件 · ')+branch.name+' · '+name;
  }
  if (['arrangement','arrangement-evidence','arrangement-history','academic'].includes(action)) {
    const reason=required('reason','核对依据');
    if (action==='academic') {
      const name=file();
      if (!['成绩单','原学校报告'].includes(values.kind)) throw new Error('请选择有效的学业材料类型。');
      const prior=c.materials.find(row=>row.kind===values.kind && row.validity==='current');
      if (prior) Object.assign(prior,{validity:'historical',reason});
      c.materials.push({kind:values.kind,file:name,original:values.original,validity:'current',reason});
      return '确认学业材料 · '+name;
    }
    const key=values.kind;
    if (!Object.hasOwn(STU_TRANSFER_ARRANGEMENTS,key)) throw new Error('请选择入学安排类型。');
    const stored=c.arrangements[key] || {records:[],evidence:[]};
    if (action==='arrangement') {
      if (!Object.hasOwn(STU_TRANSFER_ARRANGEMENT_STATES,values.result)) throw new Error('请选择有效安排状态。');
      const source=['existing','updated'].includes(values.result) ? required('source','安排来源或记录') : text('source');
      const previous=stored.records.at(-1);
      if (previous?.status===values.result && previous.source===source && previous.reason===reason) return '';
      stored.records.push({status:values.result,source,reason,actor:opActor().name});
    } else {
      const prior=stored.evidence.find(row=>row.validity==='current');
      if (action==='arrangement-history') {
        if (!prior) return '';
        Object.assign(prior,{validity:'historical',reason});
      } else {
        const name=file();
        if (prior) Object.assign(prior,{validity:'historical',reason});
        stored.evidence.push({file:name,original:values.original,validity:'current',reason});
      }
    }
    c.arrangements[key]=stored;
    return STU_TRANSFER_ARRANGEMENTS[key]+' · '+(STU_TRANSFER_ARRANGEMENT_STATES[values.result] || '更新证据')+' · '+reason;
  }
  if (action==='assign') {
    if (!stuTransferAssignmentAllowed(ctx)) throw new Error('您无权管理转学案件人员。');
    const actor=opAccounts.find(account=>account.id===values.user);
    const field={owner:'ownerId',collaborator:'collaborators',watcher:'watchers'}[values.kind];
    if (!field || !actor || (!values.remove && !stuTransferStaff(actor))) throw new Error('请选择有转学分派权限的在岗员工。');
    if (field==='ownerId') {
      if (actor.id===c.ownerId) throw new Error('该员工已经是案件负责人。');
      const previous=opAccounts.find(account=>account.id===c.ownerId)?.name || '待分派';
      c.ownerId=actor.id;
      return '更换负责人 · '+previous+' → '+actor.name;
    }
    const exists=c[field].includes(actor.id);
    if (exists===!values.remove) throw new Error(exists?'该成员已有此分派。':'未找到有效分派。');
    if (values.remove) c[field]=c[field].filter(id=>id!==actor.id);
    else c[field].push(actor.id);
    return (values.remove?'移除':'添加')+(field==='collaborators'?'协作人':'观察人')+' · '+actor.name;
  }
  throw new Error('无法识别的转学操作。');
}

function stuTransferButton(label,action,id='',branch='',kind='',extra='') {
  return `<button type="button" class="btn small" data-transfer-action="${esc(action)}" data-transfer-id="${esc(id)}" data-transfer-branch="${esc(branch)}" data-transfer-kind="${esc(kind)}" ${extra}>${esc(label)}</button>`;
}

function stuTransferOriginal(original) {
  if (!original?.name) return '';
  return `<button type="button" class="btn small" data-transfer-original="${esc(original.token)}">下载原件</button>`;
}

function stuTransferBranchPanel(ctx,branch,write) {
  const r=ctx.record, c=stuTransferCaseState(ctx), final=stuTransferActiveAcceptance(ctx);
  const active=write && branch.status==='active';
  const accepted=final?.branchId===branch.id;
  const offers=opHasModule('offer') ? r.offers.filter(row=>row.branchId===branch.id).reverse().map(row=>{
    const history=row.validity==='historical' || branch.status!=='active';
    const current=final?.offerId===row.id;
    const replacement=accepted && row.replaces===final.offerId;
    const pending=r.offers.some(candidate=>candidate.replaces===row.id && candidate.validity==='current');
    const offerBtn=(label,action)=>stuTransferButton(label,action,row.id,branch.id);
    return aaieAdmissionRow(row.file,[row.course,'版本 '+(row.version||1),row.signedFile,row.reason].filter(Boolean).join(' · '),
      history?'历史':current?'当前接受':row.valid?'已核对':'待核对',
      stuTransferOriginal(row.original)+stuTransferOriginal(row.signedOriginal)+
      (row.signedHistory||[]).map(stuTransferOriginal).join('')+(active && !history ?
        (!row.valid ? offerBtn('核对有效','offer-valid') : '')+(!row.signedFile ? offerBtn('上传已签 Offer','offer-sign') : '')+
        (!current && (!accepted || replacement) && row.valid && row.signedFile ?
          offerBtn(replacement?'接受本分支换版':final?'切换接受分支':'接受目标分支','offer-accept') : '')+
        (!pending ? offerBtn('换版 Offer','offer-replace') : '')+(!current ? offerBtn('标记历史','offer-history') : '') : ''));
  }).join('') : '';
  const payments=c.requirements.filter(row=>row.branchId===branch.id).map(row=>{
    const current=accepted && row.finalId===final.id;
    const proof=row.proofs.find(item=>item.validity==='current');
    const payBtn=(label,action)=>stuTransferButton(label,action,row.id,branch.id);
    const amount=row.amount===null?'待定金额':row.currency+' '+(row.amount/100).toFixed(2);
    const status={pending:proof && proof.amount<row.amount?'部分付款':'待核对',paid:'已付清',not_applicable:'不适用',refunded:'已退款'}[row.status];
    return aaieAdmissionRow(STU_TRANSFER_PAYMENT_TYPES[row.kind],[amount,row.reason].filter(Boolean).join(' · '),current?status:'历史要求',
      active && current ? payBtn('更正金额','payment-amount')+payBtn('核对付款状态','payment-status')+
        (proof ? payBtn('替换凭证','payment-replace')+payBtn('解绑凭证','payment-detach') : payBtn('上传付款凭证','payment-proof')) : '')+
      row.proofs.map(item=>aaieAdmissionRow(item.file,[row.currency+' '+(item.amount/100).toFixed(2),stuIsoToAu(item.date),item.reason].filter(Boolean).join(' · '),
        current && item.validity==='current'?'当前凭证':'历史凭证',stuTransferOriginal(item.original))).join('');
  }).join('');
  const documents=opHasModule('coe') ? r.documents.filter(row=>row.branchId===branch.id).reverse().map(row=>{
    const current=(row.validity==='current' && accepted && row.finalId===final.id);
    const usable=current && stuTransferPaymentStatus(ctx).ready;
    const display={COE:'CoE',COE_CAAW:'CoE／CAAW',LetterOfConfirmation:'确认函'}[row.kind] || row.kind;
    return aaieAdmissionRow(display+' · '+row.file,[row.reference,'版本 '+(row.version||1),row.reason].filter(Boolean).join(' · '), usable?'当前':current?'待重新核对付款':'历史',
      stuTransferOriginal(row.original)+(active && current ? stuTransferButton('换版入学文件','admission-replace',row.id,branch.id)+
        stuTransferButton('标记历史','admission-history',row.id,branch.id) : ''));
  }).join('') : '';
  const prior=r.acceptances.filter(row=>row.branchId===branch.id && row.status!=='active').map(row=>
    aaieAdmissionRow('曾接受的 Offer #'+row.offerId,row.reason || row.signed,'历史接受')).join('');
  const append=active ? stuTransferButton('更新分支状态','branch-state','',branch.id)+
    (branch.schoolSnapshot?.sector==='unclassified' ? stuTransferButton('核对分支学校','classify-branch','',branch.id) : '')+
    (opHasModule('offer') && branch.schoolSnapshot?.sector!=='unclassified' ? stuTransferButton('上传并审核 Offer','offer-file','',branch.id) : '')+
    (accepted ? stuTransferButton('建立付款要求','payment-requirement','',branch.id) : '')+
    (accepted && opHasModule('coe') && stuTransferPaymentStatus(ctx).ready ? stuTransferButton('上传并审核 CoE／确认函','admission-file','',branch.id) : '') : '';
  const status=accepted?'当前接受分支':STU_TRANSFER_BRANCH_STATES[branch.caseState] || ({active:'准备材料',withdrawn:'已撤回',cancelled:'已终止'}[branch.status]);
  return aaieAdmissionCard(branch.name,aaieAdmissionRow('分支 #'+branch.id,branch.city,status)+offers+prior+payments+documents,
    append ? `<div class="head-actions">${append}</div>` : '');
}

function stuTransferPeople(ctx,write) {
  const c=stuTransferCaseState(ctx);
  const names=(ids)=>ids.map(id=>opAccounts.find(account=>account.id===id)?.name || id);
  const blocks=Object.entries({collaborator:['协作人',c.collaborators],watcher:['观察人',c.watchers]}).map(([key,[label,ids]])=>
    ids.length ? ids.map((id,index)=>aaieAdmissionRow(label,names(ids)[index],'在岗',
      write?stuTransferButton('移除','assign',id,'',key):'')).join('') : aaieAdmissionRow(label,'尚未分派')).join('');
  return aaieAdmissionCard('案件人员',aaieAdmissionRow('负责人',stuTransferCaseOwner(ctx.student.id,ctx.cycle.id)) + blocks,
    write?stuTransferButton('管理分派','assign'):'');
}

function stuTransferArrangements(ctx,write) {
  const c=stuTransferCaseState(ctx);
  const rows=Object.entries(STU_TRANSFER_ARRANGEMENTS).map(([key,title])=>{
    const item=c.arrangements[key];
    const current=item?.records.at(-1);
    const old=item?.records.slice(0,-1).reverse() || [];
    const buttons=write ? stuTransferButton('核对'+title,'arrangement','','',key)+
      stuTransferButton(item?.evidence.some(row=>row.validity==='current')?'替换证据':'补充证据','arrangement-evidence','','',key)+
      (item?.evidence.some(row=>row.validity==='current')?stuTransferButton('证据转历史','arrangement-history','','',key):'') : '';
    return aaieAdmissionRow(title,[current?.source,current?.reason,current?.actor].filter(Boolean).join(' · '),
      STU_TRANSFER_ARRANGEMENT_STATES[current?.status] || '待核对',buttons)+
      old.map(row=>aaieAdmissionRow(title+' · '+STU_TRANSFER_ARRANGEMENT_STATES[row.status],
        [row.source,row.reason,row.actor].filter(Boolean).join(' · '),'历史安排')).join('')+
      (item?.evidence||[]).map(row=>aaieAdmissionRow(row.file,row.reason,row.validity==='historical'?'历史证据':'当前证据',stuTransferOriginal(row.original))).join('');
  }).join('');
  return aaieAdmissionCard('入学安排',rows);
}

function studentTransferCasePage(studentId,cycleId) {
  if (!studentId || !cycleId || !opHasModule('student-cases') || !opHasModule('students')) return denied();
  const ctx=aaieAdmissionContext(studentId,String(cycleId));
  if (!ctx || ctx.cycle.type!=='transfer') return head('找不到转学案件','请从学生档案选择转学轮次。',link('学生档案','student/'+encodeURIComponent(studentId)+'/applications'));
  if (!ctx.cycle.transferSource) return head(ctx.student.name+' · 转学办理','本轮沿用原转学记录。',link('打开本轮转学办理',aaieAdmissionRoute(ctx,'followup'),'primary'))+
    aaieAdmissionFollowup(ctx,false);
  const c=stuTransferCaseState(ctx), write=stuTransferCaseCanWrite(ctx);
  const ready=stuTransferCompletion(ctx);
  const actions=Object.keys(STU_TRANSFER_LIFECYCLE).filter(action=>action!=='complete' && stuTransferLifecycleAllowed(ctx,action)).map(action=>
    stuTransferButton(STU_TRANSFER_LIFECYCLE[action],action)).join('');
  const complete=stuTransferButton(STU_TRANSFER_LIFECYCLE.complete,'complete','','','',
    stuTransferLifecycleAllowed(ctx,'complete') && !ready.blockers.length ? '' : 'disabled');
  const actionLink=(label,tab)=>link(label,aaieAdmissionRoute(ctx,tab),'small');
  const final=stuTransferActiveAcceptance(ctx);
  const accepted=ctx.record.branches.find(row=>row.id===final?.branchId);
  const registry=studentCaseEnrolments(ctx);
  const school=aaieAdmissionRow('当前学籍',registry.current?.school||'待员工核对')+
    aaieAdmissionRow('待入读学校',[registry.upcoming?.school,stuIsoToAu(registry.upcoming?.date)].filter(Boolean).join(' · ')||'待登记','',
      c.status==='completed' && ctx.live && stuTransferMayCase(ctx) && registry.upcoming && opHasModule('coe') ?
        stuTransferButton('确认转换生效','apply-enrolment',registry.upcoming.transitionId) : '');
  const academics=c.materials.map(row=>aaieAdmissionRow(row.kind+' · '+row.file,row.reason,
    row.validity==='current'?'已确认':'历史',stuTransferOriginal(row.original))).join('');
  const history=c.events.map(event=>aaieAdmissionRow(event.title,[event.actor,event.date].join(' · '))).join('');
  const sourceContract=ctx.cycle.sourceContractId;
  const contractLink=sourceContract && finCan('contract') ? link('查看来源合同',finContractRoute('history',sourceContract),'small') : '';
  const billingLink=finCan('revenue') ? link('本轮收费档案','revenue/cases/'+encodeURIComponent(studentId)+'/'+encodeURIComponent(cycleId),'small') : '';
  return head(ctx.student.name+' · 转学案件',ctx.student.id+' · 第 '+ctx.cycle.id+' 轮 · '+STU_TRANSFER_STATUS[c.status],
    link('学生档案','student/'+encodeURIComponent(studentId)+'/applications')+actionLink('本轮办理记录','history'))+
    `<div class="admit-page" data-transfer-case data-transfer-status="${esc(c.status)}"><div class="info-strip ${write?'':'warn'}">${ico('info')}<span>${esc(write?'请在目标分支内核对原件、接受依据和付款要求。':'当前案件状态或账号权限允许查阅。')}</span></div>`+
    aaieAdmissionCard('转学概况',aaieAdmissionRow('来源合同',sourceContract||'','',contractLink)+
      aaieAdmissionRow('接受学校',accepted?.name||'待选择')+school,(opHasModule('coe')?actionLink('核对学籍','enrolment'):'')+billingLink)+
    aaieAdmissionCard('目标学校',ctx.record.branches.length?aaieAdmissionRow('目标分支',String(ctx.record.branches.length)+' 个'): '',
      write?stuTransferButton('添加目标学校','add-branch'):'')+
    ctx.record.branches.map(branch=>stuTransferBranchPanel(ctx,branch,write)).join('')+
    aaieAdmissionCard('学业材料',academics,write?stuTransferButton('上传并确认材料','academic'):'')+
    stuTransferArrangements(ctx,write)+stuTransferPeople(ctx,stuTransferAssignmentAllowed(ctx))+
    aaieAdmissionCard('完成条件',ready.blockers.map(label=>aaieAdmissionRow(label,'待确认','未满足')).join('')+
      (!ready.blockers.length?aaieAdmissionRow('本案完成条件','已满足，可核对并确认。','已满足'):'')+
      ready.warnings.map(key=>aaieAdmissionRow(STU_TRANSFER_ARRANGEMENTS[key]+'安排','仍需跟进核对','提醒')).join(''),
      `<div class="head-actions">${complete}${actions}</div>`)+
    aaieAdmissionCard('案件操作历史',history)+studentCaseEnrolmentCard(ctx)+'</div>';
}

function stuTransferCurrent() {
  const [key,type,student,cycle]=route().split('/');
  if (key!=='casework' || type!=='transfer' || !student || !cycle || !opHasModule('student-cases') || !opHasModule('students')) return null;
  const ctx=aaieAdmissionContext(student,cycle);
  return ctx?.cycle.transferSource ? ctx : null;
}

function stuTransferRecordCommand(ctx,title) {
  if (!title) return '';
  const actor=opActor();
  stuTransferCaseState(ctx).events.unshift({title,actor:actor.name,actorId:actor.id,date:stuIsoToAu(aaieIntakeDay())});
  aaieAdmissionEvent(ctx,title,actor.name,'student-cases');
  opEvent('转学案件',title,ctx.key,ctx.student.name);
  return title;
}

function stuTransferWithdraw(ctx,reason) {
  return stuTransferRecordCommand(ctx,stuTransferTransition(ctx,'cancel',{reason}));
}

function stuTransferCaseForm(ctx,action,id,branchId,kind) {
  const lifecycle=Object.hasOwn(STU_TRANSFER_LIFECYCLE,action);
  if (lifecycle ? !stuTransferLifecycleAllowed(ctx,action) : action==='apply-enrolment' ? !stuTransferMayCase(ctx) : !stuTransferCaseCanWrite(ctx)) {
    throw new Error('当前案件状态或权限禁止此操作。');
  }
  const r=ctx.record, c=stuTransferCaseState(ctx);
  const branch=r.branches.find(row=>row.id===branchId && row.status==='active');
  const offer=r.offers.find(row=>row.id===id && row.branchId===branch?.id);
  const doc=r.documents.find(row=>row.id===id && row.branchId===branch?.id);
  const payment=c.requirements.find(row=>row.id===id && row.branchId===branch?.id);
  const field=aaieAdmissionField, select=aaieAdmissionSelect, check=aaieAdmissionCheck;
  const note=(label='核对依据',required=true)=>field(label,'reason',{textarea:true,wide:true,required});
  const opts=map=>Object.entries(map);
  const original=(label)=>`<label class="wide">${esc(label)}<input type="file" name="original" required></label>`;
  const fixed=(name,value)=>`<input type="hidden" name="${esc(name)}" value="${esc(value)}">`;
  const sameBranch=check('已核对学生身份和目标学校，文件归属于此分支','ack');
  let title='', fields='';
  if (lifecycle) {
    title=STU_TRANSFER_LIFECYCLE[action];
    if (['pause','fail','cancel','undo-completion','close-lifecycle'].includes(action)) fields+=note('操作原因');
    if (action==='archive') fields+=note('归档备注',false);
    if (action==='close-lifecycle') fields+=select('关闭结果','result',[['completed','业务完成'],['granted','签证获批'],['refused','签证拒签']]);
    if (action==='complete') {
      const ready=stuTransferCompletion(ctx);
      if (ready.blockers.length) throw new Error('尚未满足：'+ready.blockers.join('、')+'。');
      fields+=`<p class="wide">转换生效日期 ${esc(stuIsoToAu(ready.upcoming?.date))}</p>`+note('完成备注',false);
      if (ready.warnings.length) fields+=`<p class="wide">仍需跟进 ${esc(ready.warnings.map(key=>STU_TRANSFER_ARRANGEMENTS[key]).join('、'))}。</p>`;
    }
    if (['complete','undo-completion','close-lifecycle'].includes(action)) fields+=check('明确确认此操作','ack');
  } else if (action==='apply-enrolment') {
    title='确认学校转换生效';
    fields=check('已核对待入读学籍的生效日期已到','ack');
  } else if (action==='add-branch' || action==='classify-branch') {
    title=action==='add-branch'?'添加目标学校':'核对分支学校';
    fields=select('目标学校','school',[['','请选择'],...r.schools.filter(row=>['public','private'].includes(row.sector)).map(row=>[row.id,row.name+' · '+row.city])]);
    if (action==='classify-branch') fields+=note('学校匹配依据');
  } else if (action==='branch-state') {
    title='更新转学分支状态';
    fields=select('申请进度','result',opts(STU_TRANSFER_BRANCH_STATES))+note('原因或备注',false)+check('材料未齐时仍登记本次实际递交','ack',false);
  } else if (['offer-file','offer-replace'].includes(action)) {
    title=offer?'换版 Offer':'上传并审核 Offer';
    fields=original('Offer 原件')+field('课程／年级','course',{value:offer?.course||''})+
      select('文件类别','reviewType',[['Offer','Offer'],['SignedOffer','已签 Offer']])+
      field('录取日期','date',{type:'date',required:false,value:offer?.date||''})+
      field('有效期','expiry',{type:'date',required:false,value:offer?.expiry||''})+
      field('Offer 提取占位费','deposit',{required:false,value:offer?.deposit||''})+
      select('币种','currency',[['AUD','AUD'],['CNY','CNY'],['USD','USD']])+(offer?note('替换原因'):'')+sameBranch;
  } else if (action==='offer-valid') {
    title='核对分支 Offer 有效'; fields=sameBranch;
  } else if (action==='offer-sign') {
    title='上传已签 Offer'; fields=original('已签 Offer 原件')+sameBranch;
  } else if (action==='offer-history') {
    title='标记 Offer 历史版本'; fields=note('转为历史的原因');
  } else if (action==='offer-accept') {
    const selected=stuTransferActiveAcceptance(ctx);
    const replacement=selected?.branchId===branch?.id && offer?.replaces===selected?.offerId;
    title=replacement?'接受本分支换版':selected?'切换接受分支':'接受目标分支';
    fields=sameBranch;
    if (replacement) fields+=note('接受换版原因')+check('重新核对付款和入学证据，保留旧版本','resetPayment');
    else if (selected) fields+=select('原分支结果','outcome',[['withdrawn','已撤回'],['other','其他结束原因']])+note('切换原因')+
      check('新分支付款单独核对，原凭证保留','resetPayment');
    else if (offer && r.offers.findLast(row=>row.branchId===branch?.id && row.valid && row.validity!=='historical')?.id!==id)
      fields+=check('确认接受该分支较早的 Offer','olderAck');
  } else if (action==='payment-requirement') {
    title='建立付款要求';
    fields=select('付款项目','kind',opts(STU_TRANSFER_PAYMENT_TYPES))+field('要求金额','amount',{required:false})+
      select('币种','currency',[['AUD','AUD'],['CNY','CNY'],['USD','USD']])+note('金额更正原因',false);
  } else if (action==='payment-amount') {
    title='更正付款要求金额';
    fields=field('应付金额','amount',{value:payment?.amount===null?'':(payment?.amount/100).toFixed(2)})+note('金额更正原因');
  } else if (action==='payment-status') {
    title='核对分支付款状态';
    fields=select('付款状态','result',[['paid','已付清'],['pending','待付款'],['not_applicable','不适用'],['refunded','已退款']])+note('状态变更原因',false);
  } else if (['payment-proof','payment-replace','payment-detach'].includes(action)) {
    title={'payment-proof':'上传分支付款凭证','payment-replace':'换版分支付款凭证','payment-detach':'解绑分支付款凭证'}[action];
    if (action!=='payment-detach') fields+=original('付款凭证原件')+field('凭证实付金额','amount')+
      field('付款日期','date',{type:'date'})+sameBranch;
    if (action!=='payment-proof') fields+=note(action==='payment-replace'?'凭证替换原因':'凭证解绑原因');
  } else if (['admission-file','admission-replace','admission-history'].includes(action)) {
    title={'admission-file':'上传并审核入学文件','admission-replace':'换版入学文件','admission-history':'标记入学文件为历史'}[action];
    if (action!=='admission-history') fields+=original('入学原件')+
      (!doc?select('文件类别','kind',[['COE','CoE'],['COE_CAAW','CoE／CAAW'],['LetterOfConfirmation','学校确认函']]):'')+
      field('文件编号','reference',{value:doc?.reference||''})+field('入学日期','date',{value:doc?.start||'',type:'date'})+sameBranch;
    if (action!=='admission-file') fields+=note('文件更正原因');
  } else if (action==='academic') {
    title='上传并确认学业材料';
    fields=select('材料类型','kind',[['成绩单','成绩单'],['原学校报告','原学校报告']])+original('学业材料原件')+note();
  } else if (['arrangement','arrangement-evidence','arrangement-history'].includes(action)) {
    title=STU_TRANSFER_ARRANGEMENTS[kind]+'安排';
    if (action==='arrangement') fields+=select('核对结果','result',opts(STU_TRANSFER_ARRANGEMENT_STATES))+
      field('安排来源、服务商或记录编号','source',{required:false,wide:true});
    if (action==='arrangement-evidence') fields+=original('安排证据原件');
    fields+=fixed('kind',kind)+note();
  } else if (action==='assign') {
    if (!stuTransferAssignmentAllowed(ctx)) throw new Error('您无权管理转学案件人员。');
    title=id?'移除案件成员':'管理案件人员';
    fields=id ? fixed('user',id)+fixed('kind',kind)+fixed('remove','1')+check('确认移除当前分派','ack') :
      select('人员类型','kind',[['owner','负责人'],['collaborator','协作人'],['watcher','观察人']])+
      select('员工','user',[['','请选择'],...opAccounts.filter(stuTransferStaff).map(row=>[row.id,row.name])]);
  }
  if (!title) throw new Error('此操作不可用。');
  openDialog(title,`<form id="transfer-case-form" class="admit-form" data-transfer-form="${esc(action)}" data-id="${esc(id)}" data-branch="${esc(branchId)}" data-route="${esc(route())}">
    ${branch ? `<p class="muted">第 ${esc(ctx.cycle.id)} 轮 · ${esc(branch.name)} · 分支 #${branch.id}</p>` : ''}
    <div class="form-grid">${fields}</div><p class="admit-error" role="alert"></p></form>`,
    '<button class="btn primary" type="submit" form="transfer-case-form">确认保存</button>',ctx.student.name+' · '+(ctx.cycle.caseId || '第 '+ctx.cycle.id+' 轮'));
}

function stuTransferFindOriginal(ctx,token) {
  const c=stuTransferCaseState(ctx), r=ctx.record;
  const caseOriginals=[...c.materials,...c.requirements.flatMap(row=>row.proofs),...Object.values(c.arrangements).flatMap(row=>row.evidence)].map(row=>row.original);
  const offers=opHasModule('offer') ? r.offers.flatMap(row=>[row.original,row.signedOriginal,...(row.signedHistory||[])]) : [];
  const docs=opHasModule('coe') ? r.documents.map(row=>row.original) : [];
  return [...caseOriginals,...offers,...docs].find(row=>row?.token===token);
}

document.addEventListener('click',event=>{
  const control=event.target.closest('[data-transfer-action],[data-transfer-original]');
  if (!control || control.disabled) return;
  const ctx=stuTransferCurrent();
  if (!ctx) return;
  try {
    if (control.dataset.transferOriginal) {
      const original=stuTransferFindOriginal(ctx,control.dataset.transferOriginal);
      if (!original?.blob) throw new Error('找不到当前案件的原件。');
      const url=URL.createObjectURL(original.blob);
      const anchor=document.createElement('a');
      Object.assign(anchor,{href:url,download:original.name});
      anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      return;
    }
    const {transferAction,transferId,transferBranch,transferKind}=control.dataset;
    stuTransferCaseForm(ctx,transferAction,transferAction==='assign'?transferId:Number(transferId),Number(transferBranch),transferKind);
  } catch(error) { toast(error.message); }
});

document.addEventListener('submit',event=>{
  const form=event.target.closest('[data-transfer-form]');
  if (!form) return;
  event.preventDefault();
  const ctx=stuTransferCurrent();
  if (!ctx || form.dataset.route!==route()) return;
  const values=Object.fromEntries(new FormData(form));
  if (values.original?.name) values.original={name:values.original.name,blob:values.original,token:crypto.randomUUID()};
  try {
    const action=form.dataset.transferForm;
    if (action==='assign' && values.remove && !values.ack) throw new Error('请确认移除人员分派。');
    const title=stuTransferCaseCommand(ctx,action,Number(form.dataset.id),Number(form.dataset.branch),values);
    stuTransferRecordCommand(ctx,title);
    closeDialog();
    render();
    toast(title || '此操作已记录');
  } catch(error) { form.querySelector('.admit-error').textContent=error.message; }
});
