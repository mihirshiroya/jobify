// Local storage benchmark. Uses synthetic data and never contacts a job board.
const { performance } = require('node:perf_hooks');
const { open, transaction } = require('./store');
const { feed } = require('./discovery');
const { addBoard } = require('./adapters');
const { strict: assert } = require('node:assert');

const db = open(':memory:');
const id = addBoard(db, {
  platform: 'greenhouse',
  company: 'Example',
  board: 'example',
});
const target = db.prepare('SELECT * FROM search_targets WHERE id=?').get(id);
const insert =
  db.prepare(`INSERT INTO jobs(listed_company_name,platform_id,company_id,external_job_id,url,
  title,location_raw,posted_date,match_status,detail_json)
  VALUES('Example',?,?,?,?,?,?,date('now'),'matched',?)`);
const size = 10000;
transaction(db, () => {
  for (let i = 0; i < size; i++) {
    insert.run(
      target.platform_id,
      target.company_id,
      'example:' + i,
      'https://example.org/jobs/' + i,
      i % 2 ? 'Product designer' : 'Software engineer',
      i % 3 ? 'Toronto' : 'London',
      JSON.stringify({
        work_mode: 'Hybrid',
        skills: ['SQL'],
        description_text: 'Example job description. '.repeat(30),
      }),
    );
  }
});
const cases = [
  {},
  { q: 'engineer', sort: 'relevance' },
  { platform: 'Greenhouse', location: 'London', skill: 'SQL' },
];
for (const query of cases) {
  const times = [];
  for (let i = 0; i < 25; i++) {
    const start = performance.now();
    const result = feed(db, query);
    times.push(performance.now() - start);
    assert.equal(result.jobs.length, 20);
    assert.equal(
      result.total,
      query.q ? size / 2 : query.location ? Math.ceil(size / 3) : size,
    );
  }
  times.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      size,
      query,
      p95ms: Math.round(times[Math.ceil(times.length * 0.95) - 1]),
    }),
  );
}
db.close();
