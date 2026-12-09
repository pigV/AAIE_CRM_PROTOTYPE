'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const browser = vm.createContext({document:{addEventListener(){}}});
const run = code => vm.runInContext(code, browser);
for (const file of ['data.js', 'student-data.js', 'second-intake.js', 'fourth-intake-operations.js']) {
  run(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
}
run(`
  const state={role:'管理员'};
  function studentById(id){return DEMO.students.find(row=>row.id===id);}
  function stuDetail(id){return STU_DETAILS[id];}
  function stuCycles(student,detail){
    return detail.cycles ||= [{id:'1',type:student.lifecycle,status:student.stage==='签证下签或拒签'?'closed':'active'}];
  }
  function stuParentLinks(){return [];}
  function stuIsoToday(){return '2026-12-10';}
  function stuCycleHistory(){}
  function audit(){}
`);
run(fs.readFileSync(path.join(__dirname,'..','student-case-progression.js'),'utf8'));
run(`
  const anna=studentById('D2026003'), max=studentById('D2026007');
  const detail=stuDetail(max.id);
  const source={id:'LOCAL-QA',contract_type:'LocalStudentApplicationContract',status:'ParentSigned'};
  detail.contracts.push(source);
  const values={businessType:'school_progression',sourceId:source.id,currentSchool:'Harbourview College',currentYear:'Year 9',
    graduation:'2026-12-01',targetSchool:'Northbank Secondary College',course:'Year 10',start:'2027-02-01'};
`);
assert.throws(()=>run("studentProgressionCreate(anna.id,values)"),/仍有|冲突/);
run("const item=studentProgressionCreate(max.id,values); const ctx=aaieAdmissionContext(max.id,item.cycleId);");
assert.equal(run('ctx.cycle.id'),'2');
assert.equal(run('ctx.cycle.progressionCase'),run('item.id'));
assert.match(run('studentProgressionGate(detail,item).label'),/等待/);
assert.throws(()=>run("studentProgressionAction(max.id,item.id,'stage',{})"),/合同/);
run("source.status='FullyExecuted'; studentProgressionAction(max.id,item.id,'bind',{sourceId:source.id});");
assert.equal(run('studentProgressionGate(detail,item).allowed'),true);
run(`
  function action(operation, values){return studentProgressionAction(max.id,item.id,operation,values);}
  action('stage',{});
  action('evidence',{role:'latest_transcript',file:'成绩单.pdf'});
  action('material-add',{name:'护照',required:'yes'});
  action('material-verify',{materialId:item.materials[0].id,file:'护照.pdf'});
  action('target-add',{targetSchool:'Hawthorn Grammar',course:'Year 11',start:'2027-02-01'});
  const [a,b]=item.targets;
  function targetAction(target,operation,fields={}){return action(operation,{targetId:target.id,...fields});}
  for (const target of [a,b]) {
    targetAction(target,'final-select');
    targetAction(target,'offer-add',{file:'Offer.pdf',offerType:'unconditional'});
    targetAction(target,'offer-accept',{offerId:target.offers[0].id});
    targetAction(target,'evidence',{role:'signed_offer',file:'已签 Offer.pdf'});
    targetAction(target,'evidence',{role:'payment_receipt',disposition:'not_applicable',reason:'无需申请押金'});
  }
  targetAction(a,'evidence',{role:'coe',file:'同名.pdf'});
  action('evidence',{role:'oshc',file:'新保单.pdf'});
  action('current',{school:'Harbourview College',reason:'学籍确认',date:'2026-01-29'});
  action('transition-add',{targetId:a.id,date:'2027-02-01',reason:'录取与开学日期已核对'});
`);
assert.match(run('studentProgressionReadiness(detail,item).join(" ")'),/Hawthorn Grammar.*CoE/);
assert.throws(()=>run("action('complete',{reason:'确认'})"),/Hawthorn Grammar/);
run("targetAction(b,'final-remove');");
assert.equal(run('studentProgressionReadiness(detail,item).length'),0);
run("targetAction(b,'final-select'); targetAction(b,'evidence',{role:'coe',file:'同名.pdf'});");
assert.equal(run('studentProgressionReadiness(detail,item).length'),0);
assert.notEqual(run('a.documents.at(-1).id'),run('b.documents.at(-1).id'));
run("action('complete',{reason:'确认'});");
assert.equal(run('ctx.cycle.status'),'active');
assert.throws(()=>run("studentProgressionCreate(max.id,values)"),/仍有|冲突/);
run("action('close',{reason:'无需继续签证',outcome:'completed'});");
assert.equal(run('ctx.cycle.status'),'closed');
assert.throws(()=>run("targetAction(a,'final-remove')"),/只读/);
run("const draft=studentProgressionCreate(max.id,{...values,sourceId:''},true);");
assert.throws(()=>run("studentProgressionAction(max.id,draft.id,'activate',{})"),/合同/);
run("studentProgressionAction(max.id,draft.id,'cancel',{reason:'停止规划'});");
assert.equal(run('draft.status'),'cancelled');
run("state.role='只读';");
assert.throws(()=>run("studentProgressionCreate(max.id,values)"),/权限/);
assert.equal(run('stuCycles(max,detail)[0].status'),'closed');
console.log('Progression lifecycle, ownership, two-target evidence, completion, re-entry, cancellation and permissions passed.');
