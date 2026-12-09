'use strict';

const AAIE_INTAKE = { formIdentities: new Map(), contractIdentities: new Map(), contractLinks: [], review: null, expanded: '' };
const AAIE_LINK_STATUS = { Pending: '待提交', Submitted: '已提交', Expired: '已过期', Revoked: '已撤销', NotFound: '链接不存在' };
const AAIE_FORM_ERRORS = {
  authentication_required: '请先完成微信身份验证。',
  identity_mismatch: '该链接已绑定其他微信身份。',
  conflict: '草稿版本已更新，请重新载入后再递交。',
  Submitted: '该表单已经正式递交，不能重复提交。',
  Expired: '链接已过期。请联系顾问重新生成。',
  Revoked: '链接已撤销。请联系顾问。',
};

function aaieIntakeDay() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function aaieFirstIntakeLinks() {
  return stuParentLinks();
}

function aaieRecordEvent(record, label) {
  record.events ||= [];
  record.events.unshift({ label, time: new Date().toISOString() });
}

function aaieCreateParentLink({ consultant, hint, prior }) {
  if (!stuWritable() || (prior && aaieParentLinkStatus(prior) === 'Submitted')) return null;
  if (prior && !prior.revokedAt) {
    prior.revokedAt = new Date().toISOString();
    aaieRecordEvent(prior, '原链接已失效');
  }
  const record = {
    id: 'form-' + crypto.randomUUID(), consultant: prior?.consultant || consultant,
    hint: prior?.hint || hint, type: 'ordinary_new_application',
    expires: new Date(Date.now() + 7 * 86400000).toISOString(), reapplyStudent: prior?.reapplyStudent || '',
    status: 'Pending', visits: 0, revision: 0, draft: {}, events: [],
  };
  if (typeof opPublicUrl === 'function') record.publicUrl = opPublicUrl('intake',record.id);
  aaieRecordEvent(record, prior ? '重新生成链接' : '生成链接');
  aaieFirstIntakeLinks().unshift(record);
  return record;
}

function aaieParentLinkDialog() {
  if (!stuWritable()) { toast('当前角色无权生成家长表单'); return; }
  const choices = [...new Set(DEMO.students.map((student) => student.owner))].map((name) => [name, name]);
  stuDialog('生成家长表单链接', `<form id="aaie-parent-create" class="form-grid" data-aaie-form="parent-link">
    <label>申请类型${stuSelect('type', '', [['', '请选择'], ['ordinary_new_application', '普通新申请']], 'required')}</label>
    <label>负责顾问${stuSelect('consultant', '陈顾问', choices, 'required')}</label>
    <label class="wide">学生备注<input name="hint" maxlength="100" placeholder="便于员工识别链接"></label>
    </form>`, '<button class="btn primary" type="submit" form="aaie-parent-create">生成链接</button>',
  '链接有效期为 7 天。家长正式提交后，系统建立学生档案。');
}

function aaiePortalLinkDialog(record, kind = 'intake') {
  const href = '#portal/' + kind + '/' + record.id;
  stuDialog(kind === 'intake' ? '家长链接已生成' : '合同签署链接', `<div class="aaie-link-preview">
    <label>演示链接<input readonly value="${esc(location.href.split('#')[0] + href)}"></label>
    ${record.publicUrl ? '<label>公开地址样例<input readonly value="' + esc(record.publicUrl) + '"></label>' : ''}
    <small>有效期至 ${esc(stuIsoToAu(record.expires))}</small></div>`,
  `<a class="btn primary" href="${href}">打开家长端</a>`, '这个链接可在当前原型演练中打开。');
}

function aaieParentLinksPage(sub) {
  if (!stuWritable()) return denied();
  const mode = sub === 'submitted' ? 'Submitted' : (state.aaieParentStatus || '');
  const records = aaieFirstIntakeLinks().filter((row) => !mode || aaieParentLinkStatus(row) === mode);
  const rows = records.map((row) => {
    const status = aaieParentLinkStatus(row);
    const student = row.student ? studentById(row.student) : null;
    const attrs = `data-id="${esc(row.id)}"`;
    const actions = [
      status === 'Pending' ? `<a class="btn small" href="#portal/intake/${esc(row.id)}">打开家长端</a>` : '',
      status === 'Pending' ? aaieButton('撤销', 'parent-revoke', attrs, 'small') : '',
      status !== 'Submitted' ? aaieButton('重新生成', 'parent-regenerate', attrs, 'small') : '',
      aaieButton('访问历史', 'parent-history', attrs, 'small'),
    ].join('');
    return `<tr><td data-label="学生或备注"><strong>${student ? `<a href="#student/${esc(student.id)}/profile">${esc(student.name)}</a>` : esc(row.hint || '待填写')}</strong><small>${esc(student?.id || row.id)}</small></td>
      <td data-label="负责顾问">${esc(row.consultant || student?.owner || '—')}</td>
      <td data-label="表单状态">${stuBadge(AAIE_LINK_STATUS[status])}</td><td data-label="身份">${row.identity ? '已绑定' : '待绑定'}</td>
      <td data-label="有效期">${esc(stuIsoToAu(row.expires))}</td><td data-label="操作"><div class="aaie-row-actions">${actions}</div></td></tr>`;
  }).join('');
  return `<div class="aaie-first-page">${head('家长表单', '查看邀请进度和正式提交的学生档案。', aaieButton('生成家长链接', 'parent-create', '', 'primary'))}
    <section class="card aaie-table-card"><div class="aaie-table-toolbar">
      <h2>${mode === 'Submitted' ? '已提交档案' : '家长表单链接'}</h2>
      ${stuSelect('linkStatus', mode, [['', '全部状态'], ...Object.entries(AAIE_LINK_STATUS).filter(([key]) => key !== 'NotFound')], 'data-aaie-filter aria-label="链接状态"')}
    </div>
    <div class="table-wrap"><table class="aaie-link-table"><thead><tr><th>学生或备注</th><th>负责顾问</th><th>表单状态</th><th>身份</th><th>有效期</th><th>操作</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">没有符合条件的家长表单。</td></tr>'}</tbody></table></div></section></div>`;
}

