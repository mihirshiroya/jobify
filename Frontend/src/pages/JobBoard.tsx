import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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

type Job = {
  id: number;
  title: string;
  company_name: string;
  url: string;
  location_raw: string | null;
  posted_date: string | null;
  platform: string;
  detail_json: string | null;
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

export default function JobBoard() {
  const { isAuthenticated, user } = useAuth();
  const [tab, setTab] = useState('Openings');
  const [term, setTerm] = useState('');
  const [company, setCompany] = useState('');
  const [page, setPage] = useState(0);
  const feed = useQuery({
    queryKey: ['feed', term, company, page],
    refetchInterval: 60000,
    queryFn: async ({ signal }) =>
      (await api.get<Feed>('/tracker/feed', { params: { q: term, company, page }, signal })).data,
  });
  const changes = useQuery({
    queryKey: ['changes'],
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
                <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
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
                  data.jobs.map((j) => (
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
                          {j.location_raw || 'Location unavailable'} · {j.platform}
                          {j.posted_date && ' · ' + j.posted_date}
                        </p>
                        {j.detail_json && (
                          <details>
                            <summary>Job details</summary>
                            <p>{JSON.parse(j.detail_json).description_text}</p>
                          </details>
                        )}
                      </div>
                    </article>
                  ))
                ) : (
                  <div className="board-state">
                    <BriefcaseBusiness />
                    <h3>
                      {term || company ? 'No matching openings' : 'Awaiting the first openings'}
                    </h3>
                    <p>
                      {term || company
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
                  <button onClick={() => changes.refetch()}>Retry activity</button>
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
              <dd>Workday</dd>
              <dt>Last completed run</dt>
              <dd>{data?.lastRun ? data.lastRun + ' UTC' : '—'}</dd>
            </dl>
            <RefreshJobs admin={user?.role === 'ADMIN'} />
            {user?.role === 'ADMIN' && <Link to="/operations">Manage collection ↗</Link>}
          </aside>
        </section>
      </div>
    </div>
  );
}
