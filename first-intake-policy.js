'use strict';

// First-application branch of dashboard_confirmed_stages.resolve_dashboard_stage.
function aaieInitialStage({ form_live = false, form_submitted = false, contract = null, contract_required = true,
  preparing = false, plan_optional = false } = {}) {
  if (contract === 'signed' || contract === 'not_required') {
    if (preparing || (plan_optional && form_submitted)) return ['06_school_application_submission', ''];
    if (contract === 'signed' || form_submitted) return ['waiting_school_plan', '等待制作学校方案'];
    return form_live ? ['01_parent_form', ''] : null;
  }
  if (contract === 'live') return ['03_contract_signature', ''];
  if (contract === 'ready' || contract === 'draft') return ['contract_preparation', ''];
  if (contract === 'inactive_link') return ['contract_link_inactive', '签署链接已失效，等待重发'];
  if (contract !== null) return null;
  if (form_submitted && contract_required) return ['02_contract_creation', ''];
  return form_live ? ['01_parent_form', ''] : null;
}

// application_material_requirements + application_material_completion.
function aaieRequiredMaterialTypes(year) {
  const required = ['StudentPassport', 'BirthCertificate', 'Transcripts', 'Vaccination'];
  return ['预科+本科', '本科', '研究生'].includes(String(year || '').trim())
    ? required.filter((type) => type !== 'BirthCertificate') : required;
}

function aaieMaterialCompletion(cycle, parentSubmitted, year, documents, reviewed) {
  const required = aaieRequiredMaterialTypes(year);
  const present = new Set(documents.filter((file) => file.active !== false).map((file) => file.type));
  if (present.has('Passport')) present.add('StudentPassport');
  const missing = required.filter((type) => !present.has(type));
  const initial = cycle?.status === 'active' && cycle?.type === 'initial';
  return {
    required, missing, initial, parentSubmitted: initial && !!parentSubmitted,
    canComplete: initial && !!parentSubmitted && missing.length === 0 && !reviewed,
    completed: initial && !!parentSubmitted && !!reviewed,
  };
}

// ParentFormService.status places submitted and revoked ahead of expiry.
function aaieParentLinkStatus(record, now = Date.now()) {
  if (!record) return 'NotFound';
  if (record.submittedAt || record.status === 'Submitted') return 'Submitted';
  if (record.revokedAt || ['Invalidated', 'Revoked'].includes(record.status)) return 'Revoked';
  if (Date.parse(record.expires) <= now) return 'Expired';
  return 'Pending';
}

function aaieParentLinkError(record, identity, expectedRevision, now = Date.now()) {
  const status = aaieParentLinkStatus(record, now);
  if (status !== 'Pending') return status;
  if (!identity || !record.identity) return 'authentication_required';
  if (identity !== record.identity) return 'identity_mismatch';
  if (expectedRevision !== undefined && expectedRevision !== record.revision) return 'conflict';
  return '';
}

// Corresponds to fields.parseAustralianDate's accepted numeric and English-month dates.
function aaieAustralianDate(value) {
  const text = String(value || '').trim().replace(/(\d+)(st|nd|rd|th)/gi, '$1').replaceAll(',', ' ')
    .replace(/\s*([/.-])\s*/g, '$1').replace(/\/{2,}/g, '/').replace(/\s+/g, ' ')
    .replace(/^[ .;:]+|[ .;:]+$/g, '');
  let year, month, day;
  const numeric = /^(\d{1,4})([/.-])(\d{1,2})\2(\d{2,4})$/.exec(text);
  if (numeric) {
    const [, first, , second, last] = numeric;
    if (first.length === 4 && last.length === 2) [year, month, day] = [Number(first), Number(second), Number(last)];
    else if (first.length <= 2 && [2, 4].includes(last.length)) {
      [day, month, year] = [Number(first), Number(second), Number(last)];
      if (last.length === 2) year += year <= 68 ? 2000 : 1900;
    }
  } else {
    const months = 'january february march april may june july august september october november december'.split(' ');
    const first = /^(\d{1,2})[ -]([a-z]+)[ -](\d{4})$/i.exec(text);
    const second = /^([a-z]+) (\d{1,2}) (\d{4})$/i.exec(text);
    const parts = first ? [first[1], first[2], first[3]] : second ? [second[2], second[1], second[3]] : null;
    if (parts) {
      [day, year] = [Number(parts[0]), Number(parts[2])];
      const name = parts[1].toLowerCase();
      month = months.findIndex((item) => item === name || item.slice(0, 3) === name) + 1;
    }
  }
  if (!year || !month || !day) return '';
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return '';
  return [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
}

// ORDINARY_CONTRACT_CYCLE_SQL only binds a single active, eligible cycle.
function aaieOrdinaryContractCycle(cycles, parent, contractType, studentId) {
  if (!['NewInternationalStudentContract', 'LocalStudentApplicationContract'].includes(contractType)) return '';
  const active = cycles.filter((row) => row.status === 'active');
  if (active.length !== 1) return '';
  const [cycle] = active;
  return cycle.type === 'initial' && cycle.educationStream === 'school_education'
    && parent?.student === studentId && parent?.id === cycle.parentLink
    && parent?.type === 'ordinary_new_application' && parent.submittedAt && !parent.revokedAt ? cycle.id : '';
}
