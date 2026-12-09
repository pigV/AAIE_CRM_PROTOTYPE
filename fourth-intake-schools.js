'use strict';

const OP_SCHOOL_STATES = ['VIC','NSW','QLD','SA','WA','ACT','TAS','NT'];
const OP_SCHOOL_TYPES = {private:'私立学校',public:'公立学校',private_language_school:'私立语言学校',public_language_school:'公立语言学校'};
const OP_SCHOOL_DEFAULTS = {level:'Year 7–12',interview:'Unknown',certificate:'Unknown',language:'Unknown',ib:'Unknown',
  aeas:'Unknown',idat:'Unknown',ielts:'Unknown',lodging:'Unknown',gender:'Unknown',notes:''};
const OP_SCHOOL_FIXTURES = [
  {id:'S-DEMO-41',name:'Northfield College（虚构）',aliases:['Northfield College','Northfield Senior College'],state:'VIC',
    city:'Melbourne',suburb:'Box Hill',postcode:'3128',address:'41 Example Road, Box Hill VIC 3128',
    sector:'private',coordinates:[-37.818,145.124],gender:'混校',certificate:'VCE',level:'Year 7–12',
    campuses:[{label:'Box Hill 校区',location:'41 Example Road, Box Hill VIC 3128',source:'学校简介 · 2026'},
      {label:'Burwood 教学点',location:'4 Sample Lane, Burwood VIC 3125',source:'学校简介 · 2026'}],
    fee:{amount:19800,year:'2026',level:'Year 7–12',scope:'全校',source:'Northfield 2026 国际学费表',status:'已核对'},
    sources:[{name:'学校简介 · 2026',kind:'学校资料',date:'2026-09-12',status:'已核对',notes:'列明两处教学地点。'},
      {name:'Northfield 2026 国际学费表',kind:'费用来源',date:'2026-09-12',status:'已核对',notes:'按年级列费，范围为全校。'}]},
  {id:'S-DEMO-42',name:'Northfield Secondary School（虚构）',aliases:['Northfield Senior College'],state:'VIC',
    city:'Melbourne',suburb:'Burwood',postcode:'3125',address:'42 Example Road, Burwood VIC 3125',sector:'public',
    coordinates:[-37.850,145.116],certificate:'VCE'},
  {id:'S-DEMO-43',name:'Horizon Language Centre（虚构）',aliases:['Horizon Language Center','Horizon Language Centre'],
    state:'VIC',city:'Melbourne',suburb:'Melbourne',postcode:'3000',address:'43 Example Road, Melbourne VIC 3000',
    sector:'private_language_school',level:'Unknown',coordinates:[-37.815,144.972]},
  {id:'S-DEMO-44',name:'Westhaven School（虚构）',aliases:['Westhaven School'],state:'NSW',city:'Sydney',
    suburb:'Chatswood',postcode:'2067',address:'44 Example Road, Chatswood NSW 2067',sector:'public',certificate:'HSC'},
  ...['Northbank Secondary College','Lakeside Secondary College','Parkview Secondary College','Hawthorn Grammar','Silvergum College'].map((name,index)=>({
    id:'S-DEMO-'+(45+index),name,aliases:[],state:'VIC',city:'Melbourne',suburb:'Kew',postcode:'3101',
    address:(45+index)+' Example Road, Kew VIC 3101',sector:index < 3 ? 'public':'private',
    coordinates:[-37.803+index*.005,145.030+index*.011],approximate:index === 1,
  })),
];
const OP_SCHOOL_UPDATE_TYPES = {
  base:['学校基础数据','preview'], profile:['ACARA 学校画像','preview'], fees:['私校国际生学费','preview'],
  zones:['官方学区','preview'], rental:['租金中位价','preview'], property:['房价中位价','preview'],
  crime:['区域犯罪统计','preview'], radius:['重算周边半径关联','direct'], market:['重算周边居住成本','direct'],
  safety:['重算周边区域安全摘要','direct'], import:['学校资料批次导入','review'],
  academic:['学业成绩','review'], collection:['学校资料采集草稿','review'],
};
const OP_SCHOOL_UPDATE_STATUS = {
  preview:'待确认',published:'已发布',partial:'部分发布',pending:'待审核',reviewed:'审核完成',
  error:'失败',upload:'待上传',empty:'无可用数据',direct:'已重算',rolledBack:'已回滚',skipped:'已跳过',
};
const OP_SCHOOLS = {
  records:OP_SCHOOL_FIXTURES.map(row=>({
    ...OP_SCHOOL_DEFAULTS,campuses:[],sources:[],results:[],history:[],fee:null,website:'https://school.example.test',...row,
  })),
  universities:[
    {id:'U-DEMO-41',name:'Southern Coast University（虚构）',alias:'SCU',state:'VIC',city:'Melbourne',status:'Active',source:'大学课程简章 · 2026',
      pathways:[{id:'PATH-DEMO-41',code:'FOUND-BUS',name:'预科 → 本科',level:'本科',source:'大学课程简章 · 2026',
        segments:[{order:1,provider:'Southern Pathway College（虚构）',level:'预科'}]}],
      courses:[{id:'COURSE-DEMO-41',name:'Bachelor of Business',level:'本科',major:'Business',status:'Active',location:'Melbourne'}],history:[]},
    {id:'U-DEMO-42',name:'Western Bay University（虚构）',alias:'WBU',state:'WA',city:'Perth',status:'Active',source:'大学课程简章 · 2026',
      pathways:[],courses:[],history:[]},
  ],
  jobs:[],sequence:50,finish:0,settings:{academic:{},sourceChecks:{},mappingRevision:1,mappings:[]},
  filters:{query:'',state:'',sector:'',level:'',university:'',universityState:'',universityStatus:'',map:null,jobStatus:'',jobQuery:''},
  area:{},profile:{},zone:{},metrics:{},schedule:[
    {id:'SCHED-VIC-26',state:'VIC',year:'2026',name:'VIC 公校国际学生费用（演示）',source:'州教育局 · 2026',amount:16800,active:true},
    {id:'SCHED-NSW-26',state:'NSW',year:'2026',name:'NSW 公校国际学生费用（演示）',source:'州教育局 · 2026',amount:17500,active:true},
  ],
};

function opSchoolText(value) { return String(value ?? '').trim(); }
function opSchoolNormal(value) { return opSchoolText(value).toLowerCase().replace(/（虚构）|\(demo\)|[^a-z0-9\u4e00-\u9fff]/g,''); }
function opSchoolDay() { return typeof OP_DATE === 'string' ? OP_DATE : '2026-12-10'; }
function opSchoolActor() { return typeof state === 'undefined' ? '演示用户' : state.role; }
function opSchoolID(prefix) { return prefix+'-'+String(++OP_SCHOOLS.sequence).padStart(2,'0'); }
function opSchoolRequire(capability) {
  if (!opCan(capability) || (capability === 'school-edit' && !opCan('schools'))) throw new Error('当前角色没有此操作权限。');
}
function opSchoolOwn(id,deleted=false) {
  const row = OP_SCHOOLS.records.find(school=>school.id===id && (deleted || !school.deletedAt));
  if (!row) throw new Error('学校不存在或当前不可见。');
  return row;
}

function opSchoolOrigin(row, action, detail) {
  row.history.unshift({action,detail,date:opSchoolDay(),actor:opSchoolActor()});
  opEvent('学校管理',action,row.id,detail);
}

function opSchoolProfile(name) {
  const key = opSchoolNormal(name);
  if (!key) return null;
  const rows = OP_SCHOOLS.records.filter(row=>!row.deletedAt);
  const identity = rows.find(row=>opSchoolNormal(row.id)===key || row.id.split('-').at(-1)===key);
  const names = rows.filter(row=>[row.name,...row.aliases].some(value=>opSchoolNormal(value)===key));
  return identity || (names.length === 1 ? names[0] : null);
}

function opSchoolOptions(ctx) {
  if (ctx?.record?.higher) return OP_SCHOOLS.universities.filter(row=>row.status==='Active').map(row=>({
    id:Number(row.id.split('-').at(-1)),resourceId:row.id,name:row.name,sector:'higher',city:row.city,state:row.state,href:'schools/universities/'+row.id,
  }));
  return OP_SCHOOLS.records.filter(row=>!row.deletedAt).map(row=>({
    id:Number(row.id.split('-').at(-1)),resourceId:row.id,name:row.name,sector:row.sector.startsWith('private')?'private':'public',
    city:row.city,state:row.state,href:'schools/list/'+row.id,
  }));
}

function opSchoolMatches(query,rows=OP_SCHOOLS.records) {
  const key = opSchoolNormal(query);
  return rows.filter(row=>!row.deletedAt && (!key || [row.id,row.name,...row.aliases,row.suburb,row.city,row.state]
    .some(value=>opSchoolNormal(value).includes(key))));
}

function opSchoolFeeNumber(value, title='金额') {
  const raw = opSchoolText(value);
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) throw new Error(title+'须为有效正数，最多两位小数。');
  return Number(raw);
}

function opSchoolYear(value) {
  const year = opSchoolText(value);
  if (!/^20\d{2}$/.test(year)) throw new Error('请填写有效的 20xx 数据年份。');
  return year;
}

