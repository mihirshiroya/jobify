const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { recordPage, expireJobs, transaction } = require('./store');
const { sources, endpoint, payload, parsePage, limit } = require('./workday');
class Blocked extends Error {}
const targetQuery =
  'SELECT t.*,p.code,p.min_delay_seconds,p.blocked_until,c.name company_name FROM search_targets t JOIN platforms p ON p.id=t.platform_id JOIN companies c ON c.id=t.company_id AND p.code=\'workday\'';
function createWorker(db, { fetchPage = fetch, wait = sleep } = {}) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS workday_leases(target_id INTEGER PRIMARY KEY,owner TEXT,expires INTEGER); CREATE TABLE IF NOT EXISTS workday_cooldowns(target_id INTEGER PRIMARY KEY,until_ms INTEGER)',
  );
  const enabled = () => process.env.WORKDAY_COLLECTION_ENABLED !== 'false';
  function start(id) {
    const t = db.prepare(targetQuery + ' WHERE t.id=? AND t.is_active=1').get(id);
    if (!enabled() || !t || db.prepare('SELECT 1 FROM workday_cooldowns WHERE target_id=? AND until_ms>?').get(id,Date.now()))
      throw Object.assign(Error('Collection is paused, disabled, or cooling down'), {
        status: 409,
      });
    const source = sources[t.keywords];
    if (!source) throw Error('Unknown Workday feed');
    const owner = randomUUID();
    const run = transaction(db, () => {
      const lock = db
        .prepare(
          'INSERT INTO workday_leases VALUES(?,?,?) ON CONFLICT(target_id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE expires<?',
        )
        .run(id, owner, Date.now() + 180000, Date.now());
      if (!lock.changes)
        throw Object.assign(Error('A collection is already running'), { status: 409 });
      db.prepare(
        "UPDATE scrape_runs SET status='partial',outcome='error',error_message='Worker interrupted',finished_at=CURRENT_TIMESTAMP WHERE status='running' AND target_id=?",
      ).run(id);
      db.prepare('UPDATE search_targets SET last_run_at=CURRENT_TIMESTAMP WHERE id=?').run(id);
      return db
        .prepare('INSERT INTO scrape_runs(target_id,request_url) VALUES(?,?)')
        .run(id, endpoint(source)).lastInsertRowid;
    });
    const statuses = {};
    async function request(offset) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const lease = db.prepare('UPDATE workday_leases SET expires=? WHERE target_id=? AND owner=?')
          .run(Date.now() + 180000, id, owner);
        if (!lease.changes) throw Error('Collection lease expired');
        await wait((t.min_delay_seconds + Math.random()) * 1000 * 2 ** attempt);
        const response = await fetchPage(endpoint(source), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload(source, offset)),
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
        });
        statuses[response.status] = (statuses[response.status] || 0) + 1;
        if ([401, 403, 429].includes(response.status)) throw new Blocked('Workday HTTP ' + response.status);
        if (response.status >= 500 && attempt < 2) continue;
        if (!response.ok) throw Error('Workday HTTP ' + response.status);
        return response.json();
      }
    }
    async function collect() {
      const seenOffsets = new Set();
      let total;
      for (let offset = 0; ; offset += limit) {
        const data = await request(offset);
        const parsed = parsePage(source, data);
        if (!offset) {
          total = parsed.total;
          if (!Number.isSafeInteger(total) || total < 0) throw Error('Invalid Workday total');
          db.prepare('UPDATE scrape_runs SET reported_total_results=? WHERE id=?').run(total, run);
        }
        if (!parsed.count && offset < total) throw Error('Workday pagination ended before its reported total');
        // Filtered pages can be empty even when later pages contain recent jobs.
        const signature = JSON.stringify(data.jobPostings.map(job => job.externalPath));
        if (parsed.count && seenOffsets.has(signature)) throw Error('Workday repeated a page');
        seenOffsets.add(signature);
        recordPage(db, t, run, offset / limit, parsed.records, parsed.count);
        if (offset + parsed.count >= total || !parsed.count) break;
        if (parsed.count !== limit) throw Error('Incomplete Workday result page');
      }
      db.prepare("UPDATE scrape_runs SET status='success',outcome=CASE WHEN items_matched>0 THEN 'has_matches' ELSE 'no_company_openings' END,finished_at=CURRENT_TIMESTAMP WHERE id=?").run(run);
    }
    collect()
      .catch((err) => {
        if (err instanceof Blocked) db.prepare('INSERT OR REPLACE INTO workday_cooldowns VALUES(?,?)').run(id,Date.now()+3600000);
        db.prepare(
          "UPDATE scrape_runs SET status=CASE WHEN ? THEN 'blocked' WHEN pages_fetched>0 THEN 'partial' ELSE 'failed' END,outcome='error',error_message=?,finished_at=CURRENT_TIMESTAMP WHERE id=?",
        ).run(Number(err instanceof Blocked), err.message, run);
      })
      .finally(() => {
        db.prepare('UPDATE scrape_runs SET http_status_summary=? WHERE id=?').run(
          JSON.stringify(statuses),
          run,
        );
        db.prepare('DELETE FROM workday_leases WHERE owner=?').run(owner);
      });
    return run;
  }
  function tick() {
    expireJobs(db);
    if (!enabled()) return;
    const due = db
      .prepare(
        targetQuery +
          " WHERE is_active=1 AND blocked_until<=? AND (last_run_at IS NULL OR datetime(last_run_at,'+'||scrape_interval_minutes||' minutes')<=CURRENT_TIMESTAMP) ORDER BY last_run_at,t.id",
      )
      .all(Date.now());
    for (const t of due) {
      try {
        start(t.id);
      } catch (e) {
        if (e.status !== 409) console.error(e);
      }
    }
  }
  function refreshAll() {
    return db.prepare(targetQuery + ' ORDER BY t.id').all().map((target) => {
      const company = target.company_name;
      if (!target.is_active || !enabled()) return { company, message: 'Collection paused' };
      try {
        return { company, runId: start(target.id) };
      } catch (error) {
        if (error.status !== 409) throw error;
        const ongoing = db.prepare(
          "SELECT r.id FROM scrape_runs r JOIN workday_leases l ON l.target_id=r.target_id WHERE r.target_id=? AND r.status='running' AND l.expires>? ORDER BY r.id DESC LIMIT 1",
        ).get(target.id, Date.now());
        return ongoing ? { company, runId: ongoing.id } : { company, message: 'Workday cooldown' };
      }
    });
  }
  return { start, tick, enabled, refreshAll };
}
module.exports = { createWorker, targetQuery };
