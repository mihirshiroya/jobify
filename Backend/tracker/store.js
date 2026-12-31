const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clean = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
function normalize(s) {
  let last,
    name = clean(s);
  do {
    last = name;
    name = name
      .replace(/(?:^| )(?:(?:in )?india|inc|ltd|limited|pvt|private|llp|plc|corp|corporation)$/, '')
      .trim();
  } while (name !== last);
  return name;
}
function similarity(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const ch of a) {
    const next = [prev[0] + 1];
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + Number(ch !== b[j - 1])));
    prev = next;
  }
  return 1 - prev[b.length] / Math.max(1, a.length, b.length);
}
function defaultDatabase() {
  if (process.env.TRACKER_DB) return process.env.TRACKER_DB;
  const existing = path.join(__dirname, '../jobs.sqlite');
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA || fs.existsSync(existing)) return existing;
  const directory = path.join(process.env.LOCALAPPDATA, 'Jobify');
  fs.mkdirSync(directory, {recursive: true});
  return path.join(directory, 'jobs.sqlite');
}
function open(filename = defaultDatabase()) {
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=5000');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  transaction(db, () => {
    const platform = db.prepare("SELECT id FROM platforms WHERE code='workday'").get();
    for (const [key, source] of Object.entries(require('./workday').sources)) {
      const name = normalize(source.name);
      db.prepare('INSERT OR IGNORE INTO companies(name, normalized_name) VALUES(?,?)').run(source.name, name);
      const company = db.prepare('SELECT id FROM companies WHERE normalized_name=?').get(name);
      db.prepare('INSERT OR IGNORE INTO company_aliases VALUES(?,?)').run(company.id, name);
      db.prepare('INSERT OR IGNORE INTO search_targets(company_id,platform_id,keywords,time_window_seconds) VALUES(?,?,?,259200)').run(company.id, platform.id, key);
    }
  });
  expireJobs(db);
  return db;
}
function expireJobs(db) {
  transaction(db, () => {
    const expired = db.prepare("SELECT id FROM jobs WHERE lifecycle_status='active' AND platform_id=(SELECT id FROM platforms WHERE code='workday') AND posted_date < date('now','+330 minutes','-2 days')").all();
    for (const job of expired) {
      db.prepare("UPDATE jobs SET lifecycle_status='expired', closed_at=CURRENT_TIMESTAMP WHERE id=?").run(job.id);
      event(db, job.id, null, 'expired');
    }
  });
}