function opSaveSchool(data,id='') {
  opSchoolRequire('school-edit');
  const prior = id ? opSchoolOwn(id) : null;
  const clean = Object.fromEntries(['name','state','city','suburb','postcode','address','website','sector'].map(key=>[key,opSchoolText(data[key])]));
  if (Object.values(clean).some(value=>!value)) throw new Error('名称、州、城市、街区、邮编、地址、网址和学校性质均为必填项。');
  if (!OP_SCHOOL_STATES.includes(clean.state) || !Object.hasOwn(OP_SCHOOL_TYPES,clean.sector) || !/^\d{4}$/.test(clean.postcode)) {
    throw new Error('请核对州、学校性质或四位邮编。');
  }
  if (!/^https?:\/\/[^\s]+$/i.test(clean.website)) throw new Error('请填写有效的 HTTP 或 HTTPS 来源网址。');
  const allowed = ['Yes','No','Unknown'];
  const aliases = (Array.isArray(data.aliases) ? data.aliases : String(data.aliases ?? '').split(/[;,，\n]/))
    .map(opSchoolText).filter(Boolean);
  const duplicates = OP_SCHOOLS.records.filter(row=>!row.deletedAt && row.id !== id && row.state === clean.state &&
    (opSchoolNormal(row.website) === opSchoolNormal(clean.website) ||
      [row.name,...row.aliases].some(name=>opSchoolNormal(name) === opSchoolNormal(clean.name))));
  if (duplicates.length && (!prior || prior.name !== clean.name) && data.confirmDuplicate !== '1') {
    throw new Error('发现同名、别名或网址相似的学校。请核对 '+duplicates.map(row=>row.id+' '+row.name).join('、')+' 后明确确认是否继续。');
  }
  const row = prior || {id:opSchoolID('S-DEMO'),campuses:[],fee:null,sources:[],history:[],results:[]};
  const model = {...OP_SCHOOL_DEFAULTS,...prior,...clean,aliases:[...new Set(aliases)],notes:opSchoolText(data.notes)};
  for (const field of ['interview','language','ib','aeas','idat','ielts']) {
    const value = opSchoolText(data[field] ?? model[field]);
    model[field] = allowed.includes(value) ? value : 'Unknown';
  }
  model.level = opSchoolText(data.level ?? model.level) || 'Unknown';
  model.gender = opSchoolText(data.gender ?? model.gender) || 'Unknown';
  model.lodging = opSchoolText(data.lodging ?? model.lodging) || 'Unknown';
  model.certificate = opSchoolText(data.certificate ?? model.certificate) || 'Unknown';
  if (!model.sector.endsWith('_language_school') && model.certificate === 'Unknown') {
    model.certificate = {VIC:'VCE',NSW:'HSC',QLD:'QCE',SA:'SACE',WA:'WACE',ACT:'ACT Senior Secondary Certificate',TAS:'TCE',NT:'NTCET'}[model.state] || 'Unknown';
  }
  Object.assign(row,model);
  if (!prior) OP_SCHOOLS.records.push(row);
  opSchoolOrigin(row,prior ? '保存学校资料':'创建学校',clean.name+' · '+clean.state);
  return row;
}

function opArchiveSchool(id,deleted) {
  opSchoolRequire('school-edit');
  const row = opSchoolOwn(id,true);
  if (!!row.deletedAt === deleted) throw new Error(deleted?'学校已删除。':'学校当前未删除。');
  row.deletedAt = deleted ? opSchoolDay() : '';
  row.deletedBy = deleted ? opSchoolActor() : '';
  opSchoolOrigin(row,deleted?'删除学校':'恢复学校',row.name);
  return row;
}

function opSchoolUpdate(id) {
  const job = OP_SCHOOLS.jobs.find(row=>row.id===id);
  if (!job) throw new Error('找不到该更新任务。');
  return job;
}

function opSchoolUpdateNote(job,action,detail,status='') {
  job.logs.unshift({action,detail,date:opSchoolDay(),actor:opSchoolActor()});
  opEvent('数据更新',action,job.id,detail,status || OP_SCHOOL_UPDATE_STATUS[job.status]);
}

function opSchoolDraftRows(type, data, school, amount, year, source) {
  const field = {base:'address',profile:'profile',fees:'fee',zones:'zone',rental:'rental',property:'property',crime:'crime',
    academic:'results',collection:'source',import:'address'}[type];
  const areaField = ['rental','property','crime'].includes(field);
  const old = areaField ? OP_SCHOOLS.area[field+':'+school.id] : field in school ? school[field] : OP_SCHOOLS[field]?.[school.id];
  const newValue = ({
    address:data.address || '41 Example Road, Box Hill VIC 3128 · 主入口',
    profile:{year,enrolment:735,icsea:1055,period:year,source},
    fee:{year,amount,level: data.level || 'Year 7–12',scope:'全校',source,status:'已核对'},
    zone:{year,grade:'Year 7',notes:'已核对州官方学校区域范围',source},
    ...(areaField ? {[field]:{year,amount,category:type,source}} : {}),
    results:{year,source,ranking:Number(data.ranking || 28),level:'Year 12'},
    source:{name:source,kind:'采集来源',date:opSchoolDay(),status:'待审核',notes:data.notes || '待核对来源原文。'},
  })[field];
  const first = {schoolId:school.id,field,old:structuredClone(old),value:newValue,source,year,status:'valid',reason:'名称与来源已匹配'};
  if (data.state && data.state!==school.state) {
    first.status = 'unmatched';
    first.reason = '所选学校与来源覆盖州不一致。';
  }
  if (type === 'fees' && school.sector !== 'private') {
    first.status = 'invalid';
    first.reason = '此任务仅更新私立学校国际生费用；请核对公校统一费用表入口。';
  }
  if (data.scenario === 'clean') return [first];
  return [first,
    {...first,schoolId:'外部学校未匹配',status:'unmatched',reason:'同名候选与州或地址不符'},
    {...first,status:'invalid',source:'',reason:'缺少原件或可核对来源'},
    {...first,status:'invalid',year:String(Number(year)-1),reason:'较旧来源，供对照保留'}];
}

function opStartSchoolUpdate(type,data) {
  opSchoolRequire(['import','collection'].includes(type) ? 'school-edit':'updates');
  if (type === 'academic') opSchoolRequire('academic');
  if (!Object.hasOwn(OP_SCHOOL_UPDATE_TYPES,type)) throw new Error('请选择有效的更新类型。');
  const [label,mode] = OP_SCHOOL_UPDATE_TYPES[type];
  const source = opSchoolText(data.source);
  const year = mode === 'direct' ? opSchoolDay().slice(0,4) : opSchoolYear(data.year);
  if (mode !== 'direct' && !source) throw new Error('请填写来源名称或来源文件。');
  const amount = ['fees','rental','property','crime'].includes(type) && data.scenario !== 'missing'
    ? opSchoolFeeNumber(data.amount || '21800') : 0;
  if (data.state && !OP_SCHOOL_STATES.includes(data.state)) throw new Error('请选择有效州。');
  const school = opSchoolOwn(data.schoolId || 'S-DEMO-41');
  const status = data.scenario === 'missing' ? (type === 'academic'?'upload':'error')
    : data.scenario === 'empty' ? 'empty' : mode === 'direct' ? 'direct' : mode === 'review' ? 'pending' : 'preview';
  const job = {id:opSchoolID('UPD'),type,label,source:source || '现有资料',year,state:data.state || school.state,date:opSchoolDay(),
    status,rows:[],snapshots:[],runs:0,published:0,logs:[],mode,finish:0};
  if (['pending','preview'].includes(status)) job.rows = opSchoolDraftRows(type,data,school,amount,year,source);
  if (status === 'direct') {
    OP_SCHOOLS.metrics[school.id] = {...OP_SCHOOLS.metrics[school.id],[type]:{year,updatedAt:opSchoolDay(),count:1}};
    job.published = 1;
    job.finish = ++OP_SCHOOLS.finish;
  }
  OP_SCHOOLS.jobs.unshift(job);
  opSchoolUpdateNote(job,'创建更新任务',status==='error'?'缺少来源文件，正式资料保留。':
    status==='upload'?'缺少文件，等待上传。':status==='empty'?'解析完成，未找到可用记录。':
      status==='direct'?'派生资料已按现有来源重算。':job.rows.length+' 行已进入预览或审核。');
  return job;
}

function opSchoolUpdateStore(row,includeDeleted=false) {
  const school = opSchoolOwn(row.schoolId,includeDeleted);
  if (['rental','property','crime'].includes(row.field)) return [OP_SCHOOLS.area,row.field+':'+row.schoolId];
  if (['profile','zone'].includes(row.field)) return [OP_SCHOOLS[row.field],row.schoolId];
  return [school,row.field];
}

function opPublishSchoolUpdate(id) {
  opSchoolRequire('updates');
  const job = opSchoolUpdate(id);
  if (job.mode !== 'preview') throw new Error('请在该任务的专用工作区逐行审核或检查重算结果。');
  if (!['preview','published','partial'].includes(job.status)) throw new Error('没有可发布的预览。');
  let published = 0;
  let rejected = 0;
  for (const row of job.rows) {
    if (!['valid','published'].includes(row.status)) { rejected++; continue; }
    let target, field;
    try { [target,field] = opSchoolUpdateStore(row); }
    catch (error) { row.status = 'invalid'; row.reason = error.message; rejected++; continue; }
    job.snapshots.push({schoolId:row.schoolId,field:row.field,existed:Object.hasOwn(target,field),value:structuredClone(target[field])});
    target[field] = structuredClone(row.value);
    row.status = 'published';
    opSchoolOrigin(opSchoolOwn(row.schoolId),'发布学校更新',job.id+' · '+job.label);
    published++;
  }
  job.published = published;
  job.runs++;
  job.finish = ++OP_SCHOOLS.finish;
  job.status = published ? rejected ? 'partial':'published' : 'empty';
  opSchoolUpdateNote(job,job.runs===1?'发布更新':'重复提交发布','已发布 '+published+' 行，未发布 '+rejected+' 行，第 '+job.runs+' 次。');
  return job;
}

