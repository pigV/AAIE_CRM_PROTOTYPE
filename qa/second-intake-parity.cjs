const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const source = process.env.AAIE_CRM_SOURCE || '/Volumes/Data/AAIE_CRM/main';
const program = String.raw`
import ast, dataclasses, itertools, json, runpy, sys, types
from pathlib import Path
root=Path(sys.argv[1])
def extract(file,names):
    tree=ast.parse((root/file).read_text())
    module=types.ModuleType('prototype_source_compare')
    module.__dict__['dataclass']=dataclasses.dataclass
    sys.modules[module.__name__]=module
    items=[node for node in tree.body if getattr(node,'name',None) in names]
    exec(compile(ast.Module(body=items,type_ignores=[]),str(root/file),'exec'),module.__dict__)
    return module.__dict__
stage=extract('dashboard_confirmed_stages.py',{'resolve_dashboard_stage'})['resolve_dashboard_stage']
stage_cases=[]
for visa,flags,outstanding in itertools.product([None,'preparing','lodged','granted','refused','withdrawn'],itertools.product([False,True],repeat=6),[[],['签回 Offer','确认付款']]):
    facts=dict(zip(['school_application_applicable','accepted','coe','offer','submitted','offer_hold'],flags))
    facts.update(visa=visa,outstanding=outstanding,form_submitted=True,contract='signed')
    stage_cases.append([facts,stage(**facts)])
names={'normalize_parent_decision','_mapping_value','ParentDecision','ParentDecisionSchool','ParentDecisionError'}
normalize=extract('school_plan_lifecycle.py',names)['normalize_parent_decision']
schools=[{'school_id':i,'school_name':chr(64+i)} for i in [1,2,3]]
cases=[]
for sector,form in [(sector,dict(zip(['rank_1','rank_2','rank_3'],row))) for sector in ['public','unknown'] for row in itertools.product(['','1','2','3','02','４'],repeat=3)]+[('private',{'selected_school_ids':row}) for row in [[],[2],[3,1],[2,2],[4],'2',['bad'],None]]:
    js_form=dict(form)
    try:
        choice=normalize({'plan_sector':sector},schools,form)
        result=[{'id':s.school_id,'rank':s.rank_order} for s in choice.schools]
    except ValueError as exc:
        result=str(exc)
    cases.append([sector,js_form,result])
progression=runpy.run_path(str(root/'progression_completion_readiness.py'))
snapshot=progression['ProgressionCompletionSnapshot']
evaluate=progression['evaluate_progression_completion']
base=dict(has_final_application=True,final_offer_accepted=True,signed_offer_status='confirmed',payment_status='confirmed',
   payment_not_applicable_reason=None,coe_status='confirmed',oshc_status='confirmed',oshc_not_applicable_reason=None,oshc_decision_audited=False,
   oshc_case_cycle_owned=False,oshc_existing_validated=False,visa_status=None,latest_transcript_status='verified',
   unresolved_required_materials=0,current_enrolment_ready=True,upcoming_enrolment_ready=True,effective_date_ready=True,transition_ready=True)
progression_cases=[]
for key,replacement in [(None,None),*[(name,None if isinstance(value,str) else False) for name,value in base.items()],
    ('unresolved_required_materials',1),('latest_transcript_status','confirmed'),('visa_status','refused')]:
    facts=dict(base)
    if key: facts[key]=replacement
    progression_cases.append([facts,evaluate(snapshot(**facts)).blocker_keys])
for status,reason,oshc in itertools.product(['confirmed','not_applicable',None],['','waived'],[False,True]):
    facts=dict(base,payment_status=status,payment_not_applicable_reason=reason,oshc_status=None,oshc_existing_validated=oshc)
    progression_cases.append([facts,evaluate(snapshot(**facts)).blocker_keys])
print(json.dumps({'stage':stage_cases,'plan':cases,'progression':progression_cases,'schools':[{'id':s['school_id']} for s in schools]}))
`;
const reference = JSON.parse(execFileSync('python3',['-B','-c',program,source],{encoding:'utf8',maxBuffer:2*1024*1024}));
const context = vm.createContext({});
for (const file of ['first-intake-policy.js','second-intake-policy.js']) {
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
}
const call = (fn,args) => JSON.parse(vm.runInContext('JSON.stringify(' + fn + '(' + args.map((arg) => JSON.stringify(arg)).join(',') + '))',context));
for (const [facts, expected] of reference.stage) assert.deepEqual(call('aaieAdmissionsStage',[facts]),expected,facts);
for (const [sector,form,expected] of reference.plan) {
  let actual;
  try { actual = call('aaieNormalizePlanDecision',[sector,reference.schools,form]); } catch (error) { actual = error.message; }
  assert.deepEqual(actual,expected,JSON.stringify({sector,form}));
}
for (const [facts,expected] of reference.progression) assert.deepEqual(call('aaieProgressionBlockers',[facts]),expected,facts);
console.log(JSON.stringify({stage:reference.stage.length,plan:reference.plan.length,progression:reference.progression.length}));
