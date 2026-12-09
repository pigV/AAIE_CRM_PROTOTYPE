'use strict';

const OP_CONTENT_DATE = '2026-12-10';
const OP_CONTENT_EXAMPLE = '为家庭解释示例学校的入学步骤。第一，核对申请时间。第二，检查录取条件。第三，在同一个申请轮次保存确认记录。';
const OP_CONTENT_TABS = {dashboard:'内容库',create:'增加文案',extract:'小红书文案提取',sync:'Google Drive 更新',tracking:'发布数据追踪',analysis:'内容分析报告'};
const OP_REACH_TABS = {search:'搜索与结果',monitoring:'关键词监控',trends:'趋势',history:'任务历史'};
const OP_CONTENT_SCRIPT_STATUS = {draft:'草稿',recording:'待录制',recorded:'已录制',pending:'待发布',published:'已发布',reviewed:'已复盘',rewrite:'可二次改写'};
const OP_CONTENT_STAGES = {pending:'待处理',running:'提取中',upload:'需要上传文件',failed:'失败',review:'待确认转写',done:'提取已完成'};
const OP_CONTENT_EXAMPLE_TITLE = '示例学校入学时间线';
const OP_CONTENT_PIPELINES = {v1:'V1 基础识别',v2:'V2 准确转写'};
const OP_CONTENT_OUTCOMES = {ready:'完成',review:'需要人工复核',upload:'需要上传文件',failed:'服务失败'};
const OP_CONTENT_STATE = {
  next:42, pipeline:'v1', jobs:[], scripts:[
    {id:'C-DEMO-41',title:OP_CONTENT_EXAMPLE_TITLE,body:OP_CONTENT_EXAMPLE,status:'draft',category:'学校申请',
      tags:'学校申请,澳洲低龄留学', source:'手工创建',school:'S-DEMO-41',date:OP_CONTENT_DATE,
      notes:'虚构内容，用于复核与发布登记演练',updated:OP_CONTENT_DATE,
      versions:[{version:1,title:OP_CONTENT_EXAMPLE_TITLE,body:OP_CONTENT_EXAMPLE,date:OP_CONTENT_DATE}],posts:[],metrics:[]},
  ], drive:{connection:'connected',enabled:false,reports:[],scan:null,logs:[]}, filter:{query:'',status:'all',sort:'date'},
};
const OP_REACH_STATE = {
  mode:'ready',next:1,runs:[],results:[],keywords:[],trendItems:[],filters:{range:'all',sort:'seen',keyword:''},trendsSource:'weibo',
  trends:{enabled:true,auto:false,schedule:null}, needsRead:false, active:null,
};

function opContentRequire(condition,message) { if (!condition) throw new Error(message); }
const opContentText = value => String(value ?? '').trim();
const opContentLink = (label,root,tab='',id='') => link(esc(label),[root,tab,id].filter(Boolean).join('/'));
const opContentGo = (root,tab,id) => { location.hash=[root,tab,id].filter(Boolean).join('/'); };
const opContentEdit = (label,title,fields,save,submit='保存',kind='primary') =>
  finButton(label,()=>finForm(title,fields,save,submit),kind);
const opContentField = (label,name,value='',options={}) => inputField(label,name,value,options);
const opContentCheck = (label,name='confirmed') =>
  `<label class="wide"><span><input type="checkbox" name="${name}" value="1" required> ${esc(label)}</span></label>`;
