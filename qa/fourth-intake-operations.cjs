'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

(async () => {
  const runtime = vm.createContext({ crypto: require('node:crypto').webcrypto, TextEncoder, URL });
  const run = (code) => vm.runInContext(code, runtime);
  run(`
    const state = {role: '管理员'};
    const OP_EVENTS = [];
    function opCan(capability) {return Boolean(opActor()) && (capability === 'desktop' || opHasModule(capability));}
    function opEvent(module,action,object,detail,status='success') {
      OP_EVENTS.unshift({module,action,object,detail,status,actorId:opActor()?.id});
    }
  `);
  run(fs.readFileSync(path.resolve(__dirname, '../fourth-intake-operations.js'), 'utf8'));
  assert.equal(run("opActor().role"), '管理员');
  await run("opSaveAccount('',{name:'演示员工',username:'  DEMO.NEW ',password:'fictional-password',role:'顾问',active:'yes'},['files','audit'])");
  const id = run("opAccounts.find(row=>row.username==='demo.new').id");
  assert.equal(run(`opAccounts.find(row=>row.id==='${id}').temporaryPassword`), true);
  run(`state.opAccountId='${id}'`);
  assert.equal(run("opHasModule('files')"), true);
  assert.equal(run("opHasModule('file-download')"), false);
  assert.equal(run("opAuditRows({}).length"), 0);
  run("delete state.opAccountId");
  const version = run(`opAccounts.find(row=>row.id==='${id}').sessionVersion`);
  run(`opSavePermissions('${id}',{role:'顾问',active:'no'},['files'])`);
  assert.equal(run(`opAccounts.find(row=>row.id==='${id}').sessionVersion`), version);
  run(`opToggleAccount('${id}'); opToggleAccount('${id}')`);
  assert.equal(run(`opAccounts.find(row=>row.id==='${id}').sessionVersion`), version+1);
  assert.throws(()=>run("opParseWebAddress('ftp://example.test')"), /HTTP/);
  run("opSaveDrive({folder:'demo-folder',publicBase:'https://crm.example.test',clientId:'configured',clientSecret:'configured'})");
  assert.equal(run("OP_SETTINGS.drive.clientSecret"), true);
  run("opSaveDrive({folder:'demo-folder',publicBase:'https://crm.example.test',clientSecret:''})");
  assert.equal(run("OP_SETTINGS.drive.clientSecret"), true);
  run("opSaveDrive({folder:'demo-folder',publicBase:'https://crm.example.test',clear_clientSecret:'yes'})");
  assert.equal(run("OP_SETTINGS.drive.clientSecret"), false);
  console.log('Fourth intake operations policies passed.');
})().catch((error) => {console.error(error);process.exitCode=1;});
