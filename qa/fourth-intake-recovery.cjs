'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const source = readFileSync(require('node:path').join(__dirname,'..','fourth-intake-recovery.js'), 'utf8');
runInNewContext(source + `
  assert.equal(opRestoreTarget('HR-1210-1500').kind, 'Hourly');
  assert.throws(() => opRestoreTarget('OUTSIDE-01'), /受控/);
  assert.throws(() => opRestoreTarget('MISSING-01'), /不存在/);
  assert.equal(opRestoreImpact(opRestoreTarget('DM-1209'))[0][1], '缺失');
  assert.equal(opRestoreImpact(opRestoreTarget('DB-1208'))[1][1], '失败');
  assert.equal(opScheduleResult({enabled:true, paused:true}, 'Hourly', true, 23, 'healthy'), '已暂停');
  assert.equal(opScheduleResult({enabled:true, paused:false}, 'Hourly', false, 23, 'healthy'), '已跳过');
  assert.equal(opScheduleResult({enabled:true, paused:false}, 'Hourly', true, 23, 'healthy'), '已完成');
  assert.equal(opScheduleResult({enabled:true, paused:false}, 'Daily', false, 23, 'fault'), '失败');
  assert.ok(opSafeChecks('blocked').some(([,status]) => status === '失败'));
  assert.ok(opSafeChecks('clean').every(([,status]) => status === '通过'));
`, {assert});
console.log('11 recovery policy checks passed');
