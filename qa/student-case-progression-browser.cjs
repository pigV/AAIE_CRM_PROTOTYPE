'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = 'http://127.0.0.1:9137';
const cdp = process.env.PROGRESSION_CDP_URL || 'http://127.0.0.1:9246';
const artifact = process.env.PROGRESSION_ARTIFACT || 'index.html';
const evidenceDir = path.join(__dirname,'..','docs','student-case-closure');
assert.ok(['index.html','crm-redesign-demo.html'].includes(artifact),'Choose the directory or standalone prototype');

async function main() {
  const pages = await (await fetch(cdp + '/json/list')).json();
  const page = pages.find(row=>row.type === 'page' && row.url.startsWith(origin));
  assert.ok(page,'Find the local prototype tab');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen = resolve; socket.onerror = reject;});
  let sequence = 0;
  const requests = new Map();
  const exceptions = [];
  const results = [];
  socket.onmessage = ({data}) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text);
    const request = requests.get(message.id);
    if (!request) return;
    requests.delete(message.id);
    message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
  };
  const send = (method,params = {}) => new Promise((resolve,reject)=>{
    const id = ++sequence;
    requests.set(id,{resolve,reject});
    socket.send(JSON.stringify({id,method,params}));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const check = async (name,expression) => {
    assert.ok(await evaluate(expression),name);
    results.push({name,result:'PASS'});
    console.log('PASS ' + name);
  };
  const pause = () => new Promise(resolve=>setTimeout(resolve,60));
  try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:950,mobile:false,deviceScaleFactor:1});
    await send('Page.navigate',{url:origin + '/' + artifact + '?' + Date.now() + '#casework/progression/D2026003'});
    for (let attempt = 0; attempt < 50 && !await evaluate("document.querySelector('main')?.innerText.includes('升学办理 · 许安然')"); attempt++) await pause();
    await evaluate(`
      const sleep = () => new Promise(resolve=>setTimeout(resolve,35));
      const go = async hash => { location.hash = hash; await sleep(); };
      const text = () => document.querySelector('main').innerText;
      function button(label, school) {
        const area = school ? [...document.querySelectorAll('section')].find(panel=>panel.querySelector('h2')?.textContent === school) : document.querySelector('main');
        const control = [...(area?.querySelectorAll('button') || [])].find(row=>row.innerText.trim() === label);
        if (!control) throw new Error('Missing button: ' + label);
        return control;
      }
      async function submit(label,values = {},school) {
        button(label,school).click();
        const form = document.querySelector('#fin-form');
        if (!form) throw new Error('Missing form: ' + label);
        for (const [name,value] of Object.entries(values)) {
          const field = form.elements.namedItem(name);
          if (!field) throw new Error('Missing field: ' + name);
          if (field.type === 'file') {
            const transfer = new DataTransfer();
            transfer.items.add(new File(['%PDF-1.4 ' + value],value,{type:'application/pdf'}));
            field.files = transfer.files;
          } else if (field.type === 'checkbox') {
            field.checked = value;
          } else field.value = value;
        }
        form.requestSubmit();
        await sleep();
        return document.querySelector('.fin-form-error:not([hidden])')?.innerText || '';
      }
      const planFields = {businessType:'school_progression',currentSchool:'Harbourview College',currentYear:'Year 9',
        graduation:'2026-12-01',targetSchool:'Northbank Secondary College',courseType:'secondary',course:'Year 10',start:'2027-02-01'};
      const readRole = value => {
        const selected = document.querySelector('#role');
        selected.value = value;
        selected.dispatchEvent(new Event('change',{bubbles:true}));
      };
      const close = () => document.querySelector('[data-action=close-dialog]').click();
    `);
    await check('已有事实的活动转学周期拒绝升学建案',`(async()=>{ const failure = await submit('新建升学记录',planFields);
      close(); return /仍有活动周期/.test(failure) && !stuDetail('D2026003').progressionCases?.length; })()`);
    await check('只读账号看历史入口且无建案动作',`(async()=>{ await go('casework/progression/D2026007'); readRole('只读');
      const result = text().includes('申请轮次与草稿') && !text().includes('新建升学记录');
      readRole('管理员'); return result; })()`);
    await check('缺合同允许建草稿但拒绝激活，取消保留原因',`(async()=>{ await submit('建立升学草稿',planFields);
      const failure = await submit('激活升学'); close();
      await submit('取消升学草稿',{reason:'测试取消草稿'});
      return /合同/.test(failure) && text().includes('测试取消草稿') && text().includes('已停用'); })()`);
    await check('合同待签章不允许绑定，完成后建立并激活指定合同的草稿',`(async()=>{
      const detail = stuDetail('D2026007');
      const source = {id:'LOCAL-PROGRESSION-BROWSER',contract_type:'LocalStudentApplicationContract',status:'ParentSigned',fee:'1200.00',discount:'0.00'};
      detail.contracts.push(source); render();
      await submit('建立升学草稿',{...planFields,sourceId:source.id});
      const unsigned = await submit('关联升学合同',{sourceId:source.id}); close();
      finUpdateContractStatus(studentById('D2026007'),detail,source,'FullyExecuted');
      const binding = await submit('关联升学合同',{sourceId:source.id});
      const activation = await submit('激活升学');
      return /签章/.test(unsigned) && !binding && !activation && location.hash.endsWith('/D2026007/2') && text().includes('合同已完成');
    })()`);
    await check('材料阶段核对成绩单与必需材料，并新增第二目标和分段',`(async()=>{
      await submit('推进至准备材料');
      await submit('核对最新成绩单',{file:'成绩单.pdf'});
      await submit('添加申请材料',{name:'护照',required:'yes'});
      await submit('核对材料',{file:'护照.pdf'});
      await submit('添加路径分段',{targetSchool:'Northbank Secondary College',courseType:'secondary',course:'Year 10',start:'2027-02-01',end:'2027-12-10'});
      await submit('添加目标学校',{targetSchool:'Hawthorn Grammar',courseType:'secondary',course:'Year 11',start:'2027-02-01'});
      return text().includes('成绩单.pdf') && text().includes('护照.pdf') && text().includes('Hawthorn Grammar') && text().includes('分段升学路径');
    })()`);
    await check('两校独立录取、签回和付款；缺第二校 CoE 阻止完成',`(async()=>{
      for (const school of ['Northbank Secondary College','Hawthorn Grammar']) {
        await submit('确认最终目标',{},school);
        await submit('登记 Offer',{file:'同名Offer.pdf',offerType:'unconditional'},school);
        await submit('接受 Offer',{},school);
        await submit('确认已签 Offer',{file:'同名签回.pdf'},school);
        await submit('登记无需付款',{reason:'学校无押金要求'},school);
      }
      await submit('确认CoE',{file:'CoE.pdf'},'Northbank Secondary College');
      await submit('确认新 OSHC 保单',{file:'保单.pdf'});
      await submit('核对当前就读学校',{school:'Harbourview College',date:'2026-01-29',reason:'在读证明'});
      await submit('建立学校转换',{targetId:'1',date:'2027-02-01',reason:'已核对开学日期'});
      return button('确认升学办理完成').disabled && text().includes('Hawthorn Grammar · CoE尚未确认') &&
        !text().includes('Northbank Secondary College · CoE尚未确认');
    })()`);
    await check('撤销第二目标立即重算，重新确认后补证并完成',`(async()=>{
      await submit('撤销最终目标',{},'Hawthorn Grammar');
      if (button('确认升学办理完成').disabled) return false;
      await submit('确认最终目标',{},'Hawthorn Grammar');
      if (!button('确认升学办理完成').disabled) return false;
      await submit('确认CoE',{file:'CoE.pdf'},'Hawthorn Grammar');
      await submit('确认升学办理完成',{reason:'两校材料核对完成'});
      const caseItem = stuDetail('D2026007').progressionCases[1];
      return text().includes('业务周期仍开启') && caseItem.targets[0].documents.at(-1).id !== caseItem.targets[1].documents.at(-1).id;
    })()`);
    await check('录取与入学显示同轮两个最终目标和只读专属证据',`(async()=>{
      await go('admissions/D2026007/offers/2');
      return text().includes('本轮升学工作区') && text().includes('Northbank Secondary College') &&
        text().includes('Hawthorn Grammar') && text().includes('同名签回.pdf') &&
        document.querySelector('a[href="#casework/progression/D2026007/2"]') &&
        ![...document.querySelectorAll('main button')].some(row=>row.textContent.trim()==='登记 Offer');
    })()`);
    await check('仅有付款模块的财务账号无法通过录取页查看升学附件',`(async()=>{
      readRole('财务');
      const result = text().includes('当前账号无权查看本轮升学记录') && !text().includes('同名签回.pdf');
      readRole('管理员');
      return result;
    })()`);
    await check('完成后关闭并开新轮，历史保留且原轮只读',`(async()=>{
      await go('casework/progression/D2026007/2');
      await submit('完成并关闭升学业务',{outcome:'completed',reason:'无需继续签证'});
      await go('casework/progression/D2026007');
      await submit('新建升学记录',{...planFields,businessType:'higher_education',targetSchool:'Yarra University',course:'Bachelor',courseType:'bachelor'});
      if (!location.hash.endsWith('/D2026007/3') || !text().includes('高等教育升学无需合同')) return false;
      await go('casework/progression/D2026007/2');
      return text().includes('两校材料核对完成') && text().includes('Hawthorn Grammar') &&
        ![...document.querySelectorAll('main button')].some(row=>row.textContent.trim()==='确认最终目标');
    })()`);
    await check('旧版 D2026005 升学入口仍可打开',`(async()=>{ await go('case/progression/D2026005/overview');
      return text().includes('顾思远') && text().includes('升学'); })()`);
    await check('只接管无事实首轮；激活草稿需明确确认并保留历史首轮',`(async()=>{
      await go('casework/transfer/D2026003');
      await go('casework/progression/D-TR-BLOCKED');
      const higher = {...planFields,businessType:'higher_education',targetSchool:'Yarra University',course:'Bachelor',courseType:'bachelor'};
      const conflict = await submit('新建升学记录',higher); close();
      await go('casework/progression/D-TR-TAKEOVER');
      await submit('建立升学草稿',higher);
      const unchecked = await submit('激活升学'); close();
      await submit('激活升学',{takeover:true});
      const detail = stuDetail('D-TR-TAKEOVER');
      return /仍有活动周期/.test(conflict) && /请确认结束/.test(unchecked) &&
        detail.cycles.length===2 && detail.cycles[0].outcome==='superseded_by_progression' &&
        detail.cycles[1].type==='progression' && detail.cycles[1].status==='active';
    })()`);
    if (artifact === 'index.html') {
      await evaluate(`(async()=>{await go('casework/progression/D2026007/2');
        [...document.querySelectorAll('h2')].find(heading=>heading.textContent==='目标学校与录取').scrollIntoView({block:'start'});
      })()`);
      const image = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      fs.mkdirSync(evidenceDir,{recursive:true});
      fs.writeFileSync(path.join(evidenceDir,'progression-desktop.png'),Buffer.from(image.data,'base64'));
    }
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
    await check('手机宽度能回查本轮证据与历史',`(async()=>{ await go('casework/progression/D2026007/2');
      const main=document.querySelector('main'); return text().includes('CoE.pdf') && main.scrollWidth <= main.clientWidth; })()`);
    assert.deepEqual(exceptions,[]);
    const browser = await send('Browser.getVersion');
    fs.mkdirSync(evidenceDir,{recursive:true});
    const evidenceFile = artifact === 'index.html' ? 'progression-browser-directory.json' : 'progression-browser-standalone.json';
    fs.writeFileSync(path.join(evidenceDir,evidenceFile),JSON.stringify({
      artifact,browser:browser.product,ranAt:new Date().toISOString(),
      desktop:{width:1440,height:950},mobile:{width:390,height:844},
      simulation:'Source contract seeded as ParentSigned then advanced through the existing simulated signing-status service. Files supplied as synthetic test uploads. No production services or data.',
      results,exceptions,
    },null,2) + '\n');
  } finally {
    socket.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
