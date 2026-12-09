const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const enabled = new Set(['admin', 'revenue', 'pilot', 'desktop']);
const ctx = vm.createContext({
    FIN_DATE: '2026-12-09',
    finCan: capability => enabled.has(capability),
    btoa: source => Buffer.from(source, 'ascii').toString('base64'),
    esc: value => String(value ?? ''),
    finMoney: cents => String(cents / 100),
    finHeader: (title, description, actions) => [title, description, actions].join(' '),
    finTable: (headers, rows) => headers.join(' ') + rows.flat().join(' '),
    finCard: (title, body, actions) => [title, body, actions].join(' '),
    finButton: label => label,
    inputField: label => label,
    link: (label, route) => label + ' #' + route,
    badge: value => String(value),
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'third-intake-commission.js'), 'utf8'), ctx);
const test = expression => vm.runInContext(expression, ctx);
const source = "'D2026-FIN01'";

assert.throws(() => test("finCommissionForecast('D2026003')"), /转学/);
assert.equal(test(`finCommissionForecast(${source}).gross`), 374000);
assert.throws(() => test("finCommissionInvoiceDraft('nsw', ['NSW-FIN'], '')"), /仅/);
assert.throws(() => test("finCommissionIssueAct({payer:'act',stage:'draft'})"), /初始/);
assert.throws(() => test("finCommissionAssertAllocation([{id:'line',gross:100,paid:0}],[[ 'line', 101]],101)"), /超/);
assert.equal(test("finCommissionAssertAllocation([{id:'line',gross:100,paid:0}],[['line', 60]],60)[0][1]"), 60);

test(`finCommissionState.forecasts[${source}] = finCommissionForecast(${source})`);
assert.throws(() => test(`finCommissionIssueSchoolClaim(${source},'exclusive')`), /申领证据/);
test(`finCommissionState.evidence[${source}] = Object.fromEntries(['agent','enrolment','paid'].map(kind=>[
  kind,{name:kind+'.pdf', student:${source},component:'EC-FIN01', payer:'toorak'}
]))`);
assert.throws(() => test(`finCommissionBatchCheck([${source},${source}],'none')`), /不同/);
assert.equal(test(`finCommissionBatchCheck([${source}],'none')[0].claim.gross`), 340000);
enabled.delete('pilot');
assert.throws(() => test(`finCommissionIssueSchoolClaim(${source},'exclusive')`), /权限/);
assert.doesNotMatch(test(`finCommissionPage('direct',${source})`), /核对并生成申领/);
enabled.add('pilot');
const claim = test(`finCommissionIssueSchoolClaim(${source},'exclusive')`);
assert.match(claim.id, /^SCLM-/);
assert.throws(() => test(`finCommissionIssueSchoolClaim(${source},'exclusive')`), /已申领/);
const claimId = JSON.stringify(claim.id);
const draft = test(`(() => {
  const result=finCommissionInvoiceDraft('toorak',[${claimId}],'QA');
  finCommissionState.drafts[result.id]=result;
  return result;
})()`);
const draftId=JSON.stringify(draft.id);
assert.throws(() => test(`finCommissionInvoiceDraft('toorak',[${claimId}],'QA')`), /已有草稿/);
test("finCommissionState.payers.toorak.billingRev++");
assert.throws(() => test(`finCommissionCreateInvoice(finCommissionState.drafts[${draftId}])`), /重新预览/);
test(`finCommissionState.drafts[${draftId}].billingRev = finCommissionState.payers.toorak.billingRev`);
const invoice = test(`finCommissionCreateInvoice(finCommissionState.drafts[${draftId}])`);
const invoiceId=JSON.stringify(invoice.id);
assert.equal(test(`finCommissionState.claims[${claimId}].invoice`), invoice.id);
assert.throws(() => test(`finCommissionCreateInvoice(finCommissionState.drafts[${draftId}])`), /已经签发/);
assert.match(test(`finCommissionPage('invoices',${invoiceId})`), /确认机构收件/);
const pdf=test(`finCommissionPdf('Demo',finCommissionState.invoices[${invoiceId}])`);
assert.match(pdf,/^%PDF-1\.4/);
assert.match(pdf,/AUD 3740\.00/);
assert.equal(pdf.slice(Number(pdf.match(/startxref\n(\d+)/)[1]),-1).startsWith('xref'), true);
const sampleCsv = 'gross_commission_cents,student_reference\n1000,"Lin, Iris"';
assert.equal(test(`finCommissionCsv(${JSON.stringify(sampleCsv)}).rows[0].student_reference`), 'Lin, Iris');
assert.match(test("finCommissionPage('master','MA-DEMO-01')"), /确认匹配/);
assert.match(test("finCommissionPage('reconciliation','vic')"), /登记 RCTI 原件/);
assert.match(test("finCommissionPage('rules','nsw')"), /核对 NSW 合同条款/);
assert.match(test("finCommissionPage('direct','school-batch')"), /历史申领/);
assert.match(test("finCommissionPage('rules','school','academic')"), /核对 K–12 年度/);
assert.match(test("finCommissionPage('rules','vic','academic')"), /独立语言/);
assert.equal(test("finCommissionNextYear('2024-02-29')"),'2025-02-28');
assert.throws(() => test(`finCommissionReadManual({
    description:'Manual',detail:'',quantity:'1',price:'5',days:'15',student:'D2026004',manualGst:'none'
},finCommissionState.payers.toorak)`), /本校学生/);
test(`
    const admission = {
      acceptances:[{status:'active',id:2,offerId:1}],
      offers:[{id:1,status:'accepted',file:'OFFER-FIN01.pdf'}],
      documents:[{id:4,finalId:2,kind:'COE',reference:'COE-FIN01'}],
      visas:[{id:5,subclass:'500',status:'granted',resultDate:'2026-09-29',resultFile:'GRANT-FIN01.pdf'}],
      finCommencement:{date:'2026-10-05',confirmed:true,finalId:2},
      finTuition:{amount:2000000,reference:'COE-FIN01',finalId:2},
    };
    function aaieAdmissionContext() { return {live:true,cycle:{type:'initial'},record:admission}; }
`);
assert.equal(test(`finCommissionForecast(${source}).gross`),374000);
test("admission.finCommencement.confirmed=false");
assert.throws(() => test(`finCommissionForecast(${source})`), /实际开学/);
test("admission.finCommencement.confirmed=true; admission.documents.push({id:9,finalId:2,kind:'COE',reference:'COE-NEW'})");
assert.throws(() => test(`finCommissionForecast(${source})`), /确认学费/);
console.log('佣金预测、证据、角色、批次、发票版本、PDF、分配、CSV 与州入口检查通过');
