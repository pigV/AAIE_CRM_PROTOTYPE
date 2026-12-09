'use strict';

const AAIE_ADMISSIONS = new Map();
const AAIE_PLAN_LINKS = new Map();
const AAIE_ADMISSION_TABS = {plans:'方案与递交', offers:'录取与付款', enrolment:'CoE 与入学', visa:'签证', followup:'转学与升学', history:'办理记录'};
const AAIE_ADMISSION_STAGES = {
  '06_school_application_submission':'准备递交', '07_school_response':'等待学校回复', '08_offer_acceptance':'等待接受 Offer',
  offer_acceptance_steps:'等待签回 Offer 或确认付款', '09_waiting_coe':'等待 CoE',
  '10_visa_submission':'准备签证递交', '11_visa_result':'等待签证结果', waiting_school_plan:'等待制作学校方案',
};
const AAIE_FOLLOWUP_BLOCKERS = {
  final_application:'尚未选定最终学校', accepted_offer:'最终学校的 Offer 尚未接受',
  signed_offer:'最终升学方案的已签署 Offer 尚未确认', payment_receipt:'付款收据尚未确认',
  coe:'所有最终学校的新 CoE 尚未确认', oshc:'新 OSHC 尚未确认',
  latest_transcript:'最新成绩单尚未在准备材料阶段确认', required_materials:'仍有必需申请材料未确认',
  current_enrolment:'当前学校权威记录尚未确认', upcoming_enrolment:'待入读学校尚未确认',
  effective_date:'学校转换生效日期尚未确认', transition:'学校转换尚未建立或已失效',
};
const AAIE_ADMISSIONS_FIXTURES = {
  D2026002:'首次申请 · 公校志愿', D2026003:'校际转学 · 私校申请',
  D2026004:'高等教育 · 大学申请', D2026005:'校内升学 · 入学转换',
};

function aaieAdmissionCaseModule(context) {
  if (context?.record?.higher || context?.student?.type==='高等教育') return 'higher-education';
  if (context?.cycle?.type==='transfer') return 'student-cases';
  if (context?.cycle?.type==='progression') return 'progression-cases';
  return null;
}

function aaieAdmissionCanView(tab = '', context = null) {
  const actor = opActor();
  if (!actor) return false;
  const has = key => opHasModule(key,actor);
  const modules = {plans:['school-plans','applications'],offers:['offer','payments'],enrolment:['coe'],visa:['visa']};
  if (Object.hasOwn(modules,tab)) return modules[tab].some(has);
  const cases = aaieAdmissionCaseModule(context);
  if (tab==='followup') return cases ? has(cases) : (!context && ['student-cases','progression-cases','higher-education'].some(has));
  const admission = Object.values(modules).some(group=>group.some(has)) || aaieAdmissionCanView('followup',context);
  return tab==='' ? admission : tab==='history' && has('students') && admission;
}

function aaieAdmissionCanOperate(context,tab,operation) {
  const actor = opActor();
  if (!actor || actor.role==='只读' || !context?.live || !aaieAdmissionCanView(tab,context)) return false;
  if (!AAIE_ADMISSION_OPERATIONS[tab]?.includes(operation)) return false;
  if (context.cycle.transferSource && (tab==='offers' || operation==='new-document' ||
      ['apply-transition','cancel-transition','reverse-transition'].includes(operation))) return false;
  if (context.cycle.transferSource && typeof stuTransferCaseCanWrite==='function' && !stuTransferCaseCanWrite(context)) return false;
  if (context.cycle.progressionCase && typeof studentProgressionAdmissionBlocked==='function' &&
      studentProgressionAdmissionBlocked(context,tab)) return false;
  const has = key => opHasModule(key,actor);
  const caseModule = aaieAdmissionCaseModule(context);
  if (tab==='plans') {
    return ['create-plan','share','revoke-plan-link','extend-plan-link'].includes(operation)
      ? has('school-plans') && ['管理员','经理','顾问'].includes(actor.role) : has('applications');
  }
  if (tab==='offers') {
    if (['new-payment','confirm-payment'].includes(operation)) return has('payments');
    if (['student-cases','progression-cases'].includes(caseModule)) return has('offer') && has(caseModule);
    return has('offer');
  }
  if (tab==='enrolment') {
    if (operation==='new-document') return has('coe');
    if (operation==='link-higher-coe') return has('coe') && has('higher-education');
    return has('coe') && ['管理员','经理','顾问'].includes(actor.role) && (!caseModule || has(caseModule));
  }
  if (tab==='visa') return has('visa');
  return tab==='followup' && Boolean(caseModule && has(caseModule)) && ['管理员','经理','顾问'].includes(actor.role);
}

function aaieAdmissionCanWrite(context, tab) {
  return (AAIE_ADMISSION_OPERATIONS[tab] || []).some(operation=>aaieAdmissionCanOperate(context,tab,operation));
}

function aaieAdmissionDefaultTab(context) {
  const candidates = context?.record?.higher
    ? ['followup','offers','enrolment','visa','history'] : ['plans','offers','enrolment','visa','followup','history'];
  return candidates.find(tab=>aaieAdmissionCanView(tab,context));
}

function aaieAdmissionContext(id, cycleId) {
  const student = studentById(id);
  const detail = student && stuDetail(id);
  if (!detail) return null;
  const cycles = stuCycles(student, detail);
  const cycle = cycleId ? cycles.find((row) => String(row.id) === cycleId) : cycles.at(-1);
  if (!cycle) return null;
  const key = id + '/' + cycle.id;
  if (!AAIE_ADMISSIONS.has(key)) {
    const higher = student.type === '高等教育' || id === 'D2026004';
    const schools = (higher ? [['Yarra University','higher'], ['Southern Harbour University','higher']] : [
      ['Northbank Secondary College','public'], ['Lakeside Secondary College','public'], ['Parkview Secondary College','public'],
      ['Hawthorn Grammar','private'], ['Silvergum College','private'],
    ]).map(([name, sector], index) => ({
      id:index + 1,name,sector,city:student.city || 'Melbourne',
      ...(higher ? {} : {resourceId:'S-DEMO-' + (45 + index)}),
    }));
    AAIE_ADMISSIONS.set(key, {
      higher, schools, seedSchools:schools, branches:[], reports:[], applications:[], offers:[], acceptances:[], payments:[], documents:[], visas:[],
      transitions:[], currentSchool: ['D2026003','D2026005'].includes(id) && cycle === cycles.at(-1) ? student.school : '',
      notices:[], evidence:{}, completed:false, sequence:0,
    });
  }
  const record = AAIE_ADMISSIONS.get(key);
  if (typeof opSchoolOptions === 'function') {
    const catalog = opSchoolOptions({record});
    const seedIds = new Map(record.seedSchools.map(school => [school.resourceId,school.id]));
    record.schools = [
      ...record.seedSchools.filter(school => !school.resourceId),
      ...catalog.map(school => ({...school,id:seedIds.get(school.resourceId) ?? school.id})),
    ];
  }
  const live = (cycle === cycles.at(-1) || Boolean(cycle.transferSource || cycle.progressionCase)) && cycle.status==='active';
  return {student,detail,cycle,cycles,key,record,live};
}

function aaieAdmissionFinal(record) {
  return record.acceptances.find((row) => row.status === 'active');
}

function aaieAdmissionStage(record) {
  const final = aaieAdmissionFinal(record);
  const studentVisa = record.visas.find((visa) => visa.subclass === '500');
  return aaieAdmissionsStage({
    submitted: record.applications.some((item) => !['planned','not_submitted'].includes(item.status)),
    offer: record.offers.some((offer) => ['received','signed','signed_received','accepted'].includes(offer.status)),
    accepted: !!final, coe: !!final && record.documents.some((doc) => ['COE','COE_CAAW'].includes(doc.kind) && doc.finalId === final.id),
    outstanding: final ? [['signed','签回 Offer'],['paid','确认付款']].filter(([key]) => !final[key]).map(([, label]) => label) : [],
    visa: studentVisa?.status, school_application_applicable: !record.higher,
    preparing: record.reports.some((report) => report.status === 'confirmed'),
    form_submitted:true, contract:'not_required',
  });
}

function aaieAdmissionWorkbenchStage(student, cycle) {
  const record = cycle && AAIE_ADMISSIONS.get(student.id + '/' + cycle.id);
  if (!record || !cycle || cycle.status !== 'active') return '';
  if (!record.visas.some((visa) => visa.subclass === '500') && !record.offers.length &&
      !record.applications.some((app) => !['planned','not_submitted'].includes(app.status)) &&
      !record.reports.some((report) => report.status === 'confirmed')) return '';
  const visa = record.visas.find((item) => item.subclass === '500');
  const stage = aaieAdmissionStage(record);
  return stage?.[0] || (visa?.status === 'withdrawn' ? 'closed' : visa?.status || '');
}

function aaieAdmissionRoute(context, tab = 'plans') {
  return 'admissions/' + encodeURIComponent(context.student.id) + '/' + tab + '/' + encodeURIComponent(context.cycle.id);
}

function aaieAdmissionButton(label, operation, id = '', primary = false) {
  return `<button type="button" class="btn ${primary ? 'primary' : 'small'}" data-admission-action="${operation}" data-admission-id="${esc(id)}">${esc(label)}</button>`;
}