function opContentSelect(label,name,choices,value='') {
  return `<label>${esc(label)}<select name="${esc(name)}">${Object.entries(choices).map(([key,text])=>
    `<option value="${esc(key)}" ${key===String(value)?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
}
function opContentNav(root,tabs,active) {
  return `<nav class="fin-nav" aria-label="${root==='reach'?'Agent Reach':'内容管理'}">${Object.entries(tabs).map(([key,name])=>
    `<a href="#${root}/${key}" ${key===active?'aria-current="page"':''}>${esc(name)}</a>`).join('')}</nav>`+
    `<label class="fin-route-picker">页面<select data-route-picker>${Object.entries(tabs).map(([key,name])=>
    `<option value="${root}/${key}" ${key===active?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
}
function opContentAudit(action,id,detail,status='已完成') { opEvent('内容管理',action,id,detail,status); }
function opReachAudit(action,id,detail,status='已完成') { opEvent('Agent Reach',action,id,detail,status); }
function opContentPermit(key='content') { opContentRequire(opCan(key),'当前账号缺少此工作区的授权。'); }
function opContentDate(value,required=false) {
  if (!value && !required) return '';
  opContentRequire(/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&
    new Date(value).toISOString().slice(0,10)===value,'请输入有效日期。');
  return value;
}
function opCheckExtraction(data) {
  const url=opContentText(data.url), text=opContentText(data.text);
  const file=data.file?.name?data.file:null;
  opContentRequire(url||text||file,'请提交小红书链接、上传文件或粘贴文案。');
  if(file) opContentRequire(/\.(mp4|mov|jpg|jpeg|png|webp)$/i.test(file.name)&&file.size>0,'文件须为有效视频或图片。');
  let source='';
  if(url) {
    let parsed;
    const pastedLink=url.match(/https?:\/\/[^\s，。；]+/)?.[0];
    try { parsed=new URL(pastedLink||url); } catch { throw new Error('请输入有效的小红书链接。'); }
    const hosts=['xiaohongshu.com','www.xiaohongshu.com','m.xiaohongshu.com','xhslink.com','www.xhslink.com','xhslink.cn','www.xhslink.cn'];
    opContentRequire(['https:','http:'].includes(parsed.protocol)&&hosts.includes(parsed.hostname)&&
      !parsed.username&&!parsed.password&&!parsed.port&&parsed.pathname!=='/','请输入有效的小红书链接。');
    source=parsed.origin+parsed.pathname;
  }
  return {kind:file?'upload':text?'pasted':'link',source,text,file:file?{name:file.name,size:file.size}:null};
}
function opContentAdvance(job) {
  opContentPermit();
  opContentRequire(['pending','running'].includes(job.status),'当前任务不在处理阶段。');
  if(job.status==='pending') {
    job.status='running'; job.progress=job.input.kind==='pasted'?'清洗原文':'解析来源并提取字幕';
    job.history.push({status:'running',detail:job.progress});
    opContentAudit('提取开始处理',job.id,job.progress);
    return;
  }
  const desired=job.outcome;
  if(desired==='failed'||desired==='upload') {
    job.status=desired;
    job.error=desired==='failed'?'提取服务暂时不可用，可从原任务重试。':'公开链接未取得完整内容，请上传素材或粘贴文案继续。';
    job.history.push({status:job.status,detail:job.error});
    opContentAudit('提取受阻',job.id,job.error,'失败');
    return;
  }
  job.original=job.input.text||OP_CONTENT_EXAMPLE;
  job.ocr=job.input.kind==='pasted'?'':OP_CONTENT_EXAMPLE.replace('第三，','3. ');
  job.asr=job.input.kind==='pasted'?'':OP_CONTENT_EXAMPLE;
  job.cleaned=job.original;
  job.status=desired==='review'?'review':'done';
  job.review=desired==='review'?'required':'';
  job.history.push({status:job.status,detail:desired==='review'?'存在需人工核对的字幕片段':'已取得可核对的原文'});
  opContentAudit('提取结果写入任务',job.id,OP_CONTENT_STAGES[job.status]);
}
function opContentCreateJob(data) {
  opContentPermit();
  const input=opCheckExtraction(data), pipeline=OP_CONTENT_STATE.pipeline;
  if (pipeline==='v1'&&input.kind==='link') {
    const cached=OP_CONTENT_STATE.jobs.find(job=>job.pipeline==='v1'&&job.status==='done'&&job.input.source===input.source);
    if(cached) {
      opContentAudit('命中历史提取',cached.id,input.source);
      return cached;
    }
  }
  opContentRequire(Object.hasOwn(OP_CONTENT_OUTCOMES,data.outcome),'请选择处理结果。');
  const job={id:'EXT-'+OP_CONTENT_STATE.next++,input,pipeline,status:'pending',outcome:data.outcome,revision:1,attempts:1,
    history:[{status:'pending',detail:'已登记来源，等待处理'}]};
  OP_CONTENT_STATE.jobs.unshift(job);
  opContentAudit('创建提取任务',job.id,input.file?.name||input.source||'粘贴文本');
  return job;
}
function opContentAddScript(data,job=null) {
  opContentPermit();
  const body=opContentText(data.body);
  const title=opContentText(data.title)||(job?body.split('\n')[0].slice(0,80):'');
  opContentRequire(title,'标题为必填项。');
  if(job) opContentRequire(body&&job.status==='done','请先完成原文校准和人工审核。');
  const date=opContentDate(data.date);
  const planned=opContentDate(data.planned);
  if(job?.scriptId) {
    const script=OP_CONTENT_STATE.scripts.find(item=>item.id===job.scriptId);
    opContentRequire(script,'原任务的关联文案不可用。');
    Object.assign(script,{title,body,status:'recording',category:opContentText(data.category)||script.category,
      tags:opContentText(data.tags),planned,updated:OP_CONTENT_DATE});
    job.draft={title,body,category:script.category,tags:script.tags,planned};
    opContentAudit('更新同一入库文案',script.id,'来源 '+job.id+' · 待录制');
    return script;
  }
  const id='C-DEMO-'+OP_CONTENT_STATE.next++;
  const status=job?'recording':Object.hasOwn(OP_CONTENT_SCRIPT_STATUS,data.status)?data.status:'draft';
  const script={id,title,body,category:opContentText(data.category)||'自动识别',source:job?'小红书提取 · '+job.id:'手工创建',
    tags:opContentText(data.tags),notes:opContentText(data.notes),status,date,planned,updated:OP_CONTENT_DATE,
    versions:[{version:1,title,body,date:OP_CONTENT_DATE}],posts:[],metrics:[]};
  OP_CONTENT_STATE.scripts.unshift(script);
  if(job) {
    job.scriptId=id;
    job.draft={title,body,category:script.category,tags:script.tags,planned};
    opContentAudit('确认入库',id,'来源 '+job.id+' · 待录制');
  } else {
    script.word=data.word==='fail'?'生成失败':data.driveId?'源文档已登记':'已生成';
    if (data.driveId) {
      script.driveId=data.driveId;
      script.source='Google Drive · '+data.driveId;
    }
    if (script.word==='已生成') script.wordSnapshot={title,body};
    opContentAudit('创建文案',id,data.word==='fail'?'文案已保存，Word 素材生成失败':
      data.driveId?'文案、首版及 Drive 来源已保存':'文案、首版及演示 Word 已保存',
      data.word==='fail'?'部分完成':'已完成');
  }
  return script;
}

function opContentScriptFields(script={}) {
  return opContentField('标题','title',script.title,{required:true,wide:true})+
    opContentField('正文','body',script.body,{textarea:true,wide:true})+
    opContentField('分类','category',script.category)+opContentField('标签','tags',script.tags)+
    opContentField('文案日期','date',script.date,{type:'date'})+opContentField('计划发布日期','planned',script.planned,{type:'date'})+
    opContentField('备注','notes',script.notes,{textarea:true,wide:true});
}
function opContentNewScript() {
  return finHeader('增加文案','保存后可查看正文、首版及关联素材。',opContentLink('返回内容库','content','dashboard'))+
    finCard('创建文案',`<p>从标题和正文开始，可填写计划日期。媒体或链接内容可在小红书提取页提交。</p>`+
      opContentLink('进入小红书文案提取','content','extract'),
      opContentEdit('填写文案','增加文案',opContentScriptFields()+
        opContentSelect('文案状态','status',OP_CONTENT_SCRIPT_STATUS,'draft')+
        opContentSelect('Word 生成演练','word',{ready:'生成成功',fail:'生成失败'}),data=>{
          const script=opContentAddScript(data);
          opContentGo('content','script',script.id);
        },'保存文案'));
}
function opContentScriptTable(scripts) {
  return finTable(['文案','来源','分类','状态','修改时间','当前版本'],scripts.map(script=>[
    opContentLink(script.title,'content','script',script.id)+`<small> ${esc(script.id)}</small>`,esc(script.source),esc(script.category),
    badge(OP_CONTENT_SCRIPT_STATUS[script.status]),esc(script.updated),'V'+script.versions.at(-1).version,
  ]));
}
function opContentDashboard() {
  const filter=OP_CONTENT_STATE.filter;
  const text=filter.query.toLowerCase();
  const rows=OP_CONTENT_STATE.scripts.filter(script=>(filter.status==='all'||script.status===filter.status)&&
    [script.title,script.body,script.id,script.school,script.category].some(value=>String(value||'').toLowerCase().includes(text)));
  if(filter.sort==='title') rows.sort((a,b)=>a.title.localeCompare(b.title,'zh'));
  else rows.sort((a,b)=>b.updated.localeCompare(a.updated));
  const edit=opContentEdit('筛选文案','搜索与筛选',opContentField('标题、正文、编号或学校','query',filter.query)+
    opContentSelect('状态','status',{all:'全部',...OP_CONTENT_SCRIPT_STATUS},filter.status)+
    opContentSelect('排序','sort',{date:'最后修改时间',title:'标题'},filter.sort),data=>{
      OP_CONTENT_STATE.filter={query:opContentText(data.query),status:data.status,sort:data.sort};
    },'应用筛选','');
  return finHeader('内容管理中心','查找文案及当前处理任务。',opContentLink('增加文案','content','create')+
    opContentLink('视频链接','content','extract'))+
    finCard('待处理',finTable(['事项','数量','入口'],[
      ['提取失败或需补资料',String(OP_CONTENT_STATE.jobs.filter(job=>['upload','failed','review'].includes(job.status)).length),opContentLink('提取任务','content','extract')],
      ['待录制或待发布',String(OP_CONTENT_STATE.scripts.filter(script=>['recording','recorded','pending'].includes(script.status)).length),opContentLink('发布数据追踪','content','tracking')],
      ['Drive 更新',esc(OP_CONTENT_STATE.drive.reports.at(-1)?.id||'暂无报告'),opContentLink('同步工作区','content','sync')],
    ]))+finCard('内容库',`<p>共 ${rows.length} 条${text?' · '+esc(filter.query):''}</p>`+opContentScriptTable(rows),edit);
}
function opContentSaveMetrics(script,data,job=null) {
  opContentPermit();
  const keys=['views','likes','saves','comments','shares'];
  const metrics=Object.fromEntries(keys.map(key=>{
    const value=String(data[key]||'0');
    opContentRequire(/^\d+$/.test(value)&&Number.isSafeInteger(Number(value)),'表现指标须为非负整数。');
    return [key,Number(value)];
  }));
  script.metrics.push({...metrics,checkpoint:data.checkpoint,note:opContentText(data.note),date:OP_CONTENT_DATE});
  if(job) {
    script.status='reviewed';
    const top=[...keys].sort((left,right)=>metrics[right]-metrics[left])[0];
    job.summary='复盘已保存，当前较高的指标为 '+top+'。';
    job.history.push({status:'done',detail:'发布数据与复盘已记录'});
  }
  opContentAudit(job?'保存发布数据和复盘':'保存表现指标',script.id,data.checkpoint);
}
function opContentMetricAction(script,job=null) {
  return opContentEdit('登记表现数据','登记文案表现',
    opContentSelect('检查点','checkpoint',{day1:'发布后第 1 天',day3:'发布后第 3 天',day7:'发布后第 7 天',day30:'发布后第 30 天'},'day3')+
    Object.entries({views:'阅读',likes:'点赞',saves:'收藏',comments:'评论',shares:'分享'}).map(([key,label])=>
      opContentField(label,key,'0',{type:'number',min:0})).join('')+opContentField('复盘备注','note','',{textarea:true,wide:true}),
    data=>opContentSaveMetrics(script,data,job));
}
function opContentWordFile(snapshot) {
  const namespace='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const xml=value=>String(value).replace(/[<>&"]/g,character=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'})[character]);
  const body=[snapshot.title,...snapshot.body.split('\n')].map(line=>
    `<w:p><w:r><w:t xml:space="preserve">${xml(line)}</w:t></w:r></w:p>`).join('');
  return stuZipStored({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml':`<w:document xmlns:w="${namespace}"><w:body>${body}</w:body></w:document>`,
  });
}
function opContentScriptDetail(id) {
  const script=OP_CONTENT_STATE.scripts.find(record=>record.id===id);
  if(!script) return finHeader('文案不存在','请从内容库选择可访问的文案。',opContentLink('内容库','content','dashboard'));
  const job=OP_CONTENT_STATE.jobs.find(item=>item.scriptId===id);
  const save = version=>opContentEdit(version?'另存新版本':'编辑文案',version?'保存新版本':'保存当前文案',
    opContentScriptFields(script),data=>{
      opContentPermit();
      const title=opContentText(data.title), body=opContentText(data.body);
      opContentRequire(title,'标题为必填项。');
      const date=opContentDate(data.date), planned=opContentDate(data.planned);
      Object.assign(script,{title,body,date,planned,category:opContentText(data.category),tags:opContentText(data.tags),
        notes:opContentText(data.notes),updated:OP_CONTENT_DATE});
      if(version) script.versions.push({version:script.versions.at(-1).version+1,title,body,date:OP_CONTENT_DATE});
      opContentAudit(version?'另存文案版本':'保存当前文案',id,'V'+script.versions.at(-1).version);
    });
  const status=opContentEdit('更新文案状态','更新文案状态',opContentSelect('状态','status',
    {draft:'设为草稿',recorded:'设为已录制',published:'标记为已发布'},'draft')+
    opContentField('状态日期','date',OP_CONTENT_DATE,{type:'date',required:true}),data=>{
      opContentPermit();
      const date=opContentDate(data.date,true);
      script.status=data.status;
      if(data.status==='published') {
        if(script.posts.length) script.posts[0].date=date;
        else script.posts.push({date,platform:'Xiaohongshu',url:'',account:'',title:script.title});
      }
      if(data.status==='recorded') script.recordedOn=date;
      opContentAudit('更新文案状态',id,OP_CONTENT_SCRIPT_STATUS[data.status]+' · '+date);
    });
  const publish=opContentEdit('登记已发布内容','登记外部发布记录',opContentField('发布日期','date',OP_CONTENT_DATE,{type:'date'})+
    opContentSelect('平台','platform',{Xiaohongshu:'小红书',WeChat:'微信视频号',Other:'其他'})+
    opContentField('发布账号','account')+opContentField('外部来源（填演示链接）','url')+
    opContentField('帖子标题','title',script.title)+opContentCheck('已确认该内容在外部平台发布'),data=>{
      opContentPermit();
      const date=opContentDate(data.date||OP_CONTENT_DATE,true);
      opContentRequire(data.confirmed==='1','请先确认外部发布事实。');
      script.posts.push({date,platform:data.platform,url:opContentText(data.url),account:opContentText(data.account),title:opContentText(data.title)||script.title});
      script.status='published';
      opContentAudit('登记外部发布',id,date+' · '+data.platform);
    },'登记发布');
  const download=script.wordSnapshot?finButton('下载演练 Word',()=>{
    opContentPermit();
    stuDownloadFile(script.id+'.docx',opContentWordFile(script.wordSnapshot),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }):'';
  const word=script.word?finCard('关联 Word 素材',`<p>${esc(script.word)}${script.word==='已生成'?' · '+esc(script.id+'.docx'):' · 文案及版本已保存'}</p>`,download):'';
  const nav=opContentLink('返回内容库','content','dashboard')+
    (job?opContentLink('回查入库任务','content','extract',job.id):'');
  return finHeader(script.title,script.id+' · '+OP_CONTENT_SCRIPT_STATUS[script.status],nav)+
    finCard('正文与来源',`<p>${esc(script.source+' · '+script.category+' · '+script.tags)}</p><pre>${esc(script.body||'暂无正文')}</pre>`,save(false)+save(true)+status)+word+
    finCard('历史版本',finTable(['版本','标题','历史正文','保存日'],script.versions.map(version=>[
      'V'+version.version,esc(version.title),`<details><summary>查看该版正文</summary><pre>${esc(version.body)}</pre></details>`,esc(version.date)])))+
    finCard('录制、计划与发布',`<p>录制日期 ${esc(script.recordedOn||'—')} · 计划发布日期 ${esc(script.planned||'—')}</p>`+
      finTable(['日期','平台','账号','帖子','外部来源'],script.posts.map(post=>[
        esc(post.date),esc(post.platform),esc(post.account),esc(post.title),esc(post.url||'—')])),publish)+
    finCard('表现数据',opContentMetrics(script.metrics),opContentMetricAction(script,job));
}
function opContentMetrics(rows) {
  return finTable(['检查点','阅读','点赞','收藏','评论','分享','备注'],rows.map(row=>[
    esc(row.checkpoint),row.views,row.likes,row.saves,row.comments,row.shares,esc(row.note),
  ]));
}
function opContentReport(tab) {
  const scripts=OP_CONTENT_STATE.scripts;
  const posts=scripts.filter(script=>script.posts.length), metrics=scripts.flatMap(script=>script.metrics);
  const totals=['views','likes','saves','comments','shares'].map(key=>metrics.reduce((sum,row)=>sum+row[key],0));
  const tracked=tab==='tracking'?scripts.filter(script=>script.posts.length||script.planned||script.metrics.length):posts;
  return finHeader(OP_CONTENT_TABS[tab],`已有 ${posts.length} 篇关联发布记录，累计 ${metrics.length} 次表现登记。`)+
    (tab==='analysis'?finCard('已登记的表现合计',finTable(['阅读','点赞','收藏','评论','分享'],[totals])):'')+
    finCard('文案记录',opContentScriptTable(tracked));
}
function opContentExtractFields(input={}) {
  return opContentField('小红书链接','url',input.source,{wide:true})+
    `<label class="wide">上传视频或图片<input type="file" name="file" accept=".mp4,.mov,.jpg,.jpeg,.png,.webp"></label>`+
    opContentField('粘贴原文','text',input.text,{textarea:true,wide:true})+
    opContentSelect('模拟提取结果','outcome',OP_CONTENT_OUTCOMES,'ready');
}
function opContentExtract(id) {
  const create=opContentEdit('创建提取任务','上传素材或输入视频链接',opContentExtractFields(),data=>{
    const job=opContentCreateJob(data);
    opContentGo('content','extract',job.id);
  },'建立任务');
  const pipelineSetup=opCan('admin')&&opCan('desktop')?opContentEdit('演练配置','选择提取流程',
    opContentSelect('提取流程','pipeline',OP_CONTENT_PIPELINES,OP_CONTENT_STATE.pipeline),data=>{
      opContentPermit();
      opContentRequire(opCan('admin')&&opCan('desktop'),'此配置需要桌面管理员。');
      OP_CONTENT_STATE.pipeline=data.pipeline;
      opContentAudit('调整演练流程','提取',OP_CONTENT_PIPELINES[data.pipeline]);
    },'保存配置',''):'';
  const job=OP_CONTENT_STATE.jobs.find(item=>item.id===id);
  if(!job) return finHeader('小红书文案提取','上传视频或图片、输入小红书链接，或粘贴原文。',create+pipelineSetup)+
    finCard('提取任务',finTable(['任务','来源','流程','处理状态','已关联文案'],OP_CONTENT_STATE.jobs.map(item=>[
      opContentLink(item.id,'content','extract',item.id),esc(item.input.file?.name||item.input.source||'粘贴原文'),
      esc(OP_CONTENT_PIPELINES[item.pipeline]),badge(OP_CONTENT_STAGES[item.status]),item.scriptId?opContentLink(item.scriptId,'content','script',item.scriptId):'—',
    ])));
  const actions=[];
  if(['pending','running'].includes(job.status)) actions.push(finButton('查看处理进度',()=>{opContentAdvance(job);render();},'primary'));
  if(['failed','upload'].includes(job.status)) {
    actions.push(opContentEdit('补录并继续','在同一任务补录素材',opContentExtractFields({}),data=>{
      opContentPermit();
      const input=opCheckExtraction(data);
      opContentRequire(input.kind!=='link','请补充上传素材或文本。');
      job.input={...input,source:job.input.source||input.source};
      opContentRetryJob(job,data.outcome,false);
    },'继续处理'));
    actions.push(opContentEdit('重试提取','用当前来源重试',opContentSelect('模拟结果','outcome',OP_CONTENT_OUTCOMES,job.outcome),data=>
      opContentRetryJob(job,data.outcome,false),'重试',''));
    if(job.pipeline==='v2') actions.push(opContentEdit('回退基础识别','以 V1 继续原任务',
      opContentCheck('确认保留原有 V2 失败记录'),data=>{
        opContentRequire(data.confirmed==='1'&&!job.failback,'基础识别已启动或未确认。');
        opContentRetryJob(job,'ready',true);
      },'开始基础识别',''));
  }
  const work=[];
  if(job.status==='review') work.push(opContentEdit('核对转写片段','核对原字幕和语音',
    `<p>修订 ${job.revision} · 原音和 OCR 保留在该任务。</p>`+
      opContentField('确认后的转写','text',job.cleaned,{textarea:true,wide:true,required:true})+opContentCheck('已听读片段并核对来源'),
    opContentReviewCallback(job,job.revision),'确认审核'));
  if(job.status==='done') {
    work.push(opContentEdit('保存字幕校准','确认清洗后的原文',opContentField('校准原文','text',job.cleaned,
      {textarea:true,wide:true,required:true}),data=>{
        opContentPermit();
        const text=opContentText(data.text);
        opContentRequire(text,'请填写校准文本。');
        job.cleaned=text;job.confirmed=true;job.revision++;
        opContentAudit('保存人工字幕校准',job.id,'修订 '+job.revision);
      }));
    work.push(finButton('拆解原文',()=>{opContentAnalyze(job,false);render();}));
    work.push(finButton('生成低龄留学口播',()=>{opContentAnalyze(job,true);render();}));
  }
  const draft=job.draft||{title:job.analysis?.title||'',body:job.rewrite||job.cleaned||'',category:'澳洲低龄留学',tags:'小红书文案'};
  const draftActions=job.status==='done'?opContentEdit('保存提取草稿','确认草稿字段',opContentScriptFields(draft),data=>{
    opContentPermit();
    opContentRequire(opContentText(data.body),'请填写草稿正文。');
    job.draft={...data,planned:opContentDate(data.planned)};
    job.history.push({status:'done',detail:'已保存待确认草稿'});
    opContentAudit('保存提取草稿',job.id,'待确认');
  })+opContentEdit('确认入库','确认关联文案',opContentScriptFields(draft)+opContentCheck('已核对最终文案和来源'),data=>{
    opContentRequire(data.confirmed==='1','请先核对文案来源。');
    const script=opContentAddScript(data,job);
    opContentGo('content','script',script.id);
  },'确认入库'):'';
  return finHeader('提取任务 '+job.id,esc(OP_CONTENT_PIPELINES[job.pipeline]),opContentLink('返回提取清单','content','extract'))+
    finCard('提取进度',`<p>${badge(OP_CONTENT_STAGES[job.status])} · ${esc(job.error||job.progress||'等待执行')}</p>`+
      `<p>来源 ${esc(job.input.file?.name||job.input.source||'粘贴原文')} · 尝试 ${job.attempts}</p>`,actions.join(''))+
    finCard('原文与校准',finTable(['材料','内容'],[['原文',esc(job.original||'待识别')],['OCR 原始字幕',esc(job.ocr||'—')],
      ['ASR 音频转写',esc(job.asr||'—')],['清洗后的原文',esc(job.cleaned||'—')],['人工核对',esc(job.review==='complete'?'已审核':job.confirmed?'已保存人工校准':'待核对')]]),work.join(''))+
    finCard('拆解、口播与入库',`<p>${esc(job.analysis?.notes||'等待分析')}</p><pre>${esc(job.rewrite||draft.body||'')}</pre>`+
      (job.scriptId?opContentLink('回查关联文案','content','script',job.scriptId):''),draftActions)+
    finCard('处理历史',finTable(['状态','记录'],job.history.map(row=>[badge(OP_CONTENT_STAGES[row.status]),esc(row.detail)])));
}
function opContentRetryJob(job,outcome,failback) {
  opContentPermit();
  opContentRequire(['failed','upload'].includes(job.status)&&Object.hasOwn(OP_CONTENT_OUTCOMES,outcome),'该任务已变更，请查看当前状态。');
  if(failback) {job.pipeline='v1';job.failback=true;}
  job.status='pending';job.outcome=outcome;job.error='';job.progress='';job.attempts++;
  job.history.push({status:'pending',detail:failback?'回退至 V1 基础识别':'保留原任务并继续'});
  opContentAudit('继续同一提取任务',job.id,'第 '+job.attempts+' 次处理');
}
function opContentReviewCallback(job,revision) {
  return data=>{
    opContentPermit();
    const value=opContentText(data.text);
    opContentRequire(job.status==='review'&&job.revision===revision,'审核版本已变化，请重新加载。');
    opContentRequire(data.confirmed==='1'&&value,'请填写并核对转写。');
    job.cleaned=value;job.review='complete';job.revision++;job.confirmed=true;job.status='done';
    job.history.push({status:'done',detail:'人工审核完成，保留校准转写'});
    opContentAudit('完成转写审核',job.id,'修订 '+job.revision);
  };
}
function opContentAnalyze(job,rewrite) {
  opContentPermit();
  opContentRequire(job.status==='done'&&job.cleaned,'缺少可用原文。');
  if(job.analysis?.revision!==job.revision||!rewrite) {
    job.analysis={title:job.cleaned.split(/[。！？\n]/)[0].slice(0,70),
      notes:'从清洗原文识别到目标、分步说明和行动提示。',revision:job.revision};
    if(!rewrite) job.rewrite='';
  }
  if(rewrite) job.rewrite='面向澳洲低龄留学家庭的口播演练\n\n'+job.cleaned;
  opContentAudit(rewrite?'生成演练口播':'完成原文拆解',job.id,'来源修订 '+job.revision);
}

const opContentActorId = () => typeof opActor==='function'?opActor()?.id:0;
function opContentDriveConfirm(scan,selected,nonce=scan.nonce) {
  opContentPermit();
  const drive=OP_CONTENT_STATE.drive;
  opContentRequire(drive.connection==='connected','Drive 未连接，请先核对连接。');
  opContentRequire(scan===drive.scan&&nonce===scan.nonce&&scan.actor===opContentActorId(),'此预览已失效或归其他操作者。');
  if (scan.status==='confirmed') return drive.reports.find(report=>report.id===scan.id);
  opContentRequire(scan.status==='preview','尚无可确认的预览。');
  opContentRequire(selected.length&&new Set(selected).size===selected.length,'请选择至少一个不同的候选文件。');
  const rows=selected.map(id=>scan.items.find(item=>item.id===id));
  opContentRequire(rows.every(item=>item?.eligible),'所选文件不属于此预览或必须人工复核。');
  const report={id:scan.id,items:[],created:0,updated:0,rescan:0,skipped:0};
  for(const item of rows) {
    if(item.changed) {
      report.rescan++;
      report.items.push({id:item.id,title:item.title,status:'来源已变化，需重扫'});
      continue;
    }
    const prior=OP_CONTENT_STATE.scripts.find(script=>script.driveId===item.id);
    if(prior&&prior.driveBody===item.body) {
      report.skipped++;
      report.items.push({id:item.id,title:item.title,script:prior.id,status:'已存在，跳过'});
    } else if(prior) {
      prior.body=item.body;
      prior.driveBody=item.body;
      prior.updated=OP_CONTENT_DATE;
      prior.versions.push({version:prior.versions.at(-1).version+1,title:prior.title,body:item.body,date:OP_CONTENT_DATE});
      report.updated++;
      report.items.push({id:item.id,title:item.title,script:prior.id,status:'已更新'});
    } else {
      const script=opContentAddScript({title:item.title,body:item.body,category:'学校申请',date:OP_CONTENT_DATE,driveId:item.id});
      script.driveBody=item.body;
      report.created++;
      report.items.push({id:item.id,title:item.title,script:script.id,status:'已新增'});
    }
  }
  scan.status='confirmed';
  drive.reports.push(report);
  drive.logs.push({date:OP_CONTENT_DATE,action:'人工确认预览',id:scan.id,detail:
    '新增 '+report.created+' · 更新 '+report.updated+' · 重扫 '+report.rescan+' · 跳过 '+report.skipped});
  opContentAudit('确认 Drive 导入',scan.id,'已处理 '+selected.length+' 条',report.rescan?'部分完成':'已完成');
  return report;
}
function opContentDrive() {
  const drive=OP_CONTENT_STATE.drive;
  const actions=[];
  if(opCan('desktop')) {
    if(opCan('admin')) actions.push(opContentEdit('设置演练连接','Google Drive 演练连接',
      opContentSelect('连接状态','connection',{connected:'已连接',disconnected:'未连接',unavailable:'服务暂不可用'},drive.connection),data=>{
        opContentPermit();
        opContentRequire(opCan('admin'),'仅管理员调整演练连接。');
        drive.connection=data.connection;
        if(data.connection!=='connected') drive.enabled=false;
        opContentAudit('更改演练 Drive 连接','DRIVE',data.connection);
      },'保存',''));
    actions.push(finButton(drive.enabled?'暂停自动同步':'启用自动同步',()=>{
      opContentPermit();
      opContentRequire(drive.enabled||drive.connection==='connected','Drive 未连接，自动同步无法启动。');
      drive.enabled=!drive.enabled;
      drive.logs.push({date:OP_CONTENT_DATE,action:drive.enabled?'已启动演练计划':'已暂停演练计划',id:'DRIVE',detail:'自动服务'});
      opContentAudit('调整 Drive 演练服务','DRIVE',drive.enabled?'启用':'暂停');
      render();
    }));
    actions.push(opContentEdit('扫描 Drive','创建 Drive 扫描任务',
      opContentSelect('模拟源文件条件','change',{no:'无改动',yes:'第一项确认前变化',new:'来源在扫描前已有新版本'})+
      opContentSelect('扫描结果','outcome',{ready:'生成预览',failed:'无法读取来源'}),data=>{
        opContentPermit();
        opContentRequire(drive.connection==='connected','Drive 未连接或暂不可用。');
        opContentRequire(drive.scan?.status!=='pending','已有扫描任务等待完成。');
        const id='DRV-'+OP_CONTENT_STATE.next++;
        drive.scan={id,status:'pending',nonce:'preview-'+id,actor:opContentActorId(),outcome:data.outcome,change:data.change};
        drive.logs.push({date:OP_CONTENT_DATE,action:'创建扫描',id,detail:'等待读取'});
        opContentAudit('创建 Drive 演练扫描',id,'待处理');
      },'开始扫描'));
  }
  const scan=drive.scan;
  let preview='',confirm='';
  if(scan?.status==='pending'&&opCan('desktop')) confirm=finButton('查看扫描进度',()=>{
    opContentPermit();
    opContentRequire(scan.actor===opContentActorId(),'扫描归其他操作者。');
    if(scan.outcome==='failed') {
      scan.status='failed';
      drive.logs.push({date:OP_CONTENT_DATE,action:'扫描失败',id:scan.id,detail:'无法读取来源'});
      opContentAudit('Drive 扫描失败',scan.id,'无法读取演练来源','失败');
    } else {
      scan.status='preview';
      scan.items=[
        {id:'GDRIVE-F41',title:'学校申请目录与时间线',
          body:OP_CONTENT_EXAMPLE+(scan.change==='new'?' 更新：请核对新增开放日安排。':''),
          eligible:true,changed:scan.change==='yes'},
        {id:'GDRIVE-F42',title:'待核对的无正文来源',eligible:false,changed:false},
      ];
      drive.logs.push({date:OP_CONTENT_DATE,action:'已生成待确认预览',id:scan.id,detail:'1 项可选 · 1 项需人工复核'});
      opContentAudit('生成 Drive 扫描预览',scan.id,'等待人工勾选');
    }
    render();
  },'primary');
  if(scan?.items&&scan.actor===opContentActorId()) {
    preview=finTable(['来源 ID','标题','确认前状态'],scan.items.map(item=>[
      esc(item.id),esc(item.title),badge(item.eligible?'可选择':'需人工核对'),
    ]));
    if(scan.status==='preview'&&opCan('desktop')) {
      const fields=scan.items.filter(item=>item.eligible).map(item=>
        `<label class="wide"><span><input type="checkbox" name="drive" value="${esc(item.id)}"> ${esc(item.title)}</span></label>`).join('');
      confirm=opContentEdit('确认所选文件','确认 Drive 预览',fields,(data,form)=>{
        opContentDriveConfirm(scan,[...form.querySelectorAll('[name="drive"]:checked')].map(input=>input.value));
      },'确认导入');
    }
  }
  return finHeader('Google Drive 更新','查看连接、扫描预览和逐项确认报告。',actions.join(''))+
    finCard('连接与自动服务',`<p>${badge(({connected:'已连接',disconnected:'未连接',unavailable:'服务暂不可用'})[drive.connection])} · ${drive.enabled?'演练计划已启用':'自动同步已暂停'}</p>`)+
    finCard('扫描与预览',`<p>${esc(scan?.id||'尚无扫描')} · ${esc(({pending:'待处理',failed:'无法读取来源',preview:'待人工确认',confirmed:'已完成确认'})[scan?.status]||'—')}</p>`+preview,confirm)+
    finCard('同步与日志',finTable(['日期','动作','任务','结果'],drive.logs.map(entry=>[
      esc(entry.date),esc(entry.action),esc(entry.id),esc(entry.detail),
    ]))+finTable(['报告','文件','确认结果','关联文案'],drive.reports.flatMap(report=>report.items.map(item=>[
      esc(report.id),esc(item.title),badge(item.status),item.script?opContentLink(item.script,'content','script',item.script):'—',
    ]))));
}

const OP_REACH_MODES={ready:'服务可用',unavailable:'服务不可用',limit:'限额或忙碌',failed:'本次运行失败',
  uncertain:'派发结果待确认',partial:'部分完成',disabled:'能力尚未开放'};
const OP_REACH_STATUSES={running:'执行中',completed:'已完成',partial:'部分完成',failed:'失败',uncertain:'待确认',limited:'限额或忙碌'};
const OP_REACH_FREQUENCY={daily:'每天',weekdays:'工作日',weekly:'每周',interval_days:'每隔数天',custom_weekdays:'自选星期'};
const OP_REACH_RANGES={7:'近 7 天',30:'近 30 天',90:'近 90 天',180:'近 180 天',365:'近 365 天',all:'全部日期'};
const OP_REACH_WEEKDAYS={1:'周一',2:'周二',3:'周三',4:'周四',5:'周五',6:'周六',7:'周日'};
function opReachKeyword(value,max=100) {
  const keyword=opContentText(value);
  opContentRequire(keyword.length>=1&&keyword.length<=max&&!/https?:\/\/|^\/\/|[\x00-\x1f\x7f]|(?:cookie|token|authorization|secret)\s*[:=]/i.test(keyword),'请输入有效关键词，避免网址及敏感内容。');
  return keyword;
}
function opReachSchedule(data,trends=false) {
  const frequency=data.frequency,time=data.time;
  opContentRequire(Object.hasOwn(OP_REACH_FREQUENCY,frequency)&&(!trends||['daily','weekdays','weekly'].includes(frequency))&&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time),'请选择有效频率和墨尔本时间。');
  const weekdays=data.weekdays||[];
  const limit=frequency==='weekly'?1:frequency==='custom_weekdays'?7:0;
  opContentRequire(Array.isArray(weekdays)&&weekdays.every(day=>Number.isInteger(day)&&day>=1&&day<=7)&&
    new Set(weekdays).size===weekdays.length&&weekdays.length<=limit&&(limit===0||weekdays.length>0),'请按频率选择允许的星期。');
  let interval=null,anchor=null;
  if(frequency==='interval_days') {
    interval=Number(data.interval);anchor=opContentDate(data.anchor,true);
    opContentRequire(Number.isInteger(interval)&&interval>=1&&interval<=365,'间隔须为 1–365 天。');
  }
  return {frequency,time,weekdays,interval,anchor,timezone:'Australia/Melbourne'};
}
function opReachSubmit(source,keyword='',plan=null,trigger='手动') {
  opContentPermit('reach');
  const store=OP_REACH_STATE;
  opContentRequire(!store.active&&!store.needsRead,'已有任务执行中或状态待确认，请先回读。');
  if(source==='search') keyword=opReachKeyword(keyword,plan?120:100);
  opContentRequire(source!=='trends'||store.trends.enabled,'趋势计划已暂停。');
  opContentRequire(!plan||plan.enabled,'该关键词已暂停。');
  opContentRequire(trigger!=='自动'||(plan||store.trends).auto,'计划未启用自动运行。');
  opContentRequire(!['unavailable','disabled'].includes(store.mode),'当前服务不可用或该能力未开放。');
  const run={id:'AR-'+String(store.next++).padStart(3,'0'),source,keyword,planId:plan?.id,
    date:OP_CONTENT_DATE,status:'running',mode:store.mode,resultIds:[],trigger};
  store.runs.unshift(run);
  if(store.mode==='limit') {
    run.status='limited';
    store.needsRead=true;
    opReachAudit('运行被限额',run.id,'已有运行或限额，请更新显示','受阻');
  } else {
    store.active=run;
    opReachAudit('提交演练运行',run.id,keyword||'微博、知乎','处理中');
  }
  return run;
}
function opReachComplete() {
  opContentPermit('reach');
  const store=OP_REACH_STATE;
  const run=store.active;
  opContentRequire(run,'当前没有执行中的任务。');
  const mode=run.mode;
  store.active=null;
  run.status=mode==='failed'?'failed':mode==='uncertain'?'uncertain':mode==='partial'?'partial':'completed';
  if(run.status==='uncertain') store.needsRead=true;
  if(['completed','partial'].includes(run.status)) {
    const sample=run.source==='search'?[
      {id:'XHS-41',title:'示例学校入学时间线',author:'演练作者甲',publish:'2026-12-06',likes:96,platform:'小红书'},
      {id:'XHS-42',title:'示例校园开放日观察',author:'演练作者乙',publish:'',likes:31,platform:'小红书'},
    ]:[
      {id:'WB-41',title:'示例地区开放日',platform:'微博',likes:0},
      {id:'ZH-41',title:'择校问题演练',platform:'知乎',likes:0},
    ];
    const filtered=run.status==='partial'?sample.slice(0,1):sample;
    const destination=run.source==='search'?store.results:store.trendItems;
    for(const [index,item] of filtered.entries()) {
      let saved=destination.find(row=>row.id===item.id);
      if(!saved){saved={...item,keywords:[],runs:[]};destination.push(saved);}
      if(run.keyword&&!saved.keywords.includes(run.keyword)) saved.keywords.push(run.keyword);
      saved.rank=index+1;saved.seen=OP_CONTENT_DATE;
      saved.runs.push({id:run.id,keyword:run.keyword,rank:index+1,seen:OP_CONTENT_DATE});
      run.resultIds.push(item.id);
    }
  }
  if(run.planId) {
    const plan=store.keywords.find(item=>item.id===run.planId);
    if(plan) Object.assign(plan,{last:OP_CONTENT_DATE,lastStatus:run.status,lastCount:run.resultIds.length});
  }
  if(run.source==='trends') store.trends.last=OP_CONTENT_DATE;
  opReachAudit('回读演练运行',run.id,OP_REACH_STATUSES[run.status]+' · '+run.resultIds.length+' 条',OP_REACH_STATUSES[run.status]);
  return run;
}

