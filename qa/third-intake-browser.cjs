'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const root = path.resolve(__dirname, '..');
const evidence = path.join(root, 'docs', 'third-intake');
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

const helpers = `globalThis.finQA = (() => {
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
  const close = () => click('取消');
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
      : origin + '/index.html?third=' + Date.now();
    await send('Page.navigate', {url:address + '#' + route});
    for (let i = 0; i < 60; i++) {
      let ready;
      try {
        ready = await evaluate("typeof finBillingPage==='function' && typeof finCommissionPage==='function' && typeof finContractPage==='function' && !!document.querySelector('main')");
      } catch {}
      if (ready) {
        await evaluate(helpers);
        return;
      }
      await new Promise(resolve => setTimeout(resolve,100));
    }
    throw Error('Third intake scripts were not loaded');
  };
  const viewport = (width,height,mobile) =>
    send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
  const check = async (surface, name, code) => {
    try {
      const actual = await evaluate(`(async () => { const {q,text,wait,go,pick,click,role,submit,close,error,admission}=finQA; ${code} })()`);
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
      await load(variant,'revenue');
      const desktop = variant + ' desktop';
      await check(desktop,'主页分组与正式入口',`
        const links = [...q('main').querySelectorAll('a[href^="#revenue/"]')].map(a=>a.getAttribute('href'));
        return ['cases','receipts','refunds','direct','invoices','reconciliation','invoice-templates'].every(tab=>links.includes('#revenue/'+tab)) && links.length;
      `);
      await check(desktop,'财务模块授权与合同权分开',`
        await go('revenue/access'); role('财务'); await go('revenue/cases');
        if (text().includes('无权查看')) return false;
        await go('contracts/list'); if (!text().includes('无权查看')) return false;
        await go('revenue/access'); if (!text().includes('无权查看')) return false;
        role('管理员');
        await go('revenue/access');
        const row=[...q('main table').rows].find(row=>row.cells[0].innerText==='财务');
        click('移出演示授权',row);
        role('财务');
        await go('revenue/cases'); const denied=text().includes('无权查看');
        role('管理员');
        await go('revenue/access');
        const reset=[...q('main table').rows].find(row=>row.cells[0].innerText==='财务');
        click('授予演示权限',reset);
        role('财务');
        await go('revenue/cases'); const restored=!text().includes('无权查看');
        role('管理员');
        return denied && restored && '同一财务账号由管理员撤销和恢复；合同权限独立。';
      `);
      await check(desktop,'未入试点 Admin 无法打开学校证据',`
        await go('revenue/access');
        const row=[...q('main table').rows].find(row=>row.cells[0].innerText==='管理员');
        click('移出演示授权',row);
        await go('revenue/direct/D2026-FIN01');
        const schoolDenied=text().includes('无权查看');
        await go('revenue/reconciliation/vic');
        const vicDenied=text().includes('无权查看');
        await go('revenue/master');
        const generic=text().includes('对账单');
        await go('revenue/access');
        const restore=[...q('main table').rows].find(row=>row.cells[0].innerText==='管理员');
        click('授予演示权限',restore);
        return schoolDenied && vicDenied && generic && '试点名单独立；通用一级代理仍可读';
      `);
      await check(desktop,'录取手工无文件登记直接完成付款事实',`
        await go('admissions/D2026002/offers/1');
        admission('new-offer'); await submit({school:'1',course:'Year 10',file:'FIN-OFFER.pdf',date:FIN_DATE},'admission-form');
        admission('select-offer'); await submit({ack:true},'admission-form');
        if (!aaieAdmissionFinal(aaieAdmissionContext('D2026002','1').record)) return false;
        admission('new-payment'); await submit({file:'',amount:'2500'},'admission-form');
        const row = aaieAdmissionFinal(aaieAdmissionContext('D2026002','1').record);
        return row?.paid > 0 && text().includes('手工登记') && '付款事实已更新，付款无文件';
      `);
      await check(desktop,'客户实收、收据快照与部分退款',`
        await go('revenue/cases/D2026003/1');
        click('登记收款');
        const payment={method:'au_company_account',currency:'CNY',amount:'550',base:'500',evidence:'client-bank.pdf',reference:'CLIENT-FIN-01'};
        await submit(payment);
        if (!error().includes('币种')) return false;
        await submit({...payment,currency:'AUD',amount:'549'});
        if (!error().includes('GST')) return false;
        close();
        if (!pick('登记收款')) return false;
        click('登记收款');
        await submit({...payment,currency:'AUD'});
        if (!text().includes('客户收款 PAY-') || !text().includes('client-bank.pdf')) return false;
        const saved=location.hash.slice(1);
        click('签发客户收据'); await submit({ack:true});
        const number=text().match(/RCT-2026-[0-9]{6}/)?.[0];
        if (!number) return false;
        click('登记退款');
        await submit({amount:'551',reason:'超额试填',date:FIN_DATE+'T09:00',evidence:'refund-proof.pdf'});
        if (!error().includes('可退')) return false;
        await submit({amount:'110',reason:'虚构部分退款',date:FIN_DATE+'T09:00',evidence:'refund-proof.pdf'});
        await go('revenue/refunds');
        if (!text().includes('虚构部分退款')) return false;
        await go(saved);
        if (!text().includes(number) || !text().includes('440.00')) return false;
        click('查看收据快照');
        if (!q('dialog').innerText.includes('550.00')) return false;
        close();
        return {receipt:number,received:'AUD 550.00',refund:'AUD 110.00',remainingRefund:'AUD 440.00'};
      `);
      if (variant === 'directory' && results.at(-1)?.passed) await screenshot('client-receipt-desktop.png');
      await check(desktop,'独立 500 正式收据回读实际申请人',`
        await go('revenue/cases/D2026006/1');
        if (!text().includes('500 独立学生签证续签服务费')) return false;
        click('登记收款'); await submit({method:'au_personal_account',currency:'AUD',amount:'900',base:'900',
          evidence:'visa-renewal-bank.pdf',reference:'VISA-500-01'});
        click('签发客户收据'); await submit({ack:true});
        click('查看收据快照');
        const proof=q('dialog').innerText;
        close();
        click('签证案件'); await wait();
        return proof.includes('实际签证申请人') && proof.includes('Chloe Song') && proof.includes('900.00')
          && text().includes('VISA-FIN-500.pdf') && {subclass:'500',applicant:'Chloe Song',amount:'AUD 900.00'};
      `);
      await check(desktop,'口径分开并追溯本轮 Offer 付款',`
        await go('revenue/cases/D2026002/1');
        return text().includes('2500') && text().includes('付款') && '录取证据回读原始 2500';
      `);
      await check(desktop,'同一合同旧版失败与发布版生成',`
        await go('contracts/new/D2026-FIN01'); click('进入学生合同页');
        await wait(); click('新建合同');
        await submit({generation_mode:'legacy_v6'},'stu-form');
        const issue=(q('dialog').innerText + q('#toast').innerText);
        const noInsert = stuDetail('D2026-FIN01').contracts.length===0;
        if (!noInsert || !/legacy|SQL|列|生成失败/i.test(issue)) return false;
        if (q('dialog[open]')) {
          if (!q('#stu-form')) close();
        }
        if (!q('dialog[open]')) click('新建合同');
        await submit({generation_mode:'published_v2'},'stu-form');
        const contract=stuDetail('D2026-FIN01').contracts[0];
        if (q('dialog[open]')) close();
        return contract?.templateSnapshot?.id || false;
      `);
      await check(desktop,'普通合同手动完成产生同轮应收',`
        const contract=stuDetail('D2026-FIN01').contracts[0];
        if (!contract) return false;
        await go('contracts/signing/'+contract.id);
        click('更新合同状态'); await submit({status:'FullyExecuted'});
        if (contract.status!=='FullyExecuted' || contract.finalDocument) return false;
        await go('revenue/cases/D2026-FIN01/1');
        return text().includes(contract.id) && text().includes('院校申请服务费') && {contract:contract.id,status:contract.status};
      `);
      await check(desktop,'佣金预测与申领凭证门槛',`
        await go('revenue/direct/D2026003');
        if (!text().includes('零额') || pick('预览预计佣金')) return false;
        await go('revenue/direct/D2026-FIN01');
        click('预览预计佣金'); await wait();
        if (!text().includes('3,740.00')) return false;
        click('保存预计佣金'); await wait();
        click('核对并生成申领'); await submit({confirmed:true});
        if (!error()) return false;
        close();
        for (const kind of ['agent','enrolment','paid']) {
          click('登记申领证据'); await submit({kind,verified:true,evidence:'commission-'+kind+'.pdf'});
        }
        click('核对并生成申领'); await submit({confirmed:true,gst:'exclusive'});
        return text().includes('3,740.00') && text().includes('commission-paid.pdf') && !pick('核对并生成申领');
      `);
      await check(desktop,'同主体发票签发、逐行到账与核销',`
        await go('revenue/invoices/toorak');
        click('准备发票草稿');
        const selected=q('#fin-form [name="claim"]').value;
        await submit({claim:[selected],price:'500',quantity:'1',manualGst:'exclusive',note:'财务演练 · 两行'});
        if (!text().includes('4,290.00')) return false;
        click('签发正式发票'); await submit({confirmed:true});
        const issued=location.hash.split('/').at(-1);
        if (!issued.startsWith('COM-') || pick('登记到账')) return false;
        click('确认机构收件'); await submit({confirmed:true,pdf:'institution-delivery.pdf',received:FIN_DATE});
        click('登记到账');
        const fields=[...q('#fin-form').querySelectorAll('[name^="allocate_"]')].map(el=>el.name);
        if (fields.length!==2) return false;
        await submit({confirmed:true,pdf:'bank-1.pdf',reference:'FIN-BANK-001',amount:'1000',
          [fields[0]]:'900',[fields[1]]:'0'});
        if (!error().includes('分配')) return false;
        await submit({confirmed:true,pdf:'bank-1.pdf',reference:'FIN-BANK-001',amount:'1000',
          [fields[0]]:'1000',[fields[1]]:'0'});
        if (!text().includes('部分到账') || pick('确认核销')) return false;
        click('登记到账'); await submit({confirmed:true,pdf:'bank-2.pdf',reference:'FIN-BANK-001',amount:'3290',
          [fields[0]]:'2740',[fields[1]]:'550'});
        if (!error().includes('流水')) return false;
        await submit({confirmed:true,pdf:'bank-2.pdf',reference:'FIN-BANK-002',amount:'3290',
          [fields[0]]:'2740',[fields[1]]:'550'});
        click('确认核销'); await submit({reconciled:true});
        await go('revenue/reconciliation');
        await go('revenue/invoices/'+issued);
        return text().includes('已核销') && text().includes('FIN-BANK-001') && text().includes('FIN-BANK-002')
          && {invoice:issued,total:'AUD 4,290.00',payments:['AUD 1,000.00','AUD 3,290.00'],status:'已核销'};
      `);
      if (variant === 'directory' && results.at(-1)?.passed) await screenshot('institution-invoice-desktop.png');
      await check(desktop,'一级代理导入保留对账单且无自动匹配',`
        await go('revenue/master');
        click('导入一级代理 CSV'); await submit({reference:'FIN-MASTER-2026',csv:'master-agent.csv'});
        return text().includes('FIN-MASTER-2026') && text().includes('无匹配建议') && 'CSV 已读回，自动匹配建议为零';
      `);
      await check(desktop,'维州原件重发、先到账与差额原因',`
        await go('revenue/reconciliation/vic');
        click('登记 RCTI 原件'); await submit({number:'VIC-2026-Q4-DEMO',total:'1100',matched:true,pdf:'rcti-original.pdf'});
        if (!text().includes('VIC-2026-Q4-DEMO')) return false;
        click('登记重发 PDF'); await submit({total:'1200',confirmed:true,pdf:'rcti-reissue.pdf'});
        click('登记 RCTI 银行到账'); await submit({reference:'VIC-BANK-01',amount:'200',confirmed:true});
        click('确认 RCTI'); await submit({confirmed:true});
        if (!error().includes('原因')) return false;
        await submit({confirmed:true,reason:'本次先核对教育局重发总额'});
        if (!text().includes('rcti-reissue.pdf') || !text().includes('1,000.00')) return false;
        click('rcti-original.pdf');
        const download=q('dialog a[download="rcti-original.pdf"]')?.href.startsWith('blob:');
        close();
        return download && {original:'AUD 1,100.00',current:'AUD 1,200.00',received:'AUD 200.00',remaining:'AUD 1,000.00'};
      `);
      await check(desktop,'ACT 初始发票、核定差异与最终单据',`
        await go('revenue/rules/act');
        click('核对 EC-ACT'); await submit({reference:'ACT-ELIGIBLE-1',eligible:true});
        await go('revenue/invoices/act');
        click('准备发票草稿'); await submit({claim:['ACT-FIN']});
        if (pick('签发正式发票')) return false;
        click('签发 ACT 初始发票'); await submit({initial:true});
        click('登记 ACT 书面核定'); await submit({proof:'ACT-DEMO-DECISION',agree:true,amount_0:'1600'});
        if (!error().includes('原因')) return false;
        await submit({proof:'ACT-DEMO-DECISION',agree:true,amount_0:'1600',reason_0:'教育局核定本次实际金额'});
        if (!q('a[download^="ACT-INITIAL"]') || !text().includes('ACT-DEMO-DECISION')) return false;
        click('签发正式发票'); await submit({confirmed:true});
        return text().includes('1,600.00') && location.hash.split('/').at(-1).startsWith('COM-') && '初始 PDF 留档，正式发票 AUD 1,600.00';
      `);
      await check(desktop,'NSW 禁止从估算直接开票',`
        await go('revenue/invoices/nsw');
        return !pick('准备发票草稿') && (text().includes('估算')||text().includes('申领'));
      `);
      await check(desktop,'历史收款追加凭证后确认并回查',`
        await go('revenue/historical/D2026002');
        click('新增历史收款核对');
        await submit({cycleId:'1',kind:'client_service',claimed:'1',actual:'800',agreed:'900',settled:'800',currency:'AUD',
          method:'au_personal_account',date:'2026-09-08',source:'虚构历史资金档案银行流水核对',evidence:'historical-bank.pdf'});
        if (!text().includes('historical-bank.pdf')) return false;
        click('补充历史凭证'); await submit({kind:'external_receipt',evidence:'historical-receipt.pdf'});
        click('确认历史实际收款'); await submit({ack:true});
        return text().includes('历史部分收款') && text().includes('historical-receipt.pdf') && text().includes('未生成')
          && !pick('确认历史实际收款') && '800到账，900议定，两份原件，系统收据未生成';
      `);
      await check(desktop,'发票模板版本与财务资料入口',`
        await go('revenue/invoice-templates');
        return text().includes('版本') && text().includes('财务资料');
      `);
      if (variant === 'directory') await goForScreenshot('revenue/direct/D2026-FIN01','commission-desktop.png');
      await viewport(390,844,true);
      await load(variant,'revenue/cases');
      const mobile = variant + ' mobile';
      await check(mobile,'手机档案、分区切换与宽度',`
        const picker=q('.fin-route-picker select');
        const width=document.documentElement.scrollWidth;
        return picker?.value==='revenue/cases' && width<=innerWidth && width;
      `);
      await check(mobile,'桌面专用机构发票保持受限',`
        await go('revenue/invoices');
        return text().includes('此工作区在桌面办理') && !pick('签发');
      `);
      if (variant === 'directory') {
        await goForScreenshot('revenue','finance-mobile.png');
      } else {
        await check(mobile,'离线单文件无外部请求',`
          return !q('script[src]') && performance.getEntriesByType('resource').every(item=>item.name.startsWith('blob:')||item.name.startsWith('data:'));
        `);
      }
    }
    assert.equal(runtimeErrors.length,0,runtimeErrors.join('\n'));
  } finally {
    fs.writeFileSync(path.join(evidence,'browser-results.json'),
      JSON.stringify({browser:version, date:'2026-12-09', results, runtimeErrors},null,2)+'\n');
    await browser.close();
  }
  assert.ok(results.every(row=>row.passed), 'browser failures: ' + results.filter(row=>!row.passed).map(row=>row.name).join(', '));

  async function goForScreenshot(route, filename) {
    await evaluate('finQA.go(' + JSON.stringify(route) + ')');
    await screenshot(filename);
  }
}

main().catch(error=>{console.error(error); process.exitCode=1;});
