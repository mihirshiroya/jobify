const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { chmodSync } = require('node:fs');
const { parse } = require('../resumes/parse');
const router = require('express').Router();

// Use the application database so deleting an application unlinks, but never
// silently deletes, the user's related documents and contacts.
const filename = process.env.APPLICATIONS_DB || path.join(__dirname, '../applications.sqlite');
const { db } = require('../applications');
if (filename !== ':memory:') chmodSync(filename, 0o600);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS organizer_items (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL,
    applicationId TEXT REFERENCES records(id) ON DELETE SET NULL,
    details TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS organizer_owner ON organizer_items(owner);
  CREATE TABLE IF NOT EXISTS organizer_files (
    item TEXT NOT NULL REFERENCES organizer_items(id) ON DELETE CASCADE,
    version INTEGER NOT NULL, format TEXT NOT NULL, createdAt TEXT NOT NULL,
    preview TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(item,version)
  );
  CREATE TABLE IF NOT EXISTS interactions (
    id INTEGER PRIMARY KEY, item TEXT NOT NULL REFERENCES organizer_items(id) ON DELETE CASCADE,
    happened TEXT NOT NULL, activity TEXT NOT NULL, notes TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS interaction_item ON interactions(item,happened);
`);

const categories = ['Cover letter','Certificate','Transcript','Work sample','Offer letter','Resume','Other'];
const activities = ['Recruiter contact','Follow-up sent','Interview scheduled','Feedback received','Offer discussion'];
const load = db.prepare('SELECT * FROM organizer_items WHERE owner=? AND id=?');
const files = db.prepare('SELECT version,format,createdAt FROM organizer_files WHERE item=? ORDER BY version DESC');
const history = db.prepare('SELECT id,happened,activity,notes FROM interactions WHERE item=? ORDER BY happened DESC,id DESC');
function present({id, kind, applicationId, details}) {
  return { id, kind, applicationId, ...JSON.parse(details), ...(kind === 'contact'
    ? { history: history.all(id) }
    : { versions: files.all(id) }) };
}
function invalid(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function text(value = '', max = 300) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) invalid('Invalid text field');
  return value.trim();
}
function owned(req, kind) {
  const item = load.get(req.user.id, req.params.id);
  if (!item || (kind && item.kind !== kind)) invalid('Item not found', 404);
  return item;
}
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!req.user?.id) return res.sendStatus(401);
  next();
});
router.get('/', (req,res) => {
  const items = db.prepare('SELECT * FROM organizer_items WHERE owner=? ORDER BY rowid DESC').all(req.user.id);
  res.json({ items: items.map(present), categories, activities });
});

async function document(data) {
  if (typeof data !== 'string' || data.length > 6990508) invalid('Attach a PDF or DOCX up to 5 MB');
  const bytes = Buffer.from(data,'base64');
  if (bytes.length > 5242880) invalid('File exceeds 5 MB',413);
  try {
    const parsed = await parse(bytes);
    return { bytes, format: parsed.format, preview: parsed.text };
  } catch (error) {
    if (error.code === 'ENOENT') invalid('Document parser unavailable',503);
    invalid('Could not open this PDF or DOCX',422);
  }
}
function insertVersion(id, file) {
  db.prepare(`INSERT INTO organizer_files
    SELECT ?,COALESCE(MAX(version),0)+1,?,?,?,? FROM organizer_files WHERE item=?`)
    .run(id, file.format, new Date().toISOString(), file.preview, file.bytes, id);
}
async function save(req,res) {
  const owner = req.user.id;
  const body = req.body || {};
  const old = req.params.id && owned(req);
  const id = old?.id || randomUUID();
  const kind = old?.kind || body.kind;
  const details = { name: text(body.name) };
  if (!details.name) invalid('Enter a name');
  let file;
  if (kind === 'contact') {
    for (const key of ['company','designation','email','phone','linkedin','notes']) {
      details[key] = text(body[key], key === 'notes' ? 5000 : 300);
    }
    if (details.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) invalid('Invalid email');
    if (details.linkedin && !/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(details.linkedin))
      invalid('Enter an HTTPS LinkedIn profile URL');
  } else if (kind === 'document') {
    if (!categories.includes(body.category)) invalid('Choose a document category');
    details.category = body.category;
    if (!old) file = await document(body.data);
  } else invalid('Unsupported item type');

  const application = text(body.applicationId ?? '') || null;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (application && !db.prepare('SELECT 1 FROM records WHERE owner=? AND id=?').get(owner, application))
      invalid('Application not found',404);
    if (old) {
      db.prepare('UPDATE organizer_items SET applicationId=?,details=? WHERE id=? AND owner=?')
        .run(application,JSON.stringify(details),id,owner);
    } else {
      db.prepare('INSERT INTO organizer_items VALUES (?,?,?,?,?)')
        .run(id,owner,kind,application,JSON.stringify(details));
      if (file) insertVersion(id,file);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  res.status(old ? 200 : 201).json(present(load.get(owner,id)));
}
router.post('/',save);
router.put('/:id',save);
router.delete('/:id',(req,res) => {
  db.prepare('DELETE FROM organizer_items WHERE owner=? AND id=?').run(req.user.id,owned(req).id);
  res.sendStatus(204);
});
router.post('/:id/history',(req,res) => {
  const { id } = owned(req,'contact');
  const { happened, activity, notes } = req.body || {};
  if (!activities.includes(activity)) invalid('Choose an activity');
  if (typeof happened !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(happened)
    || !Number.isFinite(Date.parse(happened)) || new Date(happened).toISOString().slice(0,10) !== happened)
    invalid('Choose a valid date');
  db.prepare('INSERT INTO interactions VALUES (NULL,?,?,?,?)').run(id,happened,activity,text(notes,5000));
  res.status(201).json(history.all(id));
});
router.post('/:id/versions',async (req,res) => {
  const { id } = owned(req,'document');
  const file = await document(req.body?.data);
  owned(req,'document');
  insertVersion(id,file);
  res.status(201).json(files.all(id));
});
router.get('/:id/versions/:version',(req,res) => {
  const { id } = owned(req,'document');
  const file = db.prepare('SELECT preview,bytes,format FROM organizer_files WHERE item=? AND version=?')
    .get(id,req.params.version);
  if (!file) invalid('Version not found',404);
  if (req.query.preview === '1') return res.json({ text:file.preview });
  res.attachment('document.' + file.format).send(Buffer.from(file.bytes));
});
module.exports = router;
