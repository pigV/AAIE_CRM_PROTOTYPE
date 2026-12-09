'use strict';

const FIN_CONTRACT_TYPES = ['NewInternationalStudentContract', 'TransferApplicationContract', 'LocalStudentApplicationContract'];
const FIN_CONTRACT_STATUSES = ['Draft', 'Active', 'Sent', 'ParentSigned', 'FullyExecuted', 'Cancelled', 'Revoked', 'Expired'];
const FIN_CONTRACT_INACTIVE = ['Deleted', 'Voided', 'Revoked', 'Superseded'];
const FIN_INVOICE_BLOCKS = [
  ['issuer', '开票主体'], ['invoice', '发票信息'], ['bill_to', '付款主体'],
  ['items', '佣金明细'], ['totals', '合计'], ['payment', '付款信息'], ['footer', '页脚'],
];
const FIN_CONTRACT_TEMPLATES = Object.fromEntries(FIN_CONTRACT_TYPES.map((type, i) => [type, {
  published: type + '-V1',
  versions: [{
    id: type + '-V1', version: 1, revision: 1, status: 'Published', name: '留学服务协议', type,
    clause: '双方确认服务范围、应付费用、退款条款及签署声明。',
    fee: ['2400.00', '1200.00', '2400.00'][i],
    refund: '退款按已完成服务及适用规则审核。',
  }],
}]));

const FIN_INVOICE_TEMPLATES = {
  published: 'INV-BASE-V1',
  versions: [{
    id: 'INV-BASE-V1', version: 1, revision: 1, status: 'Published', name: '机构标准版',
    layout: { title: 'Tax Invoice', accent: '#412478', alignment: 'left', size: 10, spacing: 8, margin: 28,
      blocks: FIN_INVOICE_BLOCKS.map(([key, heading]) => ({ key, heading })), footer: '感谢合作' },
  }],
  profiles: {
    default: { id: 'FIN-PROFILE-V1', version: 1, approved: true, name: 'Harbour Education Services (Demo)',
      taxId: 'DEMO-ABN', address: 'Melbourne VIC', accountName: 'Harbour Education Services (Demo)',
      bank: 'Demo Bank', bsb: '000-000', account: '00000000' },
  },
  selections: {},
  history: [],
};

function finContractTemplateSnapshot(type, mode = 'published_v2') {
  if (mode === 'legacy_v6' && type !== 'TransferApplicationContract') {
    throw new Error('旧版演示生成失败。附件登记 SQL 返回 unrecognized token: "{"。展开 SQL 后另有 13 values for 12 columns，本次未登记合同。');
  }
  const library = FIN_CONTRACT_TEMPLATES[type];
  const version = library?.versions.find((row) => row.id === library.published);
  if (!version) throw new Error('该合同类型没有可用的发布模板。');
  return structuredClone(version);
}

function finPublishedInvoiceTemplate(payer = '') {
  const key = String(typeof payer === 'object' && payer ? payer.id || payer.key || payer.name || '' : payer);
  const store = FIN_INVOICE_TEMPLATES;
  const selected = store.selections[key];
  const version = store.versions.find((row) => row.id === (selected?.id || store.published));
  if (!version) return null;
  return {
    id: version.id, uid: version.id, version: version.version, versionNumber: version.version, label: version.name, payer: key,
    layout: structuredClone(version.layout), profile: structuredClone(store.profiles[key] || store.profiles.default),
    selectionRevision: selected?.revision || 0, source: selected?.id ? 'school' : 'global',
  };
}

function finOwnContract(student, detail, contract) {
  if (!student || !detail?.contracts.includes(contract) || !finCan('contract') ||
      (typeof studentCaseContractEditable==='function' && !studentCaseContractEditable(student,detail,contract))) {
    throw new Error('当前角色没有此合同的操作权限。');
  }
}

function finContractNote(detail, contract, action, before, after, actor = state.role) {
  contract.events ||= [];
  contract.events.unshift({ action, before, after, actor, time: new Date().toISOString() });
  stuCycleHistory(detail, action, before || '', after || '');
}

function finUpdateContractStatus(student, detail, contract, next) {
  finOwnContract(student, detail, contract);
  if (!FIN_CONTRACT_STATUSES.includes(next) || FIN_CONTRACT_INACTIVE.includes(contract.status)) {
    throw new Error('当前状态不能执行此更新。');
  }
  if (contract.contract_type === 'TransferApplicationContract') {
    if (['FullyExecuted','ParentSigned'].includes(next) && typeof studentTransferIntakeIsManaged==='function' &&
        studentTransferIntakeIsManaged(contract)) studentTransferIntakeRequireSignable(student,detail,contract);
    if (next === 'FullyExecuted' && !(contract.finalDocument && contract.transferFinalVerified)) {
      throw new Error('转学合同必须有经核对的双方签署最终版 PDF。');
    }
    if (next === 'ParentSigned' && !(contract.signedFile && contract.transferSignedVerified)) {
      throw new Error('转学合同必须有经核对的家长签署版 PDF。');
    }
  }
  const previous = contract.status;
  contract.status = next;
  if (next === 'ParentSigned') contract.signed_at = FIN_DATE;
  if (next === 'FullyExecuted') {
    contract.fullyExecutedAt = FIN_DATE;
    contract.completedAt = FIN_DATE;
  }
  finContractNote(detail, contract, '员工更新合同状态', previous, next);
  if (next === 'FullyExecuted' && typeof finSyncContract === 'function') finSyncContract(student, detail, contract);
}