function aaieButton(label, action, attrs = '', style = '') {
  return `<button type="button" class="btn ${style}" data-aaie-action="${action}" ${attrs}>${esc(label)}</button>`;
}

function aaiePortalFrame(title, detail, body) {
  return `<main id="main" tabindex="-1" class="aaie-family"><div class="aaie-family-wrap">
    <header class="aaie-family-head"><div class="aaie-family-brand"><span>A</span><div><strong>AAIE CRM</strong><small>学生与家庭服务</small></div></div>
    <a href="#parent/links">返回员工端</a></header>
    <div class="aaie-family-title"><h1>${esc(title)}</h1><p>${esc(detail)}</p></div>
    ${body}</div></main>`;
}

function aaieIdentityPanel(record, kind) {
  return `<section class="card aaie-family-card"><h2>验证家长身份</h2><p>此步骤模拟微信身份验证。首次成功验证后，链接绑定该演示身份。</p>
    <form class="form-grid" data-aaie-form="identify" data-kind="${kind}" data-id="${esc(record.id)}">
    <label>演示微信身份${stuSelect('identity', 'parent-a', [['parent-a', '演示家长 A'], ['parent-b', '演示家长 B']])}</label>
    <button class="btn primary" type="submit">模拟微信验证</button>
    <p class="wide" data-aaie-result role="status"></p></form></section>`;
}

function aaieParentIntakePortal(id) {
  const record = aaieFirstIntakeLinks().find((link) => link.id === id);
  const title = '学生信息表';
  const subtitle = '资料可分段保存。请在最后核对，再正式提交。';
  const status = aaieParentLinkStatus(record);
  if (status !== 'Pending') return aaiePortalFrame(title, subtitle, `<section class="card aaie-family-card aaie-receipt">
    <h2>${esc(AAIE_LINK_STATUS[status])}</h2><p>${esc(AAIE_FORM_ERRORS[status] || '请使用顾问发给您的学生信息表链接。')}</p>
    ${status === 'Submitted' && record.student ? `<strong>学生号 ${esc(record.student)}</strong>` : ''}</section>`);
  if (aaieParentLinkError(record, AAIE_INTAKE.formIdentities.get(id))) {
    return aaiePortalFrame(title, subtitle, aaieIdentityPanel(record, 'intake'));
  }
  const groups = STU_PROFILE_ORDER.map((key) => {
    const [section, label, fields] = stuSectionDef(key);
    const selected = record.section || 'basic';
    return `<details class="aaie-family-section" id="aaie-family-${esc(key)}" ${section === selected ? 'open' : ''}>
      <summary>${esc(label)}</summary><div class="form-grid">${fields.map((field) => stuFormField(field, record.draft || {})).join('')}</div></details>`;
  }).join('');
  return aaiePortalFrame(title, subtitle, `<div class="aaie-family-layout">
    <nav aria-label="资料分区" class="aaie-family-nav">${STU_PROFILE_ORDER.map((key) =>
      aaieButton(stuSectionDef(key)[1], 'open-section', `data-section="${esc(key)}"`, 'small')).join('')}</nav>
    <form id="aaie-intake-form" class="aaie-family-form" data-aaie-form="parent-submit" data-id="${esc(id)}" data-revision="${record.revision}" novalidate>
      <div class="aaie-draft-status" data-aaie-draft>草稿版本 ${record.revision}${record.lastSaved ? ' · 已保存' : ' · 尚未保存'}
      ${aaieButton('切换演示身份', 'forget-identity', `data-id="${esc(id)}" data-kind="intake"`, 'small')}</div>
      ${groups}
      <section class="card aaie-family-card"><h2>核对并提交</h2>
        <label class="stu-option"><input name="declaration" type="checkbox" value="yes"> 我确认提供的信息真实完整。</label>
        <p data-aaie-result role="status" aria-live="polite"></p>
        <div class="aaie-form-actions">${aaieButton('保存草稿', 'save-draft', '', '')}<button class="btn primary" type="submit">正式提交</button></div>
      </section></form></div>`);
}

function aaieSetFormResult(form, message) {
  const result = form.querySelector('[data-aaie-result]');
  if (result) result.textContent = message;
}

function aaieSaveParentDraft(form, record) {
  const identity = AAIE_INTAKE.formIdentities.get(record?.id);
  const error = aaieParentLinkError(record, identity, Number(form.dataset.revision));
  if (error) { aaieSetFormResult(form, AAIE_FORM_ERRORS[error]); return false; }
  clearTimeout(AAIE_INTAKE.draftTimer);
  record.draft = stuReadStudentForm(new FormData(form));
  // Demo account password values are transient, matching the production profile's separate secret storage.
  delete record.draft.account_password;
  record.revision += 1;
  record.lastSaved = new Date().toISOString();
  form.dataset.revision = String(record.revision);
  form.querySelector('[data-aaie-draft]').firstChild.textContent = '草稿版本 ' + record.revision + ' · 已保存 ';
  aaieRecordEvent(record, '保存草稿');
  aaieSetFormResult(form, '草稿已保存。');
  return true;
}

