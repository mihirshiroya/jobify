const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { open, normalize, transaction, match, event } = require('../tracker/store');
const { createWorker, targetQuery } = require('../tracker/worker');
const db = open();
const worker = createWorker(db);
const router = express.Router();
const controls = require('../tracker/controls')(db);
router.audit = controls.audit;
router.use(controls.audit);
const admin = [authenticate, authorize('ADMIN')];
const { feed, jobById } = require('../tracker/discovery');
const { addBoard } = require('../tracker/adapters');
router.get('/feed', (req, res) => res.json(feed(db, req.query)));
router.get('/jobs/:id', (req, res) => {
  const job = jobById(db, Number(req.params.id));
  if (!job) return res.sendStatus(404);
  res.json(job);
});
router.post('/targets', ...admin, (req, res) => {
  res.status(201).json({ id: addBoard(db, req.body) });
});
router.get('/events', authenticate, (req, res) =>
  res.json(
    db
      .prepare(
        'SELECT e.id,e.event_type,j.title,c.name company_name,e.created_at,e.changed_fields,j.url FROM job_events e JOIN jobs j ON j.id=e.job_id JOIN companies c ON c.id=j.company_id JOIN platforms p ON p.id=j.platform_id WHERE p.code IN (\'workday\',\'greenhouse\',\'lever\') ORDER BY e.id DESC LIMIT 100',
      )
      .all(),
  ),
);
router.patch('/platforms/:code', ...admin, (req,res)=>res.sendStatus(controls.update(req.params.code,req.body)));
router.get('/operations', ...admin, (req, res) =>
  res.json({
    enabled: worker.enabled(),
    settings: db.prepare('SELECT * FROM collection_settings ORDER BY code').all(),
    audit: db.prepare('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 50').all(),
    targets: db.prepare(targetQuery + ' ORDER BY c.name').all(),
    runs: db
      .prepare(
        'SELECT r.*,p.name platform,c.name company_name FROM scrape_runs r JOIN search_targets t ON t.id=r.target_id JOIN companies c ON c.id=t.company_id JOIN platforms p ON p.id=t.platform_id WHERE p.code IN (\'workday\',\'lever\',\'greenhouse\') ORDER BY r.id DESC LIMIT 50',
      )
      .all(),
    review: db
      .prepare(
        "SELECT DISTINCT j.id,j.listed_company_name,j.title,t.company_id,c.name company_name FROM jobs j JOIN job_sightings s ON s.job_id=j.id JOIN scrape_runs r ON r.id=s.run_id JOIN search_targets t ON t.id=r.target_id JOIN companies c ON c.id=t.company_id WHERE j.platform_id IN (SELECT id FROM platforms WHERE code IN ('workday','lever','greenhouse')) AND j.match_status='uncertain' LIMIT 100",
      )
      .all(),
  }),
);
router.post('/refresh', ...admin, (req, res) => res.status(202).json(worker.refreshAll()));
router.get('/refresh/status', ...admin, (req, res) => {
  const ids = String(req.query.ids || '').split(',');
  if (ids.length > 500 || ids.some(id => !/^\d+$/.test(id))) return res.sendStatus(400);
  const rows = db.prepare(
    "SELECT r.id,CASE WHEN r.status='running' AND NOT EXISTS (SELECT 1 FROM workday_leases l WHERE l.target_id=r.target_id AND l.expires>?) THEN 'interrupted' ELSE r.status END status,r.error_message,r.items_new FROM scrape_runs r WHERE r.id IN (" + ids.map(() => '?').join(',') + ')',
  ).all(Date.now(), ...ids.map(Number));
  res.json(rows);
});
router.post('/targets/:id/run', ...admin, (req, res) =>
  res.status(202).json({ id: worker.start(Number(req.params.id)) }),
);
router.patch('/targets/:id', ...admin, (req, res) => {
  if (typeof req.body.active !== 'boolean') return res.sendStatus(400);
  const result = db
    .prepare("UPDATE search_targets SET is_active=? WHERE id=? AND platform_id IN (SELECT id FROM platforms WHERE code IN ('workday','lever','greenhouse'))")
    .run(Number(req.body.active), Number(req.params.id));
  res.sendStatus(result.changes ? 204 : 404);
});
router.post(['/companies/:id/aliases', '/companies/:id/identities'], ...admin, (req, res) => {
  const company = Number(req.params.id),
    alias = normalize(String(req.body.alias || '').slice(0, 120));
  const identity = req.path.endsWith('/identities');
  const slug = String(req.body.slug || '')
    .trim()
    .toLowerCase()
    .slice(0, 160);
  const external = String(req.body.external_company_id || '')
    .trim()
    .slice(0, 160);
  const platform = db.prepare("SELECT id FROM platforms WHERE code='workday'").get().id;
  if (
    (identity
      ? (!slug && !external) || !db.prepare('SELECT id FROM platforms WHERE id=?').get(platform)
      : !alias) ||
    !db.prepare('SELECT id FROM companies WHERE id=?').get(company)
  )
    return res.sendStatus(400);
  transaction(db, () => {
    if (identity)
      db.prepare(
        'INSERT INTO company_platform_identities(company_id,platform_id,slug,external_company_id) VALUES(?,?,?,?)',
      ).run(company, platform, slug || null, external || null);
    else db.prepare('INSERT OR IGNORE INTO company_aliases VALUES(?,?)').run(company, alias);
    const rows = db
      .prepare(
        "SELECT DISTINCT j.*,t.id target_id FROM jobs j JOIN job_sightings s ON s.job_id=j.id JOIN scrape_runs r ON r.id=s.run_id JOIN search_targets t ON t.id=r.target_id WHERE j.match_status<>'matched' AND t.company_id=?",
      )
      .all(company);
    for (const r of rows) {
      const [status, method, score] = match(
        db,
        { company_id: company, platform_id: r.platform_id },
        r,
      );
      db.prepare(
        'UPDATE job_sightings SET match_status=?,match_method=?,match_score=? WHERE job_id=? AND run_id IN (SELECT id FROM scrape_runs WHERE target_id=?)',
      ).run(status, method, score, r.id, r.target_id);
      if (status === r.match_status) continue;
      const result = db
        .prepare(
          'UPDATE jobs SET match_status=?,match_method=?,match_score=?,company_id=?,matched_target_id=? WHERE id=? AND match_status=?',
        )
        .run(
          status,
          method,
          score,
          status === 'matched' ? company : null,
          status === 'matched' ? r.target_id : null,
          r.id,
          r.match_status,
        );
      if (result.changes)
        event(
          db,
          r.id,
          null,
          'match_changed',
          { match_status: r.match_status },
          { match_status: status },
        );
    }
  });
  res.sendStatus(204);
});
worker.tick();
setInterval(() => worker.tick(), 60000).unref();
module.exports = router;
