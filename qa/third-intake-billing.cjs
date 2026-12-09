const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const student = {id:'D2026003', name:'虚构学生', lifecycle:'transfer'};
const cycle = {id:'2', type:'transfer', status:'active'};
const olderCycle = {id:'1', type:'initial', status:'closed'};
const contract = {id:'C123', cycleId:'2', status:'ParentSigned', version:'v1', fee:'2400', discount:'100'};
const detail = {cycles:[olderCycle,cycle], contracts:[contract]};
const grants = new Set(['desktop','revenue','history','admin']);
const context = vm.createContext({
  FIN_DATE:'2026-12-09', DEMO:{students:[student]}, state:{role:'管理员'}, Blob,
  finCan:key=>grants.has(key), studentById:id=>id === student.id ? student : undefined,
  stuDetail:()=>detail, stuCycles:()=>detail.cycles,
  student, detail, contract,
});
assert.ok(fs.existsSync(path.join(__dirname,'..','third-intake-billing.js')), '财务实现文件存在');
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','third-intake-billing.js'),'utf8'),context);
const run = expression => vm.runInContext(expression,context);
const fee = `finBillingCases()[0].fees[0]`;
const caseRow = `finBillingCases()[0]`;
assert.equal(run('finSyncContract(student, detail, contract)'), null);
assert.equal(run('finSyncContract(student, detail, {id:"other", status:"FullyExecuted", fee:"2400"})'), null);
const unowned = {id:'unknown-cycle', status:'FullyExecuted', fee:'2400'};
detail.contracts.push(unowned);
assert.equal(run('finSyncContract(student, detail, detail.contracts[1])'), null);
contract.status = 'FullyExecuted';
run('finSyncContract(student, detail, contract)');
run('finSyncContract(student, detail, contract)');
assert.equal(run(`${caseRow}.fees.length`),1);
assert.equal(run(`${fee}.base`),230000);
assert.equal(run('finContractRevenueLink(student, detail, detail.contracts[1])'),'');
assert.equal(run('finContractRevenueLink(student, detail, contract)'),'revenue/cases/CASE-D2026003-2');
const evidence = `{name:'proof.pdf', type:'application/pdf', size:42}`;
const payment = `{method:'au_company_account', currency:'AUD', amount:'550', base:'500', date:FIN_DATE}`;
assert.throws(() => run(`finRecordPayment(${caseRow}.id,${fee}.id,{...${payment},currency:'CNY'},${evidence},'pay-1')`),/币种/);
assert.throws(() => run(`finRecordPayment(${caseRow}.id,${fee}.id,{...${payment}, amount:'549'},${evidence},'pay-1')`),/GST/);
assert.throws(() => run(`finRecordPayment(${caseRow}.id,${fee}.id,${payment},null,'pay-1')`),/凭证/);
assert.throws(() => run(`finRecordPayment('wrong-case',${fee}.id,${payment},${evidence},'pay-1')`),/档案/);
assert.equal(run(`${caseRow}.payments.length`),0);
run(`finRecordPayment(${caseRow}.id,${fee}.id,${payment},${evidence},'pay-1')`);
run(`finRecordPayment(${caseRow}.id,${fee}.id,${payment},${evidence},'pay-1')`);
assert.equal(run(`${caseRow}.payments.length`),1);
assert.throws(() => run(`finRecordPayment(${caseRow}.id,${fee}.id,{...${payment}, reference:'another'},${evidence},'pay-1')`),/已经变化/);
assert.equal(run(`finBillingFeeTotals(${caseRow},${fee}).outstanding`),180000);
const firstPayment = `${caseRow}.payments[0]`;
assert.match(run(`finIssueReceipt(${caseRow}.id,${firstPayment}.id).number`),/^RCT-2026-\d{6}$/);
assert.equal(run(`finIssueReceipt(${caseRow}.id,${firstPayment}.id).amount`),55000);
run(`finRecordRefund(${caseRow}.id,${firstPayment}.id,{amount:'110',date:FIN_DATE+'T09:00',reason:'已完成部分退款'},${evidence},'refund-1')`);
assert.equal(run(`${firstPayment}.refunds[0].base`),10000);
assert.equal(run(`${firstPayment}.refunds[0].gst`),1000);
assert.equal(run(`finBillingFeeTotals(${caseRow},${fee}).outstanding`),180000);
assert.equal(run(`finBillingFeeTotals(${caseRow},${fee}).netBase`),40000);
assert.equal(run(`${firstPayment}.receipt.amount`),55000);
assert.equal(run(`finIssueReceipt(${caseRow}.id,${firstPayment}.id) === ${firstPayment}.receipt`),true);
assert.throws(() => run('finBillingRefundTime("2026-04-05T02:30")'),/重复时段/);
assert.match(run('finBillingRefundTime("2026-04-05T02:30","+10:00")'),/\+10:00$/);
assert.throws(() => run('finBillingRefundTime("2026-10-04T02:30","+10:00")'),/不存在/);
assert.throws(() => run(`finRecordRefund(${caseRow}.id,${firstPayment}.id,{amount:'441',date:FIN_DATE+'T09:00',reason:'超过余额'},${evidence},'refund-2')`),/可退/);
assert.equal(run(`${firstPayment}.refunds.length`),1);
run(`finRecordPayment(${caseRow}.id,${fee}.id,{method:'wechat',currency:'CNY',amount:'500',base:'81',date:FIN_DATE},${evidence},'pay-2')`);
assert.equal(run(`${caseRow}.payments[0].gst`),0);
assert.equal(run(`${caseRow}.payments[0].actual`),50000);
run(`finRecordRefund(${caseRow}.id,${caseRow}.payments[0].id,{amount:'250',date:FIN_DATE+'T09:00',reason:'人民币部分退款'},${evidence},'refund-3')`);
assert.equal(run(`${caseRow}.payments[0].refunds[0].base`),4050);
grants.delete('desktop');
assert.throws(() => run(`finRecordPayment(${caseRow}.id,${fee}.id,${payment},${evidence},'pay-mobile')`),/桌面/);
grants.add('desktop');
const history = `{cycleId:'1',kind:'client_service',claimed:'1',actual:'800',agreed:'900',settled:'800',currency:'AUD',method:'au_personal_account',date:FIN_DATE,contractState:'documented',source:'核对虚构的历史服务费银行记录'}`;
run(`finSaveHistorical(student.id,${history},${evidence})`);
const historical = `finBillingHistoryFor(student.id, '1')[0]`;
run(`finAttachHistorical(student.id,${historical}.id,'external_receipt',${evidence})`);
assert.equal(run(`${historical}.evidence.length`),2);
grants.delete('admin');
assert.throws(() => run(`finCancelHistorical(student.id,${historical}.id,1)`),/管理员/);
assert.throws(() => run(`finConfirmHistorical(student.id,${historical}.id,1,false)`),/确认/);
run(`finConfirmHistorical(student.id,${historical}.id,1,true)`);
assert.equal(run(`${historical}.status`),'confirmed');
assert.throws(() => run(`finConfirmHistorical(student.id,${historical}.id,1,true)`),/版本|已确认/);
assert.equal(run(`FIN_BILLING.cases.get(${historical}.caseId).payments.length`),0);
assert.equal(run(`${historical}.paymentId.startsWith('HIST-PAY-')`),true);

run(`finBillingReceiptPDF(${caseRow}.payments.find(payment=>payment.receipt).receipt).text()`).then(pdf=>{
  assert.match(pdf,/^%PDF-1\.4/);
  assert.match(pdf,/Actual AUD 550\.00/);
  assert.match(pdf,/xref[\s\S]+%%EOF/);
  console.log('客户财务：精确轮次、合同去重、混合币种、凭证、回读、收据 PDF、退款、历史核对及角色门禁通过');
});
