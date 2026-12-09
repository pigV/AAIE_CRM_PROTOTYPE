'use strict';

const FIN_DATE = '2026-12-09';
const FIN_TABS = {
  cases: '收费档案',
  billing: '客户收费',
  receipts: '实收与收据',
  refunds: '退款',
  historical: '历史收款',
  direct: '预测与申领',
  rules: '佣金合同',
  invoices: '机构发票',
  master: '一级代理',
  reconciliation: '对账与异常',
  'invoice-templates': '发票模板',
};
const FIN_ACTIONS = new Map();
let finActionId = 0;
let finSubmit = null;
const FIN_CURRENCY = new Map();
const financialDemo = {
  pilot: true,
};

function finCan(capability) {
  const actor = opActor();
  if (capability === 'desktop') return !matchMedia('(max-width: 760px)').matches;
  if (!actor) return false;
  const admin = actor.role === '管理员';
  switch (capability) {
    case 'revenue': return opHasModule('revenue',actor);
    case 'admin': return admin;
    case 'pilot': return admin && actor.id==='OP-001' && financialDemo.pilot;
    case 'history': return opHasModule('revenue',actor) && (admin || actor.role==='经理');
    case 'contract': return opHasModule('contracts',actor);
    case 'student-contract': return opHasModule('student-contracts',actor);
    case 'template': return opHasModule('templates',actor);
    case 'template-edit': return opHasModule('template-edit',actor);
    default: return false;
  }
}

function finMoney(cents, currency = 'AUD') {
  const code = /^[A-Z]{3}$/.test(currency) ? currency : 'AUD';
  if (!FIN_CURRENCY.has(code)) {
    FIN_CURRENCY.set(code, new Intl.NumberFormat('en-AU', {style:'currency', currency:code, currencyDisplay:'code'}));
  }
  return cents == null || !Number.isFinite(Number(cents)) ? '—' : FIN_CURRENCY.get(code).format(Number(cents) / 100);
}

function finHeader(title, description, actions = '') {
  return `<div class="fin-page-heading">${head(title, description, actions)}</div>`;
}

function finCard(title, body, actions = '') {
  return `<section class="card fin-card"><div class="card-head"><h2>${esc(title)}</h2><div class="head-actions">${actions}</div></div>
    <div class="fin-card-body">${body}</div></section>`;
}

