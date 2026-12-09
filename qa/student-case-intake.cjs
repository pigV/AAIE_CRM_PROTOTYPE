'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const ctx = vm.createContext({
  state:{role:'管理员'}, document:{addEventListener(){}}, structuredClone,
  studentById:id=>ctx.DEMO.students.find(student=>student.id === id),
  audit(){}, matchMedia:()=>({matches:false,addEventListener(){}}),
});
const run = code=>vm.runInContext(code,ctx);
for (const file of ['data.js','student-data.js','student-module.js','first-intake.js','second-intake.js',
  'third-intake.js','third-intake-billing.js','third-intake-contracts.js','fourth-intake-operations.js',
  'student-case-intake.js']) {
  if (fs.existsSync(path.join(root,file))) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx,{filename:file});
}
ctx.DEMO = run('DEMO');
assert.equal(run('typeof studentTransferIntakeCreate'), 'function', '转学建案必须通过统一事务入口');
run(`
  studentTransferIntakeFixtures();
  function qaStudent(key) { return studentById('D-TR-' + key); }
  function qaDetail(key) { return stuDetail(qaStudent(key).id); }
  function qaGenerate(key, evidence) { return studentTransferIntakeGenerate(qaStudent(key),qaDetail(key),evidence); }
  function qaSign(key, contract) {
    finSaveSignedUpload(qaStudent(key),qaDetail(key),contract,{name:'签署演示.pdf', size:12},true);
    finArchiveStaffContract(qaStudent(key),qaDetail(key),contract,'success');
  }
  function qaCreate(key, contract, requestId='create') {
    return studentTransferIntakeCreate(qaStudent(key),qaDetail(key),contract.id,{
      currentSchoolName:'虚构当前校',currentYearLevel:'Year 9',applicationYearLevel:'Year 10',year:'2027',term:'Term 1',
      acknowledgeSchool:'yes',targetSchool:'虚构目标校'
    },requestId);
  }
`);
assert.throws(()=>run(`qaGenerate('TAKEOVER','PF-D-TR-BLOCKED')`),/归属|来源/);
assert.throws(()=>run(`qaGenerate('NOFEE','PF-D-TR-NOFEE')`),/收费规则/);
run(`const contract = qaGenerate('TAKEOVER','PF-D-TR-TAKEOVER');`);
assert.throws(()=>run(`qaCreate('TAKEOVER',contract)`),/家长签署/);
run(`finSaveSignedUpload(qaStudent('TAKEOVER'),qaDetail('TAKEOVER'),contract,{name:'家长先签.pdf',size:20},true);`);
assert.throws(()=>run(`finArchiveStaffContract(qaStudent('TAKEOVER'),qaDetail('TAKEOVER'),contract,'failed')`),/可回查/);
assert.equal(run('contract.status'),'ParentSigned');
assert.throws(()=>run(`qaCreate('TAKEOVER',contract)`),/签章归档/);
run(`finArchiveStaffContract(qaStudent('TAKEOVER'),qaDetail('TAKEOVER'),contract,'success');`);
assert.equal(run('contract.cycleId'),undefined);
assert.equal(run(`finBillingCases().filter(row=>row.studentId==='D-TR-TAKEOVER').flatMap(row=>row.fees).length`),0);
assert.throws(()=>run(`qaCreate('BLOCKED',contract)`),/归属|申请周期/);
run(`const blocked = qaGenerate('BLOCKED','PF-D-TR-BLOCKED'); qaSign('BLOCKED',blocked)`);
assert.throws(()=>run(`qaCreate('BLOCKED',blocked)`),/已有.*申请周期/);
assert.equal(run(`qaDetail('BLOCKED').cycles[0].status`),'active');
run(`state.role='只读'`);
assert.throws(()=>run(`qaCreate('TAKEOVER',contract)`),/权限/);
run(`state.role='管理员'; const transfer = qaCreate('TAKEOVER',contract)`);
assert.equal(run(`qaDetail('TAKEOVER').cycles[0].outcome`),'superseded_by_transfer');
assert.equal(run(`qaDetail('TAKEOVER').cycles.length`),2);
assert.equal(run('contract.cycleId'),run('transfer.id'));
assert.equal(run('transfer.transferAuthority.state'),'consumed');
assert.equal(run(`qaCreate('TAKEOVER',contract) === transfer`),true);
assert.throws(()=>run(`qaCreate('TAKEOVER',contract,'another')`),/已有.*转学|已.*使用/);
assert.equal(run(`FIN_BILLING.cases.get('CASE-D-TR-TAKEOVER-' + transfer.id).fees[0].base`),240000);
assert.equal(run(`FIN_BILLING.cases.get('CASE-D-TR-TAKEOVER-' + transfer.id).payments.length`),0);
run(`const existing = qaGenerate('EXISTING','CON-D-TR-EXISTING-ORDINARY'); qaSign('EXISTING',existing)`);
assert.equal(run('existing.fee'),'1200.00');
assert.equal(run(`qaDetail('EXISTING').contracts.find(row=>row.id==='CON-D-TR-EXISTING-ORDINARY').cycleId`),'1');
assert.throws(()=>run(`existing.fee='1201.00'; qaCreate('EXISTING',existing)`),/费用|收费/);
run(`existing.fee='1200.00'; qaDetail('EXISTING').contracts.unshift({...existing,id:'newer-transfer',status:'Draft'})`);
assert.throws(()=>run(`qaCreate('EXISTING',existing)`),/合同归属/);
run(`qaDetail('EXISTING').contracts.shift(); state.role='顾问'; const existingCycle = qaCreate('EXISTING',existing)`);
assert.equal(run('existingCycle.transferSource.classification'),'aaie_existing');
assert.equal(run(`qaDetail('EXISTING').enrolment.current.id`),'ENROL-D-TR-EXISTING');
assert.equal(run(`FIN_BILLING.cases.get('CASE-D-TR-EXISTING-' + existingCycle.id).fees[0].base`),120000);
console.log('转学合同、空白首轮接管、审批权限、重复提交和收费归属通过');