function finVoidContract(student, detail, contract, reason, note) {
  finOwnContract(student, detail, contract);
  if (['Deleted', 'Voided'].includes(contract.status)) throw new Error('合同已经失效。');
  const previous = contract.status;
  const signed = ['ParentSigned', 'FullyExecuted'].includes(previous)
    || contract.signed_at || contract.signedFile || contract.finalDocument
    || AAIE_INTAKE.contractLinks.some((row) => row.contract === contract && row.signedAt);
  contract.status = signed ? 'Voided' : 'Deleted';
  contract.delete_reason = reason || 'other';
  contract.delete_note = note;
  for (const row of AAIE_INTAKE.contractLinks.filter((item) => item.contract === contract)) {
    row.revokedAt ||= new Date().toISOString();
    row.linkDisposition = 'revoked';
  }
  delete contract.signingLink;
  finContractNote(detail, contract, signed ? '作废合同' : '删除合同', previous, note || reason || '其他');
}

function finSaveSignedUpload(student, detail, contract, file, transferVerified) {
  finOwnContract(student, detail, contract);
  if (FIN_CONTRACT_INACTIVE.includes(contract.status)) throw new Error('合同已经失效。');
  if (!file?.name || !/\.pdf$/i.test(file.name) || !file.size) throw new Error('请选择非空的签署版 PDF。');
  if (typeof studentTransferIntakeIsManaged==='function' && studentTransferIntakeIsManaged(contract)) {
    studentTransferIntakeRequireSignable(student,detail,contract);
  }
  if (contract.contract_type === 'TransferApplicationContract' && !transferVerified) {
    throw new Error('转学合同需要先核对来源、费用及签署附件。');
  }
  const previous = contract.status;
  contract.documents ||= [];
  contract.documents.unshift({ kind: 'signed', name: file.name, file, time: new Date().toISOString() });
  contract.signedFile = file.name;
  contract.signed_at = FIN_DATE;
  contract.status = 'ParentSigned';
  contract.signedSource = 'manual';
  contract.transferSignedVerified = Boolean(transferVerified);
  finContractNote(detail, contract, '上传家长签署版', previous, file.name);
}

function finArchiveStaffContract(student, detail, contract, finish, placement = null) {
  finOwnContract(student, detail, contract);
  if (FIN_CONTRACT_INACTIVE.includes(contract.status)) throw new Error('合同已经失效。');
  const online = AAIE_INTAKE.contractLinks.some((row) => row.contract === contract && row.signedAt);
  if (contract.archiveStatus === 'archived' && online) return;
  if (!online && (!contract.signedFile || contract.status !== 'ParentSigned')) {
    throw new Error('请先上传家长签署版或完成线上签署。');
  }
  if (contract.contract_type === 'TransferApplicationContract' && (!contract.transferSourceVerified
    || (!online && !contract.transferSignedVerified))) {
    throw new Error('转学合同需核对来源及签署版费用后签章。');
  }
  if (finish !== 'success') {
    if (online) contract.archiveStatus = 'failed';
    finContractNote(detail, contract, '签章或重新归档失败', contract.status, '保留签署并可重试');
    throw new Error('签章服务暂不可用。已保存的家长签署仍可回查。');
  }
  if (placement) contract.placement = placement;
  if (!online) contract.signedSource = 'manual';
  aaieArchiveContract(student, detail, contract);
}

function finContractRecords() {
  return DEMO.students.flatMap((student) => {
    const detail = stuDetail(student.id);
    if (!detail) return [];
    const historical = stuCycles(student,detail).flatMap(cycle=>cycle.records?.contracts || []);
    const unique = new Map([...detail.contracts,...historical].map(contract=>[contract.id,contract]));
    return [...unique.values()].map(contract=>({student,detail,contract}));
  });
}

const finContractRoute = (tab, id = '', sub = '') =>
  'contracts/' + tab + [id, sub].filter(Boolean).map(encodeURIComponent).map((part) => '/' + part).join('');

function finContractGo(id, tab = 'signing') {
  location.hash = finContractRoute(tab, id);
}

function finContractName(contract) {
  return STU_CONTRACT_TYPES[contract.contract_type] || contract.contract_type;
}

function finContractStatus(contract) {
  return STU_CONTRACT_STATUS[contract.status] || contract.status;
}

function finContractAmount(contract) {
  const amount = Math.round(Number(contract.fee || 0) * 100);
  const discount = Math.round(Number(contract.discount || 0) * 100);
  return finMoney(amount - discount, contract.currency || 'AUD');
}

function finContractLinks(contract) {
  return AAIE_INTAKE.contractLinks.filter((row) => row.contract === contract);
}

function finContractNav() {
  return [
    link('合同列表', 'contracts/list', 'secondary'),
    link('签署跟进', 'contracts/signing', 'secondary'),
    link('合同历史', 'contracts/history', 'secondary'),
    link('新建家长合同', 'contracts/new', 'primary'),
  ].join('');
}

