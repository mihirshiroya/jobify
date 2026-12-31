const { readFileSync, existsSync } = require('node:fs');
const envFile = require('node:path').resolve(__dirname, '../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const { open, recordPage } = require('./store');
const { sources, parsePage, postedDate } = require('./workday');
const { targetQuery } = require('./worker');

const [key, captured, ...files] = process.argv.slice(2);
const source = sources[key];
if (!source || !/^\d{4}-\d{2}-\d{2}$/.test(captured) || !files.length)
  throw Error('Usage: node tracker/import.js bms|accenture YYYY-MM-DD page.json [next.json ...]');
const date = new Date(captured + 'T06:00:00Z');
if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== captured || captured > postedDate('Posted Today', new Date()))
  throw Error('Supply the original capture date on the India calendar');
const cutoff = postedDate('Posted 2 Days Ago', new Date());
const db = open();
try {
  const target = db.prepare(targetQuery + " WHERE p.code='workday' AND t.keywords=?").get(key);
  const run = db.prepare('INSERT INTO scrape_runs(target_id,request_url) VALUES(?,?)').run(target.id,'offline import').lastInsertRowid;
  try {
    for (const [page,file] of files.entries()) {
      const parsed = parsePage(source, JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')), date);
      recordPage(db,target,run,page,parsed.records.filter(r => r.posted_date >= cutoff), parsed.count);
      if (!page) db.prepare('UPDATE scrape_runs SET reported_total_results=? WHERE id=?').run(parsed.total ?? null,run);
    }
    db.prepare("UPDATE scrape_runs SET status='success',finished_at=CURRENT_TIMESTAMP,outcome=CASE WHEN items_matched>0 THEN 'has_matches' ELSE 'no_company_openings' END WHERE id=?").run(run);
    console.log(db.prepare('SELECT status,items_matched,items_new FROM scrape_runs WHERE id=?').get(run));
  } catch (err) {
    db.prepare("UPDATE scrape_runs SET status='failed',finished_at=CURRENT_TIMESTAMP,outcome='error',error_message=? WHERE id=?").run(err.message,run);
    throw err;
  }
} finally { db.close(); }
