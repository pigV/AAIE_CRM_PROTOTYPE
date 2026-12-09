'use strict';

const OP_SNAPSHOT_DAY = '2026-12-10';
const OP_SNAPSHOTS = [
  {id:'HR-1210-1500',kind:'Hourly',day:OP_SNAPSHOT_DAY,time:'15:00',slot:'00',manifest:true,sqlite:true,health:true},
  {id:'HR-1210-1400',kind:'Hourly',day:OP_SNAPSHOT_DAY,time:'14:00',slot:'05',manifest:true,sqlite:true,health:true},
  {id:'DA-1209',kind:'Daily',day:'2026-12-09',time:'21:30',manifest:true,sqlite:true,health:true},
  {id:'DM-1209',kind:'Daily',day:'2026-12-09',time:'20:00',manifest:false,sqlite:null,health:null},
  {id:'DB-1208',kind:'Daily',day:'2026-12-08',time:'21:30',manifest:true,sqlite:false,health:false},
  {id:'MISSING-01',kind:'Hourly',day:OP_SNAPSHOT_DAY,time:'13:00',missing:true},
  {id:'OUTSIDE-01',kind:'Daily',day:OP_SNAPSHOT_DAY,time:'12:00',outside:true},
];
const OP_BACKUP_CHANNELS = {
  Hourly:{enabled:true,paused:false,installed:true,last:'已完成',snapshot:'HR-1210-1500'},
  Daily:{enabled:true,paused:false,installed:true,last:'已完成',snapshot:'DA-1209'},
};
const OP_PREVIEWS = new Map();
const OP_BACKUP_POINTS = new Map();
let opBackupRun = 0;
const OP_SAFEBOX = [
  {id:'SB-DEMO-04',title:'学校资料批次更新',name:'S-DEMO-41 资料来源校对',source:'手工登记',status:'已完成',old:'c41a008',current:'9d41b02',branch:'demo/school-source',scope:'学校校区资料、2027 学费来源',school:'S-DEMO-41',risk:'数据库字段值；schema 无变更',fixture:'clean',history:[]},
  {id:'SB-DEMO-05',title:'数据更新预检阻断',name:'学校更新依赖检查',source:'自动登记',status:'进行中',old:'unresolved-demo',current:'9d41b02',branch:'demo/update-audit',scope:'学费更新任务、文件清单',risk:'目标不可解析',fixture:'blocked',history:[]},
];
const OP_SYSTEM_POINTS = [
  {id:'SRP-DEMO-04',title:'学校目录上线前系统点',reason:'保留学校字段视图的系统文件基线',files:'views/school_detail.py, assets/schools.css',risk:'仅系统文件；无业务库写入',history:[]},
];

function opRestoreTarget(id) {
  const snapshot = OP_SNAPSHOTS.find(row => row.id === id);
  if (snapshot?.outside) throw new Error('目标路径不在受控备份目录内。');
  if (!snapshot || snapshot.missing) throw new Error('该快照路径不存在。');
  return snapshot;
}

function opRestoreImpact(snapshot) {
  const result = value => value == null ? '未取得' : value ? '通过' : '失败';
  return [
    ['Manifest · 文件与配置范围',snapshot.manifest ? '通过' : '缺失',snapshot.manifest ? 'SQLite、配置摘要、schema、受控系统文件' : '无法列出文件和配置清单'],
    ['SQLite quick_check',result(snapshot.sqlite),'读取快照所附完整性结果'],
    ['运行健康',result(snapshot.health),'读取对应快照的演示健康结果'],
    ['学生上传目录','独立检查','附件清单供核对；当前原型没有复制业务文件'],
  ];
}

function opScheduleResult(config, kind, force, hour, fixture) {
  if (!config.enabled) return '未启用';
  if (config.paused) return '已暂停';
  if (kind === 'Hourly' && !force && (hour < 9 || hour >= 21)) return '已跳过';
  return fixture === 'fault' ? '失败' : '已完成';
}

