'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const browser = vm.createContext({structuredClone, crypto:require('node:crypto').webcrypto});
const run = code => vm.runInContext(code,browser);
run(`const document={addEventListener(){}};
  const state={role:'管理员'};
  const students=[{id:'DEMO-A',city:'Melbourne'},{id:'DEMO-B',city:'Melbourne'}];
  const DEMO={students};
  const details=new Map(students.map(student=>[student.id,{documents:[],cycles:[{id:'1',type:'initial',status:'active'}]}]));
  function studentById(id){return students.find(row=>row.id===id);}
  function stuDetail(id){return details.get(id);}
  function stuCycles(student,detail){return detail.cycles;}
  function stuCurrentCycle(student,detail){return detail.cycles.at(-1);}
  function render(){}
  function aaieIntakeDay(){return '2026-12-10';}
  function stuIsoToAu(day){return day;}
  const OP_EVENTS=[];
  let blockedCapability='';
  function opCan(key){return key!==blockedCapability;}
  function opEvent(module,action,object,detail){OP_EVENTS.unshift({module,action,object,detail});}
  function stuCycleHistory(){};
`);
for (const file of ['second-intake-policy.js','third-intake-policy.js','second-intake.js','fourth-intake-operations.js']) {
  run(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
}

(async()=>{
  run(`const A=aaieAdmissionContext('DEMO-A','1'), B=aaieAdmissionContext('DEMO-B','1');
    const file=(name)=>({name,size:100,type:'application/pdf'});`);
  const offerBatch=await run(`opStageFiles('DEMO-A','Offer',[file('同名.pdf')])`);
  assert.throws(()=>run(`opSettleFileReview('${offerBatch.id}',{result_1:'confirm',type_1:'Offer'})`),/学校|课程/);
  assert.equal(run("A.detail.documents.length"),0);
  run(`opSettleFileReview('${offerBatch.id}',{result_1:'confirm',type_1:'SignedOffer',school_1:'1',course_1:'Year 8',date_1:'2026-12-10'})`);
  assert.equal(run("A.record.offers[0].signedFile"),'同名.pdf');
  assert.ok(run("A.record.offers[0].documentId && A.detail.documents[0].businessRecordId===A.record.offers[0].id"));
  assert.equal(run("A.record.acceptances.length"),0);
  assert.equal(run("B.detail.documents.length"),0);
  assert.throws(()=>run(`opSettleFileReview('${offerBatch.id}',{})`),/已处理/);
  const paymentBefore=await run(`opStageFiles('DEMO-A','Payments',[file('before.pdf')])`);
  run(`opSettleFileReview('${paymentBefore.id}',{result_1:'confirm',type_1:'PaymentProof'})`);
  assert.equal(run("A.record.payments[0].finalId"),undefined);
  const sameName=await run("opStageFiles('DEMO-A','Payments',[{...file('重复名.pdf'),source:'first'},{...file('重复名.pdf'),source:'second'}])");
  run(`opSettleFileReview('${sameName.id}',{result_1:'confirm',type_1:'PaymentProof',result_2:'confirm',type_2:'PaymentProof'})`);
  assert.equal(run("A.detail.documents.find(doc=>doc.name==='重复名.pdf'&&doc.version==='v1').original.source"),'first');
  assert.equal(run("A.detail.documents.find(doc=>doc.name==='重复名.pdf'&&doc.version==='v2').original.source"),'second');
  assert.ok(run("OP_EVENTS.some(event=>event.module==='payments'&&event.action==='upload_review_business_confirmed')"));
  run("aaieAdmissionStaffAction(A,'select-offer',A.record.offers[0].id,{ack:true});");
  assert.equal(run("aaieAdmissionFinal(A.record).paid"),undefined);
  const payment=await run(`opStageFiles('DEMO-A','Payments',[file('current.pdf')])`);
  run(`opSettleFileReview('${payment.id}',{result_1:'confirm',type_1:'PaymentReceipt',amount_1:'2450',date_1:'2026-12-10',currency_1:'AUD'})`);
  assert.equal(run("aaieAdmissionFinal(A.record).paid"),run("A.record.payments.at(-1).id"));
  const coe=await run(`opStageFiles('DEMO-A','COE + OSHC',[file('coe.pdf')])`);
  run(`opSettleFileReview('${coe.id}',{result_1:'confirm',type_1:'COE',reference_1:'COE-DEMO',date_1:'2027-02-01',identity_1:'yes',school_1:'1'})`);
  assert.equal(run("A.record.documents[0].finalId"),run("aaieAdmissionFinal(A.record).id"));
  const stale=await run(`opStageFiles('DEMO-A','Payments',[file('stale.pdf')])`);
  run("aaieAdmissionFinal(A.record).status='superseded';");
  assert.throws(()=>run(`opSettleFileReview('${stale.id}',{result_1:'confirm',type_1:'PaymentProof'})`),/最终录取已变化/);
  run(`opSettleFileReview('${stale.id}',{},true)`);
  assert.equal(run(`OP_FILE_REVIEWS.find(row=>row.id==='${stale.id}').status`),'Cancelled');
  run(`
    B.cycle.type='transfer';
    aaieAdmissionStaffAction(B,'add-transfer-branch',0,{school:'1'});
    aaieAdmissionStaffAction(B,'add-transfer-branch',0,{school:'2'});
  `);
  const transferOffer=await run("opStageFiles('DEMO-B','Offer',[file('同名.pdf')])");
  run(`blockedCapability='offer';`);
  assert.throws(()=>run(`opSettleFileReview('${transferOffer.id}',{result_1:'confirm',type_1:'SignedOffer',branch_1:'1',course_1:'Year 8'})`),/权限/);
  assert.equal(run('B.record.offers.length'),0);
  run(`blockedCapability='';`);
  assert.throws(()=>run(`opSettleFileReview('${transferOffer.id}',{result_1:'confirm',type_1:'SignedOffer',branch_1:'1',course_1:'Year 8'})`),/不含精确转学分支/);
  assert.equal(run('B.detail.documents.length'),0);
  run(`opSettleFileReview('${transferOffer.id}',{},true);
    aaieAdmissionReviewFile(B,'Offer','SignedOffer',{file:'同名.pdf',branch:'1',course:'Year 8'});
    const transferA=B.record.offers[0];
    aaieAdmissionStaffAction(B,'validate-transfer-offer',transferA.id,{ack:true});
    aaieAdmissionStaffAction(B,'select-offer',transferA.id,{ack:true});
  `);
  const missingTransferPayment=await run("opStageFiles('DEMO-B','COE + OSHC',[file('transfer-coe.pdf')])");
  assert.throws(()=>run(`opSettleFileReview('${missingTransferPayment.id}',{result_1:'confirm',type_1:'COE',school_1:'1',identity_1:'yes'})`),/不含精确转学分支/);
  assert.throws(()=>run(`aaieAdmissionReviewFile(B,'COE + OSHC','COE',{file:'transfer-coe.pdf',school:'1',identity:'yes'})`),/付款凭证/);
  const paymentTransfer=await run("opStageFiles('DEMO-B','Payments',[file('transfer-pay.pdf')])");
  assert.throws(()=>run(`opSettleFileReview('${paymentTransfer.id}',{result_1:'confirm',type_1:'PaymentProof',amount_1:'2000',date_1:'2026-12-10'})`),/不含精确转学分支/);
  assert.throws(()=>run(`aaieAdmissionReviewFile(B,'Payments','PaymentProof',{file:'transfer-pay.pdf',amount:'0',date:'2026-12-10'})`),/正数金额/);
  run(`aaieAdmissionReviewFile(B,'Payments','PaymentProof',{file:'transfer-pay.pdf',amount:'2000',date:'2026-12-10'});
    aaieAdmissionReviewFile(B,'COE + OSHC','COE',{file:'transfer-coe.pdf',school:'1',identity:'yes'});
  `);
  assert.equal(run('B.record.documents[0].branchId'),run('aaieAdmissionFinal(B.record).branchId'));
  const transferOshc=await run("opStageFiles('DEMO-B','COE + OSHC',[file('transfer-oshc.pdf')])");
  run(`opSettleFileReview('${transferOshc.id}',{result_1:'confirm',type_1:'OSHC',reference_1:'DEMO-OSHC'});`);
  assert.equal(run('B.record.documents.at(-1).kind'),'OSHC');
  await assert.rejects(()=>run("opStageFiles('DEMO-B','Offer',[file('wrong.pdf')],'9')"),/轮次不属于/);
  const closed=await run("opStageFiles('DEMO-B','Payments',[file('closed.pdf')])");
  run(`B.cycle.status='closed';`);
  assert.throws(()=>run(`opSettleFileReview('${closed.id}',{result_1:'confirm',type_1:'PaymentProof',amount_1:'10',date_1:'2026-12-10'})`),/轮次已结束/);
  console.log('Integration file review policies passed, including transfer evidence and closed cycle.');
})().catch(error=>{console.error(error);process.exitCode=1;});