function finContractPage(tab = 'list', id = '', sub = '') {
  if (!finCan('contract')) return denied();
  if (tab === 'new') return finContractNew(id);
  if (!['list', 'signing', 'history'].includes(tab)) tab = 'list';
  if (id) {
    const entry = finContractRecords().find(({ contract }) => contract.id === id);
    if (!entry) return finHeader('合同不存在', '', link('返回合同列表', 'contracts/list'));
    return finContractDetail(entry, tab, sub);
  }
  const filters = state.finContractFilter ||= { q: '', type: '', status: '', cycle: '' };
  const filterOptions = [
    ['', '全部状态'], ['unsigned', '未签署'], ['FullyExecuted', '已完成'], ['ParentSigned', '家长已签署'], ['Voided', '已作废'],
  ];
  const records = finContractRecords().filter(({ student, contract }) => {
    if (contract.status === 'Deleted' && tab !== 'history') return false;
    if (tab === 'signing' && !['Draft', 'Active', 'Sent', 'ParentSigned'].includes(contract.status)) return false;
    return (!filters.q || [student.id, student.name, student.english, contract.id, contract.signerName].some((v) =>
      String(v || '').toLowerCase().includes(filters.q.toLowerCase()))) &&
      (!filters.type || contract.contract_type === filters.type) &&
      (!filters.cycle || String(contract.cycleId || '') === filters.cycle) &&
      (!filters.status || (filters.status === 'unsigned'
        ? ['Draft', 'Sent'].includes(contract.status) && !contract.signed_at : filters.status === contract.status));
  });
  const rows = records.map(({ student, contract }) => [
    link(student.name, 'student/' + student.id + '/contracts'), esc(student.id), esc(contract.cycleId || '未关联'),
    link(finContractName(contract), finContractRoute(tab === 'history' ? 'history' : 'signing', contract.id)),
    badge(finContractStatus(contract)), esc(finContractAmount(contract)), esc(contract.version || '—'),
  ]);
  const apply = finButton('筛选', () => finForm('筛选家长合同',
    inputField('学生、家长或合同编号', 'q', filters.q)
      + '<label>合同类型' + stuSelect('type', filters.type, [['', '全部类型'], ...FIN_CONTRACT_TYPES.map((type) => [type, STU_CONTRACT_TYPES[type]])]) + '</label>'
      + '<label>签署状态' + stuSelect('status', filters.status, filterOptions) + '</label>'
      + inputField('申请轮次编号', 'cycle', filters.cycle), (data) => {
      state.finContractFilter = Object.fromEntries(['q', 'type', 'status', 'cycle'].map((key) => [key, String(data[key] || '').trim()]));
    }, '应用筛选'), 'secondary');
  const reset = Object.values(filters).some(Boolean) ? finButton('清除筛选', () => {
    delete state.finContractFilter;
    render();
  }, 'ghost') : '';
  const title = { list: '家长合同', signing: '签署跟进', history: '合同历史' }[tab];
  return finHeader(title, '', finContractNav())
    + finCard('合同记录', finTable(['学生', '学生号', '轮次', '合同', '状态', '最终费用', '版本'], rows), apply + reset);
}

function finContractNew(id) {
  const student = id && studentById(id);
  if (id && !student) return finHeader('学生不存在', '', link('重新选择', 'contracts/new'));
  if (student) {
    const count = stuDetail(student.id).contracts.length;
    return finHeader('核对新建合同对象', [student.name, student.id].join(' · '), finContractNav())
      + finCard('现有学生', '<p>' + esc(count ? '该学生已有 ' + count + ' 份合同，请确认本次服务和归属。' : '请核对学生资料、适用业务和申请周期。')
        + '</p>', finButton(count ? '确认继续新建' : '进入学生合同页', () => {
          if (!finCan('contract')) return;
          location.hash = 'student/' + encodeURIComponent(student.id) + '/contracts';
        }, 'primary'));
  }
  const select = finButton('寻找学生', () => finForm('查找现有学生',
    inputField('姓名或学生编号', 'query', state.finContractStudentSearch || ''), (data) => {
    state.finContractStudentSearch = String(data.query || '').trim();
  }, '查找'), 'secondary');
  const q = (state.finContractStudentSearch || '').toLowerCase();
  const rows = DEMO.students.filter((s) => !s.deleted && [s.id, s.name, s.english].some((v) =>
    String(v || '').toLowerCase().includes(q))).map((s) => [
    esc(s.name), esc(s.english), esc(s.id), esc(s.owner),
    link('选定学生', finContractRoute('new', s.id), 'small'),
  ]);
  return finHeader('新建家长合同', '选择已有学生后，在学生合同页填写服务与签署信息。', finContractNav())
    + finCard('选择学生', finTable(['姓名', '英文姓名', '学生号', '顾问', '操作'], rows), select);
}

function finContractDocument(name, kind, actor, original) {
  return finButton(name, () => {
    const text = 'AAIE CRM · 演示文件';
    stuDialog(name, '<section class="preview-paper"><h2>' + text + '</h2><p>' + esc(kind) + '</p><p>' + esc(actor || '') + '</p></section>',
      finButton(original ? '下载此前上传的 PDF' : '下载演示内容', () => {
        if (original) stuDownloadFile(name, original, 'application/pdf');
        else if (/\.pdf$/i.test(name)) stuDownloadFile(name, finDemoContractPdf(), 'application/pdf');
        else stuDownloadFile(name.replace(/\.[^.]*$/, '') + '.txt', [text, kind, name, actor || ''].join('\n'), 'text/plain;charset=utf-8');
      }, 'secondary'));
  }, 'small');
}

function finContractDetailsFiles(contract) {
  const documents = [
    [contract.file_name, '合同草稿', contract.created_at],
    [contract.signedFile, '家长签署版或电子签名', contract.signed_at],
    [contract.confirmationDocument, '签署确认页', contract.signed_at],
    [contract.finalDocument, '双方签署最终版', contract.fullyExecutedAt],
  ].filter(([name]) => name).map(([name, kind, when]) => [
    esc(kind), finContractDocument(name, kind, when, (contract.documents || []).find((doc) => doc.name === name)?.file), esc(when || '—'),
  ]);
  for (const doc of contract.documents || []) {
    if (doc.name === contract.signedFile) continue;
    documents.push(['历史签署版', finContractDocument(doc.name, '历史签署版', doc.time, doc.file), esc(doc.time)]);
  }
  for (const revision of contract.revisions || []) {
    documents.push(['历史草稿 ' + esc(revision.version), finContractDocument(revision.file, '历史合同草稿', revision.date), esc(revision.date)]);
  }
  return finCard('合同文件', finTable(['文件用途', '文件', '时间'], documents));
}