function opSafeChecks(fixture) {
  const pass = fixture === 'clean';
  return [
    ['目标版本',pass ? '通过' : '失败',pass ? '目标 SHA 可解析' : '禁止自动恢复，目标 SHA 不可解析'],
    ['Git 工作树与 stash',pass ? '通过' : '失败',pass ? '工作树干净，stash 已核对' : '存在未提交文件；stash 待核对'],
    ['Schema 与数据库风险',pass ? '通过' : '未取得',pass ? '同一 schema，需回查字段变更' : '缺少可用目标 schema'],
    ['SQLite quick_check',pass ? '通过' : '失败',pass ? 'ok' : '演示完整性检查异常'],
    ['应用健康与上传目录','通过','模拟健康可读；上传目录存在'],
    ['核心业务检查',pass ? '通过' : '未取得','使用虚构测试回执'],
  ];
}

function opRecoveryCheckTable(rows) {
  return finTable(['检查项','结果','证据'],rows.map(([title,result,proof]) => [esc(title),badge(result === '通过' ? '已确认' : result),esc(proof)]));
}

function opRecoveryLock() {
  return '<section class="op-lock"><span class="op-lock-icon">' + ico('lock') + '</span><div><strong>恢复执行已锁定</strong><p>可以查看计划、预检与保护点回执。</p></div><button class="btn" type="button" disabled>执行恢复</button></section>';
}

function opRecoveryMobileNotice(target) {
  return opCan('desktop') ? '' : '<div class="info-strip">' + ico('info') + '手机可查看检查、历史与回执。办理操作请在桌面打开此页。' + link('定位 '+target,state.route,'small') + '</div>';
}

function opRecoveryWrite(capability) {
  if (!opCan(capability) || !opCan('desktop')) throw new Error('请用受权账号在桌面办理。');
}

function opBackupForm(kind) {
  const config = OP_BACKUP_CHANNELS[kind];
  finForm(kind + ' · 模拟运行',
    inputField('墨尔本运行时刻（小时）','hour',kind === 'Hourly' ? '15' : '21',{type:'number',min:0,required:true}) +
    inputField('运行场景','fixture','正常',{options:['正常','完整性异常']}) +
    (kind === 'Hourly' ? '<label class="wide"><input type="checkbox" name="force"> 强制试跑（跳过时段限制）</label>' : ''),
    data => {
      opRecoveryWrite('backup');
      const hour = Number(data.hour);
      if (!Number.isInteger(hour) || hour > 23 || hour < 0) throw new Error('请输入 0 至 23 的整数小时。');
      const status = opScheduleResult(config,kind,Boolean(data.force),hour,data.fixture === '正常' ? 'healthy' : 'fault');
      config.last = status;
      if (status === '已完成') {
        const serial = ++opBackupRun;
        const id = (kind === 'Hourly' ? 'HR' : 'DA') + '-DEMO-' + String(serial).padStart(2,'0');
        const slot = kind === 'Hourly' ? String(((hour - 9) % 6 + 6) % 6).padStart(2,'0') : '';
        if (slot) {
          const oldIndex = OP_SNAPSHOTS.findIndex(row => row.kind === 'Hourly' && row.slot === slot);
          if (oldIndex > -1) OP_SNAPSHOTS.splice(oldIndex,1);
        }
        OP_SNAPSHOTS.unshift({id,kind,day:OP_SNAPSHOT_DAY,slot,time:String(hour).padStart(2,'0')+':00',manifest:true,sqlite:true,health:true});
        if (kind === 'Daily') {
          const archived = OP_SNAPSHOTS.filter(row => row.kind === kind && !row.outside).slice(7);
          for (const row of archived) OP_SNAPSHOTS.splice(OP_SNAPSHOTS.indexOf(row),1);
        }
        config.snapshot = id;
      }
      opEvent('备份控制台',kind + ' 试跑',config.snapshot,'模拟运行回执 · ' + data.hour + ':00',status);
      return kind + ' · ' + status;
    },'运行模拟');
}