function aaieSubmitParent(form, record) {
  const declaration = new FormData(form).get('declaration') === 'yes';
  if (!aaieSaveParentDraft(form, record)) return;
  const missing = stuMissingStudentFields(record.draft);
  if (missing.length || !declaration) {
    for (const field of form.querySelectorAll('[aria-invalid="true"]')) field.removeAttribute('aria-invalid');
    for (const [key, meta] of Object.entries(STU_FIELD_MAP)) {
      if (!missing.includes(meta.label)) continue;
      for (const field of form.querySelectorAll(`[name="${key}"]`)) {
        field.setAttribute('aria-invalid', 'true');
        if (field.closest('details')) field.closest('details').open = true;
      }
    }
    aaieSetFormResult(form, missing.length ? '请完善：' + missing.join('、') : '请先勾选资料真实完整声明。');
    return;
  }
  const existing = record.reapplyStudent && studentById(record.reapplyStudent);
  const detail = existing && stuDetail(existing.id);
  const cycle = detail && stuCurrentCycle(existing, detail);
  if (record.reapplyStudent && (!cycle || cycle.status !== 'active' || cycle.type !== 'initial' || cycle.parentLink !== record.id)) {
    aaieSetFormResult(form, '申请状态已变化，请重新打开链接。');
    return;
  }
  const student = existing || stuCreateStudentData(record.draft, { source: 'parent', parentToken: record.id, owner: record.consultant });
  if (existing) {
    detail.profile = stuProfileSections(record.draft);
    detail.parent_form_submitted = true;
    detail.initialIntake = { source: 'parent', parentToken: record.id, cycleId: cycle.id };
    existing.parent_form = 'Submitted';
    existing.grade = record.draft.applying_year_level || existing.grade;
    existing.intake = stuIntakeLabel(record.draft);
    existing.updated = aaieIntakeDay();
    stuCycleHistory(detail, '家长表单重新提交', '', existing.id);
  }
  record.student = student.id;
  record.cycleId = stuCurrentCycle(student,stuDetail(student.id))?.id;
  record.submittedAt = new Date().toISOString();
  record.status = 'Submitted';
  record.draft = {};
  aaieRecordEvent(record, '正式提交');
  render();
  window.scrollTo(0, 0);
}

function aaieIntakeContractsPage() {
  if (!stuCanWriteAction('contract-new')) return denied();
  const records = DEMO.students.flatMap((student) => {
    const detail = stuDetail(student.id);
    return detail.initialIntake ? detail.contracts.map((contract) => ({ student, contract })) : [];
  });
  const rows = records.map(({ student, contract }) => `<a class="aaie-queue-row" href="#student/${esc(student.id)}/contracts">
    <div><strong>${esc(student.name)} · ${esc(STU_CONTRACT_TYPES[contract.contract_type] || contract.contract_type)}</strong>
    <small>${esc(student.id)} · ${esc(contract.id)}</small></div>
    ${stuBadge(STU_CONTRACT_STATUS[contract.status] || contract.status)}</a>`).join('');
  return `<div class="aaie-first-page">${head('首次申请合同', '查看合同签署状态并进入对应学生档案。', link('合同总览', 'contracts/list'))}
    <section class="card aaie-queue"><div class="card-head"><h2>办理记录</h2></div>
    ${rows || '<p class="aaie-empty">尚未建立首次申请合同。</p>'}</section></div>`;
}

function aaieContractLinkStatus(link) {
  if (!link) return 'NotFound';
  if (['Voided', 'Deleted', 'Revoked', 'Superseded'].includes(link.contract.status) || link.revokedAt) return 'Revoked';
  if (link.signedAt) return 'Submitted';
  return aaieParentLinkStatus(link);
}

function aaieContractLinkCreate(student, detail, contract, regenerate = false) {
  if (typeof studentCaseContractEditable==='function' && !studentCaseContractEditable(student,detail,contract)) return null;
  if (typeof studentTransferIntakeIsManaged==='function' && studentTransferIntakeIsManaged(contract)) {
    studentTransferIntakeRequireSignable(student,detail,contract);
  }
  const active = AAIE_INTAKE.contractLinks.find((row) => row.id === contract.signingLink);
  if (aaieContractLinkStatus(active) === 'Pending' && !regenerate) return active;
  if (active && !active.signedAt && !active.revokedAt) {
    active.revokedAt = new Date().toISOString();
    active.linkDisposition = 'superseded';
    aaieRecordEvent(active, '原链接已被新链接替代');
  }
  const record = {
    id: 'sign-' + crypto.randomUUID(), student: student.id, contract, cycleId: contract.cycleId,
    status: 'Pending', expires: new Date(Date.now() + 7 * 86400000).toISOString(), events: [],
  };
  if (typeof opPublicUrl === 'function') record.publicUrl = opPublicUrl('sign',record.id);
  AAIE_INTAKE.contractLinks.unshift(record);
  contract.signingLink = record.id;
  contract.hadSigningLink = true;
  if (['Draft', 'Active', 'Sent'].includes(contract.status)) contract.status = 'Sent';
  aaieRecordEvent(record, '生成签署链接');
  if (typeof finContractNote === 'function') finContractNote(detail, contract, '生成合同签署链接', '', record.id);
  else stuCycleHistory(detail, '生成合同签署链接', '', contract.id);
  return record;
}

