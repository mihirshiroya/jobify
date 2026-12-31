import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import api from '../api/config';
import { useAuth } from '../hooks/useAuth';
type Row = {
  name: string;
  applied: number;
  interviews: number;
  offers: number;
};
type Metrics = {
  summary: Record<string, number>;
  responseDays: number | null;
  stageDays: { stage: string; days: number }[];
  groups: Record<string, Row[]>;
};
const dimensions = {
  company: 'Company',
  platform: 'Platform',
  title: 'Role',
  resumeTitle: 'Resume version',
  month: 'Month',
  week: 'Week starting Monday',
};
function csv(rows: Row[]) {
  const safe = (v: string) =>
    '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"';
  const blob = new Blob(
    [
      [
        'Group,Submitted,Interviews,Offers',
        ...rows.map((r) =>
          [safe(r.name), r.applied, r.interviews, r.offers].join(','),
        ),
      ].join('\r\n'),
    ],
    { type: 'text/csv;charset=utf-8' },
  );
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'jobify-outcomes.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export default function Analytics() {
  const { user } = useAuth();
  const [dimension, setDimension] =
    useState<keyof typeof dimensions>('company');
  const { data, isError } = useQuery({
    queryKey: ['analytics', user?.id],
    queryFn: async () =>
      (await api.get<Metrics>('/applications/analytics')).data,
  });
  const { data: total } = useQuery({
    queryKey: ['feed-count'],
    queryFn: async () => (await api.get('/tracker/feed')).data.total,
  });
  if (!data)
    return (
      <p className="p-8">
        {isError ? 'Unable to load your analytics.' : 'Loading outcomes…'}
      </p>
    );
  const { summary, groups, responseDays, stageDays } = data;
  const rows = groups[dimension];
  const rate = (n: number) =>
    summary.applied ? Math.round((100 * n) / summary.applied) + '%' : '—';
  return (
    <div className="bg-[#f6f6f0] text-[#153f34] min-h-screen p-5 md:p-10">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between flex-wrap gap-4 mb-7">
          <h1 className="text-4xl tracking-tight font-semibold">
            Career analytics
          </h1>
          <button
            className="print:hidden border rounded-md px-4 py-2"
            onClick={() => window.print()}
          >
            Print / Save PDF
          </button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Object.entries({ 'Active listings': total ?? '—', ...summary }).map(
            ([label, value]) => (
              <div
                key={label}
                className="bg-white border border-stone-200 rounded-xl p-4"
              >
                <span className="capitalize">{label}</span>
                <div className="text-3xl font-semibold mt-2">{value}</div>
              </div>
            ),
          )}
        </div>
        <section className="rounded-xl bg-[#153f34] text-white print:text-black p-6 my-5">
          <h2 className="text-xl font-semibold mb-2">Submission outcomes</h2>
          <p className="text-sm mb-4">
            Based on stages you recorded. Average time to first response{' '}
            {responseDays === null ? 'unavailable' : responseDays + ' days'}.
          </p>
          {['screened', 'interviews', 'offers'].map((stage) => (
            <div
              key={stage}
              className="grid grid-cols-[6rem_1fr_3rem] gap-3 items-center my-2 capitalize"
            >
              <span>{stage}</span>
              <div className="rounded-full bg-white/20 h-2">
                <div
                  className="bg-lime-300 h-full rounded-full"
                  style={{ width: summary.applied ? rate(summary[stage]) : 0 }}
                />
              </div>
              <span>{rate(summary[stage])}</span>
            </div>
          ))}
        </section>
        <section className="rounded-xl bg-white border border-stone-200 p-5">
          <div className="flex gap-4 items-center justify-between flex-wrap mb-4">
            <h2 className="text-xl font-semibold">
              Submissions by{' '}
              <select
                className="border rounded px-2 py-1"
                aria-label="Group by"
                value={dimension}
                onChange={(e) =>
                  setDimension(e.target.value as keyof typeof dimensions)
                }
              >
                {Object.entries(dimensions).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </h2>
            <button
              disabled={!rows.length}
              className="print:hidden underline disabled:opacity-40"
              onClick={() => csv(rows)}
            >
              Download CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="text-left w-full text-sm">
              <thead>
                <tr>
                  {[
                    dimensions[dimension],
                    'Submitted',
                    'Interviews',
                    'Offers',
                  ].map((h) => (
                    <th key={h} className="p-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr className="border-t border-stone-200" key={r.name}>
                    {[r.name, r.applied, r.interviews, r.offers].map(
                      (value, i) => (
                        <td className="p-2" key={i}>
                          {value}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && (
            <p className="my-6">
              Record your first submission in Applications to compare outcomes.
            </p>
          )}
        </section>
        {stageDays.length > 0 && (
          <section className="my-6">
            <h2 className="font-semibold text-xl mb-3">
              Average days per stage
            </h2>
            <div className="flex gap-3 flex-wrap">
              {stageDays.map((s) => (
                <span className="rounded-lg bg-white p-3" key={s.stage}>
                  {s.stage} · {s.days} days
                </span>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