function aaieAdmissionCard(title, rows, action = '', subtitle = '') {
  return `<section class="card admit-card"><header><div><h2>${esc(title)}</h2>${subtitle ? '<p>' + esc(subtitle) + '</p>' : ''}</div>${action}</header>
    <div class="admit-card-body">${rows || '<div class="admit-empty">暂无记录</div>'}</div></section>`;
}

function aaieAdmissionRow(title, meta, status = '', actions = '') {
  return `<div class="admit-row"><div><strong>${esc(title)}</strong><small>${esc(meta)}</small></div>
    <div class="admit-row-actions">${status ? badge(status) : ''}${actions}</div></div>`;
}

function aaieAdmissionIndex() {
  const students = DEMO.students.filter((student) => AAIE_ADMISSIONS_FIXTURES[student.id] || stuDetail(student.id)?.initialIntake?.parentToken);
  const cards = students.map((student) => {
    const context = aaieAdmissionContext(student.id);
    const tab = aaieAdmissionDefaultTab(context);
    if (!tab) return '';
    return `<a class="card admit-student" href="#${aaieAdmissionRoute(context, tab)}"><span class="avatar">${esc(student.avatar || student.name[0])}</span>
      <div><h2>${esc(student.name)}</h2><p>${esc(AAIE_ADMISSIONS_FIXTURES[student.id] || '首次申请 · 新建档案')}</p>
      <small>${esc(student.city || '待定')} · ${esc(student.owner || '未分配')} · 第 ${esc(context.cycle.id)} 轮</small></div>${ico('chevron')}</a>`;
  }).join('');
  return `<div class="admit-page"><header class="admit-hero"><div><p class="admit-crumb">学生与申请</p><h1>录取与入学</h1>
    <p>跟进学校递交、录取确认、入学证据及学生后续办理。</p></div>${link('查看学生档案', 'students', 'primary')}</header>
    <h2 class="admit-section-title">办理档案</h2><div class="admit-index">${cards}</div>
    <p class="demo-note">虚构档案 · 演示记录保留在本页会话中，刷新后重置。</p></div>`;
}

function aaieAdmissionPage(id, requestedTab, cycleId) {
  if (!aaieAdmissionCanView()) return denied();
  if (!id) return aaieAdmissionIndex();
  const ctx = aaieAdmissionContext(id, cycleId);
  if (!ctx) return head('未找到办理轮次', '请从学生档案重新进入。', link('返回录取与入学', 'admissions'));
  const tab = ctx.record.higher && requestedTab==='plans' ? 'followup' :
    Object.hasOwn(AAIE_ADMISSION_TABS, requestedTab) ? requestedTab : aaieAdmissionDefaultTab(ctx);
  if (!tab || !aaieAdmissionCanView(tab,ctx)) return denied();
  const r = ctx.record;
  const stage = aaieAdmissionStage(r);
  const final = aaieAdmissionFinal(r);
  const school = r.offers.find((offer) => offer.id === final?.offerId);
  const openTransition = r.transitions.find((row) => row.status === 'pending');
  const tabs = Object.entries(AAIE_ADMISSION_TABS).filter(([key]) => aaieAdmissionCanView(key,ctx) && (!r.higher || key !== 'plans'))
    .map(([key, label]) => `<a href="#${aaieAdmissionRoute(ctx, key)}" ${tab === key ? 'aria-current="page"' : ''}>${esc(label)}</a>`).join('');
  const panels = {plans:aaieAdmissionPlans, offers:aaieAdmissionOffers, enrolment:aaieAdmissionEnrolment, visa:aaieAdmissionVisa,
    followup:aaieAdmissionFollowup, history:aaieAdmissionHistory};
  const casePanel = typeof studentProgressionAdmissionPanel === 'function' ? studentProgressionAdmissionPanel(ctx,tab) : null;
  const progression = typeof studentProgressionAdmissionSummary === 'function' ? studentProgressionAdmissionSummary(ctx) : null;
  const owner = ctx.cycle.transferSource ? stuTransferCaseOwner(id,ctx.cycle.id) : '';
  return `<div class="admit-page"><div class="admit-breadcrumb"><a href="#admissions">录取与入学</a><span aria-hidden="true">/</span><span>${esc(ctx.student.name)}</span></div>
    <header class="admit-hero"><div><p class="admit-crumb">${esc(ctx.student.english)} · ${esc(ctx.student.id)}</p><h1>${esc(ctx.student.name)}</h1>
      <p>${esc(AAIE_ADMISSIONS_FIXTURES[id] || stuLifecycleLabel(ctx.cycle.type))} · ${esc(ctx.student.intake)} · ${esc(owner || ctx.student.owner)}</p></div>
      ${link('学生档案', 'student/' + id + '/profile/' + ctx.cycle.id)}</header>
    <div class="admit-summary">
      <div><small>当前阶段</small><strong>${esc(progression?.stage || (stage ? AAIE_ADMISSION_STAGES[stage[0]] || '待准备' : '已退出进行中队列'))}</strong></div>
      <div><small>最终学校</small><strong>${esc(progression?.finalSchools || school?.name || '尚未选定')}</strong></div>
      <div><small>学校转换</small><strong>${esc(openTransition ? '待生效 · ' + stuIsoToAu(openTransition.date) : (r.currentSchool || '尚未登记'))}</strong></div>
      <label>申请轮次<select data-admission-cycle aria-label="申请轮次">${ctx.cycles.map((cycle) => `<option value="${esc(cycle.id)}" ${cycle === ctx.cycle ? 'selected' : ''}>第 ${esc(cycle.id)} 轮 · ${esc(stuLifecycleLabel(cycle.type))}</option>`).join('')}</select></label>
    </div><nav class="admit-tabs" aria-label="录取与入学模块">${tabs}</nav>
    <p class="admit-notice" role="status" data-admission-notice>${ctx.live ? '' : '此轮为只读，历史记录仍可查看。'}</p>
    <div class="admit-panels">${casePanel ?? panels[tab](ctx, aaieAdmissionCanWrite(ctx, tab))}</div>
    <p class="demo-note">演示环境 · 学校、金额、签证和家长身份均为虚构数据。浏览器只在本次会话保存新上传的文件。</p></div>`;
}

function aaieAdmissionPlans(ctx, write) {
  const r = ctx.record;
  const canPlan = write && aaieAdmissionCanOperate(ctx,'plans','create-plan');
  const canApply = write && aaieAdmissionCanOperate(ctx,'plans','submit-private');
  const reports = r.reports.slice().reverse().map((report) => {
    const session = AAIE_PLAN_LINKS.get(report.token);
    const live = session && !session.revoked && Date.now() < session.expires;
    let actions = report.token ? link('家长链接', 'portal/admissions/' + report.token, 'small') : '';
    if (session?.publicUrl) actions += '<span class="op-public-url" title="公开地址样例">' + esc(session.publicUrl) + '</span>';
    if (canPlan && report.status === 'active') {
      actions += live ? aaieAdmissionButton('续期', 'extend-plan-link', report.id) +
        aaieAdmissionButton('撤销链接', 'revoke-plan-link', report.id) : aaieAdmissionButton('生成家长链接', 'share', report.id);
    }
    if (typeof opCan === 'function' && opCan('schools')) {
      const available = new Set(r.schools.map(school => school.resourceId));
      actions += report.schools.filter(school => school.href && available.has(school.resourceId))
        .map(school => link('查看学校资料', school.href, 'small')).join('');
    }
    return aaieAdmissionRow((report.sector === 'public' ? '公校志愿' : '私校方案') + ' · v' + report.id,
      report.schools.map((school) => school.name).join(' / '),
      {active:'等待家长确认', confirmed:'已确认', superseded:'已被替代'}[report.status], actions);
  }).join('');
  const publicRows = r.reports.filter((report) => report.group).map((report) => aaieAdmissionRow(
    '公校申请组 · v' + report.id, report.city + ' · ' + report.selected.length + ' 个志愿',
    report.group === 'draft' ? '草稿' : '已递交',
    canApply && report.status !== 'superseded' ? aaieAdmissionButton(report.group === 'draft' ? '递交公校组' : '撤销公校递交',
      report.group === 'draft' ? 'submit-public' : 'retract-public', report.id) : '')).join('');
  const applications = r.applications.map((app) => aaieAdmissionRow(
    (app.rank ? app.rank + '. ' : '') + app.name, '方案 v' + app.reportId + (app.note ? ' · ' + app.note : ''),
    AAIE_SCHOOL_RESULTS[app.status] || {planned:'待整组递交',not_submitted:'待递交',submitted:'已递交',superseded:'已被替代'}[app.status],
    canApply && app.status !== 'superseded' ? (app.kind === 'private' && ['not_submitted','submitted'].includes(app.status)
      ? aaieAdmissionButton(app.status === 'submitted' ? '撤销私校递交' : '递交私校', app.status === 'submitted' ? 'retract-private' : 'submit-private', app.id) : '')
      + (!['planned','not_submitted'].includes(app.status) ? aaieAdmissionButton('记录校方结果', 'school-result', app.id) : '') : '')).join('');
  return (opHasModule('school-plans') ? aaieAdmissionCard('学校方案', reports, canPlan ? aaieAdmissionButton('新建学校方案', 'create-plan', '', true) : '',
    '从同一城市、同一公私校类别选择学校。') : '') +
    (opHasModule('applications') ? aaieAdmissionCard('递交与学校回复', publicRows + applications, '', '公校按志愿组递交，私校按学校单独递交。') : '');
}

