'use strict';

const OP_ACCOUNT_MODULES = {
  schools: '学校资料库', updates: '数据更新中心', academic: '学校学业成绩',
  content: '内容运营', reach: 'Agent Reach', files: '文件管理', 'user-management': '用户管理',
  audit: '操作日志', settings: '系统设置', backup: '备份与恢复', safebox: 'SAFEBOX',
  students: '学生档案', reminders:'提醒中心', 'school-plans':'学校方案', applications: '申请材料', offer: 'Offer',
  coe: 'CoE / OSHC', payments: '付款和接机住宿', visa:'签证',
  'student-cases':'转学案件', 'progression-cases':'升学案件', 'higher-education':'高等教育',
  revenue:'收入与佣金', contracts:'合同管理中心', 'student-contracts':'学生合同', templates:'模板管理',
};
const OP_ADMISSION_PRESET = ['students','school-plans','applications','offer','coe','visa',
  'student-cases','progression-cases','higher-education'];
const OP_ACCOUNT_PRESETS = {
  管理员: Object.keys(OP_ACCOUNT_MODULES),
  经理: [...OP_ADMISSION_PRESET,'reminders','schools','updates','academic','files','audit','settings','payments',
    'contracts','student-contracts','templates'],
  顾问: [...OP_ADMISSION_PRESET,'reminders','schools','files'],
  签证专员: ['students','reminders','schools','files','applications','coe','visa'],
  财务: ['students','reminders','payments','revenue'],
  内容人员: ['content', 'reach', 'files'],
  只读: [...OP_ADMISSION_PRESET,'schools'],
};
const OP_ACCOUNT_MODULE_ALIASES = {
  school_library:'schools', data_update_centre:'updates', content_center:'content', agent_reach:'reach',
  file_manager:'files', user_management:'user-management', audit_logs:'audit', system_settings:'settings',
  backup_restore:'backup', safebox_centre:'safebox', coe_oshc:'coe', school_plan_reports:'school-plans',
  higher_education:'higher-education', student_cases:'student-cases', progression_cases:'progression-cases',
  revenue_commission:'revenue', contract_management_center:'contracts', student_contracts:'student-contracts',
  template_management:'templates',
};

function opNewAccount(id, username, name, role) {
  return {
    id, username, name, role, modules: [...OP_ACCOUNT_PRESETS[role]], active: true, deleted: false,
    email: username + '@example.test', sessionVersion: 1, lastLogin: '', temporaryPassword: false,
    contentAllowed: ['管理员','内容人员'].includes(role), passwordDigest: '',
  };
}

const opAccounts = [
  opNewAccount('OP-001', 'admin.demo', '演示管理员', '管理员'),
  opNewAccount('OP-002', 'manager.demo', '演示经理', '经理'),
  opNewAccount('OP-003', 'consultant.demo', '陈顾问', '顾问'),
  opNewAccount('OP-004', 'visa.demo', '李签证', '签证专员'),
  opNewAccount('OP-005', 'finance.demo', '财务同事', '财务'),
  opNewAccount('OP-006', 'content.demo', '内容同事', '内容人员'),
  opNewAccount('OP-007', 'reader.demo', '只读访客', '只读'),
];
let opAccountSequence = opAccounts.length;

function opAccountForRole(role = state.role) {
  return opAccounts.find((row) => row.role === role && /^OP-00[1-7]$/.test(row.id)) || null;
}

function opActor(role = state.role) {
  const row = state.opAccountId ? opAccounts.find((account) => account.id === state.opAccountId) : opAccountForRole(role);
  return row?.active && !row.deleted ? row : null;
}

function opHasModule(key, actor = opActor()) {
  if (!actor) return false;
  const module = OP_ACCOUNT_MODULE_ALIASES[key] || key;
  if (actor.role === '管理员') return true;
  if (['admin','user-management','settings','backup'].includes(module)) return false;
  if (module === 'academic') return actor.role === '经理' && actor.modules.includes('academic') && actor.modules.includes('updates');
  if (['contracts','student-contracts'].includes(module)) return actor.role === '经理' && actor.modules.includes(module);
  if (module === 'template-edit') return actor.role === '经理' && actor.modules.includes('templates');
  if (module === 'school-edit') return actor.role === '经理' && actor.modules.includes('schools');
  if (['file-download','file-upload','file-mark'].includes(module)) return actor.role === '经理' && actor.modules.includes('files');
  return actor.modules.includes(module);
}

const opText = (value) => String(value ?? '').trim();
const opSelected = (value) => value === 'yes' || value === '1' || value === true;
const opDate = () => new Date().toISOString();

function opRequire(capability) {
  if (!opCan(capability)) throw new Error('当前演示账号没有执行此操作的权限。');
}

function opAccountRecord(id) {
  const target = opAccounts.find((row) => row.id === id && !row.deleted);
  if (!target) throw new Error('账号不存在，或已经删除。');
  return target;
}

async function opPasswordDigest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2,'0')).join('');
}

function opModuleSelection(modules) {
  return Array.from(new Set(modules.map(key=>OP_ACCOUNT_MODULE_ALIASES[key] || key)))
    .filter(key=>Object.hasOwn(OP_ACCOUNT_MODULES,key));
}

async function opSaveAccount(id, input, modules = []) {
  opRequire('user-management');
  const target = id ? opAccountRecord(id) : null;
  const username = opText(input.username).toLowerCase(), name = opText(input.name);
  if (!username || !name) throw new Error('用户名和姓名必须填写。');
  if (opAccounts.some((row) => row.id !== id && row.username === username)) throw new Error('这个用户名已被使用。');
  const email = opText(input.email);
  if (target) {
    const active = target.id === opActor().id || opSelected(input.active);
    const changes = {username,name,email,active};
    if (!Object.entries(changes).some(([key,value])=>target[key]!==value)) return target;
    Object.assign(target,changes);
    if (!active) target.sessionVersion += 1;
    opEvent('user_management','user_updated',id,'账号资料已保存');
    return target;
  }
  if (!Object.hasOwn(OP_ACCOUNT_PRESETS,input.role)) throw new Error('请选择有效角色。');
  if (String(input.password || '').length < 10) throw new Error('临时密码至少 10 个字符。');
  const passwordDigest = await opPasswordDigest(input.password);
  opRequire('user-management');
  if (opAccounts.some((row) => row.username === username)) throw new Error('这个用户名已被使用。');
  const created = opNewAccount('OP-' + String(++opAccountSequence).padStart(3,'0'),username,name,input.role);
  Object.assign(created,{email,active:opSelected(input.active),modules:opModuleSelection(modules),temporaryPassword:true,passwordDigest,contentAllowed:false});
  opAccounts.push(created);
  opEvent('user_management','user_created',created.id,'账号已建立并登记临时密码状态');
  opEvent('user_management','user_permissions_changed',created.id,created.modules.join('、'));
  return created;
}

function opSavePermissions(id,input,modules) {
  opRequire('user-management');
  const target = opAccountRecord(id);
  if (opActor().id === id) throw new Error('不能修改当前账号的角色和模块权限。');
  if (!Object.hasOwn(OP_ACCOUNT_PRESETS,input.role)) throw new Error('请选择有效角色。');
  const oldRole = target.role, oldModules = target.modules;
  Object.assign(target,{role:input.role,active:opSelected(input.active),modules:opModuleSelection(modules)});
  if (oldModules.toSorted().join() !== target.modules.toSorted().join()) {
    opEvent('user_management','user_permissions_changed',id,target.modules.map((key)=>OP_ACCOUNT_MODULES[key]).join('、'));
  }
  if (oldRole !== target.role) opEvent('user_management','user_role_changed',id,oldRole + ' → ' + target.role);
  return target;
}

function opSetModuleGrant(id,key,enabled) {
  opRequire('user-management');
  const target = opAccountRecord(id);
  const module = OP_ACCOUNT_MODULE_ALIASES[key] || key;
  if (!Object.hasOwn(OP_ACCOUNT_MODULES,module)) throw new Error('无效的模块权限。');
  const selected = new Set(target.modules);
  if (enabled) selected.add(module);
  else selected.delete(module);
  return opSavePermissions(id,target,[...selected]);
}

