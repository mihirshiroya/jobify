const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const router = require('express').Router();

const db = new DatabaseSync(process.env.APPLICATIONS_DB || path.join(__dirname, '../applications.sqlite'));
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, details TEXT NOT NULL, updated TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS records_by_owner ON records(owner,updated);
  CREATE TABLE IF NOT EXISTS saved_jobs (
    id TEXT PRIMARY KEY REFERENCES records ON DELETE CASCADE,
    owner TEXT NOT NULL, url TEXT, UNIQUE(owner,url)
  );
  CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY REFERENCES records ON DELETE CASCADE,
    status TEXT NOT NULL, appliedAt TEXT, resumeVersionId TEXT
  );
  CREATE TABLE IF NOT EXISTS events (
    sequence INTEGER PRIMARY KEY, recordId TEXT REFERENCES records ON DELETE CASCADE,
    actor TEXT NOT NULL, source TEXT NOT NULL, eventType TEXT NOT NULL,
    previousStatus TEXT, newStatus TEXT, notes TEXT, timestamp TEXT NOT NULL, resumeVersionId TEXT
  );
  CREATE INDEX IF NOT EXISTS events_by_record ON events(recordId, sequence);
`);

const stages = new Set(['Saved','Preparing','Applied','Acknowledged','Screening','Assessment',
  'Interview','Final Decision','Offer','Accepted','Declined','Rejected','Withdrawn','Closed',
  'No Response','Expired','On Hold']);
const textFields = ['title','company','url','platform','description','collection','priority',
  'notes','tags','salary','recruiter','followUp','coverLetter','location'];
const one = db.prepare('SELECT details FROM records WHERE id=? AND owner=?');
const unpack = row => row && JSON.parse(row.details);
const timeline = db.prepare('SELECT * FROM events WHERE recordId=? ORDER BY sequence DESC');

router.isVersionInUse = (owner, version) => !!db.prepare(
  'SELECT 1 FROM events WHERE actor=? AND resumeVersionId=? LIMIT 1').get(owner,version);

router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
router.get('/analytics', (req,res)=>{
  const records=db.prepare('SELECT details FROM records WHERE owner=?').all(req.user.id).map(unpack);
  const events=db.prepare('SELECT recordId,previousStatus,newStatus,timestamp FROM events JOIN records ON records.id=recordId WHERE owner=? ORDER BY sequence').all(req.user.id);
  res.json(require('./analytics')(records,events));
});
router.get('/', (req,res) => {
  res.json(db.prepare('SELECT details FROM records WHERE owner=? ORDER BY updated DESC')
    .all(req.user.id).map(unpack));
});
router.param('id', (req,res,next,id) => {
  req.record = unpack(one.get(id,req.user.id));
  if (!req.record) return res.status(404).json({ message:'Record not found' });
  next();
});
router.get('/:id', (req,res) => res.json(req.record));
router.get('/:id/timeline', (req,res) => res.json(timeline.all(req.record.id)));
router.delete('/:id', (req,res) => {
  db.prepare('DELETE FROM records WHERE id=? AND owner=?').run(req.record.id,req.user.id);
  res.sendStatus(204);
});

function save(req,res) {
  const owner = req.user.id;
  const old = req.record;
  const input = req.body || {};
  const now = new Date().toISOString();
  const record = old ? {...old} : {id: randomUUID(), createdAt: now, appliedAt: null};
  const invalid = message => res.status(400).json({message});
  const noteOnly = req.route.path === '/:id/events';
  const body = noteOnly ? {} : input;
  for (const field of textFields) {
    if (!Object.hasOwn(body,field)) continue;
    const value = body[field];
    const limit = field === 'description' ? 200000 : ['notes','coverLetter'].includes(field) ? 20000 : 2048;
    if (typeof value !== 'string' || value.length > limit) return invalid('Invalid ' + field);
    record[field] = value.trim();
  }
  if (!record.title || !record.company) return invalid('Enter a title and company.');
  if (record.url && (!URL.canParse(record.url) || !/^https?:\/\//i.test(record.url))) {
    return invalid('Use an HTTP or HTTPS job link.');
  }
  const status = body.status ?? old?.status ?? 'Preparing';
  if (!stages.has(status)) return invalid('Choose a valid stage.');
  record.status = status;
  if (Object.hasOwn(body,'resumeVersionId')) {
    const version = body.resumeVersionId || null;
    if (old?.appliedAt && version !== old.resumeVersionId) return invalid('Submitted resumes cannot change.');
    if (version !== record.resumeVersionId) {
      if (version && typeof version !== 'string') return invalid('Invalid resume version.');
      const resume = version && require('../resumes').getVersion(owner,version);
      if (version && !resume) return invalid('Resume version not found.');
      record.resumeVersionId = version;
      record.resumeTitle = resume ? resume.title + ' · v' + resume.version : null;
    }
  }
  if (status === 'Applied' && !record.appliedAt) {
    if (!record.resumeVersionId) return invalid('Select the resume version submitted.');
    record.appliedAt = now;
  }
  const note = input.eventNote ?? (noteOnly ? input.notes : '') ?? '';
  if (typeof note !== 'string' || note.length > 10000 || (noteOnly && !note.trim())) return invalid('Invalid timeline note.');
  const event = noteOnly ? 'Note' : !old ? 'Created' : old.status !== status ? 'Stage changed'
    : old.resumeVersionId !== record.resumeVersionId ? 'Resume changed' : 'Details updated';
  const source = input.source === 'extension' ? 'extension' : 'web';

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`INSERT INTO records VALUES (?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET details=excluded.details,updated=excluded.updated`)
      .run(record.id,owner,JSON.stringify(record),now);
    if (status === 'Saved') {
      db.prepare('DELETE FROM applications WHERE id=?').run(record.id);
      db.prepare('INSERT INTO saved_jobs(id,owner,url) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url')
        .run(record.id,owner,record.url || null);
    } else {
      db.prepare('DELETE FROM saved_jobs WHERE id=?').run(record.id);
      db.prepare('INSERT OR REPLACE INTO applications VALUES (?,?,?,?)')
        .run(record.id,status,record.appliedAt,record.resumeVersionId || null);
    }
    db.prepare('INSERT INTO events VALUES (NULL,?,?,?,?,?,?,?,?,?)')
      .run(record.id,owner,source,event,old?.status || null,status,note.trim(),now,record.resumeVersionId || null);
    db.exec('COMMIT');
    res.status(old ? 200 : 201).json(record);
  } catch (error) {
    db.exec('ROLLBACK');
    if (error.errcode === 2067) return res.status(409).json({message:'This job is already saved.'});
    throw error;
  }
}

router.post('/',save);
router.put('/:id',save);
router.post('/:id/status',save);
router.post('/:id/events',save);
router.db = db;
module.exports = router;
