const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { open, normalize, transaction, match, event } = require('../tracker/store');
const { createWorker, targetQuery } = require('../tracker/worker');
const db = open();
const worker = createWorker(db);
const router = express.Router();
const admin = [authenticate, authorize('ADMIN')];
router.get('/feed', (req, res) => {
  const term = String(req.query.q || '')
    .trim()
    .slice(0, 160);
  const company = Number(req.query.company) || 0;
  const page = Math.max(0, Math.floor(Number(req.query.page) || 0));
  const where =
    " WHERE (?=0 OR company_id=?) AND instr(lower(title||char(32)||company_name||char(32)||coalesce(location_raw,'')),lower(?))>0";
  const args = [company, company, term];
  const jobs = db
    .prepare(
      'SELECT id,title,company_name,url,location_raw,posted_date,first_seen_at,platform,badge,detail_json FROM v_active_matched_jobs' +
        where +
        ' ORDER BY first_seen_at DESC,id DESC LIMIT 20 OFFSET ?',
    )
    .all(...args, page * 20);
  res.json({
    jobs,
    total: db.prepare('SELECT count(*) n FROM v_active_matched_jobs' + where).get(...args).n,
    companies: db
      .prepare(
        'SELECT DISTINCT c.id,c.name FROM companies c JOIN search_targets t ON t.company_id=c.id JOIN platforms p ON p.id=t.platform_id WHERE t.is_active=1 AND p.code=\'workday\' ORDER BY c.name',
      )
      .all(),
    lastRun: db.prepare("SELECT max(finished_at) at FROM scrape_runs WHERE status='success' AND target_id IN (SELECT t.id FROM search_targets t JOIN platforms p ON p.id=t.platform_id WHERE p.code='workday')").get()
      .at,
  });
});
router.get('/events', authenticate, (req, res) =>
  res.json(
    db
      .prepare(
        'SELECT event_type,title,company_name,created_at,changed_fields,url FROM v_pending_events ORDER BY id DESC LIMIT 100',
      )
      .all(),
  ),
);
router.get('/operations', ...admin, (req, res) =>
  res.json({
    enabled: worker.enabled(),
    targets: db.prepare(targetQuery + ' ORDER BY c.name').all(),
    runs: db
      .prepare(
        'SELECT r.*,c.name company_name FROM scrape_runs r JOIN search_targets t ON t.id=r.target_id JOIN companies c ON c.id=t.company_id JOIN platforms p ON p.id=t.platform_id WHERE p.code=\'workday\' ORDER BY r.id DESC LIMIT 50',
      )
      .all(),
    review: db
      .prepare(
        "SELECT DISTINCT j.id,j.listed_company_name,j.title,t.company_id,c.name company_name FROM jobs j JOIN job_sightings s ON s.job_id=j.id JOIN scrape_runs r ON r.id=s.run_id JOIN search_targets t ON t.id=r.target_id JOIN companies c ON c.id=t.company_id WHERE j.platform_id=(SELECT id FROM platforms WHERE code='workday') AND j.match_status='uncertain' LIMIT 100",
      )
      .all(),
  }),
);
router.post('/refresh', ...admin, (req, res) => res.status(202).json(worker.refreshAll()));
router.get('/refresh/status', ...admin, (req, res) => {
  const ids = String(req.query.ids || '').split(',');
  if (ids.length > 2 || ids.some(id => !/^\d+$/.test(id))) return res.sendStatus(400);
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
    .prepare("UPDATE search_targets SET is_active=? WHERE id=? AND platform_id=(SELECT id FROM platforms WHERE code='workday')")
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
