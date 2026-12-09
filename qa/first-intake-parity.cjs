const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const source = process.env.AAIE_CRM_SOURCE || '/Volumes/Data/AAIE_CRM/main';
const production = String.raw`
import ast,itertools,json,runpy,sqlite3,sys
from datetime import datetime
from types import SimpleNamespace
from pathlib import Path
root=Path(sys.argv[1])
sys.path.insert(0,str(root))
def extract(source, name):
    tree=ast.parse((root/source).read_text())
    item=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name==name)
    scope={}
    exec(compile(ast.fix_missing_locations(ast.Module(body=[item],type_ignores=[])),str(root/source),'exec'),scope)
    return scope[name]
stage=extract('dashboard_confirmed_stages.py','resolve_dashboard_stage')
stage_cases=[]
for live,submitted,contract,required in itertools.product([False,True],[False,True],[None,'draft','ready','live','inactive_link','signed','not_required','other'],[False,True]):
    facts=dict(form_live=live,form_submitted=submitted,contract=contract,contract_required=required)
    stage_cases.append([facts, stage(**facts)])
requirements=runpy.run_path(str(root/'application_material_requirements.py'))['required_application_document_types']
cases={level:sorted(requirements(level)) for level in ['', 'Year 9', '本科', '预科+本科', '研究生']}
complete=runpy.run_path(str(root/'application_material_completion.py'))['load_application_material_completion']
media=[]
default_types=['StudentPassport','BirthCertificate','Transcripts','Vaccination']
for kind, submitted, reviewed, files in itertools.product(
 [None,'initial','transfer'],[False,True],[False,True],[[],default_types,['Passport',*default_types[1:]],default_types[:-1]]
):
    conn=sqlite3.connect(':memory:')
    conn.executescript('''
      CREATE TABLE students(student_id,applying_year_level);
      CREATE TABLE application_cycles(id,cycle_type,parent_form_token,student_id,status);
      CREATE TABLE parent_form_tokens(token,submitted_at);
      CREATE TABLE student_documents(student_id,folder_category,document_type,is_active);
      CREATE TABLE workflow_status(student_id,materials_checked,materials_checked_by,materials_checked_at);
    ''')
    conn.execute("INSERT INTO students VALUES('s','Year 9')")
    conn.execute("INSERT INTO parent_form_tokens VALUES('t',?)",('2026-12-09' if submitted else None,))
    if kind: conn.execute("INSERT INTO application_cycles VALUES(1,?,'t','s','active')",(kind,))
    conn.execute("INSERT INTO workflow_status VALUES('s',?,NULL,NULL)",(reviewed,))
    conn.executemany("INSERT INTO student_documents VALUES('s','Applications',?,1)",[(f,) for f in files])
    result=complete(conn,'s')
    arguments=[{'type':kind,'status':'active'} if kind else None,submitted,'Year 9',[{'type':f} for f in files],reviewed]
    media.append([arguments,[list(result.missing_required_document_types),result.can_complete_review,result.completed]])
    conn.close()
parent_service=runpy.run_path(str(root/'parent_form_service.py'))
status_fn=parent_service['ParentFormService'].status
now=datetime.fromisoformat('2026-12-09T12:00:00+00:00')
status_cases=[]
for submitted,revoked,past in itertools.product([False,True],repeat=3):
    expiry='2026-12-08T12:00:00+00:00' if past else '2026-12-10T12:00:00+00:00'
    row={'submitted_at':submitted,'invalidated_at':revoked,'expires_at':expiry}
    svc=SimpleNamespace(repository=SimpleNamespace(get_link=lambda _token: row),clock=lambda:now,_parse_timestamp=datetime.fromisoformat)
    result=status_fn(svc,'t').capitalize()
    status_cases.append([{'submittedAt':submitted,'revokedAt':revoked,'expires':expiry},int(now.timestamp()*1000),result])
parse_date=runpy.run_path(str(root/'fields.py'))['parseAustralianDate']
dates=[(raw,parse_date(raw)['normalized_date']) for raw in (
    '', '1/2/08', '01/02/2008', '2008-02-01', '1.2.2008', '01-02-2008',
    '1st February 2008', 'Feb 1, 2008', '1-Feb-2008', '31/02/2026', '12/31/2026', 'not a date'
)]
contract_tree=ast.parse((root/'contract_generation_cutover.py').read_text())
cycle_sql=next(ast.literal_eval(n.value) for n in contract_tree.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='ORDINARY_CONTRACT_CYCLE_SQL' for t in n.targets))
binding=[]
for kind,stream,typ,submitted,revoked,other in itertools.product(
    ['initial','transfer'],['school_education','higher_education'],
    ['NewInternationalStudentContract','LocalStudentApplicationContract','TransferApplicationContract'],
    [False,True],[False,True],[False,True],
):
    conn=sqlite3.connect(':memory:')
    conn.executescript('''
      CREATE TABLE application_cycles(id,student_id,status,cycle_type,education_stream,parent_form_token);
      CREATE TABLE parent_form_tokens(token,student_id,intake_type,submitted_at,invalidated_at);
    ''')
    conn.execute("INSERT INTO application_cycles VALUES(1,'s','active',?,?,'t')",(kind,stream))
    conn.execute("INSERT INTO parent_form_tokens VALUES('t','s','ordinary_new_application',?,?)",
        ('2026-12-09' if submitted else None,'2026-12-09' if revoked else None))
    if other: conn.execute("INSERT INTO application_cycles VALUES(2,'s','active','progression','higher_education','t2')")
    returned=conn.execute('SELECT '+cycle_sql,('s',typ)).fetchone()[0]
    cycles=[{'id':'1','type':kind,'educationStream':stream,'status':'active','parentLink':'t'}]
    if other: cycles.append({'id':'2','type':'progression','status':'active'})
    binding.append([[cycles,{'id':'t','student':'s','type':'ordinary_new_application','submittedAt':submitted,'revokedAt':revoked},typ,'s'],str(returned or '')])
    conn.close()
print(json.dumps(dict(stages=stage_cases,materials=cases,completion=media,linkStatus=status_cases,dates=dates,binding=binding),ensure_ascii=False))
`;
const expected = JSON.parse(execFileSync('python3', ['-B', '-c', production, source], { encoding: 'utf8' }));
const context = vm.createContext({ expected });
vm.runInContext(fs.readFileSync(path.join(root, 'first-intake-policy.js'), 'utf8'), context);
assert.deepEqual(
  JSON.parse(vm.runInContext('JSON.stringify(expected.stages.map(([facts]) => aaieInitialStage(facts)))', context)),
  expected.stages.map(([, result]) => result),
);
assert.deepEqual(
  JSON.parse(vm.runInContext('JSON.stringify(Object.fromEntries(Object.keys(expected.materials).map(level => [level, aaieRequiredMaterialTypes(level).slice().sort()])))', context)),
  expected.materials,
);
assert.deepEqual(
  JSON.parse(vm.runInContext('JSON.stringify(expected.completion.map(([args]) => { const r = aaieMaterialCompletion(...args); return [r.missing,r.canComplete,r.completed]; }))', context)),
  expected.completion.map(([, result]) => result),
);
assert.deepEqual(
  JSON.parse(vm.runInContext('JSON.stringify(expected.linkStatus.map(([record, now]) => aaieParentLinkStatus(record, now)))', context)),
  expected.linkStatus.map(([, , result]) => result),
);
assert.deepEqual(
  JSON.parse(vm.runInContext('JSON.stringify(expected.dates.map(([date]) => aaieAustralianDate(date)))', context)),
  expected.dates.map(([, result]) => result),
);
assert.deepEqual(
  JSON.parse(vm.runInContext('JSON.stringify(expected.binding.map(([args]) => aaieOrdinaryContractCycle(...args)))', context)),
  expected.binding.map(([, result]) => result),
);
console.log(`PASS ${expected.stages.length} stage, ${Object.keys(expected.materials).length} required-document, ${expected.completion.length} material completion, ${expected.linkStatus.length} parent-link status, ${expected.dates.length} date and ${expected.binding.length} contract binding cases against production source`);
