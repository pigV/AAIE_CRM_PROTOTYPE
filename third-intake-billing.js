'use strict';

const FIN_BILLING = {
  cases:new Map(), history:[], requests:new Map(), receiptSequences:new Map(), next:0, form:0,
  filters:{caseQuery:'', caseState:'', billingState:'', start:'', end:''},
};
const FIN_CLIENT_METHODS = {
  cash:['现金','AUD',0], alipay:['支付宝','CNY',0], wechat:['微信','CNY',0],
  au_personal_account:['澳洲私人账号','AUD',0], au_company_account:['澳洲公司账号','AUD',1000],
};
const FIN_HISTORICAL_KINDS = {client_service:'院校申请服务费', student_visa:'独立 500 学生签证服务费'};
const FIN_HISTORICAL_CONTRACT = {documented:'原合同已记录', historical_missing:'历史未生成／未找到', not_required:'本项无需合同'};
const FIN_BILLING_TABS = {cases:'收费与佣金档案', billing:'客户收费', receipts:'实收与收据', refunds:'客户退款', historical:'历史收款核对'};
const FIN_BILLING_CONTRACT_FIXTURES = {
  'CON-D2026003-1':{studentId:'D2026003',cycleId:'1',type:'transfer'},
};

function finBillingCanWrite(permission = 'revenue') {
  return finCan('desktop') && finCan('revenue') && finCan(permission);
}

function finBillingRequire(permission = 'revenue') {
  if (!finCan('desktop')) throw new Error('请在桌面视图办理。');
  if (!finCan('revenue') || !finCan(permission)) {
    throw new Error(permission === 'admin' ? '仅管理员可以取消待核实记录。' : '没有此财务操作权限。');
  }
}

function finBillingUID(prefix) { return prefix + '-' + String(++FIN_BILLING.next).padStart(4,'0'); }
function finBillingText(value) { return String(value ?? '').trim(); }
function finBillingActor() { return state.role; }
function finBillingCycle(student, detail, id) {
  return stuCycles(student, detail).find(cycle=>String(cycle.id) === String(id));
}

function finBillingContractCycle(student,detail,contract) {
  if (contract.cycleId) return finBillingCycle(student,detail,contract.cycleId);
  const fixture = FIN_BILLING_CONTRACT_FIXTURES[contract.id];
  if (fixture?.studentId !== student.id) return null;
  const cycle = finBillingCycle(student,detail,fixture.cycleId);
  return cycle?.type === fixture.type ? cycle : null;
}

function finBillingMinor(value, title, {empty=false, zero=false} = {}) {
  const raw = finBillingText(value);
  if (empty && !raw) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new Error(title + '须输入有效金额，最多两位小数。');
  const [whole,fraction=''] = raw.split('.');
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2,'0'));
  if (!Number.isSafeInteger(minor) || (!zero && minor <= 0)) throw new Error(title + '须大于零且在可登记范围内。');
  return minor;
}

function finBillingDate(raw, label) {
  const canonical = /^\d{4}-\d{2}-\d{2}$/.test(raw || '') && Number.isFinite(Date.parse(raw));
  if (!canonical || new Date(raw).toISOString().slice(0,10) !== raw) throw new Error('请输入有效的' + label + '。');
  return raw;
}

function finBillingRefundTime(raw, offset='') {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/.exec(raw || '');
  if (!match || !['','+10:00','+11:00'].includes(offset)) throw new Error('请输入有效的墨尔本实际退款时间。');
  const wall = finBillingDate(match[1],'退款日期') + 'T' + match[2] + ':' + (match[3] || '00');
  const formatter = new Intl.DateTimeFormat('sv-SE',{timeZone:'Australia/Melbourne',dateStyle:'short',timeStyle:'medium'});
  const choices = ['+10:00','+11:00'].filter(zone=>{
    const timestamp = new Date(wall+zone);
    return (!offset || offset === zone) && Number.isFinite(+timestamp) && formatter.format(timestamp).replace(' ','T') === wall;
  });
  if (choices.length !== 1) throw new Error('该墨尔本时间不存在或处于夏令时重复时段，请核对时间和偏移。');
  if (wall.slice(0,10) > FIN_DATE) throw new Error('实际退款时间不能晚于演示业务日期。');
  return wall + choices[0];
}

