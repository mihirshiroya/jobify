const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { completeRun, recordPage, expireJobs, transaction } = require('./store');
const { registry } = require('./adapters');
class Blocked extends Error {}
const targetQuery =
  'SELECT t.*,settings.minutes interval_minutes,p.code,p.min_delay_seconds,p.blocked_until,c.name company_name FROM search_targets t JOIN platforms p ON p.id=t.platform_id JOIN collection_settings settings ON settings.code=p.code JOIN companies c ON c.id=t.company_id AND p.code IN (\'workday\',\'greenhouse\',\'lever\')';
function createWorker(db, { fetchPage = fetch, wait = sleep, collectionEnabled = process.env.SCRAPING_ENABLED === 'true' } = {}) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS workday_leases(target_id INTEGER PRIMARY KEY,owner TEXT,expires INTEGER); CREATE TABLE IF NOT EXISTS workday_cooldowns(target_id INTEGER PRIMARY KEY,until_ms INTEGER)',
  );
  const setting = db.prepare("SELECT enabled FROM collection_settings WHERE code=?");
  const enabled = (code) => collectionEnabled && (!code || !!setting.get(code)?.enabled) && (code !== 'workday' || process.env.WORKDAY_COLLECTION_ENABLED !== 'false');
  function start(id) {
    const t = db.prepare(targetQuery + ' WHERE t.id=? AND t.is_active=1').get(id);
    if (!t || !enabled(t.code) || db.prepare('SELECT 1 FROM workday_cooldowns WHERE target_id=? AND until_ms>?').get(id,Date.now()))
      throw Object.assign(Error('Collection is paused, disabled, or cooling down'), {
        status: 409,
      });
    const { source: resolveSource, endpoint, payload, parsePage, limit } = registry[t.code];
    const source = resolveSource(t);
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
        if (!enabled(t.code) || !db.prepare('SELECT 1 FROM search_targets WHERE id=? AND is_active=1').get(id))
          throw Error('Collection paused');
        const response = await fetchPage(endpoint(source, offset), {
          method: payload ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: payload ? JSON.stringify(payload(source, offset)) : undefined,
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
        });
        statuses[response.status] = (statuses[response.status] || 0) + 1;
        if ([401, 403, 429].includes(response.status)) throw new Blocked(t.code + ' HTTP ' + response.status);
        if (response.status >= 500 && attempt < 2) continue;
        if (!response.ok) throw Error(t.code + ' HTTP ' + response.status);
        return response.json();
      }
    }
    async function collect() {
      const seenIds = new Set();
      let total;
      for (let page = 0; page < t.max_pages; page++) {
        const offset = page * (limit || 0);
        const data = await request(offset);
        const parsed = parsePage(source, data);
        if (!offset && t.code !== 'lever') {
          total = parsed.total;
          if (!Number.isSafeInteger(total) || total < 0) throw Error('Invalid result total');
          db.prepare('UPDATE scrape_runs SET reported_total_results=? WHERE id=?').run(total, run);
        }
        for (const record of parsed.records) {
          if (seenIds.has(record.external_job_id)) throw Error('Repeated posting in collection');
          seenIds.add(record.external_job_id);
        }
        if (limit && parsed.count > limit) throw Error('Page exceeds limit');
        recordPage(db, t, run, page, parsed.records, parsed.count);
        if (total === undefined ? parsed.count < limit : offset + parsed.count === total) {
          completeRun(db, t, run);
          return;
        }
        if (!limit || parsed.count !== limit || offset + parsed.count > total)
          throw Error('Incomplete result page');
      }
      throw Error('Collection exceeded page limit');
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
          " WHERE is_active=1 AND blocked_until<=? AND (last_run_at IS NULL OR datetime(last_run_at,'+'||settings.minutes||' minutes')<=CURRENT_TIMESTAMP) ORDER BY last_run_at,t.id",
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
      if (!target.is_active || !enabled(target.code)) return { company, message: 'Collection paused' };
      try {
        return { company, runId: start(target.id) };
      } catch (error) {
        if (error.status !== 409) throw error;
        const ongoing = db.prepare(
          "SELECT r.id FROM scrape_runs r JOIN workday_leases l ON l.target_id=r.target_id WHERE r.target_id=? AND r.status='running' AND l.expires>? ORDER BY r.id DESC LIMIT 1",
        ).get(target.id, Date.now());
        return ongoing ? { company, runId: ongoing.id } : { company, message: 'Collection cooldown' };
      }
    });
  }
  return { start, tick, enabled, refreshAll };
}
module.exports = { createWorker, targetQuery };