function opToggleAccount(id) {
  opRequire('user-management');
  const target = opAccountRecord(id);
  if (opActor().id === id) throw new Error('当前登录账号不能停用自己。');
  target.active = !target.active;
  if (!target.active) target.sessionVersion += 1;
  opEvent('user_management',target.active?'user_enabled':'user_disabled',id,target.active?'已启用':'已停用并结束会话');
}

async function opResetAccount(id,password) {
  opRequire('user-management');
  const target = opAccountRecord(id);
  if (String(password || '').length < 10) throw new Error('新密码至少 10 个字符。');
  const digest = await opPasswordDigest(password);
  opRequire('user-management');
  if (target.deleted) throw new Error('账号已经删除。');
  target.passwordDigest = digest;
  target.temporaryPassword = true;
  if (id !== opActor().id) target.sessionVersion += 1;
  opEvent('user_management','password_reset_by_admin',id,'登记临时密码状态');
}

function opDeleteAccount(id,confirm) {
  opRequire('user-management');
  const target = opAccountRecord(id);
  if (opActor().id === id) throw new Error('当前登录账号不能删除自己。');
  if (opText(confirm) !== 'DELETE') throw new Error('请先输入 DELETE 确认。');
  const previous = target.username;
  Object.assign(target,{username:'deleted_' + id + '_' + previous,active:false,deleted:true,modules:[],deletedAt:opDate()});
  target.sessionVersion += 1;
  opEvent('user_management','user_deleted',id,previous + ' 已停用，操作历史保留');
}

function opAccountPassword() {
  if (!opActor()) return denied();
  return finHeader('修改密码','修改当前演示账号的密码。') + finCard('当前账号',
    '<p>' + esc(opActor().username) + '</p>',finButton('修改密码',()=>finForm('修改密码',
      ['当前密码','新密码','再次输入新密码'].map((label,i) => inputField(label,['current','password','confirm'][i],'',{type:'password',required:true})).join(''),
      async (data)=>{
        const row=opActor();
        if (!row) throw new Error('当前会话已失效。');
        const expected = row.passwordDigest || await opPasswordDigest('demo-password-2026');
        if ((await opPasswordDigest(data.current)) !== expected) {
          opEvent('auth','password_change_failed',row.id,'当前演示密码不匹配','failed');
          throw new Error('当前密码不正确。');
        }
        if (String(data.password || '').length < 10) throw new Error('新密码至少 10 个字符。');
        if (data.password !== data.confirm) throw new Error('两次输入的新密码不一致。');
        const digest = await opPasswordDigest(data.password);
        if (opActor() !== row) throw new Error('当前会话已变化。');
        row.passwordDigest=digest;
        row.temporaryPassword=false;
        opEvent('auth','password_changed',row.id,'密码已更新，清除改密标记');
        return '密码已更新';
      }), 'primary'));
}

function opAccountFields(row,create) {
  return inputField('姓名','name',row?.name || '',{required:true}) + inputField('用户名','username',row?.username || '',{required:true})
    + inputField('电子邮件','email',row?.email || '',{type:'email'})
    + '<label>状态' + stuSelect('active',row?.active === false?'no':'yes',[['yes','启用'],['no','停用']]) + '</label>'
    + (create ? inputField('临时密码','password','',{type:'password',required:true}) : '');
}

function opPermissionFields(row) {
  const selected = row?.modules || OP_ACCOUNT_PRESETS.顾问;
  return '<label>角色' + stuSelect('role',row?.role || '顾问',Object.keys(OP_ACCOUNT_PRESETS).map((role)=>[role,role])) + '</label>'
    + (row ? '<label>状态' + stuSelect('active',row.active?'yes':'no',[['yes','启用'],['no','停用']]) + '</label>' : '')
    + '<fieldset class="wide" data-op-permissions><legend>模块访问</legend><div class="head-actions">'
    + finButton('套用角色预设', (button)=>{
      const form = button.closest('form');
      for (const input of form.querySelectorAll('[name=modules]')) input.checked = OP_ACCOUNT_PRESETS[form.elements.role.value].includes(input.value);
    }, 'small') + finButton('取消全部授予',(button)=>{
      for (const input of button.closest('form').querySelectorAll('[name=modules]')) input.checked=false;
    },'small') + '</div>'
    + Object.entries(OP_ACCOUNT_MODULES).map(([key,label]) => '<label class="stu-option"><input type="checkbox" name="modules" value="' + key
      + '"' + (selected.includes(key) ? ' checked' : '') + '> ' + esc(label) + '</label>').join('') + '</fieldset>';
}

function opEventActorId(row) {
  return row.actorId || row.userId || row.actor_id || opAccountForRole(row.actor || row.who)?.id || '';
}

function opAuditRows(filters = {}, fileScope = '') {
  const actor = opActor();
  if (!actor || (!fileScope && !opCan('audit'))) return [];
  const rows = OP_EVENTS.filter((row) => {
    if (fileScope) return row.object === fileScope || row.fileId === fileScope;
    if (actor.role !== '管理员' && opEventActorId(row) !== actor.id) return false;
    const searchable = { actor:opEventActorId(row), module:row.module, action:row.action, status:row.status || 'success',
      object:row.object, ip:row.ip, student:row.studentId || row.student || row.detail, contract:row.contractId || row.detail };
    const time = String(row.at || row.date || row.time || '');
    return Object.entries(searchable).every(([key,value]) => !filters[key]
      || String(value || '').toLowerCase().includes(String(filters[key]).toLowerCase()))
      && (!filters.from || time.slice(0,10) >= filters.from) && (!filters.to || time.slice(0,10) <= filters.to);
  });
  return rows.slice(0,fileScope ? 20 : 500);
}

function opEventTable(rows) {
  return finTable(['时间','操作人','模块','动作','对象','结果','状态'],rows.map((event) => {
    const actor = opAccounts.find((row)=>row.id===opEventActorId(event));
    return [esc(event.time || event.date || event.at || ''),esc(actor?.name || event.actor || event.who || '系统'),
      esc(event.module),esc(event.action),esc(event.object),esc(event.detail),badge(event.status || 'success')];
  }));
}

function opAuditPage() {
  const filters = state.opAuditFilter ||= {};
  const labels = { actor:'账号编号',module:'模块',action:'动作',object:'对象',ip:'IP',status:'状态',
    student:'学生号',contract:'合同号',from:'开始日期',to:'结束日期' };
  const edit = finButton('筛选日志',()=>finForm('筛选操作日志',
    Object.entries(labels).map(([key,label])=>inputField(label,key,filters[key]||'',{type:['from','to'].includes(key)?'date':'text'})).join(''),
    (data)=>{state.opAuditFilter=Object.fromEntries(Object.keys(labels).map((key)=>[key,opText(data[key])]));},'应用筛选'),'secondary');
  const clear = Object.values(filters).some(Boolean)?finButton('清除筛选',()=>{delete state.opAuditFilter;render();},'ghost'):'';
  return finHeader('操作日志',opActor().role==='管理员'?'跨模块操作及结果。':'当前账号的操作记录。')
    + finCard('日志记录',opEventTable(opAuditRows(filters)),edit+clear);
}

