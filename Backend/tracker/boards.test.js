const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('./store');
const { createWorker } = require('./worker');
const { addBoard } = require('./adapters');
const { feed, jobById } = require('./discovery');

const greenhouse = {
  id: 1, title: 'Senior developer', absolute_url: 'https://example.org/job',
  location: {name: 'Remote, US'}, departments: [{name: 'Technology'}],
  content: '&lt;p&gt;Build Rust APIs&lt;/p&gt;', first_published: '2026-09-15',
};
const lever = {
  id: 'j1', text: 'Data analyst', hostedUrl: 'https://example.org/j1',
  applyUrl: 'https://example.org/j1/apply', categories: { location: 'Pune', commitment: 'Full-time' },
  workplaceType: 'hybrid', descriptionPlain: 'SQL', salaryRange: { min: 70000, max: 95000, currency: 'USD' },
};
const settle = () => new Promise(resolve => setImmediate(resolve));

test('boards use constrained endpoints, searchable details and complete snapshot reconciliation', async t => {
  const db = open(':memory:');
  t.after(() => db.close());
  const config = { company: 'Example', board: 'example', platform: 'greenhouse' };
  assert.throws(() => addBoard(db, { ...config, board: '../evil' }));
  const gh = addBoard(db, config);
  assert.throws(() => addBoard(db, config), /already/);
  const lv = addBoard(db, { ...config, platform: 'lever' });
  const calls = [];
  let jobs = [greenhouse];
  const worker = createWorker(db, {
    collectionEnabled: true, wait: async () => {},
    fetchPage: async (url, init) => {
      calls.push([url, init.method]);
      return Response.json(url.includes('lever.co') ? [lever] : { jobs });
    },
  });
  worker.start(gh);
  worker.start(lv);
  await settle();
  assert.deepEqual(calls, [
    ['https://boards-api.greenhouse.io/v1/boards/example/jobs?content=true', 'GET'],
    ['https://api.lever.co/v0/postings/example?mode=json&limit=100&skip=0', 'GET'],
  ]);
  assert.equal(feed(db, {}).total, 2);
  const record = feed(db, { q: 'technology', sort: 'relevance', experience: 'senior', skill: 'Rust',
    since: '2026-01-01', platform: 'greenhouse', workMode: 'remote' }).jobs[0];
  assert.equal(jobById(db, record.id).description_text, 'Build Rust APIs');
  assert.equal(feed(db, { minSalary: 80000, location: 'Pune', employmentType: 'Full-time' }).jobs[0].apply_url, lever.applyUrl);
  assert.equal(feed(db, { q: "' OR 1=1" }).total, 0);
  jobs = [{ ...greenhouse, absolute_url: 'javascript:alert()' }];
  worker.start(gh);
  await settle();
  assert.equal(feed(db, {}).total, 2);
  jobs = [];
  worker.start(gh);
  await settle();
  assert.equal(jobById(db, record.id), undefined);
  jobs = [{ ...greenhouse, title: 'Senior programmer' }];
  worker.start(gh);
  await settle();
  assert.equal(jobById(db, record.id).title, jobs[0].title);
  assert.deepEqual(db.prepare('SELECT event_type FROM job_events WHERE job_id=? ORDER BY id').all(record.id)
    .map(e => e.event_type), ['new', 'closed', 'reopened', 'updated']);
});

test('Lever paginates full pages and retries server errors without duplicating jobs', async t => {
  const db = open(':memory:');
  t.after(() => db.close());
  const id = addBoard(db, { company: 'Sample', board: 'sample', platform: 'lever' });
  let attempt = 0;
  const worker = createWorker(db, {
    collectionEnabled: true, wait: async () => {},
    fetchPage: async url => {
      if (!attempt++) return new Response('', { status: 503 });
      return Response.json(url.endsWith('skip=100') ? [lever] :
        Array.from({ length: 100 }, (_, i) => ({ ...lever, id: 'a' + i })));
    },
  });
  worker.start(id);
  await settle();
  assert.equal(attempt, 3);
  assert.equal(feed(db, { page: 5 }).jobs.length, 1);
  assert.equal(feed(db, {}).total, 101);
});

test('collection settings gate scheduled and manual work; audit omits request content', () => {
  const db = open(':memory:');
  const {update,audit}=require('./controls')(db);
  const worker=createWorker(db,{collectionEnabled:true});
  assert.equal(update('unknown',{}),404);
  assert.equal(update('workday',{enabled:false,minutes:1}),400);
  assert.equal(update('workday',{enabled:false,minutes:60}),204);
  assert.throws(()=>worker.start(1),/paused/);
  worker.tick();
  assert.equal(db.prepare('SELECT count(*) n FROM scrape_runs').get().n,0);
  const res=new (require('node:events').EventEmitter)();
  res.statusCode=204;
  audit({method:'PATCH',user:{id:'staff',role:'ADMIN'},route:{path:'/platforms/:code'},params:{code:'workday'},body:{secret:'private'}},res,()=>{});
  res.emit('finish');
  const log=db.prepare('SELECT * FROM admin_audit').get();
  assert.match(log.action,/workday/);
  assert.doesNotMatch(JSON.stringify(log),/private/);
  db.close();
});
