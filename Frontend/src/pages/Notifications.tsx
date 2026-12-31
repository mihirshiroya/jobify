import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import api from '../api/config';
import { useAuth } from '../hooks/useAuth';

type Task = {
  id: string;
  title: string;
  scheduledAt: string;
  reminder: number;
  status: string;
};
type Change = {
  id: number;
  title: string;
  company_name: string;
  url: string;
  event_type: string;
  created_at: string;
};
type Job = {
  id: string;
  title: string;
  company: string;
  url: string;
  status: string;
  followUp?: string;
};

export default function Notifications() {
  const { user } = useAuth();
  const { data, isError } = useQuery({
    queryKey: ['alerts', user?.id],
    refetchInterval: 60000,
    queryFn: async () => {
      const [tasks, events, jobs] = await Promise.all([
        api.get<Task[]>('/schedule'),
        api.get<Change[]>('/tracker/events'),
        api.get<Job[]>('/applications'),
      ]);
      const now = Date.now();
      const upcoming = tasks.data.filter(
        (t) =>
          !['Completed', 'Cancelled'].includes(t.status) &&
          t.reminder >= 0 &&
          Date.parse(t.scheduledAt) - Math.max(1440, t.reminder) * 60000 <= now,
      );
      const saved = new Set(
        jobs.data
          .filter((j) => j.status === 'Saved' && j.url)
          .map((j) => j.url),
      );
      const followups = jobs.data.filter(
        (j) =>
          j.followUp &&
          Date.parse(j.followUp) <= now + 86400000 &&
          !['Withdrawn', 'Rejected', 'Closed', 'Accepted', 'Declined'].includes(
            j.status,
          ),
      );
      return {
        upcoming,
        followups,
        changes: events.data.map((e) => ({ ...e, saved: saved.has(e.url) })),
      };
    },
  });
  if (!data)
    return (
      <p className="p-8">
        {isError ? 'Unable to load notifications.' : 'Loading notifications…'}
      </p>
    );
  const card =
    'block rounded-xl border border-stone-200 bg-white p-4 my-3 hover:border-emerald-700';
  return (
    <div className="min-h-screen bg-[#f6f6f0] text-[#153f34] px-5 py-10">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-4xl font-semibold">Notifications</h1>
        <h2 className="mt-8 text-xl font-semibold">
          Overdue and next 24 hours
        </h2>
        {!data.upcoming.length && !data.followups.length && (
          <p className="py-4">No interviews or reminders due.</p>
        )}
        {data.upcoming.map((t) => (
          <Link className={card} key={t.id} to="/schedule">
            {t.title} · {t.status} · {new Date(t.scheduledAt).toLocaleString()}
          </Link>
        ))}
        {data.followups.map((j) => (
          <Link className={card} key={j.id} to="/applications">
            Follow up with {j.company} · {j.title} · {j.followUp}
          </Link>
        ))}
        <h2 className="mt-8 text-xl font-semibold">Latest job changes</h2>
        {!data.changes.length && <p className="py-4">No job changes yet.</p>}
        {data.changes.map((e) => (
          <Link
            key={e.id}
            to={e.saved ? '/applications?view=saved' : '/'}
            className={card}
          >
            <span className="text-sm uppercase tracking-wide">
              {e.saved ? 'Saved job · ' : ''}
              {e.event_type} · {e.created_at} UTC
            </span>
            <p className="font-medium">
              {e.title} · {e.company_name}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