function opUsersPage(id,sub) {
  const desktop=opCan('desktop');
  if (id) {
    const row=opAccounts.find((account)=>account.id===id && !account.deleted);
    if (!row) return finHeader('账号不存在','',link('返回用户列表','system/users'));
    const isSelf=opActor().id===id;
    const edit=desktop ? finButton('保存基本资料',()=>finForm('编辑基本资料',opAccountFields(row,false),(data)=>opSaveAccount(id,data)),'secondary'):'';
    const permissions=desktop && !isSelf ? finButton('编辑角色与权限',()=>finForm('编辑角色与权限',opPermissionFields(row),
      (data,form)=>opSavePermissions(id,data,new FormData(form).getAll('modules'))),'secondary'):'';
    const history=OP_EVENTS.filter((event)=>opEventActorId(event)===id);
    const logins=history.filter((event)=>event.module==='auth');
    return finHeader(row.name,row.username+' · '+row.role,link('返回用户列表','system/users','secondary'))
      + finCard('基本信息',finTable(['项目','记录'],[
        ['角色',esc(row.role)],['电子邮件',esc(row.email||'—')],['账号状态',badge(row.active?'启用':'停用')],
        ['会话版本',esc(row.sessionVersion)],['临时密码标记',badge(row.temporaryPassword?'待改密':'已清除')],
        ['最近登录',esc(row.lastLogin||'从未')],
      ]),edit) + finCard('模块权限','<p>'+esc(row.modules.map((key)=>OP_ACCOUNT_MODULES[key]).join('、')||'未授权')+'</p>'
        + (isSelf ? '<p>当前账号的模块权限在此处锁定。</p>' : ''),permissions)
      + finCard('登录记录',opEventTable(logins.slice(0,100))) + finCard('账号操作记录',opEventTable(history.slice(0,200)))
      + finCard('账号变更记录',opEventTable(OP_EVENTS.filter((event)=>event.module==='user_management'&&event.object===id).slice(0,200)));
  }
  const create=desktop?finButton('新建用户',()=>finForm('新建用户',opAccountFields(null,true)+opPermissionFields(),
    async (data,form)=>{const row=await opSaveAccount('',data,new FormData(form).getAll('modules'));location.hash='system/users/'+row.id;},'创建用户'),'primary'):'';
  const rows=opAccounts.filter((row)=>!row.deleted).map((row)=>{
    const current=opActor().id===row.id;
    const controls=link('查看详情','system/users/'+row.id,'small');
    if (!desktop) return [esc(row.name),esc(row.username),esc(row.role),badge(row.active?'启用':'停用'),controls];
    const switchAccount=row.active && !current
      ? finButton('使用此账号预览',()=>{
        row.lastLogin=opDate();
        state.opAccountId=row.id;
        state.role=row.role;
        opEvent('auth','login_success',row.id,'已切换演示账号');
        location.hash='dashboard';
        render();
      },'small'):'';
    const toggle=!current?finButton(row.active?'停用':'启用',()=>finForm(row.active?'停用账号':'启用账号',
      '<p>'+esc(row.username)+'</p>',()=>opToggleAccount(row.id),'确认'),'small'):'';
    const reset=finButton('重置密码',()=>finForm('重置临时密码',inputField('新密码','password','',{type:'password',required:true}),
      (data)=>opResetAccount(row.id,data.password)),'small');
    const remove=!current?finButton('删除用户',()=>finForm('删除用户',inputField('输入 DELETE','confirm','',{required:true}),
      (data)=>opDeleteAccount(row.id,data.confirm),'确认删除'),'danger'):'';
    return [esc(row.name),esc(row.username),esc(row.role),badge(row.active?'启用':'停用'),controls+switchAccount+toggle+reset+remove];
  });
  return finHeader('用户与权限','账号状态、角色授权与会话分别核对。')
    + finCard('用户列表',finTable(['姓名','用户名','角色','状态','操作'],rows)
      + (!desktop?'<p>在桌面界面调整权限、密码重置或账号状态。</p>':''),create);
}

const OP_FILE_FOLDERS = ['Applications','Offer','COE + OSHC','VISA','Homestay + Airport Pickup','Forms','Payments','Others'];
const OP_FILE_UPLOAD = { Applications:'applications', Offer:'offer', 'COE + OSHC':'coe', Payments:'payments','Homestay + Airport Pickup':'payments' };
const OP_FILE_STANDARD_TYPES = {
  Offer:[['Offer','正式 Offer'],['SignedOffer','已签 Offer'],['OfferAcceptance','签回文件']],
  'COE + OSHC':[['COE','CoE'],['COE_CAAW','CoE + CAAW'],['OSHC','OSHC'],['CAAW','CAAW'],['LetterOfConfirmation','Letter of Confirmation']],
  Payments:[['PaymentProof','付款凭证'],['PaymentReceipt','付款收据']],
  'Homestay + Airport Pickup':[['Homestay','住宿'],['AirportPickup','接机']],
};
const OP_FILE_MARK_LABELS = {
  PendingDelete:'待删除',PendingMove:'待移动',PendingRename:'待重命名',Cancelled:'已取消',Processed:'已处理',
};
const OP_FILE_MARKERS = [];
const OP_FILE_REVIEWS = [];
let opFileSequence = 0;
const OP_ADMISSION_REVIEW_FOLDERS = new Set(['Offer','COE + OSHC','Payments']);

function opFileFolder(doc) {
  if (OP_FILE_FOLDERS.includes(doc.folder)) return doc.folder;
  if (['SignedContract','ContractSignatureConfirmationPage','FinalSignedStudyAbroadContract'].includes(doc.type)) return 'Forms';
  return 'Applications';
}

function opFileRows() {
  return DEMO.students.flatMap((student) => {
    const detail=stuDetail(student.id);
    if (!detail) return [];
    const documents = detail.documents.map((doc) => ({
      student,detail,doc,folder:opFileFolder(doc),
      path:'CRM-DEMO/'+student.id+'/'+opFileFolder(doc)+'/'+doc.name,
    }));
    if (typeof finCan !== 'function' || !finCan('contract')) return documents;
    for (const contract of detail.contracts || []) {
      for (const [kind,name,date] of [
        ['草稿',contract.file_name,contract.created_at],
        ['签署版',contract.signedFile,contract.signed_at],
        ['确认页',contract.confirmationDocument,contract.signed_at],
        ['最终版',contract.finalDocument,contract.fullyExecutedAt],
      ]) {
        if (!name) continue;
        const original=contract.documents?.find((entry)=>entry.name===name)?.file;
        documents.push({student,detail,folder:'Forms',sourceContract:contract.id,path:'CRM-DEMO/'+student.id+'/Forms/'+name,
          doc:{id:'FORM-'+contract.id+'-'+kind,name,cycleId:contract.cycleId,version:contract.version,uploaded_at:date,
            type:kind,active:!['Deleted','Voided'].includes(contract.status),original}});
      }
    }
    return documents;
  });
}

function opFileEntry(id) {
  return opFileRows().find(({doc})=>doc.id===id);
}

function opLatestMarker(id) {
  return OP_FILE_MARKERS.find((row)=>row.fileId===id);
}

function opAddMarker(id,type,data={}) {
  opRequire('file-mark');
  const entry=opFileEntry(id);
  if (!entry) throw new Error('文件不存在。');
  if (!['PendingDelete','PendingMove','PendingRename'].includes(type)) throw new Error('未知文件标记类型。');
  const suggestion=opText(data.suggestion);
  if (type!=='PendingDelete' && !suggestion) throw new Error('请填写建议目录或文件名。');
  const marker={id:'MARK-'+(++opFileSequence),fileId:id,type,status:'Active',suggestion,reason:opText(data.reason),
    notes:opText(data.notes),actor:opActor().name,time:opDate()};
  OP_FILE_MARKERS.unshift(marker);
  opEvent('file_manager','file_marked_'+type,id,OP_FILE_MARK_LABELS[type]+' '+marker.suggestion+' '+entry.path);
  return marker;
}

function opSetMarkerStatus(id,status,note='') {
  opRequire('file-mark');
  const marker=OP_FILE_MARKERS.find((row)=>row.id===id);
  if (!marker) throw new Error('没有找到该标记。');
  if (marker.status!=='Active') throw new Error('该标记已经处理过。');
  if (!['Cancelled','Processed'].includes(status)) throw new Error('未知处理结果。');
  Object.assign(marker,{status,processedBy:opActor().name,processedAt:opDate(),resultNote:opText(note)});
  opEvent('file_manager',status==='Cancelled'?'file_marker_cancelled':'file_marker_marked_processed',marker.fileId,
    marker.id+' '+OP_FILE_MARK_LABELS[status]+' '+marker.resultNote);
}