function finContractDetail({ student, detail, contract }, tab, sub) {
  const history = tab === 'history' || !detail.contracts.includes(contract) ||
    (typeof studentCaseContractEditable==='function' && !studentCaseContractEditable(student,detail,contract));
  const record = finContractLinks(contract).find((item) => item.id === contract.signingLink);
  const live = aaieContractLinkStatus(record) === 'Pending';
  const actions = [
    link('返回' + (history ? '合同历史' : '合同列表'), history ? 'contracts/history' : 'contracts/list', 'secondary'),
    link('学生合同档案', 'student/' + student.id + '/contracts', 'secondary'),
    link(history ? '办理合同' : '查看历史', finContractRoute(history ? 'signing' : 'history', contract.id), 'secondary'),
  ];
  if (finCan('revenue') && typeof finContractRevenueLink === 'function') {
    const revenueRoute = finContractRevenueLink(student, detail, contract);
    if (revenueRoute) actions.push(link('本轮收费档案', revenueRoute, 'secondary'));
  }
  const snapshots = [
    ['学生', esc(student.name + ' · ' + student.id)], ['申请轮次', esc(contract.cycleId || '未关联')],
    ['合同状态', badge(finContractStatus(contract))], ['合同版本', esc(contract.version || '—')],
    ['模板版本', esc(contract.templateSnapshot ? contract.templateSnapshot.id : '历史样例')],
    ['家长签署人', esc(contract.signerName || '—')], ['本合同费用', esc(finContractAmount(contract))],
    ['链接状态', esc(live ? '有效' : (record ? aaieContractLinkStatus(record) : (contract.hadSigningLink ? '无有效链接' : '尚未生成')))],
    ['归档状态', esc(contract.signedSource === 'manual' && contract.finalDocument ? '手工签章已保存' : contract.archiveStatus || '—')],
  ];
  const files = finContractDetailsFiles(contract);
  const linkRows = finContractLinks(contract).map((row) => [
    esc(row.id), esc(row.linkDisposition || AAIE_LINK_STATUS[aaieContractLinkStatus(row)] || aaieContractLinkStatus(row)),
    esc(row.expires || ''), esc(row.signedAt || '—'),
    aaieContractLinkStatus(row) === 'Pending' || aaieContractLinkStatus(row) === 'Submitted'
      ? link('打开家长页', 'portal/sign/' + row.id, 'secondary') : '—',
  ]);
  const events = (contract.events || []).map((item) =>
    [item.action, item.actor, item.before || '—', item.after || '—', item.time].map(esc));
  const snapshot = contract.templateSnapshot;
  const terms = snapshot ? finCard('生成时条款', '<p>' + esc(snapshot.clause) + '</p><p>' + esc(snapshot.refund) + '</p>') : '';
  const revoked = FIN_CONTRACT_INACTIVE.includes(contract.status);
  const notice = contract.delete_note || contract.delete_reason;
  const info = finCard('合同资料', finTable(['项目', '记录'], snapshots.map(([label, value]) => [esc(label), value]))
    + (notice ? '<p>失效原因 ' + esc(notice) + '</p>' : ''));
  return finHeader(finContractName(contract), student.name + ' · ' + contract.id, actions.join(''))
    + info + (!history && !revoked ? finContractActions(student, detail, contract, record, sub) : '')
    + files + finCard('签署链接记录', finTable(['链接编号', '状态', '有效期', '签署时间', '访问'], linkRows))
    + terms + finCard('办理记录', finTable(['动作', '操作人', '原值', '结果', '时间'], events));
}

