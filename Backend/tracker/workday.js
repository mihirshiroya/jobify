const sources = {
  bms: {
    name: 'Bristol Myers Squibb', tenant: 'bristolmyerssquibb', site: 'BMS',
    origin: 'https://bristolmyerssquibb.wd5.myworkdayjobs.com',
    facets: { locationHierarchy2: ['7b0045a3289810548a41236822339065'] },
  },
  accenture: {
    name: 'Accenture', tenant: 'accenture', site: 'AccentureCareers',
    origin: 'https://accenture.wd103.myworkdayjobs.com',
    facets: { locationCountry: ['c4f78be1a8f14da0ab49ce1162348a5e'] },
  },
};
const limit = 20;
function endpoint(source) {
  return source.origin + '/wday/cxs/' + source.tenant + '/' + source.site + '/jobs';
}
function payload(source, offset) {
  return { appliedFacets: source.facets, limit, offset, searchText: '' };
}
function postedDate(label, now) {
  const ages = { 'posted today': 0, 'posted yesterday': 1 };
  const value = String(label || '').trim().toLowerCase();
  const age = ages[value] ?? Number(value.match(/^posted ([012]) days? ago$/)?.[1]);
  if (!Number.isInteger(age)) return null;
  // Both configured feeds cover India. Interpret relative dates on its calendar.
  return new Date(now.getTime() + 19800000 - age * 86400000).toISOString().slice(0, 10);
}
function parsePage(source, data, now = new Date()) {
  if (!Array.isArray(data?.jobPostings)) throw Error('Workday response is missing jobPostings');
  const records = [];
  for (const [i, job] of data.jobPostings.entries()) {
    const date = postedDate(job.postedOn, now);
    if (!date) continue;
    if (!job.title || !/^\/job\/[^?#]+$/.test(job.externalPath)) throw Error('Incomplete Workday posting');
    const requisition = job.bulletFields?.[0] || job.externalPath.split('_').pop();
    records.push({
      external_job_id: source.tenant + ':' + requisition,
      title: job.title, url: source.origin + '/' + source.site + job.externalPath,
      location_raw: job.locationsText || job.bulletFields?.[1] || null,
      listed_company_name: source.name, posted_date: date, posted_text: job.postedOn,
      position: i + 1, raw: job,
    });
  }
  return { records, count: data.jobPostings.length, total: data.total };
}
module.exports = { sources, endpoint, payload, parsePage, postedDate, limit };
