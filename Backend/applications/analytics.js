const day = 86400000;
const mean = (values) =>
  values.length
    ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1))
    : null;
function summarize(records, events, now = Date.now()) {
  const histories = new Map();
  for (const event of events) {
    if (!histories.has(event.recordId)) histories.set(event.recordId, []);
    histories.get(event.recordId).push(event);
  }
  const durations = new Map(),
    responses = [];
  const summary = {
    saved: 0,
    applied: 0,
    active: 0,
    screened: 0,
    interviews: 0,
    offers: 0,
    rejections: 0,
  };
  const groups = {
    company: new Map(),
    platform: new Map(),
    title: new Map(),
    resumeTitle: new Map(),
    month: new Map(),
    week: new Map(),
  };
  for (const record of records) {
    if (record.status === 'Saved') summary.saved++;
    const history = (histories.get(record.id) || []).filter(
      (e) => e.previousStatus !== e.newStatus,
    );
    history.forEach((event, i) => {
      const end = history[i + 1] ? Date.parse(history[i + 1].timestamp) : now;
      const values = durations.get(event.newStatus) || [];
      values.push(Math.max(0, end - Date.parse(event.timestamp)) / day);
      durations.set(event.newStatus, values);
    });
    if (!record.appliedAt) continue;
    summary.applied++;
    if (
      ![
        'Accepted',
        'Declined',
        'Rejected',
        'Withdrawn',
        'Closed',
        'Expired',
        'Saved',
      ].includes(record.status)
    )
      summary.active++;
    const submitted = Date.parse(record.appliedAt);
    const after = history.filter((e) => Date.parse(e.timestamp) >= submitted);
    const response = after.find((e) =>
      [
        'Acknowledged',
        'Screening',
        'Assessment',
        'Interview',
        'Final Decision',
        'Offer',
        'Rejected',
      ].includes(e.newStatus),
    );
    if (response)
      responses.push((Date.parse(response.timestamp) - submitted) / day);
    const reached = (stage) => after.some((e) => e.newStatus === stage);
    const interviewed = reached('Interview'),
      offered = reached('Offer') || reached('Accepted');
    if (reached('Screening')) summary.screened++;
    if (interviewed) summary.interviews++;
    if (offered) summary.offers++;
    if (reached('Rejected')) summary.rejections++;
    const week = new Date(submitted);
    week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7));
    const dimensions = {
      ...record,
      month: record.appliedAt.slice(0, 7),
      week: week.toISOString().slice(0, 10),
    };
    for (const [key, map] of Object.entries(groups)) {
      const name = dimensions[key] || 'Unspecified';
      const row = map.get(name) || {
        name,
        applied: 0,
        interviews: 0,
        offers: 0,
      };
      row.applied++;
      row.interviews += Number(interviewed);
      row.offers += Number(offered);
      map.set(name, row);
    }
  }
  return {
    summary,
    responseDays: mean(responses),
    stageDays: [...durations].map(([stage, values]) => ({
      stage,
      days: mean(values),
    })),
    groups: Object.fromEntries(
      Object.entries(groups).map(([key, map]) => [
        key,
        [...map.values()].sort((a, b) => b.applied - a.applied),
      ]),
    ),
  };
}
module.exports = summarize;
