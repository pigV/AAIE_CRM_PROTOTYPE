const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const origin = 'http://127.0.0.1:9137';
const results = [];
const exceptions = [];

async function main() {
  const pages = await (await fetch('http://127.0.0.1:9229/json/list')).json();
  const offlineOrigin = pathToFileURL(path.join(__dirname, '..', 'crm-redesign-demo.html')).href;
  const page = pages.find((target) => target.type === 'page' && (target.url.startsWith(origin) || target.url.startsWith(offlineOrigin)));
  assert.ok(page, 'local prototype browser target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const pending = new Map();
  let nextId = 0;
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
    return reply.result.value;
  };
  const check = async (name, expression) => {
    assert.ok(await evaluate(expression), name);
    results.push(name);
    console.log('PASS ' + name);
  };
  const viewport = (width, height, mobile) => send('Emulation.setDeviceMetricsOverride', {
    width, height, mobile, deviceScaleFactor: 1,
  });
  const load = async (file = 'index.html', route = 'dashboard', offline = false) => {
    const address = offline ? pathToFileURL(path.join(__dirname, '..', file)).href : origin + '/' + file + '?' + Date.now();
    await send('Page.navigate', { url: address + '#' + route });
    for (let attempt = 0; attempt < 40; attempt++) {
      if (await evaluate("typeof aaieAdmissionPage === 'function' && !!document.querySelector('main')")) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('prototype load timed out');
  };
  const screenshot = async (name) => {
    await evaluate(`new Promise(resolve => {
      const check = () => document.querySelector('#toast.show') ? setTimeout(check,80) : resolve(true);
      check();
    })`);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(shot.data, 'base64'));
  };
  const helpers = `(()=>{ const q = (selector) => document.querySelector(selector);
    const click = (selector) => { const node = q(selector); if (!node) throw new Error('missing ' + selector); node.click(); };
    const body = () => q('main').innerText;
    const go = async (hash) => {
      if (location.hash === '#' + hash) return;
      const done = new Promise(resolve => addEventListener('hashchange', resolve, {once:true}));
      location.hash = hash;
      await done;
    };
    const action = (name, id = '') => click('[data-admission-action="' + name + '"]' + (id ? '[data-admission-id="' + id + '"]' : ''));
    const fill = (form, data) => {
      for (const [name,value] of Object.entries(data)) {
        const inputs = [...form.querySelectorAll('[name="' + name + '"]')];
        if (!inputs.length) throw new Error('missing ' + name);
        if (inputs[0].type === 'checkbox') {
          for (const input of inputs) input.checked = Array.isArray(value) ? value.includes(input.value) : !!value;
        } else inputs[0].value = value;
      }
      form.requestSubmit();
    };
    const save = (data) => fill(q('#admission-form'), data);
    const close = () => click('[data-action="close-dialog"]');
    const issue = () => q('#dialog .admit-error')?.innerText || q('[data-admission-notice]')?.innerText || '';
    const sign = () => {
      const c = q('canvas'); const rect = c.getBoundingClientRect();
      for (const [type,d] of [['pointerdown',10],['pointermove',30],['pointerup',35]]) {
        c.dispatchEvent(new PointerEvent(type,{pointerId:1,clientX:rect.x+d,clientY:rect.y+d/2,bubbles:true}));
      }
    };
    const createPlan = (schools) => { action('create-plan'); save({schools}); };
    const openParent = async () => {
      action('share'); save({ack:true});
      await go(q('a[href^="#portal/admissions/"]').hash.slice(1));
      fill(q('[data-admission-portal]'),{identity:'parent-a'});
    };
    const confirmPrivate = () => { sign(); fill(q('[data-admission-portal]'),{schools:['4','5'],agree:true}); };
    const mock = (id) => AAIE_ADMISSIONS.get(id + '/1');
    const actions = (name) => [...document.querySelectorAll('[data-admission-action="' + name + '"]')].map(x => Number(x.dataset.admissionId));
    const day = () => aaieIntakeDay();
    const offer = (school,file) => { action('new-offer'); save({school:String(school),course:'Year 10',file,date:day()}); };
    const final = (id) => aaieAdmissionFinal(mock(id));
    const setRole = (value) => { q('#role').value=value; q('#role').dispatchEvent(new Event('change',{bubbles:true})); };
    globalThis.browserAcceptance = {q,click,body,go,action,fill,save,close,issue,sign,createPlan,openParent,confirmPrivate,mock,actions,day,offer,final,setRole}; })()`;
  const install = () => evaluate(helpers);
  const run = (name, code) => check(name, `(async()=>{const {q,click,body,go,action,fill,save,close,issue,sign,createPlan,openParent,confirmPrivate,mock,actions,day,offer,final,setRole}=browserAcceptance;${code}})()`);
  let failure;
  try {
    await send('Network.enable');
    await send('Network.setCacheDisabled',{cacheDisabled:true});
    await send('Page.enable');
    await send('Runtime.enable');
    await viewport(1440,1000,false);
    await load('index.html','admissions');
    await install();
    await run('总览、四类档案与学生档案互链', `
      if (!['首次申请','校际转学','高等教育','校内升学'].every(label=>body().includes(label))) return false;
      await go('student/D2026002/profile');
      const entry=q('a[href^="#admissions/D2026002"]');
      return entry?.textContent.includes('录取与入学');`);
    await goRoute('admissions/D2026002/plans/1');
    await run('拒绝混合公私校并允许同类方案', `
      createPlan(['1','4']);
      if (!issue().includes('同一城市')) return false;
      close();
      createPlan(['1','2','3']);
      return body().includes('公校志愿 · v1');`);
    await run('公校身份错配、跳号被拒并保留签名确认与递交区分', `
      await go('admissions/D2026002/plans/1');
      await openParent();
      click('[data-admission-portal="forget"] button');
      fill(q('[data-admission-portal]'),{identity:'parent-b'});
      if (!q('.admit-error').innerText.includes('已绑定')) return false;
      fill(q('[data-admission-portal]'),{identity:'parent-a'});
      sign(); fill(q('[data-admission-portal]'),{rank_1:'2',agree:true});
      if (!q('.admit-error').innerText.includes('跳号')) return false;
      fill(q('[data-admission-portal]'),{rank_1:'2',rank_2:'1',agree:true});
      return body().includes('已确认学校方案') && mock('D2026002').reports[0].group==='draft'
        && mock('D2026002').reports[0].selected[0].id===2;`);
    await screenshot('second-intake-parent.png');
    await run('公校整组递交与撤销、拒绝结果须写原因', `
      await go('admissions/D2026002/plans/1');
      action('submit-public',1);
      if (mock('D2026002').applications.some(a=>a.status!=='submitted')) return false;
      action('retract-public',1);
      if (mock('D2026002').applications.some(a=>a.status!=='planned')) return false;
      action('submit-public',1);
      const [id]=actions('school-result');
      action('school-result',id);
      save({result:'rejected'});
      if (!issue().includes('说明')) return false;
      save({result:'rejected',note:'校方名额已满'});
      return body().includes('校方名额已满');`);
    await run('新公校方案替代旧链接并保留历史应用', `
      const previous=q('a[href^="#portal/admissions/"]').hash.slice(1);
      createPlan(['2','3']);
      await go(previous);
      if (!body().includes('链接不可用')) return false;
      await go('admissions/D2026002/plans/1');
      return body().includes('已被替代') && mock('D2026002').applications.length===2;`);
    await run('私校逐校递交、回撤及保留其他申请', `
      await go('admissions/D2026003/plans/1');
      createPlan(['4','5']); await openParent(); confirmPrivate();
      await go('admissions/D2026003/plans/1');
      const [first]=actions('submit-private');
      action('submit-private',first);
      if (mock('D2026003').applications.map(a=>a.status).join()!=='submitted,not_submitted') return false;
      action('retract-private',first);
      return mock('D2026003').applications.every(a=>a.status==='not_submitted');`);
    await run('家长链接续期、撤销和重发仅作用于当前链接', `
      await go('admissions/D2026003/plans/1');
      createPlan(['5']);
      action('share',2); save({ack:true});
      const original=mock('D2026003').reports[1].token;
      action('extend-plan-link',2); save({ack:true});
      if (AAIE_PLAN_LINKS.get(original).revoked) return false;
      action('revoke-plan-link',2); save({ack:true});
      await go('portal/admissions/' + original);
      if (!body().includes('链接不可用')) return false;
      await go('admissions/D2026003/plans/1');
      action('share',2); save({ack:true});
      return mock('D2026003').reports[1].token!==original;`);
    await run('Offer 文件接受独立于当前最终录取', `
      await go('admissions/D2026002/offers/1');
      offer(1,'northbank-offer.pdf'); offer(2,'lakeside-offer.pdf');
      const [first,second]=actions('accept-offer');
      action('accept-offer',first); save({ack:true});
      if (final('D2026002')) return false;
      action('select-offer',first); save({ack:true});
      action('accept-offer',second); save({ack:true});
      return final('D2026002').offerId===first && mock('D2026002').offers.every(o=>o.status==='accepted');`);
    await run('签回、登记付款、确认凭证是独立状态', `
      action('signed-offer'); save({file:'signed-offer.pdf'});
      action('new-payment'); save({file:'deposit-receipt.pdf',amount:'5000.25',payer:'演示家长'});
      if (final('D2026002').paid) return false;
      action('confirm-payment'); save({ack:true});
      return !!final('D2026002').paid && body().includes('已确认为当前凭证');`);
    await screenshot('second-intake-offer.png');
    await run('有 CoE 时更换最终 Offer 须确认，撤回保留凭证与原件', `
      await go('admissions/D2026002/enrolment/1');
      action('new-document'); save({file:'original-coe.pdf',reference:'COE-001'});
      await go('admissions/D2026002/offers/1');
      const before=final('D2026002').id;
      const [second]=actions('select-offer');
      action('select-offer',second); save({ack:true});
      if (!issue().includes('已有 CoE') || final('D2026002').id!==before) return false;
      save({ack:true,coeAck:true});
      if (final('D2026002').id===before || final('D2026002').paid) return false;
      action('withdraw-offer',second); save({note:'家长变更决定'});
      if (!issue().includes('同时撤回')) return false;
      save({note:'家长变更决定',ack:true});
      const r=mock('D2026002');
      return !final('D2026002') && r.documents[0].file==='original-coe.pdf' && r.payments[0].file==='deposit-receipt.pdf';`);
    await run('转学分支先核对有效和已签 Offer，付款与 CoE 保留原分支归属', `
      await go('admissions/D2026003/followup/1');
      action('add-transfer-branch'); save({school:'4'});
      action('add-transfer-branch'); save({school:'5'});
      const r=mock('D2026003');
      await go('admissions/D2026003/offers/1');
      for (const [index,branch] of r.branches.entries()) {
        action('new-offer'); save({branch:String(branch.id),course:'Year 11',file:'transfer-offer-' + index + '.pdf'});
      }
      const [first,second]=actions('select-offer');
      action('select-offer',first); save({ack:true});
      if (!issue().includes('有效 Offer 和已签文件')) return false;
      close();
      for (const id of [first,second]) {
        action('validate-transfer-offer',id); save({ack:true});
        action('sign-transfer-offer',id); save({file:'signed-transfer-' + id + '.pdf'});
      }
      action('select-offer',first); save({ack:true});
      action('new-payment'); save({file:'branch-receipt.pdf',amount:'3000'});
      action('confirm-payment'); save({ack:true});
      await go('admissions/D2026003/enrolment/1');
      action('new-document'); save({file:'branch-coe.pdf'});
      await go('admissions/D2026003/offers/1');
      action('select-offer',second); save({ack:true,note:'家庭选择第二校',resetPayment:true});
      return final('D2026003')?.offerId===second && !final('D2026003').paid &&
        r.documents[0].branchId===r.branches[0].id && r.branches[0].status==='withdrawn';`);
    await run('转学 CoE 门槛、未到期转换阻止、取消留痕、到期切换', `
      await go('admissions/D2026003/enrolment/1');
      action('new-document'); save({file:'transfer-coe.pdf'});
      if (!issue().includes('付款凭证')) return false;
      close();
      const prior=mock('D2026003').currentSchool;
      action('schedule'); save({school:'Hawthorn Grammar',date:'2099-02-01',note:'校方确认'});
      action('apply-transition'); save({ack:true});
      if (!issue().includes('不能提前') || prior!==mock('D2026003').currentSchool) return false;
      close(); action('cancel-transition'); save({note:'更改入学日期'});
      action('schedule'); save({school:'Hawthorn Grammar',date:day(),note:'确认今日生效'});
      action('apply-transition'); save({ack:true});
      const r=mock('D2026003');
      return r.currentSchool==='Hawthorn Grammar' && r.transitions.map(row=>row.status).join()==='cancelled,applied';`);
    await run('500 防重复，590 须确认且不生成收费，递交和下签分别记录', `
      await go('admissions/D2026002/visa/1');
      action('new-500'); action('new-500');
      if (!issue().includes('相同对象')) return false;
      action('new-590'); save({});
      if (mock('D2026002').visas.length!==1) return false;
      save({parent:'母亲',ack:true});
      const [id]=actions('lodge-visa'); action('lodge-visa',id); save({date:day(),file:'acknowledgement.pdf'});
      action('visa-result',id); save({date:day(),file:'visa-grant.pdf'});
      const r=mock('D2026002');
      return r.visas[0].status==='granted' && r.visas[1].subclass==='590' && r.payments.length===1;`);
    await run('高等教育每轮仅一份已接受 Offer', `
      await go('admissions/D2026004/followup/1');
      action('new-higher'); save({course:'Bachelor of Science'}); action('submit-higher');
      const application=mock('D2026004').applications[0];
      await go('admissions/D2026004/offers/1');
      for (const file of ['university-a.pdf','university-b.pdf']) {
        action('new-offer'); save({application:String(application.id),file,course:application.course});
      }
      const [first,second]=actions('accept-higher');
      action('accept-higher',first); save({ack:true}); action('accept-higher',second); save({ack:true});
      const valid=issue().includes('已经有') && final('D2026004').offerId===first;
      close();
      await go('admissions/D2026004/enrolment/1');
      action('new-document'); save({file:'university-coe.pdf'});
      if (mock('D2026004').documents[0].applicationId) return false;
      action('link-higher-coe'); save({application:String(application.id)});
      return valid && body().includes('已关联大学申请');`);
    await run('校内升学完成门槛与成功路径保留原因', `
      await go('admissions/D2026005/followup/1');
      if (actions('complete-progression').length || !body().includes('最新成绩单尚未')) return false;
      await go('admissions/D2026005/plans/1');
      createPlan(['4','5']); await openParent(); confirmPrivate();
      await go('admissions/D2026005/plans/1'); action('submit-private');
      const app=mock('D2026005').applications[0];
      await go('admissions/D2026005/offers/1');
      action('new-offer'); save({application:String(app.id),offerType:'conditional',course:'Year 11',file:'conditional.pdf'});
      action('select-offer',actions('select-offer')[0]); save({ack:true});
      if (!issue().includes('有条件')) return false;
      close(); action('new-offer'); save({application:String(app.id),offerType:'unconditional',course:'Year 11',file:'unconditional.pdf'});
      action('select-offer',actions('select-offer').at(-1)); save({ack:true});
      action('signed-offer'); save({file:'signed-progression.pdf'});
      action('new-payment'); save({file:'progression-payment.pdf',amount:'7000'});
      action('confirm-payment'); save({ack:true});
      await go('admissions/D2026005/enrolment/1');
      action('new-document'); save({kind:'COE',file:'progression-coe.pdf'});
      action('schedule'); save({school:'Hawthorn Grammar',date:day(),note:'最终学校'});
      await go('admissions/D2026005/followup/1');
      action('follow-evidence'); save({transcript:'verified-transcript.pdf',unresolved:'0',oshc:'Existing OSHC 102'});
      if (!actions('complete-progression').length) return false;
      action('complete-progression'); save({note:'本轮证据齐全',ack:true});
      return mock('D2026005').completed==='本轮证据齐全';`);
    await run('只读角色和历史轮次不能修改，轮次数据互相隔离', `
      setRole('只读');
      await go('admissions/D2026002/offers/1');
      if (q('[data-admission-action]')) return false;
      setRole('管理员');
      const s=studentById('D2026002'); const cycles=stuCycles(s,stuDetail(s.id));
      cycles[0].status='closed';
      cycles.push({id:'2',type:'initial',status:'active'});
      await go('admissions/D2026002/offers/2');
      if (body().includes('northbank-offer.pdf')) return false;
      await go('admissions/D2026002/offers/1');
      return body().includes('northbank-offer.pdf') && !q('[data-admission-action]');`);
    await viewport(390,844,true);
    await run('390px 入学工作区无横向溢出', `
      await go('admissions/D2026003/enrolment/1');
      return document.documentElement.scrollWidth <= innerWidth && body().includes('学校转换');`);
    await screenshot('second-intake-mobile.png');
    await viewport(1440,1000,false);
    await load('crm-redesign-demo.html','admissions',true);
    await install();
    await run('离线单文件可打开并进入大学申请，第一批工作台仍可访问', `
      click('a[href^="#admissions/D2026004"]');
      await new Promise(resolve=>setTimeout(resolve,80));
      if (!body().includes('高等教育申请')) return false;
      await go('dashboard');
      return body().includes('首次申请') && location.protocol==='file:';`);
    assert.deepEqual(exceptions,[]);
  } catch (error) {
    failure = String(error.stack || error);
    console.error(failure);
    process.exitCode = 1;
  } finally {
    const browser = await send('Browser.getVersion');
    fs.writeFileSync(path.join(__dirname,'second-intake-browser-results.json'),JSON.stringify({
      browser:browser.product, testedAt:new Date().toISOString(), desktop:'1440 × 1000', mobile:'390 × 844', passed:results,
      runtimeExceptions:exceptions, ...(failure ? {failure} : {}),
    },null,2)+'\n');
    ws.close();
  }

  function goRoute(hash) {
    return evaluate(`browserAcceptance.go(${JSON.stringify(hash)})`);
  }
}

main().catch((error)=>{console.error(error);process.exitCode=1;});