function finContractActions(student, detail, contract, record, sub) {
  const buttons = [];
  const live = aaieContractLinkStatus(record) === 'Pending';
  if (!['ParentSigned', 'FullyExecuted'].includes(contract.status)) {
    const create = (regenerate) => {
      finOwnContract(student, detail, contract);
      if (contract.contract_type === 'TransferApplicationContract' && !contract.transferSourceVerified) {
        toast('先核对转学合同来源与费用。');
        return;
      }
      const next = aaieContractLinkCreate(student, detail, contract, regenerate);
      render();
      if (!next) throw new Error('合同已不可签署。');
      aaiePortalLinkDialog(next, 'sign');
    };
    buttons.push(finButton(live ? '复制及查看签署链接' : '生成签署链接', () => create(false), 'primary'));
    if (live) {
      buttons.push(finButton('重新生成链接', () => create(true), 'secondary'));
      buttons.push(finButton('撤销签署链接', () => finForm('撤销签署链接', '<p>原链接失效，合同状态仍为 ' + esc(finContractStatus(contract)) + '。</p>', () => {
        finOwnContract(student, detail, contract);
        aaieRevokeContractLink(student, detail, contract);
      }, '确认撤销'), 'ghost'));
    }
  }
  buttons.push(finButton('上传家长签署 PDF', () => finForm('上传家长签署版',
    '<label>选择 PDF<input type="file" name="file" accept=".pdf" required></label>'
      + (contract.contract_type === 'TransferApplicationContract' ? '<label><input type="checkbox" name="transfer" value="yes"> 本次演示的来源和费用核对通过</label>' : ''),
    (data) => finSaveSignedUpload(student, detail, contract, data.file, data.transfer === 'yes')), 'secondary'));
  const online = finContractLinks(contract).some((row) => row.signedAt);
  if (online || contract.status === 'ParentSigned' && contract.signedFile) {
    if (finCan('desktop') || online) {
      buttons.push(finButton(online ? '重新归档签署文件' : '自动加盖 AAIE 签章', () => finForm('AAIE 签章与归档',
        '<label>模拟签章结果' + stuSelect('result', 'success', [['success', '签章归档成功'], ['failed', '签章服务失败']]) + '</label>',
        (data) => finArchiveStaffContract(student, detail, contract, data.result)), 'secondary'));
    }
    if (!online && finCan('desktop')) {
      buttons.push(finButton('手动定位签名、公章和日期', () => finForm('手动签章定位',
        Object.entries({ page: 'PDF 页码', signatureX: '签名 X', signatureY: '签名 Y',
          stampX: '公章 X', stampY: '公章 Y', dateX: '日期 X', dateY: '日期 Y' })
          .map(([name, label]) => inputField(label, name, name === 'page' ? '1' : '40',
            { type: 'number', min: name === 'page' ? 1 : 0, required: true })).join(''),
        (data) => {
          const placement = Object.fromEntries(Object.entries(data).filter(([key]) => ['page', 'signatureX', 'signatureY', 'stampX', 'stampY', 'dateX', 'dateY'].includes(key)));
          if (!Number.isInteger(Number(placement.page)) || Number(placement.page) < 1) throw new Error('请选择有效页码。');
          finArchiveStaffContract(student, detail, contract, 'success', placement);
        }, '确认并保存最终版'), 'secondary'));
    }
  }
  buttons.push(finButton('更新合同状态', () => finForm('更新合同状态',
    '<label>合同状态' + stuSelect('status', contract.status, FIN_CONTRACT_STATUSES.map((key) => [key, STU_CONTRACT_STATUS[key] || key])) + '</label>'
    + '<p>状态登记与文件归档分别保存。转学签署状态需对应的文件依据。</p>',
    (data) => finUpdateContractStatus(student, detail, contract, data.status)), 'secondary'));
  if (['Draft', 'Active', 'Sent'].includes(contract.status)) {
    if (contract.templateSnapshot && contract.status === 'Draft') buttons.push(link('在学生页修改草稿', 'student/' + student.id + '/contracts', 'secondary'));
    else if (!contract.templateSnapshot) buttons.push(finButton('编辑并重新生成', () => finForm('修改合同版本',
      inputField('修订原因', 'reason', '', { required: true }) + inputField('补充服务范围', 'scope', '', { textarea: true }),
      (data) => finReviseContract(student, detail, contract, String(data.reason || ''), String(data.scope || ''))), 'secondary'));
  }
  buttons.push(finButton(['ParentSigned', 'FullyExecuted'].includes(contract.status) || contract.signedFile ? '作废合同' : '删除合同',
    () => finForm('删除或作废合同', '<label>原因' + stuSelect('reason', 'content_error',
      [['content_error', '合同内容错误'], ['parent_info_error', '家长信息错误'], ['regenerate_contract', '重新生成合同'], ['wrong_signature', '家长签错'], ['other', '其他']]) + '</label>'
      + inputField('补充原因', 'note', '', { textarea: true }),
    (data) => finVoidContract(student, detail, contract, data.reason, data.note), '确认'), 'danger'));
  return finCard('办理合同', (!finCan('desktop') && !online && contract.signedFile && contract.status === 'ParentSigned')
    ? '<p>在桌面视图办理手动签章。</p>' : '', buttons.join(''));
}

function finReviseContract(student, detail, contract, reason, scope) {
  finOwnContract(student, detail, contract);
  if (!reason.trim()) throw new Error('请填写修订原因。');
  if (!['Draft', 'Active', 'Sent'].includes(contract.status)
    || (contract.templateSnapshot && contract.status !== 'Draft')) throw new Error('此版本不能直接修改。');
  const old = contract.version || 'v1';
  contract.revisions ||= [];
  contract.revisions.unshift({ version: old, file: contract.file_name, date: FIN_DATE, reason });
  contract.version = 'v' + ((Number(old.replace(/^v/i, '')) || 1) + 1);
  contract.file_name = contract.id + '-' + contract.version + '.docx';
  contract.additionalScope = scope;
  if (contract.signingLink) aaieRevokeContractLink(student, detail, contract, 'superseded');
  finContractNote(detail, contract, '合同修订 ' + reason, old, contract.version);
}

function finTemplatePage(kind, id = '', sub = '') {
  const invoice = kind === 'invoice' || kind === 'invoices' || kind === 'invoice-templates' || kind === 'revenue';
  if (!finCan(invoice ? 'pilot' : 'template')) return denied();
  return invoice ? finInvoiceTemplatePage(id, sub) : finServiceTemplatePage(id, sub);
}

function finTemplateNewDraft(library, base) {
  const existing = library.versions.find((row) => row.status === 'Draft');
  if (existing) return existing;
  const version = Math.max(...library.versions.map((row) => row.version)) + 1;
  const draft = { ...structuredClone(base), id: base.id.replace(/-V\d+$/, '-V' + version), version,
    status: 'Draft', revision: 1, source: base.id, simulatedRevision: 0, owner: '' };
  library.versions.unshift(draft);
  return draft;
}