function opSchoolRollbackTarget() {
  return OP_SCHOOLS.jobs.filter(job=>['published','partial'].includes(job.status) && job.snapshots.length)
    .sort((left,right)=>right.finish-left.finish)[0];
}

function opRollbackSchoolUpdate() {
  opSchoolRequire('updates');
  const job = opSchoolRollbackTarget();
  const result = {id:opSchoolID('UPD'),type:'rollback',mode:'rollback',label:'回滚最近更新',target:job?.id || '',
    year:job?.year || '',date:opSchoolDay(),source:job?.source || '',status:job?'rolledBack':'error',
    rows:[],logs:[],snapshots:[],published:0,restored:0,finish:++OP_SCHOOLS.finish};
  if (job) {
    for (const snapshot of [...job.snapshots].reverse()) {
      const [target,field] = opSchoolUpdateStore(snapshot,true);
      if (snapshot.existed) target[field] = structuredClone(snapshot.value);
      else delete target[field];
      result.restored++;
      opSchoolOrigin(opSchoolOwn(snapshot.schoolId,true),'回滚学校更新',job.id+' · '+job.label);
    }
    job.rows.filter(row=>row.status==='published').forEach(row=>row.status='rolledBack');
    job.status = 'rolledBack';
    job.restored = result.restored;
    opSchoolUpdateNote(job,'更新已回滚','由 '+result.id+' 恢复 '+result.restored+' 项。');
  }
  OP_SCHOOLS.jobs.unshift(result);
  opSchoolUpdateNote(result,'请求回滚',job?'恢复 '+job.id+' 的 '+result.restored+' 项快照。':'没有可恢复的已发布更新快照。');
  return result;
}

function opReviewSchoolUpdate(id,index,action) {
  const job = opSchoolUpdate(id);
  opSchoolRequire(job.type==='academic'?'academic':'school-edit');
  if (job.type==='academic') opSchoolRequire('updates');
  if (job.mode !== 'review') throw new Error('这项更新通过批次发布。');
  const row = job.rows[index];
  if (!row || ['published','reviewed','skipped'].includes(row.status)) throw new Error('此行已经处理或不存在。');
  if (!['approve','skip'].includes(action)) throw new Error('请选择确认或跳过。');
  if (action === 'skip') row.status = 'skipped';
  else {
    if (row.status!=='valid') throw new Error('来源或学校匹配未达到发布条件。');
    const school = opSchoolOwn(row.schoolId);
    if (job.type==='academic') {
      if (school.results.some(result=>result.year===row.year && result.source===row.source)) {
        row.status='skipped';
        row.reason='同一学校、年份与来源已发布，保留既有记录。';
      } else {
        school.results.unshift(structuredClone(row.value));
        row.status='published';
        job.published++;
        opSchoolOrigin(school,'发布学业成绩',job.id+' · '+row.source);
      }
    } else if (job.type==='import') {
      if (!school.address) school.address = row.value;
      row.status='published';
      job.published++;
      opSchoolOrigin(school,'合并学校资料',job.id+' · 保留现有非空字段');
    } else {
      row.status='reviewed';
      opSchoolOrigin(school,'审核采集草稿',job.id+' · 草稿审核结果为已通过');
    }
  }
  job.status = job.rows.every(item=>['published','reviewed','skipped'].includes(item.status)) ? 'reviewed':'pending';
  opSchoolUpdateNote(job,'审核第 '+(index+1)+' 行',row.reason+' · '+OP_SCHOOL_UPDATE_STATUS[row.status]);
  return job;
}

const OP_SCHOOL_TABS = {list:'中小学与语言学校',universities:'大学目录',courses:'课程与路径',map:'半径找学校',deleted:'已删除学校'};
const OP_UPDATE_TABS = {sources:'数据源与任务',preview:'更新预览',logs:'同步与回滚',import:'学校资料导入',
  academic:'学业成绩',drafts:'采集草稿',mappings:'SignedOffer 映射'};
const OP_SCHOOL_FIELD_NAMES = {
  address:'学校地址',profile:'ACARA 学校画像',fee:'国际学费',zone:'官方学区',
  area:'区域指标',results:'学业成绩',source:'采集资料',
};
const OP_SCHOOL_MAP_CENTERS = {
  boxhill:{label:'Box Hill · VIC',coords:[-37.819,145.124],state:'VIC',approximate:true},
  melbourne:{label:'Melbourne CBD · VIC',coords:[-37.814,144.963],state:'VIC',approximate:true},
  northfield:{label:'41 Example Road · VIC',coords:[-37.818,145.124],state:'VIC',approximate:false},
  chatswood:{label:'Chatswood · NSW',coords:[-33.795,151.182],state:'NSW',approximate:true},
};

function opSchoolHref(key,tab,id='',sub='') { return [key,tab,id,sub].filter(Boolean).map(encodeURIComponent).join('/'); }
function opSchoolNavigate(key,tab,id='',sub='') { location.hash=opSchoolHref(key,tab,id,sub); }
function opSchoolLink(label,key,tab,id='',sub='') { return link(esc(label),opSchoolHref(key,tab,id,sub),'small'); }
function opSchoolKV(rows) { return finTable(['字段','记录'],rows.map(row=>row.map(esc))); }
function opSchoolStates(all=false) { return [...(all?[['','全部州']]:[]),...OP_SCHOOL_STATES.map(code=>[code,code])]; }
function opSchoolSelect(label,name,values,current='',required=true) {
  const options = values.map(([value,text])=>'<option value="'+esc(value)+'"'+(String(value)===String(current)?' selected':'')+'>'+esc(text)+'</option>').join('');
  return '<label>'+esc(label)+'<select name="'+esc(name)+'"'+(required?' required':'')+'>'+options+'</select></label>';
}