function opReachRefresh() {
  opContentPermit('reach');
  const store=OP_REACH_STATE;
  if(store.active) return opReachComplete();
  store.needsRead=false;
  opReachAudit('更新任务及结果显示','Reach','读取演练中已保存的结果');
}
function opReachModeButton() {
  if(!opCan('admin')||!opCan('desktop')) return '';
  return opContentEdit('演练运行配置','Agent Reach 演练运行配置',opContentSelect('服务或下次运行状态','mode',OP_REACH_MODES,OP_REACH_STATE.mode),data=>{
    opContentPermit('reach');
    opContentRequire(opCan('admin')&&opCan('desktop'),'此配置需要桌面管理员。');
    OP_REACH_STATE.mode=data.mode;
    opReachAudit('更改演练配置','Reach',OP_REACH_MODES[data.mode]);
  },'保存配置','');
}
function opReachRefreshButton() {
  return finButton(OP_REACH_STATE.active?'查看运行进度':'更新显示',()=>{opReachRefresh();render();});
}
function opReachRunRows(runs=OP_REACH_STATE.runs) {
  return finTable(['运行号','类型','关键词／平台','触发方式','运行状态','保存结果'],runs.map(run=>[
    opContentLink(run.id,'reach','run',run.id),esc(run.source==='trends'?'采集趋势':'关键词搜索'),esc(run.keyword||'微博、知乎'),
    esc(run.trigger),badge(OP_REACH_STATUSES[run.status]),String(run.resultIds.length),
  ]));
}
function opReachFilteredResults(xhsTrend=false) {
  const store=OP_REACH_STATE, filter=store.filters;
  const available=store.results.slice(0,100);
  const active=store.keywords.filter(item=>item.enabled).map(item=>item.keyword);
  const limit=filter.range==='all'?'':new Date(Date.parse(OP_CONTENT_DATE)-Number(filter.range)*86400000).toISOString().slice(0,10);
  const rows=available.filter(item=>(!limit||item.publish&&item.publish>=limit)&&
    (!filter.keyword||item.keywords.includes(filter.keyword))&&(!xhsTrend||item.keywords.some(keyword=>active.includes(keyword))));
  const sort=filter.sort;
  if(sort==='likes') rows.sort((a,b)=>b.likes-a.likes);
  else if(sort==='rank') rows.sort((a,b)=>a.rank-b.rank);
  else if(sort==='potential') rows.sort((a,b)=>opReachPotential(b)-opReachPotential(a));
  else if(sort==='published') rows.sort((a,b)=>b.publish.localeCompare(a.publish));
  else rows.sort((a,b)=>b.seen.localeCompare(a.seen));
  return rows;
}
function opReachPotential(item) {
  const age=item.publish?(Date.parse(OP_CONTENT_DATE)-Date.parse(item.publish))/86400000:null;
  const likes=Math.min(Math.log1p(item.likes)/Math.log1p(10000),1);
  const freshness=age==null?0:2**(-age/30);
  const ranking=item.rank?1/Math.sqrt(item.rank):0;
  const breadth=Math.min(Math.max(item.keywords.length-1,0)/3,1);
  return Math.round(100*(0.55*likes+0.25*freshness+0.15*ranking+0.05*breadth));
}
function opReachResultFilter(xhsTrend=false) {
  const store=OP_REACH_STATE, filter=store.filters;
  const keywords=xhsTrend?store.keywords.filter(row=>row.enabled).map(row=>row.keyword):store.results.flatMap(row=>row.keywords);
  return opContentEdit('筛选已保存结果','筛选当前已载入结果',
    opContentSelect('关键词','keyword',{'':'全部',...Object.fromEntries([...new Set(keywords)].map(key=>[key,key]))},filter.keyword)+
    opContentSelect('发布日期范围','range',OP_REACH_RANGES,filter.range)+
    opContentSelect('排序','sort',{seen:'采集时间',published:'发布日期',likes:'点赞',rank:'最近排名',potential:'参考潜力分'},filter.sort),data=>{
      opContentPermit('reach');
      const plan=store.keywords.find(item=>item.keyword===data.keyword);
      store.filters={keyword:data.keyword,range:plan&&data.keyword!==filter.keyword?plan.range:data.range,sort:data.sort};
    },'应用筛选','');
}
function opReachResultTable(rows) {
  return finTable(['来源内容','平台','作者','关键词','发布时间','点赞','最近排名','参考潜力分','最后采集'],rows.map(item=>[
    opContentLink(item.title,'reach','result',item.id),esc(item.platform),esc(item.author||'未知'),esc(item.keywords.join('、')||'—'),
    esc(item.publish||'未知'),esc(item.likes),esc(item.rank||'—'),item.platform==='小红书'?esc(opReachPotential(item)):'—',esc(item.seen),
  ]));
}
function opReachSearch() {
  const store=OP_REACH_STATE;
  const run=opContentEdit('提交搜索演练','小红书关键词搜索',
    opContentField('关键词','keyword','',{required:true}),data=>{
      const task=opReachSubmit('search',data.keyword);
      opContentGo('reach','run',task.id);
    },'提交搜索');
  const rows=opReachFilteredResults();
  return finHeader('Agent Reach','小红书关键词搜索、监控计划及来源结果。',opReachModeButton())+
    finCard('即时搜索',`<p>${badge(OP_REACH_MODES[store.mode])} · 小红书来源 OpenCLI</p>`+
      `<p>${store.needsRead?'上次提交状态待确认，请更新显示。':store.active?'已有任务执行中。':'演练提交会生成可回查的任务。'}</p>`,
      (!store.active&&!store.needsRead?run:'')+opReachRefreshButton())+
    finCard('已保存搜索结果',`<p>已保存 ${store.results.length} 条。加载上限 100，当前显示 ${rows.length} 条。</p>`+
      opReachResultTable(rows),opReachResultFilter())+
    finCard('近期运行',opReachRunRows(store.runs.filter(item=>item.source==='search').slice(0,6)),opContentLink('全部任务','reach','history'));
}
function opReachPlanFields(plan={},trends=false) {
  const schedule=plan.schedule||{};
  return (!trends?opContentField('关键词','keyword',plan.keyword,{required:true})+
    opContentSelect('采集内容范围','range',OP_REACH_RANGES,plan.range||'30'):'')+
    opContentSelect('计划','enabled',{yes:'启用',no:'暂停'},plan.enabled===false?'no':'yes')+
    opContentSelect('运行方式','auto',{no:'仅手动',yes:'按计划自动'},plan.auto?'yes':'no')+
    opContentSelect('频率','frequency',trends?{daily:'每天',weekdays:'工作日',weekly:'每周'}:OP_REACH_FREQUENCY,schedule.frequency||'daily')+
    opContentField('执行时间（墨尔本）','time',schedule.time||'09:00',{type:'time'})+
    `<fieldset class="wide"><legend>根据频率勾选星期</legend>${Object.entries(OP_REACH_WEEKDAYS).map(([key,label])=>
      `<label><input type="checkbox" name="weekday" value="${key}" ${schedule.weekdays?.includes(Number(key))?'checked':''}>${label}</label>`).join('')}</fieldset>`+
    (!trends?opContentField('间隔天数','interval',schedule.interval,{type:'number',min:1})+
      opContentField('间隔起始日期','anchor',schedule.anchor,{type:'date'}):'');
}
function opReachPlanSave(plan,trends,data,form) {
  opContentPermit('reach');
  const store=OP_REACH_STATE;
  opContentRequire(!['unavailable','disabled'].includes(store.mode),'监控计划服务不可用。');
  opContentRequire(!store.needsRead&&(!store.active||store.active.planId!==plan?.id),'任务正在执行或等待确认。');
  const auto=data.auto==='yes';
  const weekdays=[...form.querySelectorAll('[name="weekday"]:checked')].map(input=>Number(input.value));
  const schedule=auto?opReachSchedule({...data,weekdays},trends):null;
  const values={enabled:data.enabled==='yes',auto,schedule};
  if(trends) {
    Object.assign(store.trends,values);
    opReachAudit('保存趋势计划','Trends',auto?'墨尔本自动计划':'仅手动');
    return;
  }
  const keyword=opReachKeyword(data.keyword,120);
  opContentRequire(!store.keywords.some(row=>row!==plan&&row.keyword.toLowerCase()===keyword.toLowerCase()),'关键词已存在，请编辑原计划。');
  opContentRequire(Object.hasOwn(OP_REACH_RANGES,data.range),'请选择可用的采集范围。');
  if(plan) Object.assign(plan,values,{keyword,range:data.range});
  else store.keywords.push({id:'KW-'+store.next++,...values,keyword,range:data.range});
  opReachAudit(plan?'编辑关键词计划':'保存关键词计划',keyword,auto?'启用自动设置':'仅手动');
}
function opReachScheduleLabel(plan) {
  if(!plan.auto) return '仅手动';
  const s=plan.schedule;
  return OP_REACH_FREQUENCY[s.frequency]+' '+s.time+' · 墨尔本'+
    (s.weekdays.length?' · '+s.weekdays.map(day=>OP_REACH_WEEKDAYS[day]).join('、'):'')+
    (s.interval?' · 每隔 '+s.interval+' 天，从 '+s.anchor+' 起':'');
}
function opReachNextDate(plan) {
  if(!plan.enabled||!plan.auto) return '—';
  const schedule=plan.schedule;
  const current=Date.parse(OP_CONTENT_DATE);
  if(schedule.frequency==='interval_days') {
    const start=Date.parse(schedule.anchor);
    const span=schedule.interval*86400000;
    const steps=Math.max(0,Math.ceil((current+1-start)/span));
    return new Date(start+steps*span).toISOString().slice(0,10)+' '+schedule.time;
  }
  for(let offset=1; offset<=7; offset++) {
    const next=new Date(current+offset*86400000);
    const day=next.getUTCDay()||7;
    if(schedule.frequency==='daily'||(schedule.frequency==='weekdays'&&day<=5)||schedule.weekdays.includes(day)) {
      return next.toISOString().slice(0,10)+' '+schedule.time;
    }
  }
  return '—';
}
function opReachMonitoring() {
  const store=OP_REACH_STATE;
  const planAvailable=!['unavailable','disabled'].includes(store.mode)&&!store.needsRead;
  const fields=opReachPlanFields();
  const create=planAvailable?opContentEdit('新增关键词','新增监控关键词',fields,
    (data,form)=>opReachPlanSave(null,false,data,form)):'';
  const rows=store.keywords.map(plan=>{
    const locked=!planAvailable||store.active?.planId===plan.id;
    let actions='';
    if(!locked) {
      actions+=opContentEdit('编辑','编辑 '+plan.keyword,opReachPlanFields(plan),(data,form)=>opReachPlanSave(plan,false,data,form));
      actions+=finButton(plan.enabled?'暂停':'启用',()=>{
        opContentPermit('reach');
        opContentRequire(store.active?.planId!==plan.id && !store.needsRead,'此项正执行或等待确认。');
        plan.enabled=!plan.enabled;
        opReachAudit(plan.enabled?'启用计划':'暂停计划',plan.id,plan.keyword);
        render();
      });
      if(plan.enabled&&!store.active) actions+=finButton('立即运行',()=>{
        const run=opReachSubmit('search',plan.keyword,plan);
        opContentGo('reach','run',run.id);
      });
      if(plan.enabled&&plan.auto&&!store.active&&opCan('desktop')) actions+=finButton('模拟计划到期',()=>{
        const run=opReachSubmit('search',plan.keyword,plan,'自动');
        opContentGo('reach','run',run.id);
      });
      actions+=opContentEdit('删除','删除关键词计划',opContentCheck('确认移除 '+plan.keyword),data=>{
        opContentPermit('reach');
        opContentRequire(data.confirmed==='1'&&store.active?.planId!==plan.id&&store.keywords.includes(plan),'无法删除当前计划。');
        store.keywords=store.keywords.filter(row=>row!==plan);
        opReachAudit('删除计划',plan.id,'保留既有运行结果');
      },'确认删除','');
    }
    return [esc(plan.keyword),esc(OP_REACH_RANGES[plan.range]),esc(opReachScheduleLabel(plan)),badge(plan.enabled?'已启用':'已暂停'),
      esc(plan.last?plan.last+' · '+OP_REACH_STATUSES[plan.lastStatus]+' · '+plan.lastCount+' 条':'尚未运行'),
      esc(opReachNextDate(plan)),actions];
  });
  return finHeader('关键词监控','查看启用状态、墨尔本执行计划及最近运行。',opReachRefreshButton())+
    finCard('监控计划',(planAvailable?'':'<p>计划暂不可用，请核对权限及运行状态。</p>')+
      finTable(['关键词','内容范围','执行计划','当前状态','最近运行','下次演练时间','操作'],rows),create)+
    finCard('已记录任务',opReachRunRows(store.runs.filter(item=>item.planId)));
}
function opReachTrends() {
  const store=OP_REACH_STATE;
  const plan=store.trends;
  const planAvailable=!['unavailable','disabled'].includes(store.mode)&&!store.needsRead;
  const schedule=planAvailable?opContentEdit('编辑趋势计划','微博和知乎趋势计划',opReachPlanFields(plan,true),
    (data,form)=>opReachPlanSave(plan,true,data,form)):'';
  const refresh=plan.enabled&&!store.active&&!store.needsRead?finButton('提交趋势采集演练',()=>{
    const run=opReachSubmit('trends');
    opContentGo('reach','run',run.id);
  },'primary'):'';
  const scheduled=plan.enabled&&plan.auto&&!store.active&&!store.needsRead&&opCan('desktop')?finButton('模拟趋势计划到期',()=>{
    const run=opReachSubmit('trends','',null,'自动');
    opContentGo('reach','run',run.id);
  }):'';
  const sourceSelect=opContentEdit('切换趋势来源','趋势来源',opContentSelect('趋势来源','source',
    {weibo:'微博',zhihu:'知乎',xhs:'小红书'},store.trendsSource),data=>{
      opContentPermit('reach');store.trendsSource=data.source;
    },'查看','');
  const xhs=store.trendsSource==='xhs';
  const rows=xhs?(planAvailable?opReachFilteredResults(true):[]):
    store.trendItems.filter(item=>item.platform===(store.trendsSource==='weibo'?'微博':'知乎'));
  const label=({weibo:'微博',zhihu:'知乎',xhs:'小红书'})[store.trendsSource];
  return finHeader('趋势来源','微博、知乎与已保存的小红书关键词观察。',opReachRefreshButton())+
    finCard('趋势计划',`<p>${badge(plan.enabled?'已启用':'已暂停')} · ${esc(opReachScheduleLabel(plan))} · ${esc(plan.last||'尚无运行')}</p><p>下次演练时间 ${esc(opReachNextDate(plan))}</p>`,schedule+refresh+scheduled)+
    finCard(label+'趋势',(xhs?'<p>来自已载入搜索结果中的启用关键词。</p>':'')+
      (xhs&&!planAvailable?'<p>关键词监控暂不可用。</p>':opReachResultTable(rows)),sourceSelect+(xhs?opReachResultFilter(true):''));
}
function opReachRunPage(id) {
  const store=OP_REACH_STATE;
  const run=store.runs.find(item=>item.id===id);
  if(!run) return finHeader('找不到运行','请从任务历史重新选择。',opContentLink('任务历史','reach','history'));
  const source=run.source==='search'?store.results:store.trendItems;
  const rows=run.resultIds.map(id=>source.find(item=>item.id===id)).filter(Boolean)
    .map(item=>({...item,rank:item.runs.find(entry=>entry.id===run.id)?.rank,seen:item.runs.find(entry=>entry.id===run.id)?.seen}));
  const notes={running:'正在准备演练任务，查看进度可取得结果。',uncertain:'当前派发结果待确认，先回读状态后再提交。',
    limited:'此次未进入执行，请先核对运行列表。',failed:'此次运行失败，已保留记录。',partial:'演练只返回部分来源。'};
  return finHeader('运行 '+run.id,run.keyword||'微博、知乎',opContentLink('任务历史','reach','history')+opReachRefreshButton())+
    finCard('运行回执',`<p>${badge(OP_REACH_STATUSES[run.status])} · ${esc(run.date)} · ${esc(notes[run.status]||'结果已保存')}</p>`+
      opReachRunRows([run]))+finCard('本次保存的来源',opReachResultTable(rows));
}
function opReachResult(id) {
  const store=OP_REACH_STATE;
  const item=[...store.results,...store.trendItems].find(row=>row.id===id);
  if(!item) return finHeader('来源暂不可用','请从已保存结果重新选择。',opContentLink('返回搜索','reach','search'));
  const source=item.platform==='小红书'?'OpenCLI':'TrendRadar';
  return finHeader(item.title,'虚构来源 · '+item.platform,opContentLink('返回搜索','reach','search'))+
    finCard('来源详情',finTable(['属性','记录'],[
      ['内容 ID',esc(item.id)],['提供器',esc(source)],['作者',esc(item.author||'未知')],['发布时间',esc(item.publish||'未知')],['最近采集',esc(item.seen)],
    ]))+finCard('出现于以下运行',finTable(['运行','关键词','排名','采集日'],item.runs.map(run=>[
      opContentLink(run.id,'reach','run',run.id),esc(run.keyword||item.platform),esc(run.rank),esc(run.seen),
    ])));
}
function opContentPage(key,tab,id,sub) {
  if(!opCan(key==='reach'?'reach':'content')) {
    return finHeader(key==='reach'?'Agent Reach':'内容管理中心','当前账号缺少此工作区的授权。');
  }
  if(key==='reach') {
    const pages={search:opReachSearch,monitoring:opReachMonitoring,trends:opReachTrends,
      history:()=>finHeader('任务历史','回读手动搜索和监控任务的演练回执。',opReachRefreshButton())+
        finCard('运行记录',opReachRunRows()),
      run:()=>opReachRunPage(id),result:()=>opReachResult(id)};
    const active=Object.hasOwn(pages,tab)?tab:'search';
    return opContentNav('reach',OP_REACH_TABS,active)+pages[active]();
  }
  const pages={dashboard:opContentDashboard,create:opContentNewScript,extract:()=>opContentExtract(id),
    sync:opContentDrive,script:()=>opContentScriptDetail(id),tracking:()=>opContentReport('tracking'),analysis:()=>opContentReport('analysis')};
  const active=Object.hasOwn(pages,tab)?tab:'dashboard';
  return opContentNav('content',OP_CONTENT_TABS,active)+
    '<style>.op-content-workspace pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.65}</style>'+
    '<div class="op-content-workspace">'+pages[active]()+'</div>';
}