function aaieRevokeContractLink(student, detail, contract, disposition = 'revoked') {
  const record = AAIE_INTAKE.contractLinks.find((row) => row.id === contract.signingLink && row.student === student.id);
  if (aaieContractLinkStatus(record) !== 'Pending') return false;
  record.revokedAt = new Date().toISOString();
  record.linkDisposition = disposition;
  aaieRecordEvent(record, disposition === 'superseded' ? '原链接已被修订替代' : '员工撤销签署链接');
  delete contract.signingLink;
  if (typeof finContractNote === 'function') finContractNote(detail, contract, '撤销合同签署链接', '有效', record.id);
  else stuCycleHistory(detail, '撤销合同签署链接', '有效', '已撤销');
  return true;
}

function aaieContractAction(action, student, detail, contract) {
  if (action === 'contract-link') {
    if (['Draft', 'Active', 'Sent', 'Expired', 'Cancelled'].includes(contract.status)) {
      if (contract.contract_type === 'TransferApplicationContract' && !contract.transferSourceVerified
        && typeof finContractPage === 'function') { toast('请先核对转学合同来源与费用。'); return true; }
      try {
        const record = aaieContractLinkCreate(student,detail,contract,Boolean(contract.signingLink));
        if (!record) throw new Error('所属申请已终止或合同不可办理。');
        render();
        aaiePortalLinkDialog(record,'sign');
      } catch (error) { toast(error.message); }
    }
    return true;
  }
  if (action === 'contract-link-revoke') {
    if (!aaieRevokeContractLink(student, detail, contract)) { toast('当前链接不可撤销。'); return true; }
    stuClose('签署链接已撤销');
    return true;
  }
  if (action === 'contract-execute') {
    if (contract.status !== 'ParentSigned') return true;
    if (typeof finArchiveStaffContract === 'function') {
      try { finArchiveStaffContract(student, detail, contract, 'success'); } catch (error) { toast(error.message); return true; }
    } else aaieArchiveContract(student, detail, contract);
    stuClose('合同已双方签署并归档（演示）');
    return true;
  }
  return false;
}

function aaieArchiveContract(student, detail, contract) {
  if (contract.archiveStatus === 'archived' && contract.status === 'FullyExecuted') return;
  if (typeof studentTransferIntakeIsManaged==='function' && studentTransferIntakeIsManaged(contract)) {
    studentTransferIntakeRequireSignable(student,detail,contract);
  }
  const previous = contract.status;
  contract.archiveStatus = 'archived';
  contract.status = 'FullyExecuted';
  contract.finalDocument = contract.id + '-final.pdf';
  contract.fullyExecutedAt = aaieIntakeDay();
  contract.completedAt = contract.fullyExecutedAt;
  if (contract.signedSource !== 'manual') {
    contract.signedFile = contract.id + '-parent-signed.pdf';
    contract.confirmationDocument = contract.id + '-signature-confirmation.pdf';
  }
  if (contract.contract_type === 'TransferApplicationContract') contract.transferFinalVerified = Boolean(contract.transferSourceVerified);
  student.updated = aaieIntakeDay();
  if (typeof finContractNote === 'function') finContractNote(detail, contract, '双方签署版归档', previous, 'FullyExecuted');
  else stuCycleHistory(detail, '双方签署版归档', previous, 'FullyExecuted');
  if (typeof finSyncContract === 'function') finSyncContract(student, detail, contract);
}

function aaieContractPortal(id) {
  const record = AAIE_INTAKE.contractLinks.find((link) => link.id === id);
  const title = '服务合同签署';
  const subtitle = '请核对学生、服务范围和合同费用，再确认签名。';
  const status = aaieContractLinkStatus(record);
  if (status === 'Submitted' && AAIE_INTAKE.contractIdentities.get(id) !== record?.identity) {
    return aaiePortalFrame(title, subtitle, aaieIdentityPanel(record, 'sign'));
  }
  if (status !== 'Pending') {
    const contract = record?.contract;
    return aaiePortalFrame(title, subtitle, `<section class="card aaie-family-card aaie-receipt">
      <h2>${status === 'Submitted' ? '合同已签署' : esc(AAIE_LINK_STATUS[status])}</h2>
      <p>${status === 'Submitted' ? (contract.archiveStatus === 'archived' ? '双方签署版已归档。' : '家长签署已保存，等待归档。') :
      esc(AAIE_FORM_ERRORS[status] || '请使用顾问发来的签署链接。')}</p>
      ${status === 'Submitted' && contract.archiveStatus === 'archived' && contract.finalDocument
        ? '<h3>双方签署最终版</h3><p>' + esc(contract.finalDocument) + '</p>'
          + (typeof finContractDownloadLink === 'function' ? finContractDownloadLink(record) : '') : ''}
      </section>`);
  }
  if (!record.identity || AAIE_INTAKE.contractIdentities.get(id) !== record.identity) {
    return aaiePortalFrame(title, subtitle, aaieIdentityPanel(record, 'sign'));
  }
  const { contract } = record;
  const student = studentById(record.student);
  const service = contract.service_scopes.map((scope) => STU_SERVICE_SCOPES.find(([key]) => key === scope)?.[1] || scope);
  return aaiePortalFrame(title, subtitle, `<section class="card aaie-family-card aaie-contract-sheet">
    <h2>${esc(STU_CONTRACT_TYPES[contract.contract_type] || contract.contract_type)}</h2>
    ${facts([['学生', student?.name], ['学生号', record.student], ['版本', contract.version],
      ['服务费', (contract.currency || 'AUD') + ' ' + contract.fee], ['减免', contract.discount],
      ['付款方式', contract.payment_method]])}
    <h3>服务范围</h3><ul>${service.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    ${contract.templateSnapshot ? '<h3>合同及退款条款</h3><p>' + esc(contract.templateSnapshot.clause)
      + '</p><p>' + esc(contract.templateSnapshot.refund) + '</p>' : ''}</section>
    <section class="card aaie-family-card"><h2>确认签署</h2>
      <form class="aaie-sign-form" data-aaie-form="contract-submit" data-id="${esc(id)}" novalidate>
        <label>电子签名示意<canvas class="aaie-signature" width="560" height="140" aria-label="签名区"></canvas></label>
        ${aaieButton('清除签名', 'clear-signature', '', 'small')}
        <label class="stu-option"><input type="checkbox" name="declaration" value="yes"> 我已阅读并确认以上合同内容，同意以本人电子签名方式完成确认。</label>
        <label>归档服务演示结果${stuSelect('archive', 'success', [['success', '归档成功'], ['failed', '归档失败']])}</label>
        <p data-aaie-result role="status" aria-live="polite"></p><button class="btn primary" type="submit">提交签名</button>
      </form></section>`);
}