function finServiceTemplatePage(id, sub) {
  const type = FIN_CONTRACT_TYPES.includes(id) ? id : FIN_CONTRACT_TYPES[0];
  const library = FIN_CONTRACT_TEMPLATES[type];
  const published = library.versions.find((row) => row.id === library.published);
  const selected = library.versions.find((row) => row.id === sub) || published;
  const types = FIN_CONTRACT_TYPES.map((key) => link(STU_CONTRACT_TYPES[key], 'templates/contracts/' + key,
    key === type ? 'primary' : 'secondary')).join('');
  const canEdit = finCan('desktop') && finCan('template-edit');
  const canPublish = canEdit && finCan('admin');
  const controls = [];
  const route = (row) => 'templates/contracts/' + type + '/' + row.id;
  if (canEdit && selected.status !== 'Draft') controls.push(finButton('打开新草稿', () => {
    if (!finCan('desktop') || !finCan('template-edit')) throw new Error('当前账号无法建立模板草稿。');
    location.hash = route(finTemplateNewDraft(library, selected));
  }, 'primary'));
  if (canEdit && selected.status === 'Draft') {
    controls.push(finButton('编辑条款和定价', () => {
      if (!finCan('desktop') || !finCan('template-edit')) throw new Error('当前账号无法编辑模板。');
      const actor = opActor();
      const now = Date.now();
      if (selected.owner && selected.owner !== actor.id && selected.lockExpires > now) {
        toast('模板由 ' + selected.ownerName + ' 编辑，请稍后重试。');
        return;
      }
      selected.owner = actor.id;
      selected.ownerName = actor.name;
      selected.lockExpires = now + 5 * 60_000;
      const revision = selected.revision;
      finForm('编辑合同模板 V' + selected.version,
        inputField('服务条款', 'clause', selected.clause, { textarea: true, required: true })
        + inputField('退款条款', 'refund', selected.refund, { textarea: true, required: true })
        + inputField('标准服务费', 'fee', selected.fee, { required: true }), (data) => {
        if (!finCan('desktop') || !finCan('template-edit') || selected.owner !== opActor()?.id ||
          selected.lockExpires < Date.now() || selected.revision !== revision || selected.status !== 'Draft') {
          throw new Error('编辑锁或版本已变化，请重新打开。');
        }
        const values = ['clause', 'refund', 'fee'].map((key) => String(data[key] || '').trim());
        if (values.slice(0, 2).some((value) => !value) || !/^\d+(\.\d{1,2})?$/.test(values[2]) || +values[2] <= 0) {
          throw new Error('请填写服务条款、退款条款和有效服务费。');
        }
        [selected.clause, selected.refund, selected.fee] = [values[0], values[1], Number(values[2]).toFixed(2)];
        selected.revision += 1;
      });
    }, 'primary'));
    controls.push(finButton('模拟并查看样张', () => {
      if (!finCan('desktop') || !finCan('template-edit')) throw new Error('当前账号无法模拟模板。');
      const actor = opActor();
      if (selected.owner && selected.owner !== actor.id && selected.lockExpires > Date.now()) {
        toast('须取得当前编辑锁后才能模拟此版本。');
        return;
      }
      selected.owner = actor.id;
      selected.ownerName = actor.name;
      selected.lockExpires = Date.now() + 5 * 60_000;
      selected.simulatedRevision = selected.revision;
      const body = '<section class="preview-paper"><h2>' + esc(selected.name) + '</h2><p>虚构学生 · Year 8</p>'
        + '<p>' + esc(selected.clause) + '</p><p>' + esc(selected.refund) + '</p><strong>' + esc(finMoney(Math.round(Number(selected.fee) * 100))) + '</strong></section>';
      render();
      stuDialog('合同演示样张 · V' + selected.version, body, '', '保存条款变更后需为当前修订重新模拟。');
    }, 'secondary'));
    if (canPublish) controls.push(finButton('发布版本', () => {
      const expected = library.published;
      const revision = selected.revision;
      finForm('发布合同模板', '<p>使用 published_v2 生成的后续合同将采用本版。已生成合同继续读其绑定快照。</p>'
        + '<label><input type="checkbox" name="confirm" value="yes" required> 确认影响范围</label>', (data) => {
        if (!finCan('admin') || !finCan('desktop') || !finCan('template-edit') || data.confirm !== 'yes' ||
          selected.status !== 'Draft' || selected.owner !== opActor()?.id
          || selected.lockExpires < Date.now() || library.published !== expected || selected.revision !== revision
          || selected.simulatedRevision !== revision) throw new Error('发布门禁未通过，请核对权限、锁、当前修订与样张。');
        const previous = library.versions.find((row) => row.id === library.published);
        if (previous) previous.status = 'Historical';
        selected.status = 'Published';
        selected.publishedBy = opActor().name;
        selected.publishedAt = FIN_DATE;
        delete selected.owner;
        delete selected.ownerName;
        library.published = selected.id;
      }, '确认发布');
    }, 'secondary'));
  }
  const rows = library.versions.map((row) => [
    link('V' + row.version, route(row)), badge(row.status), esc(row.revision), esc(row.source || '—'),
    esc(row.publishedBy || '—'),
  ]);
  return finHeader('服务合同模板', '正式生成的演示主线使用已发布模板。', types)
    + finCard('版本 V' + selected.version, finTable(['属性', '内容'], [
      ['状态', badge(selected.status)], ['生效版本', esc('V' + published.version)],
      ['合同条款', esc(selected.clause)], ['退款条款', esc(selected.refund)],
      ['标准服务费', esc(finMoney(Math.round(Number(selected.fee) * 100)))],
      ['草稿修订', esc(selected.revision)], ['模拟', esc(selected.simulatedRevision === selected.revision ? '已验证当前修订' : '当前修订暂无样张')],
    ]) + (!canEdit && finCan('template-edit') ? '<p>在桌面视图编辑模板。</p>' : ''), controls.join(''))
    + finCard('版本历史', finTable(['版本', '状态', '修订', '来源版本', '发布人'], rows));
}

function finValidateInvoiceLayout(layout) {
  const validColor = /^#[\da-f]{6}$/i.test(layout.accent);
  const brightness = validColor ? [1, 3, 5].reduce((sum, i, n) => {
    const channel = Number.parseInt(layout.accent.slice(i, i + 2), 16) / 255;
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][n];
  }, 0) : 1;
  const bounds = { size: [8, 14], spacing: [4, 24], margin: [16, 64] };
  if (!layout.title || !validColor || 1.05 / (brightness + 0.05) < 4.5 || !['left', 'center', 'right'].includes(layout.alignment)
    || Object.entries(bounds).some(([key, [min, max]]) => !Number.isInteger(layout[key]) || layout[key] < min || layout[key] > max)
    || layout.blocks.length !== FIN_INVOICE_BLOCKS.length || layout.blocks.some((block) => !block.heading)) {
    throw new Error('请保留七个区块，并检查标题、深色强调色、对齐、字号、间距和页边距。');
  }
  return layout;
}

