'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const context = vm.createContext({document:{addEventListener(){},querySelector:()=>({addEventListener(){}})},window:{addEventListener(){}},
  localStorage:{getItem(){return null;}},location:{hash:'#casework/transfer/D2026003/2',origin:'http://localhost'},
  matchMedia:()=>({matches:false,addEventListener(){}}),crypto,structuredClone,Intl,Blob});
const run = source=>vm.runInContext(source,context);
const index = fs.readFileSync(path.join(root,'index.html'),'utf8');
for (const [,file] of index.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
}
run(`
  const qaStudent=studentById('D2026003');
  const qaDetail=stuDetail(qaStudent.id);
  const legacy=aaieAdmissionContext(qaStudent.id,'1');
`);
assert.equal(run('legacy.cycle.type'),'transfer');
run(`
  const qaCycle={id:'2',type:'transfer',status:'active',transferSource:{consumedBy:'演示管理员'},sourceContractId:'SAMPLE'};
  legacy.cycle.status='closed';
  stuCycles(qaStudent,qaDetail).push(qaCycle);
  const qaCtx=()=>aaieAdmissionContext(qaStudent.id,'2');
  const qaRecord=qaCtx().record;
  const qaSchools=qaRecord.schools.filter(row=>row.city).slice(0,2);
  for (const school of qaSchools) qaRecord.branches.push({id:++qaRecord.sequence,status:'active',schoolId:school.id,
    schoolSnapshot:school,name:school.name,city:school.city});
  const original=(name)=>({name,token:name,blob:new Blob(['sample '+name])});
  const cmd=(action,values={},id=0,branch=1)=>stuTransferRecordCommand(qaCtx(),stuTransferCaseCommand(qaCtx(),action,id,branch,values));
  const offerFile=(name)=>({original:original(name),course:'Year 10',deposit:'2000.00',currency:'AUD',reviewType:'SignedOffer',ack:true});
  const paymentFile=(name,amount)=>({original:original(name),amount,date:aaieIntakeDay(),ack:true});
  const coeFile=(name)=>({original:original(name),reference:'SIM-COE-01',kind:'COE',date:aaieIntakeDay(),ack:true});
`);
assert.throws(()=>run(`cmd('offer-file',offerFile('wrong.pdf'),0,99)`),/来源分支/);
assert.throws(()=>run(`cmd('branch-state',{result:'application_submitted'})`),/材料未齐/);
run(`cmd('branch-state',{result:'application_submitted',ack:true}); cmd('offer-file',offerFile('first.pdf')); const first=qaRecord.offers.at(-1)`);
assert.throws(()=>run(`cmd('offer-valid',{ack:true},first.id,2)`),/本分支/);
run(`cmd('offer-replace',{...offerFile('second.pdf'),reason:'学校重发'},first.id); const acceptedOffer=qaRecord.offers.at(-1)`);
assert.equal(run('first.validity'),'historical');
assert.equal(run(`(stuTransferFindOriginal(qaCtx(),'first.pdf')).blob.size > 0`),true);
run(`
  cmd('offer-valid',{ack:true},acceptedOffer.id); cmd('offer-accept',{ack:true},acceptedOffer.id);
  const formerAcceptance=aaieAdmissionFinal(qaRecord);
  cmd('offer-replace',{...offerFile('third.pdf'),reason:'学校补发已接受录取'},acceptedOffer.id);
  const finalOffer=qaRecord.offers.at(-1);
  cmd('offer-valid',{ack:true},finalOffer.id);
`);
assert.equal(run(`aaieAdmissionFinal(qaRecord)===formerAcceptance`),true);
assert.throws(()=>run(`cmd('offer-accept',{ack:true,reason:'补发确认'},finalOffer.id)`),/重新核对付款/);
run(`cmd('offer-accept',{ack:true,reason:'补发确认',resetPayment:true},finalOffer.id)`);
assert.equal(run(`formerAcceptance.status`),'superseded');
assert.equal(run('acceptedOffer.validity'),'historical');
assert.throws(()=>run(`cmd('admission-file',coeFile('early.pdf'))`),/付款要求/);
run(`cmd('payment-requirement',{kind:'deposit',currency:'AUD'}); const req=stuTransferCaseState(qaCtx()).requirements.at(-1);`);
assert.equal(run(`req.amount`),200000);
assert.equal(run(`cmd('payment-requirement',{kind:'deposit',currency:'AUD'})`),'');
assert.throws(()=>run(`cmd('payment-amount',{amount:'2500'},req.id)`),/更正原因/);
run(`cmd('payment-amount',{amount:'2500',reason:'校方确认'},req.id); cmd('payment-proof',paymentFile('part.pdf','1200'),req.id)`);
assert.throws(()=>run(`cmd('payment-status',{result:'paid'},req.id)`),/不足/);
run(`cmd('payment-replace',{...paymentFile('full.pdf','2500'),reason:'补足'},req.id); cmd('payment-status',{result:'paid'},req.id)`);
assert.equal(run(`cmd('payment-status',{result:'paid'},req.id)`),'');
assert.throws(()=>run(`cmd('admission-file',coeFile('wrong-branch.pdf'),0,2)`),/当前接受/);
run(`cmd('admission-file',coeFile('current.pdf')); const originalCoe=qaRecord.documents.at(-1); cmd('admission-replace',{...coeFile('new.pdf'),reason:'入学信息更正'},originalCoe.id)`);
assert.equal(run('originalCoe.validity'),'historical');
run(`cmd('payment-detach',{reason:'凭证更正'},req.id)`);
assert.throws(()=>run(`cmd('admission-file',coeFile('detached.pdf'))`),/付款要求/);
assert.equal(run(`req.proofs.every(row=>row.validity==='historical')`),true);
run(`cmd('payment-proof',paymentFile('restored.pdf','2500'),req.id); cmd('payment-status',{result:'paid'},req.id)`);
run(`
  cmd('arrangement',{kind:'oshc',result:'existing',source:'原保单',reason:'已有覆盖'});
  cmd('arrangement-evidence',{kind:'oshc',original:original('old-cover.pdf'),reason:'原保单证据'});
  cmd('arrangement',{kind:'oshc',result:'updated',source:'新保单',reason:'续保'});
  cmd('arrangement-evidence',{kind:'oshc',original:original('new-cover.pdf'),reason:'替换保单证据'});
  cmd('arrangement',{kind:'visa',result:'pending',reason:'等待新签证资料'});
  cmd('arrangement',{kind:'accommodation',result:'not_applicable',reason:'家中居住'});
`);
assert.equal(run(`stuTransferCaseState(qaCtx()).arrangements.oshc.evidence[0].validity`),'historical');
assert.equal(run(`stuTransferCaseState(qaCtx()).arrangements.oshc.records[0].source`),'原保单');
run(`cmd('pause',{reason:'等待学校回复'})`);
assert.throws(()=>run(`cmd('offer-file',offerFile('paused.pdf'))`),/只读/);
run(`cmd('resume'); cmd('assign',{kind:'owner',user:'OP-003'}); cmd('assign',{kind:'watcher',user:'OP-002'})`);
assert.equal(run(`stuTransferCaseOwner(qaStudent.id,'2')`),'陈顾问');
assert.throws(()=>run(`cmd('assign',{kind:'watcher',user:'OP-002'})`),/已有/);
run(`state.role='只读'`);
assert.equal(run(`stuTransferCaseCanWrite(qaCtx())`),false);
assert.throws(()=>run(`cmd('fail',{reason:'只读账号'})`),/权限/);
run(`state.role='顾问'; cmd('academic',{kind:'成绩单',original:original('report.pdf'),reason:'复核完成'})`);
assert.throws(()=>run(`cmd('complete',{ack:true})`),/学籍/);
run(`
  studentCaseConfirmCurrent(qaCtx(),{school:'原学校',note:'核对原学校'});
  studentCaseScheduleEnrolment(qaCtx(),{school:finalOffer.name,date:aaieIntakeDay(),note:'核对本轮目标学校'});
  cmd('complete',{ack:true});
`);
assert.equal(run(`stuTransferCaseState(qaCtx()).status`),'completed');
assert.throws(()=>run(`cmd('archive')`),/权限/);
run(`state.role='管理员'; cmd('undo-completion',{ack:true,reason:'补充核对'}); cmd('complete',{ack:true}); cmd('archive')`);
assert.equal(run(`stuTransferCaseState(qaCtx()).status`),'archived');
assert.throws(()=>run(`cmd('undo-completion',{ack:true,reason:'归档后仍不可撤销'})`),/状态/);
run(`cmd('unarchive'); cmd('undo-completion',{ack:true,reason:'重新打开'}); cmd('fail',{reason:'虚构计划取消'}); cmd('archive')`);
assert.equal(run(`qaCycle.status`),'closed');
assert.equal(run(`studentCaseEnrolments(qaCtx()).upcoming`),undefined);
assert.ok(run(`studentTransferCasePage(qaStudent.id,'2').includes('已归档')`));
assert.ok(run(`studentTransferCasePage(qaStudent.id,'2').includes('历史凭证')`));
assert.ok(run(`stuTransferCaseState(qaCtx()).events.some(event=>event.actor==='演示管理员')`));
assert.ok(run(`stuTransferCaseState(qaCtx()).events.some(event=>event.actor==='陈顾问')`));
console.log('A03–A07: 分支与版本、付款门槛、安排、状态转换、分派与历史通过');
