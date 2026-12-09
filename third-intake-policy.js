'use strict';

function finAdmissionPaymentDecision({branch, active, file, event, exact}) {
  if (branch === 'transfer' && !active) return 'denied';
  if (event === 'confirm') return branch === 'transfer' && exact ? 'complete' : 'denied';
  if (event === 'save' && file) return 'review';
  if (!active) return 'student-only';
  return branch === 'transfer' && event === 'save' ? 'linked' : 'complete';
}