function aaieSubmitSignature(form, record) {
  if (aaieContractLinkStatus(record) !== 'Pending') { aaieSetFormResult(form, '链接已失效或已经完成签署。'); return; }
  if (!record.identity || AAIE_INTAKE.contractIdentities.get(record.id) !== record.identity) {
    aaieSetFormResult(form, '请先完成微信身份验证。'); return;
  }
  const fields = new FormData(form);
  if (fields.get('declaration') !== 'yes') { aaieSetFormResult(form, '请先勾选确认声明。'); return; }
  if (form.querySelector('canvas').dataset.signed !== 'true') { aaieSetFormResult(form, '请在签名区签名。'); return; }
  const student = studentById(record.student);
  const detail = student && stuDetail(student.id);
  if (!detail || !detail.contracts.includes(record.contract)) {
    aaieSetFormResult(form, '合同已经变化，请联系顾问。'); return;
  }
  const contract = record.contract;
  try {
    if (typeof studentCaseContractEditable==='function' && !studentCaseContractEditable(student,detail,contract)) {
      throw new Error('所属申请已终止，合同签署不可办理。');
    }
    if (typeof studentTransferIntakeIsManaged==='function' && studentTransferIntakeIsManaged(contract)) {
      studentTransferIntakeRequireSignable(student,detail,contract);
    }
  } catch (error) { aaieSetFormResult(form,error.message); return; }
  const stamp = new Date().toISOString();
  record.signedAt = stamp;
  contract.signed_at = stamp;
  contract.signedFile = contract.id + '-parent-signature.png';
  contract.signatureImage = contract.signedFile;
  contract.signedSource = 'online';
  contract.status = 'ParentSigned';
  if (typeof finContractNote === 'function') finContractNote(detail, contract, '家长签署已保存', '', 'ParentSigned', '家长（模拟）');
  else stuCycleHistory(detail, '家长签署已保存', '', 'ParentSigned');
  if (fields.get('archive') === 'success') aaieArchiveContract(student, detail, contract);
  else contract.archiveStatus = 'failed';
  aaieRecordEvent(record, '签名已提交');
  render();
  window.scrollTo(0, 0);
}

function aaieStageForStudent(s, detail) {
  const intake = detail.initialIntake;
  const cycle = stuCycles(s, detail).at(-1);
  if (!cycle || cycle.status !== 'active' || cycle.type !== 'initial') return null;
  const form = aaieFirstIntakeLinks().find((link) => link.id === intake.parentToken);
  const currentContracts = detail.contracts.filter((item) => item.cycleId === cycle.id &&
    !['Deleted', 'Voided', 'Superseded', 'Revoked'].includes(item.status));
  const executionComplete = (item) => item.status === 'FullyExecuted'
    && (item.signedSource !== 'online' || item.archiveStatus === 'archived');
  const contract = currentContracts.find(executionComplete) || currentContracts[0];
  let contractState = null;
  if (contract) {
    const link = AAIE_INTAKE.contractLinks.find((item) => item.id === contract.signingLink);
    if (contract.signed_at || ['ParentSigned', 'FullyExecuted'].includes(contract.status)) contractState = 'signed';
    else if (aaieContractLinkStatus(link) === 'Pending') contractState = 'live';
    else if (contract.hadSigningLink || ['Sent', 'Expired', 'Revoked'].includes(contract.status)) contractState = 'inactive_link';
    else contractState = contract.status === 'Active' ? 'ready' : 'draft';
  }
  const contractRequired = s.type !== '高等教育' && cycle.decision?.value !== 'optional';
  const plan = detail.plans.find((record) => record.is_current);
  if (typeof finContractPage === 'function' && contractRequired && !plan && contract
    && contractState === 'signed' && !executionComplete(contract)) return 'contract_execution_pending';
  return aaieInitialStage({
    form_live: aaieParentLinkStatus(form) === 'Pending', form_submitted: detail.parent_form_submitted,
    contract: contractRequired ? contractState : 'not_required', contract_required: contractRequired,
    preparing: !!plan && plan.status === 'confirmed',
  })?.[0] || null;
}

