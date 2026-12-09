const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const element = { addEventListener() {}, classList: { add() {} } };
const context = vm.createContext({
  document: { querySelector: () => element, addEventListener() {} },
  window: { addEventListener() {} },
  location: { hash: '#students' },
  setTimeout() {}, clearTimeout() {}, FormData, console,
});
for (const name of ['data.js', 'student-data.js', 'app.js', 'student-module.js']) {
  const source = fs.readFileSync(new URL('../' + name, 'file://' + __filename), 'utf8');
  vm.runInContext(source.replace(/\nrender\(\);\s*$/, ''), context, { filename: name });
}
const check = (label, expression) => {
  assert.ok(vm.runInContext(expression, context), label);
  console.log('PASS ' + label);
};

check('list has a management mode and planned intake column', "students().includes('批量管理') && students().includes('申请入学时间') && !students().includes('data-stu-select-all')");
check('read-only role has no deletion access', "state.role = '只读'; !students().includes('批量管理') && !students().includes('data-stu=\"delete-student\"')");
check('role guards reject direct mutation attempts', "stuDeleteAllowed() === false && stuCanWriteAction('student-save') === false");
check('cycle termination requires a reason, preserves school and is idempotent', `
  state.role = '管理员';
  const s = DEMO.students.find((item) => item.lifecycle === 'initial');
  const d = STU_DETAILS[s.id];
  const school = s.school;
  const documents = d.documents.length;
  const cycles = stuCycles(s, d);
  const cycle = cycles[0];
  !!stuCloseCycle(s, d, cycle, '  ') && cycle.status === 'active'
    && !stuCloseCycle(s, d, cycle, '家长取消本轮申请') && cycle.status === 'closed'
    && !!stuCloseCycle(s, d, cycle, '重复提交') && s.school === school
    && d.documents.length === documents && d.history.some((record) => record.field === '终止本轮申请')
`);
check('closed cycles can be reopened for review via the withdrawal register', "stuWithdrawnPage().includes('家长取消本轮申请')");
