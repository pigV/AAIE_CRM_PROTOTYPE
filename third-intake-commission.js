'use strict';

const FIN_COMMISSION_GST = {exclusive:'另加 10% GST', inclusive:'已含 10% GST', none:'无 GST'};
const FIN_COMMISSION_STAGES = ['关闭', '合同', '预览', '签发', '核销'];
const FIN_COMMISSION_TERMS = [0, 7, 15, 30];
const FIN_COMMISSION_CASES = {
    'D2026-FIN01': {payer:'toorak', cycle:'首次申请 · FIN01', component:'EC-FIN01', student:'D2026-FIN01',
        offer:'OFFER-FIN01', commenced:'2026-10-05', visa:'500', visaRef:'GRANT-FIN01', tuition:2000000, tuitionRef:'COE-FIN01'},
    'SCHOOL-TOORAK02': {payer:'toorak',cycle:'首次申请 · FIN02',component:'EC-TOORAK02',student:'D2026005',
        offer:'OFFER-TOORAK02',commenced:'2026-09-14',visa:'500',visaRef:'GRANT-TOORAK02',tuition:2400000,tuitionRef:'COE-TOORAK02'},
    'D2026003': {payer:'toorak', cycle:'转学 · D2026003', component:'EC-TRANSFER', student:'D2026003', transfer:true},
    'D2026004': {payer:'he', cycle:'高教 · D2026004', component:'EC-HE', student:'D2026004', offer:'OFFER-HE',
        commenced:'2026-08-03', visa:'500', tuition:1200000, tuitionRef:'COE-HE', direct:true},
    'VIC-FIN': {payer:'vic', cycle:'首次申请 · VIC', component:'EC-VIC', student:'D2026002', offer:'OFFER-VIC',
        commenced:'2026-10-05', tuition:1000000, tuitionRef:'COE-VIC', visa:'500'},
    'NSW-FIN': {payer:'nsw', cycle:'首次申请 · NSW', component:'EC-NSW', student:'D2026002', offer:'OFFER-NSW',
        commenced:'2026-10-05', tuition:1000000, tuitionRef:'COE-NSW', visa:'500'},
    'ACT-FIN': {payer:'act', cycle:'首次申请 · ACT', component:'EC-ACT', student:'D2026005', offer:'OFFER-ACT',
        commenced:'2026-10-05', tuition:1500000, tuitionRef:'COE-ACT', visa:'500'},
    'SCHOOL-FIN02': {payer:'school', cycle:'在读 · 第二年度', component:'EC-FIN02', student:'D2026005', offer:'OFFER-FIN02',
        commenced:'2026-07-01', tuition:1800000, tuitionRef:'COE-FIN02', visa:'500'},
};

function finCommissionSeed() {
    const payer = (id, name, kind, rate, days, extra={}) => ({
        id, name, kind, stage:4, address:'12 Demo Lane, Testville', email:id+'@example.invalid',
        billingRev:1, mailEnabled:false, mailVerified:false, service:'学校佣金服务',
        rule:{revision:1, state:'active', filename:id+'-contract.pdf', payer:name, rate, days,
            from:'2026-01-01', end:'2026-12-31', gst:'exclusive', term:'首年',
            evidence:'附件 A · 第 2 页，依已提交文件和实际开学计佣', wait:0, ...extra},
        history:[], pending:null,
    });
    return {
        payers:{
            toorak:payer('toorak','示例学院（Toorak 规则演练）','school',1700,15,{rate188:750,wait:30}),
            school:payer('school','青岭中学（虚构）','school',1000,15),
            he:payer('he','东原高教机构（虚构）','provider',1000,15),
            act:payer('act','ACT 教育局规则演练','act',1000,null),
            nsw:payer('nsw','NSW 教育局规则演练','nsw',1700,null,{iec:2000, gst:'exclusive', state:'review'}),
            vic:payer('vic','VIC 教育局规则演练','vic',1200,null,{english:2000}),
        },
        forecasts:{}, evidence:{}, claims:{}, drafts:{}, invoices:{}, events:[], exceptions:{},
        statements:[{id:'MA-DEMO-01', reference:'DEMO-SHARE-01', filename:'example-confirmable.csv', items:[
            {id:'MA-DEMO-01-1', reference:'EC-HE', student:'D2026004', gross:100000, share:20000, payable:80000,
                suggestion:true, confirmation:''},
        ], seed:true}],
        rcti:[], reviews:{}, academic:{}, next:1,
    };
}

const finCommissionState = finCommissionSeed();
function finCommissionSave(event, scope) {
    finCommissionState.events.unshift({event, scope, date:FIN_DATE});
}
function finCommissionId(prefix) {
    return prefix + '-' + String(finCommissionState.next++).padStart(4,'0');
}
function finCommissionError(condition, message) {
    if (!condition) throw new Error(message);
}
function finCommissionSteps(payer, minimum, admin=true) {
    finCommissionError(finCan(admin ? (payer?'pilot':'admin') : 'revenue') && finCan('desktop'), '当前权限或设备不能办理此操作。');
    if (payer) finCommissionError(payer.stage >= minimum, '该主体的'+FIN_COMMISSION_STAGES[minimum]+'阶段未开放。');
}
function finCommissionCents(input) {
    const value = String(input ?? '').trim();
    finCommissionError(/^\d+(?:\.\d{1,2})?$/.test(value), '请填写有效金额，最多两位小数。');
    const [whole, decimal=''] = value.split('.');
    const cents = Number(whole)*100+Number(decimal.padEnd(2,'0'));
    finCommissionError(Number.isSafeInteger(cents), '金额超过可处理范围。');
    return cents;
}
function finCommissionPlus(day, days) {
    const date = new Date(day+'T00:00:00Z');
    date.setUTCDate(date.getUTCDate()+days);
    return date.toISOString().slice(0,10);
}
function finCommissionNextYear(day) {
    const [year,month,date]=day.split('-').map(Number);
    const last=new Date(Date.UTC(year+1,month,0)).getUTCDate();
    return [year+1,String(month).padStart(2,'0'),String(Math.min(last,date)).padStart(2,'0')].join('-');
}
function finCommissionDay(value, earliest='2000-01-01', latest=FIN_DATE) {
    const day = String(value || '');
    finCommissionError(/^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) &&
        new Date(day).toISOString().slice(0,10) === day && day >= earliest && day <= latest, '日期超出允许范围。');
    return day;
}
function finCommissionAmounts(amount, gst) {
    finCommissionError(Object.hasOwn(FIN_COMMISSION_GST,gst), '请选择有效 GST。');
    const tax = gst === 'exclusive' ? Math.round(amount/10) : gst === 'inclusive' ? Math.round(amount/11) : 0;
    const net = gst === 'inclusive' ? amount-tax : amount;
    return {net, tax, gross:net+tax};
}
function finCommissionTerms(fact, payer) {
    const rule = payer.rule;
    finCommissionError(rule.state === 'active', '缺少当前已确认、启用的合同条款。');
    finCommissionError(fact.offer && fact.commenced && fact.commenced <= FIN_DATE, '缺少有效的实际开学日或录取确认。');
    finCommissionError(fact.commenced >= rule.from && fact.commenced <= rule.end, '实际开学日不适用本合同。');
    finCommissionError(fact.tuition > 0 && fact.tuitionRef, '缺少有来源的确认学费。');
    return rule;
}
function finCommissionLiveFact(id) {
    const seed=FIN_COMMISSION_CASES[id];
    if (!seed || (id!=='D2026-FIN01' && !seed.cycleId) || typeof aaieAdmissionContext!=='function') return seed;
    const context=aaieAdmissionContext(seed.student,seed.cycleId || '1');
    if (!context?.live || context.cycle.type==='transfer') return {...seed,offer:'',commenced:'',tuition:0,visa:''};
    const record=context.record;
    const final=record.acceptances.find(item=>item.status==='active');
    const offer=final&&record.offers.find(item=>item.id===final.offerId&&item.status==='accepted');
    const commencement=record.finCommencement;
    const tuition=record.finTuition;
    const coe=final&&record.documents.filter(item=>item.finalId===final.id&&!item.historical&&['COE','COE_CAAW'].includes(item.kind)).at(-1);
    const correctSchool = !seed.school || Boolean(integrationSchoolContext(context));
    const start=correctSchool && commencement?.confirmed && final?.id===commencement.finalId &&
        (!seed.cycleId || commencement.coeId===coe?.id) ? commencement.date : '';
    const visas=record.visas.filter(item=>item.status==='granted'&&item.resultDate<=start&&item.resultFile);
    const visa=visas.filter(item=>item.subclass!=='590').sort((left,right)=>right.resultDate.localeCompare(left.resultDate))[0];
    const validTuition=start && tuition && final?.id===tuition.finalId && coe?.reference===tuition.reference &&
        (!seed.cycleId || tuition.coeId===coe?.id);
    return {...seed,offer:offer?.file||'',commenced:start,tuition:validTuition?tuition.amount:0,
        tuitionRef:validTuition?coe.reference:'',visa:visa?.subclass||'',visaRef:visa?.resultFile||'',
        finalId:final?.id||null,coeId:coe?.id||null,visaId:visa?.id||null};
}
function finCommissionForecast(id, otherVisa=false) {
    const fact = finCommissionLiveFact(id);
    finCommissionError(fact, '找不到该入学项目。');
    finCommissionError(!fact.transfer, '转学项目不适用学校专用预测。');
    const payer = finCommissionState.payers[fact.payer];
    finCommissionError(payer.kind === 'school', '请进入该机构的专用申领流程。');
    const rule = finCommissionTerms(fact, payer);
    finCommissionError(payer.id !== 'toorak' || fact.visaRef && (['188','500'].includes(fact.visa) || otherVisa), '请按签证原件核对其他类别。');
    const rate = payer.id === 'toorak' && fact.visa !== '500' ? rule.rate188 : rule.rate;
    const amount = Math.round(fact.tuition*rate/10000);
    return {id, ...fact, ...(otherVisa ? {otherVisaVerified:true} : {}), ruleRev:rule.revision, days:rule.days, rate, amount, gst:rule.gst, ...finCommissionAmounts(amount,rule.gst)};
}
function finCommissionSchoolClaimData(id, gst, forecast=finCommissionState.forecasts[id]) {
    const fact = finCommissionLiveFact(id);
    const payer = finCommissionState.payers[fact.payer];
    finCommissionSteps(payer,2);
    finCommissionError(forecast && JSON.stringify(forecast) === JSON.stringify(finCommissionForecast(id,forecast.otherVisaVerified)), '预测或来源已变更，请重新核对。');
    finCommissionError(!Object.values(finCommissionState.claims).some(claim => claim.source === id), '该项目已申领。');
    finCommissionError(FIN_DATE >= finCommissionPlus(fact.commenced,payer.rule.wait), '合同约定的开学后等待期未满。');
    finCommissionError(FIN_COMMISSION_TERMS.includes(forecast.days)&&forecast.gross>0,'缺少有效付款期限或佣金金额。');
    const evidence = finCommissionState.evidence[id] || {};
    const required = fact.payer === 'toorak' ? ['agent','enrolment','paid'] : payer.rule.registrationRequired ? ['enrolment'] : [];
    finCommissionError(required.every(kind => evidence[kind]?.student===forecast.student && evidence[kind]?.component===forecast.component && evidence[kind]?.finalId===forecast.finalId), '缺少本档案所需的申领证据。');
    finCommissionError(fact.payer === 'toorak' || !gst || gst === forecast.gst, '此学校沿用合同 GST。');
    return {...forecast,...finCommissionAmounts(forecast.amount,gst||forecast.gst), gst:gst||forecast.gst,
        source:id, kind:'school', status:'已申领', evidence:{...evidence}, invoice:''};
}
function finCommissionIssueSchoolClaim(id, gst) {
    const claim={...finCommissionSchoolClaimData(id,gst),id:finCommissionId('SCLM')};
    finCommissionState.claims[claim.id] = claim;
    finCommissionSave('已签发学校佣金申领', claim.id);
    return claim;
}
function finCommissionAssertAllocation(lines, allocations, total) {
    finCommissionError(total>0 && allocations.length && new Set(allocations.map(([id])=>id)).size===allocations.length,
        '请输入有效并且不重复的逐行分配。');
    finCommissionError(allocations.reduce((sum,[,amount])=>sum+amount,0)===total,'逐行分配合计必须等于到账金额。');
    return allocations.filter(([id, amount]) => {
        const line = lines.find(item => item.id===id);
        finCommissionError(line && Number.isInteger(amount) && amount>=0 && amount<=line.gross-line.paid,
            '逐行金额超过未收余额，或发票明细已变化。');
        return amount>0;
    });
}
function finCommissionTemplate(payer) {
    if (typeof finPublishedInvoiceTemplate === 'function') {
        const result = finPublishedInvoiceTemplate(payer);
        if (result) return result;
    }
    return null;
}
function finCommissionTemplateId(payer) {
    const template = finCommissionTemplate(payer);
    return template?.uid || template?.id || template?.version || '内置模板';
}
function finCommissionTemplateRevision(payer) {
    const template=finCommissionTemplate(payer);
    return JSON.stringify([finCommissionTemplateId(payer),template?.selectionRevision,template?.profile?.id,template?.profile?.version,template?.profile?.approved]);
}
function finCommissionInvoiceDraft(payerId, selections, note, manual=null) {
    const payer = finCommissionState.payers[payerId];
    finCommissionError(payer && !['nsw','vic'].includes(payer.kind), '该州仅开放专用申领或 RCTI 工作区。');
    finCommissionSteps(payer,2);
    finCommissionError(new Set(selections).size===selections.length && (selections.length || manual), '请选择可用来源或添加手工明细。');
    const claims = finCommissionState.claims;
    const existing = Object.values(finCommissionState.drafts).flatMap(draft=>draft.sources);
    const lines = selections.map(id => {
        finCommissionError(!existing.includes(id), '此来源已有草稿，请打开历史。');
        if (claims[id]) {
            const c = claims[id];
            finCommissionError(c.payer===payerId && c.kind==='school' && !c.invoice, '请选择同一付款主体尚未开票的学校申领。');
            return {id, student:c.student, description:'学校佣金申领 '+id, net:c.net,tax:c.tax,gross:c.gross,paid:0,kind:'claim',component:c.component};
        }
        const fact = FIN_COMMISSION_CASES[id];
        finCommissionError(fact?.payer===payerId && payerId!=='toorak', '候选不属于所选付款主体。');
        const review = finCommissionState.reviews[id];
        const expected = finCommissionInstitutionEstimate(id,review);
        return {id, student:fact.student, description:'学校佣金 · '+fact.component, ...expected,paid:0,kind:'candidate',component:fact.component};
    });
    if (manual) {
        finCommissionError(payer.kind==='school' && payer.stage>=3, '手工明细只在获准的学校签发阶段开放。');
        lines.push({...manual,id:'manual-'+String(finCommissionState.next),paid:0,kind:'manual'});
    }
    const days = selections.length ? claims[selections[0]]?.days ?? payer.rule.days : manual.days;
    finCommissionError(selections.every(id=>!claims[id] || claims[id].days===days),'所选申领付款期限不同，请分别开票。');
    return {id:finCommissionId('DRAFT'),payer:payerId,sources:selections,lines,note:note.trim(),days, stage:'draft',
        template:finCommissionTemplateId(payerId),templateRev:finCommissionTemplateRevision(payerId),
        templateSnapshot:finCommissionTemplate(payerId),ruleRev:payer.rule.revision,billingRev:payer.billingRev,issueOn:FIN_DATE};
}
function finCommissionCheckDraft(draft) {
    const payer = finCommissionState.payers[draft.payer];
    finCommissionError(draft.stage !== 'issued','该草稿已经签发，请查看原件。');
    finCommissionError(draft.ruleRev===payer.rule.revision && draft.billingRev===payer.billingRev &&
        draft.templateRev===finCommissionTemplateRevision(payer.id),'条款、开票资料或发布模板已变化，请重新预览。');
    finCommissionError(payer.address && payer.email,'请先保存完整开票资料。');
    finCommissionError(!draft.templateSnapshot || draft.templateSnapshot.profile?.approved, '请先批准当前发票的财务资料。');
    for (const line of draft.lines.filter(item=>item.kind==='candidate')) {
        const estimate = finCommissionInstitutionEstimate(line.id,finCommissionState.reviews[line.id]);
        finCommissionError(estimate.gross===line.originalGross || estimate.gross===line.gross,'候选金额或证据已变化，请重新核对。');
    }
}
function finCommissionIssueAct(draft) {
    finCommissionError(draft.payer!=='act'||draft.stage==='agreed','请先签发 ACT 初始发票并书面确认核定金额。');
}
function finCommissionCreateInvoice(draft) {
    const payer = finCommissionState.payers[draft.payer];
    finCommissionSteps(payer,3);
    finCommissionIssueAct(draft);
    finCommissionCheckDraft(draft);
    const invoice = {...draft,id:finCommissionId('COM-2026'), draft:draft.id, stage:'issued',
        billTo:{name:payer.name,address:payer.address,email:payer.email}, lines:draft.lines.map(x=>({...x})),
        termRule:payer.kind==='act'?'收到最终发票当天（最迟开学后 12 个月）':
            payer.id==='toorak'?'按学校实际收件日':'按发票日',
        payments:[], mail:[], due:payer.id==='toorak'||payer.kind==='act'?'':finCommissionPlus(draft.issueOn,draft.days),
    };
    finCommissionState.invoices[invoice.id]=invoice;
    draft.stage='issued';
    draft.invoice=invoice.id;
    for (const id of draft.sources) if (finCommissionState.claims[id]) finCommissionState.claims[id].invoice=invoice.id;
    finCommissionSave('机构发票已正式签发',invoice.id);
    return invoice;
}
function finCommissionInstitutionEstimate(id, review) {
    const fact = FIN_COMMISSION_CASES[id];
    const payer = finCommissionState.payers[fact.payer];
    const rule = finCommissionTerms(fact,payer);
    finCommissionError(payer.kind!=='provider'||fact.direct,'入学经主代理递交，或缺少有效录取。');
    finCommissionError(review && review.revision===rule.revision,'请按当前合同核对学生申领条件和凭证。');
    if (review.historical) finCommissionError(review.historical==='unclaimed','往年已申领或未核实外部保留情况。');
    let amount = Math.round(fact.tuition*rule.rate/10000);
    if (payer.kind==='nsw') amount+=Math.round((review.iecCents||0)*rule.iec/10000);
    if (payer.kind==='vic') {
        finCommissionError(fact.visa==='500' && review.studying && FIN_DATE>=finCommissionPlus(fact.commenced,28),'请确认 500 签证及已就读满四周。');
        finCommissionError(!review.short,'不足 12 个月的基础佣金须人工复核。');
        amount=Math.round(review.paid*rule.rate/10000)+Math.round((review.englishPaid||0)*rule.english/10000);
    }
    return finCommissionAmounts(amount,rule.gst);
}