function aaieAdmissionOffers(ctx, write) {
  const r = ctx.record;
  const current = aaieAdmissionFinal(r);
  const transfer = ctx.cycle.type === 'transfer';
  const canOffer = write && aaieAdmissionCanOperate(ctx,'offers','new-offer');
  const canPay = write && aaieAdmissionCanOperate(ctx,'offers','new-payment');
  const offers = r.offers.map((offer) => {
    let actions = '';
    if (canOffer && ['ambiguous','unmatched'].includes(offer.classification)) {
      if (typeof studentCaseClassifyOffer==='function') actions = finButton('核对 Offer 归属',()=>studentCaseClassifyOffer(ctx,offer),'small');
    } else if (canOffer && offer.status !== 'withdrawn') {
      if (transfer) {
        if (!offer.valid) actions += aaieAdmissionButton('核对 Offer 有效', 'validate-transfer-offer', offer.id);
        if (!offer.signedFile) actions += aaieAdmissionButton('确认分支已签 Offer', 'sign-transfer-offer', offer.id);
        if (offer.id !== current?.offerId) actions += aaieAdmissionButton(current ? '切换接受分支' : '接受目标分支', 'select-offer', offer.id);
      } else {
        if (['received','signed','signed_received'].includes(offer.status)) actions += aaieAdmissionButton('接受 Offer 文件', r.higher ? 'accept-higher' : 'accept-offer', offer.id);
        if (!r.higher && offer.id !== current?.offerId) actions += aaieAdmissionButton('设为最终 Offer', 'select-offer', offer.id);
        if (!r.higher && offer.status === 'accepted') actions += aaieAdmissionButton('撤回接受', 'withdraw-offer', offer.id);
      }
    }
    if (offer.original) actions += finButton('下载 Offer 原件',()=>stuDownloadFile(offer.file,offer.original,offer.original.type||'application/pdf'),'small');
    return aaieAdmissionRow(offer.name, [offer.file, offer.course, offer.city, offer.signedFile, offer.valid && '已核对有效'].filter(Boolean).join(' · '),
      ['ambiguous','unmatched'].includes(offer.classification) ? '待核对归属' : offer.id === current?.offerId ? '最终 Offer' : {received:'已收到',signed:'已签文件',signed_received:'已收到签回',accepted:'已接受文件',withdrawn:'已撤回接受'}[offer.status], actions);
  }).join('');
  const pendingPayment = r.payments.some(row => row.status === 'pending-review' &&
    (!transfer || row.branchId === current?.branchId));
  const linkedPayment = transfer && r.payments.some(row => row.status === 'linked' &&
    row.branchId === current?.branchId);
  const mayConfirm = canPay && (pendingPayment || linkedPayment && !current?.paid);
  const proof = current ? (opHasModule('offer') ? aaieAdmissionRow('签回 Offer', current.signed || '待核对已签文件', current.signed ? '已确认' : '待确认',
    canOffer && !transfer && !current.signed ? aaieAdmissionButton('确认签回 Offer', 'signed-offer') : '') : '')
    + aaieAdmissionRow('最终 Offer 付款证据', current.paid ? current.paidReference : transfer ? '核对当前转学分支的付款记录' : '等待付款登记或上传审核', current.paid ? '已确认' : '待确认',
      mayConfirm ? aaieAdmissionButton(pendingPayment ? '核对上传付款凭证' : '确认本分支付款', 'confirm-payment') : '') : '';
  const payments = r.payments.map((row) => aaieAdmissionRow(row.category,
    [row.amount && row.currency + ' ' + row.amount, stuIsoToAu(row.date), row.file, row.payer, row.payee].filter(Boolean).join(' · '),
    row.id === current?.paid ? '已确认为当前凭证' : row.status === 'pending-review' ? '待上传审核' : '已登记')).join('');
  const uploadReview = !current && mayConfirm ? aaieAdmissionButton('核对上传付款凭证', 'confirm-payment') : '';
  const actions = (canPay ? aaieAdmissionButton('登记付款', 'new-payment') : '') + uploadReview
    + (typeof finCan === 'function' && finCan('revenue')
      ? link('本轮客户账务', 'revenue/cases/' + encodeURIComponent(ctx.student.id) + '/' + encodeURIComponent(ctx.cycle.id), 'small') : '');
  const guidance = transfer ? '手工登记后请确认本分支付款。上传的凭证经审核时同时确认本分支付款。'
    : '手工登记后更新当前录取付款事实。附文件的付款先经过上传审核。';
  const classify = canOffer && ctx.cycle.type==='initial' && !r.higher && typeof studentCaseReviewOffer==='function'
    ? finButton('登记待分类 Offer',()=>studentCaseReviewOffer(ctx),'small') : '';
  const offerPanel = opHasModule('offer') ? aaieAdmissionCard('录取通知', offers,
    (canOffer ? aaieAdmissionButton('登记 Offer','new-offer','',true) : '')+classify) : '';
  const paymentPanel = opHasModule('payments') ? aaieAdmissionCard('签回与付款', proof + payments, actions, guidance) :
    (canOffer && !transfer && current && !current.signed ? aaieAdmissionCard('签回 Offer',
      aaieAdmissionRow('签回 Offer','待核对已签文件','待确认',aaieAdmissionButton('确认签回 Offer','signed-offer'))) : '');
  return offerPanel + paymentPanel;
}

function aaieAdmissionEnrolment(ctx, write) {
  const r = ctx.record;
  const current = aaieAdmissionFinal(r);
  const pending = r.transitions.find((row) => row.status === 'pending');
  const school = ctx.live && typeof studentCaseCurrentSchool === 'function' ? studentCaseCurrentSchool(ctx) : r.currentSchool;
  const canEnrol = write && aaieAdmissionCanOperate(ctx,'enrolment','set-current');
  const canSchedule = canEnrol && ['transfer','progression'].includes(ctx.cycle.type) && school && !pending && !ctx.detail.enrolment?.upcoming;
  const docs = r.documents.map((doc) => aaieAdmissionRow(doc.kind, [doc.file, doc.reference, stuIsoToAu(doc.start),
    doc.finalId ? '录取依据 #' + doc.finalId : '', doc.applicationId ? '大学申请 #' + doc.applicationId : ''].filter(Boolean).join(' · '),
    doc.historical || doc.validity==='historical' ? '历史版本' : doc.applicationId ? '已关联大学申请' : doc.courseDetails?.length ? '课程学费已确认' : '已登记',
    (write && r.higher && aaieAdmissionCanOperate(ctx,'enrolment','link-higher-coe') && !doc.applicationId && ['COE','COE_CAAW'].includes(doc.kind) && r.applications.length
      ? aaieAdmissionButton('关联大学申请', 'link-higher-coe', doc.id) : '') +
    (typeof studentCaseCanConfirmTuition==='function' && studentCaseCanConfirmTuition(ctx,doc)
      ? finButton('确认课程学费',()=>studentCaseCoeCourses(ctx,doc),'small') : ''))).join('');
  const transition = r.transitions.map((row) => aaieAdmissionRow(row.from + ' → ' + row.to,
    [stuIsoToAu(row.date), row.reason, row.cancelReason, row.reverseReason].filter(Boolean).join(' · '), {pending:'待生效', applied:'已生效', cancelled:'已取消', reversed:'已冲正'}[row.status],
    canEnrol && row.status === 'pending' ? aaieAdmissionButton('确认转换生效', 'apply-transition', row.id)
      + aaieAdmissionButton('取消待入读', 'cancel-transition', row.id) : canEnrol && row.status==='applied' ? aaieAdmissionButton('冲正学籍转换','reverse-transition',row.id) : '')).join('');
  return aaieAdmissionCard('CoE／OSHC', docs, write && aaieAdmissionCanOperate(ctx,'enrolment','new-document') ? aaieAdmissionButton('登记 CoE／OSHC', 'new-document', '', true) : '',
    current ? '当前录取依据 #' + current.id : '尚未选定最终 Offer') +
    aaieAdmissionCard('实际就读与转换', aaieAdmissionRow('当前学校', school || '尚未登记', school ? '已确认' : '',
      canEnrol && !pending ? aaieAdmissionButton(school ? '更正当前学校' : '登记当前学校', 'set-current') : '') + transition,
      canSchedule ? aaieAdmissionButton('登记待入读学校', 'schedule') : '', '待入读、转换生效与保存 CoE 分别记录。')
    + (typeof studentCaseEnrolmentCard==='function' ? studentCaseEnrolmentCard(ctx) : '')
    + (typeof studentCaseCoeSources==='function' ? studentCaseCoeSources(ctx) : '');
}