function opBackupToggle(kind) {
  opRecoveryWrite('backup');
  const config = OP_BACKUP_CHANNELS[kind];
  config.paused = !config.paused;
  opEvent('备份控制台',config.paused ? '暂停调度' : '继续调度',kind,'调度安装标志保持独立');
  render();
}

function opBackupChannel(kind) {
  const config = OP_BACKUP_CHANNELS[kind];
  const tools = opCan('desktop') ? finButton(config.paused ? '继续' : '暂停',() => opBackupToggle(kind)) +
    finButton('试跑',() => opBackupForm(kind),'primary') : '';
  const schedule = kind === 'Hourly' ? '09:00 – 21:00 · 6 个循环位' : '调度 21:30 · 设置默认 23:30 · 保留 7 份';
  return '<article class="card op-channel"><div class="op-channel-top"><span class="op-channel-icon">' +
    ico(kind === 'Hourly' ? 'clock' : 'layers') + '</span><span>' + badge(config.paused ? '已暂停' : config.enabled ? '调度已安装 · 启用' : '未启用') +
    '</span></div><h2>' + kind + '</h2><p class="muted">' + schedule + '</p><div class="op-channel-line"><span>最近结果</span>' +
    badge(config.last) + '</div><div class="op-channel-line"><span>最近快照</span><a href="#system/backup/' +
    config.snapshot + '">' + config.snapshot + '</a></div><div class="head-actions">' + tools + '</div></article>';
}

function opSnapshotList() {
  const selected = state.opBackupDay || '全部日期';
  const dates = ['全部日期', ...new Set(OP_SNAPSHOTS.map(row => row.day))];
  const filter = finButton('筛选日期',() => finForm('按备份日期查找',inputField('备份日期','day',selected,{options:dates}),data => {
    state.opBackupDay = data.day;
  },'应用'));
  const rows = OP_SNAPSHOTS.filter(row => selected === '全部日期' || selected === row.day).map(row => [
    '<a href="#system/backup/' + row.id + '">' + row.id + '</a>',row.kind,esc(row.day+' '+row.time),
    row.slot ? '循环位 ' + row.slot : '归档快照',
    badge(row.outside || row.missing ? '目标异常' : row.manifest ? '存在' : 'Manifest 缺失'),
    link('查看快照','system/backup/' + row.id,'small'),
  ]);
  return finCard('快照日历 · ' + selected,finTable(['标识','类型','墨尔本时间','归档','清单','操作'],rows),filter);
}

function opRecoveryEvents(module) {
  const events = OP_EVENTS.filter(event => event.module === module);
  return finCard('操作历史',finTable(['时间','办理人','动作','对象','结果'],events.map(event => [
    esc(event.time),esc(event.actor),esc(event.action),esc(event.object),badge(event.status),
  ]),'暂无本次演示操作。'));
}

