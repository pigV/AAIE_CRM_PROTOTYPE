'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const root = path.resolve(__dirname,'..');
const endpoint = process.env.CRM_CASE_QA_CDP || 'http://127.0.0.1:9229';
const preview = process.env.CRM_CASE_QA_PREVIEW || 'http://127.0.0.1:9137/index.html';
const offline = pathToFileURL(path.join(root,'crm-redesign-demo.html')).href;

const exercise = String.raw`(async()=>{
  const q=(s)=>document.querySelector(s);
  const ensure=(ok,message)=>{if(!ok) throw Error(message+' · '+(q('.admit-error')?.textContent || q('#toast')?.textContent || ''));};
  const checks=[];
  const main=()=>q('main')?.innerText || '';
  const wait=()=>new Promise(resolve=>setTimeout(resolve,45));
  const go=async locationPath=>{ location.hash=locationPath; await wait(); };
  studentTransferIntakeFixtures();
  const student=studentById('D-TR-TAKEOVER'), detail=stuDetail(student.id);
  const contract=studentTransferIntakeGenerate(student,detail,'PF-D-TR-TAKEOVER');
  finSaveSignedUpload(student,detail,contract,{name:'case-source.pdf',size:12},true);
  finArchiveStaffContract(student,detail,contract,'success');
  const cycle=studentTransferIntakeCreate(student,detail,contract.id,{
    acknowledgeSchool:'yes',currentSchoolName:'虚构当前校',currentYearLevel:'Year 9',applicationYearLevel:'Year 10',
    year:'2027',term:'Term 1',targetSchool:'Hawthorn Grammar',secondTargetSchool:'Silvergum College',
  },'transfer-browser');
  const casePath='casework/transfer/'+student.id+'/'+cycle.id;
  const ctx=()=>aaieAdmissionContext(student.id,String(cycle.id));
  const record=ctx().record;
  const [branch,alternate]=record.branches;
  await go(casePath);
  ensure(q('[data-transfer-case]') && q('[data-transfer-action=complete]').disabled,'缺少初始门槛');
  async function submit(selector,values={}) {
    const form=q(selector);
    ensure(form,'Missing form '+selector);
    for (const [key,value] of Object.entries(values)) {
      const input=form.elements.namedItem(key);
      ensure(input,'Missing field '+key);
      if (input.type==='file') {
        const data=new DataTransfer();
        data.items.add(new File(['%PDF-1.4\n'+value],value,{type:'application/pdf'}));
        input.files=data.files;
      } else if (input.type==='checkbox') input.checked=value;
      else input.value=value;
    }
    form.requestSubmit();
    await wait();
  }
  async function action(name,values={},branchId='',id='',kind='',error) {
    const button=q('[data-transfer-action="'+name+'"][data-transfer-branch="'+branchId+'"][data-transfer-id="'+id+'"][data-transfer-kind="'+kind+'"]');
    ensure(button && !button.disabled,'Missing '+name);
    button.click();
    await submit('#transfer-case-form',values);
    if (error) {
      ensure(error.test(q('.admit-error')?.textContent || ''),'Expected rejected action '+name);
      q('dialog [data-action="close-dialog"]').click();
    } else ensure(!q('dialog').open,'Could not save '+name);
  }
  const offerFile=(name)=>({original:name,course:'Year 10',deposit:'2000',reviewType:'SignedOffer',ack:true});
  const receipt=(name,amount)=>({original:name,amount,date:aaieIntakeDay(),ack:true});
  await action('offer-file',{...offerFile('to-review.pdf'),reviewType:'Offer',date:aaieIntakeDay()},alternate.id);
  const pendingOffer=record.offers.at(-1);
  const reminder=()=>integrationWorkbenchReminders().find(row=>row.row.student.id===student.id && row.row.source===pendingOffer);
  ensure(reminder()?.assignee==='OP-003','初始待办未按照案件负责人指派');
  await action('assign',{kind:'owner',user:'OP-002'});
  ensure(reminder()?.assignee==='OP-002','待办未随转学负责人变更');
  await go('transfer');
  const roster=[...document.querySelectorAll('main tr')].find(row=>row.innerText.includes(student.id));
  ensure(roster?.innerText.includes('演示经理'),'案件名册未显示新的负责人');
  await go(casePath);
  await action('offer-file',offerFile('target-v1.pdf'),branch.id);
  const prior=record.offers.at(-1);
  await action('offer-replace',{...offerFile('target-v2.pdf'),reason:'新版录取'},branch.id,prior.id);
  const offer=record.offers.at(-1);
  await action('offer-valid',{ack:true},branch.id,offer.id);
  await action('offer-accept',{ack:true},branch.id,offer.id);
  ensure(prior.validity==='historical' && main().includes(prior.file) && (await prior.original.blob.text()).includes('target-v1.pdf'),'Offer 版本或原件丢失');
  ensure(!q('[data-transfer-action=payment-requirement][data-transfer-branch="'+alternate.id+'"]'),'错误分支可建付款要求');
  checks.push('A03 Offer 分支专用审核、替换、原件与历史');
  await action('payment-requirement',{kind:'deposit'},branch.id);
  const req=stuTransferCaseState(ctx()).requirements.at(-1);
  await action('payment-amount',{amount:'2300',reason:'校方调整'},branch.id,req.id);
  await action('payment-proof',receipt('partial.pdf','1300'),branch.id,req.id);
  await action('payment-status',{result:'paid'},branch.id,req.id,'',/不足/);
  ensure(!q('[data-transfer-action=admission-file]'),'部分付款开放 CoE');
  await action('payment-replace',{...receipt('full.pdf','2300'),reason:'全额凭证'},branch.id,req.id);
  await action('payment-status',{result:'paid'},branch.id,req.id);
  await action('admission-file',{original:'coe.pdf',reference:'COE-A',date:aaieIntakeDay(),ack:true},branch.id);
  await action('payment-detach',{reason:'复核原件'},branch.id,req.id);
  ensure(main().includes('历史凭证') && !q('[data-transfer-action=admission-file]'),'解绑未收紧 CoE 门槛');
  await action('payment-proof',receipt('verified.pdf','2300'),branch.id,req.id);
  await action('payment-status',{result:'paid'},branch.id,req.id);
  checks.push('A04 金额更正、部分拒绝、全额和历史凭证解绑');
  await action('arrangement',{result:'existing',source:'原保单',reason:'已有覆盖'},'','','oshc');
  await action('arrangement-evidence',{reason:'旧凭据',original:'old-policy.pdf'},'','','oshc');
  await action('arrangement',{result:'updated',source:'新保单',reason:'续保'},'','','oshc');
  await action('arrangement-evidence',{reason:'覆盖期更新',original:'new-policy.pdf'},'','','oshc');
  await action('arrangement',{result:'not_applicable',reason:'和家人同住'},'','','accommodation');
  await action('arrangement',{result:'pending',reason:'待收签证证据'},'','','visa');
  ensure(main().includes('原保单') && main().includes('历史证据') && main().includes('新保单'),'未保留安排历史');
  checks.push('A05 沿用、更新、待核对、不适用及安排证据版本');
  await action('pause',{reason:'等待回复'});
  ensure(!q('[data-transfer-action=offer-file]') && main().includes('已暂停'),'暂停后仍可写');
  await action('resume');
  await action('assign',{kind:'owner',user:'OP-003'});
  await action('assign',{kind:'collaborator',user:'OP-002'});
  await action('assign',{kind:'watcher',user:'OP-007'},'','','',/有转学分派权限/);
  await action('assign',{kind:'watcher',user:'OP-002'});
  await action('assign',{kind:'watcher',user:'OP-002'},'','','',/已有/);
  const role=(name)=>{q('#role').value=name; q('#role').dispatchEvent(new Event('change',{bubbles:true}));};
  role('只读');
  ensure(!q('[data-transfer-action=assign]') && !q('[data-transfer-action=offer-file]') && main().includes('陈顾问'),'观察权限或负责人错误');
  role('顾问');
  ensure(q('[data-transfer-action=offer-file]'),'新负责人未获得权限');
  await action('academic',{original:'school-report.pdf',reason:'核对本轮学业材料'});
  await go('admissions/'+student.id+'/enrolment/'+cycle.id);
  q('[data-admission-action=schedule]').click();
  await submit('#admission-form',{school:branch.name,date:aaieIntakeDay(),note:'学习关系已核对'});
  ensure(!q('dialog').open,'未登记同轮待入读学籍');
  await go(casePath);
  await action('complete',{ack:true});
  role('管理员');
  await action('undo-completion',{ack:true,reason:'补核安排'});
  await action('complete',{ack:true});
  await action('archive',{reason:'复查完成'});
  ensure(main().includes('已归档') && !q('[data-transfer-action=undo-completion]'),'归档仍允许撤销完成');
  await action('unarchive');
  await action('undo-completion',{ack:true,reason:'复核完成关系'});
  await action('offer-file',offerFile('alternate.pdf'),alternate.id);
  const alternateOffer=record.offers.at(-1), pastAcceptance=aaieAdmissionFinal(record);
  await action('offer-valid',{ack:true},alternate.id,alternateOffer.id);
  await action('offer-accept',{ack:true,reason:'切换目标',resetPayment:true},alternate.id,alternateOffer.id);
  ensure(pastAcceptance.status==='superseded' && aaieAdmissionFinal(record).branchId===alternate.id &&
    !q('[data-transfer-action=admission-file]') && main().includes('历史要求'),'切换分支挪用了旧付款或缺少历史');
  await action('fail',{reason:'学生撤回后关闭'});
  await action('archive');
  ensure(main().includes('已归档') && main().includes('演示管理员') && main().includes('陈顾问'),'案件审批或历史操作人缺失');
  checks.push('A06 暂停、恢复、完成、撤销、失败、归档和复查');
  checks.push('A07 负责人、协作人、观察人、名册、待办、去重、越权与历史身份');
  await go('dashboard'); await go(casePath);
  ensure(main().includes('历史凭证') && main().includes('已归档') && document.documentElement.scrollWidth<=innerWidth,'离开回读或响应式溢出');
  return {checks,student:student.id,cycle:cycle.id,width:innerWidth,history:stuTransferCaseState(ctx()).events.length};
})()`;

