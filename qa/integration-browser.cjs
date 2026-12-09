'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const root = path.resolve(__dirname, '..');
const evidence = path.join(root, 'docs', 'integration-acceptance');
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
      : origin + '/index.html?integration=' + Date.now();
    await send('Page.navigate', {url:address + '#' + route});
    for (let i = 0; i < 60; i++) {
      let ready;
      try {
        ready = await evaluate("typeof integrationAdmissionSource==='function' && typeof integrationWorkbenchRoute==='function' && !!document.querySelector('main')");
      } catch {}
      if (ready) {
        await evaluate(helpers);
        return;
      }
      await new Promise(resolve => setTimeout(resolve,100));
    }
    throw Error('Integration scripts were not loaded');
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
    await evaluate("document.querySelector('#toast')?.classList.remove('show')");
    const shot = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(evidence,name),Buffer.from(shot.data,'base64'));
  };
  try {
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      {
        const BrowserDate = Date;
        const now = BrowserDate.parse('2026-12-09T01:00:00Z');
        window.Date = class extends BrowserDate {
          constructor(...args) { super(...(args.length ? args : [now])); }
          static now() { return now; }
        };
      }
    `});
    for (const variant of ['directory','offline']) {
      await viewport(1440,1000,false);
      await load(variant,'parent/links');
      const surface=variant+' · desktop & parent';
      await check(surface,'家长身份、草稿、提交与本轮唯一建档',`
        click('生成家长链接');
        await submit({type:'ordinary_new_application',hint:'联动验收 · 林雨桐'},'aaie-parent-create');
        const invite=aaieFirstIntakeLinks().find(row=>row.hint==='联动验收 · 林雨桐');
        if (!invite) throw Error('未生成家长邀请');
        window.chain={invite,before:DEMO.students.length};
        await go('portal/intake/'+invite.id);
        if (q('#aaie-intake-form')) return false;
        q('[data-aaie-form=identify]').requestSubmit();
        q('#aaie-intake-form [name=passport_first_name]').value='Yutong';
        q('[data-aaie-action=save-draft]').click();
        q('[data-aaie-action=forget-identity]').click();
        q('[name=identity]').value='parent-b'; q('[data-aaie-form=identify]').requestSubmit();
        if (q('#aaie-intake-form') || !text().includes('已绑定其他微信身份')) return false;
        q('[name=identity]').value='parent-a'; q('[data-aaie-form=identify]').requestSubmit();
        const fixture=STU_DETAILS.D2026002.profile;
        for (const section of STU_PROFILE_ORDER) {
          for (const [name,value] of Object.entries(fixture[section])) {
            for (const input of document.querySelectorAll('#aaie-intake-form [name="'+name+'"]')) {
              if(input.type==='radio') input.checked=input.value===value;
              else if(input.type==='checkbox') input.checked=Array.isArray(value)&&value.includes(input.value);
              else input.value=value||'';
            }
          }
        }
        q('[name=passport_first_name]').value='Yutong';
        q('[name=passport_last_name]').value='Lin';
        q('[name=student_email]').value='yutong.integration@example.test';
        q('#aaie-intake-form').dataset.revision='0';
        q('#aaie-intake-form').requestSubmit();
        if (invite.student || !text().includes('草稿版本已更新')) return false;
        q('#aaie-intake-form').dataset.revision=String(invite.revision);
        q('[name=declaration]').checked=true;
        q('#aaie-intake-form').requestSubmit();
        chain.student=invite.student;
        chain.cycle='1';
        await go('parent/submitted'); await go('portal/intake/'+invite.id);
        const detail=stuDetail(chain.student);
        return detail.initialIntake.parentToken===invite.id && DEMO.students.length===chain.before+1 &&
          text().includes('已提交') && !q('#aaie-intake-form') && {student:chain.student,cycle:chain.cycle};
      `);
      await check(surface,'同一合同签署、归档失败、重试与收费只形成一次',`
        await go('student/'+chain.student+'/contracts/1');
        q('[data-stu=contract-new]').click();
        await submit({generation_mode:'published_v2',signing_service:'failed'},'stu-form');
        const detail=stuDetail(chain.student);
        const contract=detail.contracts[0];
        if (!contract || contract.status!=='Draft') return false;
        if(q('dialog[open]')) close();
        q('[data-stu=contract-link]').click();
        if (!contract.signingLink || contract.status!=='Sent') return false;
        chain.contract=contract.id;
        await go('reminders/open');
        click('设定演练时间'); await submit({clock:'2026-12-13T10:00'});
        const reminder=[...q('main').querySelectorAll('tr')].find(row=>row.innerText.includes(chain.contract) && row.innerText.includes('家长合同待签署'));
        if(!reminder) throw Error('未找到同一合同的来源提醒');
        click('稍后提醒',reminder); await submit({delay:'h1'});
        await go('reminders/snoozed');
        if(!text().includes(chain.contract)) return false;
        await go('portal/sign/'+contract.signingLink);
        q('[data-aaie-form=identify]').requestSubmit();
        const form=q('[data-aaie-form=contract-submit]');
        q('[name=declaration]').checked=true;
        form.requestSubmit();
        if (contract.status!=='Sent') return false;
        sign(); q('[name=archive]').value='failed'; form.requestSubmit();
        if (contract.status!=='ParentSigned' || contract.archiveStatus!=='failed' ||
            aaieStageForStudent(studentById(chain.student),detail)!=='contract_execution_pending') return false;
        await go('reminders/completed');
        if(!text().includes(chain.contract)) return false;
        click('恢复当前时间');
        await go('student/'+chain.student+'/contracts/1');
        q('[data-stu=contract-execute]').click();
        await go('revenue/cases/'+chain.student+'/1');
        const row=FIN_BILLING.cases.get('CASE-'+chain.student+'-1');
        if(!row || contract.status!=='FullyExecuted' || contract.archiveStatus!=='archived') return false;
        await go('contracts/history/'+chain.contract); await go('revenue/cases/'+chain.student+'/1');
        chain.fee=row.fees.find(fee=>fee.sourceId===chain.contract)?.id;
        return row.fees.filter(fee=>fee.sourceId===chain.contract).length===1 && text().includes(chain.contract) &&
          {contract:chain.contract,fee:chain.fee};
      `);
      await check(surface,'申请材料审核和私校方案家长确认，目录回读同一学校',`
        await go('student/'+chain.student+'/applications/1');
        q('[data-stu=material-upload]').click();
        const files=new DataTransfer();
        const required=aaieRequiredMaterialTypes(studentById(chain.student).grade);
        for(const type of required) files.items.add(new File(['%PDF-1.4'],type+'-chain.pdf',{type:'application/pdf'}));
        q('#aaie-upload [name=files]').files=files.files; q('#aaie-upload').requestSubmit();
        await wait(180);
        await submit(Object.fromEntries(required.map((type,index)=>['type_'+index,type])),'aaie-review');
        q('[data-stu=materials-check]').click();
        if(!stuDetail(chain.student).materials_checked) return false;
        const locationBase='admissions/'+chain.student;
        await go(locationBase+'/plans/1');
        await act('create-plan',{schools:['41']});
        await act('share',{ack:true});
        const record=aaieAdmissionContext(chain.student,'1').record;
        const report=record.reports.at(-1);
        await go('portal/admissions/'+report.token);
        const identity=q('[data-admission-portal="identity"]');
        identity.querySelector('[name=identity]').value='parent-a'; identity.requestSubmit();
        sign();
        const parent=q('[data-admission-portal="confirm"]');
        parent.querySelector('[name=schools][value="41"]').checked=true;
        parent.querySelector('[name=agree]').checked=true;
        parent.requestSubmit();
        if(report.status!=='confirmed') return false;
        await go(locationBase+'/plans/1'); await act('submit-private');
        await go('schools/list/S-DEMO-41'); const school=text().includes('Northfield');
        await go(locationBase+'/plans/1');
        return school && record.applications[0]?.status==='submitted' &&
          {school:report.schools[0].resourceId,plan:report.id,application:record.applications[0].id};
      `);
      await check(surface,'文件中心审核写入本轮 Offer、学校付款和 CoE',`
        const base='admissions/'+chain.student;
        const staged=async (folder,filename)=>{
          await go('files/list'); click('上传并进入审核');
          await submit({student:chain.student,folder,cycle:'1',files:filename});
          const review=location.hash.slice(1);
          if(!review.startsWith('files/review/')) throw Error('上传未进入审核: '+error());
          return review;
        };
        const r=aaieAdmissionContext(chain.student,'1').record;
        const offerReview=await staged('Offer','Northfield-Offer-Chain.pdf');
        role('内容人员');
        if (!text().includes('无权查看') || text().includes('Northfield-Offer-Chain.pdf')) return false;
        role('管理员');
        click('审核本批文件');
        await submit({course_1:'Year 10',date_1:'2026-10-23'});
        if(!error() || r.offers.length) return false;
        await submit({school_1:'41',course_1:'Year 10',date_1:'2026-10-23'});
        const offer=r.offers.at(-1);
        if (!offer?.documentId || !text().includes('查看本轮记录')) return false;
        await go(base+'/offers/1');
        await act('accept-offer',{ack:true},offer.id);
        await act('select-offer',{ack:true},offer.id);
        await act('signed-offer',{file:'Northfield-Signed-Chain.pdf'});
        const final=aaieAdmissionFinal(r);
        const paymentReview=await staged('Payments','Northfield-Payment-Chain.pdf');
        click('审核本批文件');
        await submit({category_1:'学费',amount_1:'20000',date_1:'2026-10-25'});
        if (!final?.paid || !r.payments.at(-1)?.documentId) return false;
        const coeReview=await staged('COE + OSHC','Northfield-COE-Chain.pdf');
        click('审核本批文件');
        await submit({type_1:'COE',school_1:'41',identity_1:true,reference_1:'NORTH-COE-17',date_1:'2026-11-02'});
        const coe=r.documents.at(-1);
        if(!coe?.documentId || coe.finalId!==final.id) return false;
        chain.final=final.id; chain.offer=offer.id; chain.payment=final.paid; chain.coe=coe.id;
        await go('revenue/cases/'+chain.student+'/1');
        const showsProof=text().includes('Northfield-Payment-Chain.pdf');
        await go(base+'/enrolment/1');
        return showsProof && text().includes('NORTH-COE-17') &&
          {offer:offer.id,final:final.id,payment:final.paid,coe:coe.id,uploadReview:[offerReview,paymentReview,coeReview]};
      `);
      await check(surface,'客户实收、收据与退款回读到同一合同',`
        await go('revenue/cases/'+chain.student+'/1');
        click('登记收款');
        await submit({method:'au_company_account',currency:'AUD',amount:'550',base:'500',evidence:'chain-client-bank.pdf',reference:'CHAIN-CLIENT-01'});
        chain.paymentRoute=location.hash.slice(1);
        click('签发客户收据'); await submit({ack:true});
        chain.receipt=text().match(/RCT-2026-[0-9]{6}/)?.[0];
        click('登记退款');
        await submit({amount:'110',reason:'联动演练部分退款',date:FIN_DATE+'T09:00',evidence:'chain-refund.pdf'});
        await go('contracts/history/'+chain.contract); await go(chain.paymentRoute);
        return chain.receipt && text().includes(chain.receipt) && text().includes('440.00') && {receipt:chain.receipt,net:'AUD 440.00'};
      `);
      await check(surface,'500 与 590 分工，实际开学与已确认学费接入佣金',`
        const base='admissions/'+chain.student;
        const row=FIN_BILLING.cases.get('CASE-'+chain.student+'-1');
        const originalFees=row.fees.length;
        await go(base+'/visa/1'); await act('new-500');
        const r=aaieAdmissionContext(chain.student,'1').record;
        const visa=r.visas.find(x=>x.subclass==='500');
        await act('lodge-visa',{date:'2026-10-26',file:'CHAIN-LODGE-500.pdf'},visa.id);
        await act('visa-result',{result:'granted',date:'2026-10-30',file:'CHAIN-GRANT-500.pdf'},visa.id);
        await act('new-590',{ack:true});
        if (row.fees.length!==originalFees || r.visas.length!==2 || visa.status!=='granted') return false;
        await go(base+'/enrolment/1');
        click('确认实际开学及学费');
        await submit({date:'2026-11-03',amount:'20000',evidence:'Northfield-Commencement-Chain.pdf',ack:true});
        const commissionSource=pick('佣金预测及申领');
        if(!commissionSource) return false;
        chain.commission=commissionSource.hash.split('/').at(-1);
        await go(commissionSource.hash.slice(1));
        click('预览预计佣金'); await wait();
        if (!text().includes('3,740.00')) return false;
        click('保存预计佣金'); await wait();
        click('核对并生成申领'); await submit({confirmed:true});
        if (!error()) return false;
        close();
        for(const kind of ['agent','enrolment','paid']) {
          click('登记申领证据'); await submit({kind,verified:true,evidence:'chain-'+kind+'.pdf'});
        }
        click('核对并生成申领'); await submit({confirmed:true,gst:'exclusive'});
        const claim=Object.values(finCommissionState.claims).find(item=>item.source===chain.commission);
        chain.claim=claim?.id;
        return claim?.student===chain.student && claim.finalId===chain.final && claim.coeId===chain.coe &&
          {visa:visa.id,commission:chain.commission,claim:chain.claim,gross:'AUD 3,740.00'};
      `);
      await check(surface,'同一入学项目开票、收件、到账与核销',`
        await go('revenue/invoices/toorak'); click('准备发票草稿'); await submit({claim:[chain.claim]});
        click('签发正式发票'); await submit({confirmed:true});
        chain.invoice=location.hash.split('/').at(-1);
        click('确认机构收件'); await submit({confirmed:true,pdf:'chain-delivery.pdf',received:FIN_DATE});
        click('登记到账');
        const field=q('#fin-form [name^="allocate_"]')?.name;
        await submit({confirmed:true,pdf:'chain-institution-bank.pdf',reference:'CHAIN-COM-01',amount:'3740',...(field?{[field]:'3740'}:{})});
        click('确认核销'); await submit({reconciled:true});
        await go('revenue/direct/'+chain.commission); await go('revenue/invoices/'+chain.invoice);
        return text().includes('已核销') && text().includes('CHAIN-COM-01') && {invoice:chain.invoice,claim:chain.claim,status:'已核销'};
      `);
      await check(surface,'工作台签约人数与期间来源下钻',`
        await go('dashboard');
        const target=q('main a[href="#dashboard/metrics/signing/week"]');
        if (!target) return false;
        const display=target.innerText;
        await go(target.hash.slice(1));
        const records=q('main table tbody').rows.length;
        const source=q('main a[href*="'+chain.contract+'"]');
        if(!source || !text().includes(chain.student) || Number(display.match(/[0-9]+/)?.[0])!==records) return false;
        await go(source.hash.slice(1));
        return pick('打开业务记录')?.hash.includes(chain.contract) && {count:records,student:chain.student,contract:chain.contract};
      `);
      await check(surface,'本周 Offer 按文件计数并回查本轮业务记录',`
        const base='admissions/'+chain.student;
        await go(base+'/offers/1');
        await act('new-offer',{school:'4',file:'Chain-Alternative.pdf',course:'Year 10',date:'2026-12-09'});
        await go('dashboard');
        const a=q('main a[href="#dashboard/metrics/offers/week"]');
        const count=Number(a?.innerText.match(/[0-9]+/)?.[0]);
        await go('dashboard/metrics/offers/week');
        if(!count || count!==q('main table tbody').rows.length || !text().includes(chain.student)) return false;
        const row=[...q('main table tbody').rows].find(tr=>tr.innerText.includes(chain.student));
        await go(row.querySelector('a').hash.slice(1));
        return text().includes('Chain-Alternative.pdf') && pick('打开业务记录')?.hash==='#'+base+'/offers/1';
      `);
      await check(surface,'本周下签按学生计数并排除 590',`
        await go('admissions/D2026003/visa/1');
        await act('new-500');
        const record=aaieAdmissionContext('D2026003','1').record;
        const studentVisa=record.visas.filter(visa=>visa.subclass==='500').at(-1);
        await act('lodge-visa',{date:'2026-12-07',file:'CHECK-LODGE-500.pdf'},studentVisa.id);
        await act('visa-result',{result:'granted',date:'2026-12-08',file:'CHECK-GRANT-500.pdf'},studentVisa.id);
        await act('new-590',{ack:true});
        const guardianVisa=record.visas.filter(visa=>visa.subclass==='590').at(-1);
        await act('lodge-visa',{date:'2026-12-07',file:'CHECK-LODGE-590.pdf'},guardianVisa.id);
        await act('visa-result',{result:'granted',date:'2026-12-08',file:'CHECK-GRANT-590.pdf'},guardianVisa.id);
        await go('dashboard'); const display=pick('本周下签 1 人') || q('main a[href="#dashboard/metrics/grants/week"]');
        const count=Number(display?.innerText.match(/[0-9]+/)?.[0]);
        await go('dashboard/metrics/grants/week');
        return count===q('main table tbody').rows.length && text().includes('D2026003') &&
          !text().includes(chain.student) && !text().includes('Subclass 590');
      `);
      await check(surface,'同一演示账号撤销模块后直接入口拒绝',`
        await go('system/users/OP-003');
        click('编辑角色与权限');
        const configured=[...q('#fin-form').querySelectorAll('input[name=modules]:checked')].map(item=>item.value);
        if(!configured.includes('offer')) return false;
        await submit({modules:configured.filter(key=>!['offer','payments'].includes(key))});
        role('顾问');
        await go('admissions/'+chain.student+'/offers/1');
        if(!text().includes('无权查看') || q('[data-admission-action=new-offer]')) return false;
        role('管理员'); await go('system/users/OP-003');
        click('编辑角色与权限'); await submit({modules:configured});
        role('顾问');
        await go('admissions/'+chain.student+'/offers/1');
        const regained=text().includes('Northfield-Offer-Chain.pdf') && !!q('[data-admission-action=new-offer]');
        role('管理员');
        return regained;
      `);
      await check(surface,'付款与签证账号只读各自证据，不能代确认实际开学',`
        const base='admissions/'+chain.student;
        role('财务');
        await go(base+'/offers/1');
        if (!text().includes('Northfield-Payment-Chain.pdf') || text().includes('Northfield-Signed-Chain.pdf') ||
            text().includes('Northfield-Offer-Chain.pdf') || text().includes('NORTH-COE-17')) return false;
        await go(base+'/history/1');
        if (text().includes('Northfield-Offer-Chain.pdf') || text().includes('NORTH-COE-17')) return false;
        await go('revenue/direct/'+chain.commission);
        if (!text().includes('无权查看此试点记录') || text().includes('NORTH-COE-17')) return false;
        role('签证专员');
        await go(base+'/enrolment/1');
        const deniedWrite=text().includes('NORTH-COE-17') && !pick('确认实际开学及学费') &&
          !text().includes('Northfield-Offer-Chain.pdf');
        role('管理员');
        return deniedWrite;
      `);
      if (variant==='directory') {
        await evaluate("opQA.go('dashboard')");
        await screenshot('workbench-desktop.png');
        await evaluate("opQA.go('dashboard/metrics/signing/week')");
        await screenshot('signing-drilldown-desktop.png');
        await evaluate("opQA.go('revenue/invoices/'+chain.invoice)");
        await screenshot('invoice-reconciliation-desktop.png');
      }
      await viewport(390,844,true);
      await check(variant+' · 390px','同档案手机入口、记录与无整页溢出',`
        await go('admissions/'+chain.student+'/enrolment/1');
        return text().includes('NORTH-COE-17') && text().includes('本轮业务来源') &&
          !!q('.aaie-mobile-nav')?.getClientRects().length && document.documentElement.scrollWidth<=innerWidth;
      `);
      if (variant==='directory') await screenshot('linked-enrolment-mobile.png');
      await viewport(1440,1000,false);
      await check(surface,'改选最终 Offer 后保留旧付款、CoE 与已核销发票',`
        const base='admissions/'+chain.student;
        await go(base+'/offers/1');
        const r=aaieAdmissionContext(chain.student,'1').record;
        const alternative=r.offers.find(x=>x.file==='Chain-Alternative.pdf');
        if(!alternative) return false;
        await act('accept-offer',{ack:true},alternative.id);
        await act('select-offer',{ack:true},alternative.id);
        if(aaieAdmissionFinal(r).id!==chain.final) return false;
        if(q('dialog[open]')) close();
        await act('select-offer',{ack:true,coeAck:true},alternative.id);
        const now=aaieAdmissionFinal(r);
        if(now.id===chain.final||now.paid||!r.documents.some(doc=>doc.id===chain.coe&&doc.finalId===chain.final)||
          !r.payments.some(payment=>payment.id===chain.payment&&payment.finalId===chain.final)) return false;
        await go('revenue/cases/'+chain.student+'/1');
        if(!text().includes('旧录取已确认')) return false;
        await go('revenue/invoices/'+chain.invoice);
        return text().includes('已核销') && !finCommissionLiveFact(chain.commission).commenced &&
          {previous:chain.final,current:now.id,oldCoE:chain.coe,invoice:chain.invoice};
      `);
      for (const item of results.filter(row=>row.surface.startsWith(variant))) {
        if (!item.passed) console.log('Evidence incomplete: '+item.name);
      }
    }
  } finally {
    fs.writeFileSync(path.join(evidence,'browser-results.json'),
      JSON.stringify({browser:version,date:'2026-12-10',fixtureTime:'2026-12-09 12:00 Australia/Melbourne',results,runtimeErrors},null,2)+'\n');
    await browser.close();
  }
  assert.equal(runtimeErrors.length,0,runtimeErrors.join('\n'));
  assert.ok(results.every(row=>row.passed), 'Failed: '+results.filter(row=>!row.passed).map(row=>row.name).join(', '));
}

main().catch(error=>{console.error(error);process.exitCode=1;});