function aaieAdmissionVisa(ctx, write) {
  const r = ctx.record;
  const rows = r.visas.map((visa) => aaieAdmissionRow('Subclass ' + visa.subclass,
    [visa.parent, visa.date && '递交 ' + stuIsoToAu(visa.date), visa.resultDate && '结果 ' + stuIsoToAu(visa.resultDate),
      visa.file, visa.resultFile].filter(Boolean).join(' · '),
    {preparing:'信息收集',lodged:'等待签证结果',granted:'已获签',refused:'拒签',withdrawn:'已撤回'}[visa.status],
    write ? (visa.status === 'preparing' ? aaieAdmissionButton('登记签证递交', 'lodge-visa', visa.id) :
      visa.status === 'lodged' ? aaieAdmissionButton('确认签证结果', 'visa-result', visa.id) : '') : '')).join('');
  return aaieAdmissionCard('签证 Case', rows, write ? aaieAdmissionButton('建立 500', 'new-500')
    + aaieAdmissionButton('建立 590', 'new-590', '', true) : '', '学生签证与监护人签证分别保留递交、结果和证据。');
}

function aaieAdmissionFollowup(ctx, write) {
  if (ctx.record.higher) {
    const records = ctx.record.applications.map((app) => aaieAdmissionRow(app.name, [app.course, app.intake, app.channel].join(' · '),
      app.status === 'submitted' ? '已递交' : '草稿', write && app.status === 'planned' ? aaieAdmissionButton('登记大学申请递交', 'submit-higher', app.id) : '')).join('');
    return aaieAdmissionCard('高等教育申请', records, write ? aaieAdmissionButton('新建大学申请', 'new-higher', '', true) : '',
      '在当前高等教育轮次内递交，录取后到「录取与付款」处理 Offer。');
  }
  const r = ctx.record;
  const caseType = ctx.cycle.type;
  const label = caseType === 'transfer' ? '转学办理' : '升学办理';
  if (!['transfer','progression'].includes(caseType)) {
    return aaieAdmissionCard('后续办理', aaieAdmissionRow('当前为首次申请', '转学和升学需使用独立的申请轮次。'));
  }
  const blockers = aaieAdmissionBlockers(r);
  const steps = Object.entries(AAIE_FOLLOWUP_BLOCKERS).map(([key, message]) => aaieAdmissionRow(message.replace(/^尚未|^仍有/, ''),
    blockers.includes(key) ? message : '已满足', blockers.includes(key) ? '待确认' : '已确认')).join('');
  return aaieAdmissionCard(label + ' · 本轮归属', aaieAdmissionRow('第 ' + ctx.cycle.id + ' 轮', ctx.student.id + ' · ' + ctx.student.owner,
    r.completed ? '已完成' : '办理中')) +
    (caseType === 'progression' ? aaieAdmissionCard('完成条件', steps,
      write && !r.completed ? aaieAdmissionButton('核对材料与原保险', 'follow-evidence') +
        (!blockers.length ? aaieAdmissionButton('记录升学完成', 'complete-progression', '', true) : '') : '',
      '以本轮最终学校的证据与入学转换记录核对。') :
      aaieAdmissionCard('目标学校分支', r.branches.map((branch) => aaieAdmissionRow(branch.name,
        '分支 #' + branch.id + ' · ' + branch.city, {active:'办理中', withdrawn:'已撤回', cancelled:'已取消'}[branch.status])).join(''),
        write ? aaieAdmissionButton('添加目标学校', 'add-transfer-branch', '', true) : '',
        'Offer、付款和 CoE 关联到指定分支。') +
       aaieAdmissionCard('转学后续操作', aaieAdmissionRow('学校转换', '在「CoE 与入学」核对当前学校并登记待入读。', '',
         link('打开入学页', aaieAdmissionRoute(ctx, 'enrolment'), 'small'))));
}

function aaieAdmissionBlockers(r) {
  const final = aaieAdmissionFinal(r);
  const relevant = r.documents.filter((doc) => doc.finalId === final?.id);
  const transition = r.transitions.findLast((row) => ['pending','applied'].includes(row.status));
  return aaieProgressionBlockers({
    has_final_application:r.applications.some((app) => app.id === r.offers.find((offer) => offer.id === final?.offerId)?.applicationId), final_offer_accepted:r.offers.some((offer) => offer.id === final?.offerId && offer.status === 'accepted'),
    signed_offer_status:final?.signed ? 'confirmed' : null, payment_status:final?.paid ? 'confirmed' : null,
    coe_status:relevant.some((doc) => ['COE','COE_CAAW'].includes(doc.kind)) ? 'confirmed' : null,
    oshc_status:relevant.some((doc) => doc.kind === 'OSHC') ? 'confirmed' : null, oshc_existing_validated:!!r.evidence.oshc,
    latest_transcript_status:r.evidence.transcript ? 'confirmed' : null, unresolved_required_materials:r.evidence.unresolved ?? 1,
    current_enrolment_ready:!!r.currentSchool, upcoming_enrolment_ready:!!transition, effective_date_ready:!!transition?.date,
    transition_ready:!!transition,
  });
}

function aaieAdmissionHistory(ctx) {
  const notices = ctx.record.notices.filter(item => item.module ? opHasModule(item.module) : opHasModule('admin'));
  const timeline = aaieAdmissionCard('办理记录',notices.map(item => aaieAdmissionRow(item.title,item.actor+' · '+item.date)).join(''));
  if (!opHasModule('offer')) return timeline;
  return timeline + aaieAdmissionCard('录取依据历史', ctx.record.acceptances.map(row => aaieAdmissionRow(
    ctx.record.offers.find(offer => offer.id === row.offerId)?.name || 'Offer', '依据 #' + row.id + (row.reason ? ' · ' + row.reason : ''),
    {active:'当前',superseded:'已被替代',withdrawn:'已撤回'}[row.status])).join(''));
}

function aaieAdmissionPortal(token) {
  const session = AAIE_PLAN_LINKS.get(token);
  const ctx = session && aaieAdmissionContext(session.student, session.cycle);
  const report = ctx?.record.reports.find((row) => row.id === session.report);
  const back = ctx ? link('返回办理工作区', aaieAdmissionRoute(ctx), 'small') : '';
  if (!report || !ctx.live || report.status === 'superseded' || session.revoked || Date.now() >= session.expires) {
    return aaiePortalFrame('学校方案链接不可用', '请联系顾问获取当前方案。', back);
  }
  if (!session.identity) {
    return aaiePortalFrame('查看学校方案', '验证身份后查看和确认本次申请学校。', `<section class="card aaie-family-card">
      <form data-admission-portal="identity" data-token="${esc(token)}" class="form-grid">
        <label>演示微信身份${stuSelect('identity','parent-a',[['parent-a','演示家长 A'],['parent-b','演示家长 B']])}</label>
        <button class="btn primary">模拟微信验证</button><p class="wide admit-error" role="alert"></p>
      </form></section>${back}`);
  }
  const rows = report.schools.map((school) => {
    const selected = report.selected?.find((row) => row.id === school.id);
    const entry = report.status === 'confirmed' ? (selected ? badge(selected.rank ? '志愿 ' + selected.rank : '已选择') : '未选择') :
      report.sector === 'public' ? stuSelect('rank_' + school.id, '', [['','本次不申请'],
        ...report.schools.map((_, index) => [String(index + 1), '志愿 ' + (index + 1)])], `aria-label="${esc(school.name)} 志愿"`) :
        `<input type="checkbox" name="schools" value="${school.id}" aria-label="选择 ${esc(school.name)}">`;
    return aaieAdmissionRow(school.name, school.city + ' · 虚构学校', '', entry);
  }).join('');
  const confirm = report.status === 'active' ? `<div class="admit-sign"><label><input type="checkbox" name="agree" required> 我确认以上申请选择。</label>
    <label for="admit-signature">家长签名</label><canvas id="admit-signature" class="aaie-signature" width="640" height="150" aria-label="家长签名区域"></canvas>
    <div class="head-actions">${aaieButton('清除签名', 'clear-signature')}<button class="btn primary">确认并签署学校方案</button></div>
    <p class="admit-error" role="alert"></p></div>` : '<p class="admit-confirmed">已确认学校方案。顾问会根据已确认的学校安排递交。</p>';
  return aaiePortalFrame(report.sector === 'public' ? '确认公校志愿' : '确认私校名单', ctx.student.name + ' · 方案 v' + report.id,
    `<form class="card aaie-family-card admit-family" data-admission-portal="confirm" data-token="${esc(token)}">${rows}${confirm}</form><form data-admission-portal="forget" data-token="${esc(token)}"><button class="btn small">切换演示微信身份</button></form>${back}`);
}