function finCommissionBatchCheck(ids, gst) {
    finCommissionError(ids.length>0 && ids.length<=100 && new Set(ids).size===ids.length, '请选择 1–100 个不同入学项目。');
    const rows=ids.map(id=>{
        finCommissionError(FIN_COMMISSION_CASES[id]?.payer==='toorak','所选项目不是同一付款主体。');
        const forecast=finCommissionState.forecasts[id] || finCommissionForecast(id);
        return {id,forecast,claim:finCommissionSchoolClaimData(id,gst,forecast)};
    });
    return rows;
}
let finCommissionBatchPreview=null;
function finCommissionBatch(sub) {
    const payer=finCommissionState.payers.toorak;
    const rows=Object.entries(FIN_COMMISSION_CASES).filter(([,fact])=>fact.payer==='toorak'&&!fact.transfer)
        .map(([id,fact])=>{
            try {
                const [row]=finCommissionBatchCheck([id],payer.rule.gst);
                return {id,fact,gross:row.claim.gross,reason:''};
            } catch(error) {
                return {id,fact,reason:error.message};
            }
        });
    const ready=rows.filter(row=>!row.reason);
    const create=finCommissionCan(payer,2)&&ready.length ? finCommissionEdit('复核已选项目','选择需复核的入学项目',
        ready.map(row=>`<label class="wide"><span><input type="checkbox" name="component" value="${esc(row.id)}"> ${esc(row.fact.student+' · '+row.fact.component)} · ${finCommissionCash(row.gross)}</span></label>`).join('')+
        finCommissionSelect('本批 GST','gst',FIN_COMMISSION_GST,payer.rule.gst),(data,form)=>{
            const ids=[...form.querySelectorAll('[name="component"]:checked')].map(input=>input.value);
            const checked=finCommissionBatchCheck(ids,data.gst);
            finCommissionBatchPreview={ids,gst:data.gst,rows:checked,revision:JSON.stringify(checked)};
            finCommissionGo('direct','school-batch','preview');
        },'primary','进入复核'):'';
    const heading=finHeader('学校佣金申领清单',payer.name,finCommissionLink('返回预测与申领','direct'));
    const preview=finCommissionBatchPreview;
    if(sub==='preview'&&preview&&finCommissionCan(payer,2)) {
        const save=finCommissionEdit('确认并生成申领','确认整批申领',
            finCommissionCheck('已确认全部学生、金额和申领证据','confirmed'),data=>{
                finCommissionSteps(payer,2);
                finCommissionError(data.confirmed==='1'&&preview===finCommissionBatchPreview,'请选择当前批次并确认。');
                const current=finCommissionBatchCheck(preview.ids,preview.gst);
                finCommissionError(JSON.stringify(current)===preview.revision,'学生金额、GST 或证据已变化，请重新复核。');
                for(const row of current) {
                    finCommissionState.forecasts[row.id] ||= row.forecast;
                    const claim={...row.claim,id:finCommissionId('SCLM')};
                    finCommissionState.claims[claim.id]=claim;
                }
                finCommissionSave('整批学校佣金申领已生成',payer.id);
                finCommissionBatchPreview=null;
                finCommissionGo('invoices',payer.id);
            },'primary','生成申领批次');
        return heading+finCard('确认批次',finCommissionInvoiceLines(preview.rows.map(row=>({
            ...row.claim,id:row.id,description:row.forecast.component,paid:0,
        })))+finCommissionLink('取消','direct','school-batch'),save);
    }
    return heading+finCard('核对学生及凭证',finTable(['学生','入学项目','金额／阻断原因','处理'],rows.map(row=>[
        esc(row.fact.student),esc(row.fact.component),row.reason?esc(row.reason):finCommissionCash(row.gross),
        finCommissionLink('回档案核对','direct',row.id),
    ])),create)+finCard('历史申领',finTable(['申领号','学生','状态','发票'],Object.values(finCommissionState.claims).filter(claim=>claim.payer===payer.id).map(claim=>[
        esc(claim.id),esc(claim.student),badge(claim.status),claim.invoice?finCommissionLink('查看发票','invoices',claim.invoice):'尚未开票',
    ])));
}

const finCommissionRoute = (tab,id='',sub='') => 'revenue/'+[tab,id,sub].filter(Boolean).join('/');
const finCommissionGo = (tab,id,sub) => { location.hash = finCommissionRoute(tab,id,sub); };
const finCommissionLink = (label,tab,id,sub,kind='') => link(esc(label),finCommissionRoute(tab,id,sub),kind);
const finCommissionReadOnly = () => '<p class="muted">在桌面视图办理。当前账户或设备可查看记录。</p>';
const finCommissionCan = (payer,minimum,admin=true) => finCan(admin?(payer?'pilot':'admin'):'revenue') && finCan('desktop') && (!payer||payer.stage>=minimum);
const finCommissionInput = (label,name,value='',type='text',required=true) => inputField(label,name,value,{type,required});
const finCommissionCheck = (label,name) => `<label class="wide"><span><input name="${name}" type="checkbox" value="1" required> ${esc(label)}</span></label>`;
const finCommissionFile = (label,name,accept='.pdf,application/pdf',required=true) =>
    `<label class="wide">${esc(label)}<input name="${name}" type="file" accept="${accept}" ${required?'required':''}></label>`;