function finBillingEvidence(file) {
  const formats = {pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'};
  const expected = formats[finBillingText(file?.name).toLowerCase().split('.').at(-1)];
  if (!file?.name || !expected || (file.type && file.type !== expected) || !file.size || file.size > 20 * 1024 * 1024) {
    throw new Error('请上传有效的付款或退款凭证（PDF、PNG 或 JPG，最大 20 MiB）。');
  }
  return {name:file.name,type:expected,size:file.size,file,url:null};
}

async function finBillingCheckedFile(file) {
  if (!file?.name) return null;
  const evidence = finBillingEvidence(file);
  const bytes = Array.from(new Uint8Array(await file.slice(0,8).arrayBuffer()));
  const signatures = {
    'application/pdf':[37,80,68,70,45], 'image/png':[137,80,78,71,13,10,26,10], 'image/jpeg':[255,216,255],
  };
  if (!signatures[evidence.type].every((byte,index)=>byte === bytes[index])) {
    throw new Error('凭证内容与文件类型不一致，请检查原文件。');
  }
  return file;
}

function finBillingOnce(key, payload, save) {
  if (!key) return save();
  const signature = JSON.stringify(payload);
  const previous = FIN_BILLING.requests.get(key);
  if (previous) {
    if (signature !== previous.signature) throw new Error('提交内容已经变化，请重新打开表单。');
    return previous.result;
  }
  const result = save();
  FIN_BILLING.requests.set(key,{signature,result});
  return result;
}

function finBillingEnsureCase(student, cycle) {
  const id = 'CASE-' + student.id + '-' + cycle.id;
  if (!FIN_BILLING.cases.has(id)) {
    FIN_BILLING.cases.set(id,{id,studentId:student.id,cycleId:String(cycle.id),type:cycle.type,fees:[],payments:[],issues:{}});
  }
  return FIN_BILLING.cases.get(id);
}

function finBillingHistoryFor(studentId, cycleId) {
  return FIN_BILLING.history.filter(row=>(!studentId || row.studentId === studentId) && (!cycleId || row.cycleId === String(cycleId)));
}

function finSyncContract(student, detail, contract) {
  if (contract?.status !== 'FullyExecuted' || !(detail?.contracts || []).includes(contract)) return null;
  const cycle = finBillingContractCycle(student,detail,contract);
  if (!cycle) return null;
  const row = finBillingEnsureCase(student,cycle);
  const prior = row.fees.find(fee=>fee.sourceId === contract.id);
  if (prior) return prior;
  if (finBillingHistoryFor(student.id,cycle.id).some(history=>history.kind === 'client_service' && history.status !== 'cancelled')) {
    row.issues[contract.id] = '同一周期的历史服务费正在核对或已经确认。';
    return null;
  }
  const currentContracts = detail.contracts.filter(candidate=>candidate.status === 'FullyExecuted' &&
    finBillingContractCycle(student,detail,candidate) === cycle);
  if (currentContracts.length !== 1) {
    row.issues[contract.id] = '有多份已签合同，尚未核实有效收费依据。';
    return null;
  }
  try {
    const standard = finBillingMinor(contract.fee,'标准服务费');
    const discount = finBillingMinor(contract.discount || '0','折扣',{zero:true});
    if (contract.currency && contract.currency !== 'AUD') throw new Error('此合同缺少已核实的 AUD 定价依据。');
    if (discount > standard) throw new Error('折扣超过签约服务费，请核对原合同。');
    const fee = {
      id:finBillingUID('FEE'), kind:'client_service', name:cycle.type === 'transfer' ? '转学申请服务费' : '院校申请服务费',
      sourceId:contract.id, version:contract.version || 'v1', standard, discount, base:standard-discount,
      effective:contract.completedAt || contract.signed_at || contract.created_at || FIN_DATE,
    };
    row.fees.push(fee);
    delete row.issues[contract.id];
    return fee;
  } catch (error) {
    row.issues[contract.id] = error.message;
    return null;
  }
}

function finBillingSeedIndependentVisa(student, detail) {
  if (FIN_BILLING.independentVisaSeeded || student.id !== 'D2026006' || typeof aaieAdmissionContext !== 'function') return;
  const context = aaieAdmissionContext(student.id, '1');
  if (!context || context.detail !== detail || !context.live) return;
  const visa = {id:++context.record.sequence, subclass:'500', status:'lodged',
    applicant:student.english, service:'independent-renewal', parent:'', date:'2026-11-25', file:'VISA-FIN-500.pdf'};
  context.record.visas.push(visa);
  const row = finBillingEnsureCase(student,context.cycle);
  row.fees.push({id:finBillingUID('FEE'), kind:'student_visa', name:'500 独立学生签证续签服务费',
    sourceId:'VISA-' + student.id + '-' + visa.id, visaId:visa.id, version:'student-visa-renewal · 2026',
    standard:90000, discount:0, base:90000, effective:'2026-11-25'});
  FIN_BILLING.independentVisaSeeded = true;
}

function finBillingVisaAuthority(row, fee) {
  const visa = finBillingVisa(row.studentId,row.cycleId,fee.visaId);
  if (!visa || visa.archived) throw new Error('签证案件未归属本学生及申请轮次，或已归档。');
  const name = finBillingText(visa.applicant);
  if (!name) throw new Error('请先核实签证案件的实际申请人姓名。');
  const student = studentById(row.studentId);
  if (['590','600'].includes(String(visa.subclass)) &&
      [student.name,student.english].some(value=>finBillingText(value).toLowerCase()===name.toLowerCase())) {
    throw new Error('请更正实际家长申请人后生成收据。');
  }
  return visa;
}

function finBillingCases() {
  for (const student of DEMO.students) {
    const detail = stuDetail(student.id);
    if (!detail) continue;
    finBillingSeedIndependentVisa(student,detail);
    for (const contract of detail.contracts || []) finSyncContract(student,detail,contract);
    if (typeof aaieAdmissionContext === 'function') {
      for (const cycle of stuCycles(student,detail)) {
        const record = aaieAdmissionContext(student.id,String(cycle.id))?.record;
        if (record?.offers.length) finBillingEnsureCase(student,cycle);
      }
    }
  }
  return [...FIN_BILLING.cases.values()].filter(row=>studentById(row.studentId));
}

function finBillingCase(id) {
  const row = FIN_BILLING.cases.get(id);
  if (!row || !studentById(row.studentId)) throw new Error('收费档案不存在或已不可见。');
  return row;
}

function finBillingFeeTotals(row, fee) {
  const payments = row.payments.filter(payment=>payment.feeId === fee.id);
  const received = payments.reduce((sum,payment)=>sum+payment.base,0);
  const gst = payments.reduce((sum,payment)=>sum+payment.gst,0);
  const refunded = payments.flatMap(payment=>payment.refunds);
  const outstanding = Math.max(0,fee.base-received);
  return {received,gst,outstanding,netBase:received-refunded.reduce((sum,refund)=>sum+refund.base,0),
    netGst:gst-refunded.reduce((sum,refund)=>sum+refund.gst,0),status:outstanding ? (received ? '部分收款' : '待收款') : '已收清'};
}

function finRecordPayment(caseId, feeId, data, file, key) {
  finBillingRequire();
  const row = finBillingCase(caseId);
  const fee = row.fees.find(item=>item.id === feeId && !item.cancelled);
  if (!fee) throw new Error('收费项目不属于当前档案，或已取消。');
  if (fee.visaId) finBillingVisaAuthority(row,fee);
  const method = FIN_CLIENT_METHODS[data.method];
  if (!method || data.currency !== method[1]) throw new Error('实际到账币种与付款方式不一致。');
  const evidence = finBillingEvidence(file);
  const base = finBillingMinor(data.base,'本次服务费');
  const actual = finBillingMinor(data.amount,'实际到账金额');
  const date = finBillingDate(data.date,'收款日期');
  const gst = finBillingShare(base,10000,method[2]);
  if (method[1] === 'AUD' && actual !== base+gst) throw new Error('AUD 到账金额必须等于本次服务费加 GST。');
  const reference = finBillingText(data.reference);
  const payload = {caseId,feeId,date,base,actual,gst,method:data.method,reference,evidence:evidence.name,size:evidence.size};
  return finBillingOnce(key,payload,()=>{
    const student = studentById(row.studentId);
    const detail = stuDetail(row.studentId);
    if (fee.kind === 'client_service' && !detail.contracts.some(contract=>contract.id === fee.sourceId && contract.status === 'FullyExecuted'
      && String(finBillingContractCycle(student,detail,contract)?.id) === row.cycleId)) {
      throw new Error('合同已经不是双方签署完成状态，请核对收费依据。');
    }
    if (base > finBillingFeeTotals(row,fee).outstanding) throw new Error('本次服务费超过当前未收金额。');
    const payment = {id:finBillingUID('PAY'),caseId,feeId,date,base,actual,gst,method:data.method,currency:method[1],reference,evidence,
      receipt:null,refunds:[],actor:finBillingActor(),status:'confirmed'};
    row.payments.unshift(payment);
    return payment;
  });
}

function finBillingPayment(caseId,paymentId) {
  const row = finBillingCase(caseId);
  const payment = row.payments.find(item=>item.id === paymentId && item.status === 'confirmed');
  if (!payment) throw new Error('原收款不存在或不属于当前档案。');
  return {row,payment,fee:row.fees.find(item=>item.id === payment.feeId)};
}

function finIssueReceipt(caseId,paymentId) {
  finBillingRequire();
  const {row,payment,fee} = finBillingPayment(caseId,paymentId);
  if (payment.receipt) return payment.receipt;
  if (!fee?.sourceId) throw new Error('收据缺少明确的合同或签证案件依据。');
  const visa = fee.visaId ? finBillingVisaAuthority(row,fee) : null;
  const year = payment.date.slice(0,4);
  const sequence = (FIN_BILLING.receiptSequences.get(year) || 0) + 1;
  const number = 'RCT-' + year + '-' + String(sequence).padStart(6,'0');
  FIN_BILLING.receiptSequences.set(year,sequence);
  const student = studentById(row.studentId);
  payment.receipt = Object.freeze({number,caseId,paymentId,sourceId:fee.sourceId,version:fee.version,student:student.name,
    ...(visa ? {applicant:visa.applicant,subclass:visa.subclass} : {}),
    english:student.english || '',studentId:row.studentId,cycleId:row.cycleId,fee:fee.name,feeId:fee.id,date:payment.date,
    method:FIN_CLIENT_METHODS[payment.method][0],methodCode:payment.method,currency:payment.currency,amount:payment.actual,
    base:payment.base,gst:payment.gst,issuedAt:FIN_DATE,actor:finBillingActor(),issuer:'AAIE Demonstration',abn:'00 000 000 000'});
  return payment.receipt;
}

function finBillingRefunded(payment) { return payment.refunds.reduce((sum,refund)=>sum+refund.amount,0); }
function finBillingShare(amount,total,share) {
  return Number((2n*BigInt(amount)*BigInt(share)+BigInt(total))/(2n*BigInt(total)));
}

function finRecordRefund(caseId,paymentId,data,file,key) {
  finBillingRequire();
  const {payment} = finBillingPayment(caseId,paymentId);
  const amount = finBillingMinor(data.amount,'退款金额');
  const date = finBillingRefundTime(data.date,data.offset || '');
  if (date.slice(0,10) < payment.date) throw new Error('实际退款日期不能早于原收款日期。');
  const reason = finBillingText(data.reason);
  if (!reason || reason.length > 1000) throw new Error('请填写退款原因，最多 1000 字。');
  const evidence = finBillingEvidence(file);
  const payload = {caseId,paymentId,amount,date,reason,evidence:evidence.name,size:evidence.size};
  return finBillingOnce(key,payload,()=>{
    const cumulative = finBillingRefunded(payment) + amount;
    if (payment.legacyRefundNeedsReview) throw new Error('此笔收款存在缺少明细的历史实退，请先核对。');
    if (cumulative > payment.actual) throw new Error('退款金额超过当前可退余额。');
    const difference = field=>finBillingShare(cumulative,payment.actual,payment[field]) - payment.refunds.reduce((sum,refund)=>sum+refund[field],0);
    const gst = difference('gst');
    const refund = {id:finBillingUID('RF'),amount,gst,base:payment.currency === 'AUD' ? amount-gst : difference('base'),
      currency:payment.currency,date,reason,evidence,actor:finBillingActor(),status:'paid',recordedAt:FIN_DATE};
    payment.refunds.push(refund);
    return refund;
  });
}

function finBillingHistoricalOwner(studentId) {
  const student = studentById(studentId);
  const detail = student && stuDetail(studentId);
  if (!detail) throw new Error('请选择可见学生。');
  return {student,detail};
}

function finBillingHistoricalRow(studentId,id) {
  const record = finBillingHistoryFor(studentId).find(row=>row.id === id);
  if (!record) throw new Error('历史收款记录不存在或属于其他学生。');
  return record;
}

function finBillingHistoryNote(row, action) {
  row.events.push({action,date:FIN_DATE,actor:finBillingActor()});
}

function finBillingVisa(studentId,cycleId,visaId) {
  if (!visaId || typeof aaieAdmissionContext !== 'function') return null;
  return aaieAdmissionContext(studentId,String(cycleId))?.record.visas.find(visa=>String(visa.id) === String(visaId));
}

function finSaveHistorical(studentId,data,file) {
  finBillingRequire('history');
  const {student,detail} = finBillingHistoricalOwner(studentId);
  const cycle = finBillingCycle(student,detail,data.cycleId);
  if (!cycle || !Object.hasOwn(FIN_HISTORICAL_KINDS,data.kind)) throw new Error('请选择原申请周期和收费类别。');
  const source = finBillingText(data.source);
  if (source.length < 10 || source.length > 2000) throw new Error('核对来源说明须为 10 至 2000 字。');
  if (!Object.hasOwn(FIN_HISTORICAL_CONTRACT,data.contractState)) throw new Error('请选择历史合同情况。');
  if (!['1','0'].includes(data.claimed)) throw new Error('请选择实际收款确认状态。');
  const currency = finBillingText(data.currency);
  if (!['','AUD','CNY'].includes(currency)) throw new Error('历史实收只支持 AUD 或 CNY。');
  const method = finBillingText(data.method);
  if (method && !Object.hasOwn(FIN_CLIENT_METHODS,method)) throw new Error('请选择有效付款方式。');
  const date = data.date ? finBillingDate(data.date,'收款日期') : '';
  if (date > FIN_DATE) throw new Error('实际收款日期不能在未来。');
  const visaId = finBillingText(data.visaId);
  if (visaId && (data.kind !== 'student_visa' || !finBillingVisa(studentId,cycle.id,visaId))) throw new Error('签证案件与学生或周期不一致。');
  const actual = finBillingMinor(data.actual,'实际到账',{empty:true});
  const agreed = finBillingMinor(data.agreed,'历史议定金额',{empty:true,zero:true});
  const settled = finBillingMinor(data.settled,'已结算 AUD',{empty:true,zero:true});
  const evidence = file?.name ? finBillingEvidence(file) : null;
  const previous = finBillingHistoryFor(studentId,cycle.id).find(row=>row.kind === data.kind);
  if (previous?.status === 'confirmed') throw new Error('历史收款已确认，可追加凭证。');
  if ((previous && (previous.id !== data.reviewId || previous.revision !== Number(data.revision))) || (!previous && data.reviewId)) {
    throw new Error('记录或核对版本已变化，请重新打开。');
  }
  const record = previous || {id:finBillingUID('HIST'),studentId,cycleId:String(cycle.id),kind:data.kind,evidence:[],events:[],revision:0};
  Object.assign(record,{visaId,source,contractState:data.contractState,claimed:data.claimed === '1',currency,method,date,actual,agreed,settled,status:'draft',revision:record.revision+1});
  if (evidence) record.evidence.push({...evidence,kind:'payment_evidence'});
  if (!previous) FIN_BILLING.history.push(record);
  finBillingHistoryNote(record,previous ? '更新待核实资料' : '新增待核实资料');
  return record;
}

function finAttachHistorical(studentId,id,kind,file) {
  finBillingRequire('history');
  const record = finBillingHistoricalRow(studentId,id);
  if (record.status === 'cancelled') throw new Error('请重新核对后再补充凭证。');
  if (!['payment_evidence','external_receipt'].includes(kind)) throw new Error('请选择历史凭证类型。');
  const evidence = finBillingEvidence(file);
  record.evidence.push({...evidence,kind});
  finBillingHistoryNote(record,kind === 'external_receipt' ? '追加历史服务费收据' : '追加历史付款凭证');
  return record;
}

function finConfirmHistorical(studentId,id,revision,acknowledged) {
  finBillingRequire('history');
  const record = finBillingHistoricalRow(studentId,id);
  if (record.status !== 'draft' || record.revision !== Number(revision)) throw new Error('核对版本已变化或已确认。');
  if (!acknowledged) throw new Error('请确认历史金额、币种、日期及核对来源。');
  if (!record.claimed || !record.actual || !record.currency || !record.date) throw new Error('请补齐收款确认、原币、金额和日期。');
  if (FIN_CLIENT_METHODS[record.method]?.[1] !== record.currency) throw new Error('付款方式与实际到账币种不一致。');
  const {student,detail} = finBillingHistoricalOwner(studentId);
  const cycle = finBillingCycle(student,detail,record.cycleId);
  if (!cycle) throw new Error('原申请周期不存在。');
  if (record.kind === 'student_visa') {
    if (finBillingVisa(studentId,record.cycleId,record.visaId)?.subclass !== '500') throw new Error('请核实原周期的独立 500 学生签证案件。');
    if (record.contractState === 'not_required' && student.type !== '高等教育') throw new Error('请核实大学免申请服务费的教育类别。');
    const completed = detail.contracts.filter(contract=>contract.status === 'FullyExecuted'
      && finBillingContractCycle(student,detail,contract) === cycle);
    if (completed.length > 1) throw new Error('有多份有效合同，签证套餐覆盖需先核对。');
    if (completed.some(contract=>contract.service_scopes?.includes('student_visa_lodgement')
      && Number(contract.fee) === 2400 && !Number(contract.discount || 0))) {
      throw new Error('该签证已由合同套餐覆盖，请先核对历史收款。');
    }
  }
  const existing = FIN_BILLING.cases.get('CASE-' + studentId + '-' + cycle.id);
  if (existing?.fees.some(fee=>fee.kind === record.kind && !fee.cancelled)) throw new Error('已有同项正式收费，请先对账。');
  if (record.settled !== null && record.agreed === null) throw new Error('AUD 分配缺少历史议定金额。');
  if (record.settled !== null && record.currency === 'CNY') throw new Error('人民币保留原币，本入口不登记 AUD 结算。');
  if (record.settled !== null && (record.settled > record.agreed || record.settled > record.actual)) {
    throw new Error('AUD 结算金额超过历史议定或实际到账金额。');
  }
  const row = finBillingEnsureCase(student,cycle);
  Object.assign(record,{status:'confirmed',revision:record.revision+1,caseId:row.id,paymentId:finBillingUID('HIST-PAY')});
  finBillingHistoryNote(record,'确认历史实际收款');
  return record;
}

function finCancelHistorical(studentId,id,revision) {
  finBillingRequire('admin');
  const record = finBillingHistoricalRow(studentId,id);
  if (record.status !== 'draft' || record.revision !== Number(revision)) throw new Error('仅可取消当前待核实版本。');
  Object.assign(record,{status:'cancelled',revision:record.revision+1});
  finBillingHistoryNote(record,'取消本次核对');
  return record;
}

function finBillingMoney(amount,currency='AUD') {
  return amount == null ? '待核实' : finMoney(amount,currency);
}

function finBillingMoneyInput(label,name,value='', required=true) {
  return '<label>' + esc(label) + '<input name="' + esc(name) + '" type="number" step="0.01" min="0" value="' + esc(value) + '" ' + (required ? 'required' : '') + '></label>';
}

function finBillingSelect(label,name,items,value='', required=true) {
  const options = items.map(([id,text])=>'<option value="'+esc(id)+'"'+(String(value) === String(id) ? ' selected' : '')+'>'+esc(text)+'</option>').join('');
  return '<label>'+esc(label)+'<select name="'+esc(name)+'"'+(required?' required':'')+'>'+options+'</select></label>';
}

function finBillingFileInput(label='付款凭证',required=true) {
  return '<label class="wide">'+esc(label)+'<input type="file" name="evidence" accept=".pdf,.png,.jpg,.jpeg"'+(required?' required':'')+'></label>';
}

function finBillingDocument(label,evidence) {
  if (!evidence) return '待补充';
  if (!evidence.url && evidence.file instanceof Blob) evidence.url = URL.createObjectURL(evidence.file);
  const download = evidence.url ? '<a class="btn small" download="'+esc(evidence.name)+'" href="'+esc(evidence.url)+'">下载原件</a>' : '';
  return finButton(label,()=>{
    const image = evidence.url && evidence.type.startsWith('image/') ? '<img src="'+esc(evidence.url)+'" style="max-width:100%;height:auto" alt="'+esc(evidence.name)+'">' : '';
    openDialog(label,'<p><strong>'+esc(evidence.name)+'</strong> · '+esc(evidence.type)+' · '+esc(evidence.size)+' B</p>'+image,download);
  },'small');
}

function finBillingReceiptPDF(receipt) {
  const plain = value=>String(value).replace(/[^\x20-\x7E]/g,'').replace(/[()\\]/g,'\\$&');
  const lines = [receipt.issuer + ' | DEMONSTRATION RECEIPT', 'ABN ' + receipt.abn, 'Receipt ' + receipt.number,
    'Student ' + receipt.studentId + ' ' + receipt.english, 'Cycle ' + receipt.cycleId + '   Authority ' + receipt.sourceId,
    'Received on ' + receipt.date + ' by ' + receipt.methodCode, 'Actual ' + receipt.currency + ' ' + (receipt.amount/100).toFixed(2),
    'Allocated AUD ' + (receipt.base/100).toFixed(2) + '   GST AUD ' + (receipt.gst/100).toFixed(2),
    ...(receipt.applicant ? ['Visa ' + receipt.subclass + '   Applicant ' + receipt.applicant] : []), 'Issued ' + receipt.issuedAt];
  const stream = 'BT /F1 14 Tf 50 790 Td 23 TL ' + lines.map(line=>'('+plain(line)+') Tj').join(' T* ') + ' ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object,index)=>{
    const offset = pdf.length;
    pdf += (index+1)+' 0 obj\n'+object+'\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n ').join('\n')
    +'\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return new Blob([pdf],{type:'application/pdf'});
}

