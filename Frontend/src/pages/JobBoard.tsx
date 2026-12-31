import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  MapPin,
  Radio,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../api/config';
import { useAuth } from '../hooks/useAuth';
import RefreshJobs from '../components/RefreshJobs';
import './board.css';
import { rankResumes, type Candidate } from './resumeMatch';

type Job = {
  id: number;
  title: string;
  company_name: string;
  url: string;
  location_raw: string | null;
  posted_date: string | null;
  platform: string;
  detail_json: string | null;
  apply_url?: string;
  work_mode?: string;
  employment_type?: string;
  salary_min?: number;
  salary_max?: number;
  salary_currency?: string;
  seniority?: string;
  description_text?: string;
  skills_json?: string;
  department?: string;
};
type Feed = {
  jobs: Job[];
  total: number;
  companies: { id: number; name: string }[];
  lastRun: string | null;
};
type Change = {
  event_type: string;
  title: string;
  company_name: string;
  created_at: string;
  url: string;
};

function jobDetails(job: Job) {
  let description = job.description_text || '';
  let skills: string[] = [];
  try {
    if (!description && job.detail_json)
      description = String(JSON.parse(job.detail_json)?.description_text || '');
    const parsed = JSON.parse(job.skills_json || '[]');
    if (Array.isArray(parsed))
      skills = parsed.filter((x) => typeof x === 'string');
  } catch {
    /* Ignore malformed legacy snapshots. */
  }
  return { description, skills };
}
const advancedFields = {
  location: 'Location',
  employmentType: 'Employment type',
  experience: 'Experience',
  skill: 'Skill',
  minSalary: 'Minimum salary',
  since: 'Posted since',
};
export default function JobBoard() {
  const { isAuthenticated, user } = useAuth();
  const client = useQueryClient();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const applicationsKey = ['applications', user?.id];
  const tracked = useQuery({
    queryKey: applicationsKey,
    enabled: isAuthenticated,
    queryFn: async () =>
      (await api.get<{ url: string; status: string }[]>('/applications')).data,
  });
  const resumes = useQuery({
    queryKey: ['resumes', user?.id],
    enabled: isAuthenticated,
    queryFn: async () => (await api.get<Candidate[]>('/resumes')).data,
  });
  const [comparisons, compare] = useState<Record<number, string>>({});
  const save = useMutation({
    mutationFn: async ({ job, resumeVersionId }: { job: Job; resumeVersionId?: string }) =>
      api.post('/applications', {
        company: job.company_name,
        title: job.title,
        url: job.url,
        platform: job.platform,
        description: jobDetails(job).description.slice(0, 200000),
        location: job.location_raw || '',
        status: 'Saved',
        resumeVersionId,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: applicationsKey }),
  });
  const [tab, setTab] = useState('Openings');
  const [term, setTerm] = useState('');
  const [company, setCompany] = useState('');
  const [page, setPage] = useState(0);
  const feed = useQuery({
    queryKey: ['feed', term, company, page, filters],
    refetchInterval: 60000,
    queryFn: async ({ signal }) =>
      (
        await api.get<Feed>('/tracker/feed', {
          params: { q: term, company, page, ...filters },
          signal,
        })
      ).data,
  });
  const changes = useQuery({
    queryKey: ['changes', user?.id],
    enabled: isAuthenticated && tab === 'Activity',
    queryFn: async () => (await api.get<Change[]>('/tracker/events')).data,
  });
  const data = feed.data;
  return (
    <div className="board">
      <div className="board-wrap">
        <section className="mast">
          <div className="mast-copy">
            <div className="source">
              <Radio size={16} /> COMPANY WATCHLIST
            </div>
            <h1>
              Opening <i>signals.</i>
            </h1>
            <p>Track new roles and changes at the companies you follow.</p>
            <a className="mast-link" href="#openings">
              Explore openings <ArrowDownRight size={16} />
            </a>
          </div>
          <div className="radar" aria-hidden="true">
            <div className="orbit">
              <b />
              <b />
              <b />
              <span>⌖</span>
            </div>
          </div>
        </section>
        <section id="openings" className="board-grid">
          <div className="results">
            <div className="board-tabs">
              {['Openings', 'Activity'].map((t) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            {tab === 'Openings' ? (
              <>
                <div className="list-heading">
                  <h2>Job openings</h2>
                  <span>{data ? data.total + ' results' : '—'}</span>
                </div>
                <div className="filters">
                  <label>
                    <Search size={17} />
                    <input
                      aria-label="Search openings"
                      placeholder="Search roles or locations"
                      value={term}
                      onChange={(e) => {
                        setTerm(e.target.value);
                        setPage(0);
                      }}
                    />
                  </label>
                  <label>
                    <SlidersHorizontal size={16} />
                    <select
                      aria-label="Filter by company"
                      value={company}
                      onChange={(e) => {
                        setCompany(e.target.value);
                        setPage(0);
                      }}
                    >
                      <option value="">All companies</option>
                      {data?.companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <details className="my-4">
                  <summary className="cursor-pointer text-sm font-semibold">
                    More filters & sorting{' '}
                    {Object.values(filters).filter(Boolean).length > 0
                      ? '· Active'
                      : ''}
                  </summary>
                  <form
                    className="filters mt-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const values: Record<string, string> = {};
                      new FormData(e.currentTarget).forEach((v, k) => {
                        if (v) values[k] = String(v);
                      });
                      setFilters(values);
                      setPage(0);
                    }}
                    onReset={() => {
                      setFilters({});
                      setTerm('');
                      setCompany('');
                      setPage(0);
                    }}
                  >
                    <label>
                      Source
                      <select name="platform">
                        <option value="">All</option>
                        {['Workday', 'Greenhouse', 'Lever', 'LinkedIn'].map(
                          (s) => (
                            <option key={s}>{s}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Work mode
                      <select name="workMode">
                        <option value="">All</option>
                        {['Remote', 'Hybrid', 'Onsite'].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    {Object.entries(advancedFields).map(([name, label]) => (
                      <label key={name}>
                        {label}
                        <input
                          className="w-32"
                          name={name}
                          type={
                            name === 'since'
                              ? 'date'
                              : name === 'minSalary'
                                ? 'number'
                                : 'text'
                          }
                          min={name === 'minSalary' ? 0 : undefined}
                        />
                      </label>
                    ))}
                    <label>
                      Sort
                      <select name="sort">
                        <option value="">Most recent</option>
                        <option value="relevance">Relevance</option>
                        <option value="salary">Salary</option>
                        <option value="company">Company</option>
                      </select>
                    </label>
                    <button className="rounded bg-primary-800 px-4 py-2 text-sm text-white">
                      Apply filters
                    </button>
                    <button className="px-2 text-sm underline" type="reset">
                      Clear all
                    </button>
                  </form>
                </details>
                {feed.isError ? (
                  <div className="board-state">
                    <h3>Openings couldn’t load</h3>
                    <button onClick={() => feed.refetch()}>Try again</button>
                  </div>
                ) : feed.isPending ? (
                  <div className="board-state" role="status">
                    Loading openings…
                  </div>
                ) : data?.jobs.length ? (
                  data.jobs.map((j) => {
                    const { description, skills } = jobDetails(j);
                    const existing = tracked.data?.find((x) => x.url === j.url);
                    const matches = isAuthenticated && resumes.data?.length
                      ? rankResumes(j.title, description, skills, resumes.data) : [];
                    const best = matches[0];
                    const match = matches.find(m => m.candidate.versionId === comparisons[j.id]) || best;
                    const salary = [j.salary_min, j.salary_max]
                      .filter((n) => n != null)
                      .join(' – ');
                    return (
                      <article key={j.id} className="job-row">
                        <div>
                          <small>{j.company_name}</small>
                          <h3>
                            <a href={j.url} target="_blank" rel="noreferrer">
                              {j.title} ↗
                            </a>
                          </h3>
                          <p>
                            <MapPin size={14} />
                            {j.location_raw || 'Location unavailable'} ·{' '}
                            {j.platform}
                            {j.posted_date && ' · ' + j.posted_date}
                          </p>
                          <p>
                            {[
                              j.work_mode,
                              j.employment_type,
                              j.seniority,
                              j.department,
                              salary &&
                                [j.salary_currency, salary]
                                  .filter(Boolean)
                                  .join(' '),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <div className="mt-3 flex gap-5 text-sm font-semibold">
                            {!isAuthenticated ? (
                              <Link to="/login">Sign in to save</Link>
                            ) : existing ? (
                              <Link
                                to={
                                  existing.status === 'Saved'
                                    ? '/applications?view=saved'
                                    : '/applications'
                                }
                              >
                                {existing.status} ↗
                              </Link>
                            ) : (
                              <button
                                type="button"
                                disabled={save.isPending}
                                onClick={() => save.mutate({ job: j })}
                              >
                                + Save job
                              </button>
                            )}
                            {j.apply_url &&
                              /^https?:\/\//i.test(j.apply_url) && (
                                <a
                                  href={j.apply_url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Apply on site ↗
                                </a>
                              )}
                          </div>
                          {isAuthenticated && resumes.data && (
                            <details>
                              <summary>
                                {best?.matched.length
                                  ? best.score + '% keyword coverage · ' + best.candidate.title
                                  : 'Compare resumes'}
                              </summary>
                              {match ? (
                                <div className="mt-2 grid gap-2 rounded bg-primary-50 p-4">
                                  <label>Compare active versions
                                    <select
                                      className="mt-1 block w-full rounded border border-primary-200 bg-white p-2"
                                      value={match.candidate.versionId}
                                      onChange={e => compare({ ...comparisons, [j.id]: e.target.value })}
                                    >
                                      {matches.map(({ candidate, score }) => (
                                        <option key={candidate.versionId} value={candidate.versionId}>
                                          {candidate.title} · v{candidate.version} · {score}%
                                          {candidate === best.candidate && score > 0 && ' · Recommended'}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  <span>Matched · {match.matched.join(', ') || 'None'}</span>
                                  <span>Missing · {match.missing.join(', ') || 'None'}</span>
                                  <span className="text-xs">Estimated share of detected job keywords in your skills. This does not predict hiring outcomes or distinguish required skills from preferences.</span>
                                  {!existing && (
                                    <button className="justify-self-start font-semibold underline"
                                      disabled={save.isPending || !tracked.isSuccess}
                                      onClick={() => save.mutate({ job: j, resumeVersionId: match.candidate.versionId })}>
                                      Save job with this version
                                    </button>
                                  )}
                                </div>
                              ) : resumes.data.some(item => item.active) ? (
                                <span>No recognized job keywords for comparison.</span>
                              ) : (
                                <Link className="underline" to="/resumes">Add an active resume to compare skills</Link>
                              )}
                            </details>
                          )}
                          {(description || skills.length > 0) && (
                            <details>
                              <summary>Job details</summary>
                              {skills.length > 0 && (
                                <p>Skills: {skills.join(', ')}</p>
                              )}
                              <p className="whitespace-pre-line wrap-anywhere">
                                {description}
                              </p>
                            </details>
                          )}
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div className="board-state">
                    <BriefcaseBusiness />
                    <h3>
                      {term || company || Object.keys(filters).length
                        ? 'No matching openings'
                        : 'Awaiting the first openings'}
                    </h3>
                    <p>
                      {term || company || Object.keys(filters).length
                        ? 'Try another role, location, or company.'
                        : 'Matched jobs appear here after collection.'}
                    </p>
                  </div>
                )}
                {data && (page > 0 || data.total > (page + 1) * 20) && (
                  <div className="pager">
                    <button disabled={!page} onClick={() => setPage(page - 1)}>
                      Previous
                    </button>
                    <span>Page {page + 1}</span>
                    <button
                      disabled={data.total <= (page + 1) * 20}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="list-heading">
                  <h2>Recent changes</h2>
                </div>
                {!isAuthenticated ? (
                  <div className="board-state">
                    <Link to="/login">Sign in to view activity ↗</Link>
                  </div>
                ) : changes.isError ? (
                  <button onClick={() => changes.refetch()}>
                    Retry activity
                  </button>
                ) : changes.isPending ? (
                  <p>Loading activity…</p>
                ) : changes.data?.length ? (
                  changes.data.map((c, i) => (
                    <article className="job-row" key={i}>
                      <small>
                        {c.event_type} · {c.created_at} UTC
                      </small>
                      <h3>
                        <a href={c.url}>{c.title}</a>
                      </h3>
                      {c.company_name}
                    </article>
                  ))
                ) : (
                  <div className="board-state">No changes recorded yet.</div>
                )}
              </>
            )}
          </div>
          <aside className="watch">
            <header>
              <Building2 size={20} />
              <h2>Watchlist</h2>
            </header>
            {data?.companies.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setCompany(String(c.id));
                  setPage(0);
                  setTab('Openings');
                }}
              >
                <span className="monogram">{c.name.slice(0, 1)}</span>
                {c.name}
                <ArrowUpRight size={14} />
              </button>
            ))}
            <dl>
              <dt>Source</dt>
              <dd>Workday · Greenhouse · Lever · LinkedIn</dd>
              <dt>Last completed run</dt>
              <dd>{data?.lastRun ? data.lastRun + ' UTC' : '—'}</dd>
            </dl>
            <RefreshJobs admin={user?.role === 'ADMIN'} />
            {user?.role === 'ADMIN' && (
              <Link to="/operations">Manage collection ↗</Link>
            )}
          </aside>
        </section>
      </div>
    </div>
  );
}