async function opStageFiles(studentId,folder,files,requestedCycle='') {
  opRequire('file-upload');
  if (!Object.hasOwn(OP_FILE_UPLOAD,folder)) throw new Error('请从此类别的学生业务页面上传。');
  const student=studentById(studentId);
  const detail=student&&stuDetail(student.id);
  if (!detail) throw new Error('该学生文件夹尚未关联 CRM 学生。');
  if (!files.length) throw new Error('请选择文件。');
  const cycles=stuCycles(student,detail);
  const cycle=requestedCycle?cycles.find(row=>String(row.id)===String(requestedCycle)):cycles.at(-1);
  if (requestedCycle && !cycle) throw new Error('所选轮次不属于该学生。');
  const cycleId=cycle?.id;
  if (cycle?.status!=='active' && (requestedCycle || OP_ADMISSION_REVIEW_FOLDERS.has(folder))) {
    throw new Error('所选申请轮次不可继续办理上传审核。');
  }
  const ctx=OP_ADMISSION_REVIEW_FOLDERS.has(folder) && cycle && aaieAdmissionContext(studentId,String(cycleId));
  if (OP_ADMISSION_REVIEW_FOLDERS.has(folder) && (!ctx || !ctx.live)) throw new Error('本批文件需要本学生的当前活动申请轮次。');
  const final=ctx && aaieAdmissionFinal(ctx.record);
  const target=ctx?{acceptanceId:final?.id??null,offerId:final?.offerId??null,branchId:final?.branchId??null}:null;
  const filesToReview=[];
  for (const file of files) {
    if (folder==='Applications' && /\.zip$/i.test(file.name)) {
      try {
        filesToReview.push(...await aaiePrepareApplicationFiles([file]));
      } catch (error) {
        if (error.message!=='请选择文件。') throw error;
      }
    } else {
      filesToReview.push({name:file.name,size:file.size,original:file});
    }
  }
  if (!filesToReview.length) throw new Error('请选择文件。');
  opRequire('file-upload');
  const session={id:'UP-'+(++opFileSequence),studentId,folder,cycleId,target,status:'NeedsReview',actor:opActor().name,time:opDate(),
    items:filesToReview.map((file,index)=>({...file,id:index+1,status:'NeedsReview'}))};
  OP_FILE_REVIEWS.unshift(session);
  opEvent('file_manager','file_uploaded',session.id,studentId+' · '+folder+' · '+session.items.length+' 份待核对');
  return session;
}

function opReviewAdmissionContext(session) {
  const ctx=aaieAdmissionContext(session.studentId,String(session.cycleId));
  if (!ctx?.live) throw new Error('本批文件所属申请轮次已结束。可取消后从有效申请重新上传。');
  if (session.folder==='Offer') return ctx;
  const final=aaieAdmissionFinal(ctx.record);
  const target=session.target;
  if (!target || target.acceptanceId!==(final?.id??null) || target.offerId!==(final?.offerId??null)
    || target.branchId!==(final?.branchId??null)) throw new Error('最终录取已变化。请核对原批次，取消后按当前录取重新上传。');
  return ctx;
}

function opReviewFileFields(selected,item) {
  const suffix='_'+item.id;
  return { ...Object.fromEntries(Object.entries(selected).filter(([key])=>key.endsWith(suffix))
    .map(([key,value])=>[key.slice(0,-suffix.length),value])),file:item.name };
}

function opSettleFileReview(id,selected,forceCancel=false) {
  opRequire('files');
  const session=OP_FILE_REVIEWS.find((row)=>row.id===id);
  if (!session) throw new Error('上传审核批次不存在。');
  opRequire(OP_FILE_UPLOAD[session.folder]);
  const student=studentById(session.studentId);
  const detail=student&&stuDetail(student.id);
  if (!detail) throw new Error('学生文件夹已经失效。');
  if (session.status!=='NeedsReview') throw new Error('此批次已处理。');
  const types = session.folder==='Applications' ? STU_MATERIALS : OP_FILE_STANDARD_TYPES[session.folder];
  const queued=session.items.filter((row)=>row.status==='NeedsReview');
  const decisions=queued.map((item)=>({item,result:forceCancel?'discard':selected['result_'+item.id],type:selected['type_'+item.id]}))
    .filter(({result})=>result==='confirm'||result==='discard');
  if (!decisions.length) throw new Error('请选择至少一份文件确认归档或移除。');
  if (decisions.some(({result,type})=>result==='confirm'&&!types.some(([value])=>value===type))) {
    throw new Error('文件类型不属于当前业务目录。');
  }
  const confirming=decisions.filter(({result})=>result==='confirm');
  const cycle=stuCycles(student,detail).find(row=>String(row.id)===String(session.cycleId));
  if (confirming.length && (!cycle || cycle.reason || cycle.replacedBy || cycle.takeoverCaseId)) {
    throw new Error('本批文件原属轮次已终止或替换，可取消后重新上传。');
  }
  const ctx=confirming.length && OP_ADMISSION_REVIEW_FOLDERS.has(session.folder) ? opReviewAdmissionContext(session) : null;
  if (ctx) {
    if (ctx.cycle.type==='transfer' && (['Offer','Payments'].includes(session.folder)
      || confirming.some(({type})=>['COE','COE_CAAW'].includes(type)))) {
      throw new Error('文件管理暂存批次不含精确转学分支，请从本轮转学办理页选择分支后提交。');
    }
    // Review each chosen file before writing any facts. The next file sees earlier staged facts from the same batch.
    const draft={...ctx,record:structuredClone(ctx.record)};
    for (const {item,type} of confirming) {
      aaieAdmissionReviewFile(draft,session.folder,type,opReviewFileFields(selected,item));
    }
  }
  for (const {item,result,type} of decisions) {
    if (result==='discard') {
      item.status='Cancelled';
      opEvent('upload_review','upload_review_cancelled',session.id,item.name+' · '+student.id);
      continue;
    }
    const business=ctx && aaieAdmissionReviewFile(ctx,session.folder,type,opReviewFileFields(selected,item));
    const recorded=business?.row;
    const final=ctx && aaieAdmissionFinal(ctx.record);
    const offerId=session.folder==='Offer'?recorded?.id:recorded?.finalId===final?.id?final?.offerId:undefined;
    const scope=recorded ? [type,recorded.branchId||'',recorded.schoolId||'',recorded.applicationId||'',recorded.finalId||''].join('/') : '';
    const before=detail.documents.filter((doc)=>doc.name===item.name&&opFileFolder(doc)===session.folder
      && String(doc.cycleId||'1')===String(session.cycleId) && (doc.reviewScope||'')===scope
      && (doc.archiveMember||'')===(item.archiveMember||''));
    const active=before.find((doc)=>doc.active!==false);
    if (active) active.active=false;
    const document={id:'OP-DOC-'+(++opFileSequence),type,folder:session.folder,cycleId:session.cycleId,
      name:item.name,size:item.size,version:'v'+(before.length+1),uploaded_at:opDate().slice(0,10),
      status:'已确认',active:true,uploadedBy:opActor().name,original:item.original,archiveMember:item.archiveMember,
      ...(recorded ? {businessRecordId:recorded.id,reviewScope:scope,businessTab:business.tab,
        offerId,acceptanceId:recorded.finalId,branchId:recorded.branchId,uploadReviewId:session.id} : {})};
    if (recorded) {
      recorded.documentId=document.id;
      recorded.uploadReviewId=session.id;
      if (offerId!=null) recorded.offerId=offerId;
      item.businessRecordId=recorded.id;
      item.businessTab=business.tab;
      const module=OP_FILE_UPLOAD[session.folder];
      aaieAdmissionEvent(ctx,business.title,opActor().name,module);
      opEvent(module,'upload_review_business_confirmed',student.id,business.title+' · 业务记录 #'+recorded.id);
    }
    detail.documents.unshift(document);
    item.status='Confirmed';
    item.documentId=document.id;
    stuCycleHistory(detail,'材料入档',active?.version||'',item.name);
    opEvent('file_manager','document_archived',document.id,[student.id,item.name,'轮次 '+session.cycleId,
      recorded?'业务记录 #'+recorded.id:'',offerId?'Offer #'+offerId:''].filter(Boolean).join(' · '));
  }
  if (!session.items.some((item)=>item.status==='NeedsReview')) {
    session.status=session.items.some((item)=>item.status==='Confirmed')?'Confirmed':'Cancelled';
  }
}

