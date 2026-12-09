'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const events = [];
const grants = new Set(['content','reach','admin','desktop']);
const sandbox = vm.createContext({
  opCan: grant => grants.has(grant),
  opEvent: (...event) => events.push(event),
  finHeader: (title,description,actions) => [title,description,actions].join(' '),
  finCard: (title,body,actions) => [title,body,actions].join(' '),
  finTable: (headers,rows) => headers.join(' ')+' '+rows.flat().join(' '),
  finButton: label => label,
  link: (label,route) => label+' #'+route,
  esc: value => String(value??''),
  badge: value => String(value??''),
  inputField: label => label,
  URL,
});
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'..','fourth-intake-content.js'),'utf8'), sandbox);
const run = code => vm.runInContext(code,sandbox);
assert.throws(() => run("opCheckExtraction({})"), /链接/);
assert.throws(() => run("opCheckExtraction({url:'https://example.invalid/video'})"), /小红书/);
assert.equal(run("opCheckExtraction({text:'内容原文'}).kind"),'pasted');
assert.throws(() => run("opReachKeyword('https://example.invalid')"), /关键词/);
assert.equal(run("opReachKeyword(' 澳洲中学 ')"), '澳洲中学');
assert.throws(() => run("opReachSchedule({frequency:'weekly',time:'09:00',weekdays:[]})"), /星期/);
assert.equal(run("opReachSchedule({frequency:'weekly',time:'09:00',weekdays:[2]}).timezone"), 'Australia/Melbourne');
assert.match(run("opContentPage('content','script','C-DEMO-41')"), /历史版本/);
assert.match(run("opContentPage('reach','monitoring')"), /新增关键词/);
grants.delete('content');
assert.match(run("opContentPage('content')"), /缺少/);
assert.doesNotMatch(run("opContentPage('reach')"), /缺少/);
assert.throws(() => run("opContentCreateJob({text:'未经授权'})"), /缺少/);
grants.add('content');

run(`const job=opContentCreateJob({url:'https://www.xiaohongshu.com/explore/SAMPLE',outcome:'upload'});
  opContentAdvance(job); opContentAdvance(job);`);
assert.equal(run('job.status'),'upload');
run(`OP_CONTENT_STATE.pipeline='v2';
  Object.assign(job,{input:opCheckExtraction({text:'先确认入学时间。'}),pipeline:'v2'});
  opContentRetryJob(job,'review',false);opContentAdvance(job);opContentAdvance(job);`);
assert.equal(run('job.status'),'review');
assert.throws(() => run("opContentReviewCallback(job,0)({confirmed:'1',text:'失败'})"), /版本/);
run("opContentReviewCallback(job,job.revision)({confirmed:'1',text:'人工确认后的入学时间。'})");
assert.equal(run('job.status'),'done');
run(`opContentAnalyze(job,true);
  const script=opContentAddScript({title:'入库演练',body:job.rewrite},job);
  opContentSaveMetrics(script,{views:'35',likes:'4',checkpoint:'day3'},job);`);
assert.equal(run('script.status'),'reviewed');
assert.equal(run('script.metrics[0].views'),35);
assert.equal(run("opContentAddScript({title:'同一来源',body:'确认正文'},job).id"),run('script.id'));
assert.equal(run('script.status'),'recording');

run(`const scan={id:'DRV-TEST',status:'preview',actor:0,nonce:'n',items:[
  {id:'unchanged',title:'合格文件',eligible:true,changed:false,body:'正文'},
  {id:'changed',title:'变更文件',eligible:true,changed:true},
  {id:'blocked',eligible:false},
]};OP_CONTENT_STATE.drive.scan=scan;`);
assert.throws(() => run("opContentDriveConfirm(scan,['blocked'])"), /人工/);
assert.throws(() => run("opContentDriveConfirm(scan,['unchanged'],'wrong')"), /失效/);
assert.equal(run("opContentDriveConfirm(scan,['unchanged','changed']).rescan"),1);
assert.equal(run("opContentDriveConfirm(scan,['unchanged','changed']).created"),1);
assert.equal(run('OP_CONTENT_STATE.drive.reports.length'),1);

run("OP_REACH_STATE.mode='uncertain';opReachSubmit('search','入学')");
assert.throws(() => run("opReachSubmit('search','重复')"), /回读/);
assert.equal(run('opReachComplete().status'),'uncertain');
assert.equal(run('OP_REACH_STATE.results.length'),0);
assert.throws(() => run("opReachSubmit('search','重复')"), /回读/);
run("opReachRefresh();OP_REACH_STATE.mode='ready';opReachSubmit('search','入学')");
assert.equal(run('opReachComplete().resultIds.length'),2);
run("opReachSubmit('search','学校');opReachComplete();OP_REACH_STATE.filters.range='7';");
assert.equal(run("OP_REACH_STATE.results[0].runs.length"),2);
assert.equal(run('opReachFilteredResults().length'),1);
assert.match(run("opContentPage('reach','result','XHS-41')"), /出现于以下运行/);
assert.ok(events.some(event=>event[0]==='内容管理'&&event[1]==='确认入库'));
assert.ok(events.some(event=>event[0]==='Agent Reach'&&event[1]==='回读演练运行'));
console.log('内容权限、提取恢复与复核、入库、表现、Drive 幂等、Reach 运行和结果回归通过');
