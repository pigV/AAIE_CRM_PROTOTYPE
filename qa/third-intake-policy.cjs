'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const sourceRoot = process.env.AAIE_PRODUCTION_SOURCE || '/Volumes/Data/AAIE_CRM/main';
const policy = fs.readFileSync(path.join(root, 'third-intake-policy.js'), 'utf8');
const decide = vm.runInNewContext(policy + '\nfinAdmissionPaymentDecision');
const scenes = [
  {branch: 'ordinary', active: true, file: false, event: 'save', expected: 'complete'},
  {branch: 'ordinary', active: false, file: false, event: 'save', expected: 'student-only'},
  {branch: 'ordinary', active: true, file: true, event: 'save', expected: 'review'},
  {branch: 'ordinary', active: true, file: true, event: 'approve', expected: 'complete'},
  {branch: 'ordinary', active: false, file: true, event: 'approve', expected: 'student-only'},
  {branch: 'transfer', active: false, file: false, event: 'save', expected: 'denied'},
  {branch: 'transfer', active: true, file: false, event: 'save', expected: 'linked'},
  {branch: 'transfer', active: true, file: true, event: 'approve', expected: 'complete'},
  {branch: 'transfer', active: true, exact: true, file: false, event: 'confirm', expected: 'complete'},
  {branch: 'transfer', active: true, exact: false, file: true, event: 'confirm', expected: 'denied'},
];
for (const row of scenes) assert.equal(decide(row), row.expected, JSON.stringify(row));

const prod = spawnSync('python3', ['-B', '-c', `
import json, pathlib, sqlite3, sys
root = pathlib.Path(sys.argv[1])
sys.path.insert(0,str(root))
from student_lifecycle.fact_binding import record_current_payment_evidence
out = []
for active in (True,False):
    db = sqlite3.connect(':memory:')
    db.executescript("""
      CREATE TABLE application_cycles(id,student_id,status,sequence_no);
      INSERT INTO application_cycles VALUES (7,'D2026002','active',1);
      CREATE TABLE cycle_final_acceptances(id,application_cycle_id,acceptance_status,payment_completed_at,updated_at);
      CREATE TABLE cycle_final_acceptance_history(application_cycle_id,final_acceptance_id,event_type,new_value_json,occurred_at,actor_user_id,actor_name,created_at);
    """)
    if active: db.execute("INSERT INTO cycle_final_acceptances VALUES (11,7,'active',NULL,NULL)")
    for payment in (31,32): record_current_payment_evidence(db,student_id='D2026002',payment_record_id=payment,occurred_at='2026-12-09T10:30:00+11:00')
    out.append([db.execute("SELECT count(*) FROM cycle_final_acceptances WHERE payment_completed_at IS NOT NULL").fetchone()[0],
                [json.loads(r[0])['payment_record_id'] for r in db.execute('SELECT new_value_json FROM cycle_final_acceptance_history')]])
from revenue.money import commission_gst_amounts
from revenue.client_refunds import _proportional_cents
commission=[commission_gst_amounts(cents,mode) for cents in (0,1,5,11,340000) for mode in ('exclusive','inclusive','none')]
refund=[_proportional_cents(amount,total,share) for amount,total,share in [(11000,55000,5000),(1,2,1),(330,997,710),(75000,123467,82654)]]
print(json.dumps([out,commission,refund]))
`, sourceRoot], {encoding: 'utf8'});
assert.equal(prod.status, 0, prod.stderr);
const [transferFacts, productionAmounts, productionProration] = JSON.parse(prod.stdout);
assert.deepEqual(transferFacts, [[1,[31]], [0,[]]]);
const context = vm.createContext({FIN_DATE:'2026-12-09'});
for (const name of ['third-intake-commission.js','third-intake-billing.js']) {
  vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),context);
}
const evaluate = expression => vm.runInContext(expression,context);
const estimates = [0,1,5,11,340000].flatMap(cents => ['exclusive','inclusive','none'].map(mode => {
  const {net,tax,gross} = evaluate(`finCommissionAmounts(${cents},${JSON.stringify(mode)})`);
  return {net_cents:net,gst_cents:tax,gross_cents:gross};
}));
assert.deepEqual(estimates,productionAmounts);
const refunds = [[11000,55000,5000],[1,2,1],[330,997,710],[75000,123467,82654]]
  .map(args => evaluate(`finBillingShare(${args.join(',')})`));
assert.deepEqual(refunds,productionProration);
console.log('10 shared intake payment decisions, 2 production SQLite cases, 15 GST and 4 refund rounding comparisons');