const opFileNav=()=>[
  link('学生文件','files/list','secondary'),link('上传待审核','files/review','secondary'),link('文件变更标记','files/markers','secondary'),
].join('');

function opFilePage(tab,id) {
  if (!opCan('files')) return denied();
  if (tab==='review') return opFileReviewPage(id);
  if (id && tab!=='markers') return opFileDetail(id);
  if (tab==='markers') {
    const history=OP_FILE_MARKERS.map((marker)=>[
      link(opFileEntry(marker.fileId)?.doc.name || marker.fileId,'files/list/'+encodeURIComponent(marker.fileId),'small'),
      esc(OP_FILE_MARK_LABELS[marker.type]),badge(OP_FILE_MARK_LABELS[marker.status]||'待处理'),esc(marker.suggestion||'—'),
      esc(marker.actor),esc(marker.processedBy||'—'),esc(marker.resultNote||marker.reason||'—'),
    ]);
    return finHeader('文件变更标记','查看待办、处理结果和原附件。',opFileNav())
      + finCard('标记历史',finTable(['文件','标记','状态','建议','发起人','处理人','说明'],history));
  }
  const filters=state.opFileFilter ||= {};
  const apply=finButton('筛选文件',()=>finForm('筛选学生文件',
    inputField('学生或文件名称','q',filters.q||'')
    + '<label>业务目录'+stuSelect('folder',filters.folder||'',[['','全部'],...OP_FILE_FOLDERS.map((key)=>[key,key])])+'</label>'
    + '<label>标记状态'+stuSelect('status',filters.status||'',[['','全部'],...Object.entries(OP_FILE_MARK_LABELS)])+'</label>'
    + inputField('版本','version',filters.version||''),
    (data)=>{state.opFileFilter={q:opText(data.q),folder:opText(data.folder),status:opText(data.status),version:opText(data.version)};},'应用筛选'),'secondary');
  const upload=opCan('file-upload')?finButton('上传并进入审核',()=>finForm('上传待核对文件',
    '<label>学生'+stuSelect('student',filters.student||'',[['','请选择已有学生'],...DEMO.students.map((student)=>[student.id,student.name+' · '+student.id]),['unlinked','未关联演示目录']])+'</label>'
    + '<label>模块目录'+stuSelect('folder',filters.folder||'Applications',OP_FILE_FOLDERS.map((folder)=>[folder,folder]))+'</label>'
    + inputField('本学生申请轮次（留空使用当前轮次）','cycle','')
    + '<label class="wide">本地演示附件<input type="file" name="files" required multiple></label>',async (data,form)=>{
      const session=await opStageFiles(data.student,data.folder,new FormData(form).getAll('files').filter((file)=>file.name),opText(data.cycle));
      location.hash='files/review/'+session.id;
    },'进入上传审核'),'primary'):'';
  const rows=opFileRows().filter(({student,doc,folder})=>{
    const marker=opLatestMarker(doc.id);
    return (!filters.folder||filters.folder===folder)&&(!filters.version||filters.version===doc.version)
      &&(!filters.status||filters.status===(marker?.status==='Active'?marker.type:marker?.status))
      &&(!filters.q||[student.name,student.id,doc.name].some((value)=>value.toLowerCase().includes(filters.q.toLowerCase())));
  }).map(({student,doc,folder})=>{
    const marker=opLatestMarker(doc.id);
    return [link(doc.name,'files/list/'+encodeURIComponent(doc.id),'small'),esc(student.name+' · '+student.id),
      esc(folder),esc(doc.version||'—'),badge(doc.active===false?'历史版本':'当前文件'),
      badge(marker?OP_FILE_MARK_LABELS[marker.status==='Active'?marker.type:marker.status]:'正常')];
  });
  return finHeader('文件管理','演示存储根 CRM-DEMO',opFileNav())
    + finCard('学生文件',finTable(['文件','学生','目录','版本','文件状态','操作标记'],rows),apply+upload);
}

function opFileDetail(id) {
  const entry=opFileEntry(id);
  if (!entry) return finHeader('文件不存在','',link('返回学生文件','files/list'));
  const {student,doc,folder,path,sourceContract}=entry;
  const marker=opLatestMarker(id);
  const actions=[finButton('预览文件',()=>{
    opRequire('files');
    opEvent('file_manager','file_previewed',id,path);
    stuDialog('文件预览','<section class="preview-paper"><h2>'+esc(doc.name)+'</h2><p>'+esc(path)+'</p><p>演示预览 · '+esc(doc.version||'')+'</p></section>','');
  },'secondary')];
  if (opCan('file-download')) actions.push(finButton('下载原件',()=>{
    opRequire('file-download');
    opEvent('file_manager','file_downloaded',id,path);
    if (doc.original) stuDownloadFile(doc.name,doc.original,doc.original.type||'application/octet-stream');
    else stuDownloadFile(doc.name.replace(/\.[^.]*$/,'')+'-演示.txt',path+'\n'+(doc.version||''),'text/plain;charset=utf-8');
  },'secondary'));
  if (opCan('file-mark')) {
    for (const type of ['PendingDelete','PendingMove','PendingRename']) {
      actions.push(finButton('标记'+OP_FILE_MARK_LABELS[type].slice(1),()=>finForm(OP_FILE_MARK_LABELS[type],
        (type==='PendingDelete'?'':inputField('建议'+(type==='PendingMove'?'目录':'文件名'),'suggestion','',{required:true}))
        + inputField('原因','reason') + inputField('备注','notes','',{textarea:true}),
        (data)=>{opAddMarker(id,type,data);return '标记已保存，原文件仍可查看';},'确认标记'),'secondary'));
    }
    if (marker?.status==='Active') {
      for (const [status,label] of [['Cancelled','取消标记'],['Processed','标记已处理']]) actions.push(finButton(label,()=>finForm(label,
        inputField('说明','note','',{textarea:true}),(data)=>opSetMarkerStatus(marker.id,status,data.note),'确认'),'secondary'));
    }
  }
  const markers=OP_FILE_MARKERS.filter((row)=>row.fileId===id).map((row)=>[
    esc(OP_FILE_MARK_LABELS[row.type]),badge(OP_FILE_MARK_LABELS[row.status]||'待处理'),esc(row.suggestion||'—'),esc(row.actor),
    esc(row.time),esc(row.processedAt||'—'),
  ]);
  const businessTab=({Offer:'offer','COE + OSHC':'coe',Forms:'contracts',Payments:'payments','Homestay + Airport Pickup':'homestay',VISA:'visa'})[folder] || 'applications';
  return finHeader(doc.name,student.name+' · '+student.id,link('返回文件列表','files/list','secondary')
    + link('回学生业务档案','student/'+student.id+'/'+businessTab+(doc.cycleId?'/'+doc.cycleId:''),'secondary')
    + (doc.businessTab ? link('回本轮录取业务','admissions/'+encodeURIComponent(student.id)+'/'+doc.businessTab+'/'+encodeURIComponent(doc.cycleId),'secondary') : '')
    + (sourceContract?link('合同版本与归档','contracts/history/'+sourceContract,'secondary'):''))
    + finCard('文件详情',finTable(['项目','内容'],[['授权根与文件',esc(path)],['类型',esc(doc.type)],['申请轮次',esc(doc.cycleId||'历史记录未标记')],['版本',esc(doc.version||'—')],
      ['上传人',esc(doc.uploadedBy||'演示档案')],['上传日期',esc(doc.uploaded_at||'—')],['大小',esc(doc.size==null?'—':doc.size+' B')],
      ...(doc.archiveMember ? [['压缩包内原路径',esc(doc.archiveMember)]] : []),
      ...(doc.businessTab ? [['业务记录',esc('#'+doc.businessRecordId)],
        ['Offer / 最终录取',esc([doc.offerId?'#'+doc.offerId:'',doc.acceptanceId?'#'+doc.acceptanceId:''].filter(Boolean).join(' / ')||'尚未关联')]] : [])]),actions.join(''))
    + finCard('文件标记',finTable(['类型','状态','建议','申请人','申请时间','处理时间'],markers))
    + finCard('文件日志',opEventTable(opAuditRows({},id)));
}