function aaieAdmissionPortalSubmit(form) {
  const token = form.dataset.token;
  const session = AAIE_PLAN_LINKS.get(token);
  const ctx = session && aaieAdmissionContext(session.student, session.cycle);
  const report = ctx?.record.reports.find((row) => row.id === session.report);
  if (!ctx?.live || !report || report.status === 'superseded' || session.revoked || Date.now() >= session.expires) return render();
  const values = new FormData(form);
  try {
    if (form.dataset.admissionPortal === 'forget') {
      delete session.identity;
      return render();
    }
    if (form.dataset.admissionPortal === 'identity') {
      const identity = values.get('identity');
      if (!['parent-a','parent-b'].includes(identity) || (session.bound && session.bound !== identity)) throw new Error('此链接已绑定其他微信身份。');
      session.identity = session.bound = identity;
      return render();
    }
    if (!session.identity || report.status !== 'active') return render();
    const selected = aaieNormalizePlanDecision(report.sector, report.schools, {
      ...Object.fromEntries(values), selected_school_ids:values.getAll('schools'),
    });
    const canvas = form.querySelector('canvas');
    if (!values.get('agree') || !canvas.dataset.signed) throw new Error('请确认学校选择并签名。');
    report.signature = canvas.toDataURL();
    report.status = 'confirmed';
    report.selected = selected;
    if (report.sector === 'public') report.group = 'draft';
    for (const pick of selected) {
      const school = report.schools.find((row) => row.id === pick.id);
      if (report.sector === 'private' && ctx.record.applications.some((app) => app.kind === 'private' && app.schoolId === school.id)) continue;
      ctx.record.applications.push({id:++ctx.record.sequence, schoolId:school.id, schoolSnapshot:school, name:school.name, reportId:report.id,
        kind:report.sector, rank:pick.rank, status:report.sector === 'public' ? 'planned' : 'not_submitted'});
    }
    aaieAdmissionEvent(ctx, '家长确认学校方案 v' + report.id, '演示家长','school-plans');
    render();
  } catch (error) {
    form.querySelector('.admit-error').textContent = error.message;
  }
}

function aaieAdmissionEvent(ctx, title, actor = state.role, module = '') {
  ctx.record.notices.unshift({title, actor, module, date:stuIsoToAu(aaieIntakeDay())});
}

function aaieAdmissionField(label, name, options = {}) {
  const {value = '', type = 'text', required = true} = options;
  return inputField(label, name, value, {type, required, wide:options.wide, textarea:options.textarea, min:options.min});
}

function aaieAdmissionSelect(label, name, choices) {
  return `<label>${esc(label)}${stuSelect(name, choices[0]?.[0] || '', choices)}</label>`;
}

function aaieAdmissionCheck(label, name, required = true) {
  return `<label class="wide admit-check"><input type="checkbox" name="${name}" ${required ? 'required' : ''}> ${esc(label)}</label>`;
}

function aaieAdmissionDialog(title, operation, id, fields, submit = '确认保存') {
  openDialog(title, `<form id="admission-form" class="admit-form" data-operation="${operation}" data-id="${esc(id)}" data-route="${esc(route())}">
    <div class="form-grid">${fields}</div><p class="admit-error" role="alert"></p></form>`,
  `<button class="btn primary" form="admission-form" type="submit">${esc(submit)}</button>`, '当前操作应用于正在查看的申请轮次。');
}

function aaieAdmissionOpen(ctx, operation, id) {
  const r = ctx.record;
  const final = aaieAdmissionFinal(r);
  const field = aaieAdmissionField;
  const select = aaieAdmissionSelect;
  const date = (label, name) => field(label, name, {type:'date',value:aaieIntakeDay()});
  const file = (label = '演示文件名') => field(label, 'file');
  const note = (label = '原因或说明', required = true) => field(label, 'note', {required, wide:true, textarea:true});
  const check = aaieAdmissionCheck;
  const offer = r.offers.find((row) => row.id === id);
  const transfer = ctx.cycle.type === 'transfer';
  const schoolChoices = r.schools.map((row) => [String(row.id), row.name]);
  const dialogs = {
    'create-plan': () => ['新建学校方案', '<fieldset class="wide admit-picks"><legend>推荐学校</legend>' +
      r.schools.map((school) => `<label><input type="checkbox" name="schools" value="${school.id}"> ${esc(school.name)}
      <small>${school.sector === 'public' ? '公校' : '私校'} · ${esc(school.city)}</small></label>`).join('') + '</fieldset>'],
    'share': () => ['生成家长确认链接', check('链接有效期为 7 天。','ack')],
    'revoke-plan-link': () => ['撤销家长链接', check('确认撤销后，旧链接立即失效。','ack')],
    'extend-plan-link': () => ['延长家长链接有效期', check('有效期从现在起延长至 7 天后。','ack')],
    'school-result': () => ['记录校方结果', select('结果','result',Object.entries(AAIE_SCHOOL_RESULTS)) + note('校方说明',false)],
    'new-offer': () => ['登记 Offer', (r.higher
      ? select('大学申请','application',r.applications.map((row) => [String(row.id), row.name + ' · ' + row.course]))
      : ctx.cycle.type === 'progression'
        ? select('本轮学校申请','application',r.applications.filter((row) => !['planned','not_submitted'].includes(row.status)).map((row) => [String(row.id), row.name]))
          + select('升学 Offer 类型','offerType',[['unconditional','无条件'],['conditional','有条件']])
        : transfer ? select('目标学校分支','branch', r.branches.filter((branch) => branch.status === 'active').map((branch) => [String(branch.id), branch.name]))
        : select('录取学校','school',schoolChoices)) + file('Offer 文件名') + field('课程或年级','course') + date('收到日期','date')],
    'accept-offer': () => ['接受 Offer 文件', check('确认接受 ' + offer?.name + ' 的 Offer 文件。','ack')],
    'accept-higher': () => ['接受高等教育 Offer', check('确认接受此 Offer，并选为本轮最终录取。','ack')],
    'select-offer': () => [transfer && final ? '切换接受分支' : '设为最终 Offer',
      check('确认选择 ' + offer?.name + ' 为最终学校。','ack') +
      (transfer ? check('确认接受此分支的非最新有效 Offer。','olderAck',false) : '') +
      (transfer && final ? select('原分支结果','outcome',[['withdrawn','家长撤回'],['other','其他取消']]) +
        note('切换原因') + check('新分支付款须重新确认。','resetPayment') : '') +
      (!transfer && final && final.offerId !== id && aaieAdmissionHasCoE(ctx) ? check('已核对既有 CoE 并确认更换会影响入读依据。','coeAck',false) : '')],
    'add-transfer-branch': () => ['添加转学目标分支', select('目标学校','school',schoolChoices)],
    'validate-transfer-offer': () => ['核对分支 Offer', check('已核对该分支的 Offer 有效。','ack')],
    'sign-transfer-offer': () => ['确认分支已签 Offer', file('本分支已签 Offer 文件名')],
    'withdraw-offer': () => ['撤回接受', note('撤回原因') +
      (final?.offerId === id ? check('同时撤回当前入读选择，保留原 CoE 和付款记录。','ack',false) : '')],
    'signed-offer': () => ['确认签回 Offer', file('已签 Offer 文件名')],
    'new-payment': () => ['登记付款', field('付款类别','category',{value:'学费定金'}) + date('付款日期','date') +
      field('金额','amount',{type:'number',min:0,required:false}).replace('type="number"','type="number" step="0.01"') +
      field('币种','currency',{value:'AUD'}) + field('付款人','payer',{required:false}) + field('收款人','payee',{required:false}) +
      field('付款凭证文件名','file',{required:false,wide:true})],
    'confirm-payment': () => ['审核付款记录', select('本轮付款记录','payment',aaieAdmissionPaymentChoices(ctx).map((row) =>
      [String(row.id),row.file || row.category + ' · ' + stuIsoToAu(row.date)])) +
      check('我已核对付款记录及适用的录取依据。','ack')
      + (aaieAdmissionPaymentChoices(ctx).some(row => row.status === 'pending-review')
        ? check('取消本次文件上传。','cancelUpload',false) : '')],
    'new-document': () => ['登记 CoE／OSHC', select('文件类型','kind',[['COE','CoE'],['COE_CAAW','CoE + CAAW'],['OSHC','OSHC'],['CAAW','CAAW']]) +
      file() + field('文件编号／保单编号','reference',{required:false}) + date('开始日期','date')],
    'link-higher-coe': () => ['关联高等教育 CoE', select('大学申请','application',r.applications.map((row) => [String(row.id), row.name + ' · ' + row.course]))],
    'set-current': () => ['核对当前学校', field('实际就读学校','school',{value:typeof studentCaseCurrentSchool==='function' ? studentCaseCurrentSchool(ctx) : r.currentSchool})
      + field('课程','course',{required:false}) + field('年级','year',{required:false}) + note('核对依据')],
    'schedule': () => ['登记待入读学校', field('待入读学校','school',{value:r.offers.find((row) => row.id === final?.offerId)?.name || ''}) +
      date('转换生效日期','date') + note('转换依据')],
    'apply-transition': () => ['确认学校转换生效', check('确认按已登记的生效日期切换当前学校。','ack')],
    'cancel-transition': () => ['取消待入读', note('取消原因')],
    'reverse-transition': () => ['冲正学籍转换',note('冲正原因')],
    'new-590': () => ['建立监护人 590 Case', select('监护人','parent',[['母亲','母亲'],['父亲','父亲']]) +
      check('工作人员已确认本次需要建立 590 Case。','ack')],
    'lodge-visa': () => ['登记签证递交', date('实际递交日期','date') + field('递交证据文件名','file',{required:false})],
    'visa-result': () => ['确认签证结果', select('结果','result',[['granted','下签'],['refused','拒签'],['withdrawn','撤回']]) +
      date('正式结果日期','date') + file('结果证据文件名')],
    'new-higher': () => ['新建高等教育申请', select('大学','school',schoolChoices) + field('课程名称','course') +
      field('入学期','intake',{value:'2027 Semester 1'}) + select('递交渠道','channel',[['Direct','Direct'],['Master Agent','Master Agent']]) +
      field('主代理（仅 Master Agent）','agent',{required:false})],
    'follow-evidence': () => ['核对升学材料', field('已确认成绩单文件名','transcript',{required:false}) +
      field('仍待确认必需材料数','unresolved',{type:'number',min:0,value:r.evidence.unresolved ?? 1}) +
      field('经核验有效的现有 OSHC 参考','oshc',{required:false})],
    'complete-progression': () => ['记录升学完成', note('完成原因') + check('确认按本轮完成条件记录升学完成。','ack')],
  };
  if (!Object.hasOwn(dialogs, operation)) return false;
  const [title, fields] = dialogs[operation]();
  aaieAdmissionDialog(title, operation, id, fields);
  return true;
}

