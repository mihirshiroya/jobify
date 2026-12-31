
const test = require('node:test');
const assert = require('node:assert/strict');
const { open, expireJobs } = require('./store');
const { createWorker, targetQuery } = require('./worker');
const { sources, postedDate, parsePage } = require('./workday');

const posting = (id, postedOn) => ({
  title: 'Engineer', externalPath: '/job/Pune/Engineer_' + id,
  postedOn, bulletFields: [id, 'Pune'],
});

test('manual refresh starts both feeds and reuses runs already in progress', async () => {
  const db = open(':memory:');
  try {
    const worker = createWorker(db, { collectionEnabled: true,
      wait: async () => {},
      fetchPage: async () => Response.json({ total: 0, jobPostings: [] }),
    });
    const started = worker.refreshAll();
    assert.equal(started.length, 2);
    assert.ok(started.every(target => target.runId));
    assert.deepEqual(worker.refreshAll(), started);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(db.prepare("SELECT count(*) n FROM scrape_runs WHERE status='success'").get().n, 2);
    db.exec('UPDATE search_targets SET is_active=0');
    assert.ok(worker.refreshAll().every(target => target.message === 'Collection paused'));
  } finally { db.close(); }
});

test('India date boundary and conservative age filter', () => {
  const midnight = new Date('2026-12-14T18:30:00Z');
  assert.equal(postedDate('Posted Today', midnight), '2026-12-15');
  assert.equal(postedDate('Posted Yesterday', midnight), '2026-12-14');
  assert.equal(postedDate('Posted 2 Days Ago', midnight), '2026-12-13');
  for (const age of ['Posted 3 Days Ago', 'Posted 30+ Days Ago', null, 'Unknown'])
    assert.equal(postedDate(age, midnight), null);
  const bms = parsePage(sources.bms, {jobPostings:[posting('R1','Posted Today')]}, midnight).records[0];
  const acc = parsePage(sources.accenture, {jobPostings:[posting('R1','Posted Today')]}, midnight).records[0];
  assert.notEqual(bms.external_job_id, acc.external_job_id);
  assert.equal(acc.location_raw, 'Pune');
  assert.equal(bms.url, sources.bms.origin + '/BMS/job/Pune/Engineer_R1');
});

test('fetches both scoped POST feeds, persists only eligible jobs, deduplicates and expires', async () => {
  const db = open(':memory:');
  const requests = [];
  const worker = createWorker(db, { collectionEnabled: true,
    wait: async () => {},
    fetchPage: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body.offset);
      const source = Object.values(sources).find(s => url === s.origin + '/wday/cxs/' + s.tenant + '/' + s.site + '/jobs');
      assert.ok(source);
      assert.equal(init.method, 'POST');
      assert.deepEqual(body, {appliedFacets: source.facets, limit:20, offset:body.offset, searchText:''});
      const jobs = body.offset === 0 ? Array.from({length:20}, (_, i) => posting('OLD'+i,'Posted 3 Days Ago')) : [posting('R1','Posted Yesterday')];
      return Response.json({total:body.offset === 0 ? 21 : 0, jobPostings:jobs});
    },
  });
  try {
    worker.tick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests.sort((a,b)=>a-b), [0,0,20,20]);
    assert.equal(db.prepare('SELECT count(*) n FROM jobs').get().n, 2);
    assert.equal(db.prepare('SELECT count(*) n FROM v_active_matched_jobs').get().n, 2);
    db.exec('UPDATE search_targets SET last_run_at=NULL');
    worker.tick();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(db.prepare('SELECT count(*) n FROM job_events').get().n, 2);
    assert.equal(db.prepare('SELECT count(*) n FROM job_sightings').get().n, 4);
    db.exec("UPDATE jobs SET posted_date=date('now','+330 minutes','-3 days')");
    expireJobs(db);
    assert.equal(db.prepare('SELECT count(*) n FROM v_active_matched_jobs').get().n, 0);
    assert.equal(db.prepare("SELECT count(*) n FROM jobs WHERE lifecycle_status='expired'").get().n, 2);
    assert.equal(db.prepare('SELECT count(*) n FROM job_sightings').get().n, 4);
    assert.equal(db.prepare("SELECT count(*) n FROM job_events WHERE event_type='expired'").get().n, 2);
  } finally { db.close(); }
});

test('rate limits pause only the affected Workday feed', async () => {
  const db = open(':memory:');
  try {
    const targets = db.prepare(targetQuery + ' ORDER BY t.id').all();
    const worker = createWorker(db,{collectionEnabled:true,wait:async()=>{},fetchPage:async()=>new Response('',{status:429})});
    worker.start(targets[0].id);
    await new Promise(resolve=>setImmediate(resolve));
    assert.throws(()=>worker.start(targets[0].id),/cooling down/);
    worker.start(targets[1].id);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(db.prepare("SELECT count(*) n FROM scrape_runs WHERE status='blocked'").get().n,2);
  } finally {db.close();}
});