function opFileBusinessFields(session,item) {
  if (!OP_ADMISSION_REVIEW_FOLDERS.has(session.folder)) return '';
  const ctx=aaieAdmissionContext(session.studentId,String(session.cycleId));
  if (!ctx) return '<p>本批文件所属申请已不可用。</p>';
  const record=ctx.record;
  const field=(label,key,options={})=>inputField(label,key+'_'+item.id,'',options);
  const select=(label,key,choices,value='')=>'<label>'+esc(label)+stuSelect(key+'_'+item.id,value,choices)+'</label>';
  const schools=[['','请选择'],...record.schools.map((school)=>[String(school.id),school.name])];
  if (session.folder==='Offer') {
    if (ctx.cycle.type==='transfer') return '<p>请从本轮转学办理页为 Offer 确认精确目标分支。</p>';
    const target=record.higher ? select('已有关联大学申请','application',[
        ['','请选择'],...record.applications.map(row=>[String(row.id),row.name+' · '+row.course])])
      : select('录取学校','school',schools);
    return target+field('课程或年级','course')+field('录取日期','date',{type:'date'})
      +field('课程开始日期','start',{type:'date'})+field('Offer 有效期','expiry',{type:'date'})+field('定金','deposit')
      +select('币种','currency',[['AUD','AUD'],['CNY','CNY']],'AUD');
  }
  if (session.folder==='Payments') return field('付款类别','category')+field('付款日期','date',{type:'date'})
    +field('金额','amount')+select('币种','currency',[['AUD','AUD'],['CNY','CNY']],'AUD')
    +field('付款方式','method')+field('付款人','payer')+field('收款人','payee');
  return select('CoE 院校（保单可留空）','school',schools)+field('编号 / 保单参考','reference')
    +field('学校或保险机构','provider')+field('课程','course')+field('开始日期','date',{type:'date'})+field('结束日期','end',{type:'date'})
    + '<label class="wide stu-option"><input type="checkbox" name="identity_'+item.id+'" value="yes"> 已核对 CoE 学生身份</label>';
}

function opFileReviewPage(id) {
  if (!id) return finHeader('上传待审核','暂存批次与正式业务附件分别回查。',opFileNav())
    +finCard('审核批次',finTable(['批次','学生','目录','状态','操作人'],OP_FILE_REVIEWS.filter(session => opCan(OP_FILE_UPLOAD[session.folder])).map((session)=>[
      link(session.id,'files/review/'+session.id),esc(session.studentId),esc(session.folder),badge(session.status),esc(session.actor),
    ])));
  const session=OP_FILE_REVIEWS.find((row)=>row.id===id);
  if (!session) return finHeader('审核批次不存在','',opFileNav());
  if (!opCan(OP_FILE_UPLOAD[session.folder])) return denied();
  const types=session.folder==='Applications'?STU_MATERIALS:OP_FILE_STANDARD_TYPES[session.folder];
  const statusNames={NeedsReview:'待审核',Confirmed:'已确认',Cancelled:'已取消'};
  const context=OP_ADMISSION_REVIEW_FOLDERS.has(session.folder)
    ? aaieAdmissionContext(session.studentId,String(session.cycleId)) : null;
  const transferOrigin=context?.cycle.type==='transfer' ? link('办理本轮转学',
    aaieAdmissionRoute(context,session.folder==='COE + OSHC'?'enrolment':'offers'),'secondary') : '';
  let controls='';
  if (session.status==='NeedsReview') controls=finButton('审核本批文件',()=>finForm('审核上传文件',
    session.items.filter((item)=>item.status==='NeedsReview').map((item)=>
      '<fieldset class="wide"><legend>'+esc(item.archiveMember||item.name)+'</legend><label>材料类型'+stuSelect('type_'+item.id,types[0][0],types)
      +'</label><label>处理'+stuSelect('result_'+item.id,'confirm',[['confirm','确认归档'],['pending','保留待审核'],['discard','移除此文件']])
      +'</label>'+opFileBusinessFields(session,item)+'</fieldset>').join(''),(data)=>opSettleFileReview(id,data),'保存审核结果'),'primary')
    +finButton('取消剩余审核',()=>finForm('取消此批剩余文件','<p>已确认的文件及历史归档保留。</p>',
      ()=>opSettleFileReview(id,{},true),'确认取消'),'secondary');
  return finHeader('文件审核 '+id,session.studentId+' · '+session.folder+' · 轮次 '+session.cycleId,opFileNav()+transferOrigin)
    +finCard('审核文件',(session.target && ['Payments','COE + OSHC'].includes(session.folder)?'<p>上传时录取依据 '+esc(session.target.offerId?'Offer #'+session.target.offerId+' · 最终录取 #'+session.target.acceptanceId:'尚未选定最终 Offer')+'</p>':'')
      +finTable(['名称','大小','状态','关联档案','业务记录'],session.items.map((item)=>[
        esc(item.archiveMember||item.name),esc(item.size+' B'),badge(statusNames[item.status]),item.documentId?link('查看归档','files/list/'+item.documentId):'—',
        item.businessTab?link('查看本轮记录 #'+item.businessRecordId,'admissions/'+encodeURIComponent(session.studentId)+'/'+item.businessTab+'/'+encodeURIComponent(session.cycleId),'small'):'—',
      ])),controls);
}

const OP_SETTINGS = {
  parentBase:'https://family.example.test',
  company:{name:'AAIE 虚构教育主体',abn:'DEMO-ABN',trade:'AAIE Demo',address:'Melbourne VIC',phone:'',email:'',representative:''},
  assets:{logo:'',signature:'',stamp:''},
  placement:{signaturePage:'last',signatureX:'220',signatureY:'250',signatureWidth:'130',stampPage:'last',stampX:'160',stampY:'220',stampWidth:'90',
    datePage:'last',dateX:'120',dateY:'170',dateFont:'10'},
  drive:{folder:'DEMO-Videos',publicBase:'https://crm.example.test',callback:'',clientId:false,clientSecret:false,
    accessToken:false,refreshToken:false,apiKey:false,scope:'',connection:'尚未连接',tokenExpired:false,lastRedirect:'',tested:''},
  wechat:{result:'尚未自检',callback:'未校验',domain:'未校验',egress:'未校验'},
  healthMode:'ok',
};

function opParseWebAddress(value, allowBlank=false) {
  const raw=opText(value).replace(/\/+$/,'');
  if (!raw && allowBlank) return '';
  try {
    const parsed=new URL(raw);
    if (['http:','https:'].includes(parsed.protocol)) return raw;
  } catch {}
  throw new Error('请输入有效的 HTTP / HTTPS 地址。');
}

function opSettingsAccess() {
  return opCan('settings') && opCan('admin');
}

function opRequireSettings() {
  if (!opSettingsAccess()) throw new Error('系统设置须使用管理员账号。');
}

