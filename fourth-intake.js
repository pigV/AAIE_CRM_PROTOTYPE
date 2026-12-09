'use strict';

const OP_EVENTS = [];
const OP_SYSTEM_TABS = {
  users: {title:'账号与授权',capability:'user-management'},
  audit: {title:'操作审计',capability:'audit'},
  settings: {title:'运行设置',capability:'settings'},
  health: {title:'健康状态',capability:'settings'},
  logs: {title:'日志',capability:'settings'},
  backup: {title:'备份与恢复',capability:'backup'},
  safebox: {title:'SAFEBOX',capability:'safebox'},
  password: {title:'账户密码',capability:'account'},
};
const OP_MODULES = ['schools', 'updates', 'content', 'reach', 'files', 'system'];

function opCan(capability) {
  const actor = opActor();
  if (!actor) return false;
  if (capability === 'account') return true;
  if (capability === 'desktop') return !matchMedia('(max-width: 760px)').matches;
  if (capability === 'admin') return actor.role === '管理员';
  if (capability === 'content') return Boolean(actor.contentAllowed);
  return opHasModule(capability);
}

function opEvent(module, action, object, detail, status = '已完成') {
  const actor = opActor();
  const at = new Date().toISOString();
  const event = {
    id:'OPS-' + String(OP_EVENTS.length + 1).padStart(3, '0'),
    at, time:new Intl.DateTimeFormat('zh-CN', {
      timeZone:'Australia/Melbourne', dateStyle:'short', timeStyle:'short',
    }).format(new Date(at)),
    actorId:actor?.id, actor:actor?.name || actor?.username || state.role,
    username:actor?.username, module,action,object,detail,status,
  };
  OP_EVENTS.unshift(event);
  return event;
}

function opModuleAllowed(key) {
  if (key==='casework') return opCan('students') && (opCan('student-cases') || opCan('progression-cases'));
  const legacy = {students:'students',student:'students',transfer:'student-cases',progression:'progression-cases',
    higher:'higher-education',visa:'visa',plans:'school-plans',reminders:'reminders'};
  if (Object.hasOwn(legacy,key)) return opCan(legacy[key]);
  if (!OP_MODULES.includes(key)) return null;
  return key === 'system' ? Object.values(OP_SYSTEM_TABS).some(tab => opCan(tab.capability)) : opCan(key);
}

function opRoute(key, tab, id, detail) {
  if (!OP_MODULES.includes(key)) return null;
  if (!opModuleAllowed(key)) return denied();
  let html;
  if (key === 'system') {
    const tabs = Object.fromEntries(Object.entries(OP_SYSTEM_TABS).filter(([, entry]) => opCan(entry.capability)));
    const current = tab || (tabs.settings ? 'settings' : Object.keys(tabs)[0]);
    if (!OP_SYSTEM_TABS[current]) return finHeader('系统分区不存在', '从系统管理导航进入对应工作区。', link('系统管理','system'));
    const body = !tabs[current] ? denied() :
      ['backup','safebox'].includes(current) ? opRecoveryPage(current,id,detail) : opOperationsPage(key,current,id,detail);
    html = tabsHTML('system', tabs, current) + body;
  } else if (['schools','updates'].includes(key)) {
    html = opSchoolsPage(key,tab,id,detail);
  } else if (['content','reach'].includes(key)) {
    html = opContentPage(key,tab,id,detail);
  } else {
    html = opOperationsPage(key,tab,id,detail);
  }
  return '<div class="op-workspace">' + html + '</div>';
}

function opPublicUrl(kind,token) {
  const paths = {intake:'parent-form',sign:'contract-sign',admissions:'school-plan-share'};
  return opParentPublicBase() + '/' + paths[kind] + '/' + encodeURIComponent(token);
}