function finInvoiceTemplatePage(id, sub) {
  const store = FIN_INVOICE_TEMPLATES;
  const selected = store.versions.find((row) => row.id === id) || store.versions.find((row) => row.id === store.published);
  const canManage = finCan('desktop') && finCan('admin');
  const route = (item) => 'revenue/invoice-templates/' + item.id;
  const profile = store.profiles.default;
  const controls = [];
  const audit = (action, effect) => store.history.unshift({ action, effect, actor: state.role, time: new Date().toISOString() });
  controls.push(finButton('预览发票样张', () => {
    const layout = selected.layout;
    stuDialog('机构发票样张 · V' + selected.version,
      '<section class="preview-paper"><h2>' + esc(layout.title) + '</h2><p>' + esc(profile.name) + '</p>'
        + finTable(['区块', '内容'], layout.blocks.map(({ key, heading }) => [esc(heading), key === 'totals' ? 'AUD 4,290.00' : '模拟资料']))
        + '<p>' + esc(layout.footer) + '</p></section>', '', '样张使用虚构机构和金额。');
  }, 'secondary'));
  if (canManage) {
    controls.push(finButton('编辑版式', () => {
      const revision = selected.revision;
      const source = selected.layout;
      finForm('保存版式新版本', inputField('版本名称', 'name', selected.name, { required: true })
        + inputField('发票标题', 'title', source.title, { required: true }) + inputField('强调色', 'accent', source.accent, { required: true })
        + inputField('对齐', 'alignment', source.alignment, { options: ['left', 'center', 'right'] })
        + inputField('字号 8 至 14', 'size', source.size, { type: 'number', required: true })
        + inputField('间距 4 至 24', 'spacing', source.spacing, { type: 'number', required: true })
        + inputField('边距 16 至 64', 'margin', source.margin, { type: 'number', required: true })
        + source.blocks.map(({ key, heading }) => inputField(heading, key, heading, { required: true })).join('')
        + inputField('页脚', 'footer', source.footer), (data) => {
        if (revision !== selected.revision) throw new Error('模板版本已变化，请刷新。');
        const name = String(data.name || '').trim();
        if (!name || name.length > 60 || /[\r\n]/.test(name)) throw new Error('版本名称须为非空单行文字。');
        const layout = finValidateInvoiceLayout({
          title: String(data.title || '').trim(), accent: String(data.accent || ''), alignment: data.alignment,
          size: Number(data.size), spacing: Number(data.spacing), margin: Number(data.margin),
          blocks: source.blocks.map(({ key }) => ({ key, heading: String(data[key] || '').trim() })), footer: String(data.footer || ''),
        });
        const version = Math.max(...store.versions.map((row) => row.version)) + 1;
        const next = { id: 'INV-BASE-V' + version, version, revision: 1, status: 'Draft', name, layout, source: selected.id };
        store.versions.unshift(next);
        audit('保存新版版式', next.id);
        location.hash = route(next);
      });
    }, 'primary'));
    const publish = selected.status === 'Draft';
    if (publish || selected.id !== store.published && selected.publishedAt) {
      controls.push(finButton(publish ? '发布当前版' : '回退至此版本', () => {
        const expected = store.published;
        finForm(publish ? '发布发票模板' : '回退发票模板',
          '<p>此操作更新全局当前版。学校专属选版和已签发票的版本保留。</p><label><input type="checkbox" name="confirm" value="yes" required> 确认变更</label>',
          (data) => {
            if (!finCan('admin') || !finCan('desktop') || data.confirm !== 'yes' || expected !== store.published) {
              throw new Error('当前发布版本或权限已变化，请刷新重试。');
            }
            finValidateInvoiceLayout(selected.layout);
            const previous = store.versions.find((row) => row.id === store.published);
            if (previous) {
              previous.status = 'Historical';
              previous.publishedAt ||= FIN_DATE;
            }
            selected.status = 'Published';
            selected.publishedAt = FIN_DATE;
            store.published = selected.id;
            audit(publish ? '发布发票模板' : '回退发票模板', selected.id);
          }, '确认');
      }, 'secondary'));
    }
    controls.push(finButton('调整版本名称', () => {
      const revision = selected.revision;
      finForm('调整版本名称', inputField('名称', 'name', selected.name, { required: true }), (data) => {
        const name = String(data.name || '').trim();
        if (revision !== selected.revision || !name || name.length > 60 || /[\r\n]/.test(name)) throw new Error('请填写有效名称并确认版本未变化。');
        selected.name = name;
        selected.revision += 1;
        audit('调整发票模板名称', selected.id);
      });
    }, 'secondary'));
    controls.push(finButton('核准开票资料', () => {
      const labels = { name: '公司名称', taxId: '税号', address: '地址', accountName: '收款户名',
        bank: '银行', bsb: 'BSB', account: '账户' };
      const active = store.profiles.default;
      finForm('核准虚构财务资料',
        inputField('适用付款主体编号（留空为全局）', 'payer', '')
        + Object.entries(labels).map(([key, label]) => inputField(label, key, active[key], { required: true })).join('')
        + '<label><input type="checkbox" name="approve" value="yes" required> 已核准这些财务资料</label>', (data) => {
        if (data.approve !== 'yes') throw new Error('请核准财务资料。');
        const payer = String(data.payer || '').trim() || 'default';
        const values = Object.fromEntries(Object.keys(labels).map((key) => [key, String(data[key] || '').trim()]));
        if (Object.values(values).some((value) => !value)) throw new Error('请补全开票资料。');
        const version = (store.profiles[payer]?.version || 0) + 1;
        store.profiles[payer] = { id: 'FIN-PROFILE-' + payer + '-V' + version, version, approved: true, ...values };
        audit('核准开票资料', store.profiles[payer].id);
      });
    }, 'secondary'));
    controls.push(finButton('学校专属选版', () => finForm('步骤一 · 选定学校',
      inputField('付款主体编号', 'payer', '', { required: true }), (targetData) => {
        const payer = String(targetData.payer || '').trim();
        if (!payer) throw new Error('请提供付款主体编号。');
        state.finInvoiceSelection = payer;
      }, '继续'), 'secondary'));
  }
  const payer = state.finInvoiceSelection;
  if (payer && canManage) {
    controls.push(finButton('为 ' + payer + ' 保存选版', () => {
      const expected = store.selections[payer]?.revision || 0;
      finForm('步骤二 · 选版 ' + payer,
        '<label>学校专属发票模板' + stuSelect('version', store.selections[payer]?.id || '', [['', '跟随全局发布版'],
          ...store.versions.map((row) => [row.id, row.name + ' V' + row.version])]) + '</label>', (data) => {
        if ((store.selections[payer]?.revision || 0) !== expected) throw new Error('学校选版已变更，请刷新。');
        const value = String(data.version || '');
        if (value && !store.versions.some((row) => row.id === value)) throw new Error('所选版本不存在。');
        store.selections[payer] = { id: value, revision: expected + 1 };
        audit('保存学校专属选版', payer + ' · ' + (value || '跟随全局'));
        delete state.finInvoiceSelection;
      });
    }, 'primary'));
  }
  const rows = store.versions.map((row) =>
    [link('V' + row.version, route(row)), esc(row.name), badge(row.status), esc(row.source || '—')]);
  const selections = Object.entries(store.selections).map(([key, value]) => [esc(key), esc(value.id || '跟随全局'), esc(value.revision)]);
  const changes = store.history.map((row) => [row.action, row.effect, row.actor, row.time].map(esc));
  return finHeader('佣金发票模板', '版式与经核准的开票资料分别保存。', link('服务合同模板', 'templates/contracts', 'secondary'))
    + finCard(selected.name + ' · V' + selected.version, '<p>全局当前版 ' + esc(store.published) + ' · 当前资料 ' + esc(profile.id) + '</p>'
      + (!finCan('desktop') ? '<p>请在桌面视图编辑、发布或回退。</p>' : ''), controls.join(''))
    + finCard('版式版本', finTable(['版本', '名称', '状态', '来源'], rows))
    + finCard('学校专属选版', finTable(['付款主体', '生效版本', '选版修订'], selections))
    + finCard('模板与财务资料历史', finTable(['动作', '版本或主体', '操作人', '时间'], changes));
}