function opSaveDrive(data) {
  opRequireSettings();
  const folder=opText(data.folder);
  if (!folder) throw new Error('请填写演示 Drive 文件夹标识。');
  const publicBase=opParseWebAddress(data.publicBase);
  const callback=opParseWebAddress(data.callback,true);
  const drive=OP_SETTINGS.drive;
  Object.assign(drive,{folder,publicBase,callback});
  for (const key of ['clientId','clientSecret','accessToken','refreshToken','apiKey']) {
    if (opSelected(data['clear_'+key])) drive[key]=false;
    else if (opText(data[key])) drive[key]=true;
  }
  if (opSelected(data.clear_accessToken)||opSelected(data.clear_refreshToken)) {
    Object.assign(drive,{connection:'尚未连接',scope:'',tested:'',tokenExpired:false});
  } else if (opText(data.accessToken)||opText(data.refreshToken)) drive.connection='已登记凭据';
  opEvent('system_settings','system_setting_changed','google_drive_cloud_sync','目录及 Drive 授权配置已更新');
}

function opDriveTest(outcome) {
  opRequireSettings();
  const drive=OP_SETTINGS.drive;
  if (outcome==='insufficient') {
    Object.assign(drive,{accessToken:false,refreshToken:false,scope:'不足',connection:'需要重连',tested:'授权范围不足'});
    opEvent('system_settings','google_drive_test_connection_failed','google_drive','授权范围不足','failed');
    throw new Error('授权范围不足，凭据状态已更新。请重新连接。');
  }
  if (outcome==='expired') drive.tokenExpired=true;
  if (drive.tokenExpired && drive.refreshToken && drive.clientId && drive.clientSecret) {
    Object.assign(drive,{accessToken:true,tokenExpired:false,connection:'已连接',tested:'已刷新短期凭据，可读取演示文件夹'});
    opEvent('system_settings','google_drive_test_connection_passed','google_drive',drive.tested);
    return drive.tested;
  }
  if (outcome==='failed' || (!drive.accessToken && !drive.apiKey) || drive.tokenExpired) {
    drive.tested='无法读取演示文件夹';
    if (drive.tokenExpired) Object.assign(drive,{connection:'需要重连',accessToken:false});
    opEvent('system_settings','google_drive_test_connection_failed','google_drive',drive.tested,'failed');
    throw new Error(drive.tested+'。请核对连接和凭据状态。');
  }
  drive.tested='演示文件夹可读取 · 3 项';
  opEvent('system_settings','google_drive_test_connection_passed','google_drive',drive.tested);
  return drive.tested;
}

function opDriveConnect(data) {
  opRequireSettings();
  const drive=OP_SETTINGS.drive;
  if (!drive.clientId || !drive.clientSecret) throw new Error('先保存演示 Client ID 和 Client Secret。');
  const mode=data.mode;
  if (!['auto','public','local'].includes(mode)) throw new Error('回调方式无效。');
  drive.lastRedirect=drive.callback||(mode==='local'?'http://localhost:8780':drive.publicBase)+'/settings/google-drive/oauth/callback';
  opEvent('system_settings','google_drive_oauth_started','google_drive',mode+' · 已建立虚构授权请求');
  if (['mismatch','timeout','cancel'].includes(data.result)) {
    const reason={mismatch:'回调地址或授权状态不匹配',timeout:'授权状态已过期',cancel:'授权已取消'}[data.result];
    opEvent('system_settings','google_drive_callback_failed','google_drive',reason,'failed');
    throw new Error(reason+'，请重新发起。');
  }
  if (data.result==='insufficient') return opDriveTest('insufficient');
  Object.assign(drive,{connection:'已连接',accessToken:true,scope:'Drive readonly',tokenExpired:false});
  if (data.result!=='no_refresh') drive.refreshToken=true;
  opEvent('system_settings','google_drive_connected','google_drive',drive.refreshToken?'演示长期连接':'虚构回调没有长期刷新凭据');
  return drive.refreshToken?'Google Drive 演示连接完成':'演示连接已登记，未返回长期刷新凭据';
}

function opSettingsPage(id) {
  if (id==='wechat') return opWechatPage();
  const editable=opCan('desktop');
  const formAction=(label,title,fields,callback,submit) => editable ? finButton(label,()=>finForm(title,fields(),callback,submit),'secondary') : '';
  const companyFields={name:'法律主体名称',abn:'ABN / ACN',trade:'品牌名称',address:'地址',phone:'电话',email:'电子邮件',representative:'授权代表'};
  const company=formAction('修改签约主体','合同签约主体',()=>Object.entries(companyFields).map(([key,label])=>
    inputField(label,key,OP_SETTINGS.company[key],{required:['name','abn'].includes(key)})).join(''),(data)=>{
    opRequireSettings();
    if (!opText(data.name)||!opText(data.abn)) throw new Error('请填写公司名称和 ABN / ACN。');
    OP_SETTINGS.company=Object.fromEntries(Object.keys(companyFields).map((key)=>[key,opText(data[key])]));
    opEvent('system_settings','system_setting_changed','contract_company_entity','已保存虚构签约主体');
  });
  const parent=formAction('保存表单入口地址','家长公开入口',()=>inputField('家长端公开基址','url',OP_SETTINGS.parentBase,{required:true}),
    (data)=>{opRequireSettings();OP_SETTINGS.parentBase=opParseWebAddress(data.url);opEvent('system_settings','update','parent_form_base','演示公开入口已更新');});
  const secure=formAction('上传签章或 Logo','安全素材',()=>'<label>素材'+stuSelect('kind','signature',[
    ['signature','签名'],['stamp','公章'],['logo','公司 Logo']])+'</label><label>图片<input type="file" name="file" accept=".png,.jpg,.jpeg" required></label>',
  async (data)=>{
    opRequireSettings();
    if (!Object.hasOwn(OP_SETTINGS.assets,data.kind)||!data.file?.name||!(/\.(png|jpe?g)$/i.test(data.file.name))) throw new Error('请选择 PNG 或 JPEG 图片。');
    try {const image=await createImageBitmap(data.file); image.close();} catch {throw new Error('无法读取图片内容。');}
    opRequireSettings();
    OP_SETTINGS.assets[data.kind]=data.file.name;
    opEvent('contract_assets','upload_secure_asset',data.kind,'已记录演示图片：'+data.file.name);
  });
  const placement=formAction('设置签章坐标','签名、公章与日期',()=>Object.entries(OP_SETTINGS.placement)
    .map(([key,value])=>inputField(key,key,value)).join(''),(data)=>{
      opRequireSettings();
      const values={};
      for (const key of Object.keys(OP_SETTINGS.placement)) {
        const value=opText(data[key]);
        if (!key.endsWith('Page')&&(!value||!Number.isFinite(Number(value)))) throw new Error('签名、公章和日期坐标必须是数字。');
        values[key]=value||'last';
      }
      OP_SETTINGS.placement=values;
      opEvent('system_settings','update','contract_stamp_placement','已保存演示页及坐标');
  });
  const drive=OP_SETTINGS.drive;
  const driveFields={clientId:'Client ID',clientSecret:'Client Secret',accessToken:'Access Token',refreshToken:'Refresh Token',apiKey:'API Key'};
  const editDrive=formAction('保存 Drive 设置','Google Drive 授权资料',
    ()=>inputField('文件夹标识','folder',drive.folder,{required:true})+inputField('CRM 公开基址','publicBase',drive.publicBase,{required:true})
      +inputField('手动覆盖回调 URI','callback',drive.callback)
      +Object.entries(driveFields).map(([key,label])=>inputField(label+'（留空保留）',key,'',{type:'password'})
        +'<label class="stu-option"><input type="checkbox" name="clear_'+key+'" value="yes"> 清除 '+esc(label)+'</label>').join(''),opSaveDrive);
  const connect=formAction('连接或重新连接','演示 Drive 授权',()=>'<label>回调方式'+stuSelect('mode','auto',[
    ['auto','自动'],['public','公网'],['local','本地']])+'</label><label>虚构回调结果'+stuSelect('result','success',[
    ['success','授权完整'],['mismatch','回调不匹配'],['timeout','已过期'],['cancel','取消授权'],['insufficient','范围不足'],['no_refresh','未返回长期凭据'],
  ])+'</label>',opDriveConnect,'确认回调');
  const test=formAction('检查 Drive 连接','检查演示 Drive 连接',()=>'<label>虚构检查结果'+stuSelect('result','success',[
    ['success','连接正常'],['expired','短期凭据已过期'],['insufficient','权限不足'],['failed','远端不可读']])+'</label>',
  (data)=>opDriveTest(data.result),'执行检查');
  return finHeader('系统设置','运行环境和业务配置分开呈现。')
    + finCard('运行环境与存储',finTable(['状态项','当前值'],[
      ['环境','CRM 演示夹具'],['学生存储根','CRM-DEMO'],['数据库','独立虚构数据'],
      ['健康检查',link('查看系统健康','system/health')],['运行日志',link('查看运行日志','system/logs')],
    ]) + (!editable?'<p>在桌面编辑合同、家长入口或 Drive 设置。</p>':''))
    + finCard('家长公开入口','<p>'+esc(opParentPublicBase())+'</p><p>样例新链接 '+esc(opParentPublicBase()+'/parent-form/DEMO-LINK')+'</p>',
      parent+link('微信接入自检','system/settings/wechat','secondary'))
    + finCard('合同签约主体',finTable(['项目','当前值'],Object.keys(companyFields).map((key)=>[esc(companyFields[key]),esc(OP_SETTINGS.company[key]||'—')])),company)
    + finCard('签章与 Logo',finTable(['素材或参数','当前值'],[
      ...Object.entries({logo:'Logo',signature:'签名',stamp:'公章'}).map(([key,label])=>[label,esc(OP_SETTINGS.assets[key]||'未配置')]),
      ['签名位置',esc(Object.values(OP_SETTINGS.placement).slice(0,4).join(' · '))],
      ['公章位置',esc(Object.values(OP_SETTINGS.placement).slice(4,8).join(' · '))],
      ['日期位置',esc(Object.values(OP_SETTINGS.placement).slice(8).join(' · '))],
    ]),secure+placement)
    + finCard('Google Drive',finTable(['项目','状态'],[
      ['连接',badge(drive.connection)],['适用目录',esc(drive.folder)],['当前范围',esc(drive.scope||'—')],
      ['回调',esc(drive.lastRedirect||'尚未发起')],['连接检测',esc(drive.tested||'尚未检查')],
      ...Object.entries(driveFields).map(([key,label])=>[esc(label),drive[key]?'已配置':'未配置']),
    ]),editDrive+connect+test);
}

