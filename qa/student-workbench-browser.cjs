const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');

const origin = 'http://127.0.0.1:9137';
const results = [];
const exceptions = [];

async function main() {
  const pages = await (await fetch('http://127.0.0.1:9229/json/list')).json();
  const page = pages.find((target) => target.type === 'page' && target.url.startsWith(origin));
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
  const load = async (file = 'index.html', route = 'students') => {
    await send('Page.navigate', { url: origin + '/' + file + '?' + Date.now() + '#' + route });
    for (let attempt = 0; attempt < 40; attempt++) {
      if (await evaluate("typeof stuCycles === 'function' && !!document.querySelector('main')")) return;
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
    await send('Page.enable');
    await send('Runtime.enable');
    await viewport(1440, 1050, false);
    await load();
    await evaluate(helpers);
    await check('桌面列表字段与批量管理默认收起', "text().includes('申请入学时间') && !$q('[data-stu-select]') && $q('main').scrollWidth <= $q('main').clientWidth");
    await screenshot('workbench-desktop-list.png');
    await check('组合搜索只返回目标学生', "set('#stu-filter-form input[name=q]', '林悦宁'); $q('#stu-filter-form').requestSubmit(); document.querySelectorAll('.stu-list-table tbody tr[data-id]').length === 1");
    await check('批量删除后可恢复', `
      (async () => {
        click('[data-stu=bulk-toggle]'); click('[data-stu-select-all]'); click('[data-stu=bulk-delete]');
        click('[data-stu=bulk-delete-confirm]');
        if ($q('.stu-list-table tr[data-id=D2026001]')) return false;
        await go('students/deleted');
        click('[data-stu=restore-student][data-id=D2026001]');
        await go('students');
        return text().includes('林悦宁');
      })()
    `);
    await check('只读角色不可进入删除页', `
      (async () => {
        set('#role', '只读'); $q('#role').dispatchEvent(new Event('change', { bubbles: true }));
        if ($q('[data-stu=bulk-toggle]')) return false;
        await go('students/deleted');
        if (!text().includes('无权')) return false;
        set('#role','管理员'); $q('#role').dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()
    `);
    await check('现有档案保存后可查看、可再次编辑', `
      (async () => {
        await go('student/D2026001/profile');
        click('[data-stu=edit-student]'); set('[name=student_email]', 'recheck@example.test');
        submit();
        if (dialog() || !text().includes('recheck@example.test')) return false;
        click('[data-stu=edit-student]');
        const saved = $q('[name=student_email]').value === 'recheck@example.test';
        click('[data-action=close-dialog]');
        return saved;
      })()
    `);
    await evaluate("document.querySelector('#toast').classList.remove('show')");
    await screenshot('workbench-desktop-profile.png');
    await check('材料上传后核对文件名、确认和历史', `
      (async () => {
        await go('student/D2026001/applications');
        click('[data-stu=material-upload]');
        const transfer = new DataTransfer();
        transfer.items.add(new File(['demo'], 'workbench-evidence.pdf', { type: 'application/pdf' }));
        $q('#stu-form input[type=file]').files = transfer.files;
        submit();
        const row = [...document.querySelectorAll('tr')].find((row) => row.innerText.includes('workbench-evidence.pdf') && row.querySelector('[data-stu=doc-review]'));
        if (!row || !row.innerText.includes('待审核')) return false;
        row.querySelector('[data-stu=doc-review]').click(); click('[data-stu=doc-review-confirm]');
        const reviewed = [...document.querySelectorAll('tr')].find((row) => row.innerText.includes('workbench-evidence.pdf') && row.querySelector('[data-stu=doc-review]'));
        if (!reviewed.innerText.includes('已确认')) return false;
        await go('student/D2026001/history');
        const present = text().includes('workbench-evidence.pdf');
        await go('student/D2026001/profile');
        return present;
      })()
    `);
    await check('合同签署链接可撤销，签署 PDF 后可推进并作废留档', `
      (async () => {
        await go('student/D2026008/contracts');
        click('[data-stu=contract-link]');
        const signing = $q('#dialog a[href^="#portal/sign/"]');
        if (!signing || !signing.hash.startsWith('#portal/sign/sign-')) return false;
        click('[data-action=close-dialog]'); click('[data-stu=contract-link-revoke]');
        if ($q('[data-stu=contract-link-revoke]') || STU_DETAILS.D2026008.contracts[0].status !== 'Sent') return false;
        click('[data-stu=contract-signed-upload]');
        const files = new DataTransfer();
        files.items.add(new File(['%PDF-1.4'], 'signed-example.pdf', { type: 'application/pdf' }));
        $q('#stu-form input[type=file]').files = files.files;
        submit();
        if (!text().includes('家长已签署')) return false;
        click('[data-stu=contract-execute]');
        if (!text().includes('双方签署完成')) return false;
        click('[data-stu=contract-delete]'); submit();
        const voided = STU_DETAILS.D2026008.contracts[0].status === 'Voided'
          && STU_DETAILS.D2026008.contracts[0].signedFile === 'signed-example.pdf';
        await go('student/D2026001/profile');
        return voided;
      })()
    `);
    await check('申请周期的合同要求保存与回读', `
      click('[data-stu=cycle-evidence]'); set('[name=decision]', 'optional'); set('[name=reason]', '顾问已核对本轮要求');
      submit(); !dialog() && $q('.stu-cycle-panel').innerText.includes('无需签合同')
    `);
    await check('590 无确认不建案，重复确认不重复建案', `
      (async () => {
        click('[data-stu=visa-case-create][data-key="590"]'); set('[name=applicant]','母亲');
        submit(); if (!dialog()) return false;
        $q('[name=staff_confirm]').checked = true; submit();
        await new Promise((resolve) => setTimeout(resolve, 120));
        if (!text().includes('Subclass 590 · 母亲')) return false;
        click('[data-stu=visa-case-create][data-key="590"]'); set('[name=applicant]','母亲');
        $q('[name=staff_confirm]').checked = true; submit();
        return document.querySelectorAll('.stu-visa-case').length === 1;
      })()
    `);
    await check('终止申请校验、取消及正式演练', `
      (async () => {
        await go('student/D2026001/profile');
        click('[data-stu=cycle-withdraw]'); submit(); if (!dialog()) return false;
        click('[data-action=close-dialog]'); if (!$q('[data-stu=cycle-withdraw]')) return false;
        click('[data-stu=cycle-withdraw]'); set('[name=reason]', '家长要求终止');
        submit(); if (!$q('.stu-cycle-panel').innerText.includes('已终止')) return false;
        await go('students/withdrawn');
        return text().includes('家长要求终止') && text().includes('林悦宁');
      })()
    `);
    await check('终止后生成新周期，历史仍可回看', `
      (async () => {
        await go('student/D2026001/history/1');
        click('[data-stu=cycle-restart]');
        await new Promise((resolve) => setTimeout(resolve, 120));
        if (!$q('.stu-cycle-panel').innerText.includes('第 2 轮')) return false;
        await go('student/D2026001/history/1');
        return $q('.stu-cycle-panel').innerText.includes('家长要求终止') && !$q('[data-stu=cycle-restart]');
      })()
    `);
    await check('Excel 文件读取、缺字段拒绝、预览及建档', `
      (async () => {
        await go('students');
        const open = () => click('[data-stu=excel-import]');
        const attach = (blob) => {
          const transfer = new DataTransfer();
          transfer.items.add(new File([blob], 'AAIE_Student_Info_Template.xlsx', { type: STU_XLSX_TYPE }));
          $q('#stu-form input[type=file]').files = transfer.files;
        };
        const pause = () => new Promise((resolve) => setTimeout(resolve, 150));
        open(); attach(stuWorkbook()); submit(); await pause();
        if (!dialog() || !$q('[data-stu-import-message]').textContent.includes('缺少必填项')) return false;
        const values = Object.assign({}, ...STU_PROFILE_ORDER.map((key) => STU_DETAILS.D2026002.profile[key]),
          { passport_first_name: 'EXCELTEST', passport_last_name: 'LIN', student_email: 'xlsx@example.test' });
        attach(stuWorkbook(values)); submit(); await pause();
        if (!$q('#dialog').innerText.includes('xlsx@example.test')) return false;
        click('[data-stu=excel-create]'); await pause();
        return text().includes('EXCELTEST') && text().includes('xlsx@example.test');
      })()
    `);
    await check('手动建档先拒绝空表单，再显示新编号与档案', `
      (async () => {
        await go('students'); click('[data-stu=new-student]'); submit();
        if (!dialog()) return false;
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
        set('#stu-form [name=passport_first_name]', 'CASETEST');
        submit(); await new Promise((resolve) => setTimeout(resolve, 120));
        return !dialog() && text().includes('CASETEST') && location.hash.includes('/profile');
      })()
    `);
    await check('转学生先确认当前和待入读，再按日期切换并留历史', `
      (async () => {
        await go('student/D2026003/profile');
        click('[data-stu=enrolment-current]');
        set('[name=school]', 'North Campus'); set('[name=reason]', '核对当前学籍'); submit();
        click('[data-stu=enrolment-upcoming]');
        set('[name=school]', 'West Campus'); set('[name=date]', '2026-12-01'); set('[name=reason]', '学校确认待入读'); submit();
        click('[data-stu=enrolment-apply]'); if (dialog() || !$q('#toast').textContent.includes('尚未到')) return false;
        click('[data-stu=enrolment-cancel]'); set('[name=reason]', '学校更新生效日期'); submit();
        click('[data-stu=enrolment-upcoming]');
        set('[name=school]', 'West Campus'); set('[name=date]', '2026-11-08'); set('[name=reason]', '学校确认开始日期'); submit();
        click('[data-stu=enrolment-apply]'); click('[data-stu=enrolment-apply-confirm]');
        const records = STU_DETAILS.D2026003.enrolment;
        return !dialog() && records.current.school === 'West Campus' && records.past[0].school === 'North Campus';
      })()
    `);
    await viewport(390, 844, true);
    await load('index.html');
    await evaluate(helpers);
    await check('390px 手机列表与操作无横向溢出', "innerWidth === 390 && document.documentElement.scrollWidth <= innerWidth && !!$q('.stu-td-created[data-label=申请入学时间]')");
    await screenshot('workbench-mobile-list.png');
    await check('手机阶段下拉可筛选并显示清除按钮', `
      const control = $q('[data-stu-stage-mobile]');
      control.value = '01_parent_form'; control.dispatchEvent(new Event('change', { bubbles: true }));
      !!$q('.stu-chip[data-key=stage]') && $q('[data-stu-stage-mobile]').value === '01_parent_form'
    `);
    await check('390px 手机档案有分区选择和周期操作', `(async () => {
      await go('student/D2026001/profile');
      return !!$q('[data-route-picker]') && !!$q('.stu-cycle-panel') && document.documentElement.scrollWidth <= innerWidth;
    })()`);
    await screenshot('workbench-mobile-profile.png');
    await load('crm-redesign-demo.html');
    await check('单文件版加载学生管理与筛选', "typeof stuCyclePanel === 'function' && !!document.querySelector('.stu-td-created[data-label=申请入学时间]')");
    assert.deepEqual(exceptions, []);
  } finally {
    ws.close();
    fs.writeFileSync(path.join(__dirname, 'student-workbench-results.json'), JSON.stringify({ passed: results, exceptions }, null, 2) + '\n');
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
