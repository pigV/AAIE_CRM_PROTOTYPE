'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const context = vm.createContext({
  state:{role:'管理员'}, document:{addEventListener(){}},matchMedia:()=>({matches:false,addEventListener(){}}),
  render(){},link:()=>'',denied:()=>'<p>无权访问</p>',esc:String,
  finBillingPage:()=>'<p>财务详情</p>',finContractPage:()=>'<p>合同详情</p>',finTemplatePage:()=>'<p>模板详情</p>',
});
for (const file of ['fourth-intake.js','fourth-intake-operations.js','second-intake.js','third-intake.js']) {
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
}
const run = expression=>vm.runInContext(expression,context);
run(`const qaContext = {live:true,cycle:{type:'initial'},record:{},student:{id:'D2026002', owner:'陈顾问'}};
  const qaTransfer = {...qaContext,cycle:{type:'transfer'}};
  const qaAccount = opNewAccount('QA-USE','qa.permissions','预览权限测试','经理');
  qaAccount.modules = ['students'];
  opAccounts.push(qaAccount);
  function qaLogin() { Object.assign(state,{opAccountId:'QA-USE',role:'经理'}); }
  function qaAdmin() { delete state.opAccountId; state.role='管理员'; }
`);
run('qaLogin()');
assert.equal(run("finCan('revenue')"),false);
assert.equal(run("finCan('contract')"),false);
assert.equal(run("finCan('template')"),false);
assert.equal(run("aaieAdmissionCanView('offers',qaContext)"),false);
assert.match(run("finThirdRoute('revenue','cases','CASE-test')"),/无权/);
assert.match(run("finThirdRoute('contracts','list','CON-test')"),/无权/);
run(`qaAdmin(); opSavePermissions('QA-USE',{active:'yes',role:'经理'},['students','revenue_commission','contract_management_center','offer','template_management']); qaLogin();`);
assert.equal(run("finCan('revenue')"),true);
assert.equal(run("finCan('history')"),true);
assert.equal(run("finCan('pilot')"),false);
assert.equal(run("finCan('contract')"),true);
assert.equal(run("finCan('student-contract')"),false);
assert.equal(run("finCan('template')"),true);
assert.equal(run("aaieAdmissionCanView('offers',qaContext)"),true);
assert.equal(run("aaieAdmissionCanOperate(qaContext,'offers','new-offer')"),true);
assert.equal(run("aaieAdmissionCanOperate(qaContext,'offers','new-payment')"),false);
assert.equal(run("aaieAdmissionCanOperate(qaTransfer,'offers','new-offer')"),false);
assert.match(run("finThirdRoute('contracts','list','CON-test')"),/合同详情/);
run(`qaAdmin(); opSavePermissions('QA-USE',{active:'yes',role:'财务'},['students','payments','contract_management_center']); qaLogin();`);
assert.equal(run("finCan('contract')"),false);
assert.equal(run("finCan('revenue')"),false);
assert.equal(run("aaieAdmissionCanView('offers',qaContext)"),true);
assert.equal(run("aaieAdmissionCanOperate(qaContext,'offers','new-offer')"),false);
assert.equal(run("aaieAdmissionCanOperate(qaContext,'offers','new-payment')"),true);
run(`qaAdmin(); opSavePermissions('QA-USE',{active:'yes',role:'经理'},['students']); qaLogin();`);
assert.equal(run("aaieAdmissionCanView('offers',qaContext)"),false);
assert.equal(run("aaieAdmissionCanOperate(qaContext,'offers','new-offer')"),false);
assert.match(run("finThirdRoute('contracts','list','CON-test')"),/无权/);
run(`qaAdmin(); opToggleAccount('QA-USE'); qaLogin();`);
assert.equal(run("finCan('revenue')"),false);
assert.equal(run("aaieAdmissionCanView()"),false);
console.log('同一账号授予、撤销、直达、专业动作、历史与停用边界通过');
