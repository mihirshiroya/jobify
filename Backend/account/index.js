const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const { randomInt } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { db: apps } = require('../applications');
const { db: resumes } = require('../resumes');
const { db: library } = require('../library');
require('../schedule');
require('../organizer');
library.exec('PRAGMA secure_delete=ON');

function exportData(user) {
  const owner = user.id;
  const read = (db, sql) => db.prepare(sql).all(owner).map(row => {
    if (row.bytes) {
      row.base64 = Buffer.from(row.bytes).toString('base64');
      delete row.bytes;
    }
    for (const field of ['payload', 'details', 'fields'])
      if (row[field]) row[field] = JSON.parse(row[field]);
    return row;
  });
  return {
    exportedAt: new Date().toISOString(),
    profile: user,
    library: read(library, 'SELECT * FROM entries WHERE owner=?'),
    applications: read(apps, 'SELECT * FROM records WHERE owner=?'),
    timeline: read(apps, 'SELECT * FROM events WHERE recordId IN (SELECT id FROM records WHERE owner=?)'),
    schedule: read(apps, 'SELECT * FROM schedule WHERE recordId IN (SELECT id FROM records WHERE owner=?)'),
    organizer: read(apps, 'SELECT * FROM organizer_items WHERE owner=?'),
    interactions: read(apps, 'SELECT * FROM interactions WHERE item IN (SELECT id FROM organizer_items WHERE owner=?)'),
    documents: read(apps, 'SELECT * FROM organizer_files WHERE item IN (SELECT id FROM organizer_items WHERE owner=?)'),
    resumes: read(resumes, 'SELECT * FROM resumes JOIN versions USING(id) WHERE owner=?'),
    resumeFiles: read(resumes, 'SELECT * FROM documents WHERE fileId IN (SELECT fileId FROM versions JOIN resumes USING(id) WHERE owner=?)'),
  };
}

// Never yield between beginning and committing the synchronous local transactions.
function clearData(owner) {
  const databases = [apps, resumes, library];
  try {
    for (const db of databases) db.exec('BEGIN IMMEDIATE');
    apps.prepare('DELETE FROM organizer_items WHERE owner=?').run(owner);
    apps.prepare('DELETE FROM records WHERE owner=?').run(owner);
    library.prepare('DELETE FROM entries WHERE owner=?').run(owner);
    const files = resumes.prepare('SELECT DISTINCT fileId FROM versions JOIN resumes USING(id) WHERE owner=?').all(owner);
    resumes.prepare('DELETE FROM resumes WHERE owner=?').run(owner);
    const remove = resumes.prepare('DELETE FROM documents WHERE fileId=? AND NOT EXISTS (SELECT 1 FROM versions WHERE fileId=?)');
    for (const { fileId } of files) remove.run(fileId, fileId);
    for (const db of databases) db.exec('COMMIT');
  } catch (error) {
    for (const db of databases) if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

const router = Router();
const codes = new Map();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.use(rateLimit({ windowMs: 600000, limit: 10, keyGenerator: req => req.user.id }));
const lookup = req => require('../config/database').user.findUnique({
  where: { id: req.user.id }, select: { password: true, email: true, isEmailVerified: true },
});
router.get('/', async (req, res) => res.json({ password: !!(await lookup(req))?.password }));
router.post('/code', async (req, res) => {
  const user = await lookup(req);
  if (!user?.isEmailVerified || user.password) return res.sendStatus(403);
  const code = randomInt(10000000, 100000000).toString();
  await require('../services/emailService').sendEmail(user.email, 'Jobify account data verification',
    '<p>Your code for account export or permanent deletion is <strong>' + code + '</strong>. It expires in five minutes. Never share this code.</p>');
  const id = req.user.id;
  codes.set(id, { code, email: user.email, expires: Date.now() + 300000 });
  setTimeout(() => { if (codes.get(id)?.code === code) codes.delete(id); }, 300000).unref();
  res.sendStatus(204);
});

async function verify(req, res, next) {
  const verification = req.body?.verification;
  if (!req.is('application/json') || typeof verification !== 'string' || !verification) return res.sendStatus(400);
  const user = await lookup(req);
  if (!user) return res.sendStatus(403);
  if (user.password) {
    if (!await bcrypt.compare(verification, user.password)) return res.sendStatus(403);
  } else {
    const challenge = codes.get(req.user.id);
    codes.delete(req.user.id);
    if (!challenge || user.email !== challenge.email || challenge.expires <= Date.now() ||
      challenge.code !== verification) return res.sendStatus(403);
  }
  next();
}
router.post('/export', verify, (req, res) => {
  res.attachment('jobify-export.json').json(exportData(req.user));
});
router.deleteAccount = async id => {
  const prisma = require('../config/database');
  await prisma.$transaction(async tx => {
    await tx.user.delete({ where: { id } });
    clearData(id);
  });
  require('../mail').dropConnections(id);
  codes.delete(id);
};
router.delete('/', verify, async (req, res) => {
  if (req.body.confirmation !== 'DELETE') return res.sendStatus(400);
  if (req.user.role === 'ADMIN') return res.status(403).json({ message: 'Transfer admin privileges before deleting your account.' });
  await router.deleteAccount(req.user.id);
  res.clearCookie('accessToken');
  res.clearCookie('refreshToken');
  res.sendStatus(204);
});
module.exports = router;