function opBackupDetail(id) {
  const back = link('返回备份控制台','system/backup');
  let snapshot;
  try {
    snapshot = opRestoreTarget(id);
  } catch (error) {
    return finHeader('快照不可用',error.message,back) + opRecoveryLock();
  }
  const preview = OP_PREVIEWS.get(id);
  const point = OP_BACKUP_POINTS.get(id);
  const actions = opCan('desktop') ? finButton('预览恢复影响',() => {
    opRecoveryWrite('backup');
    const live = opRestoreTarget(id);
    OP_PREVIEWS.set(id,opRestoreImpact(live));
    opEvent('备份控制台','预览恢复影响',id,'与保护点生成相互独立');
    render();
  },'primary') + (!point ? finButton('创建恢复前保护点',() => {
    opRecoveryWrite('backup');
    opRestoreTarget(id);
    const code = 'CBR-DEMO-' + String(OP_BACKUP_POINTS.size+1).padStart(2,'0');
    OP_BACKUP_POINTS.set(id,opEvent('备份控制台','创建恢复前保护点',code,'恢复目标 ' + id));
    render();
  }) : '') : '';
  return finHeader(snapshot.id + ' · 恢复预览',snapshot.kind + ' 快照 · ' + snapshot.day + ' ' + snapshot.time + ' 墨尔本',back) +
    opRecoveryMobileNotice('快照') +
    '<div class="op-columns">' + finCard('恢复目标与保护点',
      '<dl class="op-facts"><div><dt>目标快照</dt><dd>' + snapshot.id + '</dd></div><div><dt>保护点</dt><dd>' +
      esc(point?.object || '尚未创建') + '</dd></div><div><dt>操作者</dt><dd>' + esc(point?.actor || '—') + '</dd></div><div><dt>创建时间</dt><dd>' +
      esc(point?.time || '—') + '</dd></div></dl><p class="muted">目标有效时可独立预览影响。</p><div class="head-actions">' + actions + '</div>') +
    finCard('影响检查',preview ? opRecoveryCheckTable(preview) : '<p class="fin-empty">尚未生成恢复影响预览。</p>') + '</div>' +
    opRecoveryLock() + opRecoveryEvents('备份控制台');
}

function opBackupPage(id) {
  if (id) return opBackupDetail(id);
  return finHeader('备份与恢复','查看 Hourly 和 Daily 快照、完整性以及恢复前预览。') +
    opRecoveryMobileNotice('备份控制台') +
    '<div class="op-columns op-channels">' + opBackupChannel('Hourly') + opBackupChannel('Daily') + '</div>' +
    opSnapshotList() +
    '<details class="card op-advanced"><summary>高级 · 普通 ZIP 历史</summary>' +
      finTable(['历史文件','大小'],[['crm-demo-20261209.zip','23.4 MB'],['crm-demo-20261208.zip','23.3 MB']]) + '</details>' +
    opRecoveryEvents('备份控制台');
}

function opSafeAction(record, action) {
  opRecoveryWrite('safebox');
  if (action === '生成恢复计划') record.plan = true;
  if (action === '运行预检') record.check = opSafeChecks(record.fixture);
  if (action === '保存恢复前备份') {
    if (record.point) throw new Error('该变更已有当前演示保护点。');
    record.point = 'SAFE-BACKUP-' + record.id.slice(-2);
  }
  record.history.unshift(opEvent('SAFEBOX',action,record.id,
    record.point || record.risk,action === '运行预检' && record.fixture === 'blocked' ? '阻断' : '已完成'));
  render();
}

function opSafeHistory(record) {
  return finCard('记录与回执',finTable(['时间','办理人','动作','结果'],record.history.map(e => [
    esc(e.time),esc(e.actor),esc(e.action),badge(e.status),
  ]),'暂无本次演示回执。'));
}

function opSafeRecord(record) {
  const actions = opCan('desktop') ? [
    ['生成恢复计划',true],['运行预检',true],['保存恢复前备份',!record.point],
  ].filter(([,visible]) => visible).map(([label]) => finButton(label,() => opSafeAction(record,label),label==='运行预检'?'primary':'')).join('') : '';
  const plan = record.plan ? '<dl class="op-facts"><div><dt>当前 SHA</dt><dd>' + esc(record.current) +
    '</dd></div><div><dt>目标 SHA</dt><dd>' + esc(record.old) + '</dd></div><div><dt>影响范围</dt><dd>' + esc(record.scope) +
    '</dd></div><div><dt>数据库风险</dt><dd>' + esc(record.risk) + '</dd></div></dl>' : '<p class="fin-empty">尚未生成计划。</p>';
  return finHeader(record.title,record.id + ' · ' + record.name,link('返回 SAFEBOX','system/safebox')) +
    opRecoveryMobileNotice('SAFEBOX') +
    '<div class="op-columns">' +
    finCard('变更记录','<dl class="op-facts"><div><dt>来源</dt><dd>' + esc(record.source) + '</dd></div><div><dt>分支</dt><dd>' +
      esc(record.branch) + '</dd></div><div><dt>变更状态</dt><dd>' + badge(record.status) + '</dd></div><div><dt>保护点</dt><dd>' +
      esc(record.point || '尚未创建') + '</dd></div></dl><div class="head-actions">' + actions +
      (record.school && opCan('schools') && opSchoolProfile(record.school) ? link('查看关联学校','schools/list/'+record.school,'small') : '') + '</div>') +
    finCard('恢复计划',plan) + '</div>' +
    finCard('恢复前检查',record.check ? opRecoveryCheckTable(record.check) : '<p class="fin-empty">尚未运行预检。</p>') +
    opRecoveryLock() + opSafeHistory(record);
}