function aaieAdmissionHasCoE(ctx) {
  return Array.from(AAIE_ADMISSIONS.entries()).some(([key, record]) => key.startsWith(ctx.student.id + '/') &&
    record.documents.some((doc) => ['COE','COE_CAAW'].includes(doc.kind)));
}

function aaieAdmissionCreatePlan(r, options) {
  const schools = r.schools.filter((row) => options.schools.includes(String(row.id)));
  if (!schools.length) throw new Error('请至少选择一所学校。');
  const {sector, city} = schools[0];
  if (schools.some((school) => school.sector !== sector || school.city !== city)) throw new Error('同一方案只能选择同一城市、同一公私校类别的学校。');
  if (sector === 'public') {
    for (const report of r.reports.filter((row) => row.sector === sector && row.city === city)) report.status = 'superseded';
  }
  const report = {id:r.reports.length + 1, schools, sector, city, status:'active'};
  r.reports.push(report);
  return '建立学校方案 v' + report.id;
}

function aaieAdmissionMoveApplication(r, operation, id) {
  const change = operation.startsWith('submit');
  if (operation.endsWith('-public')) {
    const report = r.reports.find((row) => row.id === id && row.status === 'confirmed');
    if (!report?.group) throw new Error('请先完成有效公校方案的家长确认。');
    if (!change && r.applications.some(row=>row.reportId===id && !['planned','submitted'].includes(row.status))) {
      throw new Error('已有校方结果，不能撤销这次整组递交。');
    }
    if (report.group !== (change ? 'draft' : 'submitted')) return '';
    report.group = change ? 'submitted' : 'draft';
    for (const app of r.applications.filter((row) => row.reportId === id && row.kind === 'public')) {
      if (app.status === (change ? 'planned' : 'submitted')) app.status = change ? 'submitted' : 'planned';
    }
    return change ? '记录公校整组递交' : '撤销公校整组递交';
  }
  const kind = operation.endsWith('higher') ? 'higher' : 'private';
  const app = r.applications.find((row) => row.id === id && row.kind === kind);
  if (app && !change && !['not_submitted','submitted'].includes(app.status)) {
    throw new Error('该校已有结果，不能撤销递交。');
  }
  if (!app || app.status !== (change ? (kind === 'higher' ? 'planned' : 'not_submitted') : 'submitted')) return '';
  app.status = change ? 'submitted' : 'not_submitted';
  return (change ? '记录递交 · ' : '撤销递交 · ') + app.name;
}

function aaieAdmissionSelectFinal(ctx, offer, values) {
  if (['ambiguous','unmatched'].includes(offer.classification)) throw new Error('请先核对 Offer 的学校归属。');
  const r = ctx.record;
  const prior = aaieAdmissionFinal(r);
  if (prior?.offerId === offer.id) return '';
  if (ctx.cycle.type === 'progression' && offer.offerType === 'conditional') throw new Error('有条件 Offer 不能接受。');
  const transfer = ctx.cycle.type === 'transfer';
  const error = aaieFinalOfferGate(offer, prior?.offerId, !transfer && aaieAdmissionHasCoE(ctx), !!values.coeAck);
  if (error && !r.higher) throw new Error(error);
  if (transfer) {
    const branch = r.branches.find((row) => row.id === offer.branchId && row.status === 'active');
    if (!branch || !offer.valid || !offer.signedFile) throw new Error('请先核对目标分支的有效 Offer 和已签文件。');
    const latest = r.offers.findLast((row) => row.branchId === branch.id && row.valid);
    if (latest.id !== offer.id && !values.olderAck && !prior) throw new Error('请确认接受该分支的非最新 Offer。');
    if (prior) {
      const old = r.branches.find((row) => row.id === prior.branchId);
      const reason = String(values.note || '').trim();
      if (!reason || !values.resetPayment || !['withdrawn','other'].includes(values.outcome)) throw new Error('请填写切换原因和原分支结果，并确认新分支付款。');
      if (old === branch) throw new Error('请选择另一目标分支以切换接受学校。');
      old.status = values.outcome === 'withdrawn' ? 'withdrawn' : 'cancelled';
      prior.reason = reason;
    }
  }
  if (prior) prior.status = 'superseded';
  offer.status = 'accepted';
  r.acceptances.push({id:++r.sequence, offerId:offer.id, status:'active', branchId:offer.branchId, signed:offer.signedFile});
  return '选定最终 Offer · ' + offer.name;
}

function aaieAdmissionPaymentChoices(ctx) {
  const final = aaieAdmissionFinal(ctx.record);
  if (ctx.cycle.type === 'transfer') {
    return ctx.record.payments.filter(row => final?.branchId && row.branchId === final.branchId &&
      (row.status === 'pending-review' || row.status === 'linked'));
  }
  return ctx.record.payments.filter(row => row.status === 'pending-review');
}

