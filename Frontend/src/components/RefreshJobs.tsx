import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import api from '../api/config';

type Target = { company: string; runId?: number; message?: string };
type Run = { id: number; status: string; items_new: number; error_message?: string };

export default function RefreshJobs({ admin }: { admin: boolean }) {
  const client = useQueryClient();
  const current = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => () => current.current?.abort(), []);

  async function refresh() {
    if (current.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    current.current = controller;
    setBusy(true);
    setMessage(admin ? 'Checking Workday feeds…' : 'Loading saved openings…');
    try {
      let summary = 'Saved openings refreshed.';
      if (admin) {
        const { data: targets } = await api.post<Target[]>('/tracker/refresh', {}, { signal });
        const ids = targets.flatMap(target => target.runId ? [target.runId] : []);
        let runs: Run[] = [];
        while (ids.length && !signal.aborted) {
          const result = await api.get<Run[]>('/tracker/refresh/status', {
            params: { ids: ids.join(',') }, signal,
          });
          runs = result.data;
          if (!runs.some(run => run.status === 'running')) break;
          await new Promise(resolve => setTimeout(resolve, 2500));
        }
        summary = targets.map(target => {
          const run = runs.find(row => row.id === target.runId);
          const outcome = target.message || (run?.status === 'success'
            ? run.items_new + ' new'
            : run?.error_message || run?.status || 'Status unavailable');
          return target.company + ' · ' + outcome;
        }).join(' / ');
      }
      if (signal.aborted) return;
      await Promise.all(['feed', 'changes', 'operations'].map(key =>
        client.invalidateQueries({ queryKey: [key] }, { throwOnError: true }),
      ));
      if (!signal.aborted) setMessage(summary);
    } catch {
      if (!signal.aborted) setMessage('Couldn’t confirm the refresh. Try again.');
    } finally {
      current.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  return <div className="refresh-jobs">
    <button type="button" disabled={busy} onClick={refresh}>
      <RefreshCw size={15} aria-hidden="true" />
      {busy ? 'Refreshing…' : admin ? 'Refresh all feeds' : 'Refresh listings'}
    </button>
    <small role="status">{message}</small>
  </div>;
}
