'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const root = path.resolve(__dirname, '..');
const evidence = path.join(root, 'docs', 'student-case-closure');
const endpoint = 'http://127.0.0.1:' + (process.env.CDP_PORT || '9257');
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
  const admission = (operation,id='') => q('[data-admission-action="' + operation + '"]' + (id ? '[data-admission-id="' + id + '"]' : '')).click();
  const act = async (operation,values={},id='') => {
    admission(operation,id);
    if (q('#admission-form')) await submit(values,'admission-form');
    await wait();
  };
  const sign = () => {
    const canvas=q('canvas.aaie-signature');
    canvas.scrollIntoView({block:'center'});
    const r=canvas.getBoundingClientRect();
    for (const [type,offset] of [['pointerdown',12],['pointermove',44],['pointerup',47]]) {
      canvas.dispatchEvent(new PointerEvent(type,{pointerId:1,clientX:r.left+offset,clientY:r.top+offset/2,bubbles:true}));
    }
  };
  return {q,text,wait,go,pick,click,role,form,submit,close,error,admission,act,sign};
})()`;

async function main() {
  const browser = await openBrowser();
  const {evaluate,send} = browser;
  const version = (await (await fetch(endpoint + '/json/version')).json()).Browser;
  const load = async (variant, route) => {
    const address = variant === 'offline'
      ? pathToFileURL(path.join(root, 'crm-redesign-demo.html')).href
      : origin + '/index.html?student-case=' + Date.now();
    await send('Page.navigate', {url:address + '#' + route});
    for (let i = 0; i < 60; i++) {
      let ready;
      try {
        ready = await evaluate("typeof studentTransferIntakePage==='function' && typeof studentTransferCasePage==='function' && typeof studentProgressionCasePage==='function' && !!document.querySelector('main')");
      } catch {}
      if (ready) {
        await evaluate(helpers);
        return;
      }
      await new Promise(resolve => setTimeout(resolve,100));
    }
    throw Error('Case scripts were not loaded');
  };
  const viewport = (width,height,mobile) =>
    send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
  const check = async (surface, name, code) => {
    try {
      const actual = await evaluate(`(async () => { const {q,text,wait,go,pick,click,role,submit,close,error,admission,act,sign}=opQA; ${code} })()`);
      results.push({surface,name,passed:Boolean(actual),observed:actual || null});
      console.log((actual ? 'PASS ' : 'FAIL ') + surface + ' ' + name);
    } catch (error) {
      results.push({surface,name,passed:false,observed:error.message});
      console.log('FAIL ' + surface + ' ' + name + ' · ' + error.message);
    }
  };
  const screenshot = async name => {
    await evaluate("document.querySelector('#toast')?.classList.remove('show'); new Promise(resolve=>setTimeout(resolve,300))");
    const shot = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(evidence,name),Buffer.from(shot.data,'base64'));
  };
  try {
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      {
        const BrowserDate=Date;
        const now=BrowserDate.parse('2026-12-09T01:00:00Z');
        window.Date=class extends BrowserDate {
          constructor(...args){super(...(args.length?args:[now]));}
          static now(){return now;}
        };
      }
    `});
    for (const variant of ['directory','offline']) {
      const desktop=variant+' · desktop';
      await viewport(1440,1000,false);
      await load(variant,'casework/transfer/D-TR-TAKEOVER');
      await check(desktop,'A01–A02 从报名来源签署归档并接管空白首轮',`
        click('核对来源并生成合同'); await submit({evidenceId:'PF-D-TR-TAKEOVER'});
        const detail=stuDetail('D-TR-TAKEOVER');
        const contract=detail.contracts.at(-1);
        if(!contract || contract.status!=='Draft' || contract.cycleId) throw Error(error()||text());
        window.caseDemo={detail,contract,student:'D-TR-TAKEOVER'};
        click('打开转学合同'); await wait();
        click('生成签署链接');
        if(!contract.signingLink) throw Error(error()||q('#toast').textContent);
        await go('portal/sign/'+contract.signingLink);
        q('[data-aaie-form=identify]').requestSubmit();
        sign(); q('[name=declaration]').checked=true;
        q('[name=archive]').value='success';
        q('[data-aaie-form=contract-submit]').requestSubmit();
        if(contract.status!=='FullyExecuted') throw Error(text());
        await go('casework/transfer/'+caseDemo.student);
        click('建立转学案件');
        await submit({deferSchool:true,targetSchool:'Northfield College',secondTargetSchool:'Hawthorn Grammar'});
        const cycles=detail.cycles;
        const current=cycles.at(-1);
        caseDemo.cycle=current.id;
        if(cycles.length!==2 || cycles[0].status!=='closed' || current.type!=='transfer') throw Error(error()||text());
        if(detail.enrolment?.current) return false;
        const fee=FIN_BILLING.cases.get('CASE-'+caseDemo.student+'-'+current.id)?.fees.filter(row=>row.sourceId===contract.id);
        return contract.cycleId===current.id && fee?.length===1 && {contract:contract.id,cycle:current.id,fee:fee[0].id};
      `);
      await check(desktop,'A01–A02 首轮已有正式事实、缺收费规则和越权各自拒绝',`
        await go('casework/transfer/D-TR-BLOCKED');
        if(pick('建立转学案件')) return false;
        await go('casework/transfer/D-TR-NOFEE');
        click('核对来源并生成合同'); await submit({evidenceId:'PF-D-TR-NOFEE'});
        const noFee=Boolean(error()) && !stuDetail('D-TR-NOFEE').contracts.length;
        close(); role('财务');
        await go('casework/transfer/'+caseDemo.student+'/'+caseDemo.cycle);
        const denied=text().includes('无权');
        role('管理员');
        return noFee && denied;
      `);
      await check(desktop,'A10 当前学籍更正、到期前拒绝和版本回读',`
        const casePath='admissions/D2026003/enrolment/1';
        await go(casePath);
        await act('set-current',{school:'原校录入已核对',note:'虚构在读证明'});
        await act('schedule',{school:'Northfield College',date:'2027-01-15',note:'新校确认'});
        await act('apply-transition',{ack:true});
        if(!error().includes('尚未到')) return false;
        close();
        await act('cancel-transition',{note:'更正生效日期'});
        await act('schedule',{school:'Northfield College',date:'2026-12-08',note:'新校更新'});
        await act('apply-transition',{ack:true});
        if(stuDetail('D2026003').enrolment.current.school!=='Northfield College') return false;
        await act('reverse-transition',{note:'日期校核后冲正'});
        await go('admissions/D2026003/history/1'); await go(casePath);
        return text().includes('已冲正') && stuDetail('D2026003').enrolment.current.school==='原校录入已核对';
      `);
      await check(desktop,'A11 A12 终止原轮后旧家长链接和暂存附件停止写入',`
        const sid='D-TR-BLOCKED';
        const detail=stuDetail(sid);
        const originalCycle=detail.cycles[0];
        const parent={id:'closure-old-parent',student:sid,cycleId:'1',status:'Pending',
          expires:'2026-12-16T00:00:00.000Z',draft:{}};
        originalCycle.parentLink=parent.id;
        stuParentLinks().unshift(parent);
        const contract={id:'closure-old-contract',contract_type:'NewInternationalStudentContract',cycleId:'1',
          status:'Draft',fee:'550.00',currency:'AUD',events:[]};
        detail.contracts.push(contract);
        await go('contracts/list/'+contract.id+'/signing');
        click('生成签署链接'); await wait();
        const signToken=contract.signingLink;
        if (!signToken) return false;
        close();
        await go('files/list'); click('上传并进入审核');
        await submit({student:sid,folder:'Applications',cycle:'1',files:'Old-Cycle-Evidence.pdf'});
        const review=location.hash.slice(1);
        if (!review.startsWith('files/review/')) return false;
        await go('student/'+sid+'/profile/1');
        q('[data-stu=cycle-withdraw]').click();
        await submit({reason:'原轮终止，重新收集资料'},'stu-form');
        await go(review); click('审核本批文件'); await submit();
        if (!error().includes('已终止')) return false;
        close(); click('取消剩余审核'); await submit();
        const cancelled=text().includes('已取消')&&!stuDetail(sid).documents.some(row=>row.name==='Old-Cycle-Evidence.pdf');
        await go('portal/intake/'+parent.id);
        const parentRevoked=text().includes('已撤销');
        await go('portal/sign/'+signToken);
        const contractRevoked=text().includes('已撤销');
        await go('student/'+sid+'/profile/1');
        if (q('[data-stu=cycle-restart]')) {q('[data-stu=cycle-restart]').click();await wait();}
        const history=finContractRecords().some(row=>row.contract===contract);
        const results={cancelled,parentRevoked,contractRevoked,history,oldCycleClosed:detail.cycles[0].status==='closed',
          newParentLink:detail.cycles.at(-1).id!=='1' && detail.cycles.at(-1).parentLink!==parent.id};
        if (!Object.values(results).every(Boolean)) throw Error(JSON.stringify(results));
        return results;
      `);
      await check(desktop,'A12 ZIP 同名成员保留各自字节及压缩包内路径',`
        await go('files/list'); click('上传并进入审核');
        const form=q('#fin-form');
        form.elements.student.value='D2026002';
        form.elements.folder.value='Applications';
        form.elements.cycle.value='1';
        const data=new DataTransfer();
        data.items.add(new File([stuZipStored({'left/Receipt.pdf':'first-bytes','right/Receipt.pdf':'second-bytes'})],
          'case-evidence.zip',{type:'application/zip'}));
        form.elements.files.files=data.files;
        form.requestSubmit(); await wait(200);
        if(!location.hash.startsWith('#files/review/')) return false;
        click('审核本批文件'); await submit();
        const session=OP_FILE_REVIEWS[0];
        const docs=session.items.map(row=>stuDetail('D2026002').documents.find(item=>item.id===row.documentId));
        const bytes=await Promise.all(docs.map(doc=>doc.original.text()));
        await go('files/list/'+docs[0].id);
        return bytes.join('|')==='first-bytes|second-bytes' && docs.every(doc=>doc.active) && text().includes('D2026002') &&
          text().includes('left/Receipt.pdf') && {attachments:docs.map(doc=>({id:doc.id,member:doc.archiveMember}))};
      `);
      await check(desktop,'A13 同名学校待分类，人工对照后才可接受',`
        await go('admissions/D2026002/offers/1');
        click('登记待分类 Offer');
        await submit({name:'Northfield Senior College',course:'Year 10',date:'2026-12-09',original:'same-school.pdf'});
        const ctx=aaieAdmissionContext('D2026002','1');
        const offer=ctx.record.offers.at(-1);
        if(!offer || offer.classification!=='ambiguous' || offer.schoolId) return false;
        click('核对 Offer 归属');
        await submit({school:'4',reason:'先尝试无关学校'});
        if(!error()) return false;
        await submit({school:'41',reason:'Box Hill 来源和地址一致'});
        await act('accept-offer',{ack:true},offer.id);
        return offer.status==='accepted'&&offer.schoolId===41&&offer.file==='same-school.pdf';
      `);
      await check(desktop,'A13 已有校方结果拒绝撤销原公校整组递交',`
        const ctx=aaieAdmissionContext('D2026002','1');
        const school=ctx.record.schools.find(row=>row.sector==='public');
        const report={id:++ctx.record.sequence,title:'公校原递交',sector:'public',city:school.city,schools:[school],
          status:'confirmed',group:'submitted',selected:[school.id]};
        ctx.record.reports.push(report);
        const application={id:++ctx.record.sequence,name:school.name,schoolId:school.id,reportId:report.id,
          kind:'public',status:'offer',note:'已收到学校结果'};
        ctx.record.applications.push(application);
        await go('admissions/D2026002/plans/1');
        admission('retract-public',report.id); await wait();
        if (q('#admission-form')) await submit({ack:true},'admission-form');
        const verified=error().includes('已有校方结果') && report.group==='submitted' && application.status==='offer';
        if (q('dialog[open]')) close();
        return verified;
      `);
      await check(desktop,'A14 同号 CoE 换版后原件和旧学费可回读',`
        const sid='D2026002', base='admissions/'+sid, ctx=aaieAdmissionContext(sid,'1');
        const offer=ctx.record.offers.find(row=>row.file==='same-school.pdf');
        await go(base+'/offers/1');
        await act('select-offer',{ack:true},offer.id);
        const add=async filename=>{
          await go('files/list'); click('上传并进入审核');
          await submit({student:sid,folder:'COE + OSHC',cycle:'1',files:filename});
          click('审核本批文件');
          await submit({school_1:'41',identity_1:true,reference_1:'COE-CASE-SAME',date_1:'2027-01-28'});
          const doc=ctx.record.documents.at(-1);
          if(!doc?.documentId) throw Error(error()||text());
          return doc;
        };
        const old=await add('original-coe.pdf');
        await go(base+'/enrolment/1');
        click('确认课程学费');
        await submit({course_0:'Year 10',fee_0:'20000',course_1:'Preparation English',fee_1:'3100',note:'核对学校发来的原件'});
        const next=await add('replacement-coe.pdf');
        await go(base+'/enrolment/1');
        click('确认课程学费'); await submit({course_0:'Year 10',fee_0:'21000',note:'学校重发 CoE'});
        return old.historical && next.replaces===old.id && old.courseDetails?.length===2 && ctx.record.finTuition?.amount===2100000 &&
          {previous:old.documentId,current:next.documentId,reference:next.reference};
      `);
      if(variant==='directory') {
        await evaluate("opQA.go('casework/transfer/'+caseDemo.student+'/'+caseDemo.cycle)");
        await screenshot('transfer-desktop.png');
      }
      await viewport(390,844,true);
      await check(variant+' · mobile','手机可回读同一学生已建的案件与来源合同',`
        const url='casework/transfer/'+caseDemo.student+'/'+caseDemo.cycle;
        await go(url);
        click('查看来源合同'); await wait();
        if (!location.hash.includes('contracts/history/') || !text().includes(caseDemo.contract.id)) return false;
        await go(url); await wait(250);
        return text().includes(caseDemo.contract.id) && document.documentElement.scrollWidth<=innerWidth &&
          document.querySelector('#sidebar').getBoundingClientRect().right<=0;
      `);
      if(variant==='directory') await screenshot('transfer-mobile.png');
    }
  } finally {
    fs.writeFileSync(path.join(evidence,'browser-results.json'),
      JSON.stringify({browser:version,date:'2026-12-10',results,runtimeErrors},null,2)+'\n');
    await browser.close();
  }
  assert.equal(runtimeErrors.length,0,runtimeErrors.join('\n'));
  assert.ok(results.every(row=>row.passed),results.filter(row=>!row.passed).map(row=>row.name).join(', '));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
