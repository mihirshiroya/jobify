import { useQuery, useMutation } from '@tanstack/react-query';
import api from '../api/config';
import './board.css';
type OperationsData = {
  enabled: boolean;
  targets: { id: number; code: string; keywords: string; company_name: string; location_text: string; is_active: number }[];
  runs: {
    id: number;
    company_name: string;
    platform: string;
    status: string;
    outcome: string;
    items_new: number;
    items_seen: number;
    started_at: string;
    error_message: string | null;
  }[];
  review: {
    id: number;
    title: string;
    listed_company_name: string;
    company_name: string;
    company_id: number;
  }[];
};
export default function Operations() {
  const ops = useQuery({
    queryKey: ['operations'],
    queryFn: async () => (await api.get<OperationsData>('/tracker/operations')).data,
    refetchInterval: 10000,
  });
  const save = useMutation({
    mutationFn: ({
      path,
      body,
      method = 'post',
    }: {
      path: string;
      body?: object;
      method?: 'post' | 'patch';
    }) => api[method]('/tracker' + path, body),
    onSuccess: () => {
      void ops.refetch();
    },
  });
  const data = ops.data;
  return (
    <div className="board ops">
      <div className="board-wrap">
        <h1>Collection desk</h1>
        {ops.isError ? (
          <button onClick={() => ops.refetch()}>Retry loading collection</button>
        ) : !data ? (
          <p>Loading collection…</p>
        ) : (
          <>
            <h2>Company watchlist</h2>
            {!data.enabled && <p>Live collection is switched off on this server.</p>}
            <form onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              save.mutate({ path: '/targets', body: Object.fromEntries(new FormData(form)) },
                { onSuccess: () => form.reset() });
            }} className="flex flex-wrap gap-2 my-4">
              <select name="platform" aria-label="Platform" className="border rounded p-2">
                <option value="greenhouse">Greenhouse</option>
                <option value="lever">Lever</option>
              </select>
              <input className="border rounded p-2" name="company" aria-label="Company name" placeholder="Company name" required maxLength={120} />
              <input className="border rounded p-2" name="board" aria-label="Board token" placeholder="Board token, e.g. acme" required maxLength={100} pattern="[A-Za-z0-9_\-]+" />
              <button disabled={save.isPending}>Add board</button>
            </form>
            {save.isError && <p role="alert">Could not save. Check the board token, duplicates or cooldowns.</p>}
            <ul>
              {data.targets.map((t) => (
                <li key={t.id}>
                  <strong>{t.company_name}</strong> · {t.code} / {t.keywords} · {t.location_text} ·{' '}
                  {t.is_active ? 'Active' : 'Paused'}{' '}
                  <button
                    disabled={save.isPending}
                    onClick={() =>
                      save.mutate({
                        path: '/targets/' + t.id,
                        method: 'patch',
                        body: { active: !t.is_active },
                      })
                    }
                  >
                    {t.is_active ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    disabled={!t.is_active || !data.enabled || save.isPending}
                    onClick={() => save.mutate({ path: '/targets/' + t.id + '/run' })}
                  >
                    Run now
                  </button>
                </li>
              ))}
            </ul>
            <h2>Collection history</h2>
            {data.runs.length ? (
              <ul>
                {data.runs.map((r) => (
                  <li key={r.id}>
                    <strong>{r.company_name}</strong> · {r.platform} · {r.status} · {r.started_at} UTC
                    <p>
                      {r.items_seen} seen · {r.items_new} new ·{' '}
                      {r.error_message || r.outcome?.replaceAll('_', ' ')}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No runs recorded.</p>
            )}
            <h2>Match review</h2>
            {data.review.length ? (
              <ul>
                {data.review.map((r) => (
                  <li key={r.id + '-' + r.company_id}>
                    {r.title} · {r.listed_company_name}{' '}
                    <button
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate({
                          path: '/companies/' + r.company_id + '/aliases',
                          body: { alias: r.listed_company_name },
                        })
                      }
                    >
                      Accept alias for {r.company_name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No uncertain matches.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
