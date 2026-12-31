const { Router } = require('express');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { parse } = require('./parse');

const router = Router();
const filename = process.env.RESUME_DB || path.join(__dirname, '../resumes.sqlite');
const db = new DatabaseSync(filename);
if (filename !== ':memory:') fs.chmodSync(filename, 0o600);
db.exec(`
  PRAGMA foreign_keys=ON;
  PRAGMA busy_timeout=5000;
  PRAGMA secure_delete=ON;
  CREATE TABLE IF NOT EXISTS resumes (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, isDefault INTEGER NOT NULL, active INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_default ON resumes(owner) WHERE isDefault=1;
  CREATE TABLE IF NOT EXISTS documents (
    fileId TEXT PRIMARY KEY, format TEXT NOT NULL, bytes BLOB NOT NULL, preview TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS versions (
    versionId TEXT PRIMARY KEY, id TEXT REFERENCES resumes ON DELETE CASCADE, version INTEGER NOT NULL,
    fileId TEXT REFERENCES documents, title TEXT NOT NULL, targetRole TEXT NOT NULL, tags TEXT NOT NULL,
    notes TEXT NOT NULL, fields TEXT NOT NULL, createdAt TEXT NOT NULL, UNIQUE(id,version)
  );
`);

function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const select = `SELECT id, versionId, version, createdAt, isDefault, active, title, targetRole,
  tags, notes, fields, format FROM resumes JOIN versions v USING(id) JOIN documents USING(fileId)
  WHERE owner=?`;
const latest = 'AND version=(SELECT MAX(version) FROM versions WHERE id=v.id)';
function present(row) {
  if (!row) return undefined;
  const fields = JSON.parse(row.fields);
  return { ...row, isDefault: !!row.isDefault, active: !!row.active, skills: fields.skills, fields };
}
const current = (owner, id) => present(db.prepare(select + ' AND id=? ' + latest).get(owner, id));
router.getVersion = (owner, versionId) => present(db.prepare(select + ' AND versionId=?').get(owner, versionId));

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!req.user?.id) return res.sendStatus(401);
  next();
});
router.get('/', (req, res) => {
  const rows = db.prepare(select + ' ' + latest + ' ORDER BY isDefault DESC, createdAt DESC').all(req.user.id);
  res.json(rows.map(row => {
    const { fields, ...summary } = present(row);
    return summary;
  }));
});
router.get('/versions/:versionId/file', (req, res) => {
  const file = db.prepare(`SELECT bytes,format FROM versions JOIN resumes USING(id)
    JOIN documents USING(fileId) WHERE owner=? AND versionId=?`).get(req.user.id, req.params.versionId);
  if (!file) return res.sendStatus(404);
  res.attachment('resume.' + file.format).send(Buffer.from(file.bytes));
});
router.param('id', (req, res, next, id) => {
  req.resumeRecord = current(req.user.id, id);
  if (!req.resumeRecord) return res.sendStatus(404);
  next();
});
router.get('/:id', (req, res) => {
  const { preview } = db.prepare('SELECT preview FROM versions JOIN documents USING(fileId) WHERE versionId=?')
    .get(req.resumeRecord.versionId);
  res.json({ ...req.resumeRecord, preview });
});
router.get('/:id/versions', (req, res) => {
  res.json(db.prepare(select + ' AND id=? ORDER BY version DESC').all(req.user.id, req.params.id).map(present));
});

function invalid(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function clean(value, limit) {
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) invalid('Invalid resume fields');
  return value.trim();
}

function save(req, upload, duplicate = false) {
  const owner = req.user.id;
  const previous = req.resumeRecord;
  const body = duplicate ? {} : req.body;
  const id = duplicate || !previous ? randomUUID() : previous.id;
  const title = clean(body.title ?? previous?.title ?? '', 180);
  if (!title) invalid('Give your resume a title');
  const fields = upload?.fields || { ...previous.fields };
  if (!upload && body.fields) {
    for (const key of Object.keys(fields)) {
      if (Object.hasOwn(body.fields, key)) fields[key] = clean(body.fields[key], 100000);
    }
  }
  return transaction(() => {
    if (previous && current(owner, previous.id)?.versionId !== previous.versionId)
      invalid('Resume changed. Reload before trying again.', 409);
    let fileId;
    if (upload) {
      fileId = randomUUID();
      db.prepare('INSERT INTO documents VALUES (?,?,?,?)').run(fileId, upload.format, upload.bytes, upload.text);
    } else {
      fileId = db.prepare('SELECT fileId FROM versions WHERE versionId=?').get(previous.versionId).fileId;
    }
    const fresh = !previous || duplicate;
    const active = body.active ?? (fresh || previous.active);
    const isDefault = active && (body.isDefault ?? (!fresh && previous.isDefault));
    if (typeof active !== 'boolean' || typeof isDefault !== 'boolean') invalid('Invalid status');
    if (isDefault) db.prepare('UPDATE resumes SET isDefault=0 WHERE owner=?').run(owner);
    if (fresh) db.prepare('INSERT INTO resumes VALUES (?,?,?,?)').run(id, owner, +isDefault, +active);
    else db.prepare('UPDATE resumes SET isDefault=?, active=? WHERE id=?').run(+isDefault, +active, id);
    db.prepare('INSERT INTO versions VALUES (?,?,?,?,?,?,?,?,?,?)').run(
      randomUUID(), id, fresh ? 1 : previous.version + 1, fileId,
      duplicate ? title.slice(0, 173) + ' (copy)' : title,
      clean(body.targetRole ?? previous?.targetRole ?? '', 180),
      clean(body.tags ?? previous?.tags ?? '', 500),
      clean(body.notes ?? previous?.notes ?? '', 5000),
      JSON.stringify(fields), new Date().toISOString()
    );
    return current(owner, id);
  });
}

async function upload(req, res) {
  const data = req.body?.data;
  if (typeof data !== 'string' || data.length > 6990508) invalid('Provide a PDF or DOCX up to 5 MB');
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > 5242880) invalid('File exceeds 5 MB', 413);
  let parsed;
  try {
    parsed = await parse(bytes);
  } catch (error) {
    if (error.code === 'ENOENT') invalid('Document parser unavailable', 503);
    invalid('Cannot read document. Use an unlocked PDF or DOCX.', 422);
  }
  res.status(201).json(save(req, { ...parsed, bytes }));
}
router.post('/', upload);
router.post('/:id/versions', upload);
router.post('/:id/duplicate', (req, res) => res.status(201).json(save(req, null, true)));
router.put('/:id', (req, res) => {
  if (req.body?.versionId !== req.resumeRecord.versionId) invalid('Refresh to edit the current version', 409);
  res.json(save(req));
});
router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const owner = req.user.id;
  const { isVersionInUse } = require('../applications');
  transaction(() => {
    const versions = db.prepare('SELECT versionId FROM versions WHERE id=?').all(id);
    if (versions.some(v => isVersionInUse(owner, v.versionId)))
      invalid('Linked to an application. Mark this resume inactive instead.', 409);
    db.prepare('DELETE FROM resumes WHERE owner=? AND id=?').run(owner, id);
    db.exec('DELETE FROM documents WHERE fileId NOT IN (SELECT fileId FROM versions)');
  });
  res.sendStatus(204);
});
router.db = db;
module.exports = router;
