'use strict';

function aaieNormalizePlanDecision(sector, schools, form) {
  if (!schools.length) throw new Error('当前方案没有可确认的学校，请联系顾问。');
  if (sector === 'public') {
    const used = new Set();
    const selected = [];
    for (const school of schools) {
      const rank = String(form['rank_' + school.id] ?? '').trim();
      if (!rank) continue;
      if (!/^[0-9]+$/.test(rank)) throw new Error('请选择有效的学校排序。');
      const value = Number(rank);
      if (value < 1 || value > schools.length || used.has(value)) {
        throw new Error('已选学校排序不能重复，且须从 1 开始连续排列。');
      }
      used.add(value);
      selected.push({id: school.id, rank: value});
    }
    if (!selected.length) throw new Error('请至少选择一所申请学校，留空表示本次不申请。');
    if (selected.some((row) => row.rank > selected.length)) throw new Error('已选学校排序须从 1 开始连续排列，不能跳号。');
    return selected.sort((a, b) => a.rank - b.rank);
  }
  if (sector === 'private') {
    const values = [].concat(form.selected_school_ids ?? []).filter((value) => value !== '');
    if (values.some((value) => !/^[+-]?[0-9]+$/.test(String(value).trim()))) throw new Error('选择的学校记录无效，请重新选择。');
    const ids = new Set(values.map(Number));
    if (!ids.size) throw new Error('请至少选择一所最终私校。');
    if (Array.from(ids).some((id) => !schools.some((school) => school.id === id))) throw new Error('选择中包含不属于本方案的学校，请重新选择。');
    return schools.filter((school) => ids.has(school.id)).map((school) => ({id: school.id, rank: null}));
  }
  throw new Error('该学校方案尚未完成公校/私校分类，请联系顾问。');
}

const AAIE_SCHOOL_RESULTS = {
  interview: '面试', test: '考试', waiting_list: '候补', additional_documents: '补充材料',
  offer_received: '已收到 Offer', rejected: '拒绝', withdrawn: '撤回', closed: '关闭',
};

function aaieSchoolResultGate(kind, submission, result, note) {
  if (!Object.hasOwn(AAIE_SCHOOL_RESULTS, result)) return '请选择学校结果。';
  if (['rejected', 'withdrawn', 'closed'].includes(result) && !note.trim()) return '请填写结果说明。';
  if (kind === 'public' ? submission === 'draft' : submission === 'not_submitted') return '请先记录递交。';
  return '';
}

function aaieAdmissionsStage(facts) {
  const {visa, offer_hold, school_application_applicable = true, accepted, coe, outstanding = [], offer, submitted} = facts;
  if (['granted', 'refused', 'withdrawn'].includes(visa) || (offer_hold && school_application_applicable)) return null;
  if (visa === 'lodged') return ['11_visa_result', ''];
  if (visa === 'preparing' || !school_application_applicable) return ['10_visa_submission', ''];
  if (accepted) {
    if (coe) return ['10_visa_submission', ''];
    if (outstanding.length) return ['offer_acceptance_steps', outstanding.join('、')];
    return ['09_waiting_coe', ''];
  }
  if (offer) return ['08_offer_acceptance', ''];
  if (submitted) return ['07_school_response', ''];
  return aaieInitialStage(facts);
}

function aaieProgressionBlockers(snapshot) {
  const payment = snapshot.payment_status === 'confirmed' ||
    (snapshot.payment_status === 'not_applicable' && snapshot.payment_not_applicable_reason?.trim());
  return [
    ['final_application', snapshot.has_final_application],
    ['accepted_offer', snapshot.final_offer_accepted],
    ['signed_offer', snapshot.signed_offer_status === 'confirmed'],
    ['payment_receipt', payment],
    ['coe', snapshot.coe_status === 'confirmed'],
    ['oshc', snapshot.oshc_status === 'confirmed' || snapshot.oshc_existing_validated],
    ['latest_transcript', ['verified', 'confirmed'].includes(snapshot.latest_transcript_status)],
    ['required_materials', snapshot.unresolved_required_materials <= 0],
    ['current_enrolment', snapshot.current_enrolment_ready],
    ['upcoming_enrolment', snapshot.upcoming_enrolment_ready],
    ['effective_date', snapshot.effective_date_ready],
    ['transition', snapshot.transition_ready],
  ].filter(([, ready]) => !ready).map(([key]) => key);
}

function aaieFinalOfferGate(offer, current, hasCoE, acknowledged) {
  if (!offer?.schoolId || !offer.city || !['public', 'private'].includes(offer.sector) || offer.classification !== 'resolved') {
    return '请先确认 Offer 的学校、城市和公私校分类。';
  }
  if (['void', 'voided', 'cancelled', 'canceled', 'rejected', 'declined', 'withdrawn', 'superseded', 'invalid_record'].includes(offer.status)) {
    return '当前 Offer 状态不能设为最终录取。';
  }
  if (current && current !== offer.id && hasCoE && !acknowledged) return '本轮已有 CoE，确认后才可更换最终 Offer。';
  return '';
}
