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
      if (await evaluate("typeof stuReadZipDirectory === 'function' && typeof aaieDashboard === 'function' && !!document.querySelector('main')")) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('prototype load timed out');
  };
  const screenshot = async (name) => {
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(shot.data, 'base64'));
  };
  const helpers = `const $q = (selector) => document.querySelector(selector);
    const click = (selector) => { const element = $q(selector); if (!element) throw new Error('missing ' + selector); element.click(); };
    const set = (selector, value) => { $q(selector).value = value; };
    const submit = () => $q('#stu-form').requestSubmit();
    const text = () => $q('main').innerText;
    const dialog = () => $q('#dialog').open;
    const go = (hash) => new Promise((resolve) => {
      addEventListener('hashchange', () => resolve(true), { once: true });
      location.hash = hash;
    });`;

  try {
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Page.enable');
    await send('Runtime.enable');
    await viewport(1440, 1000, false);
    await load();
    await evaluate(helpers);
    await check('工作台显示首次申请阶段并下钻同一筛选', `(async () => {
      click('[data-stage="02_contract_creation"]');
      await new Promise(resolve => setTimeout(resolve,100));
      const valid = location.hash === '#students' && stuFilters().stage === '02_contract_creation';
      await go('dashboard'); return valid;
    })()`);
    await screenshot('first-intake-desktop.png');
    await check('只读角色禁止家长表单直达和生成', `(async () => {
      set('#role','只读'); $q('#role').dispatchEvent(new Event('change',{bubbles:true}));
      if ($q('[data-aaie-action=parent-create]')) return false;
      await go('parent/links');
      const denied = text().includes('无权');
      set('#role','管理员'); $q('#role').dispatchEvent(new Event('change',{bubbles:true}));
      return denied;
    })()`);
    await check('创建七天普通申请链接，打开前无学生档案', `
      click('[data-aaie-action=parent-create]'); set('[name=type]','ordinary_new_application');
      set('[name=hint]','首轮端到端测试'); $q('#aaie-parent-create').requestSubmit();
      var formLink = aaieFirstIntakeLinks()[0];
      var originalStudentCount = DEMO.students.length;
      dialog() && !formLink.student && formLink.type === 'ordinary_new_application'
        && Math.abs(Date.parse(formLink.expires) - Date.now() - 604800000) < 5000
    `);
    await check('家长未验证禁止编辑，成功绑定微信演示身份', `(async () => {
      await go('portal/intake/' + formLink.id);
      if ($q('#aaie-intake-form') || !text().includes('验证家长身份')) return false;
      $q('[data-aaie-form=identify]').requestSubmit();
      return !!$q('#aaie-intake-form') && formLink.identity === 'parent-a';
    })()`);
    await check('草稿保存、身份不一致阻止回读、正确身份可继续', `
      set('#aaie-intake-form [name=passport_first_name]','Nora');
      click('[data-aaie-action=save-draft]');
      click('[data-aaie-action=forget-identity]');
      set('[name=identity]','parent-b'); $q('[data-aaie-form=identify]').requestSubmit();
      const rejected = !$q('#aaie-intake-form') && text().includes('已绑定其他微信身份');
      set('[name=identity]','parent-a'); $q('[data-aaie-form=identify]').requestSubmit();
      rejected && $q('#aaie-intake-form [name=passport_first_name]').value === 'Nora'
    `);
    await check('家长编辑自动保存并可回读新版本', `(async () => {
      const version = formLink.revision;
      const input = $q('#aaie-intake-form [name=passport_first_name]');
      input.value = 'Nora'; input.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(resolve => setTimeout(resolve,1050));
      return formLink.revision === version + 1 && formLink.draft.passport_first_name === 'Nora';
    })()`);
    await check('过时版本和必填缺失阻止提交', `
      $q('#aaie-intake-form').dataset.revision = '0';
      $q('#aaie-intake-form').requestSubmit();
      const stale = text().includes('草稿版本已更新') && DEMO.students.length === originalStudentCount;
      render(); $q('#aaie-intake-form').requestSubmit();
      stale && text().includes('请完善') && DEMO.students.length === originalStudentCount
    `);
    await check('样例资料可写入，缺声明不建档', `
      const fixture = STU_DETAILS.D2026002.profile;
      for (const section of STU_PROFILE_ORDER) {
        for (const [name, value] of Object.entries(fixture[section])) {
          for (const input of document.querySelectorAll('#aaie-intake-form [name="' + name + '"]')) {
            if (input.type === 'radio') input.checked = input.value === value;
            else if (input.type === 'checkbox') input.checked = Array.isArray(value) && value.includes(input.value);
            else input.value = value || '';
          }
        }
      }
      set('#aaie-intake-form [name=passport_first_name]','Nora');
      set('#aaie-intake-form [name=student_email]','intake-demo@example.test');
      $q('#aaie-intake-form').requestSubmit();
      text().includes('请先勾选资料真实完整声明') && !formLink.student
    `);
    await screenshot('first-intake-parent-form.png');
    await check('家长正式提交立即建档、绑定链接和周期、禁止重提', `
      $q('[name=declaration]').checked = true; $q('#aaie-intake-form').requestSubmit();
      var firstStudent = studentById(formLink.student);
      var firstDetail = stuDetail(formLink.student);
      const valid = !!firstStudent && /^[0-9]{8}$/.test(firstStudent.id) && DEMO.students.length === originalStudentCount + 1
        && firstDetail.initialIntake.parentToken === formLink.id && stuCurrentCycle(firstStudent, firstDetail).type === 'initial'
        && firstDetail.parent_form_submitted && aaieStageForStudent(firstStudent, firstDetail) === '02_contract_creation';
      render();
      valid && text().includes('已提交') && !$q('#aaie-intake-form') && DEMO.students.length === originalStudentCount + 1
    `);
    await check('员工从已提交档案回读新建学生和实存字段', `(async () => {
      await go('parent/submitted');
      click('a[href="#student/' + firstStudent.id + '/profile"]');
      await new Promise(resolve => setTimeout(resolve,100));
      return text().includes('intake-demo@example.test') && text().includes('等待建立合同');
    })()`);
    await check('签署链接生成失败保留合同，员工重试后进入等待签署', `(async () => {
      await go('student/' + firstStudent.id + '/contracts');
      click('[data-stu=contract-new]');
      $q('[name=scopes]').checked = true; set('[name=signing_service]','failed');
      $q('#stu-form').requestSubmit();
      if (firstDetail.contracts.length !== 1 || firstDetail.contracts[0].status !== 'Draft'
        || aaieStageForStudent(firstStudent, firstDetail) !== 'contract_preparation') return false;
      click('[data-stu=contract-link]');
      var contract = firstDetail.contracts[0];
      window.testContract = contract;
      window.testSignature = AAIE_INTAKE.contractLinks.find(row => row.id === contract?.signingLink);
      return !!window.testSignature && contract.status === 'Sent' && contract.cycleId === '1'
        && aaieStageForStudent(firstStudent, firstDetail) === '03_contract_signature';
    })()`);
    await check('合同签署验证身份、声明和非空签名', `(async () => {
      await go('portal/sign/' + testSignature.id);
      if ($q('[data-aaie-form=contract-submit]')) return false;
      $q('[data-aaie-form=identify]').requestSubmit();
      const form = $q('[data-aaie-form=contract-submit]');
      form.requestSubmit();
      if (!text().includes('请先勾选确认声明')) return false;
      $q('[name=declaration]').checked = true;
      form.requestSubmit();
      return text().includes('请在签名区签名') && testContract.status === 'Sent';
    })()`);
    await screenshot('first-intake-contract-sign.png');
    const bounds = await evaluate(`(() => {
      const canvas = document.querySelector('canvas.aaie-signature'); canvas.scrollIntoView({block:'center'});
      const r = canvas.getBoundingClientRect();
      return { x:r.left+30, y:r.top+25 };
    })()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...bounds});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:bounds.x+37,y:bounds.y+21});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:bounds.x+37,y:bounds.y+21});
    await check('归档失败保留家长签署，停止等待家长，签署不能重复', `
      set('[name=archive]','failed');
      $q('[data-aaie-form=contract-submit]').requestSubmit();
      const retained = testContract.status === 'ParentSigned' && testContract.archiveStatus === 'failed'
        && aaieStageForStudent(firstStudent, firstDetail) === (typeof finContractPage === 'function' ? 'contract_execution_pending' : 'waiting_school_plan');
      render();
      retained && text().includes('家长签署已保存') && !$q('[data-aaie-form=contract-submit]')
    `);
    await check('员工归档重试，双方签署状态可回读', `(async () => {
      await go('student/' + firstStudent.id + '/contracts');
      click('[data-stu=contract-execute]');
      return testContract.status === 'FullyExecuted' && testContract.archiveStatus === 'archived' && !!testContract.finalDocument;
    })()`);
    await check('材料缺件阻止完成，取消上传审核不落档', `(async () => {
      await go('student/' + firstStudent.id + '/applications');
      click('[data-stu=materials-check]');
      if (!$q('#toast').textContent.includes('缺少') || firstDetail.materials_checked) return false;
      click('[data-stu=material-upload]');
      const files = new DataTransfer();
      files.items.add(new File(['demo'], 'cancelled-sample.pdf'));
      $q('#aaie-upload [name=files]').files = files.files;
      $q('#aaie-upload').requestSubmit();
      await new Promise(resolve => setTimeout(resolve,100));
      if (!$q('#aaie-review') || firstDetail.documents.length) return false;
      click('[data-action=close-dialog]');
      return firstDetail.documents.length === 0;
    })()`);
    await check('ZIP 拆分并复核后材料写入同一学生，审核完成及历史可读', `(async () => {
      click('[data-stu=material-upload]');
      const files = new DataTransfer();
      const bundle = stuZipStored({
        'materials/passport.pdf':'demo','materials/birth.pdf':'demo',
        'materials/transcript.pdf':'demo','materials/vaccination.pdf':'demo','__MACOSX/._hidden.pdf':'skip'
      });
      files.items.add(new File([bundle], 'materials.zip', {type:'application/zip'}));
      $q('#aaie-upload [name=files]').files = files.files;
      $q('#aaie-upload').requestSubmit();
      await new Promise(resolve => setTimeout(resolve,120));
      aaieRequiredMaterialTypes(firstStudent.grade).forEach((type, index) => set('#aaie-review [name=type_'+index+']',type));
      $q('#aaie-review').requestSubmit();
      if (firstDetail.documents.length !== 4) return false;
      click('[data-stu=materials-check]');
      if (!firstDetail.materials_checked || !text().includes('材料审核已完成')) return false;
      await go('student/' + firstStudent.id + '/history');
      return text().includes('材料审核完成') && firstDetail.initialIntake.cycleId === testContract.cycleId;
    })()`);
    await check('合同中心可按同一学生回读归档状态', `(async () => {
      await go('contracts/intake');
      return text().includes(firstStudent.id) && text().includes('双方签署完成');
    })()`);
    await check('系统总览原入口和独立首次申请工作台均可打开', `(async () => {
      await go('dashboard/overview');
      if (!text().includes('今日工作台')) return false;
      await go('dashboard');
      return text().includes('首次申请阶段') && text().includes('NORA');
    })()`);
    await check('撤销、重新生成和过期链接各自阻止旧链接提交', `(async () => {
      await go('parent/links');
      click('[data-aaie-action=parent-create]'); set('[name=type]','ordinary_new_application'); $q('#aaie-parent-create').requestSubmit();
      const old = aaieFirstIntakeLinks()[0]; click('[data-action=close-dialog]');
      click('[data-aaie-action=parent-revoke][data-id="'+old.id+'"]');
      click('[data-aaie-action=confirm-parent-revoke]');
      if (aaieParentLinkStatus(old) !== 'Revoked') return false;
      click('[data-aaie-action=parent-regenerate][data-id="'+old.id+'"]');
      const replacement = aaieFirstIntakeLinks()[0]; replacement.expires = '2000-01-01T00:00:00Z';
      await go('portal/intake/'+replacement.id);
      if (!text().includes('已过期') || $q('#aaie-intake-form')) return false;
      await go('portal/intake/'+old.id);
      return old.id !== replacement.id && text().includes('已撤销');
    })()`);
    await check('手工建档、Excel 建档均保留未提交状态', `(async () => {
      await go('students');
      click('[data-stu=new-student]');
      const fixture = STU_DETAILS.D2026002.profile;
      for (const section of STU_PROFILE_ORDER) {
        for (const [name, value] of Object.entries(fixture[section])) {
          for (const input of document.querySelectorAll('#stu-form [name="' + name + '"]')) {
            if (input.type === 'radio') input.checked = input.value === value;
            else if (input.type === 'checkbox') input.checked = Array.isArray(value) && value.includes(input.value);
            else input.value = value || '';
          }
        }
      }
      set('#stu-form [name=passport_first_name]', 'MANUALINTAKE');
      $q('#stu-form').requestSubmit();
      await new Promise(resolve => setTimeout(resolve,100));
      const manual = DEMO.students[0], manualDetail = stuDetail(manual.id);
      if (!manual.english.includes('MANUALINTAKE') || manualDetail.parent_form_submitted || stuCurrentCycle(manual, manualDetail)) return false;
      await go('students'); click('[data-stu=excel-import]');
      const values = Object.assign({}, ...STU_PROFILE_ORDER.map(key => fixture[key]), {passport_first_name:'XLSXINTAKE'});
      const files = new DataTransfer();
      files.items.add(new File([stuWorkbook(values)],'StudentInfo.xlsx',{type:STU_XLSX_TYPE}));
      $q('#stu-form input[type=file]').files = files.files; $q('#stu-form').requestSubmit();
      await new Promise(resolve => setTimeout(resolve,140));
      click('[data-stu=excel-create]');
      await new Promise(resolve => setTimeout(resolve,100));
      const excel = DEMO.students[0], excelDetail = stuDetail(excel.id);
      return excel.english.includes('XLSXINTAKE') && excelDetail.initialIntake.source === 'excel'
        && !excelDetail.parent_form_submitted && excel.id !== manual.id;
    })()`);
    await viewport(390, 844, true);
    await load('index.html');
    await evaluate(helpers);
    await check('390px 手机工作台底栏和阶段入口可用，无横向溢出', `
      innerWidth === 390 && document.documentElement.scrollWidth <= innerWidth
      && getComputedStyle($q('.aaie-mobile-nav')).display !== 'none' && !!$q('[data-stage="02_contract_creation"]')
    `);
    await screenshot('first-intake-mobile.png');
    await check('390px 手机可打开真实学生筛选入口', `(async () => {
      click('[data-stage="01_parent_form"]');
      await new Promise(resolve => setTimeout(resolve,100));
      return location.hash === '#students' && stuFilters().stage === '01_parent_form' && document.documentElement.scrollWidth <= innerWidth;
    })()`);
    await check('390px 家长端从链接绑定身份后可填写长表单', `(async () => {
      await go('parent/links');
      click('[data-aaie-action=parent-create]'); set('[name=type]','ordinary_new_application'); $q('#aaie-parent-create').requestSubmit();
      const link = aaieFirstIntakeLinks()[0]; await go('portal/intake/' + link.id);
      $q('[data-aaie-form=identify]').requestSubmit();
      return !!$q('#aaie-intake-form') && document.documentElement.scrollWidth <= innerWidth;
    })()`);
    await screenshot('first-intake-mobile-family.png');
    await load('crm-redesign-demo.html', 'dashboard', true);
    await evaluate(helpers);
    await check('单文件版从本地直接打开，可生成并打开家长链接', `
      click('[data-aaie-action=parent-create]'); set('[name=type]', 'ordinary_new_application');
      $q('#aaie-parent-create').requestSubmit();
      location.protocol === 'file:' && !!$q('#dialog a[href^="#portal/intake/"]')
    `);
    assert.deepEqual(exceptions, []);
  } finally {
    ws.close();
    fs.writeFileSync(path.join(__dirname, 'first-intake-browser-results.json'), JSON.stringify({ passed: results, exceptions }, null, 2) + '\n');
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
