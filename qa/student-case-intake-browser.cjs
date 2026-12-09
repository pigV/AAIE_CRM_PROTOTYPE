'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const cdp = process.env.CRM_CASE_QA_CDP || 'http://127.0.0.1:9229';
const preview = process.env.CRM_CASE_QA_PREVIEW || 'http://127.0.0.1:9137/index.html';
const offline = pathToFileURL(path.join(__dirname,'..','crm-redesign-demo.html')).href;

async function check() {
  const response = await fetch(cdp+'/json/new?about:blank',{method:'PUT'});
  assert.ok(response.ok);
  const {id,webSocketDebuggerUrl} = await response.json();
  const socket = new WebSocket(webSocketDebuggerUrl);
  const failures = [];
  const pending = new Map();
  let next = 0;
  socket.onmessage = ({data})=>{
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') failures.push(message.params.exceptionDetails.text);
    const reply = pending.get(message.id);
    if (!reply) return;
    pending.delete(message.id);
    clearTimeout(reply.timer);
    if (message.error) reply.reject(Error(message.error.message));
    else reply.resolve(message.result);
  };
  const send = (method,params={})=>new Promise((resolve,reject)=>{
    const requestId = ++next;
    const timer = setTimeout(()=>reject(Error('Chrome timeout for '+method)),12000);
    pending.set(requestId,{resolve,reject,timer});
    socket.send(JSON.stringify({id:requestId,method,params}));
  });
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  try {
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    await send('Runtime.enable');
    for (const [name,address,width] of [['directory',preview,1440],['offline',offline,390]]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===390});
      await send('Page.navigate',{url:address+'#casework/transfer/D-TR-TAKEOVER'});
      for (let tries=0; tries<50; tries++) {
        if (await evaluate("!!document.querySelector('main h1') && document.querySelector('main h1').textContent.includes('宋清越')")) break;
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      const snapshot = await evaluate(`(async()=>{
        const q = selector=>document.querySelector(selector);
        const body = ()=>q('main').innerText;
        const wait = ()=>new Promise(resolve=>setTimeout(resolve,95));
        const ensure = (ok,label)=>{if (!ok) throw Error(label+' · '+q('#toast')?.textContent+' · '+(q('[role=alert]')?.textContent || ''));};
        const click = async label=>{
          const scope = q('dialog[open]') || q('main');
          const control = [...scope.querySelectorAll('a,button')].find(node=>node.textContent.trim()===label && node.getClientRects().length);
          ensure(control,'Missing '+label);
          control.click(); await wait();
        };
        const go = async route=>{location.hash=route; await wait();};
        const submit = async (selector,values={})=>{
          const form=q(selector);
          ensure(form,'Missing form '+selector);
          for(const [key,value] of Object.entries(values)){
            const input=form.elements.namedItem(key);
            ensure(input,'Missing field '+key);
            if (input.type==='checkbox') input.checked=value;
            else input.value=value;
          }
          form.requestSubmit(); await wait();
        };
        ensure(body().includes('宋清越'),'学生详情主键');
        await click('核对来源并生成合同');
        await submit('#fin-form',{evidenceId:'PF-D-TR-TAKEOVER'});
        const contract=stuDetail('D-TR-TAKEOVER').contracts[0];
        ensure(contract?.id && body().includes(contract.id) && body().includes('AUD 2400.00'),'同一学生合同与收费依据');
        await click('打开转学合同');
        await click('生成签署链接');
        const signing=contract.signingLink;
        await click('打开家长端');
        await submit('[data-aaie-form=identify]');
        const canvas=q('canvas');
        ensure(canvas,'虚构身份后出现签名');
        const rect=canvas.getBoundingClientRect();
        for (const [type,x] of [['pointerdown',16],['pointermove',30],['pointerup',65]]) {
          canvas.dispatchEvent(new PointerEvent(type,{pointerId:1,clientX:rect.left+x,clientY:rect.top+14,bubbles:true}));
        }
        await submit('[data-aaie-form=contract-submit]',{declaration:true,archive:'success'});
        ensure(body().includes('双方签署最终版') && !contract.cycleId,'签署归档，等待关联轮次');
        await go('casework/transfer/D-TR-TAKEOVER');
        await click('建立转学案件');
        await submit('#fin-form',{deferSchool:true,applicationYearLevel:'Year 10',targetSchool:'Hawthorn Grammar'});
        ensure(location.hash.endsWith('/D-TR-TAKEOVER/2'),'返回精确转学轮次');
        const detail=stuDetail('D-TR-TAKEOVER');
        const [old,cycle]=detail.cycles;
        const fee=FIN_BILLING.cases.get('CASE-D-TR-TAKEOVER-2');
        ensure(old.outcome==='superseded_by_transfer' && cycle.transferAuthority.contractId===contract.id &&
          contract.cycleId==='2' && fee.fees.length===1 && fee.fees[0].base===240000 &&
          fee.payments.length===0 && !detail.enrolment?.current,'保留历史并精确归档，待核对学校');
        await go('portal/sign/'+signing);
        ensure(body().includes('双方签署最终版'),'建案后回读家长签署回执');
        await go('casework/transfer/D-TR-TAKEOVER');
        ensure(body().includes('已有进行中的转学记录') && body().includes(fee.fees[0].id),'重进回读收费与防重');
        await go('casework/transfer/D-TR-BLOCKED');
        ensure(body().includes('已有进行中的申请周期'),'有首轮事实拦截');
        return {contractId:contract.id,cycleId:cycle.id,feeId:fee.fees[0].id,count:detail.cycles.length};
      })()`);
      assert.equal(snapshot.count,2);
      console.log(name,JSON.stringify(snapshot));
    }
    assert.deepEqual(failures,[]);
  } finally {
    socket.close();
    await fetch(cdp+'/json/close/'+id);
  }
}

check().catch(error=>{console.error(error);process.exitCode=1;});
