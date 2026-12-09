'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const root = path.resolve(__dirname, '..');
const evidence = path.join(root, 'docs', 'fourth-intake');
const endpoint = 'http://127.0.0.1:9229';
const origin = 'http://127.0.0.1:9137';
const results = [];
const runtimeErrors = [];

async function openBrowser() {
  const response = await fetch(endpoint + '/json/new?' + encodeURIComponent('about:blank'), {method:'PUT'});
  assert.ok(response.ok, 'isolated local Chrome tab');
  const {id:target, webSocketDebuggerUrl} = await response.json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, {once:true});
    ws.addEventListener('error', reject, {once:true});
  });
  let next = 0;
  const pending = new Map();
  ws.addEventListener('message', ({data}) => {
    const event = JSON.parse(data);
    if (event.method === 'Runtime.exceptionThrown') {
      runtimeErrors.push(event.params.exceptionDetails.exception?.description || event.params.exceptionDetails.text);
    }
    const job = pending.get(event.id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(event.id);
    if (event.error) job.reject(Error(event.error.message));
    else job.resolve(event.result);
  });
  const send = (method, params = {}) => new Promise((resolve,reject) => {
    const id = ++next;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error('Chrome did not answer ' + method));
    }, 12000);
    pending.set(id, {resolve,reject,timer});
    ws.send(JSON.stringify({id,method,params}));
  });
  const evaluate = async expression => {
    const reply = await send('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true});
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
    return reply.result.value;
  };
  await send('Runtime.enable');
  return {send,evaluate,async close() {
    ws.close();
    await fetch(endpoint + '/json/close/' + target);
  }};
}

const helpers = `globalThis.opQA = (() => {
  const q = (value, context = document) => context.querySelector(value);
  const text = () => q('main')?.innerText || document.body.innerText;
  const wait = (ms = 85) => new Promise(resolve => setTimeout(resolve,ms));
  const go = async route => {
    if (location.hash === '#' + route) return;
    const changed = new Promise(resolve => addEventListener('hashchange',resolve,{once:true}));
    location.hash = route;
    await changed;
  };
  const pick = (label,context = q('dialog[open]') || q('main')) =>
    [...context.querySelectorAll('button,a')].find(el => el.innerText.trim() === label && el.getClientRects().length);
  const click = (label,context) => {
    const button = pick(label,context);
    if (!button) throw Error('找不到「' + label + '」');
    button.click();
  };
  const role = name => {
    const field = q('#role');
    field.value = name;
    field.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const form = (id = 'fin-form') => q('#'+id);
  const submit = async (values = {}, id) => {
    const target = form(id);
    if (!target) throw Error('Form missing ' + (id || 'fin-form'));
    for (const [name,value] of Object.entries(values)) {
      const fields = [...target.querySelectorAll('[name="' + name + '"]')];
      if (!fields.length) throw Error('Field missing ' + name);
      for (const field of fields) {
        if (field.type === 'checkbox' || field.type === 'radio') {
          field.checked = Array.isArray(value) ? value.includes(field.value) : value === true || value === field.value;
        } else if (field.type === 'file') {
          const item = new DataTransfer();
          const payload = value.endsWith('.csv') ? 'external_reference,gross_commission_cents\\r\\nEC-HE,100000\\r\\n' : '%PDF-1.4\\nDemo file';
          item.items.add(new File([payload], value, {type:value.endsWith('.csv')?'text/csv':'application/pdf'}));
          field.files = item.files;
        } else {
          field.value = value;
        }
      }
    }
    target.requestSubmit();
    await wait();
  };
  const close = () => q('dialog[open] [data-action="close-dialog"]').click();
  const error = () => q('.fin-form-error:not([hidden])')?.innerText || q('.admit-error')?.innerText || q('[data-admission-notice]')?.innerText || '';
  const admission = operation => q('[data-admission-action="' + operation + '"]').click();
  return {q,text,wait,go,pick,click,role,form,submit,close,error,admission};
})()`;