// Reconcile only complete snapshots. A failed page must never close listings.
function completeRun(db, target, run) {
  transaction(db, () => {
    const missing = db.prepare(`
      SELECT id FROM jobs WHERE matched_target_id=? AND lifecycle_status='active'
      AND NOT EXISTS (SELECT 1 FROM job_sightings WHERE job_id=jobs.id AND run_id=?)
    `).all(target.id, run);
    for (const job of missing) {
      db.prepare("UPDATE jobs SET lifecycle_status='closed',closed_at=CURRENT_TIMESTAMP WHERE id=?").run(job.id);
      event(db, job.id, run, 'closed');
    }
    db.prepare("UPDATE scrape_runs SET status='success',outcome=CASE WHEN items_matched>0 THEN 'has_matches' ELSE 'no_company_openings' END,finished_at=CURRENT_TIMESTAMP WHERE id=?").run(run);
  });
}
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
function match(db, t, r) {
  const identity = db
    .prepare(
      'SELECT 1 FROM company_platform_identities WHERE company_id=? AND platform_id=? AND (slug=? OR external_company_id=?)',
    )
    .get(
      t.company_id,
      t.platform_id,
      r.listed_company_slug || null,
      r.listed_company_ext_id || null,
    );
  if (identity) return ['matched', 'identity', 1];
  const name = normalize(r.listed_company_name);
  const aliases = db
    .prepare('SELECT normalized_alias FROM company_aliases WHERE company_id=?')
    .all(t.company_id)
    .map((x) => x.normalized_alias);
  if (aliases.includes(name)) return ['matched', 'alias_exact', 1];
  if (aliases.some((a) => name.startsWith(a + ' '))) return ['matched', 'alias_prefix', 0.9];
  const score = Math.max(0, ...aliases.map((a) => similarity(a, name)));
  return score >= 0.85 ? ['uncertain', 'fuzzy', score] : ['rejected', 'none', score];
}
function tracked(row) {
  const detail = JSON.parse(row.detail_json || '{}');
  const values = {
    title: row.title,
    location_raw: row.location_raw || null,
    listed_company_name: row.listed_company_name,
  };
  for (const key of [
    'description_text',
    'employment_type', 'department', 'seniority', 'work_mode', 'skills', 'apply_url',
    'salary_min',
    'salary_max',
    'salary_period',
    'salary_currency',
  ])
    values[key] = detail[key] ?? null;
  return values;
}
function event(db, id, run, type, old = {}, next = {}) {
  const keys = Object.keys(next).filter((k) => JSON.stringify(old[k]) !== JSON.stringify(next[k]));
  const pick = (o) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
  db.prepare(
    'INSERT INTO job_events(job_id,run_id,event_type,changed_fields,old_values,new_values) VALUES(?,?,?,?,?,?)',
  ).run(id, run, type, JSON.stringify(keys), JSON.stringify(pick(old)), JSON.stringify(pick(next)));
}
function recordPage(db, t, run, page, rows, itemsSeen = rows.length) {
  return transaction(db, () => {
    const counts = { matched: 0, uncertain: 0, rejected: 0, new: 0, updated: 0 };
    for (const r of rows) {
      const old = db
        .prepare('SELECT * FROM jobs WHERE platform_id=? AND external_job_id=?')
        .get(t.platform_id, r.external_job_id);
      const cached =
        old &&
        db
          .prepare(
            'SELECT s.match_status,s.match_method,s.match_score FROM job_sightings s JOIN scrape_runs x ON x.id=s.run_id WHERE s.job_id=? AND x.target_id=? ORDER BY s.run_id DESC LIMIT 1',
          )
          .get(old.id, t.id);
      const result =
        old?.company_id === t.company_id
          ? [old.match_status, old.match_method, old.match_score]
          : cached?.match_status === 'rejected'
            ? [cached.match_status, cached.match_method, cached.match_score]
            : match(db, t, r);
      const [status, method, score] = result;
      counts[status]++;
      const next = tracked({ ...old, ...r });
      const fingerprint = hash([
        normalize(r.listed_company_name),
        clean(r.title),
        clean((r.location_raw || '').split(',')[0]),
      ]);
      let id = old?.id;
      if (!old) {
        const dup = db
          .prepare('SELECT id FROM jobs WHERE fingerprint=? AND platform_id<>? LIMIT 1')
          .get(fingerprint, t.platform_id);
        id = db
          .prepare(
            'INSERT INTO jobs(platform_id,external_job_id,url,title,location_raw,listed_company_name,listed_company_slug,listed_company_ext_id,company_id,matched_target_id,match_status,match_method,match_score,posted_date,posted_text,badge,content_hash,fingerprint,possible_duplicate_of,raw_json) VALUES(' +
              Array(20).fill('?').join(',') +
              ')',
          )
          .run(
            t.platform_id,
            r.external_job_id,
            r.url,
            r.title,
            r.location_raw || null,
            r.listed_company_name,
            r.listed_company_slug || null,
            r.listed_company_ext_id || null,
            status === 'matched' ? t.company_id : null,
            status === 'matched' ? t.id : null,
            status,
            method,
            score,
            r.posted_date || null,
            r.posted_text || null,
            r.badge || null,
            hash(next),
            fingerprint,
            dup?.id || null,
            JSON.stringify(r.raw),
          ).lastInsertRowid;
        if (status === 'matched') {
          event(db, id, run, 'new');
          counts.new++;
        }
      } else {
        db.prepare('UPDATE jobs SET last_seen_at=CURRENT_TIMESTAMP,badge=?,posted_date=?,posted_text=?,url=? WHERE id=?').run(
          r.badge || null,
          r.posted_date, r.posted_text, r.url,
          id,
        );
        if (status === 'matched') {
          if (old.match_status !== 'matched') {
            db.prepare(
              'UPDATE jobs SET company_id=?,matched_target_id=?,match_status=?,match_method=?,match_score=? WHERE id=?',
            ).run(t.company_id, t.id, status, method, score, id);
            event(
              db,
              id,
              run,
              'match_changed',
              { match_status: old.match_status },
              { match_status: status },
            );
          }
          if (old.lifecycle_status !== 'active') {
            db.prepare(
              "UPDATE jobs SET lifecycle_status='active',closed_at=NULL,detail_status='pending',detail_retry_at=0 WHERE id=?",
            ).run(id);
            event(db, id, run, 'reopened');
          }
          if (old.content_hash !== hash(next)) {
            db.prepare(
              'UPDATE jobs SET title=?,location_raw=?,listed_company_name=?,content_hash=?,fingerprint=? WHERE id=?',
            ).run(r.title, next.location_raw, r.listed_company_name, hash(next), fingerprint, id);
            event(db, id, run, 'updated', tracked(old), next);
            counts.updated++;
          }
        }
      }
      if (r.detail_json)
        db.prepare("UPDATE jobs SET detail_json=?,detail_status='ready',raw_json=? WHERE id=?")
          .run(r.detail_json, JSON.stringify(r.raw), id);
      const parts = (r.location_raw || '').split(',').map((part) => part.trim());
      if (parts.length === 3 && parts.every(Boolean))
        db.prepare('UPDATE jobs SET city=?,state=?,country=? WHERE id=?').run(...parts, id);
      else if (old && old.location_raw !== r.location_raw)
        db.prepare('UPDATE jobs SET city=NULL,state=NULL,country=NULL WHERE id=?').run(id);
      db.prepare(
        'INSERT OR IGNORE INTO job_sightings(job_id,run_id,page_number,position,posted_text,badge,match_status,match_method,match_score) VALUES(?,?,?,?,?,?,?,?,?)',
      ).run(
        id,
        run,
        page,
        r.position || null,
        r.posted_text || null,
        r.badge || null,
        status,
        method,
        score,
      );
    }
    db.prepare(
      'UPDATE scrape_runs SET pages_fetched=pages_fetched+1,items_seen=items_seen+?,items_matched=items_matched+?,items_uncertain=items_uncertain+?,items_rejected=items_rejected+?,items_new=items_new+?,items_updated=items_updated+? WHERE id=?',
    ).run(
      itemsSeen,
      counts.matched,
      counts.uncertain,
      counts.rejected,
      counts.new,
      counts.updated,
      run,
    );
    return counts;
  });
}
module.exports = { completeRun, expireJobs, open, transaction, match, normalize, tracked, event, hash, recordPage };