async function aaiePrepareApplicationFiles(files) {
  const prepared = [];
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      prepared.push({name:file.name,size:file.size,original:file});
      continue;
    }
    const invalid = () => new Error('无法读取 ZIP 附件。');
    const zip = await stuReadZipDirectory(file,invalid);
    const {entries} = zip;
    const members = [...entries].filter(([name]) => !name.endsWith('/') && !name.startsWith('__MACOSX/'));
    if (members.length > 100) throw new Error('ZIP 文件超过 100 份。');
    if (members.reduce((total, [, member]) => total + member.size, 0) > 200 * 1024 * 1024) {
      throw new Error('ZIP 解压大小超过 200 MB。');
    }
    for (const [name, member] of members) {
      if (/^(?:[a-z]:|[/\\])/i.test(name) || name.split(/[/\\]/).includes('..')) throw new Error('ZIP 包含无效的文件路径。');
      const filename = name.split('/').at(-1);
      if (filename && !filename.startsWith('._')) {
        const bytes = await stuZipMemberBytes(zip,member,200*1024*1024,invalid);
        const type = /\.pdf$/i.test(filename) ? 'application/pdf' : 'application/octet-stream';
        const original = new File([bytes],filename,{type});
        prepared.push({name:filename,size:original.size,original,archiveMember:name});
      }
    }
  }
  if (!prepared.length) throw new Error('请选择文件。');
  return prepared;
}

function aaieUploadDialog(s, type) {
  stuDialog('选择申请材料', `<form id="aaie-upload" class="form-grid" data-aaie-form="upload" data-id="${esc(s.id)}">
    <label class="wide">本地文件<input type="file" name="files" multiple required></label>
    <label class="wide">建议材料类型${stuSelect('type', type || 'StudentPassport', STU_MATERIALS)}</label>
    <p class="wide" data-aaie-result role="status"></p></form>`, '<button class="btn primary" type="submit" form="aaie-upload">进入上传审核</button>',
  '确认文件类型后才归入学生材料。支持 ZIP。附件和展开后的 ZIP 成员保存在当前演示会话。');
}

function aaieMaterialReviewDialog(student, files, type) {
  AAIE_INTAKE.review = {student:student.id,cycleId:stuCurrentCycle(student,stuDetail(student.id))?.id,files};
  const rows = files.map((file, index) => `<div class="aaie-review-row"><strong>${esc(file.name)}</strong>
    <label>确认材料类型${stuSelect('type_' + index, type, STU_MATERIALS)}</label></div>`).join('');
  stuDialog('审核上传文件', `<form id="aaie-review" data-aaie-form="material-review" data-id="${esc(student.id)}">
    ${rows}<p data-aaie-result role="status"></p></form>`, '<button class="btn primary" type="submit" form="aaie-review">确认并归入材料</button>',
  '取消后文件不会进入学生档案。');
}

function aaieReviewMaterials(student, files, data) {
  const detail = stuDetail(student.id);
  const cycle = stuCurrentCycle(student,detail);
  if (!cycle || cycle.status!=='active' || String(AAIE_INTAKE.review?.cycleId)!==String(cycle.id)) return false;
  const stamp = Date.now();
  const records = files.map((file, index) => ({
    id: 'MAT-' + student.id + '-' + stamp + '-' + index,
    type: String(data.get('type_' + index)), name: file.name, size: file.size,
    cycleId:cycle.id,original:file.original,archiveMember:file.archiveMember,
    version: 'v1', uploaded_at: aaieIntakeDay(), status: '已确认', active: true,
  }));
  if (records.some((record) => !STU_MATERIALS.some(([type]) => type === record.type))) return false;
  detail.documents.unshift(...records);
  records.forEach((record) => stuCycleHistory(detail, '材料入档', '', record.name));
  detail.alerts = stuBuildAlerts(student, detail);
  student.alerts = detail.alerts;
  return true;
}

function aaieCompleteMaterials(s, detail) {
  const result = aaieMaterialCompletion(stuCurrentCycle(s, detail), detail.parent_form_submitted, s.grade,
    detail.documents, detail.materials_checked);
  if (!result.initial) { toast('当前没有可审核的首次申请周期。'); return; }
  if (!result.parentSubmitted) { toast('家长在线表单尚未提交。'); return; }
  if (result.missing.length) {
    toast('缺少：' + result.missing.map((type) => STU_MATERIALS.find(([value]) => value === type)?.[1] || type).join('、'));
    return;
  }
  if (!result.canComplete) return;
  detail.materials_checked = true;
  detail.materials_checked_at = new Date().toISOString();
  detail.materials_checker_name = state.role;
  detail.alerts = stuBuildAlerts(s, detail);
  s.alerts = detail.alerts;
  stuCycleHistory(detail, '材料审核完成', '待审核', '已完成');
  stuClose('材料审核已完成');
}