function finContractGeneration(student, detail, fields, type) {
  if (!finCan('contract') || !FIN_CONTRACT_TYPES.includes(type)) throw new Error('无权生成此合同。');
  const mode = String(fields.get('generation_mode') || 'published_v2');
  const snapshot = finContractTemplateSnapshot(type, mode);
  const transfer = type === 'TransferApplicationContract';
  if (transfer && typeof studentTransferIntakePage==='function') {
    throw new Error('请从转学案件页面核对来源、费用及签署对象后生成转学合同。');
  }
  if (transfer && (student.lifecycle !== 'transfer' || fields.get('transfer_verified') !== 'yes')) {
    throw new Error('请先核对本轮转学来源与费用。');
  }
  const source = String(fields.get('signer_source') || 'mother');
  const passportName = Object.values(detail.profile || {}).filter((row) => row && typeof row === 'object')
    .flatMap((row) => [row[source + '_passport_first_name'], row[source + '_passport_last_name']])
    .filter(Boolean).join(' ');
  const manual = String(fields.get('signer_name') || '').trim();
  const signerName = manual || (source === 'manual' ? '' : (passportName || '虚构监护人'));
  if (!signerName) throw new Error('请填写手动签署人的姓名。');
  const discountText = String(fields.get('discount') || '0').trim();
  const discount = Number(discountText);
  if (!/^\d+(\.\d{1,2})?$/.test(discountText) || discount < 0 || discount >= Number(snapshot.fee)) {
    throw new Error('优惠金额须小于当前模板的标准服务费。');
  }
  const discountReason = String(fields.get('discount_reason') || '').trim();
  if (discount > 0 && (!finCan('admin') || !discountReason)) {
    throw new Error('调整价格需要价格权限并填写优惠原因。');
  }
  return {
    generationMode: 'published_v2', templateSnapshot: snapshot, signerName, signerSource: source,
    fee: snapshot.fee, discount: discount.toFixed(2), discountReason, currency: String(fields.get('currency') || 'AUD'),
    transferSourceVerified: transfer,
  };
}

function finContractDownloadLink(record) {
  const expires = Date.now() + 5 * 60_000;
  return finButton('下载双方签署 PDF（演示）', () => {
    const valid = aaieContractLinkStatus(record) === 'Submitted'
      && AAIE_INTAKE.contractIdentities.get(record.id) === record.identity;
    if (!valid || Date.now() >= expires || record.contract.archiveStatus !== 'archived') {
      toast('下载授权已失效，请重新打开签署结果页。');
      return;
    }
    stuDownloadFile(record.contract.finalDocument, finDemoContractPdf(), 'application/pdf');
  }, 'secondary');
}

function finDemoContractPdf() {
  const stream = 'BT /F1 14 Tf 40 780 Td (AAIE CRM - Demonstration signed contract) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n'
    + offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
    + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return pdf;
}
