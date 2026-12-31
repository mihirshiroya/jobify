import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import api from '../api/config';
import { useAuth } from '../hooks/useAuth';

type Config = { available: boolean; modes: string[] };
type Resume = { id: string; title: string; version: number };
type Job = { id: string; title: string; company: string; description?: string };
const field =
  'mt-2 block w-full rounded-md border border-primary-200 bg-white p-3 text-sm';
const action =
  'rounded-md border border-primary-300 px-3 py-2 text-sm cursor-pointer hover:bg-primary-50 disabled:cursor-default disabled:opacity-50';

function Workspace() {
  const [mode, setMode] = useState('');
  const [context, setContext] = useState('');
  const [consent, setConsent] = useState(false);
  const [draft, setDraft] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const { user } = useAuth();
  const config = useQuery({
    queryKey: ['assistant-config'],
    queryFn: async () => (await api.get<Config>('/assistant')).data,
  });
  const resumes = useQuery({
    queryKey: ['resume-options', user?.id],
    queryFn: async () => (await api.get<Resume[]>('/resumes')).data,
  });
  const jobs = useQuery({
    queryKey: ['applications', user?.id],
    queryFn: async () => (await api.get<Job[]>('/applications')).data,
  });
  function update(text: string) {
    setContext(text);
    setConsent(false);
  }
  function append(text: string) {
    const value = [context, text].filter(Boolean).join('\n\n');
    if (value.length > 24000) {
      toast.error(
        'That would exceed 24,000 characters. Paste a shorter excerpt instead.',
      );
      return;
    }
    update(value);
  }
  const load = useMutation({
    mutationFn: async (id: string) =>
      (await api.get<{ preview: string }>('/resumes/' + id)).data.preview,
    onSuccess: (preview) =>
      preview
        ? append(preview)
        : toast.error('No preview available. Paste a resume excerpt instead.'),
  });
  const generate = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ draft: string }>(
          '/assistant',
          { mode, context, consent },
          { timeout: 50000 },
        )
      ).data.draft,
    onSuccess: (text) => {
      setDraft(text);
      setReviewed(false);
    },
    onSettled: () => setConsent(false),
    retry: false,
  });
  const busy = load.isPending || generate.isPending;
  return (
    <main className="mx-auto max-w-6xl px-5 py-10 text-primary-900">
      <h1 className="text-4xl font-semibold tracking-tight">
        Career assistant
      </h1>
      <p className="mt-3 max-w-2xl">
        Choose a task and prepare a short brief. Remove personal details before
        sharing. Nothing is added to your applications or sent to employers.
      </p>
      {config.isError ? (
        <button className={action} onClick={() => config.refetch()}>
          Retry loading assistant
        </button>
      ) : config.data && !config.data.available ? (
        <p
          role="status"
          className="mt-5 rounded-lg bg-amber-50 p-4 text-amber-900"
        >
          AI drafting is unavailable until an administrator configures OpenAI.
          You can still prepare your brief and write a draft manually.
        </p>
      ) : null}
      <div className="mt-7 grid gap-6 md:grid-cols-2">
        <form
          className="rounded-xl bg-primary-50 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft && !confirm('Replace your current draft with a new one?'))
              return;
            generate.mutate();
          }}
        >
          <fieldset disabled={busy} className="space-y-4">
            <legend className="text-xl font-semibold">Your brief</legend>
            <label className="block text-sm">
              Task
              <select
                className={field}
                required
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value);
                  setConsent(false);
                }}
              >
                <option value="">Choose a task</option>
                {config.data?.modes.map((m) => <option key={m}>{m}</option>)}
              </select>
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                className={field}
                aria-label="Append resume text"
                value=""
                onChange={(e) => {
                  if (e.target.value) load.mutate(e.target.value);
                }}
              >
                <option value="">+ Resume text</option>
                {resumes.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} · v{r.version}
                  </option>
                ))}
              </select>
              <select
                className={field}
                aria-label="Append job description"
                value=""
                onChange={(e) => {
                  const job = jobs.data?.find((j) => j.id === e.target.value);
                  if (job)
                    append(
                      [job.title, job.company, job.description]
                        .filter(Boolean)
                        .join('\n'),
                    );
                }}
              >
                <option value="">+ Job details</option>
                {jobs.data?.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title} · {j.company}
                  </option>
                ))}
              </select>
            </div>
            <label className="block text-sm">
              Text to share with OpenAI
              <textarea
                className={field}
                required
                maxLength={24000}
                rows={12}
                placeholder="Include relevant experience, job requirements or an interview question…"
                value={context}
                onChange={(e) => update(e.target.value)}
              />
            </label>
            <small className="block">
              {context.length.toLocaleString()} / 24,000 characters
            </small>
            <label className="block text-sm">
              <input
                type="checkbox"
                required
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />{' '}
              I agree to send this task and the text above to OpenAI for this
              request.
            </label>
            <button
              className="rounded-md bg-primary-800 px-4 py-2 text-white disabled:opacity-50"
              disabled={
                !config.data?.available || !consent || !context.trim() || !mode
              }
            >
              {generate.isPending ? 'Drafting…' : 'Generate draft'}
            </button>
          </fieldset>
        </form>
        <section className="rounded-xl border border-primary-200 p-5">
          <h2 className="text-xl font-semibold">Review & edit</h2>
          <p className="mt-2 text-sm">
            AI can make mistakes. Check all facts, skills, dates and claims
            before use. Your edits stay on this page until you leave.
          </p>
          <textarea
            className={field}
            aria-label="Editable draft"
            rows={20}
            disabled={generate.isPending}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setReviewed(false);
            }}
            placeholder="Your draft will appear here. You can also write your own."
          />
          <label className="my-4 block text-sm">
            <input
              type="checkbox"
              disabled={!draft.trim()}
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />{' '}
            I have reviewed the current draft.
          </label>
          <button
            className={action}
            disabled={!reviewed || !draft.trim() || generate.isPending}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(draft);
                toast.success('Draft copied');
              } catch {
                toast.error('Select the draft and copy it manually.');
              }
            }}
          >
            Copy reviewed draft
          </button>
        </section>
      </div>
    </main>
  );
}
export default function Assistant() {
  const { user } = useAuth();
  return <Workspace key={user?.id} />;
}