function finTable(headers, rows, empty = '没有符合条件的记录。') {
  const body = rows.map(cells => `<tr>${cells.map((cell, index) => `<td data-label="${esc(headers[index] || '')}"><div class="fin-cell">${cell ?? '—'}</div></td>`).join('')}</tr>`).join('');
  return body ? `<div class="fin-table"><table><thead><tr>${headers.map(text => `<th scope="col">${esc(text)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
    : `<p class="fin-empty">${esc(empty)}</p>`;
}

function finButton(label, handler, kind = '') {
  const id = String(++finActionId);
  FIN_ACTIONS.set(id, handler);
  return `<button type="button" class="btn ${esc(kind || 'small')}" data-fin-action="${id}">${esc(label)}</button>`;
}

function finForm(title, fields, handler, submit = '保存') {
  finSubmit = handler;
  openDialog(title, `<form id="fin-form"><div class="form-grid">${fields}</div><p class="fin-form-error" role="alert" hidden></p></form>`,
    `<button type="submit" form="fin-form" class="btn primary">${esc(submit)}</button>`,
    '此操作使用虚构数据。保存后可从业务记录回查。');
}

document.addEventListener('click', event => {
  const target = event.target.closest('[data-fin-action]');
  if (!target) return;
  event.preventDefault();
  try {
    FIN_ACTIONS.get(target.dataset.finAction)?.(target);
  } catch (error) {
    toast(error.message);
  }
});

document.addEventListener('submit', async event => {
  if (event.target.id !== 'fin-form' || !finSubmit) return;
  event.preventDefault();
  const form = event.target;
  if (form.dataset.submitting === 'yes' || !form.reportValidity()) return;
  const button = $('button[form="fin-form"]');
  const feedback = form.querySelector('.fin-form-error');
  form.dataset.submitting = 'yes';
  button.disabled = true;
  feedback.hidden = true;
  try {
    const handler = finSubmit;
    const message = await handler(Object.fromEntries(new FormData(form)), form);
    if (!form.isConnected || handler !== finSubmit) return;
    finSubmit = null;
    closeDialog();
    render();
    if (typeof message === 'string' && message) toast(message);
  } catch (error) {
    feedback.textContent = error.message;
    feedback.hidden = false;
  } finally {
    delete form.dataset.submitting;
    button.disabled = false;
  }
});

function finSeedPrivateStudent() {
  if (studentById('D2026-FIN01')) return;
  const student = {
    id:'D2026-FIN01', name:'林知遥', english:'Iris Lin', avatar:'林', type:'中小学申请', lifecycle:'initial',
    stage:'下offer', school:'Silvergum College（虚构）', owner:'陈顾问', city:'Melbourne',
    grade:'Year 10', intake:'2026 · Term 4', updated:FIN_DATE, created_at:'2026-08-20', parent_form:'Submitted', stage_index:6,
    email:'iris.fin01@example.test', phone:'0412 000 901',
  };
  const detail = stuBuildDetail(student, 0);
  for (const [key, value] of Object.entries(detail)) {
    if (Array.isArray(value)) detail[key] = [];
  }
  detail.cycles = [{id:'1', type:'initial', status:'active', stage:'下offer'}];
  DEMO.students.push(student);
  STU_DETAILS[student.id] = detail;
  const admission = aaieAdmissionContext(student.id, '1').record;
  const school = admission.schools.find(row => row.name === 'Silvergum College');
  admission.offers.push({id:1, name:school.name, schoolId:school.id, city:school.city,
    course:'Year 10', file:'OFFER-FIN01.pdf', date:'2026-08-21', status:'accepted'});
  admission.acceptances.push({id:2, offerId:1, status:'active', signed:'SIGNED-OFFER-FIN01.pdf',
    paid:3, paidReference:'TUITION-FIN01.pdf'});
  admission.payments.push({id:3, finalId:2, category:'学费', date:'2026-09-20',
    amount:'20000.00', currency:'AUD', file:'TUITION-FIN01.pdf', status:'linked'});
  admission.documents.push({id:4, finalId:2, kind:'COE', file:'COE-FIN01.pdf',
    reference:'COE-FIN01', start:'2026-10-05'});
  admission.visas.push({id:5, subclass:'500', status:'granted', resultDate:'2026-09-29', resultFile:'GRANT-FIN01.pdf'});
  admission.sequence = 5;
  admission.finCommencement = {date:'2026-10-05', finalId:2, confirmed:true};
  admission.finTuition = {amount:2000000, finalId:2, reference:'COE-FIN01'};
}

function finPermissionPage() {
  if (!finCan('admin')) return denied();
  const rows = [['OP-005','revenue_commission'], ['OP-002','revenue_commission'], ['OP-001','学校佣金试点管理员']]
    .map(([id,name]) => {
      const target = opAccounts.find(account=>account.id===id && !account.deleted);
      const pilot = id === 'OP-001';
      const checked = pilot ? financialDemo.pilot : Boolean(target && opHasModule('revenue',target));
      const toggle = finButton(checked ? '移出演示授权' : '授予演示权限', () => {
        if (!finCan('admin')) throw new Error('当前账号无权更改演示授权。');
        if (pilot) {
          if (opActor().id!=='OP-001') throw new Error('学校佣金试点的维护账号当前不可用。');
          financialDemo.pilot = !financialDemo.pilot;
          opEvent('revenue_commission','revenue_pilot_changed','OP-001',financialDemo.pilot?'演示试点启用':'演示试点停用');
        } else if (target) opSetModuleGrant(target.id,'revenue',!opHasModule('revenue',target));
        render();
      });
      return [esc(target?.role || '已删除'),esc(name),badge(checked?'已授权':'未授权'),target?toggle:''];
    });
  return finHeader('演示权限', '按角色切换，再用同一条档案核对模块权限与学校试点。', link('返回收入与佣金', 'revenue'))
    + finCard('演示账号能力', finTable(['角色', '权限或试点', '当前设置', '操作'], rows));
}

function finRevenueTabs(active) {
  const entries = Object.entries(FIN_TABS).filter(([key]) =>
    finCan('desktop') || ['cases','billing','receipts','refunds','historical','direct','reconciliation'].includes(key));
  return `<nav class="fin-nav" aria-label="财务业务">${entries.map(([key, label]) =>
    `<a href="#revenue/${key}" ${active === key ? 'aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</nav>
    <label class="fin-route-picker">财务业务<select data-route-picker>${entries.map(([key,label]) =>
    `<option value="revenue/${key}" ${active === key ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>`;
}

function finRevenueHome() {
  const sections = [
    {title:'客户账务', icon:'wallet', links:['cases','billing','receipts','refunds','historical']},
    {title:'学校与机构', icon:'school', links:['direct','rules','invoices','master']},
    {title:'凭证与对账', icon:'file', links:['reconciliation','invoice-templates']},
  ];
  const summary = sections.map(section => finCard(section.title, `<div class="fin-overview-links">
    ${section.links.filter(key => finCan('desktop') || !['rules','invoices','master','invoice-templates'].includes(key))
      .map(key => `<a href="#revenue/${key}"><span class="fin-overview-icon">${ico(section.icon)}</span><strong>${esc(FIN_TABS[key])}</strong>${ico('chevron')}</a>`).join('')}
    </div>`)).join('');
  return finHeader('收入与佣金', '按学生、申请轮次和付款主体查找收费、佣金及账务凭证。', finCan('admin') ? link('演示权限','revenue/access') : '')
    + (finCan('desktop') ? '' : '<div class="info-strip">手机支持查看与筛选。财务确认和签发在桌面办理。</div>')
    + `<div class="fin-overview">${summary}</div>`;
}

function finThirdRoute(key, tab, id, sub) {
  if ((['student','admissions'].includes(key) && tab === 'D2026-FIN01') ||
      (key === 'contracts' && tab === 'new' && id === 'D2026-FIN01')) finSeedPrivateStudent();
  if (key === 'revenue') {
    if (tab === 'access') return finPermissionPage();
    if (!finCan('revenue')) return denied();
    finSeedPrivateStudent();
    if (!tab || tab === 'overview') return finRevenueHome();
    if (!FIN_TABS[tab]) return finHeader('找不到该财务分区', '', link('返回收入与佣金', 'revenue'));
    if (!finCan('desktop') && ['rules','invoices','master','invoice-templates'].includes(tab)) {
      return finRevenueTabs(tab) + finHeader(FIN_TABS[tab], '此工作区在桌面办理。', link('返回收入与佣金','revenue'));
    }
    let page;
    if (tab === 'invoice-templates' && typeof finTemplatePage === 'function') page = finTemplatePage('invoice', id, sub);
    else if (['cases','billing','receipts','refunds','historical'].includes(tab) && typeof finBillingPage === 'function') page = finBillingPage(tab, id, sub);
    else if (typeof finCommissionPage === 'function') page = finCommissionPage(tab, id, sub);
    return finRevenueTabs(tab) + (page || finHeader(FIN_TABS[tab], '此记录暂不可用。', link('返回收入与佣金','revenue')));
  }
  if (key === 'contracts' && tab !== 'intake' && typeof finContractPage === 'function') {
    return finCan('contract') ? finContractPage(tab || 'list', id, sub) : denied();
  }
  if (key === 'templates' && (!tab || tab === 'contracts') && typeof finTemplatePage === 'function') {
    return finCan('template') ? finTemplatePage('contract', id, sub) : denied();
  }
  return null;
}

function finStudentEntry(studentId, tab) {
  if (!['payments','revenue'].includes(tab) || !finCan('revenue') || !opHasModule('students') ||
      (tab === 'payments' && !opHasModule('payments'))) return null;
  const student = studentById(studentId);
  const detail = student && stuDetail(studentId);
  if (!detail) return null;
  const cycle = stuCurrentCycle(student, detail);
  if (!cycle) return null;
  const entries = link('打开本轮财务档案', 'revenue/cases/' + encodeURIComponent(student.id) + '/' + encodeURIComponent(cycle.id), 'small')
    + (aaieAdmissionCanView('offers',{student,cycle}) ? link('录取与付款', aaieAdmissionRoute({student,cycle}, 'offers'), 'small') : '');
  return finCard('账务记录', '<p>核对本轮客户收费、公司到账或原录取付款依据。</p>', entries);
}

matchMedia('(max-width: 760px)').addEventListener('change', () => {
  if (/^(revenue|contracts|templates)(\/|$)/.test(route())) {
    closeDialog();
    render();
  }
});