function aaieDashboard() {
  const stages = [
    ['01_parent_form', '等待家长填写表单'],
    ['02_contract_creation', '等待建立合同'],
    ['contract_preparation', '合同准备签署'],
    ['03_contract_signature', '等待家长签合同'],
    ['contract_execution_pending', '等待 AAIE 完成签章／归档'],
    ['contract_link_inactive', '签署链接已失效'],
    ['waiting_school_plan', '等待制作学校方案'],
  ];
  const counts = new Map(stages.map(([key]) => [key, 0]));
  for (const student of DEMO.students) {
    const stage = stuWorkbenchStage(student);
    if (counts.has(stage)) counts.set(stage, counts.get(stage) + 1);
  }
  const intakeLinks = aaieFirstIntakeLinks().filter((row) => ['ordinary_new_application', '学生资料'].includes(row.type));
  const latest = intakeLinks.slice(0, 4).map((row) => {
    const status = aaieParentLinkStatus(row);
    const student = row.student && studentById(row.student);
    const href = student ? '#student/' + student.id + '/profile' : '#parent/links';
    return `<a class="aaie-queue-row" href="${esc(href)}"><div><strong>${esc(student?.name || row.hint || '家长表单')}</strong>
      <small>${esc(row.consultant || '—')}${student ? ' · ' + esc(student.id) : ''}</small></div>${stuBadge(AAIE_LINK_STATUS[status])}</a>`;
  }).join('');
  return `<div class="aaie-first-page aaie-dashboard">
    <header class="aaie-workbench-hero"><div><p class="aaie-date">${esc(stuIsoToAu(aaieIntakeDay()))} · 墨尔本</p>
      <h1>工作台</h1><p>跟进首次申请，从家长填表到材料审核。</p></div>
      <div class="aaie-hero-actions">${stuWritable() ? aaieButton('生成家长链接', 'parent-create', '', 'primary')
        + stuBtn('新建学生', 'new-student') : ''}${typeof aaieAdmissionCanView === 'function' && aaieAdmissionCanView() ? link('录取与入学', 'admissions') : ''}${link('业务总览', 'dashboard/overview')}</div></header>
    <section class="card aaie-stage-panel"><div class="card-head"><div><h2>首次申请阶段</h2><p>点击阶段进入对应的学生列表。</p></div>
      ${stuCanWriteAction('contract-new') ? link('首次申请合同', 'contracts/intake', 'small') : ''}</div>
      <div class="aaie-stage-grid">${stages.map(([key, label]) => `<button type="button" data-aaie-action="stage-open" data-stage="${key}">
        <span>${esc(label)}</span><strong>${counts.get(key)}</strong></button>`).join('')}</div>
    </section>
    <div class="aaie-workbench-grid">
      <section class="card aaie-queue"><div class="card-head"><h2>最近家长表单</h2>${stuWritable() ? link('全部表单', 'parent/links', 'small') : ''}</div>
        ${stuWritable() ? latest || '<p class="aaie-empty">暂无新生成的家长表单。</p>' : '<p class="aaie-empty">当前演示角色无权管理家长表单。</p>'}</section>
      <section class="card aaie-queue"><div class="card-head"><h2>待办与提醒</h2>${moduleAllowed('reminders') ? link('查看提醒', 'reminders', 'small') : ''}</div>
        ${moduleAllowed('reminders') ? tasksHTML(false) : '<p class="aaie-empty">当前演示角色无权查看提醒。</p>'}</section>
    </div>
  </div>`;
}

function aaieMobileNavigation(active) {
  const links = [
    ['dashboard', '首页', 'grid', 'dashboard'], ['students', '学生', 'users', 'students'],
    ['', '新增', 'plus', ''], ['schools', '学校', 'school', 'schools/list'],
    ['visa', '签证', 'passport', 'visa/cases'],
  ];
  return `<nav class="aaie-mobile-nav" aria-label="手机底部导航">${links.map(([key, label, icon, href]) => key ?
    `<a href="#${href}" class="${active === key || (active === 'student' && key === 'students') ? 'is-active' : ''}"
    ${moduleAllowed(key) ? '' : 'aria-disabled="true" tabindex="-1"'}>${ico(icon)}<span>${label}</span></a>` :
    `<button type="button" class="aaie-mobile-add" data-aaie-action="quick-add">${ico(icon)}<span>${label}</span></button>`).join('')}</nav>`;
}

function aaieMobileQuickAdd() {
  const view = state.role;
  const options = moduleAllowed('content')
    ? link('上传文件', 'content/create') + link('视频链接', 'content/extract')
    : view === '顾问' ? aaieButton('新建家长表单', 'parent-create') + link('搜索学生', 'students')
      + (moduleAllowed('plans') ? link('制作学校方案', 'plans/list') : '') : '';
  stuDialog('快速操作', options || '<p>当前演示账户没有可用的快速操作。</p>', '', '快捷入口按演示账户和权限显示。');
}

function aaieRecordById(kind, id) {
  return (kind === 'sign' ? AAIE_INTAKE.contractLinks : aaieFirstIntakeLinks()).find((row) => row.id === id);
}