function opSystemPointCreate() {
  finForm('创建系统恢复点',
    inputField('任务名','title','',{required:true}) + inputField('原因','reason','',{required:true}) +
    inputField('风险和影响模块','risk','',{wide:true}) + inputField('预期修改文件','files','',{wide:true}),
    data => {
      opRecoveryWrite('safebox');
      if (!data.title.trim() || !data.reason.trim()) throw new Error('任务名和原因必填。');
      const id = 'SRP-DEMO-' + String(OP_SYSTEM_POINTS.length+4).padStart(2,'0');
      const record = {id,title:data.title.trim(),reason:data.reason.trim(),files:data.files.trim(),risk:data.risk.trim(),history:[]};
      record.history.push(opEvent('SAFEBOX','创建系统恢复点',id,record.reason));
      OP_SYSTEM_POINTS.unshift(record);
      location.hash = 'system/safebox/points/' + id;
      return '已记录虚构系统恢复点';
    },'创建恢复点');
}

function opSystemPoint(record) {
  const operations = opCan('desktop') ? finButton('V1 只读比较',() => {
    opRecoveryWrite('safebox');
    record.compared = true;
    render();
  }) + finButton('Locked Restore V2 预检',() => {
    opRecoveryWrite('safebox');
    record.dry = true;
    record.history.unshift(opEvent('SAFEBOX','V2 预检',record.id,'系统文件差异和锁定状态'));
    render();
  },'primary') + (!record.protection ? finButton('创建 V2 保护点',() => {
    opRecoveryWrite('safebox');
    record.protection = 'V2-' + record.id;
    record.history.unshift(opEvent('SAFEBOX','V2 保护点',record.id,record.protection));
    render();
  }) : '') : '';
  return finHeader(record.title,record.id + ' · ' + record.reason,link('系统恢复点','system/safebox/points')) +
    opRecoveryMobileNotice('系统恢复点') +
    finCard('系统文件清单','<dl class="op-facts"><div><dt>预期文件</dt><dd>' + esc(record.files || '未填写') +
      '</dd></div><div><dt>风险范围</dt><dd>' + esc(record.risk || '未填写') + '</dd></div><div><dt>保护点</dt><dd>' +
      esc(record.protection || '尚未创建') + '</dd></div></dl><div class="head-actions">' + operations + '</div>') +
    (record.compared ? finCard('V1 只读差异','<p>已查看目标清单及当前版本。只读比较未保存 V2 预检回执。</p>') : '') +
    (record.dry ? finCard('Locked Restore V2 预检',opRecoveryCheckTable(opSafeChecks('clean').filter(([title]) => title !== '核心业务检查'))) : '') +
    opRecoveryLock() + opSafeHistory(record);
}

