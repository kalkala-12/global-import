import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canSetRequestStatus, taskBucket, TASK_VIEWS, ratingAverage, specSnapshot, specDiff, nextVersionNo, approvalState,
} from '../js/core/rules.js';

test('בקשה: דיווח ספק לא מספיק לסגירה', () => {
  const r = { requiresApproval: true, supplierClaimedAt: '2026-11-20' };
  assert.equal(canSetRequestStatus(r, 'done').ok, false);
  assert.equal(canSetRequestStatus(r, 'approved').ok, false);
  assert.equal(canSetRequestStatus(r, 'awaiting_customer').ok, true);
  assert.equal(canSetRequestStatus({ ...r, verifiedByMeAt: '2026-11-21' }, 'done').ok, true);
  // ברירת מחדל: דורשת אישור
  assert.equal(canSetRequestStatus({}, 'done').ok, false);
  // בקשה שלא דורשת אישור — אפשר לסגור
  assert.equal(canSetRequestStatus({ requiresApproval: false }, 'done').ok, true);
  // ביטול/דחייה אינם "סגירה כטופלה"
  assert.equal(canSetRequestStatus({}, 'cancelled').ok, true);
});

test('בקשה: שלושת שלבי האישור נפרדים', () => {
  const st = approvalState({ supplierClaimedAt: 'x' });
  assert.deepEqual(st.map((s) => !!s.at), [true, false, false]);
});

test('משימות: תצוגות לפי תאריך', () => {
  const today = '2026-11-25';
  assert.equal(taskBucket({ status: 'new', dueAt: '2026-11-24' }, today), 'overdue');
  assert.equal(taskBucket({ status: 'new', dueAt: '2026-11-25' }, today), 'today');
  assert.equal(taskBucket({ status: 'new', dueAt: '2026-11-26' }, today), 'tomorrow');
  assert.equal(taskBucket({ status: 'new', dueAt: '2026-12-02' }, today), 'week');
  assert.equal(taskBucket({ status: 'new', dueAt: '2026-12-03' }, today), 'later');
  assert.equal(taskBucket({ status: 'new' }, today), 'nodate');
  assert.equal(taskBucket({ status: 'done', dueAt: '2026-11-01' }, today), 'closed');
  // מעבר חודש
  assert.equal(taskBucket({ status: 'new', dueAt: '2026-12-01' }, '2026-11-30'), 'tomorrow');
  const week = TASK_VIEWS.find((v) => v.key === 'week');
  assert.equal(week.test({ status: 'new', dueAt: '2026-11-25' }, today), true);
  assert.equal(week.test({ status: 'new', dueAt: '2026-11-24' }, today), false);
});

test('דירוג ספק: ממוצע מתעלם מערכים חסרים', () => {
  assert.equal(ratingAverage({ price: 4, quality: 5, speed: null }), 4.5);
  assert.equal(ratingAverage({}), null);
  assert.equal(ratingAverage({ price: 9 }), null);
});

test('גרסאות מפרט: צילום והשוואה', () => {
  const a = specSnapshot({ nameHe: 'משאף', colors: 'מנטה', id: 'x' });
  assert.equal(a.id, undefined);
  const b = specSnapshot({ nameHe: 'משאף', colors: 'לבנדר' });
  assert.deepEqual(specDiff(a, b), ['colors']);
  assert.equal(nextVersionNo([]), 1);
  assert.equal(nextVersionNo([{ versionNo: 1 }, { versionNo: 3 }]), 4);
});
