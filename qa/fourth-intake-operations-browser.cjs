'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const endpoint = process.env.CRM_OP_QA_CDP || 'http://127.0.0.1:9229';
const origin = process.env.CRM_OP_QA_BASE || 'http://127.0.0.1:9137/index.html';
const standalone = pathToFileURL(path.resolve(__dirname,'../crm-redesign-demo.html')).href;
const address = process.env.CRM_OP_QA_VARIANT === 'standalone' ? standalone : origin;
const outcome = [];

async function verify() {
  const result = await fetch(endpoint+'/json/new?about:blank',{method:'PUT'});
  assert.ok(result.ok,'Chrome isolated tab');
  const { id, webSocketDebuggerUrl } = await result.json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  try {
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    let sequence = 0;
    const pending = new Map();
    ws.onmessage = ({data}) => {
      const message = JSON.parse(data), job = pending.get(message.id);
      if (!job) return;
      pending.delete(message.id);
      clearTimeout(job.timer);
      if (message.error) job.reject(Error(message.error.message));
      else job.resolve(message.result);
    };
    const send = (method,params={}) => new Promise((resolve,reject)=>{
      const id = ++sequence;
      const timer = setTimeout(()=>{pending.delete(id);reject(Error('Chrome timeout '+method));},12000);
      pending.set(id,{resolve,reject,timer});
      ws.send(JSON.stringify({id,method,params}));
    });
    const evaluate = async (expression) => {
      const output=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (output.exceptionDetails) throw Error(output.exceptionDetails.exception?.description || output.exceptionDetails.text);
      return output.result.value;
    };
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,mobile:false,deviceScaleFactor:1});
    await send('Page.navigate',{url:address+'#system/users'});
    let loaded = false;
    for (let i=0;i<40;i++) {
      loaded = await evaluate("typeof opOperationsPage === 'function' && document.body.innerText.includes('用户列表')");
      if (loaded) break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.ok(loaded,'Operations user page opens');
    const completed = await evaluate(`(async()=>{
      const passed=[];
      const q=(selector)=>document.querySelector(selector);
      const wait=()=>new Promise(resolve=>setTimeout(resolve,120));
      const go=async(path)=>{location.hash=path; await wait();};
      const check=(yes,label)=>{
        if (!yes) throw Error(label+' · '+(q('.fin-form-error')?.textContent||q('#toast')?.textContent||''));
      };
      const click=(label,root=document)=>{
        const control=[...root.querySelectorAll('button,a')].find(item=>item.textContent.trim()===label);
        check(control,'找不到 '+label);
        control.click();
      };
      const save=async(data={})=>{
        for(const [key,value] of Object.entries(data)) {
          const field=q('#fin-form [name='+key+']');
          check(field,'找不到字段 '+key);
          if(field.type==='checkbox') field.checked=value; else field.value=value;
        }
        q('#fin-form').requestSubmit();
        await wait();
      };
      const upload=async(name)=>{
        click('上传并进入审核');
        const transfer=new DataTransfer();
        transfer.items.add(new File(['%PDF-1.4 demo'],name,{type:'application/pdf'}));
        q('#fin-form [name=files]').files=transfer.files;
        await save({student:'D2026002',folder:'Applications'});
        return OP_FILE_REVIEWS[0];
      };
      click('新建用户');
      await save({name:'第四批演示员工',username:'new.op.qa',email:'mock@example.test',password:'fictional-pass-2026'});
      const user=opAccounts.find(row=>row.username==='new.op.qa');
      check(user?.temporaryPassword,'临时密码标记');
      passed.push('新建用户、回读临时改密标记');
      click('编辑角色与权限');
      await save({active:'no'});
      check(!user.active&&user.sessionVersion===1,'权限页停用保留会话版本');
      await go('system/users');
      const row=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('new.op.qa'));
      click('启用',row);
      await save();
      const activeRow=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('new.op.qa'));
      click('停用',activeRow);
      await save();
      check(!user.active&&user.sessionVersion===2,'专用停用结束会话');
      passed.push('权限页停用与专用停用的会话差异');
      await go('files/list');
      const session=await upload('模拟资料.pdf');
      check(session?.status==='NeedsReview','文件待审核');
      click('审核本批文件');
      await save();
      const id=session.items[0].documentId;
      check(stuDetail('D2026002').documents.some(doc=>doc.id===id),'学生档案回读同一文档');
      await go('files/list');
      const cancelled=await upload('模拟取消文件.pdf');
      click('取消剩余审核');
      await save();
      check(cancelled.status==='Cancelled'&&!stuDetail('D2026002').documents.some(doc=>doc.name==='模拟取消文件.pdf'),'取消不入档');
      passed.push('文件暂存、确认及取消与学生档案保持一致');
      await go('files/list/'+id);
      click('标记重命名');
      await save({suggestion:'建议名称.pdf',reason:'演示'});
      const marker=OP_FILE_MARKERS[0];
      check(marker?.status==='Active'&&opFileEntry(id).doc.name==='模拟资料.pdf','标记不动原件');
      click('标记已处理');
      await save();
      check(marker.status==='Processed'&&opFileEntry(id).doc.name==='模拟资料.pdf','已处理保留原件');
      passed.push('标记与已处理均保留原文件');
      await go('system/settings');
      click('保存表单入口地址');
      await save({url:'ftp://no.example.test'});
      check(q('.fin-form-error')?.textContent.includes('HTTP'),'基址校验');
      await save({url:'https://new-family.example.test/'});
      check(opParentPublicBase()==='https://new-family.example.test'&&document.body.textContent.includes(opParentPublicBase()),'基址回读');
      passed.push('家长端基址拒绝非法协议并回读新配置');
      click('保存 Drive 设置');
      await save({clientId:'demo-client',clientSecret:'demo-secret'});
      click('连接或重新连接');
      await save({result:'mismatch'});
      check(q('.fin-form-error')?.textContent.includes('不匹配'),'OAuth 回调拒绝');
      await save({result:'success'});
      check(OP_SETTINGS.drive.refreshToken&&OP_SETTINGS.drive.connection==='已连接','Drive 连接');
      click('检查 Drive 连接');
      await save({result:'expired'});
      check(OP_SETTINGS.drive.tested.includes('刷新'),'短期凭据刷新');
      passed.push('Drive 回调校验、连接与短期凭据刷新');
      await go('system/health');
      click('运行演示检查');
      await save({mode:'public'});
      check(document.body.textContent.includes('自动恢复监控 正常'),'外链故障低于监控层');
      passed.push('外链故障与自动恢复监控独立');
      await go('system/audit');
      check(document.body.textContent.includes('file_marker_marked_processed'),'管理员全局审计');
      state.role='经理'; delete state.opAccountId;
      await go('files/list/'+id);
      check(document.body.textContent.includes('file_marked_PendingRename'),'对象日志有其他用户');
      await go('system/audit');
      check(!document.body.textContent.includes('file_marked_PendingRename'),'非管理员仅本人');
      passed.push('文件范围日志与全局本人审计权限');
      state.role='管理员';
      return passed;
    })()`);
    outcome.push(...completed.map((name)=>({name,viewport:'1440×900',status:'通过'})));
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
    assert.equal(await evaluate(`(async()=>{
      location.hash='files/list';
      await new Promise(resolve=>setTimeout(resolve,160));
      return document.documentElement.scrollWidth<=innerWidth && document.body.innerText.includes('学生文件');
    })()`),true);
    outcome.push({name:'手机文件列表可读且无整页横向溢出',viewport:'390×844',status:'通过'});
    const report={variant:address===standalone?'standalone':'directory',outcome};
    console.log(JSON.stringify(report,null,2));
    if (process.env.CRM_OP_QA_EVIDENCE === '1') {
      fs.writeFileSync(path.resolve(__dirname,'../docs/fourth-intake/operations-browser-'+report.variant+'.json'),
        JSON.stringify(report,null,2)+'\n');
    }
  } finally {
    ws.close();
    await fetch(endpoint+'/json/close/'+id).catch(()=>{});
  }
}

verify().catch(error=>{console.error(error);process.exitCode=1;});
