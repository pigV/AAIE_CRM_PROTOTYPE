'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const endpoint = process.env.CRM_CONTRACT_QA_CDP || 'http://127.0.0.1:9251';
const address = process.env.CRM_CONTRACT_QA_ADDRESS || 'http://127.0.0.1:9149/index.html';

async function run() {
  const target = await fetch(endpoint + '/json/new?about:blank', {method:'PUT'});
  assert.ok(target.ok);
  const {id,webSocketDebuggerUrl} = await target.json();
  const socket = new WebSocket(webSocketDebuggerUrl);
  try {
    await new Promise((ready,fail) => {socket.onopen=ready;socket.onerror=fail;});
    let sequence = 0;
    const pending = new Map();
    socket.onmessage = ({data}) => {
      const message = JSON.parse(data);
      const job = pending.get(message.id);
      if (!job) return;
      pending.delete(message.id);
      clearTimeout(job.timeout);
      if (message.error) job.reject(Error(message.error.message));
      else job.resolve(message.result);
    };
    const send = (method,params={}) => new Promise((resolve,reject) => {
      const id = ++sequence;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(Error('No response from Chrome: ' + method));
      }, 12000);
      pending.set(id,{resolve,reject,timeout});
      socket.send(JSON.stringify({id,method,params}));
    });
    const evaluate = async (expression) => {
      const received = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (received.exceptionDetails) throw Error(received.exceptionDetails.exception?.description || received.exceptionDetails.text);
      return received.result.value;
    };
    for (const [label,url] of [
      ['directory', address],
      ['standalone', pathToFileURL(path.join(__dirname,'..','crm-redesign-demo.html')).href],
    ]) {
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await send('Page.navigate',{url:url+'#contracts/list'});
      for (let attempt=0;attempt<40;attempt++) {
        if (await evaluate("window.location.href.startsWith("+JSON.stringify(url)+") && typeof finContractPage === 'function' && !!document.querySelector('main')")) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.ok(await evaluate(`(async()=>{
        const q = selector => document.querySelector(selector);
        const wait = () => new Promise(resolve => setTimeout(resolve,110));
        const go = async route => { location.hash = route; await wait(); };
        const check = (condition, label) => {
          if (!condition) throw Error(label + ' ' + (q('#toast')?.innerText || ''));
        };
        const click = label => {
          const control = [...document.querySelectorAll('a,button')].find(item => item.textContent.trim() === label);
          check(control,'Missing ' + label);
          control.click();
        };
        const submit = async (values, form = '#fin-form') => {
          for (const [key,value] of Object.entries(values)) {
            const input = q(form + ' [name=' + key + ']');
            check(input,'Missing ' + key);
            if (input.type === 'checkbox') input.checked = value;
            else input.value = value;
          }
          q(form).requestSubmit();
          await wait();
        };
        const close = () => { if (q('dialog[open]')) closeDialog(); };
        await go('revenue');
        await go('contracts/new/D2026-FIN01');
        click('进入学生合同页');
        await wait();
        click('新建合同');
        await submit({generation_mode:'legacy_v6'}, '#stu-form');
        const detail = stuDetail('D2026-FIN01');
        check(detail.contracts.length === 0 && q('#toast').textContent.includes('unrecognized token:'), 'Legacy creates no row');
        if (!q('#stu-form')) click('新建合同');
        await submit({generation_mode:'published_v2'}, '#stu-form');
        const contract = detail.contracts[0];
        check(contract?.templateSnapshot?.id && contract.status === 'Sent', 'Published template saved and sent');
        close();
        await go('contracts/signing/'+contract.id);
        check(document.body.innerText.includes(contract.id),'Shared contract');
        const old = AAIE_INTAKE.contractLinks.find(row => row.id === contract.signingLink);
        click('撤销签署链接');
        await submit({});
        check(contract.status === 'Sent' && aaieContractLinkStatus(old) === 'Revoked','Revoke preserves status');
        click('更新合同状态');
        await submit({status:'FullyExecuted'});
        check(contract.status === 'FullyExecuted' && !contract.finalDocument,'Manual status without PDF');
        check(FIN_BILLING.cases.get('CASE-D2026-FIN01-1')?.fees.some(row => row.sourceId === contract.id),'Same-cycle fee');
        await go('templates/contracts');
        click('打开新草稿');
        await wait();
        click('编辑条款和定价');
        await submit({clause:'虚构新版条款'});
        click('发布版本');
        await submit({confirm:true});
        check(q('.fin-form-error')?.textContent.includes('门禁'),'Reject stale simulation');
        close();
        click('模拟并查看样张');
        await wait();
        close();
        click('发布版本');
        await submit({confirm:true});
        check(FIN_CONTRACT_TEMPLATES.NewInternationalStudentContract.published.endsWith('V2')
          && contract.templateSnapshot.id.endsWith('V1'),'Historical contract remains frozen');
        await go('revenue/invoice-templates');
        click('编辑版式');
        await submit({name:'演示 V2',accent:'#ffffff'});
        check(q('.fin-form-error')?.textContent.includes('强调色'),'Reject insufficient contrast');
        await submit({name:'演示 V2',accent:'#412478'});
        await wait();
        click('发布当前版');
        await submit({confirm:true});
        check(finPublishedInvoiceTemplate('example').version === 2,'Publish invoice');
        await go('revenue/invoice-templates/INV-BASE-V1');
        click('回退至此版本');
        await submit({confirm:true});
        check(finPublishedInvoiceTemplate('example').version === 1,'Restore published version');
        await go('contracts/history/' + contract.id);
        check(document.body.innerText.includes('办理记录'), 'History reads back');
        return true;
      })()`));
      console.log('PASS ' + label + ' contract generation, link revocation, same-cycle fee, contract snapshot and version gate, invoice publication and rollback');
      if (label === 'directory' && process.env.CRM_CONTRACT_QA_SCREENSHOT === '1') {
        const {cssContentSize} = await send('Page.getLayoutMetrics');
        const clip = {x:0,y:0,width:cssContentSize.width,height:cssContentSize.height,scale:1};
        const screenshot = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip});
        fs.writeFileSync(path.join(__dirname,'..','docs','third-intake','contract-history-desktop.png'),Buffer.from(screenshot.data,'base64'));
      }
      await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
      assert.equal(await evaluate(`(async()=>{location.hash='contracts/list';await new Promise(r=>setTimeout(r,150));return document.documentElement.scrollWidth<=innerWidth})()`),true);
      console.log('PASS ' + label + ' 390px contract list width');
    }
  } finally {
    socket.close();
    await fetch(endpoint + '/json/close/' + id).catch(() => {});
  }
}

run().catch(error => {console.error(error);process.exitCode=1;});
