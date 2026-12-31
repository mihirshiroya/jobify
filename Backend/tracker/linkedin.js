const { load } = require('cheerio');
const origin = 'https://www.linkedin.com';
const text = (element) => element.text().trim().replace(/\s+/g, ' ') || null;

function externalJobId(value) {
  return (
    String(value || '').match(
      /(?:urn:li:jobPosting:|\/jobs\/view\/(?:[^/?#]+-)?)(\d+)(?:[/?#]|$)/,
    )?.[1] || null
  );
}
function canonicalJobUrl(value) {
  const id = externalJobId(value);
  return id ? origin + '/jobs/view/' + id : null;
}
function buildSearchUrl(target, page) {
  const url = new URL(
    page ? '/jobs-guest/jobs/api/seeMoreJobPostings/search' : '/jobs/search',
    origin,
  );
  for (const [key, value] of Object.entries(JSON.parse(target.extra_params || '{}')))
    url.searchParams.set(key, String(value));
  url.searchParams.set('keywords', target.keywords);
  url.searchParams.set('location', target.location_text);
  if (target.location_external_id) url.searchParams.set('geoId', target.location_external_id);
  if (target.time_window_seconds) url.searchParams.set('f_TPR', 'r' + target.time_window_seconds);
  if (page) url.searchParams.set('start', String(page * 25));
  return url.href;
}
function structured($) {
  const result = [];
  function visit(obj) {
    if (!obj || typeof obj !== 'object') return;
    result.push(obj);
    for (const child of Object.values(obj)) visit(child);
  }
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      visit(JSON.parse($(el).html()));
    } catch {
      /* Fall back to HTML cards. */
    }
  });
  return result;
}
function parseList(html, page = 0) {
  const $ = load(html);
  const records = new Map();
  for (const list of structured($).filter((x) => x['@type'] === 'ItemList')) {
    for (const row of list.itemListElement || []) {
      const item = row.item || row;
      const id = externalJobId(item.url || row.url);
      if (id)
        records.set(id, {
          external_job_id: id,
          url: canonicalJobUrl(item.url || row.url),
          title: item.name ? text(load(item.name).root()) : null,
          listed_company_name: item.disambiguatingDescription
            ? text(load(item.disambiguatingDescription).root())
            : null,
          location_raw: item.description ? text(load(item.description).root()) : null,
          position: row.position,
          raw: { structured: row },
        });
    }
  }
  $('.base-search-card').each((i, el) => {
    const card = $(el);
    const href = card.find('.base-card__full-link').attr('href');
    const id = externalJobId(card.attr('data-entity-urn')) || externalJobId(href);
    if (!id) throw Error('Job card is missing its platform ID');
    const company = card.find('.base-search-card__subtitle');
    const profile = company.find('a').attr('href') || '';
    const row = records.get(id) || { position: i + 1, raw: {} };
    const fields = {
      title: text(card.find('.base-search-card__title')),
      listed_company_name: text(company),
      location_raw: text(card.find('.job-search-card__location')),
      listed_company_slug: profile.match(/\/company\/([^/?#]+)/)?.[1]?.toLowerCase(),
      listed_company_ext_id: profile.match(/[?&]f_C=(\d+)/)?.[1],
      posted_text: text(card.find('time')),
      posted_date: card.find('time').attr('datetime'),
      badge: text(card.find('.result-benefits__text')),
    };
    row.raw.card = fields;
    for (const [key, value] of Object.entries(fields)) {
      if (value && row[key] && row[key] !== value)
        console.warn('LinkedIn field disagreement', id, key);
      row[key] = value || row[key] || null;
    }
    records.set(id, {
      ...row,
      external_job_id: id,
      url: canonicalJobUrl('urn:li:jobPosting:' + id),
    });
  });
  const totalValue = $('input[name="totalResults"],input#totalResults,code#totalResults').first();
  const total = (totalValue.attr('value') || totalValue.html() || '').replace(/\D/g, '');
  if (
    !records.size &&
    !$('.jobs-search__results-list,.no-results,.no-results__main').length &&
    !(page && !html.trim())
  )
    throw Error('Unrecognized list markup');
  for (const row of records.values())
    if (!row.title || !row.listed_company_name) throw Error('Incomplete job card');
  return {
    records: [...records.values()],
    reportedTotal: total ? Number(total) : null,
    hasMore:
      records.size > 0 &&
      (page > 0 ||
        $('.infinite-scroller__show-more-button').length > 0 ||
        Number(total) > records.size),
  };
}
function parseDetail(html) {
  const $ = load(html);
  if (/no longer accepting applications/i.test(text($('body')) || '')) return { closed: true };
  const job = structured($).find((x) => x['@type'] === 'JobPosting') || {};
  const description =
    text($('.show-more-less-html__markup').first()) ||
    (job.description && text(load(job.description).root()));
  if (!description) throw Error('Unrecognized detail markup');
  const criteria = {};
  $('.description__job-criteria-item').each((_, el) => {
    criteria[text($(el).find('h3'))?.toLowerCase()] = text($(el).find('span'));
  });
  const salary = job.baseSalary || {};
  const link = $('#applyUrl').val() || job.applicationContact?.url;
  return {
    description_text: description,
    employment_type: criteria['employment type'] || job.employmentType || null,
    seniority: criteria['seniority level'] || null,
    skills: job.skills || null,
    work_mode: job.jobLocationType === 'TELECOMMUTE' ? 'remote' : null,
    salary_min: salary.value?.minValue ?? salary.value?.value ?? null,
    salary_max: salary.value?.maxValue ?? null,
    salary_currency: salary.currency || null,
    salary_period: salary.value?.unitText || null,
    apply_url: link || null,
  };
}
module.exports = { externalJobId, canonicalJobUrl, buildSearchUrl, parseList, parseDetail };