function finCommissionSelect(label,name,options,value='') {
    return `<label>${esc(label)}<select name="${name}" required>${Object.entries(options).map(([key,text])=>
        `<option value="${esc(key)}" ${key===String(value)?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
}
const finCommissionEdit = (label,title,fields,save,kind='primary',submit='保存') =>
    finButton(label,()=>finForm(title,fields,save,submit),kind);
const finCommissionCash = cents => esc(finMoney(cents));
const finCommissionTotal = (rows,key='gross') => rows.reduce((sum,line)=>sum+line[key],0);
const finCommissionDateInputs = (name,label) => finCommissionInput(label,name,FIN_DATE,'date');
function finCommissionAttachment(file, pattern=/\.pdf$/i, limit=20*1024*1024) {
    finCommissionError(file?.name && file.size>0 && file.size<=limit && pattern.test(file.name),'请选择有效文件并核对格式、大小。');
    return {name:file.name, size:file.size, type:file.type || 'application/octet-stream',
        lastModified:file.lastModified, blob:typeof file.arrayBuffer === 'function' ? file : null};
}
function finCommissionDocument(document) {
    if (!document) return '—';
    if (!document.blob) return esc(document.name);
    return finButton(document.name, () => {
        const url = URL.createObjectURL(document.blob);
        openDialog('凭证原件', '<p>' + esc(document.name) + '</p><p class="muted">' +
            esc(document.size + ' 字节 · ' + document.type) + '</p>',
            '<a class="btn primary" href="' + esc(url) + '" download="' + esc(document.name) + '">下载原件</a>',
            '这是当前演示会话上传的文件。');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
}
function finCommissionEvidenceList(evidence) {
    const entries = Object.entries(evidence || {});
    return entries.length ? finTable(['用途','已登记文件','大小'],entries.map(([type,file])=>
        [esc(({agent:'代理招募及署名申请',enrolment:'学校注册确认',paid:'学校课程费实收'})[type]||type),finCommissionDocument(file),esc(file.size+' 字节')])) :
        '<p class="muted">尚未登记证据。</p>';
}
function finCommissionEnabledCard(payer,minimum) {
    return payer.stage>=minimum?'':finCard('流程门槛',`<p>当前演示阶段为 ${esc(FIN_COMMISSION_STAGES[payer.stage])}，${esc(FIN_COMMISSION_STAGES[minimum])}尚未开放。</p>`);
}

function finCommissionDirect(id,sub) {
    if (id==='school-batch') return finCommissionBatch(sub);
    if (!id) {
        const rows = Object.entries(FIN_COMMISSION_CASES).filter(([,fact]) =>
            fact.direct || fact.transfer || (finCan('pilot') && fact.payer === 'toorak')).map(([key,fact])=>{
            const claim=Object.values(finCommissionState.claims).find(item=>item.source===key);
            const forecast=finCommissionState.forecasts[key];
            return [finCommissionLink(fact.student,'direct',key),esc(fact.cycle),esc(fact.component),
                esc(finCommissionState.payers[fact.payer].name), fact.transfer?esc('零额 · 境内转学'):finCommissionCash(claim?.gross||forecast?.gross||0),
                badge(claim?.status||(forecast?'预测待申领':fact.transfer?'零额':'待核对')),finCommissionLink('查看','direct',key)];
        });
        return finHeader('佣金预测与申领','按入学项目查看预计金额、证据及申领记录。',finCommissionLink('学校批量申领','direct','school-batch')+finCommissionLink('佣金合同','rules'))+
            finCard('学生入学项目',finTable(['学生','轮次','入学项目','付款主体','佣金','状态',''],rows));
    }
    const fact = finCommissionLiveFact(id);
    if (!fact) return finHeader('找不到佣金项目','请从清单选择该学生的有效项目。',finCommissionLink('返回','direct'));
    const payer = finCommissionState.payers[fact.payer];
    const forecast = finCommissionState.forecasts[id];
    const proof = finCommissionState.evidence[id] || {};
    const claimRows = Object.values(finCommissionState.claims).filter(item=>item.source===id);
    const header = finHeader('佣金详情 · '+fact.student,fact.cycle+' · '+fact.component,
        finCommissionLink('返回申领清单','direct')+finCommissionLink('查看适用合同','rules',payer.id)+
        (fact.cycleId && aaieAdmissionCanView('enrolment')
            ? link('回本轮入读事实','admissions/'+fact.student+'/enrolment/'+fact.cycleId,'small'):''));

    const sources = finCard('入学事实与规则',finTable(['事实','来源'],[
        ['学生及轮次',esc(fact.student+' · '+fact.cycle)],['最终录取',esc(fact.offer||'待核对')],
        ['实际开学',esc(fact.commenced||'待核对')],['签证',esc(fact.visaRef?fact.visa+' · '+fact.visaRef:fact.visa||'待核对')],
        ['学费',fact.tuition?finCommissionCash(fact.tuition)+' · '+esc(fact.tuitionRef):'待核对'],
        ['合同',esc(payer.rule.filename)+' · V'+payer.rule.revision],
    ]));
    if (fact.direct) return header+sources+finCommissionGenericDirect(id,claimRows);
    const createForecast = finCommissionCan(payer,1) && !forecast && !fact.transfer ? finButton('预览预计佣金',()=>finCommissionGo('direct',id,'preview'),'primary'):'';
    const pageBody = header+sources+finCommissionEnabledCard(payer,1);
    let stale = false;
    if (forecast && !claimRows.length) {
        try { stale = JSON.stringify(forecast)!==JSON.stringify(finCommissionForecast(id,forecast.otherVisaVerified)); }
        catch { stale = true; }
    }
    const refresh = stale && finCommissionCan(payer,1) ? finButton('重新核对预测',()=>{
        finCommissionSteps(payer,1);
        finCommissionError(!Object.values(finCommissionState.claims).some(claim=>claim.source===id),'已申领的记录需保留原预测。');
        delete finCommissionState.forecasts[id];
        finCommissionSave('原预测因来源变化待重核',id);
        finCommissionGo('direct',id,'preview');
    },'small') : '';
    if (sub==='preview' && finCommissionCan(payer,1) && !forecast) {
        try {
            const estimate = finCommissionForecast(id);
            const previewRows = finTable(['学费基数','比例','期次','GST','预计金额'],[[
                finCommissionCash(estimate.tuition),esc(estimate.rate/100+'%'),'1',esc(FIN_COMMISSION_GST[estimate.gst]),finCommissionCash(estimate.gross)]]);
            const save = finButton('保存预计佣金',()=>{
                finCommissionSteps(payer,1);
                finCommissionError(!finCommissionState.forecasts[id] && JSON.stringify(estimate)===JSON.stringify(finCommissionForecast(id)),'来源已变化，请重新预览。');
                finCommissionState.forecasts[id]=estimate;
                finCommissionSave('学校佣金预测已保存',id);
                finCommissionGo('direct',id);
            },'primary');
            return pageBody+finCard('预计佣金预览',previewRows+finCommissionLink('取消','direct',id),save);
        } catch (error) {
            return pageBody+finCard('无法预测',`<p>${esc(error.message)}</p>`);
        }
    }
    const addEvidence = finCommissionCan(payer,3)&&forecast&&!claimRows.length ?
        finCommissionEdit('登记申领证据','登记申领证据',finCommissionSelect('用途','kind',{agent:'代理招募及署名申请',enrolment:'学校注册确认',paid:'学校课程费实收'})+
            finCommissionFile('申领 PDF','evidence')+finCommissionCheck('证据属于当前学生及入学项目','verified'), data=>{
                finCommissionSteps(payer,3);
                finCommissionError(!claimRows.length && data.verified==='1','已申领，或尚未确认归属。');
                const file=finCommissionAttachment(data.evidence);
                const current=finCommissionLiveFact(id);
                finCommissionError(current.finalId===fact.finalId && current.component===fact.component,'最终录取已改变，请重新核对档案。');
                finCommissionState.evidence[id]={...proof,[data.kind]:{...file,student:fact.student,component:fact.component,payer:payer.id,finalId:fact.finalId}};
                finCommissionSave('已登记申领证据',id);
            }):'';
    const claimAction = finCommissionCan(payer,2) && forecast && !stale && !claimRows.length ?
        finCommissionEdit('核对并生成申领','佣金申领核对',finCommissionSelect('本张 GST','gst',FIN_COMMISSION_GST,forecast.gst)+
          finCommissionCheck('已核对代理署名、注册和学校实收证据','confirmed'),data=>{
              finCommissionError(data.confirmed==='1','请先核对证据。');
              finCommissionIssueSchoolClaim(id,data.gst);
          },'primary','生成申领'):'';
    const ledger = claimRows.map(claim=>[esc(claim.id),badge(claim.status),finCommissionCash(claim.net),finCommissionCash(claim.tax),
        finCommissionCash(claim.gross),claim.invoice?finCommissionLink('查看发票','invoices',claim.invoice):finCommissionLink('进入开票','invoices',payer.id)]);
    return pageBody+finCard('预计佣金',forecast?finTable(['比例','学费基数','预计整期净额','GST','合计'],[
        [esc(forecast.rate/100+'%'),finCommissionCash(forecast.tuition),finCommissionCash(forecast.net),
            finCommissionCash(forecast.tax),finCommissionCash(forecast.gross)],
    ]):`<p>${fact.transfer?'境内转学按零额处理，学校专用预测也不可发起。':'请预览符合合同与开学条件的入学项目。'}</p>`,createForecast+refresh)+
        finCard('申领证据',finCommissionEvidenceList(proof),addEvidence)+
        finCard('申领与开票',ledger.length?finTable(['申领号','状态','净额','GST','总额',''],ledger):
            (finCommissionCan(payer,2)?'<p class="muted">确认后生成申领。到学校开票工作台可选同主体的申领合开发票。</p>':finCommissionReadOnly()),claimAction);
}

function finCommissionGenericDirect(id,claims) {
    const fact = FIN_COMMISSION_CASES[id];
    const payer = finCommissionState.payers[fact.payer];
    const earned = Math.round(fact.tuition*payer.rule.rate/10000);
    const balance = earned-finCommissionTotal(claims);
    const claimAction = finCommissionCan(null,0,false)&&balance>0 ? finCommissionEdit('提交直接申领','通用直接佣金申领',
        finCommissionInput('期次','instalment','1','number')+finCommissionDateInputs('date','申领日')+
        finCommissionInput('申领金额（AUD）','gross',(balance/100).toFixed(2)),data=>{
            finCommissionSteps(null,0,false);
            finCommissionDay(data.date,fact.commenced);
            const gross=finCommissionCents(data.gross);
            finCommissionError(data.instalment==='1'&&gross>0&&gross<=balance,'期次无效或申领金额超出余额。');
            finCommissionTerms(fact,payer);
            const idClaim=finCommissionId('CLM');
            finCommissionState.claims[idClaim]={id:idClaim,source:id,kind:'direct',status:'已申领',payer:fact.payer,student:fact.student,
                component:fact.component,...finCommissionAmounts(gross,'inclusive'),date:data.date,invoice:''};
            finCommissionSave('直接佣金申领已签发',idClaim);
        },'primary','签发申领'):'';
    return finCard('直接佣金期次',finTable(['期次','已具备申领条件的金额','剩余'],[['1',finCommissionCash(earned),finCommissionCash(balance)]]),claimAction)+
        finCard('直接佣金单据',finTable(['申领号','金额','状态','操作'],claims.map(claim=>[
            esc(claim.id),finCommissionCash(claim.gross),badge(claim.status),claim.invoice?finCommissionLink('查看发票','invoices',claim.invoice):
                (finCommissionCan(null,0,false) ? finCommissionEdit('签发直接佣金发票','直接佣金发票',
                    finCommissionDateInputs('issue','签发日')+finCommissionInput('到期日','due','','date',false),data=>{
                        finCommissionSteps(null,0,false);
                        finCommissionError(!claim.invoice,'该申领已有发票。');
                        finCommissionDay(data.issue,claim.date);
                        if (data.due) finCommissionDay(data.due,data.issue,'2099-12-31');
                        const invoiceId=finCommissionGenericInvoice('direct',claim,payer,data.issue,data.due);
                        claim.invoice=invoiceId;
                        finCommissionSave('直接佣金发票已签发',invoiceId);
                    }):''),
        ])));
}

function finCommissionGenericInvoice(kind, source, payer, date, due) {
    const id = finCommissionId('INV-2026');
    finCommissionState.invoices[id] = {id,payer:payer.id,stage:'issued',issueOn:date,due,
        billTo:{name:payer.name,address:payer.address,email:payer.email},
        template:'内置模板',kind,termRule:'发票所列付款期限',payments:[],mail:[],lines:[{
            id:source.id,student:source.student,description:kind==='direct'?'直接佣金申领':'一级代理对账单明细',
            net:source.net,tax:source.tax,gross:source.gross,paid:0,kind,
        }]};
    return id;
}

function finCommissionRuleFields(rule,payer) {
    let extra = '';
    if (payer.id==='toorak') extra+=finCommissionInput('188 签证档佣金 %','special',(rule.rate188||0)/100);
    if (payer.id==='nsw') extra+=finCommissionInput('IEC 佣金 %','special',(rule.iec||0)/100);
    if (payer.id==='vic') extra+=finCommissionInput('强化英语奖励 %','special',(rule.english||0)/100);
    return finCommissionInput('付款主体名称','payer',rule.payer)+finCommissionInput('生效日','from',rule.from,'date')+
        finCommissionInput('到期日','end',rule.end,'date')+finCommissionInput('基础佣金 %','rate',rule.rate/100)+extra+
        finCommissionSelect('学费周期','term',{首年:'首年',首半年:'首半年',每年:'每年',全课程:'全课程'},rule.term)+
        finCommissionSelect('GST','gst',FIN_COMMISSION_GST,rule.gst)+
        (['vic','act'].includes(payer.id)?'':finCommissionInput('有效发票付款天数','days',rule.days??'','number',payer.id!=='nsw'))+
        finCommissionInput('实际开学后等待天数','wait',rule.wait,'number')+
        inputField('申领条件及 PDF 页码或条款','evidence',rule.evidence,{textarea:true,wide:true,required:true})+
        finCommissionCheck('已核对签署合同原件及付款主体','reviewed');
}
function finCommissionRuleData(data,payer) {
    finCommissionError(data.reviewed==='1' && data.payer.trim() && data.evidence.trim(),'请核对原件、主体及证据位置。');
    const rate = finCommissionCents(data.rate);
    const special = data.special===undefined?0:finCommissionCents(data.special);
    finCommissionError(rate<=10000 && special<=10000,'佣金比例不能超过 100%。');
    finCommissionDay(data.from,'2000-01-01','2099-12-31');
    finCommissionDay(data.end,data.from,'2099-12-31');
    const days=data.days?Number(data.days):data.days==='0'?0:null;
    finCommissionError(days===null||Number.isInteger(days)&&days>=0&&days<=365,'请核对付款天数。');
    if (payer.id==='toorak') finCommissionError(FIN_COMMISSION_TERMS.includes(days),'该学校合同仅支持 0、7、15、30 天。');
    const wait = Number(data.wait);
    finCommissionError(Number.isInteger(wait)&&wait>=0&&wait<=365,'请填写有效等待天数。');
    return {payer:data.payer.trim(),from:data.from,end:data.end,rate,days,wait,
        gst:data.gst,term:data.term,evidence:data.evidence.trim(),
        ...(payer.id==='toorak'?{rate188:special}:payer.id==='nsw'?{iec:special}:payer.id==='vic'?{english:special}:{})};
}
function finCommissionRuleCard(payer) {
    const rule=payer.rule;
    const scoped=payer.id;
    const editable=finCommissionCan(payer,1);
    const upgrade=editable?finCommissionEdit('上传续约合同','上传签署合同',finCommissionFile('签署 PDF','pdf')+
        finCommissionCheck('合同已签署，归属当前付款主体','signed'),data=>{
            finCommissionSteps(payer,1);
            finCommissionError(!payer.pending && data.signed==='1','请先处理待确认合同，并核对签署原件。');
            payer.pending={...finCommissionAttachment(data.pdf),status:'待核对',revision:rule.revision};
            finCommissionSave('已登记签署合同草稿',payer.id);
        }):'';
    const edit=editable&&rule.state==='active'?finCommissionEdit('编辑佣金条款','确认新条款修订',finCommissionRuleFields(rule,payer),data=>{
        finCommissionSteps(payer,1);
        const values=finCommissionRuleData(data,payer);
        finCommissionError(payer.rule.revision===rule.revision,'合同条款已被更新，请刷新。');
        payer.history.push({...rule});
        payer.rule={...rule,...values,revision:rule.revision+1};
        finCommissionSave('佣金条款已修订',payer.id);
    }):'';
    const review=editable&&rule.state==='review'?finCommissionEdit('核对 NSW 合同条款','核对 NSW 合同条款',
        finCommissionRuleFields(rule,payer),data=>{
            finCommissionSteps(payer,1);
            payer.rule={...rule,...finCommissionRuleData(data,payer),state:'reviewed',revision:rule.revision+1};
            finCommissionSave('NSW 条款核对已保存',payer.id);
        }):'';
    const enable=editable&&rule.state==='reviewed'?finCommissionEdit('启用 NSW 申领核对','仅启用 NSW 申领和估算',
        finCommissionCheck('确认核对后的条款及付款主体','confirmed'),data=>{
            finCommissionSteps(payer,1);
            finCommissionError(data.confirmed==='1' && payer.rule.state==='reviewed','当前核对版本失效。');
            payer.rule={...rule,state:'active'};
            finCommissionSave('NSW 申领入口已启用',payer.id);
        },'primary','启用'):'';
    const ruleRows=[
        ['合同原件',esc(rule.filename)],['条款版本',esc('V'+rule.revision)],['付款主体',esc(rule.payer)],
        ['有效期',esc(rule.from+' 至 '+rule.end)],['学费与比例',esc(rule.term+' · '+rule.rate/100+'%')],
        ['GST',esc(FIN_COMMISSION_GST[rule.gst])],['付款期限',esc(rule.days===null?'按本机构专用规则':rule.days+' 天')],
        ['申领条件与出处',esc(rule.evidence)],
    ];
    const history=payer.history.map(old=>[esc('V'+old.revision),esc(old.filename),esc(old.from+' 至 '+old.end),esc(old.rate/100+'%')]);
    const pending=payer.pending;
    let pendingCard='';
    if(pending) {
        const confirm=editable ? finCommissionEdit('核对续约条款','核对续约条款',
            finCommissionRuleFields(pending.values||rule,payer),data=>{
                finCommissionSteps(payer,1);
                finCommissionError(payer.pending===pending,'待核对版本已变更。');
                const values=finCommissionRuleData(data,payer);
                finCommissionError(values.from>rule.from,'续约生效日须晚于上一合同。');
                payer.pending={...pending,values,status:'已审待激活'};
                finCommissionSave('续约条款已核对',scoped);
            }):'';
        const activate=editable&&pending.values?finCommissionEdit('预览并激活合同','确认续约预览',
            `<p>${esc(pending.name)} · ${esc(pending.values.from)} 至 ${esc(pending.values.end)} · ${esc(pending.values.rate/100+'%')}</p>`+
            finCommissionCheck('已复核预览及学费基数适用条件','activation'),data=>{
                finCommissionSteps(payer,1);
                finCommissionError(data.activation==='1'&&payer.pending===pending&&rule.revision===pending.revision,'合同预览已变化。');
                payer.history.push({...rule});
                payer.rule={...rule,...pending.values,filename:pending.name,revision:rule.revision+1,state:'active'};
                payer.pending=null;
                finCommissionSave('续约合同已激活',scoped);
            },'primary','激活'):'';
        const discard=editable?finCommissionEdit('移除错传草稿','移除未确认上传',
            finCommissionCheck('确认这份合同尚未签发或激活','discard'),data=>{
                finCommissionSteps(payer,1);
                finCommissionError(data.discard==='1'&&payer.pending===pending,'待核对状态已变更。');
                payer.pending=null;
                finCommissionSave('错传草稿已从待确认清单移除',scoped);
            },'','移除草稿'):'';
        pendingCard=finCard('待确认签署合同',`<p>${esc(pending.name)} · ${esc(pending.status)}</p>`,confirm+activate+discard);
    }
    return finCard('适用条款',finTable(['条款','当前确认值'],ruleRows),upgrade+edit+review+enable)+
        pendingCard+finCard('历史版本',history.length?finTable(['版本','原件','有效期','基础费率'],history):'<p class="muted">暂无旧版本。</p>');
}

function finCommissionInstitutionReview(id, payer) {
    const fact=FIN_COMMISSION_CASES[id];
    const rule=payer.rule;
    const review=finCommissionState.reviews[id]||{};
    let fields=finCommissionInput('已核对凭证编号或来源','reference',review.reference||'')+
        finCommissionCheck('已核对本学生、本轮次及条款申领条件','eligible');
    if (payer.kind==='nsw') fields+=finCommissionSelect('基础学费期间','period',{first:'首年',whole:'全课程'},review.period)+
        finCommissionSelect('适用 IEC','iec',{no:'无 IEC',yes:'IEC，并衔接 NSW 公立中学'},review.iec?'yes':'no')+
        finCommissionInput('IEC 实际开学日','start',review.iecStart||'','date',false)+
        finCommissionInput('IEC 学期数','terms',review.terms||'','number',false)+
        finCommissionInput('IEC 周数','weeks',review.weeks||'','number',false)+
        finCommissionInput('有凭证的限额内 IEC 学费','iecCents',review.iecCents?review.iecCents/100:'','text',false);
    if (payer.kind==='vic') fields+=finCommissionDateInputs('offer','首次录取函日期')+
        finCommissionSelect('课程期限','duration',{full:'12 个月及以上',short:'不足 12 个月'},review.short?'short':'full')+
        finCommissionSelect('学签','visa',{'500':'500 学签',other:'其他'},fact.visa)+
        finCommissionCheck('已核对学生实际到校就读','studying')+
        finCommissionInput('首年学校实收学费（AUD）','paid',review.paid?review.paid/100:fact.tuition/100)+
        finCommissionInput('两学期强化英语实收（无则填零）','englishPaid',(review.englishPaid||0)/100);
    if (payer.id==='school') fields+=finCommissionSelect('历史申领核对','historical',{
        current:'当年', pending:'往年 · 状态不明', unclaimed:'往年 · 已核对未申领', claimed:'往年 · 已在系统外申领', paid:'往年 · 已收款',
    },review.historical||'current');
    return finCommissionEdit('核对 '+fact.component,'核对学生申领证据',fields,data=>{
        finCommissionSteps(payer,1);
        finCommissionError(rule.state==='active'&&payer.rule.revision===rule.revision&&data.eligible==='1'&&data.reference.trim(),'所选条款或确认条件无效。');
        const reviewed={revision:rule.revision,reference:data.reference.trim(), historical:data.historical==='current'?'':data.historical};
        if(payer.kind==='nsw') {
            reviewed.period=data.period;
            reviewed.iec=data.iec==='yes';
            if (reviewed.iec) {
                reviewed.iecStart=finCommissionDay(data.start,rule.from,rule.end<FIN_DATE?rule.end:FIN_DATE);
                reviewed.terms=Number(data.terms);
                reviewed.weeks=Number(data.weeks);
                reviewed.iecCents=finCommissionCents(data.iecCents);
                finCommissionError([1,2].includes(reviewed.terms) && Number.isInteger(reviewed.weeks) &&
                    reviewed.weeks>=1&&reviewed.weeks<=20&&reviewed.iecCents>0,'IEC 必须有正数实付学费，最多两学期、20 周。');
            }
        }
        if(payer.kind==='vic') {
            finCommissionError(data.visa==='500'&&data.studying==='1','请确认 500 签证及实际就读。');
            reviewed.offer=finCommissionDay(data.offer,rule.from,fact.commenced);
            reviewed.short=data.duration==='short';
            reviewed.studying=true;
            reviewed.paid=finCommissionCents(data.paid);
            reviewed.englishPaid=finCommissionCents(data.englishPaid);
            finCommissionError(reviewed.short||reviewed.paid>0,'全日制规则需核对实付学费。');
        }
        finCommissionState.reviews[id]=reviewed;
        finCommissionSave('学生申领证据已核对',id);
    });
}
function finCommissionAcademic(payer) {
    const id=payer.id, rule=payer.rule;
    const store=finCommissionState.academic[id] ||= {history:[],language:null};
    const writable=finCommissionCan(payer,1)&&rule.state==='active';
    const titles={claimed:'往年已申领',paid:'往年已收',unclaimed:'往年未申领',unknown:'往年未核对'};
    const split=rule.term==='首年'&&/^12个月分(?:2|两)次(?:给|支付)佣金[。.]?$/.test(rule.evidence.replace(/\s/g,''));
    const type=split?'两期分段规则':'当年及历史年度核对';
    const fact=FIN_COMMISSION_CASES['SCHOOL-FIN02'];
    const stageText=split?'按合同先确认第 1 期，再确认第 2 期。期次以实际开学后首 12 个月为界。':
        '样例为已核对的在读、年级和全年学费。往年需要明确核对外部申领状态。';
    let annual='';
    if (id==='school') {
        const save = writable?finCommissionEdit('核对 K–12 年度','核对年度、年级与申领证据',
            finCommissionSelect('适用年度','year',{'2025':'2025','2026':'2026'},2026)+
            finCommissionSelect('确认年级','grade',{'Year 9':'Year 9','Year 10':'Year 10','Year 11':'Year 11'},'Year 10')+
            finCommissionSelect('既有申领状态','history',{current:'当年',...titles},'current')+
            (split?finCommissionSelect('分期','instalment',{'1':'第 1 期','2':'第 2 期'})+finCommissionInput('可申领日','claimDay',fact.commenced,'date'):'')+
            finCommissionInput('按合同计佣学费比例（%）','portion',split?'50':'100')+
            finCommissionInput('年度在读及学费凭证来源','reference','ENROL-FIN02 · COE-FIN02')+
            finCommissionCheck('已核对学生、学校、年级及适用合同','reviewed'),data=>{
                finCommissionSteps(payer,1);
                const year=Number(data.year), portion=finCommissionCents(data.portion);
                finCommissionError(data.reviewed==='1'&&data.reference.trim() && [2025,2026].includes(year) &&
                  portion>0 && portion<=10000 && (rule.term!=='首半年'||portion<=5000),'请核对年度证据及计佣学费比例。');
                const grade=year===2026?'Year 10':'Year 9';
                const historicBlock=year<2026&&data.history!=='unclaimed';
                const instalment=Number(data.instalment||0);
                const date=year===2026?fact.commenced:'2025-07-01';
                finCommissionError(!split||year===2026,'当前分期合同只覆盖本次首年。');
                finCommissionError(data.grade===grade,'该年度年级未确认，请核对当前学籍来源。');
                if (!historicBlock) finCommissionError(date>=rule.from&&date<=rule.end,'所选年度不适用当前合同，请查阅历史版本。');
                const prior=store.history.find(item=>item.year===year&&item.instalment===1);
                const same=store.history.find(item=>item.year===year&&item.instalment===instalment);
                finCommissionError(!same?.gross,'该年度或期次已有金额记录，请保留历史并核对差额。');
                const claimDay=split?finCommissionDay(data.claimDay,date,finCommissionPlus(finCommissionNextYear(date),-1)):'';
                if (split && instalment===2) {
                    finCommissionError(prior&&prior.claimDay<claimDay&&prior.portion+portion<=10000,
                        '请先核对第 1 期；第 2 期日期须较晚，且两期比例不可超过 100%。');
                    finCommissionError(prior.tuition===fact.tuition&&prior.rate===rule.rate&&prior.revision===rule.revision&&prior.grade===data.grade,
                        '首期学费、费率或合同已变化，请复核首期与差额。');
                }
                const after=(prior?.portion && instalment===2?prior.portion:0);
                const amount=part=>finCommissionAmounts(Math.round(Math.round(fact.tuition*part/10000)*rule.rate/10000),rule.gst);
                const gross=historicBlock||claimDay>FIN_DATE?0:amount(after+portion).gross-amount(after).gross;
                const status=historicBlock?titles[data.history]||titles.unknown:claimDay>FIN_DATE?'等待可申领日':'可申领估算';
                store.history=store.history.filter(item=>item!==same);
                store.history.push({year,grade:data.grade,gross,portion,claimDay,instalment,reference:data.reference.trim(),
                    tuition:fact.tuition,revision:rule.revision,rate:rule.rate,status});
                finCommissionSave('已核对年度/分期申领条件',id);
            }):'';
        annual=finCard(type,`<p>${esc(stageText)}</p>`+finTable(['年度','学生及年级','期次','证据','估算／历史状态'],store.history.map(row=>[
            esc(row.year),esc(fact.student+' · '+row.grade),esc(row.instalment||'—'),esc(row.reference),
            row.gross?finCommissionCash(row.gross):badge(row.status),
        ])),save);
    }
    const language=store.language;
    const overlap=id==='nsw' ? (finCommissionState.reviews['NSW-FIN']?.iecCents||0)>0 :
        id==='vic'&&(finCommissionState.reviews['VIC-FIN']?.englishPaid||0)>0;
    const langRule=writable?finCommissionEdit('核对独立语言佣金条款','语言全课程佣金规则',
        finCommissionInput('全课程佣金 %','rate',language?.rate?language.rate/100:'')+
        finCommissionInput('合同条款及页码','reference',language?.reference||'')+
        finCommissionCheck('已核对独立语言课程条款及条件','verified'),data=>{
            finCommissionSteps(payer,1);
            const rate=finCommissionCents(data.rate);
            finCommissionError(data.verified==='1'&&rate>0&&rate<=10000&&data.reference.trim(),'需要经审核的条款位置和有效比例。');
            store.language={rate,reference:data.reference.trim(),revision:rule.revision};
            finCommissionSave('独立语言条款已核对',id);
        }):'';
    const checkLanguage=writable&&language?.revision===rule.revision&&!overlap?finCommissionEdit('确认语言课程证据','核对语言 CoE 与入学项目',
        finCommissionInput('语言课程 CoE 编号','coe')+finCommissionInput('已经确认的全程学费','tuition','2500')+
        finCommissionCheck('已核对学生、课程、付款主体及实际开学','verified'),data=>{
            finCommissionSteps(payer,1);
            const tuition=finCommissionCents(data.tuition);
            finCommissionError(data.verified==='1'&&data.coe.trim()==='COE-LANG-'+id.toUpperCase()&&tuition>0,'CoE 与语言项目不一致，或缺少有效学费。');
            finCommissionError(language===store.language,'独立语言规则或证据已变更。');
            language.coe=data.coe.trim();
            language.tuition=tuition;
            language.gross=finCommissionAmounts(Math.round(tuition*language.rate/10000),rule.gst).gross;
            finCommissionSave('独立语言课程证据已核对',id);
        }):'';
    return finHeader('年度、分期及语言课程',payer.name,finCommissionLink('返回合同','rules',id))+annual+
        finCard('独立语言项目',finTable(['项目','当前来源','估算／阻断'],[[
            esc('LANG-'+id.toUpperCase()),esc('COE-LANG-'+id.toUpperCase()),
            overlap?'同一档案的主课凭证已含 IEC 或英语奖励，阻断重复计佣。':
                language?.revision===rule.revision&&language.gross?finCommissionCash(language.gross):
                '待核对独立条款与该语言项目的 CoE 证据。',
        ]]),langRule+checkLanguage);
}

function finCommissionRules(id,sub) {
    const payers = Object.values(finCommissionState.payers).filter(item=>item.rule);
    if (!id) return finHeader('佣金合同与规则','查看签署合同、机构规则、适用条款及历史。')+
        finCard('合同清单',finTable(['机构','类型','流程阶段','条款状态',''],payers.map(payer=>[
            finCommissionLink(payer.name,'rules',payer.id),esc(({school:'私立学校',provider:'高教机构',vic:'VIC · RCTI',act:'ACT · 两阶段',nsw:'NSW · 仅估算'})[payer.kind]),
            esc(FIN_COMMISSION_STAGES[payer.stage]),badge(payer.rule.state==='active'?'已确认':payer.rule.state==='review'?'待核对':'已核对待启用'),
            finCommissionLink('查阅详情','rules',payer.id),
        ])));
    const payer=finCommissionState.payers[id];
    if (!payer?.rule) return finHeader('没有找到合同','请从合同清单重新选择。',finCommissionLink('返回合同','rules'));
    if (sub==='academic') return finCommissionAcademic(payer);
    const candidates=Object.entries(FIN_COMMISSION_CASES).filter(([,fact])=>fact.payer===id&&!fact.transfer).map(([candidate,fact])=>{
        let estimate, condition='';
        try { estimate=finCommissionInstitutionEstimate(candidate,finCommissionState.reviews[candidate]); }
        catch(error) { condition=error.message; }
        const action=id==='toorak'?finCommissionLink('进入学生佣金','direct',candidate):
            payer.rule.state==='active' && finCommissionCan(payer,1)?finCommissionInstitutionReview(candidate,payer):'';
        return [esc(fact.student),esc(fact.component),esc(fact.commenced||'待核对'),esc(finCommissionState.reviews[candidate]?.reference||'待核对'),
            estimate?finCommissionCash(estimate.gross):esc(id==='toorak'?'按档案专用预测':condition),action];
    });
    const nextStep=payer.kind==='vic'?finCommissionLink('进入维州 RCTI','reconciliation','vic'):
        payer.kind==='nsw'?'<p>NSW 仅开放申领条件和预计佣金核对。</p>':finCommissionLink('查看机构开票','invoices',id);
    const phase=finCommissionCan(null,0)?finCommissionEdit('更改演示阶段','更改模拟试点阶段',
        finCommissionSelect('演示阶段','stage',Object.fromEntries(FIN_COMMISSION_STAGES.map((stage,index)=>[index,stage])),payer.stage),data=>{
            finCommissionSteps(null,0);
            payer.stage=Number(data.stage);
            finCommissionSave('模拟试点阶段已更新',id);
        }):'';
    return finHeader(payer.name,'已确认佣金合同、证据与候选记录',finCommissionLink('合同清单','rules')+nextStep+
        (payer.id==='school'||['vic','nsw'].includes(payer.kind)?finCommissionLink('年度与语言课程','rules',id,'academic'):''))+
        finCard('试点阶段',`<p>${esc(FIN_COMMISSION_STAGES[payer.stage])}</p>`,phase)+finCommissionRuleCard(payer)+
        finCard('关联学生及预估',finTable(['学生','项目','实际开学','申领证据','估算／待办',''],candidates));
}

function finCommissionPdf(label, record) {
    const ascii = value => String(value).replace(/[^ -~]/g,' ').replace(/[\\()]/g,'\\$&');
    const text = [
        'AAIE CRM - DEMO ONLY', (record.templateSnapshot?.layout?.title||'Commission Tax Invoice')+' '+record.id,
        ...(record.templateSnapshot?.profile?[record.templateSnapshot.profile.name,record.templateSnapshot.profile.taxId]:[]),
        'Payer: '+record.payer+'    Issue date: '+record.issueOn,
        'Template: '+record.template, 'Total AUD: '+(finCommissionTotal(record.lines)/100).toFixed(2),
        ...record.lines.map((line,index)=>`${index+1}. ${line.id}    AUD ${(line.gross/100).toFixed(2)}`),
    ];
    const body='BT /F1 13 Tf 55 785 Td 22 TL\n'+text.map((line,index)=>(index?'T* ':'')+'('+ascii(line)+') Tj').join('\n')+'\nET\n';
    const objects=[
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Length '+body.length+' >>\nstream\n'+body+'endstream',
    ];
    let pdf='%PDF-1.4\n';
    const offsets=[0];
    objects.forEach((object,index)=>{
        offsets.push(pdf.length);
        pdf+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
    });
    const xref=pdf.length;
    pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n';
    pdf+=offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
    return pdf+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
}
function finCommissionPdfButton(label, record) {
    const pdf=finCommissionPdf(label,record);
    return `<a class="btn" href="data:application/pdf;base64,${btoa(pdf)}" download="${esc(record.id)}.pdf">${esc(label)}</a>`;
}
function finCommissionInvoiceLines(lines) {
    return finTable(['来源','学生','项目','净额','GST','含税合计','未收'],lines.map(line=>[
        esc(line.id),esc(line.student||'—'),esc(line.description),finCommissionCash(line.net),finCommissionCash(line.tax),
        finCommissionCash(line.gross),finCommissionCash(line.gross-line.paid),
    ]).concat([['合计','','',finCommissionCash(finCommissionTotal(lines,'net')),finCommissionCash(finCommissionTotal(lines,'tax')),
        finCommissionCash(finCommissionTotal(lines)),finCommissionCash(finCommissionTotal(lines)-finCommissionTotal(lines,'paid'))]]));
}
function finCommissionBilling(payer) {
    const details=finTable(['开票资料','当前值'],[
        ['账单名称',esc(payer.name)],['地址',esc(payer.address)],['电话',esc(payer.phone||'—')],['收件邮箱',esc(payer.email)],
        ['模板',esc(finCommissionTemplateId(payer.id))],['邮箱状态',badge(payer.mailVerified?'已确认':payer.mailEnabled?'待核对':'演练发信关闭')],
    ]);
    let actions='';
    if (finCommissionCan(payer,3)) {
        const revision=payer.billingRev;
        actions+=finCommissionEdit('编辑开票资料','学校及机构开票资料',
            finCommissionInput('账单名称','name',payer.name)+finCommissionInput('地址','address',payer.address)+
            finCommissionInput('电话','phone',payer.phone||'','tel',false)+finCommissionInput('收件邮箱','email',payer.email,'email'),
            data=>{
                finCommissionSteps(payer,3);
                finCommissionError(payer.billingRev===revision && data.name.trim() && data.address.trim() &&
                    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email),'开票资料或版本无效。');
                if (payer.email!==data.email) {payer.mailVerified=false; payer.mailEnabled=false;}
                Object.assign(payer,{name:data.name.trim(), address:data.address.trim(), phone:data.phone.trim(), email:data.email.trim(), billingRev:revision+1});
                finCommissionSave('机构开票资料已保存',payer.id);
            });
        actions+=finCommissionEdit('核对邮件设置','模拟邮件设置',
            `<p>收件人 ${esc(payer.email)}</p>`+finCommissionSelect('自动投递','enabled',{no:'关闭',yes:'启用演练'},payer.mailEnabled?'yes':'no')+
            finCommissionCheck('已核对该地址与本机构的归属','verified'),data=>{
                finCommissionSteps(payer,3);
                finCommissionError(data.verified==='1' && payer.billingRev===revision,'请重新核对当前收件设置。');
                payer.mailVerified=true;
                payer.mailEnabled=data.enabled==='yes';
                finCommissionSave('模拟邮件设置已保存',payer.id);
            });
        if (payer.kind==='school') actions+=finCommissionEdit('编辑服务项目','学校服务项目目录',
            finCommissionInput('项目名称','service',payer.service),data=>{
                finCommissionSteps(payer,3);
                finCommissionError(data.service.trim() && data.service.trim().length<=100,'项目名称需在 100 字以内。');
                payer.service=data.service.trim();
                finCommissionSave('学校服务目录已更新',payer.id);
            });
    }
    return finCard('付款主体开票资料',details,actions);
}
function finCommissionManualFields(payer) {
    const members=Object.fromEntries(Object.values(FIN_COMMISSION_CASES).filter(fact=>fact.payer===payer.id)
        .map(fact=>[fact.student,fact.student]));
    return finCommissionInput('手工项目（选填）','description',payer.service,'text',false)+
        finCommissionInput('明细说明（选填）','detail','','text',false)+finCommissionInput('数量','quantity','1','number',false)+
        finCommissionInput('单价（AUD，填值时添加该行）','price','','text',false)+
        finCommissionSelect('可选学生','student',{none:'不绑定学生',...members})+
        finCommissionSelect('手工行 GST','manualGst',{exclusive:'应税',none:'不加 GST'})+
        finCommissionSelect('手工发票付款期限','days',Object.fromEntries(FIN_COMMISSION_TERMS.map(n=>[n,n+' 天'])),15);
}
function finCommissionReadManual(data,payer) {
    if (!data.price) return null;
    const name=data.description.trim(), detail=data.detail.trim();
    const quantity=Number(data.quantity), amount=finCommissionCents(data.price);
    finCommissionError(name && name.length<=100&&detail.length<=300&&Number.isInteger(quantity)&&quantity>=1&&quantity<=1000&&amount>0,
        '请核对手工项目、描述、数量和正数单价。');
    const days=Number(data.days);
    finCommissionError(FIN_COMMISSION_TERMS.includes(days),'请选择有效付款期限。');
    const student=data.student==='none'?'':data.student;
    finCommissionError(!student||Object.values(FIN_COMMISSION_CASES).some(fact=>fact.payer===payer.id&&fact.student===student),
        '手工明细只能关联本校学生。');
    return {description:name+(detail?' · '+detail:''),student,days,...finCommissionAmounts(quantity*amount,data.manualGst)};
}
function finCommissionInvoiceComposer(payer) {
    if (payer.kind==='agent') return '';
    const allDraftSources = Object.values(finCommissionState.drafts).flatMap(draft=>draft.sources);
    const availableClaims = Object.values(finCommissionState.claims)
        .filter(claim=>claim.payer===payer.id&&claim.kind==='school'&&!claim.invoice&&!allDraftSources.includes(claim.id));
    const candidates = Object.entries(FIN_COMMISSION_CASES).filter(([id,fact])=>
        fact.payer===payer.id && payer.id!=='toorak' && !fact.transfer && !allDraftSources.includes(id) &&
        !Object.values(finCommissionState.claims).some(claim=>claim.source===id&&claim.kind==='direct'))
        .flatMap(([id,fact])=>{
            try { return [{id,student:fact.student,...finCommissionInstitutionEstimate(id,finCommissionState.reviews[id])}]; }
            catch { return []; }
        });
    const sources=[...availableClaims,...candidates];
    const rows=sources.map(item=>[esc(item.id),esc(item.student),finCommissionCash(item.gross)]);
    const allowed=finCommissionCan(payer,2);
    const create = allowed&&(sources.length||payer.kind==='school'&&payer.stage>=3)?finCommissionEdit('准备发票草稿','选择发票来源',
        sources.map(item=>`<label class="wide"><span><input type="checkbox" name="claim" value="${esc(item.id)}"> ${esc(item.student+' · '+item.id)} · ${finCommissionCash(item.gross)}</span></label>`).join('')+
        (payer.kind==='school'&&payer.stage>=3?finCommissionManualFields(payer):'')+finCommissionInput('发票附注','note','','text',false),(data,form)=>{
            const selections=[...form.querySelectorAll('input[name="claim"]:checked')].map(input=>input.value);
            const draft=finCommissionInvoiceDraft(payer.id,selections,data.note||'',finCommissionReadManual(data,payer));
            finCommissionState.drafts[draft.id]=draft;
            finCommissionSave('机构发票草稿已保存',draft.id);
            finCommissionGo('invoices',draft.id);
        },'primary','预览发票'):'';
    return finCard('可开票来源',rows.length?finTable(['申领或候选号','学生','金额'],rows):
        '<p class="muted">尚无可开票记录。可以核对合同与申领条件，或在允许的学校录入手工项目。</p>',create);
}
function finCommissionDraftView(draft) {
    const payer=finCommissionState.payers[draft.payer];
    const header=finHeader('机构发票草稿 · '+draft.id,payer.name+' · '+draft.issueOn,
        finCommissionLink('返回付款主体','invoices',payer.id)+finCommissionPdfButton('下载预览 PDF',draft));
    let actions='';
    if (draft.stage==='issued') actions=finCommissionLink('查看正式原件','invoices',draft.invoice);
    if (finCommissionCan(payer,3) && draft.stage!=='issued') {
        if (payer.kind==='school' && draft.stage==='draft') {
            const count=draft.lines.filter(line=>line.kind==='manual').length;
            if (count<20) actions+=finCommissionEdit('添加手工明细','编辑当前草稿的手工明细',
                finCommissionManualFields(payer),data=>{
                    finCommissionSteps(payer,3);
                    finCommissionCheckDraft(draft);
                    finCommissionError(draft.lines.filter(line=>line.kind==='manual').length===count,'草稿已变化，请重新核对。');
                    const manual=finCommissionReadManual(data,payer);
                    finCommissionError(manual,'请输入新增手工明细的单价。');
                    draft.lines.push({...manual,id:finCommissionId('MANUAL'),kind:'manual',paid:0});
                    if (!draft.sources.length) draft.days=manual.days;
                    finCommissionSave('发票手工明细已追加',draft.id);
                });
        }
        if (payer.kind==='act' && draft.stage==='draft') {
            actions+=finCommissionEdit('签发 ACT 初始发票','ACT 初始发票',finCommissionCheck('已核对初始发票预览','initial'),data=>{
                finCommissionSteps(payer,3);
                finCommissionCheckDraft(draft);
                finCommissionError(data.initial==='1'&&draft.stage==='draft','初始发票已登记或预览失效。');
                draft.initial={...draft, id:finCommissionId('ACT-INITIAL'),lines:draft.lines.map(line=>({...line}))};
                draft.stage='initial';
                finCommissionSave('ACT 初始发票已归档',draft.id);
            },'primary','签发初始发票');
        }
        if (payer.kind==='act' && draft.stage==='initial') {
            const fields=draft.lines.map((line,index)=>finCommissionInput('核定含税金额 · '+line.id,'amount_'+index,line.gross/100)+
                finCommissionInput('差异原因 · '+line.id,'reason_'+index,'','text',false)).join('');
            actions+=finCommissionEdit('登记 ACT 书面核定','ACT 核定发票逐项金额',fields+
                finCommissionInput('教育局书面依据','proof')+finCommissionCheck('按教育局书面确认的金额开最终发票','agree'),data=>{
                    finCommissionSteps(payer,3);
                    finCommissionCheckDraft(draft);
                    finCommissionError(data.agree==='1'&&data.proof.trim()&&draft.stage==='initial','请确认初始发票及书面依据。');
                    const proposed=draft.lines.map((line,index)=>{
                        const amount=finCommissionCents(data['amount_'+index]);
                        const reason=(data['reason_'+index]||'').trim();
                        finCommissionError(amount===line.gross||reason,'改动金额的明细必须有原因。');
                        return {...line,...finCommissionAmounts(amount,payer.rule.gst==='none'?'none':'inclusive'),originalGross:line.gross,reason};
                    });
                    draft.agreement={reference:data.proof.trim(),initial:draft.initial.id, date:FIN_DATE};
                    draft.lines=proposed;
                    draft.stage='agreed';
                    finCommissionSave('ACT 书面核定已登记',draft.id);
                },'primary','提交核定金额');
        }
        if (payer.kind!=='act'||draft.stage==='agreed') actions+=finCommissionEdit('签发正式发票','确认签发正式发票',
            finCommissionCheck('已核对正式收件资料、模板和金额','confirmed'),data=>{
                finCommissionError(data.confirmed==='1','请确认签发资料。');
                const invoice=finCommissionCreateInvoice(draft);
                finCommissionGo('invoices',invoice.id);
            },'primary','正式签发');
        if (draft.stage==='draft' && (draft.ruleRev!==payer.rule.revision || draft.templateRev!==finCommissionTemplateRevision(payer.id) ||
            draft.billingRev!==payer.billingRev)) actions+=finCommissionEdit('重新预览','重新核对当前开票资料及规则',
            finCommissionCheck('已查看当前资料和将重新计算的候选','refresh'),data=>{
                finCommissionSteps(payer,2);
                finCommissionError(data.refresh==='1','请确认重新预览。');
                draft.lines=draft.lines.map(line=>line.kind==='candidate'?{...line,...finCommissionInstitutionEstimate(line.id,
                    finCommissionState.reviews[line.id])}:line);
                Object.assign(draft,{ruleRev:payer.rule.revision,billingRev:payer.billingRev,template:finCommissionTemplateId(payer.id),
                    templateRev:finCommissionTemplateRevision(payer.id),templateSnapshot:finCommissionTemplate(payer.id)});
                finCommissionSave('发票草稿已重新预览',draft.id);
            });
    }
    const actNote=payer.kind==='act'?finCard('ACT 办理顺序',
        `<p>初始发票 → 书面核定逐项金额及差异 → 正式发票。</p><p>${esc(draft.agreement?.reference||draft.initial?.id||'等待登记初始发票')}</p>`,
        draft.initial?finCommissionPdfButton('下载 ACT 初始发票',draft.initial):''):'';
    return header+finCard('草稿摘要',
        `<p>${esc(payer.name+' · 条款 V'+draft.ruleRev+' · 模板 '+draft.template)}</p><p>${esc(draft.note)}</p>`+finCommissionInvoiceLines(draft.lines),actions)+
        actNote+finCommissionEnabledCard(payer,3);
}
function finCommissionInvoiceView(invoice) {
    const payer=finCommissionState.payers[invoice.payer];
    const total=finCommissionTotal(invoice.lines), paid=finCommissionTotal(invoice.lines,'paid');
    const status=invoice.reconciled?'已核销':paid===total?'已收清待核销':paid?'部分到账':invoice.delivery?'待到账':'已签发';
    const header=finHeader(invoice.id,payer.name+' · '+invoice.issueOn,finCommissionLink('返回机构发票','invoices',payer.id)+
        finCommissionPdfButton('下载已签发 PDF',invoice));
    let deliveryAction='', paymentAction='', reconcileAction='', mailAction='';
    if (finCommissionCan(invoice.kind?null:payer,4,!invoice.kind)) {
        if (!invoice.kind&&!invoice.delivery) deliveryAction=finCommissionEdit('确认机构收件','核对有效发票收件',
            finCommissionDateInputs('received','实际收件日')+finCommissionFile('收件 PDF','pdf')+
            finCommissionCheck('机构已收到本张有效发票','confirmed'),data=>{
                finCommissionSteps(payer,4);
                finCommissionError(data.confirmed==='1'&&!invoice.delivery,'收件已存在或尚未确认。');
                const day=finCommissionDay(data.received,invoice.issueOn);
                const file=finCommissionAttachment(data.pdf);
                invoice.delivery={day,file};
                if (payer.kind==='act') {
                    const deadlines=invoice.lines.filter(line=>FIN_COMMISSION_CASES[line.id]).map(line=>
                        finCommissionNextYear(FIN_COMMISSION_CASES[line.id].commenced)).sort();
                    invoice.due=deadlines[0]&&deadlines[0]<day?deadlines[0]:day;
                } else if (payer.id==='toorak') invoice.due=finCommissionPlus(day,invoice.days);
                finCommissionSave('学校已收件',invoice.id);
            },'primary');
        if ((invoice.delivery||invoice.kind) && paid<total) {
            const rows=invoice.lines.length>1?invoice.lines.map(line=>finCommissionInput(
                '分配至 '+line.id+'（剩余 '+finMoney(line.gross-line.paid)+'）','allocate_'+line.id,'0')).join(''):'';
            paymentAction=finCommissionEdit('登记到账','银行到账与逐行分配',
                finCommissionDateInputs('date','实际到账日')+finCommissionInput('银行流水参考','reference')+
                finCommissionInput('本次到账（AUD）','amount',((total-paid)/100).toFixed(2))+
                (!invoice.kind?finCommissionFile('银行到账 PDF','pdf'):'')+rows+
                finCommissionCheck('流水金额与分配全部核对','confirmed'),data=>{
                    finCommissionSteps(invoice.kind?null:payer,4,!invoice.kind);
                    finCommissionError(data.confirmed==='1'&&data.reference.trim()&&(invoice.delivery||invoice.kind),'请核对收件和流水。');
                    const day=finCommissionDay(data.date,invoice.delivery?.day||invoice.issueOn);
                    const amount=finCommissionCents(data.amount);
                    const samePayer=Object.values(finCommissionState.invoices).filter(item=>item.payer===payer.id);
                    const ref=data.reference.trim();
                    finCommissionError(!samePayer.some(item=>item.payments.some(payment=>payment.reference===ref)),'该付款主体已使用此银行流水。');
                    const file=invoice.kind?null:finCommissionAttachment(data.pdf);
                    const allocated=finCommissionAssertAllocation(invoice.lines,invoice.lines.map(line=>[line.id,
                        invoice.lines.length===1?amount:finCommissionCents(data['allocate_'+line.id])]),amount);
                    allocated.forEach(([id,value])=>{invoice.lines.find(line=>line.id===id).paid+=value;});
                    invoice.payments.push({id:finCommissionId('BANK'),day,reference:ref,amount,file,allocated});
                    if (invoice.kind&&finCommissionTotal(invoice.lines,'paid')===total) invoice.reconciled=finCommissionId('RECON');
                    finCommissionSave('机构到账及分配已保存',invoice.id);
                },'primary');
        }
        if (!invoice.kind&&invoice.delivery&&paid===total&&invoice.payments.length&&!invoice.reconciled) {
            reconcileAction=finCommissionEdit('确认核销','核销机构发票与银行流水',
                finCommissionCheck('已核对发票、原件、实际收件和逐行流水，且余额为零','reconciled'),data=>{
                    finCommissionSteps(payer,4);
                    finCommissionError(data.reconciled==='1'&&invoice.delivery&&invoice.payments.length&&!invoice.reconciled&&
                        invoice.lines.every(line=>line.paid===line.gross),'只有实际收件且全部分配到账后才可核销。');
                    invoice.reconciled=finCommissionId('RECON');
                    invoice.lines.forEach(line=>{
                        const claim=finCommissionState.claims[line.id];
                        if (claim) claim.status='已核销';
                    });
                    finCommissionSave('机构发票已核销',invoice.id);
                },'primary','确认核销');
        }
    }
    if (!invoice.kind&&finCommissionCan(payer,3)&&payer.mailEnabled&&payer.mailVerified) {
        const failure=invoice.mail.at(-1)?.state==='失败';
        const send=finCommissionEdit(failure?'重试投递':'模拟投递发票','模拟投递当前发票原件',
            `<p>收件人 ${esc(payer.email)} · ${esc(invoice.id)}</p>`+
            finCommissionSelect('模拟结果','result',{queued:'进入待发送队列',sent:'模拟发信成功',failed:'模拟发信失败'})+
            finCommissionCheck('已核对收件人及当前正式原件','send'),data=>{
                finCommissionSteps(payer,3);
                finCommissionError(data.send==='1'&&payer.mailEnabled&&payer.mailVerified,'演练邮件未授权。');
                finCommissionError(!invoice.mail.some(item=>item.state==='已投递'||item.state==='待发送'),'已有成功或待发送记录。');
                invoice.mail.push({recipient:payer.email,date:FIN_DATE,state:({queued:'待发送',sent:'已投递',failed:'失败'})[data.result]});
                finCommissionSave('模拟投递已记录',invoice.id);
            },'','登记演练结果');
        if (!invoice.mail.length||failure) mailAction=send;
    }
    const payments=invoice.payments.map(payment=>[esc(payment.id),esc(payment.day),esc(payment.reference),
        finCommissionCash(payment.amount),finCommissionDocument(payment.file),
        payment.allocated.map(([id,cents])=>esc(id)+' '+finCommissionCash(cents)).join('<br>')]);
    const mail=invoice.mail.map(entry=>[esc(entry.recipient),esc(entry.date),badge(entry.state)]);
    return header+finCard('正式发票与余额',
        `<p>${badge(status)} · ${esc('付款期限 '+invoice.termRule)} · ${esc(invoice.due||'待确认到期日')}`+
        ` · ${esc('模板 '+invoice.template)}${invoice.reconciled?' · '+esc(invoice.reconciled):''}</p>`+
        `<p>账单接收方 ${esc(invoice.billTo.name+' · '+invoice.billTo.address)}</p>`+finCommissionInvoiceLines(invoice.lines),reconcileAction)+
        finCard('机构收件与银行到账',`<p>${invoice.delivery?esc(invoice.delivery.day)+' · '+finCommissionDocument(invoice.delivery.file):'尚未登记机构收件。'}</p>`+
            finTable(['银行记录','到账日','流水参考','本次到账','证据','逐行分配'],payments),deliveryAction+paymentAction)+
        finCard('模拟投递历史',mail.length?finTable(['收件人','日期','状态'],mail):'<p class="muted">暂无演练投递记录。</p>',mailAction);
}

function finCommissionInvoices(id) {
    const draft=finCommissionState.drafts[id], invoice=finCommissionState.invoices[id];
    if (draft) return finCommissionDraftView(draft);
    if (invoice) return finCommissionInvoiceView(invoice);
    const payer=finCommissionState.payers[id];
    if (!payer) return finHeader('机构发票','按付款主体查看待开票、草稿及正式记录。')+
        finCard('付款主体',finTable(['机构','流程','草稿','正式发票',''],Object.values(finCommissionState.payers).map(item=>[
            esc(item.name),esc(({vic:'RCTI',nsw:'仅核对申领',agent:'一级代理'})[item.kind]||FIN_COMMISSION_STAGES[item.stage]),
            esc(Object.values(finCommissionState.drafts).filter(d=>d.payer===item.id&&d.stage!=='issued').length),
            esc(Object.values(finCommissionState.invoices).filter(itemInvoice=>itemInvoice.payer===item.id).length),
            item.kind==='vic'?finCommissionLink('查看 RCTI','reconciliation','vic'):
                item.kind==='nsw'?finCommissionLink('查看 NSW 申领','rules','nsw'):finCommissionLink('选择主体','invoices',item.id),
        ])));
    if (['vic','nsw'].includes(payer.kind)) return finHeader(payer.name,'此机构使用专用结算流程。',payer.kind==='vic'?
        finCommissionLink('查看 RCTI','reconciliation','vic'):finCommissionLink('查看申领估算','rules','nsw'));
    const drafts=Object.values(finCommissionState.drafts).filter(item=>item.payer===id&&item.stage!=='issued');
    const invoices=Object.values(finCommissionState.invoices).filter(item=>item.payer===id);
    return finHeader(payer.name+' · 开票工作台','核对可开票申领、手工明细与已签发记录。',
        finCommissionLink('全部付款主体','invoices')+finCommissionLink('适用合同','rules',id))+
        (payer.kind==='agent'?'':finCommissionBilling(payer))+finCommissionInvoiceComposer(payer)+finCommissionEnabledCard(payer,2)+
        finCard('草稿',finTable(['草稿号','金额','起草日',''],drafts.map(item=>[esc(item.id),finCommissionCash(finCommissionTotal(item.lines)),
            esc(item.issueOn),finCommissionLink('回读预览','invoices',item.id)])))+
        finCard('正式发票历史',finTable(['发票号','金额','签发日','状态',''],invoices.map(item=>[esc(item.id),finCommissionCash(finCommissionTotal(item.lines)),
            esc(item.issueOn),badge(item.reconciled?'已核销':'已签发'),finCommissionLink('查看原件与流水','invoices',item.id)])));
}

function finCommissionCsv(text) {
    const rows=[];
    let row=[], value='', quoted=false;
    text=String(text).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    for (let i=0;i<text.length;i++) {
        const char=text[i];
        if (char==='"') {
            if (quoted&&text[i+1]==='"') { value+='"'; i++; }
            else quoted=!quoted;
        } else if (!quoted&&(char===','||char==='\n')) {
            row.push(value); value='';
            if (char==='\n') { rows.push(row); row=[]; }
        } else value+=char;
    }
    finCommissionError(!quoted,'CSV 引号未闭合。');
    if (value||row.length) rows.push([...row,value]);
    const [header=[],...data]=rows;
    return {header,rows:data.filter(row=>row.some(Boolean)).map(row=>Object.fromEntries(header.map((key,i)=>[key,(row[i]||'').trim()])))};
}
async function finCommissionReadCsv(file, columns, limit=10*1024*1024) {
    const attachment=finCommissionAttachment(file,/\.csv$/i,limit);
    let content;
    try { content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()); }
    catch { throw new Error('CSV 必须使用 UTF-8 编码。'); }
    const parsed=finCommissionCsv(content);
    finCommissionError(columns.every(column=>parsed.header.includes(column))&&parsed.rows.length>0&&parsed.rows.length<=5000,
        'CSV 缺少必需的栏位，或没有有效明细。');
    return {rows:parsed.rows, attachment, content};
}
function finCommissionMaster(id) {
    const stage=finCommissionCan(null,0,false);
    const importAction=stage?finCommissionEdit('导入一级代理 CSV','一级代理对账单导入',
        finCommissionSelect('一级代理与 Provider','pair',{'demo-he':'南原教育代理（虚构） · 东原高教 · 分成 20%'})+
        finCommissionInput('对账单编号','reference')+finCommissionInput('期间起','start','','date',false)+
        finCommissionInput('期间止','end','','date',false)+finCommissionFile('UTF-8 CSV · 必含 gross_commission_cents','csv','.csv,text/csv'),
        async data=>{
            finCommissionSteps(null,0,false);
            const reference=data.reference.trim();
            finCommissionError(reference && data.pair==='demo-he','请选择有现行规则的一级代理与 Provider。');
            if(data.start) finCommissionDay(data.start);
            if(data.end) finCommissionDay(data.end,data.start||'2000-01-01');
            const csv=await finCommissionReadCsv(data.csv,['gross_commission_cents']);
            finCommissionSteps(null,0,false);
            const prior=finCommissionState.statements.find(item=>item.csv===csv.content);
            if(prior){finCommissionGo('master',prior.id);return '相同 CSV 已导入，已打开原记录。';}
            finCommissionError(!finCommissionState.statements.some(item=>item.reference===reference),'对账单编号已存在。');
            const statementId=finCommissionId('MA');
            const items=csv.rows.map((row,index)=>{
                finCommissionError(/^\d+$/.test(row.gross_commission_cents)&&Number.isSafeInteger(Number(row.gross_commission_cents)),
                    '第 '+String(index+2)+' 行佣金必须为非负整数分。');
                const gross=Number(row.gross_commission_cents), share=Math.round(gross/5);
                return {id:statementId+'-'+String(index+1),reference:row.external_reference||'—',student:row.student_reference||'',
                    gross,share,payable:gross-share,confirmation:'',suggestion:false};
            });
            finCommissionState.statements.push({id:statementId,filename:csv.attachment.name,reference,csv:csv.content,items});
            finCommissionSave('已导入一级代理对账单，等待可用匹配建议',statementId);
            finCommissionGo('master',statementId);
        },'primary','导入 CSV'):'';
    const item=finCommissionState.statements.find(statement=>statement.id===id);
    if(!item) return finHeader('一级代理','导入对账单、核对已有匹配，按已确认明细签发和登记到账。',importAction)+
        finCard('对账单',finTable(['编号','原件','总佣金','待确认建议',''],finCommissionState.statements.map(statement=>[
            esc(statement.reference),esc(statement.filename),finCommissionCash(finCommissionTotal(statement.items)),
            esc(statement.items.filter(line=>line.suggestion&&!line.confirmation).length),finCommissionLink('查看','master',statement.id),
        ])));
    const rows=item.items.map(line=>{
        let action='';
        if(line.suggestion&&!line.confirmation&&stage) action=finCommissionEdit('确认匹配','确认既有匹配建议',
            `<p>${esc(line.reference+' · '+line.student)} · ${finCommissionCash(line.payable)}</p>`+
            finCommissionCheck('已核对外部引用和对应佣金明细','confirmed'),data=>{
                finCommissionSteps(null,0,false);
                finCommissionError(data.confirmed==='1'&&line.suggestion&&!line.confirmation,'匹配建议已变化。');
                line.confirmation=finCommissionId('MATCH');
                finCommissionSave('对账单匹配已确认',line.id);
            });
        if(line.confirmation && !line.invoice && stage) action=finCommissionEdit('签发一级代理发票','签发匹配明细发票',
            finCommissionDateInputs('date','签发日')+finCommissionInput('到期日','due','','date',false),data=>{
                finCommissionSteps(null,0,false);
                finCommissionDay(data.date);
                if(data.due) finCommissionDay(data.due,data.date,'2099-12-31');
                finCommissionError(line.confirmation&&!line.invoice&&line.payable>0,'需要已确认、尚未开票的正数应付明细。');
                if(!finCommissionState.payers.master) finCommissionState.payers.master={
                    id:'master',name:'南原教育代理（虚构）',kind:'agent',address:'2 Demo Lane',email:'master@example.invalid',stage:4,service:'',
                };
                line.invoice=finCommissionGenericInvoice('master',{...line,...finCommissionAmounts(line.payable,'inclusive')},
                    finCommissionState.payers.master,data.date,data.due);
                finCommissionSave('一级代理发票已签发',line.invoice);
            },'primary','签发');
        if(line.invoice) action=finCommissionLink('发票与到账','invoices',line.invoice);
        return [esc(line.reference),esc(line.student||'—'),finCommissionCash(line.gross),finCommissionCash(line.share),
            finCommissionCash(line.payable),badge(line.confirmation?'已确认':line.suggestion?'待核对建议':'已导入 · 无匹配建议'),action];
    });
    return finHeader(item.reference,item.filename,finCommissionLink('返回对账单','master'))+
        finCard('对账单明细',(item.seed?'<p>本对账单预置一条来自既有匹配流程的待审建议。</p>':
            '<p>上传会保存原始数据与分成结果。该入口未生成匹配建议。</p>')+
            finTable(['外部引用','学生','总佣金','分成','应付','匹配状态',''],rows));
}

function finCommissionVicRcti(id) {
    const payer=finCommissionState.payers.vic;
    const admin=finCommissionCan(payer,3);
    const record=finCommissionState.rcti.find(item=>item.id===id);
    if (!record) {
        const importAction=admin?finCommissionEdit('登记 RCTI 原件','维州教育局 RCTI 文件',
            finCommissionInput('RCTI 单号','number')+finCommissionDateInputs('date','教育局出具日期')+
            finCommissionInput('原件含税总额（AUD）','total')+finCommissionFile('RCTI PDF 原件','pdf')+
            finCommissionCheck('已在原件核对维州教育局出具方和单号','matched'), data=>{
                finCommissionSteps(payer,3);
                const number=data.number.trim();
                const gross=finCommissionCents(data.total);
                finCommissionError(number&&gross>0&&data.matched==='1'&&!finCommissionState.rcti.some(item=>item.number===number),
                    '需核对单号和正数金额。已存在单号请从详情登记重发。');
                const file=finCommissionAttachment(data.pdf);
                const item={id:finCommissionId('RCTI'),number,gross,file,date:finCommissionDay(data.date),history:[],students:[],bank:[],confirmed:false};
                finCommissionState.rcti.push(item);
                finCommissionSave('维州 RCTI 原件已登记',item.id);
                finCommissionGo('reconciliation','vic',item.id);
            },'primary'):'';
        return finHeader('维州教育局 RCTI','从教育局原件核对学生、估算、差异及银行到账。',
            finCommissionLink('返回对账','reconciliation')+finCommissionLink('合同与 CRM 估算','rules','vic'))+
            finCard('已接收原件',finTable(['单号','出具日期','原件','含税金额','核对状态',''],finCommissionState.rcti.map(item=>[
                esc(item.number),esc(item.date),esc(item.file.name),finCommissionCash(item.gross),
                badge(item.confirmed?'已确认':'待确认'),finCommissionLink('查看原件及到账','reconciliation','vic',item.id),
            ])),importAction);
    }
    const matched=record.students.every(row=>['VIC-FIN','EC-VIC'].includes(row.component));
    const actual=finCommissionTotal(record.bank,'amount');
    const estimate=(()=>{try {return finCommissionInstitutionEstimate('VIC-FIN',finCommissionState.reviews['VIC-FIN']);} catch {return null;}})();
    let upload='', replace='', confirm='', bank='';
    if (admin&&!record.confirmed) {
        upload=finCommissionEdit('附加学生明细 CSV','核对 RCTI 学生明细',
            finCommissionFile('CSV 列：rcti_number,component,academic_period,gross_commission_cents','csv','.csv,text/csv'),async data=>{
                finCommissionSteps(payer,3);
                const csv=await finCommissionReadCsv(data.csv,['rcti_number','component','academic_period','gross_commission_cents'],1024*1024);
                finCommissionSteps(payer,3);
                finCommissionError(!record.confirmed&&csv.rows.every(row=>row.rcti_number===record.number&&
                    row.academic_period&&/^\d+$/.test(row.gross_commission_cents)),'RCTI 单号、期间或明细金额有误。');
                const keys=csv.rows.map(row=>(['VIC-FIN','EC-VIC'].includes(row.component)?'EC-VIC':row.component)+'|'+row.academic_period);
                finCommissionError(new Set(keys).size===keys.length,'同一学生项目与期间重复。');
                if(record.csv) record.history.push({file:record.file,csv:record.csv,gross:record.gross});
                record.csv=csv.attachment;
                record.students=csv.rows.map(row=>({component:row.component,period:row.academic_period,gross:Number(row.gross_commission_cents)}));
                finCommissionSave('维州 RCTI 学生明细已登记',record.id);
            });
        replace=finCommissionEdit('登记重发 PDF','RCTI 重发原件',
            finCommissionInput('原 RCTI 单号','number',record.number)+finCommissionInput('重发原件含税金额','total',record.gross/100)+
            finCommissionFile('重发 PDF','pdf')+finCommissionCheck('重发 PDF 上的单号与原记录一致','confirmed'),data=>{
                finCommissionSteps(payer,3);
                finCommissionError(!record.confirmed&&data.number===record.number&&data.confirmed==='1','核对状态已变更或单号不一致。');
                const pdf=finCommissionAttachment(data.pdf);
                const amount=finCommissionCents(data.total);
                finCommissionError(amount>0&&!(pdf.name===record.file.name&&pdf.size===record.file.size&&
                    pdf.lastModified===record.file.lastModified),'金额须大于零，且请上传重发文件。');
                record.history.push({file:record.file,csv:record.csv,gross:record.gross});
                record.gross=amount;
                record.file=pdf;
                record.csv=null;
                record.students=[];
                finCommissionSave('维州 RCTI 重发版已保留',record.id);
            });
        confirm=finCommissionEdit('确认 RCTI','确认 RCTI 与 CRM 差异',
            finCommissionCheck(record.students.length?'已核对所有学生明细和原件合计':'仅核对原件总额，没有确认学生明细','confirmed')+
            finCommissionInput('差额或无可比预计额的原因','reason','','text',false),data=>{
                finCommissionSteps(payer,3);
                finCommissionError(!record.confirmed&&data.confirmed==='1','请重新核对当前原件。');
                finCommissionError(!record.students.length||matched&&finCommissionTotal(record.students)===record.gross,
                    '须匹配所有学生明细，并使金额合计等于原件。');
                finCommissionError(estimate?.gross===record.gross||data.reason.trim(),'缺少差异说明或无可比预计金额的原因。');
                record.reason=data.reason.trim();
                record.confirmed=true;
                finCommissionSave('维州 RCTI 核对已确认',record.id);
            },'primary','保存核对');
    }
    if (finCommissionCan(payer,4)) {
        bank=finCommissionEdit('登记 RCTI 银行到账','记录维州银行到账',
            finCommissionDateInputs('date','实际到账日')+finCommissionInput('银行流水','reference')+
            finCommissionInput('到账金额（AUD）','amount')+finCommissionFile('到账凭证（选填）','pdf','.pdf,.png,.jpg,.jpeg',false)+
            finCommissionCheck('已核对银行流水','confirmed'),data=>{
                finCommissionSteps(payer,4);
                const reference=data.reference.trim(), amount=finCommissionCents(data.amount);
                finCommissionError(data.confirmed==='1'&&reference&&amount>0&&
                    !finCommissionState.rcti.some(item=>item.bank.some(entry=>entry.reference===reference)),'请检查银行流水是否有效及是否重复。');
                record.bank.push({id:finCommissionId('VIC-BANK'),day:finCommissionDay(data.date),
                    reference,amount,file:data.pdf?.name?finCommissionAttachment(data.pdf,/\.(pdf|png|jpe?g)$/i):null});
                finCommissionSave('维州银行到账已记录',record.id);
            },'primary');
    }
    const studentRows=record.students.map((row,index)=>{
        const isMatched=['VIC-FIN','EC-VIC'].includes(row.component);
        const matchAction=!isMatched&&admin&&!record.confirmed?finCommissionEdit('人工匹配','人工匹配 RCTI 学生',
            finCommissionSelect('对应入学项目','component',{'VIC-FIN':'D2026002 · VIC 入学项目'})+
            finCommissionCheck('已核对学生、所属学校与期间','confirmed'),data=>{
                finCommissionSteps(payer,3);
                finCommissionError(data.confirmed==='1'&&!record.confirmed&&data.component==='VIC-FIN' &&
                    !record.students.some((item,i)=>i!==index&&['VIC-FIN','EC-VIC'].includes(item.component)&&item.period===row.period),
                    '匹配未确认，或同一项目和期间已有明细。');
                row.component=data.component;
                finCommissionSave('维州 RCTI 学生匹配已更新',record.id);
            }):'';
        return [esc(row.component||'未匹配'),esc(row.period),finCommissionCash(row.gross),badge(isMatched?'已匹配':'待匹配'),matchAction];
    });
    return finHeader('RCTI '+record.number,record.date+' · 维州教育局',finCommissionLink('返回 RCTI','reconciliation','vic'))+
        finCard('原件与估算核对',finTable(['项目','记录'],[
            ['当前原件',finCommissionDocument(record.file)],['原件金额',finCommissionCash(record.gross)],
            ['CRM 估算',estimate?finCommissionCash(estimate.gross):'待核对'],['差异说明',esc(record.reason||'—')],
            ['学生明细文件',finCommissionDocument(record.csv)],
            ['核对状态',badge(record.confirmed?'已确认':'待确认')],['可抵应收',finCommissionCash(record.confirmed?Math.min(actual,record.gross):0)],
            ['未收余额',record.confirmed?finCommissionCash(Math.max(0,record.gross-actual)):'待确认原件'],
        ]),confirm+replace)+
        finCard('学生明细',finTable(['对应项目','期间','RCTI 金额','匹配',''],studentRows),upload)+
        finCard('银行到账',finTable(['流水','到账日','实收','凭证'],record.bank.map(item=>[
            esc(item.reference),esc(item.day),finCommissionCash(item.amount),finCommissionDocument(item.file),
        ])),bank)+finCard('原件历史',finTable(['旧版 PDF','学生明细 CSV','原件金额'],record.history.map(item=>[
            finCommissionDocument(item.file),finCommissionDocument(item.csv),finCommissionCash(item.gross),
        ])));
}

function finCommissionReconcile(id, sub) {
    if (id==='vic') return finCommissionVicRcti(sub);
    const filters={all:'全部来源',exception:'开放异常',suggested:'匹配建议',bank:'汇款及待分配',done:'通用确认记录'};
    const all=[
        {type:'exception',source:'规则缺失',name:'学校或 Provider 主体绑定异常',state:'待核对',route:'rules',ref:'he'},
        ...finCommissionState.statements.flatMap(statement=>statement.items.filter(line=>line.suggestion).map(line=>({
            type:line.confirmation?'done':'suggested',source:'一级代理',name:statement.reference,state:line.confirmation?'已确认':'建议待确认',route:'master',ref:statement.id,
        }))),
        ...Object.values(finCommissionState.invoices).filter(invoice =>
            invoice.kind || (finCan('pilot') && !invoice.reconciled)).map(invoice=>({
            type:invoice.reconciled?'done':'bank',source:invoice.kind?'通用机构到账':'学校／机构发票',
            name:invoice.id,state:invoice.reconciled?'已确认':'请回发票处理',route:'invoices',ref:invoice.id,
        })),
        ...finCommissionState.rcti.filter(item=>finCan('pilot') && !item.confirmed).map(item=>({
            type:'bank',source:'维州 RCTI',name:item.number,state:'请回 RCTI 核对',route:'reconciliation',ref:'vic',sub:item.id,
        })),
    ];
    return finHeader('对账与异常','按来源处理待办，从业务单据核对匹配、流水和结果。',finCan('pilot') ? finCommissionLink('维州 RCTI','reconciliation','vic') : '')+
        finCard('对账来源',finTable(['来源','业务记录','当前状态','处理'],all.filter(item=>!id||id==='all'||id===item.type).map(item=>[
            esc(item.source),esc(item.name),badge(item.state),finCommissionLink('打开来源',''+item.route,item.ref,item.sub),
        ])),Object.entries(filters).map(([key,label])=>finCommissionLink(label,'reconciliation',key)).join(''));
}

function finCommissionPage(tab,id,sub) {
    if (!finCan('revenue')) return finHeader('收入与佣金','当前账户没有此模块的权限。');
    const fact = FIN_COMMISSION_CASES[id];
    const scoped = tab === 'rules' || (tab === 'invoices' && !finCommissionState.invoices[id]?.kind) ||
        (tab === 'reconciliation' && id === 'vic') ||
        (tab === 'direct' && (id === 'school-batch' || (fact && !fact.direct && !fact.transfer)));
    if (scoped && !finCan('pilot')) {
        return finHeader('当前账户无权查看此试点记录','学校或州专用单据须在获准的管理员范围内查看。',
            finCommissionLink('返回预测与申领','direct'));
    }
    switch(tab) {
        case 'direct': return finCommissionDirect(id,sub);
        case 'master': return finCommissionMaster(id);
        case 'rules': return finCommissionRules(id,sub);
        case 'invoices': return finCommissionInvoices(id);
        case 'reconciliation': return finCommissionReconcile(id,sub);
        default: return finCommissionDirect();
    }
}
