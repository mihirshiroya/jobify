import { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../api/config';
import { useAuth } from '../hooks/useAuth';

const stages = [
  'Saved',
  'Preparing',
  'Applied',
  'Acknowledged',
  'Screening',
  'Assessment',
  'Interview',
  'Final Decision',
  'Offer',
  'Accepted',
  'Declined',
  'Rejected',
  'Withdrawn',
  'Closed',
  'No Response',
  'Expired',
  'On Hold',
];
const fields = {
  title: 'Job title',
  company: 'Company',
  url: 'Job URL',
  platform: 'Platform',
  location: 'Location',
  collection: 'Collection',
  priority: 'Priority',
  salary: 'Salary expectation',
  recruiter: 'Recruiter',
  followUp: 'Next follow-up',
  tags: 'Tags',
  notes: 'Notes',
  coverLetter: 'Cover letter',
  description: 'Job description',
};
type Entry = Partial<Record<keyof typeof fields, string>> & {
  id?: string;
  status: string;
  resumeVersionId?: string;
  resumeTitle?: string;
  appliedAt?: string;
};
type Resume = { versionId: string; title: string; version: number };
type Event = {
  sequence: number;
  timestamp: string;
  eventType: string;
  newStatus: string;
  previousStatus: string;
  notes: string;
  source: string;
};
const fieldStyle =
  'block w-full rounded-md bg-white border border-primary-200 p-2 mt-1 text-sm';
const button =
  'rounded-md border border-primary-300 px-3 py-2 text-sm hover:bg-primary-100 cursor-pointer';

export default function Applications() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const saved = params.get('view') === 'saved';
  const [editing, setEditing] = useState<Entry | null>(null);
  const [search, setSearch] = useState('');
  const key = ['applications', user?.id];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Entry[]>('/applications')).data,
  });
  const resumes = useQuery({
    queryKey: ['resume-options', user?.id],
    enabled: !!editing,
    queryFn: async () => (await api.get<Resume[]>('/resumes')).data,
  });
  const timeline = useQuery({
    queryKey: ['timeline', user?.id, editing?.id],
    enabled: !!editing?.id,
    queryFn: async () =>
      (await api.get<Event[]>('/applications/' + editing?.id + '/timeline'))
        .data,
  });
  const mutation = useMutation({
    mutationFn: async ({
      entry,
      remove = false,
    }: {
      entry: Entry;
      remove?: boolean;
    }) => {
      const path = '/applications/' + entry.id;
      if (remove) await api.delete(path);
      else if (entry.id) await api.put(path, entry);
      else await api.post('/applications', entry);
    },
    onSuccess: async (_, { entry, remove }) => {
      await client.invalidateQueries({ queryKey: key });
      if (saved && entry.status !== 'Saved' && !remove) setParams({});
      setEditing(null);
    },
  });
  const all = query.data || [];
  const filtered = all.filter((x) =>
    [x.company, x.title, x.collection, x.tags, x.priority]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const count = (stage: string) => all.filter((x) => x.status === stage).length;
  const columns = saved
    ? ['Saved']
    : stages.filter(
        (stage) =>
          [
            'Saved',
            'Preparing',
            'Applied',
            'Screening',
            'Assessment',
            'Interview',
            'Offer',
            'Rejected',
            'Withdrawn',
          ].includes(stage) || count(stage) > 0,
      );
  return (
    <main className="mx-auto max-w-7xl px-5 py-10 text-primary-900">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-semibold tracking-tight">
          {saved ? 'Saved jobs' : 'Applications'}
        </h1>
        <div className="flex gap-3">
          <button
            className={button}
            onClick={() => setParams(saved ? {} : { view: 'saved' })}
          >
            {saved ? 'View board' : 'Saved jobs'}
          </button>
          <button
            className="cursor-pointer rounded-md bg-primary-800 px-4 py-2 text-sm text-white"
            onClick={() =>
              setEditing({ status: saved ? 'Saved' : 'Preparing' })
            }
          >
            + Add job
          </button>
        </div>
      </header>
      <div className="my-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {Object.entries({
          Applications: all.length - count('Saved'),
          Saved: count('Saved'),
          Submitted: all.filter((x) => x.appliedAt).length,
          Active: all.filter((x) =>
            [
              'Preparing',
              'Applied',
              'Acknowledged',
              'Screening',
              'Assessment',
              'Interview',
              'Final Decision',
              'Offer',
            ].includes(x.status),
          ).length,
          Interviews: count('Interview'),
          Offers: count('Offer'),
          Rejected: count('Rejected'),
          'Follow-ups': all.filter((x) => x.followUp).length,
        }).map(([label, n]) => (
          <span key={label}>
            <b>{n}</b> {label}
          </span>
        ))}
      </div>
      <input
        className={fieldStyle + ' max-w-md'}
        aria-label="Search jobs"
        placeholder="Search role, company, collection, priority or tag"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {query.isPending ? (
        <p>Loading…</p>
      ) : query.isError ? (
        <button onClick={() => query.refetch()}>Retry loading jobs</button>
      ) : (
        <div className="mt-6 flex gap-3 overflow-x-auto pb-6">
          {columns.map((stage) => {
            const jobs = filtered.filter((x) => x.status === stage);
            return (
              <section
                key={stage}
                className={
                  'shrink-0 rounded-xl bg-primary-50 p-3 ' +
                  (saved ? 'w-full' : 'w-64')
                }
              >
                <h2 className="mb-4 flex justify-between font-semibold">
                  {stage}
                  <span>{jobs.length}</span>
                </h2>
                {!jobs.length && (
                  <p className="text-sm text-primary-600">No jobs here yet.</p>
                )}
                {jobs.map((job) => (
                  <button
                    key={job.id}
                    className="mb-3 block w-full cursor-pointer rounded-lg border border-primary-100 bg-white p-4 text-left wrap-anywhere shadow-sm hover:border-primary-400"
                    onClick={() => setEditing(job)}
                  >
                    <small>{job.company}</small>
                    <h3 className="mb-2 font-semibold">{job.title}</h3>
                    <p className="text-xs text-primary-600">
                      {[job.collection, job.priority, job.resumeTitle]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {job.followUp && (
                      <p className="mt-2 text-xs">Follow up {job.followUp}</p>
                    )}
                    <span className="mt-3 block text-xs underline">
                      Edit or move →
                    </span>
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {editing && (
        <dialog
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          aria-label="Job details"
          className="m-auto max-h-[92vh] w-xl max-w-[95vw] overflow-y-auto rounded-xl p-6 text-primary-900 backdrop:bg-black/40"
          onCancel={(e) => {
            e.preventDefault();
            if (!mutation.isPending) setEditing(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              mutation.mutate({
                entry: {
                  ...editing,
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                },
              });
            }}
          >
            <div className="flex justify-between gap-4">
              <h2 className="text-2xl font-semibold">
                {editing.id ? 'Job details' : 'Add job'}
              </h2>
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => setEditing(null)}
              >
                Close
              </button>
            </div>
            {editing.url && (
              <a
                href={editing.url}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Open posting ↗
              </a>
            )}
            <div className="mt-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <label>
                Stage
                <select
                  className={fieldStyle}
                  value={editing.status}
                  onChange={(e) =>
                    setEditing({ ...editing, status: e.target.value })
                  }
                >
                  {stages.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              {editing.appliedAt ? (
                <p>
                  Applied {new Date(editing.appliedAt).toLocaleDateString()}{' '}
                  with {editing.resumeTitle}
                </p>
              ) : (
                <label>
                  Resume version
                  <select
                    name="resumeVersionId"
                    className={fieldStyle}
                    required={editing.status === 'Applied'}
                    defaultValue={editing.resumeVersionId || ''}
                    key={resumes.dataUpdatedAt}
                  >
                    <option value="">Choose a resume</option>
                    {editing.resumeVersionId &&
                      !resumes.data?.some(
                        (r) => r.versionId === editing.resumeVersionId,
                      ) && (
                        <option value={editing.resumeVersionId}>
                          {editing.resumeTitle}
                        </option>
                      )}
                    {resumes.data?.map((r) => (
                      <option key={r.versionId} value={r.versionId}>
                        {r.title} · v{r.version}
                      </option>
                    ))}
                  </select>
                  <Link to="/resumes" className="underline">
                    Manage resumes
                  </Link>
                </label>
              )}
              {editing.status === 'Applied' && !editing.appliedAt && (
                <label className="col-span-full">
                  <input type="checkbox" required /> I submitted this
                  application using the selected resume.
                </label>
              )}
              {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => {
                const large = ['notes', 'coverLetter', 'description'].includes(
                  k,
                );
                return (
                  <label key={k} className={large ? 'col-span-full' : ''}>
                    {fields[k]}
                    {large ? (
                      <textarea
                        name={k}
                        className={fieldStyle}
                        defaultValue={editing[k]}
                      />
                    ) : (
                      <input
                        name={k}
                        className={fieldStyle}
                        type={
                          k === 'url'
                            ? 'url'
                            : k === 'followUp'
                              ? 'date'
                              : 'text'
                        }
                        defaultValue={editing[k]}
                        required={['company', 'title'].includes(k)}
                      />
                    )}
                  </label>
                );
              })}
              <label className="col-span-full">
                Add to timeline
                <input className={fieldStyle} name="eventNote" />
              </label>
            </div>
            <div className="my-5 flex justify-between">
              <button disabled={mutation.isPending} className={button}>
                Save changes
              </button>
              {editing.id && (
                <button
                  type="button"
                  disabled={mutation.isPending}
                  className="text-red-700"
                  onClick={() => {
                    if (confirm('Delete this job and its timeline?'))
                      mutation.mutate({ entry: editing, remove: true });
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </form>
          {editing.id && (
            <>
              <h3 className="font-semibold">Timeline</h3>
              {timeline.isError && (
                <button onClick={() => timeline.refetch()}>
                  Retry timeline
                </button>
              )}
              {timeline.data?.map((e) => (
                <div
                  className="border-b border-primary-100 py-3 text-sm wrap-anywhere"
                  key={e.sequence}
                >
                  <small>
                    {new Date(e.timestamp).toLocaleString()} · {e.source}
                  </small>
                  <p>
                    {e.eventType} ·{' '}
                    {e.previousStatus &&
                      e.previousStatus !== e.newStatus &&
                      e.previousStatus + ' → '}
                    {e.newStatus}
                  </p>
                  <p>{e.notes}</p>
                </div>
              ))}
            </>
          )}
        </dialog>
      )}
    </main>
  );
}