function finBillingReceiptPreview(receipt) {
  const url = URL.createObjectURL(finBillingReceiptPDF(receipt));
  const details = [['开具方',receipt.issuer + ' · ABN ' + receipt.abn],['学生',receipt.student + ' · ' + receipt.studentId],
    ['原申请周期',receipt.cycleId],['收费项目',receipt.fee+' · '+receipt.feeId],['收费依据',receipt.sourceId+' · '+receipt.version],
    ...(receipt.applicant ? [['实际签证申请人',receipt.applicant+' · '+receipt.subclass]] : []),
    ['到账日期',receipt.date],['付款方式',receipt.method],['原币到账',finBillingMoney(receipt.amount,receipt.currency)],
    ['分配基础费',finBillingMoney(receipt.base)],['GST',finBillingMoney(receipt.gst)],['签发',receipt.issuedAt+' · '+receipt.actor]];
  openDialog('收据 '+receipt.number,'<p>演示收据 · 签发时快照</p>' + finTable(['项目','快照'],details.map(row=>row.map(esc))),
    '<a class="btn primary" download="'+esc(receipt.number)+'.pdf" href="'+esc(url)+'">下载收据 PDF</a>');
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function finBillingLocation(tab,id='',sub='') {
  return ['revenue',tab,id,sub].filter(Boolean).map(encodeURIComponent).join('/');
}

function finBillingGoto(tab,id='',sub='') { location.hash = finBillingLocation(tab,id,sub); }
function finBillingStudentLabel(row) {
  const student = studentById(row.studentId);
  return student ? student.name + ' · ' + student.id : row.studentId;
}

function finBillingStudentLink(student,cycle) {
  if (!finCan('revenue') || !student) return '';
  const cycleId = typeof cycle === 'object' ? cycle?.id : cycle;
  return link('收费与佣金档案',finBillingLocation('cases',student.id,cycleId || ''),'small');
}

function finContractRevenueLink(student,detail,contract) {
  if (!finCan('revenue') || !student || !detail) return '';
  const cycle = finBillingContractCycle(student,detail,contract);
  if (!cycle) return '';
  const row = FIN_BILLING.cases.get('CASE-'+student.id+'-'+cycle.id);
  if (!row?.fees.some(fee=>fee.sourceId===contract.id)) {
    if (!detail.contracts.includes(contract) || !finSyncContract(student,detail,contract)) return '';
  }
  return finBillingLocation('cases','CASE-'+student.id+'-'+cycle.id);
}

function finBillingNav(row=null, tab='') {
  const tabs = Object.entries(FIN_BILLING_TABS).map(([key,label])=>link(label,finBillingLocation(key,row?.id),key === tab ? 'small primary' : 'small'));
  return '<nav class="head-actions" aria-label="客户财务">'+tabs.join('')+'</nav>';
}

function finBillingRecordsHTML(headers,rows,empty='暂无记录。') {
  return rows.length ? finTable(headers,rows) : '<p class="muted">'+esc(empty)+'</p>';
}

function finBillingWriteNote(authorized = true) {
  return authorized && !finCan('desktop') ? '<p class="muted">当前视图可查看和筛选记录。请在桌面视图办理。</p>' : '';
}

function finBillingPaymentForm(row,fee) {
  const totals = finBillingFeeTotals(row,fee);
  const token = 'client-payment-' + ++FIN_BILLING.form;
  const methods = Object.entries(FIN_CLIENT_METHODS).map(([id,[label,currency,basis]])=>[id,label+' · '+currency+' · GST '+basis/100+'%']);
  finForm('登记客户收款', '<p class="wide">'+esc(fee.name)+' · 未收 '+esc(finBillingMoney(totals.outstanding))+'</p>'
    + finBillingSelect('付款方式','method',[['','请选择'],...methods])
    + finBillingSelect('实际到账币种','currency',[['','请选择'],['AUD','AUD 澳元'],['CNY','CNY 人民币']])
    + finBillingMoneyInput('实际到账金额','amount') + finBillingMoneyInput('本次服务费（AUD）','base')
    + inputField('收款日期','date',FIN_DATE,{type:'date',required:true}) + inputField('交易参考（选填）','reference')
    + finBillingFileInput() + '<p class="wide muted">澳元实际到账等于本次服务费加 GST。微信和支付宝以人民币登记实际到账。</p>',
    async (data,form)=>{
      const file = await finBillingCheckedFile(form.querySelector('[name="evidence"]').files[0]);
      const payment = finRecordPayment(row.id,fee.id,data,file,token);
      if (typeof audit === 'function') audit('确认并分配客户收款 · '+payment.id,row.studentId);
      finBillingGoto('receipts',row.id,payment.id);
      return '客户收款已保存并分配。';
    },'保存收款');
}

function finBillingRefundForm(row,payment) {
  const token = 'client-refund-' + ++FIN_BILLING.form;
  const remaining = payment.actual-finBillingRefunded(payment);
  finForm('登记退款','<p class="wide">原收款 '+esc(payment.id)+' · 可退 '+esc(finBillingMoney(remaining,payment.currency))+'</p>'
    + finBillingMoneyInput('实际退款金额（'+payment.currency+'）','amount')
    + inputField('实际退款时间（墨尔本）','date',FIN_DATE+'T09:00',{type:'datetime-local',required:true})
    + finBillingSelect('夏令时偏移（重复时段选填）','offset',[['','自动'],['+10:00','AEST · UTC+10'],['+11:00','AEDT · UTC+11']],'',false)
    + inputField('退款原因','reason','',{textarea:true,required:true,wide:true}) + finBillingFileInput('退款凭证')
    + '<p class="wide muted">请登记已经完成的退款。</p>',
    async (data,form)=>{
      const file = await finBillingCheckedFile(form.querySelector('[name="evidence"]').files[0]);
      const refund = finRecordRefund(row.id,payment.id,data,file,token);
      if (typeof audit === 'function') audit('登记已完成退款 · '+refund.id,row.studentId);
      finBillingGoto('receipts',row.id,payment.id);
      return '退款已登记。';
    },'确认登记退款');
}

function finBillingIssueForm(row,payment) {
  finForm('签发客户收据','<p class="wide">将为 '+esc(payment.id)+' 的 '+esc(finBillingMoney(payment.actual,payment.currency))
    +' 实际到账签发一份收据。</p><label class="wide"><input type="checkbox" name="ack" value="1" required> 已核对原始到账及收费依据</label>',
    data=>{
      if (!data.ack) throw new Error('请先核对到账及收费依据。');
      const receipt = finIssueReceipt(row.id,payment.id);
      if (typeof audit === 'function') audit('签发客户收据 · '+receipt.number,row.studentId);
      return '已签发收据 '+receipt.number;
    },'正式签发');
}

function finBillingFeeSource(row,fee) {
  const source = esc(fee.sourceId)+' · '+esc(fee.version);
  if (fee.visaId) {
    const destination = 'admissions/'+encodeURIComponent(row.studentId)+'/visa/'+encodeURIComponent(row.cycleId);
    return link('签证案件',destination,'small')+' <small>'+source+'</small>';
  }
  return fee.kind === 'client_service' && finCan('contract')
    ? link('查看合同','contracts/signing/'+encodeURIComponent(fee.sourceId),'small')+' <small>'+source+'</small>' : source;
}

function finBillingFeeTable(items,showOwner=false) {
  const headers = ['收费项目','标准基础费','折扣','应收基础费','累计已分配','未收基础费','净收基础费／GST','状态','操作'];
  if (showOwner) headers.unshift('学生／原周期');
  return finBillingRecordsHTML(headers,items.map(({row,fee,totals})=>{
    const payment = totals.outstanding && finBillingCanWrite() && !fee.cancelled
      ? finButton('登记收款',()=>finBillingPaymentForm(row,fee),'small primary') : '';
    const item = [esc(fee.name)+'<br><small>'+finBillingFeeSource(row,fee)+'</small>',finBillingMoney(fee.standard),finBillingMoney(fee.discount),
      finBillingMoney(fee.base),finBillingMoney(totals.received),finBillingMoney(totals.outstanding),
      finBillingMoney(totals.netBase)+' / '+finBillingMoney(totals.netGst),badge(fee.cancelled?'已取消':totals.status),
      payment+link('查看到账',finBillingLocation('receipts',row.id),'small')];
    if (showOwner) item.unshift(link(esc(finBillingStudentLabel(row)),finBillingLocation('cases',row.id),'small')+'<br><small>周期 '+esc(row.cycleId)+'</small>');
    return item;
  }), '当前筛选下没有应收费项。');
}

function finBillingCashSummary(rows) {
  const {start,end} = FIN_BILLING.filters;
  const totals = new Map();
  const add = (date,currency,actual,base,gst,refund) => {
    if ((start && date < start) || (end && date > end)) return;
    if (!totals.has(currency)) totals.set(currency,{received:0,refunds:0,base:0,gst:0});
    const total = totals.get(currency);
    total[refund?'refunds':'received'] += actual;
    total.base += (refund ? -1 : 1)*base;
    total.gst += (refund ? -1 : 1)*gst;
  };
  for (const row of rows) for (const payment of row.payments) {
    add(payment.date,payment.currency,payment.actual,payment.base,payment.gst,false);
    for (const refund of payment.refunds) add(refund.date.slice(0,10),refund.currency,refund.amount,refund.base,refund.gst,true);
  }
  const filter = finButton('筛选生效日期',()=>finForm('筛选账务生效日期',
    inputField('开始日期','start',start,{type:'date'})+inputField('结束日期','end',end,{type:'date'}),data=>{
      if (data.start) finBillingDate(data.start,'开始日期');
      if (data.end) finBillingDate(data.end,'结束日期');
      if (data.start && data.end && data.start > data.end) throw new Error('开始日期须早于或等于结束日期。');
      Object.assign(FIN_BILLING.filters,{start:data.start,end:data.end});
      return '已筛选账务日期。';
    },'应用筛选'),'small');
  return finCard('实收退款汇总','<p class="muted">'+esc(start||'不限开始日期')+' 至 '+esc(end||'不限结束日期')+'</p>'
    +finBillingRecordsHTML(['原币','累计实收','实际退款','原币净收','净基础费（AUD）','净 GST（AUD）'],
      [...totals.entries()].sort().map(([currency,values])=>[esc(currency),finBillingMoney(values.received,currency),
        finBillingMoney(values.refunds,currency),finBillingMoney(values.received-values.refunds,currency),finBillingMoney(values.base),finBillingMoney(values.gst)]),
      '所选日期内暂无正式实收或退款。'),filter);
}

function finBillingChargesPage(rows,row) {
  const active = FIN_BILLING.filters.billingState;
  const items = rows.flatMap(entry=>entry.fees.map(fee=>({row:entry,fee,totals:finBillingFeeTotals(entry,fee)})))
    .filter(item=>(!active || (active === 'open' ? item.totals.outstanding : !item.totals.outstanding)) && !item.fee.cancelled);
  const filter = finButton('筛选收费状态',()=>finForm('筛选收费状态',
    finBillingSelect('收费状态','filter',[['','全部'],['open','未收／部分收款'],['closed','已收清']],active,false),
    data=>{ FIN_BILLING.filters.billingState = data.filter; },'应用筛选'),'small');
  return finHeader(row?'个案客户收费':'客户收费',row?finBillingStudentLabel(row)+' · 原周期 '+row.cycleId:'查看应收服务费、实收分配及退款后的净额。',finBillingNav(row,'billing'))
    +finBillingWriteNote()+finBillingCashSummary(rows)+finCard('收费明细',finBillingFeeTable(items,!row),filter);
}

function finBillingPaymentDetail(row,payment) {
  const {fee} = finBillingPayment(row.id,payment.id);
  const total = finBillingRefunded(payment);
  const preview = payment.receipt ? finButton('查看收据快照',()=>finBillingReceiptPreview(payment.receipt),'small')
    : finBillingCanWrite() ? finButton('签发客户收据',()=>finBillingIssueForm(row,payment),'small primary') : '';
  const refund = finBillingCanWrite() && payment.actual > total && !payment.legacyRefundNeedsReview
    ? finButton('登记退款',()=>finBillingRefundForm(row,payment),'small') : '';
  const fields = [['收费项目',esc(fee.name)+' · '+esc(fee.id)],['收费依据',finBillingFeeSource(row,fee)],
    ['到账日期',esc(payment.date)],['原币实际到账',finBillingMoney(payment.actual,payment.currency)],
    ['AUD 基础费／GST',finBillingMoney(payment.base)+' / '+finBillingMoney(payment.gst)],
    ['付款方式',esc(FIN_CLIENT_METHODS[payment.method][0])],['交易参考',esc(payment.reference || '未填写')],
    ['付款凭证',finBillingDocument(payment.evidence.name,payment.evidence)],['登记人',esc(payment.actor)],
    ['正式收据',esc(payment.receipt?.number || '待签发')],['累计实退',finBillingMoney(total,payment.currency)],
    ['可退余额',payment.legacyRefundNeedsReview?'历史实退待核对':finBillingMoney(payment.actual-total,payment.currency)]];
  const refundRows = [...payment.refunds].reverse().map(item=>[esc(item.id),finBillingMoney(item.amount,item.currency),esc(item.date.replace('T',' ')),
    esc(item.reason),esc(item.actor),esc(item.recordedAt),finBillingDocument('查看退款凭证',item.evidence)]);
  return finHeader('客户收款 '+payment.id,finBillingStudentLabel(row)+' · 原周期 '+row.cycleId,
    link('返回到账记录',finBillingLocation('receipts',row.id),'small')+finBillingNav(row,'receipts'))
    +finBillingWriteNote()+finCard('到账与收据',finTable(['项目','明细'],fields),preview+refund)
    +finCard('实退明细',finBillingRecordsHTML(['退款编号','原币金额','墨尔本退款时间','原因','登记人','登记日期','凭证'],refundRows,'本笔到账暂无退款。'));
}

function finBillingPaymentsPage(rows,row,sub,tab) {
  if (row && sub) {
    const payment = row.payments.find(item=>item.id===sub);
    if (payment) return finBillingPaymentDetail(row,payment);
    return finHeader('未找到收款','请核对付款和个案归属。',finBillingNav(row,tab));
  }
  const refunds = tab === 'refunds';
  const records = rows.flatMap(entry=>entry.payments.flatMap(payment=>refunds
    ? payment.refunds.map(refund=>({row:entry,payment,refund})) : [{row:entry,payment}]));
  records.sort((left,right)=>(right.refund?.date||right.payment.date).localeCompare(left.refund?.date||left.payment.date));
  const headings = refunds ? ['学生／原周期','原付款','退款编号','实际退款','墨尔本退款时间','原因','登记人','凭证']
    : ['学生／原周期','付款编号','收款日期','实际到账','AUD 分配／GST','付款凭证','正式收据','退款'];
  const items = records.map(({row,payment,refund})=>{
    const owner = esc(finBillingStudentLabel(row))+'<br><small>周期 '+esc(row.cycleId)+'</small>';
    const original = link(payment.id,finBillingLocation('receipts',row.id,payment.id),'small');
    if (refunds) return [owner,original,esc(refund.id),finBillingMoney(refund.amount,refund.currency),esc(refund.date.replace('T',' ')),
      esc(refund.reason),esc(refund.actor),finBillingDocument('退款凭证',refund.evidence)];
    return [owner,original,esc(payment.date),finBillingMoney(payment.actual,payment.currency),finBillingMoney(payment.base)+' / '+finBillingMoney(payment.gst),
      finBillingDocument('查看凭证',payment.evidence),payment.receipt
        ? finButton(payment.receipt.number,()=>finBillingReceiptPreview(payment.receipt),'small') : badge('待签发'),
      payment.refunds.length ? payment.refunds.length+' 笔' : '—'];
  });
  return finHeader(FIN_BILLING_TABS[tab],row?finBillingStudentLabel(row)+' · 原周期 '+row.cycleId:'按原申请周期查看客户实际到账、凭证和处理结果。',finBillingNav(row,tab))
    +finBillingWriteNote()+finCard(refunds?'已登记退款':'到账记录',finBillingRecordsHTML(headings,items,
      refunds?'暂无已登记退款。':'暂无正式到账。请选择未收的收费项目登记。'),
      refunds?'':link('查看收费项',finBillingLocation('billing',row?.id),'small'));
}

function finBillingHistoryForm(student,record,preferredCycle='') {
  const detail = stuDetail(student.id);
  const cycles = stuCycles(student,detail);
  const expected = record?.revision;
  const cycleItems = cycles.map(cycle=>[cycle.id,'周期 '+cycle.id+' · '+finBillingCycleLabel(cycle.type)+' · '+(cycle.status === 'active' ? '办理中' : '历史周期')]);
  const cycle = record?.cycleId || preferredCycle || cycles.at(-1)?.id;
  const methods = Object.entries(FIN_CLIENT_METHODS).filter(([key])=>key!=='cash').map(([key,[label]])=>[key,label]);
  const major = field=>record?.[field] == null ? '' : (record[field]/100).toFixed(2);
  const cycleControl = record ? '<p class="wide">原周期 '+esc(record.cycleId)+' · '+esc(FIN_HISTORICAL_KINDS[record.kind])+'</p>'
    :finBillingSelect('原申请周期','cycleId',cycleItems,cycle)+finBillingSelect('费用类别','kind',Object.entries(FIN_HISTORICAL_KINDS));
  finForm(record ? '补充历史核对资料' : '新增历史收款核对',cycleControl
    +finBillingSelect('历史合同情况','contractState',Object.entries(FIN_HISTORICAL_CONTRACT),record?.contractState || 'historical_missing')
    +inputField('500 签证案件编号（独立签证适用）','visaId',record?.visaId || '')
    +finBillingSelect('实际收款状态','claimed',[['0','待核实'],['1','已确认收过款']],record?.claimed?'1':'0')
    +finBillingSelect('实际到账币种','currency',[['','待核实'],['AUD','AUD 澳元'],['CNY','CNY 人民币']],record?.currency || '',false)
    +finBillingMoneyInput('原币实际到账','actual',major('actual'),false)+finBillingMoneyInput('历史议定服务费（AUD）','agreed',major('agreed'),false)
    +finBillingMoneyInput('已核对 AUD 结算金额','settled',major('settled'),false)
    +inputField('实际收款日期','date',record?.date || '',{type:'date'})
    +finBillingSelect('付款方式','method',[['','待核实'],...methods],record?.method || '',false)
    +inputField('核对来源说明','source',record?.source || '',{wide:true,textarea:true,required:true})
    +finBillingFileInput('付款凭证（可后补）',false)
    +'<p class="wide muted">历史人民币到账按原币保存，AUD 结算留待核实。</p>',
    async (data,form)=>{
      const file = await finBillingCheckedFile(form.querySelector('[name="evidence"]').files[0]);
      const values = record ? {...data,cycleId:record.cycleId,kind:record.kind,reviewId:record.id,revision:expected} : data;
      const result = finSaveHistorical(student.id,values,file);
      if (typeof audit === 'function') audit('保存历史收款核对 · '+result.id,student.id);
      finBillingGoto('historical',student.id,result.id);
      return '历史资料已保存为待核实。';
    },'保存待核实资料');
}

function finBillingAttachHistoryForm(record) {
  finForm('补充历史凭证',finBillingSelect('资料类型','kind',[
    ['payment_evidence','付款凭证'],['external_receipt','历史服务费收据'],
  ])+finBillingFileInput('历史凭证'),async(data,form)=>{
    const file = await finBillingCheckedFile(form.querySelector('[name="evidence"]').files[0]);
    finAttachHistorical(record.studentId,record.id,data.kind,file);
    if (typeof audit === 'function') audit('补充历史收款凭证 · '+record.id,record.studentId);
    return '历史凭证已保存。';
  },'保存凭证');
}

function finBillingHistoryAction(record,cancel=false) {
  const revision = record.revision;
  finForm(cancel?'取消历史收款核对':'确认历史实际收款',cancel
    ? '<p class="wide">取消后可沿原记录重新核对，之前的核对及凭证仍可查看。</p>'
    : '<p class="wide">原币实际到账 '+esc(finBillingMoney(record.actual,record.currency||'AUD'))+' · '+esc(record.date||'收款日期待核实')+'</p>'
      +'<label class="wide"><input type="checkbox" name="ack" value="1" required> 已核对原始金额、币种、日期和来源</label>',data=>{
    if (cancel) finCancelHistorical(record.studentId,record.id,revision);
    else finConfirmHistorical(record.studentId,record.id,revision,data.ack==='1');
    if (typeof audit === 'function') audit((cancel?'取消历史核对 · ':'确认历史实际收款 · ')+record.id,record.studentId);
    return cancel?'本次历史核对已取消。':'历史实际收款已确认。';
  },cancel?'确认取消':'确认历史实际收款');
}

function finBillingHistoryStatus(record) {
  if (record.status === 'cancelled') return '已取消核对';
  if (record.status === 'draft') return record.claimed ? '已收款 · 待核对' : '收款待核实';
  if (record.agreed === null || record.settled === null) return '已收款 · AUD 待核对';
  return record.settled >= record.agreed ? '历史已收清' : '历史部分收款';
}

function finBillingHistoryDetail(record) {
  const student = studentById(record.studentId);
  const edit = finBillingCanWrite('history');
  const confirm = record.status === 'draft';
  const actions = (edit && record.status !== 'confirmed'
    ? finButton(record.status === 'cancelled'?'重新核对':'补充资料',()=>finBillingHistoryForm(student,record),'small') : '')
    +(edit && record.status !== 'cancelled' ? finButton('补充历史凭证',()=>finBillingAttachHistoryForm(record),'small') : '')
    +(edit && confirm ? finButton('确认历史实际收款',()=>finBillingHistoryAction(record),'small primary') : '')
    +(finBillingCanWrite('admin') && confirm ? finButton('取消本次核对',()=>finBillingHistoryAction(record,true),'small') : '');
  const fields = [['原申请周期',record.cycleId],['收费类别',FIN_HISTORICAL_KINDS[record.kind]],['核对状态',finBillingHistoryStatus(record)],
    ['实际收款确认',record.claimed?'确认收过款':'待核实'],['原币实际到账',record.currency?finBillingMoney(record.actual,record.currency):'币种待核实'],
    ['历史议定（AUD）',finBillingMoney(record.agreed)],['已结算（AUD）',finBillingMoney(record.settled)],
    ['实际收款日期',record.date || '待核实'],['付款方式',FIN_CLIENT_METHODS[record.method]?.[0] || '待核实'],
    ['原合同情况',FIN_HISTORICAL_CONTRACT[record.contractState]],['核对来源',record.source],['系统收据','未生成']];
  if (record.kind === 'student_visa') fields.push(['独立签证案件编号',record.visaId || '待核实']);
  if (record.paymentId) fields.push(['历史到账编号',record.paymentId]);
  const evidenceRows = ['payment_evidence','external_receipt'].flatMap(kind=>{
    const label = kind==='payment_evidence'?'付款凭证':'历史服务费收据';
    const documents = record.evidence.filter(item=>item.kind===kind);
    return documents.length?documents.map(item=>[esc(label),finBillingDocument(item.name,item)]):[[esc(label),'待补充']];
  });
  return finHeader('历史收款核对 '+record.id,student.name+' · '+student.id,
    link('返回学生历史收款',finBillingLocation('historical',record.studentId),'small')+link('返回收费档案',finBillingLocation('cases',record.studentId,record.cycleId),'small'))
    +finBillingWriteNote(finCan('history'))+finCard('核对资料',finTable(['项目','记录'],fields.map(row=>row.map(esc))),actions)
    +finCard('凭证与收据',finTable(['类型','原件'],evidenceRows))
    +finCard('办理历史',finTable(['动作','操作人','业务日期'],[...record.events].reverse().map(event=>[esc(event.action),esc(event.actor),esc(event.date)])));
}

function finBillingHistoryPage(row,id,sub) {
  const studentId = row?.studentId || id;
  const student = studentId ? studentById(studentId) : null;
  if (sub?.startsWith('HIST-')) {
    const record = finBillingHistoryFor(studentId).find(item=>item.id === sub && (!row || row.cycleId===item.cycleId));
    return record && student ? finBillingHistoryDetail(record) : finHeader('历史收款不存在','核对记录需属于当前学生及原申请周期。',finBillingNav(row,'historical'));
  }
  const students = DEMO.students.map(item=>[item.id,item.name+' · '+item.id]);
  const search = finButton('选择学生',()=>finForm('查询历史收款',finBillingSelect('学生','student',[['','全部可见学生'],...students],studentId,false),
    data=>{ finBillingGoto('historical',data.student); },'打开'),'small');
  const create = student && finBillingCanWrite('history') ? finButton('新增历史收款核对',()=>finBillingHistoryForm(student,null,row?.cycleId || sub),'small primary') : '';
  const history = finBillingHistoryFor(studentId,row?.cycleId || sub).filter(record=>studentById(record.studentId));
  const items = history.map(record=>[esc(studentById(record.studentId).name),'周期 '+esc(record.cycleId),esc(FIN_HISTORICAL_KINDS[record.kind]),
    record.currency ? finBillingMoney(record.actual,record.currency) : '待核实',esc(record.date || '待核实'),badge(finBillingHistoryStatus(record)),
    link('打开核对',finBillingLocation('historical',row?.id || record.studentId,record.id),'small')]);
  return finHeader('历史收款核对',student ? student.name+' · '+student.id : '按学生和原申请周期核对历史实际到账。',finBillingNav(row,'historical'))
    +finBillingWriteNote(finCan('history'))+finCard('历史收款记录',finBillingRecordsHTML(['学生','原周期','费用类别','原币到账','日期','核对状态','操作'],items,
      student?'当前筛选下没有历史收款核对。':'尚无历史核对。可先选择要查询的学生。'),search+create);
}

function finBillingCycleLabel(type) {
  return {initial:'首次申请',transfer:'转学',progression:'升学',future:'未来申请',higher:'高等教育'}[type] || type || '申请';
}

function finBillingCommissionLink(studentId,cycleId) {
  const exact = String(cycleId) === '1' && ['D2026003','D2026004','D2026-FIN01'].includes(studentId);
  return link(exact?'本轮佣金依据':'学校与机构佣金','revenue/direct'+(exact?'/'+encodeURIComponent(studentId):''),'small');
}

function finBillingAdmissions(row) {
  if (typeof aaieAdmissionContext !== 'function') return '';
  const ctx = aaieAdmissionContext(row.studentId,row.cycleId);
  const record = ctx?.record;
  if (!record) return '';
  const final = record.acceptances.find(item=>item.status === 'active');
  const school = record.offers.find(item=>item.id === final?.offerId)?.name;
  const evidenceRows = record.payments.map(payment=>{
    const acceptance = record.acceptances.find(item=>item.id === payment.finalId);
    const owner = record.offers.find(item=>item.id === acceptance?.offerId)?.name;
    let status = '历史或未归属';
    if (payment.status === 'pending-review') status = '待上传审核';
    else if (acceptance && acceptance === final) status = final.paid === payment.id ? '已确认为当前依据' : '当前依据待确认';
    else if (acceptance?.paid === payment.id) status = '旧录取已确认';
    return [esc(payment.category),esc(owner || '未绑定最终录取'),esc(payment.date || '待核实'),esc(payment.amount ? payment.currency+' '+payment.amount : '金额待核实'),esc(payment.file || '无附件'),badge(status)];
  });
  const toAdmissions = typeof aaieAdmissionCanView === 'function' && aaieAdmissionCanView('offers')
    ? link('查看录取与付款',aaieAdmissionRoute(ctx,'offers'),'small') : '';
  return finCard('录取付款证据', '<p>'+esc(school ? school+' · '+(final.paid?'付款已确认':'付款待确认') : '本周期尚无最终录取。')+'</p>'
    +finBillingRecordsHTML(['付款类别','录取依据','付款日期','学校付款金额','凭证','确认状态'],evidenceRows,'暂无学校付款记录。'),toAdmissions);
}

function finBillingSingleCase(row) {
  const student = studentById(row.studentId);
  const cycle = finBillingCycle(student,stuDetail(student.id),row.cycleId);
  const gross = row.fees.reduce((sum,fee)=>sum+finBillingFeeTotals(row,fee).outstanding,0);
  const history = finBillingHistoryFor(row.studentId,row.cycleId);
  const actions = link('返回收费档案',finBillingLocation('cases'),'small')+finBillingNav(row,'cases');
  const notes = Object.entries(row.issues).map(([id,note])=>'<p><strong>'+esc(id)+'</strong> · '+esc(note)+'</p>').join('');
  const histories = history.map(record=>[esc(FIN_HISTORICAL_KINDS[record.kind]),badge(finBillingHistoryStatus(record)),
    link('查看历史收款',finBillingLocation('historical',row.id,record.id),'small')]);
  const feeRows = row.fees.map(fee=>({row,fee,totals:finBillingFeeTotals(row,fee)}));
  return finHeader('收费与佣金档案',student.name+' · '+student.id+' · 原周期 '+row.cycleId+' · '+finBillingCycleLabel(row.type),actions)
    +finBillingWriteNote()+finCard('档案概要',finTable(['档案编号','周期状态','未收基础费','正式实收记录'],[[esc(row.id),
      badge(cycle?.status==='active'?'办理中':'历史周期'),finBillingMoney(gross),String(row.payments.length)+' 笔']])+notes,
      link('其他申请周期',finBillingLocation('cases',row.studentId),'small')+finBillingCommissionLink(row.studentId,row.cycleId))
    +finCard('收费项目',finBillingFeeTable(feeRows)) + finBillingAdmissions(row)
    +finCard('历史收款', finBillingRecordsHTML(['收费类别','核对状态','操作'],histories),link('历史收款核对',finBillingLocation('historical',row.id),'small'));
}

function finBillingCaseList(rows,id,sub) {
  const student = id ? studentById(id) : null;
  const matches = row=>(!id || row.studentId===id) && (!sub || row.cycleId===sub);
  const scoped = rows.filter(matches);
  if (student && sub && scoped.length === 1) return finBillingSingleCase(scoped[0]);
  const filters = FIN_BILLING.filters;
  const query = filters.caseQuery.toLowerCase();
  const filter = finButton('筛选档案',()=>finForm('筛选收费档案',inputField('学生姓名、学生编号或档案编号','query',filters.caseQuery)
    +finBillingSelect('申请周期状态','status',[['','全部'],['active','办理中'],['closed','已关闭']],filters.caseState,false),data=>{
      Object.assign(filters,{caseQuery:finBillingText(data.query),caseState:data.status});
    },'应用筛选'),'small');
  const selected = scoped.filter(row=>{
    const owner = studentById(row.studentId);
    const cycle = finBillingCycle(owner,stuDetail(owner.id),row.cycleId);
    return (!query || [owner.name,owner.english,owner.id,row.id].some(value=>String(value || '').toLowerCase().includes(query)))
      && (!filters.caseState || cycle?.status===filters.caseState);
  });
  const items = selected.map(row=>{
    const owner = studentById(row.studentId);
    const cycle = finBillingCycle(owner,stuDetail(owner.id),row.cycleId);
    const due = row.fees.reduce((sum,fee)=>sum+finBillingFeeTotals(row,fee).outstanding,0);
    return [esc(finBillingStudentLabel(row)),esc(row.cycleId+' · '+finBillingCycleLabel(row.type)),esc(row.id),
      badge(cycle?.status==='active'?'办理中':'历史周期'),finBillingMoney(due),link('打开档案',finBillingLocation('cases',row.id),'small')];
  });
  const criteria = filters.caseQuery || filters.caseState ? '<p class="muted">筛选 '+esc([filters.caseQuery,filters.caseState==='active'?'办理中':filters.caseState==='closed'?'已关闭':''].filter(Boolean).join(' · '))+'</p>' : '';
  const other = student ? link('返回全部档案',finBillingLocation('cases'),'small')+
    link('历史收款核对',finBillingLocation('historical',student.id,sub),'small')+
    (sub ? finBillingCommissionLink(student.id,sub) : '') : filter;
  return finHeader('收费与佣金档案',student ? student.name+' · '+student.id+(sub?' · 原周期 '+sub:'') : '按学生和申请周期查找收费项目与入学证据。',finBillingNav(null,'cases'))
    +finBillingWriteNote()+finCard('收费档案',criteria+finBillingRecordsHTML(['学生','原申请周期','档案编号','周期状态','未收基础费','操作'],items,
      student?'当前学生／周期尚无可见收费档案。已签合同及财务依据核对通过后可回查。':'当前筛选下没有收费档案。'),other)
    +(student && sub ? finBillingAdmissions({studentId:student.id,cycleId:String(sub)}) : '');
}

function finBillingPage(tab='cases',id='',sub='') {
  if (!finCan('revenue')) return typeof denied === 'function' ? denied() : finHeader('无权访问','请使用具备收入与佣金权限的员工角色。');
  const rows = finBillingCases();
  const row = rows.find(item=>item.id===id);
  const student = id ? studentById(id) : null;
  if (id && !row && !student) return finHeader('记录不存在','请核对档案或学生编号。',finBillingNav());
  if (tab === 'cases') return row ? finBillingSingleCase(row) : finBillingCaseList(rows,id,sub);
  const scope = row ? [row] : student ? rows.filter(item=>item.studentId===student.id) : rows;
  if (tab === 'billing') return finBillingChargesPage(scope,row);
  if (tab === 'historical') return finBillingHistoryPage(row,id,sub);
  return finBillingPaymentsPage(scope,row,sub,tab);
}
