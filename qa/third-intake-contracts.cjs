const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const ctx = vm.createContext({ console, structuredClone });
function run(code) {
  return vm.runInContext(code, ctx);
}
run(`
  const FIN_DATE = '2026-12-09';
  function finCan() { return true; }
  const STU_CONTRACT_TYPES = { NewInternationalStudentContract: '新留学生合同', TransferApplicationContract: '转学申请合同', LocalStudentApplicationContract: '本地生申请合同' };
  const STATE_RECORD = { id: 'D1', name: '学生' };
  const STATE_DETAIL = { contracts: [] };
  const AAIE_INTAKE = { contractLinks: [] };
  const state = { role: '管理员' };
  function stuCycleHistory() {}
  function finSyncContract() { state.syncCount = (state.syncCount || 0) + 1; }
`);
run(fs.readFileSync(path.resolve(__dirname, '../third-intake-contracts.js'), 'utf8'));

assert.match(run(`finPublishedInvoiceTemplate('demonstration-school').id`), /INV-BASE/);
assert.equal(run(`finPublishedInvoiceTemplate('demonstration-school').profile.approved`), true);
assert.throws(() => run(`finContractTemplateSnapshot('NewInternationalStudentContract', 'legacy_v6')`), /unrecognized token:.*13 values for 12 columns/);
assert.equal(run(`finContractTemplateSnapshot('NewInternationalStudentContract', 'published_v2').fee`), '2400.00');
run(`
  const contract = { id:'CASE1', status:'Sent', contract_type:'NewInternationalStudentContract' };
  const transfer = { id:'CASE2', status:'ParentSigned', contract_type:'TransferApplicationContract' };
  STATE_DETAIL.contracts.push(contract, transfer);
  AAIE_INTAKE.contractLinks.push({id:'L1', contract, student:STATE_RECORD.id});
`);
run(`finUpdateContractStatus(STATE_RECORD, STATE_DETAIL, contract, 'FullyExecuted')`);
assert.equal(run(`contract.status`), 'FullyExecuted');
assert.equal(run(`state.syncCount`), 1);
assert.equal(run(`contract.finalDocument`), undefined);
assert.throws(() => run(`finUpdateContractStatus(STATE_RECORD, STATE_DETAIL, transfer, 'FullyExecuted')`), /最终版 PDF/);
assert.equal(run(`transfer.status`), 'ParentSigned');
run(`finVoidContract(STATE_RECORD, STATE_DETAIL, contract, 'wrong_signature', '')`);
assert.equal(run(`contract.status`), 'Voided');
assert.equal(run(`AAIE_INTAKE.contractLinks[0].revokedAt.length > 0`), true);
console.log('Third intake contract and template policy passed.');
