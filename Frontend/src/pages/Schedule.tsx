import { useState, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import api from '../api/config';

type Kind = 'interview' | 'task';
type Item = {
  id?: string;
  kind: Kind;
  applicationId: string;
  title: string;
  type: string;
  status: string;
  scheduledAt: string;
  duration: number;
  reminder: number;
  repeat: number;
  meetingLink: string;
  interviewer: string;
  priority: string;
  notes: string;
  questions: string;
  feedback: string;
  result: string;
};
type Job = { id: string; company: string; title: string };
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function local(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
const types = {
  interview: [
    'Recruiter screening',
    'HR',
    'Assessment',
    'Technical',
    'System design',
    'Managerial',
    'Final',
  ],
  task: [
    'Recruiter follow-up',
    'Assessment',
    'Interview preparation',
    'Thank-you email',
    'Status check',
    'Other',
  ],
};
const statuses = {
  interview: ['Scheduled', 'Rescheduled', 'Cancelled', 'Completed'],
  task: ['Open', 'Completed', 'Cancelled'],
};
const button =
  'cursor-pointer rounded-md border border-primary-300 px-3 py-2 text-sm hover:bg-primary-100';
const field =
  'block w-full rounded-md border border-primary-200 p-2 mt-1 text-sm';
const display = (time: string) =>
  new Date(time).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
function blank(kind: Kind, date: Date): Item {
  return {
    kind,
    applicationId: '',
    title: '',
    type: types[kind][0],
    status: statuses[kind][0],
    scheduledAt: date.toISOString(),
    duration: 60,
    reminder: 60,
    repeat: 0,
    meetingLink: '',
    interviewer: '',
    priority: 'Normal',
    notes: '',
    questions: '',
    feedback: '',
    result: '',
  };
}
function isActive(item: Item) {
  return !['Completed', 'Cancelled'].includes(item.status);
}
export default function Schedule() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [day, setDay] = useState('');
  const [edit, setEdit] = useState<Item | null>(null);
  const [filter, setFilter] = useState('All');
  const jobs = useQuery({
    queryKey: ['applications', user?.id],
    queryFn: async () => (await api.get<Job[]>('/applications')).data,
  });
  const key = ['schedule', user?.id];
  const items = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Item[]>('/schedule')).data,
    refetchInterval: 60000,
  });
  const save = useMutation({
    mutationFn: async ({ item, remove }: { item: Item; remove?: boolean }) => {
      if (remove) return api.delete('/schedule/' + item.id);
      if (item.id) return api.put('/schedule/' + item.id, item);
      return api.post('/schedule', item);
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
      setEdit(null);
    },
  });
  const all = items.data || [];
  const reminders = all.filter(
    (item) =>
      isActive(item) &&
      item.reminder !== -1 &&
      Date.parse(item.scheduledAt) - item.reminder * 60000 <= now &&
      (item.kind === 'task' ||
        Date.parse(item.scheduledAt) + item.duration * 60000 > now),
  );
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const dateKey = (item: Item) =>
    local(new Date(item.scheduledAt)).slice(0, 10);
  const visible = all.filter((item) => {
    if (day && dateKey(item) !== day) return false;
    if (filter === 'Upcoming')
      return isActive(item) && Date.parse(item.scheduledAt) >= now;
    if (filter === 'Past') return Date.parse(item.scheduledAt) < now;
    if (filter === 'Tasks') return item.kind === 'task';
    if (filter === 'Interviews') return item.kind === 'interview';
    return filter === 'All' || item.status === filter;
  });
  const shift = (step: number) => {
    setMonth(new Date(month.getFullYear(), month.getMonth() + step, 1));
    setDay('');
  };
  return (
    <main className="mx-auto max-w-6xl px-5 py-10 text-primary-900">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-semibold tracking-tight">Schedule</h1>
        <div className="flex gap-2">
          {(['task', 'interview'] as Kind[]).map((kind) => (
            <button
              className={button}
              disabled={!jobs.data?.length}
              key={kind}
              onClick={() =>
                setEdit(
                  blank(
                    kind,
                    day
                      ? new Date(day + 'T09:00')
                      : new Date(Date.now() + 3600000),
                  ),
                )
              }
            >
              + Add {kind}
            </button>
          ))}
        </div>
      </header>
      <p className="my-3 text-sm">
        Times shown in {localZone}. Reminders appear here while this page is
        open.
      </p>
      {jobs.isError || items.isError ? (
        <p role="alert">
          Could not load schedule.{' '}
          <button
            className={button}
            onClick={() => {
              jobs.refetch();
              items.refetch();
            }}
          >
            Retry
          </button>
        </p>
      ) : jobs.isPending || items.isPending ? (
        <p>Loading schedule…</p>
      ) : !jobs.data?.length ? (
        <Link className="underline" to="/applications">
          Add a job to schedule an interview or follow-up →
        </Link>
      ) : null}
      {reminders.length > 0 && (
        <section
          aria-live="polite"
          className="my-4 rounded-lg bg-amber-50 p-4 text-amber-900"
        >
          <h2 className="font-semibold">Reminders</h2>
          {reminders.map((item) => (
            <button
              key={item.id}
              className="block text-left underline"
              onClick={() => setEdit(item)}
            >
              {item.title} · {display(item.scheduledAt)}
            </button>
          ))}
        </section>
      )}
      <div className="mt-6 grid items-start gap-6 md:grid-cols-[330px_1fr]">
        <section className="rounded-xl bg-primary-50 p-4">
          <div className="mb-4 flex items-center justify-between">
            <button
              className={button}
              aria-label="Previous month"
              onClick={() => shift(-1)}
            >
              ←
            </button>
            <h2 className="font-semibold">
              {month.toLocaleDateString(undefined, {
                month: 'long',
                year: 'numeric',
              })}
            </h2>
            <button
              className={button}
              aria-label="Next month"
              onClick={() => shift(1)}
            >
              →
            </button>
          </div>
          <div className="grid grid-cols-7 text-center text-sm">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => (
              <span key={w} className="text-xs">
                {w}
              </span>
            ))}
            {Array.from({ length: days }, (_, i) => {
              const iso = local(
                new Date(month.getFullYear(), month.getMonth(), i + 1),
              ).slice(0, 10);
              const count = all.filter((x) => dateKey(x) === iso).length;
              return (
                <button
                  key={iso}
                  aria-label={iso + ' · ' + count + ' items'}
                  aria-pressed={day === iso}
                  style={
                    i === 0
                      ? { gridColumnStart: month.getDay() + 1 }
                      : undefined
                  }
                  className={
                    'my-1 cursor-pointer rounded-md py-2 ' +
                    (day === iso
                      ? 'bg-primary-800 text-white'
                      : count
                        ? 'bg-primary-200 font-bold'
                        : 'hover:bg-primary-100')
                  }
                  onClick={() => setDay(day === iso ? '' : iso)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <button className="mt-2 text-sm underline" onClick={() => setDay('')}>
            Show all dates
          </button>
        </section>
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-semibold">
              {day || 'All dates'} · {visible.length}
            </h2>
            <select
              aria-label="Filter schedule"
              className={button}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {[
                'All',
                'Upcoming',
                'Past',
                'Interviews',
                'Tasks',
                'Rescheduled',
                'Completed',
                'Cancelled',
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          {!visible.length && !items.isPending && !items.isError && (
            <p>No items in this view.</p>
          )}
          {visible.map((item) => {
            const job = jobs.data?.find((x) => x.id === item.applicationId);
            return (
              <article
                key={item.id}
                className="mb-3 rounded-lg border border-primary-200 p-4 wrap-anywhere"
              >
                <p className="text-sm">
                  {display(item.scheduledAt)} ·{' '}
                  {item.kind === 'interview'
                    ? item.duration + ' min'
                    : item.priority + ' priority'}{' '}
                  · {item.status}
                </p>
                <h3 className="mt-1 text-lg font-semibold">{item.title}</h3>
                <p className="text-sm">
                  {item.type} · {job?.company} · {job?.title}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button className={button} onClick={() => setEdit(item)}>
                    View or edit
                  </button>
                  {item.kind === 'task' && isActive(item) && (
                    <button
                      className={button}
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate({ item: { ...item, status: 'Completed' } })
                      }
                    >
                      Mark complete
                    </button>
                  )}
                  {item.meetingLink && (
                    <a
                      className="underline"
                      href={item.meetingLink}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Join meeting ↗
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      </div>
      {edit && (
        <dialog
          ref={(node) => {
            if (node && !node.open) node.showModal();
          }}
          className="m-auto max-h-[92vh] w-xl max-w-[95vw] overflow-y-auto rounded-xl p-6 text-primary-900 backdrop:bg-black/40"
          onCancel={(e) => {
            e.preventDefault();
            if (!save.isPending) setEdit(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              const item = {
                ...edit,
                ...data,
                scheduledAt: new Date(String(data.scheduledAt)).toISOString(),
                timeZone: localZone,
                reminder: Number(data.reminder),
                duration: Number(data.duration || 60),
                repeat: Number(data.repeat || 0),
              };
              save.mutate({ item });
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-semibold capitalize">{edit.kind}</h2>
              <button
                type="button"
                disabled={save.isPending}
                onClick={() => setEdit(null)}
              >
                Close
              </button>
            </div>
            <div className="my-5 grid gap-3 text-sm sm:grid-cols-2">
              <label className="col-span-full">
                Job
                <select
                  required
                  className={field}
                  name="applicationId"
                  defaultValue={edit.applicationId}
                >
                  <option value="">Choose a job</option>
                  {jobs.data?.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.company} · {j.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="col-span-full">
                Title
                <input
                  required
                  maxLength={200}
                  className={field}
                  name="title"
                  defaultValue={edit.title}
                />
              </label>
              <label>
                Type
                <select name="type" className={field} defaultValue={edit.type}>
                  {types[edit.kind].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  name="status"
                  className={field}
                  defaultValue={edit.status}
                >
                  {statuses[edit.kind].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                When · {localZone}
                <input
                  required
                  type="datetime-local"
                  name="scheduledAt"
                  className={field}
                  defaultValue={local(new Date(edit.scheduledAt))}
                />
              </label>
              <label>
                Reminder
                <select
                  name="reminder"
                  className={field}
                  defaultValue={edit.reminder}
                >
                  {[-1, 0, 15, 60, 1440].map((v) => (
                    <option key={v} value={v}>
                      {v === -1
                        ? 'Off'
                        : v === 0
                          ? 'At due time'
                          : v + ' minutes before'}
                    </option>
                  ))}
                </select>
              </label>
              {edit.kind === 'task' ? (
                <>
                  <label>
                    Priority
                    <select
                      className={field}
                      name="priority"
                      defaultValue={edit.priority}
                    >
                      {['Normal', 'High', 'Low'].map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Repeat on completion
                    <select
                      className={field}
                      name="repeat"
                      defaultValue={edit.repeat}
                    >
                      <option value="0">Never</option>
                      <option value="1">Daily</option>
                      <option value="7">Weekly</option>
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Minutes
                    <input
                      required
                      type="number"
                      min="1"
                      max="1440"
                      className={field}
                      name="duration"
                      defaultValue={edit.duration}
                    />
                  </label>
                  <label>
                    Interviewer
                    <input
                      name="interviewer"
                      className={field}
                      defaultValue={edit.interviewer}
                    />
                  </label>
                  <label className="col-span-full">
                    Meeting link
                    <input
                      type="url"
                      name="meetingLink"
                      className={field}
                      defaultValue={edit.meetingLink}
                    />
                  </label>
                  <label className="col-span-full">
                    Questions & coding problems
                    <textarea
                      name="questions"
                      className={field}
                      defaultValue={edit.questions}
                    />
                  </label>
                  <label>
                    Result
                    <input
                      name="result"
                      className={field}
                      defaultValue={edit.result}
                    />
                  </label>
                  <label>
                    Feedback
                    <textarea
                      name="feedback"
                      className={field}
                      defaultValue={edit.feedback}
                    />
                  </label>
                </>
              )}
              <label className="col-span-full">
                Preparation & notes
                <textarea
                  name="notes"
                  className={field}
                  defaultValue={edit.notes}
                />
              </label>
            </div>
            <div className="flex justify-between">
              <button disabled={save.isPending} className={button}>
                Save {edit.kind}
              </button>
              {edit.id && (
                <button
                  type="button"
                  className="text-red-700"
                  disabled={save.isPending}
                  onClick={() => {
                    if (confirm('Delete this ' + edit.kind + '?'))
                      save.mutate({ item: edit, remove: true });
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </form>
        </dialog>
      )}
    </main>
  );
}
