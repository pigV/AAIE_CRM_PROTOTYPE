'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const endpoint = process.env.CRM_REVIEW_QA_CDP || 'http://127.0.0.1:9229';
const variant = process.env.CRM_REVIEW_QA_VARIANT || 'directory';
const url = variant==='standalone' ? pathToFileURL(path.resolve(__dirname,'../crm-redesign-demo.html')).href
  : process.env.CRM_REVIEW_QA_URL || 'http://127.0.0.1:9137/index.html';

async function main() {
  const opened = await fetch(endpoint+'/json/new?about:blank',{method:'PUT'});
  assert.ok(opened.ok);
  const {id,webSocketDebuggerUrl}=await opened.json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  try {
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    const pending=new Map();
    let sequence=0;
    ws.onmessage=({data})=>{
      const response=JSON.parse(data);
      const job=pending.get(response.id);
      if (!job) return;
      pending.delete(response.id);
      clearTimeout(job.timer);
      if (response.error) job.reject(Error(response.error.message));
      else job.resolve(response.result);
    };
    const send=(method, params={})=>new Promise((resolve,reject)=>{
      const id=++sequence;
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('Chrome timeout: '+method));},12000);
      pending.set(id,{resolve,reject,timer});
      ws.send(JSON.stringify({id,method,params}));
    });
    const evaluate=async(expression)=>{
      const response=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
      return response.result.value;
    };
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,mobile:false,deviceScaleFactor:1});
    await send('Page.navigate',{url:url+'#files/list'});
    let ready=false;
    for(let attempt=0;attempt<40&&!ready;attempt++){
      ready=await evaluate("typeof aaieAdmissionReviewFile==='function' && document.body.innerText.includes('学生文件')");
      if (!ready) await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.ok(ready,'File management and integration functions loaded');
    const result=await evaluate(`(async()=>{
      const checks=[];
      const q=selector=>document.querySelector(selector);
      const wait=()=>new Promise(resolve=>setTimeout(resolve,150));
      const go=async route=>{location.hash=route;await wait();};
      const check=(value,message)=>{if(!value)throw Error(message+' · '+(q('.fin-form-error')?.textContent||q('.admit-error')?.textContent||q('#toast')?.textContent||''));};
      const click=label=>{
        const control=[...document.querySelectorAll('a,button')].find(button=>button.textContent.trim()===label);
        check(control,'找不到 '+label);control.click();
      };
      const submit=async(values={},form='#fin-form')=>{
        for(const [key,value] of Object.entries(values)){
          const field=q(form+' [name='+key+']');
          check(field,'找不到字段 '+key);
          if(field.type==='checkbox')field.checked=value;else field.value=value;
        }
        q(form).requestSubmit();
        await wait();
      };
      const stage=async(name,folder,student='D2026002')=>{
        await go('files/list');click('上传并进入审核');
        const items=new DataTransfer();
        items.items.add(new File(['%PDF-1.4 demo'],name,{type:'application/pdf'}));
        q('#fin-form [name=files]').files=items.files;
        await submit({student,folder});
        const batch=OP_FILE_REVIEWS[0];
        check(batch?.items[0].name===name && batch.status==='NeedsReview','只暂存文件');
        return batch;
      };
      const student='D2026002';
      const context=aaieAdmissionContext(student,'1');
      const batch=await stage('集成验证 Offer.pdf','Offer');
      click('审核本批文件');await submit();
      check(q('.fin-form-error')?.textContent.includes('学校') && context.record.offers.length===0,'缺目标不保存');
      const school=q('#fin-form select[name=school_1]').options[1].value;
      await submit({type_1:'SignedOffer',school_1:school,course_1:'Year 8',date_1:'2026-12-10'});
      const offer=context.record.offers[0];
      check(offer.documentId===batch.items[0].documentId && !!offer.signedFile&&!aaieAdmissionFinal(context.record),'已签文件不自动接受');
      checks.push('Offer 确认校验并写共享记录，未自动接受');
      click('查看本轮记录 #'+offer.id);
      await wait();
      click('设为最终 Offer');
      await submit({ack:true},'#admission-form');
      const final=aaieAdmissionFinal(context.record);
      check(final?.offerId===offer.id,'同一 Offer 设为最终');
      const payment=await stage('集成验证付款.pdf','Payments');
      click('审核本批文件');
      await submit({date_1:'2026-12-10',amount_1:'2450',currency_1:'AUD'});
      const paid=context.record.payments.at(-1);
      check(paid.finalId===final.id&&paid.offerId===offer.id&&final.paid===paid.id&&paid.documentId===payment.items[0].documentId,'精确付款归属');
      checks.push('付款审核更新当前 Offer 的付款事实');
      const badCoe=await stage('身份待核 CoE.pdf','COE + OSHC');
      click('审核本批文件');
      await submit({school_1:school,date_1:'2027-02-01'});
      check(badCoe.status==='Confirmed'&&context.record.documents.at(-1).finalId===undefined,'不匹配不推进 CoE 事实');
      const coe=await stage('已核 CoE.pdf','COE + OSHC');
      click('审核本批文件');
      await submit({school_1:school,date_1:'2027-02-01',identity_1:true});
      check(context.record.documents.at(-1).finalId===final.id&&context.record.documents.at(-1).documentId===coe.items[0].documentId,'CoE 精确归属');
      checks.push('CoE 材料归档与最终录取确认分别校验');
      click('查看归档');await wait();
      check(document.body.innerText.includes('Offer / 最终录取') && document.body.innerText.includes('#'+final.id),'附件可追最终录取');
      const cancelled=await stage('取消测试.pdf','Payments');
      await go('files/list');
      state.role='顾问';delete state.opAccountId;
      await go('files/review/'+cancelled.id);
      check(![...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='审核本批文件'),'无付款审核权限拒绝直达');
      state.role='管理员';render();
      click('取消剩余审核'); await submit();
      check(cancelled.status==='Cancelled'&&context.record.payments.length===1,'取消不生成付款');
      checks.push('业务权限与暂存隔离，取消保留原有记录');
      const transfer=await stage('通用入口转学 Offer.pdf','Offer','D2026003');
      click('审核本批文件');
      await submit({type_1:'SignedOffer'});
      check(transfer.status==='NeedsReview' && q('.fin-form-error')?.textContent.includes('精确转学分支'),
        '通用文件批次缺精确转学分支时不能确认事实');
      closeDialog();
      check(!!q('a[href^="#admissions/D2026003/offers/"]'),'提供本轮转学办理入口');
      checks.push('转学批次可以暂存，通用入口不越过精确分支门槛');
      return checks;
    })()`);
    assert.equal(result.length,5);
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
    assert.equal(await evaluate(`(async()=>{location.hash='files/review';await new Promise(resolve=>setTimeout(resolve,200));
      return document.documentElement.scrollWidth<=innerWidth&&document.body.innerText.includes('审核批次');})()`),true);
    result.push('手机可回看带业务记录的审核批次');
    const evidence={variant,status:'通过',checks:result};
    console.log(JSON.stringify(evidence,null,2));
    if(process.env.CRM_REVIEW_QA_EVIDENCE==='1') {
      fs.writeFileSync(path.resolve(__dirname,'../docs/integration-acceptance/file-review-browser-'+variant+'.json'),JSON.stringify(evidence,null,2)+'\n');
    }
  } finally {
    ws.close();
    await fetch(endpoint+'/json/close/'+id).catch(()=>{});
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