function aaieAdmissionStaffAction(ctx, operation, id, values = {}) {
  const r = ctx.record;
  const final = aaieAdmissionFinal(r);
  const app = r.applications.find((row) => row.id === id);
  const offer = r.offers.find((row) => row.id === id);
  const text = (key) => String(values[key] || '').trim();
  const requireText = (key, label) => {
    const value = text(key);
    if (!value) throw new Error('请填写' + label + '。');
    return value;
  };
  switch (operation) {
    case 'create-plan': return aaieAdmissionCreatePlan(r, values);
    case 'share': {
      const report = r.reports.find((row) => row.id === id && row.status === 'active');
      if (!report || !values.ack) return '';
      const prior = AAIE_PLAN_LINKS.get(report.token);
      if (prior) prior.revoked = true;
      const token = 'plan-' + crypto.randomUUID();
      report.token = token;
      AAIE_PLAN_LINKS.set(token, {student:ctx.student.id, cycle:String(ctx.cycle.id), report:id, publicUrl:typeof opPublicUrl === 'function' ? opPublicUrl('admissions',token) : '', expires:Date.now() + 7 * 86400000});
      return '生成学校方案链接 v' + id;
    }
    case 'revoke-plan-link': case 'extend-plan-link': {
      const report = r.reports.find((row) => row.id === id && row.status === 'active');
      const session = AAIE_PLAN_LINKS.get(report?.token);
      if (!values.ack || !session || session.revoked || Date.now() >= session.expires) return '';
      if (operation === 'revoke-plan-link') {
        session.revoked = true;
        return '撤销学校方案链接 v' + id;
      }
      session.expires = Date.now() + 7 * 86400000;
      return '延长学校方案链接 v' + id;
    }
    case 'submit-public': case 'retract-public': case 'submit-private': case 'retract-private': case 'submit-higher':
      return aaieAdmissionMoveApplication(r, operation, id);
    case 'school-result': {
      if (!app || app.kind === 'higher') return '';
      const report = r.reports.find((row) => row.id === app.reportId);
      const error = aaieSchoolResultGate(app.kind, app.kind === 'public' ? report.group : app.status, values.result, text('note'));
      if (error) throw new Error(error);
      app.status = values.result;
      app.note = text('note');
      return '记录校方结果 · ' + app.name + ' · ' + AAIE_SCHOOL_RESULTS[app.status];
    }
    case 'add-transfer-branch': {
      if (ctx.cycle.type !== 'transfer') return '';
      const school = r.schools.find((row) => row.id === Number(values.school));
      if (!school || r.branches.some((row) => row.schoolId === school.id)) throw new Error('请选择尚未建立分支的目标学校。');
      r.branches.push({id:++r.sequence, schoolId:school.id, schoolSnapshot:school, name:school.name, city:school.city, status:'active'});
      return '添加目标学校分支 · ' + school.name;
    }
    case 'validate-transfer-offer': case 'sign-transfer-offer': {
      if (!offer || ctx.cycle.type !== 'transfer' || !r.branches.some((row) => row.id === offer.branchId && row.status === 'active')) return '';
      if (operation === 'validate-transfer-offer') {
        if (!values.ack) return '';
        offer.valid = true;
        return '核对分支 Offer 有效 · ' + offer.name;
      }
      offer.signedFile = requireText('file','已签 Offer 文件名');
      return '确认分支已签 Offer · ' + offer.name;
    }
    case 'new-offer': {
      const branch = r.branches.find((row) => row.id === Number(values.branch) && row.status === 'active');
      const linkedApp = r.applications.find((row) => row.id === Number(values.application));
      const usesApplication = r.higher || ctx.cycle.type === 'progression';
      const linkedSchool = usesApplication ? linkedApp : ctx.cycle.type === 'transfer' ? branch : null;
      const schoolId = usesApplication || ctx.cycle.type === 'transfer' ? linkedSchool?.schoolId : Number(values.school);
      const school = linkedSchool?.schoolSnapshot || r.schools.find((row) => row.id === schoolId);
      if (!school) throw new Error('请选择所属学校申请。');
      const file = requireText('file','Offer 文件名');
      const course = requireText('course','课程或年级');
      const status = {SignedOffer:'signed',OfferAcceptance:'signed_received'}[values.reviewType] || 'received';
      r.offers.push({id:++r.sequence, schoolId:school.id, name:school.name, city:school.city, sector:school.sector, classification:'resolved',
        applicationId:linkedApp?.id, branchId:branch?.id, offerType:values.offerType, file, course,
        date:values.date, status, ...(values.reviewType ? {
          documentType:values.reviewType, start:values.start, expiry:values.expiry,
          deposit:values.deposit, depositCurrency:values.currency,
          ...(status !== 'received' ? {signedFile:file} : {}),
        } : {})});
      return '登记 Offer · ' + school.name;
    }
    case 'accept-offer':
      if (['ambiguous','unmatched'].includes(offer?.classification)) throw new Error('请先核对 Offer 的学校归属。');
      if (!offer || !['received','signed','signed_received'].includes(offer.status) || !values.ack) return '';
      if (ctx.cycle.type === 'progression' && offer.offerType === 'conditional') throw new Error('有条件 Offer 不能接受。');
      offer.status = 'accepted';
      return '接受 Offer 文件 · ' + offer.name;
    case 'accept-higher':
      if (!offer || !['received','signed','signed_received'].includes(offer.status) || !values.ack) return '';
      if (final) throw new Error('本轮已经有已接受的高等教育 Offer。');
      return aaieAdmissionSelectFinal(ctx, offer, values);
    case 'select-offer':
      return offer && values.ack ? aaieAdmissionSelectFinal(ctx, offer, values) : '';
    case 'withdraw-offer': {
      if (!offer || offer.status !== 'accepted') return '';
      const reason = requireText('note','撤回原因');
      if (final?.offerId === offer.id && !values.ack) throw new Error('请确认同时撤回当前入读选择。');
      if (final?.offerId === offer.id) Object.assign(final, {status:'withdrawn', reason});
      offer.status = 'withdrawn';
      return '撤回接受 · ' + offer.name + ' · ' + reason;
    }
    case 'signed-offer':
      if (!final || final.signed) return '';
      final.signed = requireText('file','已签 Offer 文件名');
      return '确认签回 Offer · ' + final.signed;
    case 'new-payment': {
      const branch = ctx.cycle.type === 'transfer' ? 'transfer' : 'ordinary';
      const file = text('file');
      const decision = finAdmissionPaymentDecision({
        branch, active: branch === 'transfer' ? !!final?.branchId : !!final, file, event:'save',
      });
      if (decision === 'denied') throw new Error('请选择已接受的目标分支后再登记付款。');
      const row = {id:++r.sequence, finalId:decision === 'review' && branch === 'ordinary' ? undefined : final?.id,
        branchId:final?.branchId, category:requireText('category','付款类别'), date:values.date,
        amount:text('amount'), currency:requireText('currency','币种'), payer:text('payer'), payee:text('payee'), file,
        status:decision === 'review' ? 'pending-review' : 'linked', ...(values.method ? {method:values.method} : {})};
      r.payments.push(row);
      if (decision === 'complete' && !final.paid) {
        Object.assign(final, {paid:row.id, paidReference:row.category + ' · 手工登记'});
      }
      return (decision === 'review' ? '付款提交上传审核 · ' : '登记付款 · ') + row.category;
    }
    case 'confirm-payment': {
      const row = aaieAdmissionPaymentChoices(ctx).find(payment => payment.id === Number(values.payment));
      if (!row || !values.ack) throw new Error('请先核对本轮付款记录。');
      if (values.cancelUpload && row.status === 'pending-review') {
        r.payments.splice(r.payments.indexOf(row),1);
        return '取消付款凭证上传 · ' + row.file;
      }
      const branch = ctx.cycle.type === 'transfer' ? 'transfer' : 'ordinary';
      const active = branch === 'transfer' ? !!final?.branchId : !!final;
      const decision = finAdmissionPaymentDecision({
        branch, active, exact:!!row.branchId && row.branchId === final?.branchId,
        file:!!row.file, event:row.status === 'pending-review' ? 'approve' : 'confirm',
      });
      if (decision === 'denied') throw new Error('付款记录与当前目标学校不匹配。');
      row.status = 'linked';
      row.finalId = final?.id;
      if (decision === 'complete' && !final.paid) {
        Object.assign(final, {paid:row.id, paidReference:row.file || row.category + ' · 手工登记'});
      }
      return '审核付款记录 · ' + (row.file || row.category);
    }
    case 'new-document': {
      const kind = values.kind;
      if (!['COE','COE_CAAW','OSHC','CAAW','LetterOfConfirmation'].includes(kind)) throw new Error('请选择有效文件类型。');
      if (ctx.cycle.type === 'transfer' && ['COE','COE_CAAW'].includes(kind) && !final?.paid) throw new Error('转学 CoE 需要已确认的录取依据和付款凭证。');
      const target = values.reviewed ? values.finalId : final?.id;
      const reference = text('reference');
      const file = requireText('file','文件名');
      const previous = target && reference ? r.documents.findLast(row=>row.finalId===target && row.reference===reference && row.kind===kind && !row.historical) : null;
      if (previous) previous.historical = true;
      r.documents.push({id:++r.sequence, kind,file,reference,start:values.date,...(previous?{replaces:previous.id}:{}),
        finalId:values.reviewed ? values.finalId : final?.id, branchId:values.reviewed ? values.branchId : final?.branchId,
        ...(values.reviewed ? {schoolId:values.schoolId,end:values.end,provider:values.provider,course:values.course} : {})});
      return '登记 ' + kind + ' · ' + values.file;
    }
    case 'link-higher-coe': {
      const doc = r.documents.find((row) => row.id === id && ['COE','COE_CAAW'].includes(row.kind));
      const application = r.applications.find((row) => row.id === Number(values.application) && row.kind === 'higher');
      if (!doc || !application || !r.higher || doc.applicationId) throw new Error('请选择本学生的 CoE 与大学申请。');
      doc.applicationId = application.id;
      return '关联大学 CoE · ' + application.name;
    }
    case 'set-current':
      if (typeof studentCaseConfirmCurrent==='function') return studentCaseConfirmCurrent(ctx,values);
      if (r.transitions.some((row) => row.status === 'pending')) throw new Error('请先处理已登记的待入读转换。');
      {
        const source = requireText('note','核对依据');
        r.currentSchool = requireText('school','当前学校');
        return '核对当前学校 · ' + r.currentSchool + ' · ' + source;
      }
    case 'schedule': {
      if (typeof studentCaseScheduleEnrolment==='function') return studentCaseScheduleEnrolment(ctx,values);
      if (!['transfer','progression'].includes(ctx.cycle.type) || !r.currentSchool || r.transitions.some((row) => row.status === 'pending')) {
        throw new Error('需要有效转学或升学轮次、当前学校且没有待生效转换。');
      }
      const school = requireText('school','待入读学校');
      r.transitions.push({id:++r.sequence, from:r.currentSchool, to:school, date:values.date, status:'pending', reason:requireText('note','转换依据')});
      return '登记待入读 · ' + school;
    }
    case 'reverse-transition':
      return studentCaseChangeEnrolment(ctx,operation,id,values);
    case 'apply-transition': case 'cancel-transition': {
      if (typeof studentCaseChangeEnrolment==='function') return studentCaseChangeEnrolment(ctx,operation,id,values);
      const row = r.transitions.find((item) => item.id === id && item.status === 'pending');
      if (!row) return '';
      if (operation === 'cancel-transition') {
        row.cancelReason = requireText('note','取消原因');
        row.status = 'cancelled';
        return '取消待入读 · ' + row.to;
      }
      if (!values.ack) return '';
      if (row.date > aaieIntakeDay()) throw new Error('尚未到生效日期，不能提前转换。');
      row.status = 'applied';
      r.currentSchool = row.to;
      return '确认学校转换生效 · ' + row.to;
    }
    case 'new-500': case 'new-590': {
      const subclass = operation.slice(-3);
      const parent = subclass === '590' ? text('parent') : '';
      if (subclass === '590' && (!parent || !values.ack)) return '';
      if (r.visas.some((visa) => visa.subclass === subclass && visa.parent === parent && !['granted','refused','withdrawn'].includes(visa.status))) {
        throw new Error('本轮已有相同对象的签证 Case，请继续办理已有记录。');
      }
      r.visas.push({id:++r.sequence, subclass, parent, status:'preparing'});
      return '建立 Subclass ' + subclass + (parent ? ' · ' + parent : '');
    }
    case 'lodge-visa': case 'visa-result': {
      const visa = r.visas.find((row) => row.id === id);
      if (!visa) return '';
      if (operation === 'lodge-visa' && visa.status === 'preparing') {
        Object.assign(visa, {status:'lodged', date:values.date, file:text('file')});
        return '记录 Subclass ' + visa.subclass + ' 实际递交';
      }
      if (operation === 'visa-result' && visa.status === 'lodged' && ['granted','refused','withdrawn'].includes(values.result)) {
        Object.assign(visa, {status:values.result, resultDate:values.date, resultFile:requireText('file','结果证据文件名')});
        return '确认 Subclass ' + visa.subclass + ' 结果';
      }
      return '';
    }
    case 'new-higher': {
      const school = r.schools.find((row) => row.id === Number(values.school) && row.sector === 'higher');
      if (!school) throw new Error('请选择大学。');
      const agent = values.channel === 'Master Agent' ? requireText('agent','主代理') : '';
      r.applications.push({id:++r.sequence, kind:'higher', schoolId:school.id, schoolSnapshot:school, name:school.name, course:requireText('course','课程名称'),
        intake:requireText('intake','入学期'), channel:values.channel, agent, status:'planned'});
      return '建立高等教育申请 · ' + school.name;
    }
    case 'follow-evidence':
      r.evidence = {transcript:text('transcript'), unresolved:Number(values.unresolved), oshc:text('oshc')};
      return '核对升学材料与现有保险';
    case 'complete-progression':
      if (!values.ack || ctx.cycle.type !== 'progression' || r.completed) return '';
      if (aaieAdmissionBlockers(r).length) throw new Error('仍有升学完成条件未满足。');
      r.completed = requireText('note','完成原因');
      return '记录升学完成 · ' + r.completed;
    default: return '';
  }
}