function opWechatPage() {
  const check=finButton('运行演示自检',()=>finForm('微信接入自检','<label>配置场景'+stuSelect('result','ok',[
    ['ok','配置完整'],['missing','缺少服务端配置'],['callback','回调地址不符'],['egress','出口校验失败']])+'</label>',(data)=>{
      opRequireSettings();
      OP_SETTINGS.wechat={result:({ok:'检查通过',missing:'服务端缺配置',callback:'回调地址不符',egress:'出口 IP 校验失败'})[data.result],
        callback:data.result==='callback'?'需处理':'检查通过',domain:data.result==='missing'?'待配置':'检查通过',
        egress:data.result==='egress'?'需处理':'检查通过'};
      opEvent('system_settings','wechat_oauth_checked','wechat_oauth',OP_SETTINGS.wechat.result,data.result==='ok'?'success':'failed');
  },'运行检查'),'secondary');
  const test=finButton('发起虚构授权',()=>finForm('微信授权验证','<label>虚构回执'+stuSelect('result','ok',[
    ['ok','授权成功'],['failed','授权失败'],['cancel','取消']])+'</label>',(data)=>{
      opRequireSettings();
      if (OP_SETTINGS.wechat.result!=='检查通过') throw new Error('先完成配置自检。');
      if (data.result!=='ok') {
        opEvent('system_settings','wechat_oauth_test_failed','wechat_oauth','虚构回执 '+data.result,'failed');
        throw new Error('虚构授权未完成。');
      }
      OP_SETTINGS.wechat.identity='****DEMO01';
      opEvent('system_settings','wechat_oauth_test_passed','wechat_oauth','脱敏身份验证通过');
  },'确认回执'),'secondary');
  return finHeader('微信接入自检','虚构配置与脱敏授权结果。',link('返回系统设置','system/settings','secondary'))
    +finCard('检查结果',finTable(['项','状态'],[
      ['概要',esc(OP_SETTINGS.wechat.result)],['回调',esc(OP_SETTINGS.wechat.callback)],['校验文件／域名',esc(OP_SETTINGS.wechat.domain)],
      ['出口 IP',esc(OP_SETTINGS.wechat.egress)],['授权身份',esc(OP_SETTINGS.wechat.identity||'尚未授权')],
    ]),check+test);
}

const OP_HEALTH_CHECKS=[
  ['admin','CRM 管理端','受管身份及 HTTP'],['parent','家长服务','受管身份及 HTTP'],
  ['nas','NAS Recovery','Heartbeat'],['content','内容提取','运行生命周期'],
  ['public','家长公网入口','外链响应'],['storage','存储根','当前授权状态'],
];

function opHealthPage() {
  const refresh=finButton('运行演示检查',()=>finForm('健康检查场景','<label>场景'+stuSelect('mode',OP_SETTINGS.healthMode,[
    ['ok','全部正常'],['public','仅家长公网入口故障'],['parent','家长服务离线'],['nas','NAS Heartbeat 过期'],['content','提取服务未就绪'],
  ])+'</label>',(data)=>{
    opRequireSettings();
    OP_SETTINGS.healthMode=data.mode;
    OP_SETTINGS.healthChecked=opDate();
    opEvent('system_settings','view_system_health','system_health','虚构监控场景已更新');
  },'查看结果'),'secondary');
  const monitor=['nas','content'].includes(OP_SETTINGS.healthMode)?'需要处理':'正常';
  const rows=OP_HEALTH_CHECKS.map(([key,label,basis])=>[
    esc(label),esc(basis),badge(key===OP_SETTINGS.healthMode?'有异常':'正常'),
    key===OP_SETTINGS.healthMode?esc(key==='nas'?'最近心跳已超时':'虚构检查未通过'):'—',
  ]);
  return finHeader('系统健康','检查时间 '+(OP_SETTINGS.healthChecked||'尚未运行'))
    +finCard('运行信号',finTable(['服务','检查依据','状态','说明'],rows)
      +'<p>自动恢复监控 '+esc(monitor)+' · Legacy watchdog 仅供历史诊断。</p>',refresh);
}

const OP_LOGS={
  'watchdog.log':['历史监控','2026-12-10 08:00:00 DEMO legacy watchdog inactive'],
  'admin.log':['管理端','2026-12-10 08:01:00 DEMO admin health ok'],
  'parent.log':['家长端','2026-12-10 08:02:00 DEMO parent portal authorized'],
  'access.log':['访问记录','2026-12-10 08:03:00 DEMO /file-manager HTTP 200'],
  'tunnel.log':['外部入口',''],
};

function opLogPage(id) {
  const key=Object.hasOwn(OP_LOGS,id)?id:'watchdog.log';
  const [label,value]=OP_LOGS[key];
  const links=Object.entries(OP_LOGS).map(([file,[title]])=>link(title,'system/logs/'+file,'secondary')).join('');
  return finHeader('系统运行日志','虚构服务日志 · '+key)
    + finCard(label,'<pre class="system-log-viewer">'+esc(value||'暂无日志内容')+'</pre>',links);
}

function opParentPublicBase() {
  return OP_SETTINGS.parentBase;
}

function opOperationsPage(key,tab,id='',sub='') {
  if (key==='files') return opFilePage(tab||'list',id);
  if (key!=='system') return null;
  if (tab==='users') return opCan('user-management')?opUsersPage(id,sub):denied();
  if (tab==='audit') return opCan('audit')?opAuditPage():denied();
  if (tab==='password') return opAccountPassword();
  if (!opSettingsAccess()) return denied();
  if (tab==='health') return opHealthPage();
  if (tab==='logs') return opLogPage(id);
  return opSettingsPage(id);
}