function opSchoolTabs(key,tab) {
  const entries = Object.entries(key==='schools'?OP_SCHOOL_TABS:OP_UPDATE_TABS)
    .filter(([id])=>!(id==='deleted' && !opCan('school-edit')) && !(id==='mappings' && !opCan('admin')));
  return '<nav class="fin-nav" aria-label="'+(key==='schools'?'学校资源':'数据更新')+'">'
    +entries.map(([id,label])=>'<a href="#'+opSchoolHref(key,id)+'"'+(tab===id?' aria-current="page"':'')+'>'+esc(label)+'</a>').join('')
    +'</nav><label class="fin-route-picker">工作区<select data-route-picker>'
    +entries.map(([id,label])=>'<option value="'+opSchoolHref(key,id)+'"'+(tab===id?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>';
}

function opSchoolAction(confirmText,detail,save,submit='确认') {
  finForm(confirmText,'<p class="wide">'+esc(detail)+'</p><label class="wide"><input type="checkbox" name="ack" value="1" required> 已核对适用对象与此次操作</label>',
    data=>{
      if (data.ack!=='1') throw new Error('请先确认操作。');
      return save();
    },submit);
}

function opSchoolEditForm(school) {
  const s = school || {state:'VIC',sector:'private'};
  const fields = [
    ['学校名称','name'],['城市','city'],['街区','suburb'],['邮编','postcode'],['街道地址','address'],['来源网址','website'],
  ].map(([title,key])=>inputField(title,key,s[key]||'',{required:true})).join('');
  const statuses = [['Unknown','Unknown · 待核实'],['Yes','是'],['No','否']];
  const requirements = [
    ['面试','interview'],['校内语言支持','language'],['IB','ib'],['AEAS','aeas'],['IDAT','idat'],['IELTS','ielts'],
  ].map(([title,key])=>opSchoolSelect(title,key,statuses,s[key] || 'Unknown')).join('');
  const body = fields+opSchoolSelect('州','state',opSchoolStates(),s.state)+opSchoolSelect('学校类型','sector',Object.entries(OP_SCHOOL_TYPES),s.sector)
    +inputField('正式名称以外的搜索别名','aliases',s.aliases?.join('，') || '',{wide:true})
    +inputField('接受年级','level',s.level || 'Unknown')+inputField('州证书','certificate',s.certificate||'Unknown')
    +requirements+inputField('住宿','lodging',s.lodging || 'Unknown')+inputField('性别类别','gender',s.gender || 'Unknown')
    +inputField('备注','notes',s.notes || '',{textarea:true,wide:true})
    +'<label class="wide"><input type="checkbox" name="confirmDuplicate" value="1"> 如发现重复候选，我已核对后确认继续</label>';
  finForm(school?'编辑学校资料':'新增学校',body,data=>{
    const result = opSaveSchool(data,school?.id);
    opSchoolNavigate('schools','list',result.id);
    return '学校资料已保存。';
  },'保存学校资料');
}

function opSchoolSourceForm(school) {
  finForm('登记资料来源',inputField('来源名称','name','',{required:true})
    +opSchoolSelect('资料类型','kind',[['学校资料','学校资料'],['学校简介','学校简介'],['费用来源','费用来源'],['地址与校区','地址与校区']])
    +'<label class="wide">原件（可选）<input name="file" type="file" accept=".pdf,.csv,.xlsx,.png,.jpg"></label>'
    +inputField('核对说明','notes','',{textarea:true,wide:true,required:true}),data=>{
      opSchoolRequire('school-edit');
      opSchoolOwn(school.id);
      const name = opSchoolText(data.name), notes = opSchoolText(data.notes);
      if (!name || !notes) throw new Error('请填写来源名称和核对说明。');
      const file = data.file?.name ? data.file : null;
      if (file && (!/\.(pdf|csv|xlsx|png|jpe?g)$/i.test(file.name) || !file.size || file.size > 20*1024*1024)) {
        throw new Error('请选择支持的非空资料文件，最大 20 MiB。');
      }
      school.sources.unshift({name,kind:data.kind,notes,date:opSchoolDay(),status:'待审核',file});
      opSchoolOrigin(school,'新增资料来源',name);
      return '资料来源已登记，可从学校详情查看。';
    },'保存来源');
}

function opSchoolViewSource({name,notes,kind,date,status,file}) {
  const action = file instanceof Blob ? finButton('下载原件',()=>opSchoolDownload(file,file.name),'small') : '';
  const preview = file instanceof Blob && /^image\/(png|jpeg)$/.test(file.type) ? URL.createObjectURL(file) : '';
  const body = '<p class="muted">'+esc(file?.name?'当前会话中的上传原件':'来源摘要 · 演示资料')+'</p>'
    +opSchoolKV([['类型',kind],['登记日期',date],['状态',status],['原件标识',file?.name || name],['来源内容',notes]])
    +(preview?'<img src="'+esc(preview)+'" alt="'+esc(name)+'" style="display:block;max-inline-size:100%;margin:12px auto;">':'');
  openDialog(name,body,action);
  if (preview) setTimeout(()=>URL.revokeObjectURL(preview),60000);
}

function opSchoolFeeRows(row) {
  const official = row.sector==='public' ? OP_SCHOOLS.schedule.find(item=>item.state===row.state && item.active) : null;
  const fee = official ? {...official,level:row.level,scope:'州统一费用表',status:'生效'} : row.fee;
  return fee ? [[esc(fee.year),esc(fee.level),finMoney(fee.amount*100),esc(fee.scope),esc(fee.source),badge(fee.status)]] : [];
}

function opSchoolDetail(row) {
  const canEdit = opCan('school-edit') && !row.deletedAt;
  const back = opSchoolLink('返回学校库','schools','list');
  const actions = back+(canEdit?finButton('编辑学校资料',()=>opSchoolEditForm(row),'small primary')+
    finButton('删除学校',()=>opSchoolAction('删除学校','删除后将从搜索及选校列表移除，仍可在已删除学校中恢复。',()=>{
      opArchiveSchool(row.id,true);
      opSchoolNavigate('schools','deleted');
      return '学校已移入已删除列表。';
    },'删除学校'),'small'):'');
  const address = [['英文校名',row.name],['搜索别名',row.aliases.join('、')||'未登记'],['主地址',row.address],
    ['年级',row.level],['学校类型',OP_SCHOOL_TYPES[row.sector]],['州／城市',row.state+' · '+row.city],
    ['网站',row.website],['备注',row.notes||'—']];
  const admissions = [['校内语言支持',row.language],['面试',row.interview],['州证书',row.certificate],['IB',row.ib],
    ['AEAS／IDAT／IELTS',[row.aeas,row.idat,row.ielts].join('／')],['住宿',row.lodging],['性别类别',row.gender]];
  const campuses = row.campuses.map(item=>[esc(item.label),esc(item.location),esc(item.source),
    row.sources.some(source=>source.name===item.source)
      ?finButton('查看来源',()=>opSchoolViewSource(row.sources.find(source=>source.name===item.source)),'small'):'—']);
  const sources = row.sources.map(source=>[esc(source.kind),esc(source.name),esc(source.date),badge(source.status),
    finButton('查看原件与依据',()=>opSchoolViewSource(source),'small')]);
  const latestProfile = OP_SCHOOLS.profile[row.id], zone = OP_SCHOOLS.zone[row.id];
  const results = row.results.map(result=>[esc(result.year),esc(result.level),esc(result.ranking),esc(result.source)]);
  const facts = [latestProfile&&['ACARA 画像',latestProfile.year+' · '+latestProfile.enrolment+' 名学生 · '+latestProfile.source],
    zone&&['官方学区',zone.year+' · '+zone.grade+' · '+zone.notes]].filter(Boolean);
  for (const type of ['rental','property','crime']) {
    const area = OP_SCHOOLS.area[type+':'+row.id];
    if (area) facts.push([OP_SCHOOL_UPDATE_TYPES[type][0],area.year+' · '+area.amount+' · '+area.source]);
  }
  const history = row.history.map(item=>[esc(item.action),esc(item.detail),esc(item.actor),esc(item.date)]);
  const downstream = row.id === 'S-DEMO-41' ? '<p>本轮学校资料可在周子涵的学校方案和 Offer 工作区定位。</p>'
    +opSchoolLink('周子涵 · 学校方案','admissions','D2026002','plans','1')+
    opSchoolLink('许安然 · 录取与付款','admissions','D2026003','offers','1') : '';
  const fee = opSchoolFeeRows(row);
  const summary = fee.length?'<p><strong>'+fee[0][2]+'</strong> · '+fee[0][3]+' · '+fee[0][0]+' 年</p>'
    +'<p class="muted">'+fee[0][1]+' · '+fee[0][4]+' '+fee[0][5]+'</p>':'<p>学费待核实。</p>';
  const feeSource = row.sources.find(source=>source.name===row.fee?.source) ||
    (row.fee && {name:row.fee.source,kind:'费用来源',date:row.fee.year,status:row.fee.status,
      notes:row.fee.scope+' · '+row.fee.level+' · '+finMoney(row.fee.amount*100)});
  const feeJob = OP_SCHOOLS.jobs.find(job=>job.type==='fees' && job.source===row.fee?.source &&
    ['published','partial'].includes(job.status) && job.rows.some(change=>change.schoolId===row.id && change.status==='published'));
  return finHeader(row.name,row.id+' · '+row.state+(row.deletedAt?' · 已删除':''),actions)
    +'<div class="op-columns"><div>'
    +finCard('原始校区资料',finTable(['地点名称','来源中的地址','资料来源','操作'],campuses,'未登记独立地点资料。')
      +'<p class="muted">地点来自已有学校资料。注册、招生开放和校区费率各按其来源核对。</p>')
    +finCard('国际学生费用',summary,(feeSource?finButton('查看学费依据',()=>opSchoolViewSource(feeSource),'small'):'')
      +(feeJob && opCan('updates')?opSchoolLink('查看发布任务','updates','preview',feeJob.id):''))
    +'</div><div>'
    +finCard('学校身份',opSchoolKV(address))
    +'</div></div>'
    +finCard('招生与入学要求',opSchoolKV(admissions))
    +finCard('资料来源',finTable(['资料类型','来源','登记日期','状态','操作'],sources,'尚无已登记来源。'),
      canEdit?finButton('登记资料来源',()=>opSchoolSourceForm(row),'small'):'')
    +(facts.length?finCard('学校及区域指标',opSchoolKV(facts)):'')
    +finCard('学业成绩',finTable(['年份','年级','排名','来源'],results,'暂无经审核成绩。'))
    +(downstream?finCard('关联业务',downstream):'')
    +finCard('学校变更历史',finTable(['动作','记录内容','操作人','日期'],history));
}

function opSchoolFilterDialog() {
  const current = OP_SCHOOLS.filters;
  finForm('筛选学校',inputField('学校名称、别名或地区','query',current.query)
    +opSchoolSelect('州','state',opSchoolStates(true),current.state,false)
    +opSchoolSelect('学校类型','sector',[['','全部'],...Object.entries(OP_SCHOOL_TYPES)],current.sector,false)
    +inputField('年级关键词','level',current.level),data=>{
      Object.assign(current,{query:opSchoolText(data.query),state:data.state,sector:data.sector,level:opSchoolText(data.level)});
    },'应用筛选');
}

function opSchoolListPage(tab,id) {
  if (id) {
    const school = OP_SCHOOLS.records.find(row=>row.id===id && !row.deletedAt);
    return school ? opSchoolDetail(school) : finHeader('学校不可见','该学校不存在或已删除。',opSchoolLink('返回学校库','schools','list'));
  }
  const filter = OP_SCHOOLS.filters;
  const visible = OP_SCHOOLS.records.filter(row=>!row.deletedAt);
  const rows = opSchoolMatches(filter.query)
    .filter(row=>(!filter.state || row.state===filter.state) && (!filter.sector || row.sector===filter.sector)
      && (!filter.level || row.level.toLowerCase().includes(filter.level.toLowerCase())));
  const counts = OP_SCHOOL_STATES.filter(code=>visible.some(item=>item.state===code)).map(code=>finButton(
    code+' · '+visible.filter(item=>item.state===code).length+' 所',()=>{
      filter.state=code;
      filter.query='';
      render();
    },'small')).join('');
  const search = '<form id="op-school-search" class="table-toolbar" role="search"><label>学校名称、别名或地区'
    +'<input name="query" type="search" value="'+esc(filter.query)+'" placeholder="输入校名或别名"></label><button type="submit" class="btn primary">搜索</button></form>';
  const detail = rows.map(row=>[
    opSchoolLink(row.name,'schools','list',row.id)+'<small>'+esc(row.id)+'</small>',esc(row.state+' · '+row.city),
    esc(OP_SCHOOL_TYPES[row.sector]),esc(row.level),esc(row.campuses.length?row.campuses.length+' 处来源地点':'待核实'),
    esc(row.fee?.scope || (row.sector==='public'?'州费用表':'待核实')),
  ]);
  const actions = (opCan('school-edit')?finButton('新增学校',()=>opSchoolEditForm(),'small primary'):'')
    +(opCan('updates')?opSchoolLink('数据更新中心','updates','sources'):'')
    +(opCan('school-edit')?opSchoolLink('学校资料导入','schools','import')+opSchoolLink('采集草稿','schools','drafts'):'')
    +(opCan('admin')?opSchoolLink('州统一费用表','schools','fees'):'');
  const criteria = [filter.state,OP_SCHOOL_TYPES[filter.sector],filter.level].filter(Boolean).join(' · ');
  return finHeader('学校资源','从学校名称、别名、所在州和招生年级查找资料。',actions)
    +finCard('学校资料库',search+('<div class="head-actions">'+counts+'</div>')
      +'<p class="muted">'+rows.length+' 所可见学校'+(criteria?' · '+esc(criteria):'')+'</p>'
      +finTable(['学校','州／城市','性质','招生年级','校区信息','学费归属'],detail,'未找到符合筛选条件的学校。'),
      finButton('高级筛选',opSchoolFilterDialog,'small')+(criteria?finButton('清除筛选',()=>{
        Object.assign(filter,{query:'',state:'',sector:'',level:''});render();
      },'small'):''));
}

function opSchoolDeletedPage() {
  if (!opCan('school-edit')) return denied();
  const restore = row=>finButton('恢复学校',()=>opSchoolAction('恢复学校','将恢复 '+row.name+' 到学校目录。',()=>{
    opArchiveSchool(row.id,false);
    return '已恢复学校。';
  },'确认恢复'),'small');
  const rows = OP_SCHOOLS.records.filter(row=>row.deletedAt).map(row=>[esc(row.name),esc(row.state),esc(row.deletedAt),esc(row.deletedBy),restore(row)]);
  return finHeader('已删除学校','软删除记录及恢复操作。',opSchoolLink('返回学校库','schools','list'))
    +finCard('已删除学校',finTable(['学校','州','删除日期','删除人','操作'],rows,'暂无已删除学校。'));
}

function opSchoolDownload(blob,filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href=url;
  anchor.download=filename;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

function opSchoolDistance(left,right) {
  const radians = angle=>angle*Math.PI/180;
  const term = Math.sin(radians(right[0]-left[0])/2)**2+
    Math.cos(radians(left[0]))*Math.cos(radians(right[0]))*Math.sin(radians(right[1]-left[1])/2)**2;
  return 6371*2*Math.asin(Math.sqrt(term));
}

function opSchoolMapPage() {
  const query = OP_SCHOOLS.filters.map;
  const center = query&&OP_SCHOOL_MAP_CENTERS[query.center];
  const inputs = Object.entries(OP_SCHOOL_MAP_CENTERS).map(([value,item])=>[value,item.label]);
  const action = finButton('查询区域半径',()=>finForm('按地址或 Suburb 找学校',
    opSchoolSelect('中心位置','center',[['','无法解析或未知地点'],...inputs],query?.center || 'boxhill',false)
    +opSchoolSelect('查询半径','radius',[[5,'5 km'],[10,'10 km'],[15,'15 km'],[20,'20 km']],query?.radius||10)
    +opSchoolSelect('学校类型','sector',[['','全部'],...Object.entries(OP_SCHOOL_TYPES)],query?.sector||'',false)
    +inputField('招生年级关键词','level',query?.level || ''),data=>{OP_SCHOOLS.filters.map=data;},'查询'),'small primary');
  const top = finHeader('区域半径找学校','按来源坐标估算学校与选定地点的直线距离。',action);
  if (!query) return top+finCard('查询位置','<p>选择一处地址或 Suburb，并设置搜索半径。</p>');
  if (!center) return top+finCard('地点无法识别','<p>未找到此地址或街区，请选择可核对的中心位置。</p>');
  const records = OP_SCHOOLS.records.filter(row=>!row.deletedAt && row.state===center.state
    && (!query.sector||row.sector===query.sector)&&(!query.level||row.level.toLowerCase().includes(query.level.toLowerCase())));
  const within = records.filter(row=>row.coordinates).map(row=>({row,distance:opSchoolDistance(center.coords,row.coordinates)}))
    .filter(({distance})=>distance<=Number(query.radius)).sort((a,b)=>a.distance-b.distance);
  const rows = within.map(({row,distance})=>[opSchoolLink(row.name,'schools','list',row.id),esc(distance.toFixed(2)+' km'),
    esc(row.level),esc(row.approximate?'街区中心近似':'演示学校坐标')]);
  const radius = Number(query.radius);
  const markers = within.filter(item=>item.distance>0.1).map(({row},index)=>{
    const y=50-(row.coordinates[0]-center.coords[0])*2220/radius;
    const x=50+(row.coordinates[1]-center.coords[1])*2220*Math.cos(center.coords[0]*Math.PI/180)/radius;
    return '<a href="#'+opSchoolHref('schools','list',row.id)+'" aria-label="'+esc(row.name)+'" title="'+esc(row.name)+'"'
      +' style="position:absolute;left:'+Math.max(5,Math.min(95,x)).toFixed(2)+'%;top:'+Math.max(5,Math.min(95,y)).toFixed(2)
      +'%;transform:translate(-50%,-50%);width:1.35rem;height:1.35rem;border-radius:50%;background:#6D3CCF;color:white;display:grid;place-items:center;font-size:.72rem;">'+(index+1)+'</a>';
  }).join('');
  const sketch = '<div aria-label="相对位置示意图" style="position:relative;max-width:320px;aspect-ratio:1;border-radius:50%;'
    +'margin:.75rem auto;background:radial-gradient(circle at center,#eee7fb 0 24%,#f8f4ff 24% 49%,#eee7fb 49% 74%,#f8f4ff 74%);border:1px solid #d6c3f1;">'
    +'<span aria-label="查询中心" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:.8rem;height:.8rem;border-radius:50%;background:#412478;"></span>'+markers+'</div>';
  const csv = finButton('下载 CSV',()=>{
    const cell = value=>'"'+String(value).replaceAll('"','""')+'"';
    const lines = [['学校','直线距离 km','年级','坐标来源'],...within.map(({row,distance})=>[row.name,distance.toFixed(2),row.level,row.approximate?'近似':'学校坐标'])];
    opSchoolDownload(new Blob([lines.map(line=>line.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'学校半径查询.csv');
  },'small');
  return top+finCard(center.label+' · '+query.radius+' km', '<p class="muted">'+rows.length+' 所符合条件 · '
    +records.filter(item=>!item.coordinates).length+' 所缺坐标 · '+within.filter(item=>item.row.approximate).length+' 所为近似坐标。'
    +(center.approximate?'查询中心使用街区中心点。':'查询中心使用演示地址。')+'</p>'
    +(rows.length?sketch:'')+finTable(['学校','直线距离','招生年级','定位证据'],rows,'所选区域内没有符合条件的学校。'),csv);
}

function opUniversitySave(row,kind,data) {
  opSchoolRequire('school-edit');
  const valid = OP_SCHOOLS.universities.find(item=>item.id===row.id);
  if (valid!==row) throw new Error('大学归属无效。');
  const name = opSchoolText(data.name);
  let result = '大学资料已保存。';
  if (kind==='provider') {
    if (!name || !OP_SCHOOL_STATES.includes(data.state) || !['Active','Inactive'].includes(data.status)) {
      throw new Error('请填写大学名称、州和有效状态。');
    }
    Object.assign(row,{name,alias:opSchoolText(data.alias),state:data.state,city:opSchoolText(data.city),
      source:opSchoolText(data.source),status:data.status});
  } else if (kind==='pathway') {
    const code = opSchoolText(data.code);
    if (!name || !code || !opSchoolText(data.level)) throw new Error('课程路径名称、代码和结课层级均为必填。');
    if (row.pathways.some(item=>item.code.toLowerCase()===code.toLowerCase())) throw new Error('此大学已有相同的 Pathway 代码。');
    row.pathways.push({id:opSchoolID('PATH-DEMO'),name,code,level:data.level,source:opSchoolText(data.source),segments:[]});
    result = '课程路径已添加。';
  } else if (kind==='segment') {
    const pathway = row.pathways.find(item=>item.id===data.pathway);
    if (!pathway) throw new Error('所选 Pathway 不属于此大学。');
    const order = Number(data.order);
    if (!Number.isSafeInteger(order)||order<1||!name||!opSchoolText(data.level)) throw new Error('请填写有效顺序、机构名称及段课程级别。');
    if (pathway.segments.some(item=>item.order===order)) throw new Error('此路径中已有对应段序号。');
    pathway.segments.push({order,provider:name,level:data.level});
    result = '路径分段已添加。';
  } else if (kind==='course') {
    const level = opSchoolText(data.level), major = opSchoolText(data.major);
    if (!name||!level) throw new Error('请填写课程名称和课程层级。');
    if (row.courses.some(item=>opSchoolNormal(item.name)===opSchoolNormal(name)&&item.level===level&&
      opSchoolNormal(item.major)===opSchoolNormal(major))) return '已有相同课程，保留原记录。';
    row.courses.push({id:opSchoolID('COURSE-DEMO'),name,level,major,location:opSchoolText(data.location),status:'Active'});
    result = '课程已添加。';
  } else {
    const course = row.courses.find(item=>item.id===data.course);
    if (!course) throw new Error('课程不属于所选大学。');
    if (kind==='status') {
      if (!['Active','Inactive'].includes(data.status) || course.mergedTo) throw new Error('此课程不能直接变更状态。');
      course.status=data.status;
      result='课程状态已保存。';
    } else if (kind==='merge') {
      const authority = row.courses.find(item=>item.id===data.target && item!==course && item.status==='Active');
      if (!authority || course.mergedTo) throw new Error('请选择同一所大学的有效主课程。');
      Object.assign(course,{status:'Inactive',mergedTo:authority.id});
      result='重复课程已合并，可查看合并目标。';
    }
  }
  opSchoolOrigin(row,result.replace('。',''),row.name);
  return result;
}

function opUniversityForm(row,kind,record) {
  const labels = {provider:'编辑大学',pathway:'添加 Pathway',segment:'添加路径分段',course:'添加课程',status:'更新课程状态',merge:'合并重复课程'};
  const name = (label,value='')=>inputField(label,'name',value,{required:true});
  const level = opSchoolSelect('课程层级','level',[['预科','预科'],['本科','本科'],['研究生','研究生'],['语言','语言']],'本科');
  const status = current=>opSchoolSelect('在用状态','status',[['Active','Active'],['Inactive','Inactive']],current);
  const source = value=>inputField('来源','source',value || '',{wide:true});
  const fields = {
    provider:name('大学名称',row.name)+inputField('简称','alias',row.alias)+opSchoolSelect('州','state',opSchoolStates(),row.state)
      +inputField('城市','city',row.city)+status(row.status)+source(row.source),
    pathway:name('路径名称')+inputField('路径代码','code','',{required:true})+level+source(),
    segment:opSchoolSelect('所属路径','pathway',row.pathways.map(item=>[item.id,item.name]),record?.id)
      +inputField('分段顺序','order','1',{type:'number',min:1,required:true})+name('课程提供机构')+level,
    course:name('课程名称')+level+inputField('专业','major','')+inputField('课程资料中的地点','location',row.city),
    status:status(record?.status),
    merge:opSchoolSelect('保留的主课程','target',row.courses.filter(item=>item!==record&&item.status==='Active').map(item=>[item.id,item.name+' · '+item.id])),
  };
  finForm(labels[kind],fields[kind],data=>opUniversitySave(row,kind,{...data,course:record?.id}),'保存');
}

function opUniversityDetail(row) {
  const write = opCan('school-edit');
  const profile = opSchoolKV([['大学名称',row.name],['简称',row.alias],['州与城市',row.state+' · '+row.city],
    ['来源',row.source],['状态',row.status]]);
  const paths = row.pathways.map(item=>[esc(item.code),esc(item.name),esc(item.level),
    esc([...item.segments].sort((left,right)=>left.order-right.order).map(segment=>segment.order+'. '+segment.provider+' · '+segment.level).join('；') || '待添加'),
    write?finButton('添加路径分段',()=>opUniversityForm(row,'segment',item),'small'):'—']);
  const courses = row.courses.map(item=>[esc(item.id),esc(item.name),esc(item.level),esc(item.major || '—'),esc(item.location || '未记录'),
    badge(item.mergedTo?'已合并至 '+item.mergedTo:item.status),
    write&&!item.mergedTo?finButton('更新状态',()=>opUniversityForm(row,'status',item),'small')
      +(row.courses.some(candidate=>candidate!==item&&candidate.status==='Active')
        ?finButton('合并重复课程',()=>opUniversityForm(row,'merge',item),'small'):''):'—']);
  return finHeader(row.name,row.id+' · '+row.city,opSchoolLink('返回大学目录','schools','universities')+
    (write?finButton('编辑大学',()=>opUniversityForm(row,'provider'),'small primary'):''))
    +finCard('大学资料',profile)+finCard('课程路径',finTable(['路径代码','路径名称','最终层级','课程分段','操作'],paths),
      write?finButton('添加 Pathway',()=>opUniversityForm(row,'pathway'),'small'):'')
    +finCard('课程及地点',finTable(['课程 ID','课程','层级','专业','资料中的地点','状态','操作'],courses),
      write?finButton('添加课程',()=>opUniversityForm(row,'course'),'small'):'')
    +finCard('变更历史',finTable(['动作','结果','操作人','日期'],row.history.map(item=>[esc(item.action),esc(item.detail),esc(item.actor),esc(item.date)])));
}

function opUniversityList(tab,id) {
  if (id) {
    const row = OP_SCHOOLS.universities.find(item=>item.id===id);
    return row ? opUniversityDetail(row) : finHeader('大学不存在','请按大学目录查找。',opSchoolLink('返回大学目录','schools','universities'));
  }
  const filters = OP_SCHOOLS.filters;
  const rows = OP_SCHOOLS.universities.filter(row=>
    [row.name,row.alias,row.city].some(value=>opSchoolNormal(value).includes(opSchoolNormal(filters.university))) &&
    (!filters.universityState||row.state===filters.universityState)&&(!filters.universityStatus||row.status===filters.universityStatus));
  const args = [
    inputField('大学名称、简称或城市','query',filters.university),
    opSchoolSelect('州','state',opSchoolStates(true),filters.universityState,false),
    opSchoolSelect('在用状态','status',[['','全部'],['Active','Active'],['Inactive','Inactive']],filters.universityStatus,false),
  ].join('');
  const filter = finButton('筛选大学',()=>finForm('筛选大学',args,data=>{
    Object.assign(filters,{university:data.query,universityState:data.state,universityStatus:data.status});
  },'应用筛选'),'small');
  return tab==='courses'
    ? finHeader('大学课程与路径','选择所属大学，核对路径分段、课程地点和当前状态。',filter)
      +finCard('课程目录',finTable(['大学','课程','层级','地点','状态'],rows.flatMap(row=>row.courses.map(course=>[
        opSchoolLink(row.name,'schools','universities',row.id),esc(course.name),esc(course.level),esc(course.location || '未记录'),badge(course.status),
      ]))))
    : finHeader('澳大利亚大学目录','按大学名称、简称、城市或在用状态检索。',filter)
      +finCard('大学',finTable(['大学','州／城市','路径／课程','状态'],rows.map(row=>[
        opSchoolLink(row.name,'schools','universities',row.id),esc(row.state+' · '+row.city),esc(row.pathways.length+' 条路径／'+row.courses.length+' 门课程'),badge(row.status),
      ])));
}

function opSchoolFormatUpdate(field,value) {
  if (value==null) return '尚无正式值';
  if (typeof value==='string') return value;
  if (field==='fee') return value.year+' · '+value.scope+' · '+finMoney(value.amount*100)+' · '+value.level;
  if (field==='results') return Array.isArray(value) ? (value.map(item=>item.year+' / '+item.ranking).join('；')||'暂无成绩')
    : value.year+' · '+value.level+' · 排名 '+value.ranking;
  if (field==='profile') return value.year+' · 学生 '+value.enrolment+' · ICSEA '+value.icsea;
  if (field==='zone') return value.year+' · '+value.grade+' · '+value.notes;
  if (['rental','property','crime'].includes(field)) return value.year+' · '+value.category+' · '+value.amount;
  return value.name || '—';
}

function opSchoolUpdateForm(type='',surface='updates') {
  const choices = Object.entries(OP_SCHOOL_UPDATE_TYPES).filter(([key])=>!['import','collection','academic'].includes(key))
    .map(([key,[name]])=>[key,name]);
  const schoolOptions = OP_SCHOOLS.records.filter(row=>!row.deletedAt).map(row=>[row.id,row.name+' · '+row.id]);
  const label = type ? OP_SCHOOL_UPDATE_TYPES[type][0] : '创建更新预览';
  const fields = (type?'<p class="wide">'+esc(label)+'</p>':opSchoolSelect('数据类型','type',choices,'fees'))
    +opSchoolSelect('目标学校','schoolId',schoolOptions,'S-DEMO-41')
    +opSchoolSelect('来源覆盖州','state',opSchoolStates(),'VIC')
    +inputField('数据年份','year','2027',{required:true})
    +inputField('来源名称','source','虚构官方资料 · 2027',{required:true})
    +inputField('更新金额（适用时）','amount','21800',{type:'number',min:0})
    +inputField('地址或入学地点（适用时）','address','')
    +opSchoolSelect('演示来源结果','scenario',[['mixed','正常行含缺证、歧义或较旧数据'],['clean','仅一个可用记录'],
      ['missing','缺少来源文件'],['empty','解析完成但没有可用行']],'mixed')
    +'<label class="wide">来源文件（可选）<input type="file" name="sourceFile" accept=".csv,.xlsx,.xlsm,.pdf,.docx,.png,.jpg"></label>';
  finForm(label,fields,data=>{
    const file = data.sourceFile?.name ? data.sourceFile:null;
    if (file && (!/\.(csv|xlsx|xlsm|pdf|docx|png|jpe?g)$/i.test(file.name)||!file.size||file.size>20*1024*1024)) {
      throw new Error('请选择支持的非空数据文件，最大 20 MiB。');
    }
    const job = opStartSchoolUpdate(type || data.type,{...data,source:file?.name || data.source});
    job.file = file;
    const tab = surface==='schools' ? (type==='import'?'import':'drafts') : 'preview';
    opSchoolNavigate(surface,tab,job.id);
    return job.id+' · '+OP_SCHOOL_UPDATE_STATUS[job.status];
  },'生成预览');
}

function opSchoolReviewPermission(job) {
  return job.type==='academic' ? opCan('academic') && opCan('updates') : opCan('school-edit') && opCan('schools');
}

function opSchoolJobRows(job) {
  return job.rows.map((row,index)=>{
    const school = OP_SCHOOLS.records.find(item=>item.id===row.schoolId);
    const target = school && !school.deletedAt && opCan('schools') ? opSchoolLink(school.name,'schools','list',school.id) : esc(school?.name||row.schoolId);
    const status = {valid:'待处理',unmatched:'未匹配',invalid:'待核对',published:'已发布',
      reviewed:'审核通过',skipped:'跳过',rolledBack:'已回滚'}[row.status];
    const getAction = (action,text)=>finButton(text,()=>opSchoolAction(text,'将处理 '+job.id+' 第 '+(index+1)+' 行。',()=>{
      opReviewSchoolUpdate(job.id,index,action);
      return '审核结果已保存。';
    }), 'small');
    const actions = job.mode==='review' && opSchoolReviewPermission(job) && ['valid','invalid','unmatched'].includes(row.status)
      ?getAction('approve','确认此行')+getAction('skip','跳过') : '';
    return [target,esc(OP_SCHOOL_FIELD_NAMES[row.field] || OP_SCHOOL_UPDATE_TYPES[row.field]?.[0]),esc(opSchoolFormatUpdate(row.field,row.old)),esc(opSchoolFormatUpdate(row.field,row.value)),
      esc(row.source || '缺失'),badge(status)+'<small>'+esc(row.reason)+'</small>',actions];
  });
}

function opSchoolJobDetail(job,key,back) {
  if (key==='schools' && !['import','collection'].includes(job.type)) return denied();
  const status = OP_SCHOOL_UPDATE_STATUS[job.status];
  const mayPublish = opCan('updates') && job.status==='preview' && job.mode==='preview';
  const mayReplay = opCan('updates') && ['published','partial'].includes(job.status) && job.mode==='preview';
  const replayLabel = mayReplay?'重复提交发布':'确认发布';
  const publish = mayPublish || mayReplay ? finButton(replayLabel,()=>opSchoolAction(replayLabel,
    mayReplay?'这项任务已有发布结果。演示同批再次提交的写入与快照。':'合格行将更新正式学校资料，未匹配、缺证或较旧行继续保留在任务中。',()=>{
      const result = opPublishSchoolUpdate(job.id);
      return '已发布 '+result.published+' 行；确认提交 '+result.runs+' 次。';
    },replayLabel),'small primary'):'';
  const batch = job.mode==='review' && opSchoolReviewPermission(job) && job.rows.some(row=>row.status==='valid')
    ?finButton('确认可用行',()=>opSchoolAction('批量确认可用行','仅处理通过匹配与来源校验的待确认行。',()=>{
      job.rows.forEach((row,index)=>{ if (row.status==='valid') opReviewSchoolUpdate(job.id,index,'approve'); });
      return '可用行处理完成，请核对本批明细。';
    },'确认可用行'),'small'):'';
  const file = job.file instanceof Blob ? finButton('下载来源文件',()=>opSchoolDownload(job.file,job.file.name),'small'):'';
  const about = [['状态',status],['业务类型',job.label],['来源',job.source || '—'],['覆盖州与年份',[job.state,job.year].filter(Boolean).join(' · ')],
    ['本次扫描',job.rows.length+' 行'],['已发布',job.published+' 行'],['发布提交',job.runs==null?'—':job.runs+' 次']];
  if (job.target) about.push(['回滚目标',job.target]);
  if (job.restored) about.push(['已恢复快照',String(job.restored)]);
  return finHeader(job.label+' · '+job.id,job.date+' · '+status,opSchoolLink('返回任务列表',key,back)+publish+batch)
    +finCard('任务结果',opSchoolKV(about),file)
    +(job.rows.length?finCard('对象、原值与拟写入值',finTable(['学校','字段','原值','拟写入值','来源','处理结果','操作'],opSchoolJobRows(job))):'')
    +finCard('本次处理日志',finTable(['动作','明细','操作人','日期'],job.logs.map(row=>[esc(row.action),esc(row.detail),esc(row.actor),esc(row.date)])));
}

function opSchoolRollbackButton() {
  return finButton('回滚最近成功更新',()=>{
    const target = opSchoolRollbackTarget();
    opSchoolAction('回滚最近成功更新',target?'将处理 '+target.id+' · '+target.label+' 的未恢复快照。':
      '当前没有可恢复快照。执行将留下失败回执。',()=>{
      const result = opRollbackSchoolUpdate();
      opSchoolNavigate('updates','logs',result.id);
      return OP_SCHOOL_UPDATE_STATUS[result.status]+' · '+result.id;
    },'执行回滚');
  },'small');
}

function opSchoolUpdateRows(jobs,key,tab) {
  return jobs.map(job=>[opSchoolLink(job.id,key,tab,job.id),esc(job.label),esc(job.source||'—'),esc(job.year||'—'),
    badge(OP_SCHOOL_UPDATE_STATUS[job.status]),esc(job.rows.length+' 行'),esc(job.published+' 行'),esc(job.date)]);
}

function opSchoolUpdateFilter() {
  const current = OP_SCHOOLS.filters;
  const input = inputField('任务编号、来源或名称','query',current.jobQuery)
    +opSchoolSelect('任务状态','status',[['','全部'],...Object.entries(OP_SCHOOL_UPDATE_STATUS)],current.jobStatus,false);
  return finButton('筛选任务',()=>finForm('筛选更新任务',input,data=>{
    Object.assign(current,{jobQuery:data.query,jobStatus:data.status});
  },'应用筛选'),'small');
}

function opSchoolMatchingJobs(jobs) {
  const {jobStatus,jobQuery} = OP_SCHOOLS.filters;
  return jobs.filter(job=>(!jobStatus||job.status===jobStatus) &&
    (!jobQuery||[job.id,job.label,job.source].some(value=>opSchoolNormal(value).includes(opSchoolNormal(jobQuery)))));
}

function opSchoolAcademicConfig() {
  const fallback = OP_SCHOOLS.settings.academic.VIC || {source:'VIC 官方学业结果',frequency:'Manual only'};
  finForm('学业成绩自动检查设置',opSchoolSelect('适用州','state',opSchoolStates(),'VIC')
    +inputField('数据来源','source',fallback.source,{required:true})
    +opSchoolSelect('检查频率','frequency',[['Manual only','只手工检查'],['Annual','按年检查'],['Quarterly','按季度检查']],fallback.frequency)
    +'<label class="wide"><input name="enabled" type="checkbox" value="1"'+(fallback.enabled?' checked':'')+'> 启用该州检查</label>',
    data=>{
      opSchoolRequire('academic');
      opSchoolRequire('updates');
      if (!OP_SCHOOL_STATES.includes(data.state)||!opSchoolText(data.source)) throw new Error('请选择州并填写数据来源。');
      OP_SCHOOLS.settings.academic[data.state]={source:data.source,frequency:data.frequency,enabled:data.enabled==='1'};
      opEvent('数据更新','保存学业成绩检查设置',data.state,data.source+' · '+data.frequency);
      return '设置已保存。检查候选仍进入人工审核。';
    },'保存设置');
}

function opSchoolAcademicResults() {
  const schools = OP_SCHOOLS.records.filter(school=>!school.deletedAt);
  const rows = schools.flatMap(school=>school.results.map(record=>[
    opCan('schools')?opSchoolLink(school.name,'schools','list',school.id):esc(school.name),
    esc(record.year),esc(record.level),esc(record.ranking),esc(record.source),
  ]));
  const settings = Object.entries(OP_SCHOOLS.settings.academic).map(([code,record])=>[esc(code),esc(record.source),
    esc(record.frequency),badge(record.enabled?'已启用':'已关闭')]);
  return finCard('已发布成绩与覆盖学校',finTable(['学校','数据年','年级','排名','来源'],rows,'暂无已公布结果。'))
    +finCard('按州自动检查',finTable(['州','来源','频率','状态'],settings,'暂无修改过的检查设置。'),
      opCan('academic')?finButton('检查设置',opSchoolAcademicConfig,'small'):'');
}

function opSchoolMappingPage() {
  if (!opCan('admin')) return denied();
  const settings = OP_SCHOOLS.settings;
  const candidates = [{name:'Northfield College - Box Hill',state:'VIC',metropolitan:'Melbourne'},
    {name:'Westhaven School - Chatswood',state:'NSW',metropolitan:'Sydney'}];
  const review = candidate=> {
    const version = settings.mappingRevision;
    finForm('确认 SignedOffer 院校映射','<p class="wide">'+esc(candidate.name)+' · 演示基准版本 '+version+'</p>'
      +opSchoolSelect('院校类型','type',Object.entries(OP_SCHOOL_TYPES))
      +inputField('都会区','area',candidate.metropolitan,{required:true})
      +inputField('核对说明','notes','',{textarea:true,wide:true,required:true})
      +'<label class="wide"><input type="checkbox" name="ack" value="1" required> 已核对来源及目标分类</label>',data=>{
        opSchoolRequire('admin');
        opSchoolRequire('updates');
        if (!data.ack||!opSchoolText(data.area)||!opSchoolText(data.notes)) throw new Error('请确认来源、都会区和核对说明。');
        if (settings.mappingRevision!==version || settings.mappings.some(row=>row.name===candidate.name)) {
          throw new Error('映射基准已变化，请重新打开审核。');
        }
        settings.mappings.push({...candidate,type:data.type,area:data.area,notes:data.notes,date:opSchoolDay(),previous:version,revision:++settings.mappingRevision});
        opEvent('数据更新','确认 SignedOffer 映射',candidate.name,'版本 '+version+' → '+settings.mappingRevision);
        return '映射审核已保存。';
      },'确认映射');
  };
  const unresolved = candidates.filter(candidate=>!settings.mappings.some(row=>row.name===candidate.name));
  const rows = unresolved.map(candidate=>[esc(candidate.name),esc(candidate.state),badge('待审核'),finButton('审核映射',()=>review(candidate),'small')]);
  const history = settings.mappings.map(row=>[esc(row.name),esc(OP_SCHOOL_TYPES[row.type]),esc(row.area),esc(row.previous+' → '+row.revision),esc(row.notes)]);
  return finHeader('SignedOffer 院校映射审核','查看尚未匹配的院校来源名和演示映射版本。')
    +finCard('候选院校',finTable(['来源名称','州','状态','操作'],rows,'没有剩余待审核院校。'))
    +finCard('已审核映射',finTable(['来源名称','院校分类','都会区','版本','核对说明'],history));
}

function opSchoolUpdatesPage(key,tab,id) {
  const specialized = {import:'import',academic:'academic',drafts:'collection'};
  if (tab==='mappings') return opSchoolMappingPage();
  if (id) {
    const job = OP_SCHOOLS.jobs.find(row=>row.id===id);
    return job ? opSchoolJobDetail(job,key,tab) : finHeader('找不到更新任务','请先生成预览或从任务列表打开。',opSchoolLink('任务列表',key,tab));
  }
  const type = specialized[tab];
  const jobs = opSchoolMatchingJobs(type ? OP_SCHOOLS.jobs.filter(job=>job.type===type)
    : tab==='preview' ? OP_SCHOOLS.jobs.filter(job=>job.mode!=='rollback') : OP_SCHOOLS.jobs);
  const headers = ['任务编号','业务类型','资料来源','数据年份','状态','扫描','已发布','创建日期'];
  const table = finTable(headers,opSchoolUpdateRows(jobs,key,type?tab:tab==='logs'?'logs':'preview'),'暂无符合条件的更新任务。');
  if (type) {
    const mayStart = type==='academic' ? opCan('academic') && opCan('updates') : opCan('school-edit') && opCan('schools');
    return finHeader(OP_SCHOOL_UPDATE_TYPES[type][0],type==='collection'?'采集候选与审核记录。':
      '按批次核对原始来源、匹配和待处理行。',mayStart?finButton(type==='academic'?'新建学业成绩更新':'新增资料批次',
      ()=>opSchoolUpdateForm(type,key),'small primary'):'')
      +finCard('批次记录',table)+(type==='academic'?opSchoolAcademicResults():'');
  }
  const common = opSchoolUpdateFilter()+(tab==='logs' && opCan('updates')?opSchoolRollbackButton():'');
  if (tab==='preview'||tab==='logs') {
    return finHeader(tab==='logs'?'同步与回滚记录':'更新预览',tab==='logs'?'按任务回查发布、失败和恢复结果。':
      '对照原值、拟更新值和来源，再处理合格行。',common)
      +finCard('任务记录',table);
  }
  const start = finButton('创建更新预览',()=>opSchoolUpdateForm(),'small primary')+opSchoolRollbackButton();
  const rows = Object.entries(OP_SCHOOL_UPDATE_TYPES).filter(([key])=>!Object.hasOwn(specialized,key)&&key!=='collection')
    .map(([key,[label,mode]])=>{
      const latest = OP_SCHOOLS.jobs.find(row=>row.type===key);
      return [esc(label),esc(mode==='direct'?'立即重算':mode==='review'?'单独审核':'暂存后发布'),
        esc(latest?.date || '待检查'),esc(latest?.source || '待登记'),latest ? badge(OP_SCHOOL_UPDATE_STATUS[latest.status]) : badge('未运行'),
        latest?opSchoolLink('查看任务','updates','preview',latest.id):'—'];
    });
  return finHeader('数据更新中心','查看数据源、处理方式及最近结果。',start)
    +finCard('数据来源',finTable(['数据类型','更新方式','最近检查','来源','状态','任务'],rows))
    +finCard('最近更新',table,opSchoolUpdateFilter());
}

function opSchoolScheduleForm(record=null, copy=false) {
  const source = record || {name:'',state:'VIC',year:'2027',source:'',amount:''};
  finForm(copy?'复制年度费表':record?'编辑年度费表':'新增州统一费用表',
    inputField('费表名称','name',source.name,{required:true})+
    opSchoolSelect('州','state',opSchoolStates(),source.state)+
    inputField('生效年度','year',copy?String(Number(source.year)+1):source.year,{required:true})+
    inputField('费用来源','source',source.source,{required:true})+
    inputField('国际生费用（AUD）','amount',source.amount,{type:'number',min:0,required:true}),data=>{
      opSchoolRequire('admin');
      opSchoolRequire('schools');
      const year = opSchoolYear(data.year), amount = opSchoolFeeNumber(data.amount);
      const name = opSchoolText(data.name), evidence = opSchoolText(data.source);
      if (!name || !evidence || !OP_SCHOOL_STATES.includes(data.state)) throw new Error('请核对州、费表名称和来源。');
      const target = record && !copy ? record : {id:opSchoolID('SCHED'),active:false};
      if (OP_SCHOOLS.schedule.some(item=>item!==target && item.state===data.state && item.year===year)) {
        throw new Error('该州已有此年度费表。');
      }
      const changedScope = target.state!==data.state;
      Object.assign(target,{name,year,amount,state:data.state,source:evidence,active:target.active && !changedScope});
      if (!record || copy) OP_SCHOOLS.schedule.push(target);
      opEvent('学校管理',copy?'复制州费用表':record?'编辑州费用表':'新增州费用表',target.id,target.state+' · '+target.year);
      return '费表已保存，可查看当前生效状态。';
    },'保存费表');
}

function opSchoolSchedulePage() {
  if (!opCan('admin')) return denied();
  const rows = OP_SCHOOLS.schedule.map(row=>[esc(row.name),esc(row.state),esc(row.year),finMoney(row.amount*100),esc(row.source),
    badge(row.active?'有效':'未启用'),finButton('编辑',()=>opSchoolScheduleForm(row),'small')
    +finButton('复制年度',()=>opSchoolScheduleForm(row,true),'small')+(!row.active?finButton('设为有效',()=>
      opSchoolAction('设为有效','将替换 '+row.state+' 当前生效费用表。',()=>{
        opSchoolRequire('admin');
        opSchoolRequire('schools');
        OP_SCHOOLS.schedule.filter(item=>item.state===row.state).forEach(item=>item.active=item===row);
        opEvent('学校管理','激活州费用表',row.id,row.state+' · '+row.year);
        return '已激活此费表。';
      },'设为有效'),'small'):'')]);
  return finHeader('州统一费用表','按州和生效年度维护公校演示费用。',opSchoolLink('返回学校库','schools','list')
    +finButton('新增州统一费用表',()=>opSchoolScheduleForm(),'small primary'))
    +finCard('年度费表',finTable(['费用表','州','适用年度','金额','来源','状态','操作'],rows));
}

function opSchoolsPage(key,tab='',id='',sub='') {
  if (!opCan(key)) return denied();
  if (key==='updates') {
    const view = Object.hasOwn(OP_UPDATE_TABS,tab)?tab:'sources';
    return opSchoolTabs(key,view)+opSchoolUpdatesPage(key,view,id);
  }
  if (['import','drafts'].includes(tab)) {
    return opSchoolTabs('schools','list')+opSchoolUpdatesPage('schools',tab,id);
  }
  if (tab==='fees') return opSchoolTabs('schools','list')+opSchoolSchedulePage();
  const view = tab==='library' || !tab ? 'list' : tab==='detail' ? 'list' : tab;
  const content = view==='map'?opSchoolMapPage():
    view==='deleted'?opSchoolDeletedPage():
    ['universities','courses'].includes(view)?opUniversityList(view,id):
    opSchoolListPage(view,id,sub);
  return opSchoolTabs(key,view)+content;
}

if (typeof document!=='undefined') document.addEventListener('submit',event=>{
  if (event.target.id!=='op-school-search') return;
  event.preventDefault();
  OP_SCHOOLS.filters.query=opSchoolText(new FormData(event.target).get('query'));
  render();
});
