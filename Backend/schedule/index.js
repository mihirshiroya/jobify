const { randomUUID } = require('node:crypto');
const { db } = require('../applications');
const router = require('express').Router();

db.exec(`
 CREATE TABLE IF NOT EXISTS schedule (
   id TEXT PRIMARY KEY, recordId TEXT NOT NULL REFERENCES records ON DELETE CASCADE,
   scheduledAt TEXT NOT NULL, details TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS schedule_by_record ON schedule(recordId,scheduledAt);
`);

const select =
  'SELECT s.details FROM schedule s JOIN records r ON r.id=s.recordId WHERE r.owner=?';
const insert = db.prepare('INSERT INTO schedule VALUES(?,?,?,?)');
const update = db.prepare(
  'UPDATE schedule SET recordId=?, scheduledAt=?, details=? WHERE id=?',
);
const fields = [
  'title',
  'type',
  'notes',
  'meetingLink',
  'interviewer',
  'questions',
  'result',
  'priority',
  'feedback',
];
const statuses = {
  interview: ['Scheduled', 'Rescheduled', 'Completed', 'Cancelled'],
  task: ['Open', 'Completed', 'Cancelled'],
};

router.get('/', (req, res) => {
  const rows = db.prepare(select + ' ORDER BY s.scheduledAt').all(req.user.id);
  res.json(rows.map((row) => JSON.parse(row.details)));
});
router.param('id', (req, res, next, id) => {
  const row = db.prepare(select + ' AND s.id=?').get(req.user.id, id);
  if (!row)
    return res.status(404).json({ message: 'Schedule item not found.' });
  req.item = JSON.parse(row.details);
  next();
});
router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM schedule WHERE id=?').run(req.item.id);
  res.sendStatus(204);
});

function save(req, res) {
  const old = req.item;
  const body = req.body || {};
  const invalid = (message) => res.status(400).json({ message });
  const kind = old?.kind || body.kind;
  if (!['task', 'interview'].includes(kind))
    return invalid('Choose task or interview.');
  const data = { ...old, kind, id: old?.id || randomUUID() };
  const recordId = body.applicationId ?? old?.applicationId;
  if (
    typeof recordId !== 'string' ||
    !db
      .prepare('SELECT 1 FROM records WHERE owner=? AND id=?')
      .get(req.user.id, recordId)
  ) {
    return invalid('Choose a job from your board.');
  }
  data.applicationId = recordId;
  for (const field of fields) {
    const value = body[field] ?? old?.[field] ?? '';
    if (typeof value !== 'string' || value.length > 10000)
      return invalid('Invalid ' + field);
    data[field] = value.trim();
  }
  if (!data.title || data.title.length > 200)
    return invalid('Enter a short title.');
  if (
    data.meetingLink &&
    (!URL.canParse(data.meetingLink) || !/^https?:\/\//i.test(data.meetingLink))
  )
    return invalid('Invalid meeting link.');
  const instant = body.scheduledAt ?? old?.scheduledAt;
  if (
    typeof instant !== 'string' ||
    !instant.endsWith('Z') ||
    !Number.isFinite(Date.parse(instant))
  )
    return invalid('Provide a UTC date and time.');
  data.scheduledAt = new Date(instant).toISOString();
  data.timeZone = body.timeZone ?? old?.timeZone ?? 'UTC';
  if (typeof data.timeZone !== 'string') return invalid('Invalid time zone.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: data.timeZone });
  } catch {
    return invalid('Unknown time zone.');
  }
  data.status = body.status ?? old?.status ?? statuses[kind][0];
  if (!statuses[kind].includes(data.status)) return invalid('Invalid status.');
  data.reminder = body.reminder ?? old?.reminder ?? 60;
  data.duration = body.duration ?? old?.duration ?? 60;
  data.repeat = body.repeat ?? old?.repeat ?? 0;
  if (
    ![0, 15, 60, 1440, -1].includes(data.reminder) ||
    !Number.isInteger(data.duration) ||
    data.duration < 1 ||
    data.duration > 1440 ||
    ![0, 1, 7].includes(data.repeat) ||
    (kind === 'interview' && data.repeat)
  )
    return invalid('Invalid schedule options.');
  const completed = data.status === 'Completed';
  data.completedAt = completed
    ? old?.completedAt || new Date().toISOString()
    : null;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (completed && data.repeat && !data.nextId) {
      const next = {
        ...data,
        id: randomUUID(),
        status: 'Open',
        completedAt: null,
        scheduledAt: new Date(
          Date.parse(data.scheduledAt) + data.repeat * 86400000,
        ).toISOString(),
      };
      insert.run(next.id, recordId, next.scheduledAt, JSON.stringify(next));
      data.nextId = next.id;
    }
    if (old)
      update.run(recordId, data.scheduledAt, JSON.stringify(data), data.id);
    else insert.run(data.id, recordId, data.scheduledAt, JSON.stringify(data));
    const event = old ? 'Updated ' : 'Scheduled ';
    db.prepare(
      'INSERT INTO events(recordId,actor,source,eventType,notes,timestamp) VALUES(?,?,?,?,?,?)',
    ).run(
      recordId,
      req.user.id,
      'web',
      event + kind,
      data.title + ' · ' + data.status + ' · ' + data.scheduledAt,
      new Date().toISOString(),
    );
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  res.status(old ? 200 : 201).json(data);
}
router.post('/', save);
router.put('/:id', save);
module.exports = router;