function opCreateSafeRecord() {
  finForm('登记 SAFEBOX 变更',
    inputField('功能名称','title','',{required:true}) + inputField('SAFEBOX 名称','name','',{required:true}) +
    inputField('分支','branch','') + inputField('目标 SHA','old','') +
    inputField('变更范围','scope','',{wide:true}) + inputField('数据库风险','risk','',{wide:true}), data => {
      opRecoveryWrite('safebox');
      if (!data.title.trim() || !data.name.trim()) throw new Error('请填写功能名称及 SAFEBOX 名称。');
      const id = 'SB-DEMO-' + String(OP_SAFEBOX.length + 4).padStart(2,'0');
      const record = {id,title:data.title.trim(),name:data.name.trim(),source:'手工登记',status:'进行中',
        branch:data.branch.trim() || '—',old:data.old.trim() || '未填',current:'9d41b02',
        scope:data.scope.trim() || '未填',risk:data.risk.trim() || '待核对',fixture:'blocked',history:[]};
      record.history.push(opEvent('SAFEBOX','登记变更',id,record.title));
      OP_SAFEBOX.unshift(record);
      location.hash = 'system/safebox/' + id;
      return '变更记录已登记';
    },'登记变更');
}

function opSafeRecords() {
  const query = state.opSafeFilter || '';
  const filter = finButton('查找变更',() => finForm('查找 SAFEBOX 变更',
    inputField('名称、编号或登记来源','query',query),data => { state.opSafeFilter = data.query.trim(); },'应用'));
  const rows = OP_SAFEBOX.filter(row => [row.id,row.title,row.name,row.source].some(value => value.toLowerCase().includes(query.toLowerCase())));
  return finCard('变更记录',finTable(['编号','变更','来源','状态','操作'],rows.map(row => [
    row.id,esc(row.title),esc(row.source),badge(row.status),link('打开变更','system/safebox/'+row.id,'small'),
  ])),filter);
}

function opSafePage(id, detail) {
  const back = link('返回 SAFEBOX','system/safebox');
  if (id === 'points') {
    if (detail) {
      const record = OP_SYSTEM_POINTS.find(row => row.id === detail);
      return record ? opSystemPoint(record) : finHeader('系统恢复点不可用','请从列表选择有效记录。',back);
    }
    return finHeader('系统恢复点','查看系统文件版本、V1 只读比较与 Locked Restore V2 预检。',back) +
      opRecoveryMobileNotice('系统恢复点') + finCard('系统恢复点',finTable(['标识','任务','原因','操作'],
        OP_SYSTEM_POINTS.map(row => [row.id,esc(row.title),esc(row.reason),link('打开恢复点','system/safebox/points/'+row.id,'small')])),
      opCan('desktop') ? finButton('创建系统恢复点',opSystemPointCreate,'primary') : '');
  }
  if (id === 'calendar') {
    const hourly = OP_SNAPSHOTS.filter(snapshot => snapshot.kind === 'Hourly' && !snapshot.missing && !snapshot.outside);
    const rows = hourly.map(row => [row.day,row.time,row.id,'循环位 ' + row.slot,
      opCan('backup') ? link('打开快照','system/backup/'+row.id,'small') : '快照详情需要备份模块']);
    return finHeader('小时恢复点日历','2026 年 12 月 · 墨尔本时间',back) +
      finCard('Hourly · 恢复点',finTable(['日期','时刻','快照','位置','详情'],rows));
  }
  if (id) {
    const record = OP_SAFEBOX.find(row => row.id === id);
    return record ? opSafeRecord(record) : finHeader('SAFEBOX 记录不存在','请查找有效的变更记录。',back);
  }
  return finHeader('SAFEBOX','查看变更范围、恢复计划、预检和保护备份回执。',
    link('小时恢复点日历','system/safebox/calendar') + link('系统恢复点','system/safebox/points') +
    (opCan('desktop') ? finButton('登记变更',opCreateSafeRecord,'primary') : '')) +
    opRecoveryMobileNotice('SAFEBOX') + opSafeRecords();
}

function opRecoveryPage(tab,id,detail) {
  return tab === 'backup' ? opBackupPage(id) : opSafePage(id,detail);
}
