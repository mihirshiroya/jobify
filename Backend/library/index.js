const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const router = require('express').Router();
const db = new DatabaseSync(process.env.LIBRARY_DB || 'library.sqlite');
db.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS entries (
 owner TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(owner,id)
)`);
const fields = {
  skill: ['name', 'group', 'category', 'level', 'years'],
  answer: ['name', 'group', 'text', 'version'],
  profile: [
    'phone',
    'location',
    'linkedin',
    'github',
    'portfolio',
    'designation',
    'experience',
    'education',
    'employment',
    'notice',
    'salary',
    'roles',
    'skills',
    'industries',
    'companies',
    'locations',
    'mode',
    'type',
  ],
};
function validate(input) {
  if (
    !input ||
    typeof input.kind !== 'string' ||
    !Object.hasOwn(fields, input.kind)
  )
    return;
  const data = {};
  for (const key of fields[input.kind]) {
    const value = input[key] ?? '';
    if (
      typeof value !== 'string' ||
      value.length > (key === 'text' ? 8000 : 300)
    )
      return;
    data[key] = value.trim();
  }
  if (input.kind !== 'profile' && !data.name) return;
  if (input.kind === 'answer') {
    if (!data.text || typeof input.sensitive !== 'boolean') return;
    data.sensitive = input.sensitive;
  }
  if (data.years && !/^\d{1,2}(\.\d{1,2})?$/.test(data.years)) return;
  return JSON.stringify(data);
}
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.get('/', (req, res) => {
  const rows = db
    .prepare(
      'SELECT id,kind,payload,revision FROM entries WHERE owner=? ORDER BY rowid DESC',
    )
    .all(req.user.id);
  const { firstName, lastName, email } = req.user;
  res.json({
    user: { firstName, lastName, email },
    entries: rows.map(({ payload, ...row }) => ({
      ...row,
      ...JSON.parse(payload),
    })),
  });
});
router.post('/', (req, res) => {
  const payload = validate(req.body);
  if (!payload) return res.sendStatus(400);
  const { kind } = req.body;
  const id = kind === 'profile' ? 'profile' : randomUUID();
  const result = db
    .prepare(
      'INSERT OR IGNORE INTO entries(owner,id,kind,payload) VALUES(?,?,?,?)',
    )
    .run(req.user.id, id, kind, payload);
  if (!result.changes) return res.sendStatus(409);
  res.status(201).json({ id, revision: 1 });
});
router.put('/:id', (req, res) => {
  const payload = validate(req.body);
  if (!payload || !Number.isSafeInteger(req.body.revision))
    return res.sendStatus(400);
  const result = db
    .prepare(
      'UPDATE entries SET payload=?,revision=revision+1 WHERE owner=? AND id=? AND kind=? AND revision=?',
    )
    .run(payload, req.user.id, req.params.id, req.body.kind, req.body.revision);
  res.sendStatus(result.changes ? 204 : 409);
});
router.delete('/:id', (req, res) => {
  const result = db
    .prepare('DELETE FROM entries WHERE owner=? AND id=? AND revision=?')
    .run(req.user.id, req.params.id, Number(req.query.revision));
  res.sendStatus(result.changes ? 204 : 409);
});
module.exports = router;
