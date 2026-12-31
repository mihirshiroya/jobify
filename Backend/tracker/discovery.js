const columns = `id,title,company_name,url,location_raw,posted_date,first_seen_at,platform,badge,
  detail_json,work_mode,employment_type,salary_min,salary_max,salary_currency,seniority,apply_url,
  description_text,skills_json,json_extract(detail_json,'$.department') department`;
const text = value => String(value || '').trim().slice(0, 160);
function feed(db, query) {
  const filters = [];
  const params = [];
  const add = (condition, value) => {
    filters.push(condition);
    params.push(value);
  };
  const term = text(query.q);
  if (term) add(`instr(lower(concat_ws(' ',title,company_name,location_raw,description_text,skills_json,
    json_extract(detail_json,'$.department'))),lower(?)) > 0`, term);
  if (Number(query.company)) add('company_id=?', Number(query.company));
  if (text(query.platform)) add('lower(platform)=lower(?)', text(query.platform));
  if (/^\d{4}-\d{2}-\d{2}$/.test(text(query.since))) add('posted_date>=?', text(query.since));
  if (Number(query.minSalary) > 0) add('coalesce(salary_max,salary_min)>=?', Number(query.minSalary));
  for (const [key, column] of Object.entries({
    location: 'location_raw', workMode: 'work_mode', employmentType: 'employment_type',
    experience: 'seniority', skill: "concat_ws(' ',skills_json,description_text)",
  })) {
    if (text(query[key])) add('instr(lower(' + column + '),lower(?))>0', text(query[key]));
  }
  const from = ' FROM v_active_matched_jobs' + (filters.length ? ' WHERE ' + filters.join(' AND ') : '');
  const total = db.prepare('SELECT count(*) n' + from).get(...params).n;
  let order = '';
  if (query.sort === 'salary') order = 'coalesce(salary_max,salary_min) DESC,';
  if (query.sort === 'company') order = 'company_name COLLATE NOCASE,';
  if (query.sort === 'relevance' && term) {
    order = '(instr(lower(title),lower(?))>0) DESC,(instr(lower(company_name),lower(?))>0) DESC,';
    params.push(term, term);
  }
  const page = Math.min(1000000, Math.max(0, Math.floor(Number(query.page) || 0)));
  const jobs = db.prepare('SELECT ' + columns + from + ' ORDER BY ' + order +
    ' coalesce(posted_date,date(first_seen_at)) DESC,first_seen_at DESC,id DESC LIMIT 20 OFFSET ?')
    .all(...params, page * 20);
  return {
    jobs, total,
    companies: db.prepare(`SELECT DISTINCT c.id,c.name FROM companies c JOIN search_targets t ON t.company_id=c.id
      JOIN platforms p ON p.id=t.platform_id WHERE p.code IN ('workday','greenhouse','lever') ORDER BY c.name`).all(),
    lastRun: db.prepare("SELECT max(finished_at) at FROM scrape_runs WHERE status='success'").get().at,
  };
}

function jobById(db, id) {
  return db.prepare('SELECT ' + columns + ' FROM v_active_matched_jobs WHERE id=?').get(id);
}

module.exports = { feed, jobById };