async function main() {
  const browser = await openBrowser();
  const {evaluate,send} = browser;
  const version = (await (await fetch(endpoint + '/json/version')).json()).Browser;
  const load = async (variant, route) => {
    const address = variant === 'offline'
      ? pathToFileURL(path.join(root, 'crm-redesign-demo.html')).href
      : origin + '/index.html?fourth=' + Date.now();
    await send('Page.navigate', {url:address + '#' + route});
    for (let i = 0; i < 60; i++) {
      let ready;
      try {
        ready = await evaluate("typeof opSchoolsPage==='function' && typeof opContentPage==='function' && typeof opOperationsPage==='function' && typeof opRecoveryPage==='function' && !!document.querySelector('main')");
      } catch {}
      if (ready) {
        await evaluate(helpers);
        return;
      }
      await new Promise(resolve => setTimeout(resolve,100));
    }
    throw Error('Fourth intake scripts were not loaded');
  };
  const viewport = (width,height,mobile) =>
    send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
  const check = async (surface, name, code) => {
    try {
      const actual = await evaluate(`(async () => { const {q,text,wait,go,pick,click,role,submit,close,error,admission}=opQA; ${code} })()`);
      results.push({surface,name,passed:Boolean(actual),observed:actual || null});
      console.log((actual ? 'PASS ' : 'FAIL ') + surface + ' ' + name);
    } catch (error) {
      results.push({surface,name,passed:false,observed:error.message});
      console.log('FAIL ' + surface + ' ' + name + ' · ' + error.message);
    }
  };
  const screenshot = async name => {
    await evaluate("document.querySelector('#toast')?.classList.remove('show')");
    const shot = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(evidence,name),Buffer.from(shot.data,'base64'));
  };
  try {
    for (const variant of ['directory','offline']) {
      await viewport(1440,1000,false);
      await load(variant,'schools');
      const desktop = variant + ' desktop';
      await check(desktop,'学校范围、来源和现有校区',`
        await go('schools/list/S-DEMO-41');
        const original = text();
        const feeSource=[...q('main').querySelectorAll('tr')].find(row=>row.innerText.includes('Northfield 2026 国际学费表') && pick('查看原件与依据',row));
        click('查看原件与依据',feeSource);
        const source = q('dialog[open]').innerText;
        close();
        return original.includes('Northfield College') && original.includes('全校') && original.includes('19,800') &&
          source.includes('Northfield') && original.includes('校区') && !pick('新增校区') && original.match(/S-DEMO-41/)?.[0];
      `);
      await check(desktop,'从学校目录选校并返回正式详情',`
        await go('admissions/D2026002/plans/1'); click('新建学校方案');
        const panel=q('dialog[open]');
        const school=panel.querySelector('input[name=schools][value="41"]');
        if (!school) return false;
        const label=school.closest('label').innerText;
        await submit({schools:['41']},panel.querySelector('form').id);
        const href=q('main a[href="#schools/list/S-DEMO-41"]');
        if (!href) return false;
        href.click(); await wait();
        return text().includes('Northfield College') && label;
      `);
      await check(desktop,'目录软删除后已有转学分支仍可登记 Offer',`
        await go('admissions/D2026003/followup/1'); click('添加目标学校');
        await submit({school:'1'},'admission-form');
        await go('schools/list/S-DEMO-45'); click('删除学校'); await submit({ack:'1'});
        await go('admissions/D2026003/followup/1'); click('添加目标学校');
        if (q('#admission-form select[name=school] option[value="1"]')) return false;
        close();
        await go('admissions/D2026003/offers/1'); click('登记 Offer');
        await submit({file:'Northbank-linked-offer.pdf',course:'Year 10'},'admission-form');
        return text().includes('Northbank-linked-offer.pdf') && text().includes('Northbank Secondary College');
      `);
      await check(desktop,'学校别名冲突保持两个候选',`
        await go('schools/list');
        await submit({query:'Northfield Senior College'},'op-school-search');
        return !!q('main a[href="#schools/list/S-DEMO-41"]') && !!q('main a[href="#schools/list/S-DEMO-42"]');
      `);
      await check(desktop,'数据更新预览、正式发布及最近快照回滚',`
        await go('updates/sources'); click('创建更新预览'); await submit({amount:'21800'});
        const first=location.hash;
        if (!text().includes('待确认') || !text().includes('未匹配')) return false;
        click('确认发布'); await submit({ack:'1'});
        if (!text().includes('部分发布')) return false;
        await go('schools/list/S-DEMO-41');
        if (!text().includes('21,800')) return false;
        await go('updates/sources'); click('创建更新预览'); await submit({amount:'22450',scenario:'clean'});
        const latest=location.hash.split('/').at(-1);
        click('确认发布'); await submit({ack:'1'});
        await go('updates/logs'); click('回滚最近成功更新');
        if (!q('dialog[open]').innerText.includes(latest)) return false;
        await submit({ack:'1'});
        await go('schools/list/S-DEMO-41');
        return text().includes('21,800') && !text().includes('22,450') && first;
      `);
      await check(desktop,'普通备份预览独立于保护点且执行锁定',`
        await go('system/backup/HR-1210-1500');
        if (!text().includes('尚未创建')) return false;
        click('预览恢复影响'); const preview=text();
        if (!preview.includes('SQLite quick_check') || !preview.includes('尚未创建')) return false;
        click('创建恢复前保护点'); await go('system/backup'); await go('system/backup/HR-1210-1500');
        return pick('执行恢复')?.disabled && text().match(/CBR-DEMO-[0-9]+/)?.[0];
      `);
      await check(desktop,'备份目标拒绝与独立诊断',`
        await go('system/backup/OUTSIDE-01'); if (!text().includes('受控备份目录')) return false;
        await go('system/backup/MISSING-01'); if (!text().includes('路径不存在')) return false;
        await go('system/backup/DM-1209'); click('预览恢复影响');
        if (!text().includes('缺失') || !text().includes('未取得')) return false;
        await go('system/backup/DB-1208'); click('预览恢复影响');
        return text().includes('SQLite quick_check') && text().includes('失败') && pick('执行恢复')?.disabled;
      `);
      await check(desktop,'Hourly 时段、暂停与强制试跑',`
        await go('system/backup');
        const card=()=>q('.op-channel');
        click('试跑',card()); await submit({hour:'23'});
        if (!card().innerText.includes('已跳过')) return false;
        click('暂停',card()); click('试跑',card()); await submit({hour:'23',force:true});
        if (!card().innerText.includes('已暂停')) return false;
        click('继续',card()); click('试跑',card()); await submit({hour:'23',force:true});
        return card().innerText.includes('已完成') && card().innerText.includes('HR-DEMO-01');
      `);
      await check(desktop,'SAFEBOX 预检和保护点回到同一变更',`
        await go('system/safebox/SB-DEMO-04');
        click('生成恢复计划'); click('运行预检'); click('保存恢复前备份');
        await go('system/safebox'); await go('system/safebox/SB-DEMO-04');
        return text().includes('SAFE-BACKUP-04') && text().includes('SQLite quick_check') && text().includes('c41a008') && pick('执行恢复')?.disabled;
      `);
      await check(desktop,'SAFEBOX 阻断与 V2 保持锁定',`
        await go('system/safebox/SB-DEMO-05');
        click('运行预检'); if (!text().includes('目标 SHA 不可解析')) return false;
        await go('system/safebox/points/SRP-DEMO-04');
        click('V1 只读比较'); click('Locked Restore V2 预检'); click('创建 V2 保护点');
        return text().includes('V2-SRP-DEMO-04') && text().includes('V1 只读差异') && pick('执行恢复')?.disabled;
      `);
      await check(desktop,'只读角色学校和直达权限',`
        await go('schools/list/S-DEMO-41'); role('只读');
        if (!text().includes('Northfield College') || pick('删除学校')) return false;
        await go('system/backup'); if (!text().includes('无权查看')) return false;
        await go('content/dashboard'); if (!text().includes('无权查看')) return false;
        role('管理员');
        return '目录可读；备份和内容深链拒绝';
      `);
      await check(desktop,'内容失败补录、人工核对与入库',`
        role('内容人员'); await go('content/extract');
        click('创建提取任务');
        await submit({text:'Northfield 校区和 2027 年学费',outcome:'failed'});
        click('查看处理进度'); click('查看处理进度');
        if (!pick('补录并继续')) return false;
        click('补录并继续'); await submit({text:'Northfield 2027 学费覆盖全校',outcome:'review'});
        click('查看处理进度'); click('查看处理进度'); click('核对转写片段');
        await submit({text:'Northfield 2027 学费覆盖全校（人工核对）',confirmed:'1'});
        click('确认入库');
        const form=q('#fin-form');
        if (form) {
          const data={};
          if (form.elements.title) data.title='Northfield 学费口播';
          if (form.elements.body) data.body='Northfield 2027 学费覆盖全校，虚构。';
          if (form.elements.confirmed) data.confirmed='1';
          await submit(data);
        }
        return location.hash.startsWith('#content/script/') && text().includes('Northfield 学费口播') && text().includes('待录制');
      `);
      await check(desktop,'文件暂存取消与归属',`
        role('管理员'); await go('files/list');
        click('上传并进入审核'); await submit({student:'D2026003',folder:'Applications',files:'Northfield-demo.pdf'});
        const route=location.hash;
        if (!route.startsWith('#files/review/') || !text().includes('Northfield-demo.pdf')) return false;
        role('内容人员');
        if (!text().includes('无权查看') || text().includes('Northfield-demo.pdf')) return false;
        role('管理员');
        click('取消剩余审核'); const form=q('#fin-form');
        await submit(Object.fromEntries([...form.querySelectorAll('input[type=checkbox]')].map(input=>[input.name,input.value])));
        return text().includes('已取消') && !text().includes('查看归档');
      `);
      await check(desktop,'同名 PDF 按学生和版本隔离',`
        const upload=async student=>{
          await go('files/list'); click('上传并进入审核');
          await submit({student,folder:'Applications',files:'Northfield-same.pdf'});
          click('审核本批文件'); await submit();
          const target=q('main a[href^="#files/list/OP-DOC-"]');
          if (!target) throw Error('未生成业务附件');
          return target.hash.slice(1);
        };
        const original=await upload('D2026003');
        const other=await upload('D2026002');
        const current=await upload('D2026003');
        await go(original);
        if (!text().includes('D2026003') || !text().includes('v1')) return false;
        await go(other);
        if (!text().includes('D2026002') || !text().includes('v1')) return false;
        await go(current);
        return text().includes('D2026003') && text().includes('v2') && new Set([original,other,current]).size===3;
      `);
      await check(desktop,'Reach 限额和成功来源回执',`
        role('管理员'); await go('reach/search');
        click('演练运行配置'); await submit({mode:'limit'});
        click('提交搜索演练'); await submit({keyword:'Northfield'});
        if (!text().includes('限额')) return false;
        await go('reach/search'); click('演练运行配置'); await submit({mode:'ready'}); click('更新显示');
        click('提交搜索演练'); await submit({keyword:'Northfield'});
        click('查看运行进度');
        const source=q('main a[href^="#reach/result/"]');
        if (!source) return false;
        source.click(); await wait();
        return text().includes('OpenCLI') && text().includes('出现于以下运行');
      `);
      await check(desktop,'家长公开基址用于新邀请且历史保留生成地址',`
        role('管理员'); await go('parent/links'); click('生成家长链接');
        await submit({type:'ordinary_new_application',hint:'Northfield 资料更新'},'aaie-parent-create');
        const first=q('dialog[open] input[value^="https://family.example.test/parent-form/"]')?.value;
        if (!first) return false;
        close(); await go('system/settings'); click('保存表单入口地址'); await submit({url:'https://family-update.example.test/'});
        await go('parent/links'); click('生成家长链接');
        await submit({type:'ordinary_new_application',hint:'Northfield 待核对'},'aaie-parent-create');
        const second=q('dialog[open] input[value^="https://family-update.example.test/parent-form/"]')?.value;
        close();
        return !!second && aaieFirstIntakeLinks().find(record=>record.hint==='Northfield 资料更新').publicUrl===first;
      `);
      await check(desktop,'SAFEBOX 独立授权和日志本人范围',`
        role('管理员'); await go('system/users/OP-002');
        click('编辑角色与权限');
        await submit({modules:['schools','updates','academic','files','audit','safebox','applications','offer','coe','payments']});
        role('经理'); await go('system/safebox/SB-DEMO-04');
        click('运行预检');
        await go('system/backup'); if (!text().includes('无权查看')) return false;
        await go('system/audit');
        const result=text().includes('演示经理') && text().includes('SB-DEMO-04') && !text().includes('演示管理员');
        role('管理员');
        return result;
      `);
      if (variant === 'directory') {
        await evaluate("opQA.go('schools/list/S-DEMO-41')");
        await screenshot('desktop-school.png');
        await evaluate("opQA.go('system/backup/HR-1210-1500')");
        await screenshot('desktop-recovery.png');
      }
      await viewport(390,844,true);
      await load(variant,'schools/list');
      const mobile = variant + ' mobile';
      await check(mobile,'学校底栏与列表无横向溢出',`
        return Boolean(q('.aaie-mobile-nav a[href="#schools/list"]')?.getClientRects().length) &&
          document.documentElement.scrollWidth <= innerWidth && text().includes('Northfield');
      `);
      await check(mobile,'手机 SAFEBOX 可查看与桌面定位',`
        await go('system/safebox/SB-DEMO-04');
        return text().includes('桌面') && !pick('运行预检') && pick('执行恢复')?.disabled &&
          document.documentElement.scrollWidth <= innerWidth;
      `);
      await check(mobile,'手机内容快捷项保持生产落地页',`
        role('内容人员'); q('.aaie-mobile-add').click();
        const panel=q('dialog[open]');
        const a=pick('上传文件',panel); const b=pick('视频链接',panel);
        if (a?.hash !== '#content/create' || b?.hash !== '#content/extract') return false;
        a.click(); await wait();
        if (!pick('填写文案')) return false;
        await go('content/extract');
        if (!pick('创建提取任务')) return false;
        return document.documentElement.scrollWidth <= innerWidth;
      `);
      if (variant === 'directory') {
        await evaluate("document.querySelector('#role').value='管理员';opQA.role('管理员');opQA.go('schools/list/S-DEMO-41')");
        await screenshot('mobile-school.png');
      } else {
        await check(mobile,'单文件资源离线',`
          return !q('script[src]') && performance.getEntriesByType('resource').every(item=>item.name.startsWith('blob:')||item.name.startsWith('data:'));
        `);
      }
    }
    assert.equal(runtimeErrors.length,0,runtimeErrors.join('\n'));
  } finally {
    fs.writeFileSync(path.join(evidence,'browser-results.json'),
      JSON.stringify({browser:version,date:'2026-12-10',results,runtimeErrors},null,2)+'\n');
    await browser.close();
  }
  assert.ok(results.every(row=>row.passed), 'browser failures: ' + results.filter(row=>!row.passed).map(row=>row.name).join(', '));
}

main().catch(error=>{console.error(error);process.exitCode=1;});