async function main() {
  const created=await fetch(endpoint+'/json/new?about:blank',{method:'PUT'});
  assert.ok(created.ok);
  const {id,webSocketDebuggerUrl}=await created.json();
  const socket=new WebSocket(webSocketDebuggerUrl);
  const commands=new Map(), runtimeErrors=[];
  let seq=0;
  socket.onmessage=({data})=>{
    const reply=JSON.parse(data);
    if (reply.method==='Runtime.exceptionThrown') runtimeErrors.push(reply.params.exceptionDetails.text);
    const command=commands.get(reply.id);
    if (!command) return;
    clearTimeout(command.timeout);
    commands.delete(reply.id);
    if (reply.error) command.reject(Error(reply.error.message));
    else command.resolve(reply.result);
  };
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const request=++seq;
    const timeout=setTimeout(()=>reject(Error('CDP timeout '+method)),20000);
    commands.set(request,{resolve,reject,timeout});
    socket.send(JSON.stringify({id:request,method,params}));
  });
  async function evaluate(expression) {
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  try {
    await new Promise((resolve,reject)=>{socket.onopen=resolve; socket.onerror=reject;});
    await send('Runtime.enable');
    const results=[];
    for (const [variant,address,width] of [['目录版',preview,1440],['单文件版',offline,390]]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:920,deviceScaleFactor:1,mobile:width===390});
      await send('Page.navigate',{url:address+'#dashboard'});
      let loaded=false;
      for (let wait=0;wait<60&&!loaded;wait++) {
        await new Promise(resolve=>setTimeout(resolve,75));
        loaded=await evaluate("typeof studentTransferIntakeCreate==='function' && typeof stuTransferCaseCommand==='function' && !!document.querySelector('main')");
      }
      assert.ok(loaded,variant+' transfer module loaded');
      results.push({variant,...await evaluate(exercise)});
    }
    assert.deepEqual(runtimeErrors,[]);
    const evidence=path.join(root,'docs','student-case-closure');
    fs.mkdirSync(evidence,{recursive:true});
    fs.writeFileSync(path.join(evidence,'transfer-browser-results.json'),JSON.stringify({results,runtimeErrors},null,2)+'\n');
    console.log(JSON.stringify({results,runtimeErrors},null,2));
  } finally {
    socket.close();
    await fetch(endpoint+'/json/close/'+id);
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
