const test = require('node:test');
const assert = require('node:assert/strict');
const summarize = require('./analytics');
test('counts each application once even with repeated interview stages and notes', () => {
  const at = (d) => '2026-01-0' + d + 'T00:00:00Z';
  const rows = [
    {
      id: '1',
      status: 'Offer',
      appliedAt: at(1),
      company: 'A',
      resumeTitle: 'Dev v1',
    },
    { id: '2', status: 'Saved' },
  ];
  const events = [
    'Applied',
    'Interview',
    'Interview',
    'Assessment',
    'Interview',
    'Offer',
  ].map((newStatus, i, arr) => ({
    recordId: '1',
    newStatus,
    previousStatus: arr[i - 1],
    timestamp: at(i + 1),
  }));
  const result = summarize(rows, events, Date.parse(at(7)));
  assert.deepEqual(result.summary, {
    applied: 1,
    saved: 1,
    active: 1,
    screened: 0,
    interviews: 1,
    offers: 1,
    rejections: 0,
  });
  assert.equal(result.responseDays, 1);
  assert.equal(result.stageDays.find((s) => s.stage === 'Interview').days, 1.5);
  assert.equal(result.groups.week[0].name, '2025-12-29');
  assert.equal(result.groups.resumeTitle[0].offers, 1);
});
