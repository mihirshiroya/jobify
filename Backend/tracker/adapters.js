const cheerio = require('cheerio');
const workday = require('./workday');
const { transaction, normalize } = require('./store');

// Only board tokens are configurable. Hosts, paths and HTTP methods are fixed.
const validBoard = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);

function addBoard(db, { platform, company, board } = {}) {
  if (!['greenhouse', 'lever'].includes(platform) || !validBoard(board) ||
      typeof company !== 'string' || company.length > 120 || !normalize(company))
    throw Object.assign(Error('Invalid company, platform or board token'), { status: 400 });
  return transaction(db, () => {
    const { id } = db.prepare('SELECT id FROM platforms WHERE code=?').get(platform);
    if (db.prepare('SELECT 1 FROM search_targets WHERE platform_id=? AND keywords=? COLLATE NOCASE').get(id, board))
      throw Object.assign(Error('Board already configured'), { status: 409 });
    const name = normalize(company);
    db.prepare('INSERT OR IGNORE INTO companies(name,normalized_name) VALUES(?,?)').run(company.trim(), name);
    const companyId = db.prepare('SELECT id FROM companies WHERE normalized_name=?').get(name).id;
    db.prepare('INSERT OR IGNORE INTO company_aliases VALUES(?,?)').run(companyId, name);
    return db.prepare("INSERT INTO search_targets(company_id,platform_id,keywords,location_text) VALUES(?,?,?,'Worldwide')")
      .run(companyId, id, board).lastInsertRowid;
  });
}

function https(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Invalid posting URL');
  return url.href;
}

function plain(html) {
  if (!html) return '';
  const $ = cheerio.load(html);
  $('script,style').remove();
  $('br,p,li,div').after(' ');
  return $('body').text().replace(/\s+/g, ' ').trim();
}

function posting(source, raw, index, fields) {
  if (!raw.id || !fields.title?.trim()) throw Error('Incomplete job posting');
  const date = fields.date ? new Date(fields.date).toISOString().slice(0, 10) : null;
  const url = https(fields.url);
  const details = {
    description_text: fields.description,
    department: fields.department,
    employment_type: fields.type,
    work_mode: fields.mode || fields.location?.match(/\b(remote|hybrid|on[- ]?site)\b/i)?.[0],
    seniority: fields.title.match(/\b(senior|junior|lead|principal|staff|intern|entry[- ]level)\b/i)?.[0],
    salary_min: fields.salary?.min,
    salary_max: fields.salary?.max,
    salary_currency: fields.salary?.currency,
    salary_period: fields.salary?.interval,
    skills: Array.isArray(raw.skills) ? raw.skills.filter(v => typeof v === 'string') : [],
    apply_url: fields.apply ? https(fields.apply) : url,
  };
  return {
    external_job_id: source.board + ':' + raw.id, title: fields.title.trim(), url,
    location_raw: fields.location || null, listed_company_name: source.name,
    posted_date: date, posted_text: date, position: index + 1, raw,
    detail_json: JSON.stringify(details),
  };
}

function boardSource(target) {
  if (!validBoard(target.keywords)) throw Error('Invalid board token');
  return { board: target.keywords, name: target.company_name };
}

const greenhouse = {
  source: boardSource,
  endpoint: s => 'https://boards-api.greenhouse.io/v1/boards/' + s.board + '/jobs?content=true',
  parsePage(source, data) {
    if (!Array.isArray(data?.jobs)) throw Error('Missing Greenhouse jobs');
    const records = data.jobs.map((job, i) => {
      const metadata = key => job.metadata?.find(f => f.name?.toLowerCase() === key)?.value;
      const range = job.pay_input_ranges?.[0];
      return posting(source, job, i, {
        title: job.title, url: job.absolute_url, location: job.location?.name,
        description: plain(plain(job.content)), department: job.departments?.[0]?.name,
        date: job.first_published, type: metadata('employment type'), mode: metadata('work mode'),
        salary: range && { min: range.min_cents / 100, max: range.max_cents / 100, currency: range.currency_type, interval: range.interval },
      });
    });
    return { records, count: records.length, total: data.meta?.total ?? records.length };
  },
};

const lever = {
  source: boardSource,
  limit: 100,
  endpoint: (s, offset = 0) => 'https://api.lever.co/v0/postings/' + s.board + '?mode=json&limit=100&skip=' + offset,
  parsePage(source, data) {
    if (!Array.isArray(data)) throw Error('Missing Lever postings');
    const records = data.map((job, i) => posting(source, job, i, {
      title: job.text, url: job.hostedUrl, apply: job.applyUrl, date: job.createdAt,
      location: job.categories?.location, department: job.categories?.department || job.categories?.team,
      type: job.categories?.commitment, mode: job.workplaceType, salary: job.salaryRange,
      description: [job.descriptionPlain || plain(job.description),
        ...(job.lists || []).map(list => [list.text, plain(list.content)].join(' ')),
        job.additionalPlain].filter(Boolean).join('\n'),
    }));
    return { records, count: records.length };
  },
};

const registry = {
  workday: { ...workday, source: t => workday.sources[t.keywords] },
  greenhouse, lever,
};
module.exports = { registry, addBoard };