function aaieOpenFamilySection(key) {
  const section = document.getElementById('aaie-family-' + key);
  if (!section) return;
  section.open = true;
  section.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

document.addEventListener('click', (event) => {
  const element = event.target.closest('[data-aaie-action]');
  if (!element) return;
  event.preventDefault();
  const { aaieAction, id, kind, stage, section } = element.dataset;
  const record = aaieRecordById(kind, id);
  switch (aaieAction) {
    case 'parent-create': aaieParentLinkDialog(); break;
    case 'parent-revoke':
      if (!stuWritable() || aaieParentLinkStatus(record) !== 'Pending') return;
      stuDialog('撤销家长表单链接', '<p>撤销后，家长无法继续保存或正式提交此链接。</p>',
        aaieButton('确认撤销', 'confirm-parent-revoke', `data-id="${esc(id)}"`, 'danger'));
      break;
    case 'confirm-parent-revoke':
      if (!stuWritable() || aaieParentLinkStatus(record) !== 'Pending') return;
      record.revokedAt = new Date().toISOString();
      aaieRecordEvent(record, '撤销链接');
      stuClose('链接已撤销');
      break;
    case 'parent-regenerate': {
      if (!record || !stuWritable()) return;
      const newLink = aaieCreateParentLink({ prior: record });
      if (!newLink) { toast('已提交的链接不能重新生成'); return; }
      render();
      aaiePortalLinkDialog(newLink);
      break;
    }
    case 'parent-history':
      if (!record || !stuWritable()) return;
      stuDialog('访问历史', (record.events || []).map((item) =>
        `<div class="aaie-queue-row"><strong>${esc(item.label)}</strong><time>${esc(stuIsoToAu(item.time))}</time></div>`).join('')
        || '<p>暂无记录。</p>');
      break;
    case 'save-draft': {
      const form = element.closest('form');
      aaieSaveParentDraft(form, aaieRecordById('intake', form.dataset.id));
      break;
    }
    case 'forget-identity':
      (kind === 'sign' ? AAIE_INTAKE.contractIdentities : AAIE_INTAKE.formIdentities).delete(id);
      render();
      break;
    case 'open-section': aaieOpenFamilySection(section); break;
    case 'clear-signature': {
      const canvas = element.closest('form').querySelector('canvas');
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      delete canvas.dataset.signed;
      break;
    }
    case 'stage-open':
      if (!moduleAllowed('students')) { toast('当前演示角色无权查看学生管理'); return; }
      state.stuFilters = { ...STU_FILTER_DEFAULTS, stage };
      stuSelected().clear();
      state.stuPage = 1;
      location.hash = 'students';
      break;
    case 'quick-add': aaieMobileQuickAdd(); break;
  }
});

document.addEventListener('input', (event) => {
  const form = event.target.closest('#aaie-intake-form');
  if (!form || event.target.name === 'declaration') return;
  event.target.removeAttribute('aria-invalid');
  clearTimeout(AAIE_INTAKE.draftTimer);
  AAIE_INTAKE.draftTimer = setTimeout(() => {
    if (form.isConnected) aaieSaveParentDraft(form, aaieRecordById('intake', form.dataset.id));
  }, 900);
});

document.addEventListener('change', (event) => {
  if (!event.target.matches('[data-aaie-filter]')) return;
  state.aaieParentStatus = event.target.value;
  if (route() === 'parent/submitted') location.hash = 'parent/links';
  else render();
});

document.addEventListener('submit', (event) => {
  const form = event.target.closest('form[data-aaie-form]');
  if (!form) return;
  event.preventDefault();
  const data = new FormData(form);
  const { aaieForm, id, kind } = form.dataset;
  switch (aaieForm) {
    case 'parent-link': {
      if (data.get('type') !== 'ordinary_new_application') return;
      const record = aaieCreateParentLink({ consultant: String(data.get('consultant') || '陈顾问'), hint: String(data.get('hint') || '') });
      if (record) {
        audit('生成家长链接 ' + record.id);
        render();
        aaiePortalLinkDialog(record);
      }
      break;
    }
    case 'identify': {
      const record = aaieRecordById(kind, id);
      if (!record) return;
      const status = kind === 'sign' ? aaieContractLinkStatus(record) : aaieParentLinkStatus(record);
      if (status !== 'Pending' && !(kind === 'sign' && status === 'Submitted')) return;
      const identity = String(data.get('identity'));
      if (!['parent-a', 'parent-b'].includes(identity)) return;
      if (record.identity && record.identity !== identity) {
        aaieSetFormResult(form, AAIE_FORM_ERRORS.identity_mismatch);
        return;
      }
      record.identity = identity;
      (kind === 'sign' ? AAIE_INTAKE.contractIdentities : AAIE_INTAKE.formIdentities).set(id, identity);
      aaieRecordEvent(record, '演示微信身份验证通过');
      render();
      break;
    }
    case 'parent-submit': aaieSubmitParent(form, aaieRecordById('intake', id)); break;
    case 'contract-submit': aaieSubmitSignature(form, aaieRecordById('sign', id)); break;
    case 'upload': {
      if (!stuWritable()) return;
      const student = studentById(id);
      const files = data.getAll('files').filter((file) => file.name);
      if (!student || !files.length) return;
      aaieSetFormResult(form, '正在读取材料清单。');
      aaiePrepareApplicationFiles(files).then((prepared) => {
        if (form.isConnected && document.querySelector('#dialog').open && stuWritable()) aaieMaterialReviewDialog(student, prepared, String(data.get('type')));
      }).catch((error) => aaieSetFormResult(form, error.message));
      break;
    }
    case 'material-review': {
      if (!stuWritable()) return;
      const review = AAIE_INTAKE.review;
      const student = studentById(id);
      if (!review || review.student !== id || !student) return;
      if (!aaieReviewMaterials(student, review.files, data)) { aaieSetFormResult(form, '请选择有效的材料分类。'); return; }
      AAIE_INTAKE.review = null;
      stuClose('文件已确认并归入申请材料');
      break;
    }
  }
});

function aaieSignaturePoint(event, canvas) {
  const bounds = canvas.getBoundingClientRect();
  return [(event.clientX - bounds.left) * canvas.width / bounds.width,
    (event.clientY - bounds.top) * canvas.height / bounds.height];
}

document.addEventListener('pointerdown', (event) => {
  if (!event.target.matches('canvas.aaie-signature')) return;
  const canvas = event.target;
  canvas.dataset.drawing = String(event.pointerId);
  if (canvas.hasPointerCapture(event.pointerId) || event.isTrusted) canvas.setPointerCapture(event.pointerId);
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#2c204b';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(...aaieSignaturePoint(event, canvas));
});

document.addEventListener('pointermove', (event) => {
  const canvas = event.target;
  if (!canvas.matches('canvas.aaie-signature') || canvas.dataset.drawing !== String(event.pointerId)) return;
  const ctx = canvas.getContext('2d');
  ctx.lineTo(...aaieSignaturePoint(event, canvas));
  ctx.stroke();
  canvas.dataset.signed = 'true';
});

for (const type of ['pointerup', 'pointercancel']) {
  document.addEventListener(type, (event) => {
    if (event.target.matches('canvas.aaie-signature')) delete event.target.dataset.drawing;
  });
}