function aaieAdmissionReviewedDate(value,label,required=false) {
  const text=String(value||'').trim();
  if (!text && !required) return '';
  const parsed=new Date(text+'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==text) {
    throw new Error('请输入有效的'+label+'。');
  }
  return text;
}

function aaieAdmissionReviewFile(ctx, folder, type, fields) {
  if (!ctx.live) throw new Error('本批文件所属申请轮次已结束，不能写入当前录取。');
  const record=ctx.record;
  const file=String(fields.file||'').trim();
  if (!file) throw new Error('本次审核缺少原始文件。');
  const transfer=ctx.cycle.type==='transfer';
  let final=aaieAdmissionFinal(record);
  if (folder==='Offer') {
    if (ctx.cycle.type==='progression') throw new Error('请从本轮升学申请的业务入口上传 Offer。');
    if (transfer && !record.branches.some((branch)=>String(branch.id)===String(fields.branch)&&branch.status==='active'
      && branch.schoolId && ['public','private'].includes(branch.schoolSnapshot?.sector || record.schools.find((school)=>school.id===branch.schoolId)?.sector))) {
      throw new Error('请选择已核对学校归属的活动转学分支。');
    }
    const values={...fields,file,reviewType:type,date:aaieAdmissionReviewedDate(fields.date,'录取日期'),
      start:aaieAdmissionReviewedDate(fields.start,'开学日期'),expiry:aaieAdmissionReviewedDate(fields.expiry,'有效期')};
    const title=aaieAdmissionStaffAction(ctx,'new-offer',0,values);
    return {row:record.offers.at(-1),title,tab:'offers'};
  }
  if (folder==='Payments') {
    const amount=String(fields.amount||'').trim();
    const date=aaieAdmissionReviewedDate(fields.date,'付款日期',transfer);
    if (amount && (!/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isFinite(Number(amount)))) throw new Error('请输入有效的付款金额。');
    if (transfer && (!final?.branchId || !record.branches.some((branch)=>branch.id===final.branchId&&branch.status==='active')
      || !amount || Number(amount)<=0)) throw new Error('转学付款需要已接受的活动分支、正数金额、付款日期和凭证。');
    aaieAdmissionStaffAction(ctx,'new-payment',0,{...fields,file,date,amount,currency:fields.currency||'AUD',
      category:fields.category || (type==='PaymentReceipt'?'学校付款收据':'学校付款凭证')});
    const row=record.payments.at(-1);
    const title=aaieAdmissionStaffAction(ctx,'confirm-payment',0,{payment:row.id,ack:true});
    return {row,title,tab:'offers'};
  }
  if (folder==='COE + OSHC') {
    const course=['COE','COE_CAAW'].includes(type);
    const schoolId=Number(fields.school)||undefined;
    const date=aaieAdmissionReviewedDate(fields.date,'开始日期');
    const end=aaieAdmissionReviewedDate(fields.end,'结束日期');
    if (date && end && end<date) throw new Error('结束日期不能早于开始日期。');
    if (schoolId && !record.schools.some((school)=>school.id===schoolId)) throw new Error('请选择本轮有效的学校。');
    const matches=(offer)=>schoolId && offer?.schoolId===schoolId && fields.identity==='yes';
    if (transfer && course) {
      const paid=record.payments.find((row)=>row.id===final?.paid);
      if (!final?.branchId || !record.branches.some((branch)=>branch.id===final.branchId&&branch.status==='active')
        || paid?.finalId!==final.id || paid?.branchId!==final.branchId || paid?.status!=='linked') {
        throw new Error('转学 CoE 需要当前接受分支和该 Offer 已确认的付款凭证。');
      }
      if (!matches(record.offers.find((offer)=>offer.id===final.offerId))) {
        throw new Error('请核对 CoE 学生身份和已接受分支学校。');
      }
    }
    const allowOrdinaryConfirmation=course && !transfer && ctx.cycle.type==='initial' && !record.higher;
    const maySelectOffer=opCan('offer') && ['管理员','经理','顾问'].includes(opActor()?.role);
    if (allowOrdinaryConfirmation && !record.acceptances.length && maySelectOffer) {
      const candidates=record.offers.filter((offer)=>matches(offer) && ['signed','signed_received','accepted'].includes(offer.status)
        && ['SignedOffer','OfferAcceptance'].includes(offer.documentType) && offer.signedFile
        && (!offer.expiry || offer.expiry>=aaieIntakeDay()));
      if (candidates.length===1) {
        aaieAdmissionSelectFinal(ctx,candidates[0],{ack:true});
        final=aaieAdmissionFinal(record);
      }
    }
    const linked=!!final && (course
      ? (transfer || matches(record.offers.find((offer)=>offer.id===final.offerId)))
      : type==='OSHC');
    const title=aaieAdmissionStaffAction(ctx,'new-document',0,{...fields,file,kind:type,date,end,schoolId,reviewed:true,
      finalId:linked?final.id:undefined,branchId:linked?final.branchId:undefined});
    return {row:record.documents.at(-1),title,tab:'enrolment'};
  }
  return null;
}

const AAIE_ADMISSION_OPERATIONS = {
  plans:['create-plan','share','revoke-plan-link','extend-plan-link','school-result','submit-public','retract-public','submit-private','retract-private'],
  offers:['new-offer','accept-offer','accept-higher','validate-transfer-offer','sign-transfer-offer','select-offer','withdraw-offer','signed-offer','new-payment','confirm-payment'],
  enrolment:['new-document','link-higher-coe','set-current','schedule','apply-transition','cancel-transition','reverse-transition'],
  visa:['new-500','new-590','lodge-visa','visa-result'],
  followup:['add-transfer-branch','new-higher','submit-higher','follow-evidence','complete-progression'],
};

function aaieAdmissionCurrent(operation) {
  const [key, id, tab, cycle] = route().split('/');
  const context = key === 'admissions' && aaieAdmissionContext(id, cycle);
  if (!aaieAdmissionCanOperate(context,tab,operation)) return null;
  return context;
}

function aaieAdmissionCommit(context, operation, id, values) {
  const title = aaieAdmissionStaffAction(context, operation, id, values);
  if (!title) return;
  const [, , tab] = route().split('/');
  const eventModules = {plans:['create-plan','share','revoke-plan-link','extend-plan-link'].includes(operation) ? 'school-plans' : 'applications',
    offers:['new-payment','confirm-payment'].includes(operation) ? 'payments' : 'offer',
    enrolment:'coe',visa:'visa',followup:aaieAdmissionCaseModule(context)};
  aaieAdmissionEvent(context,title,state.role,eventModules[tab]);
  if ($('#dialog').open) closeDialog();
  render();
  toast(title);
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-admission-action]');
  if (!button) return;
  const operation = button.dataset.admissionAction;
  const context = aaieAdmissionCurrent(operation);
  if (!context) return;
  const id = Number(button.dataset.admissionId);
  try {
    if (!aaieAdmissionOpen(context, operation, id)) aaieAdmissionCommit(context, operation, id);
  } catch (error) {
    const notice = $('[data-admission-notice]');
    notice.textContent = error.message;
    toast(error.message);
  }
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (form.matches('[data-admission-portal]')) {
    event.preventDefault();
    aaieAdmissionPortalSubmit(form);
    return;
  }
  if (form.id !== 'admission-form') return;
  event.preventDefault();
  const {operation, id} = form.dataset;
  if (form.dataset.route !== route()) return closeDialog();
  const context = aaieAdmissionCurrent(operation);
  if (!context) return;
  const data = new FormData(form);
  try {
    aaieAdmissionCommit(context, operation, Number(id), {...Object.fromEntries(data), schools:data.getAll('schools')});
  } catch (error) {
    form.querySelector('.admit-error').textContent = error.message;
  }
});

document.addEventListener('change', (event) => {
  if (!event.target.matches('[data-admission-cycle]')) return;
  const [, id, tab] = route().split('/');
  const context = aaieAdmissionContext(id, event.target.value);
  if (context) location.hash = aaieAdmissionRoute(context, tab);
});
