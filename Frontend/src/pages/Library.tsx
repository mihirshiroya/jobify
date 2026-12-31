import { useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import api from '../api/config';
import { useAuth } from '../hooks/useAuth';

const fields = {
  skill: {
    name: 'Skill or keyword',
    group: 'Role group',
    category: 'Category',
    level: 'Proficiency',
    years: 'Years of experience',
  },
  answer: {
    name: 'Question',
    group: 'Role group',
    version: 'Version name',
    text: 'Answer',
  },
  profile: {
    phone: 'Phone',
    location: 'Current location',
    linkedin: 'LinkedIn',
    github: 'GitHub',
    portfolio: 'Portfolio',
    designation: 'Job title',
    experience: 'Experience',
    education: 'Education',
    employment: 'Employment status',
    notice: 'Notice period',
    salary: 'Salary expectations',
    roles: 'Target roles',
    skills: 'Focus skills',
    industries: 'Industries',
    companies: 'Companies',
    locations: 'Preferred locations',
    mode: 'Work mode',
    type: 'Employment type',
  },
};
type Kind = keyof typeof fields;
type Entry = {
  id: string;
  kind: Kind;
  revision: number;
  name: string;
  group: string;
  text?: string;
  sensitive?: boolean;
  version?: string;
  category?: string;
  level?: string;
  years?: string;
};
const labels = {
  skill: 'Skills & keywords',
  answer: 'Answers',
  profile: 'Career profile',
};
const input = 'w-full mt-1 rounded-lg border border-stone-300 p-2 bg-white';
const button =
  'rounded-lg bg-[#153f34] text-white px-4 py-2 disabled:opacity-50';
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success('Copied');
  } catch {
    toast.error('Clipboard unavailable');
  }
}
export default function Library() {
  const { user } = useAuth();
  const key = ['library', user?.id];
  const cache = useQueryClient();
  const [kind, setKind] = useState<Kind>('skill');
  const [edit, setEdit] = useState<Entry>();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState('Comma');
  const {
    data = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: key,
    queryFn: async () =>
      (await api.get<{ entries: Entry[] }>('/library')).data.entries,
  });
  const save = useMutation({
    mutationFn: async ({
      body,
      remove = false,
    }: {
      body: Partial<Entry>;
      remove?: boolean;
    }) => {
      if (remove)
        return api.delete('/library/' + body.id, {
          params: { revision: body.revision },
        });
      return body.id
        ? api.put('/library/' + body.id, body)
        : api.post('/library', body);
    },
    onSuccess: () => {
      setEdit(undefined);
      setSelected([]);
      toast.success('Library updated');
    },
    onSettled: () => cache.invalidateQueries({ queryKey: key }),
  });
  const profile = data.find((x) => x.kind === 'profile');
  const current = kind === 'profile' ? profile : edit;
  const items = data.filter((x) => x.kind === kind);
  const shown = items.filter(
    (x) =>
      (!group || x.group === group) &&
      [x.name, x.category, x.group, x.version]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const names = shown
    .filter((x) => !selected.length || selected.includes(x.id))
    .map((x) => x.name);
  const groups = [...new Set(items.map((x) => x.group).filter(Boolean))];
  if (isLoading || isError)
    return (
      <p className="p-10">
        {isLoading
          ? 'Loading library…'
          : 'Unable to load your library. Refresh to try again.'}
      </p>
    );
  return (
    <main className="min-h-screen bg-[#f6f6f0] text-[#153f34] p-5 md:p-10">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-4xl font-semibold tracking-tight mb-6">
          My library
        </h1>
        <div className="flex gap-2 flex-wrap mb-6">
          {(Object.keys(labels) as Kind[]).map((k) => (
            <button
              key={k}
              className={kind === k ? button : 'p-2'}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setEdit(undefined);
                setGroup('');
                setQuery('');
                setSelected([]);
              }}
            >
              {labels[k]}
            </button>
          ))}
        </div>
        <div
          className={
            kind === 'profile'
              ? ''
              : 'grid gap-6 md:grid-cols-[minmax(260px,1fr)_2fr]'
          }
        >
          <form
            key={
              kind +
              (current?.id ?? '') +
              (current?.revision ?? '') +
              data.length
            }
            className="bg-white border border-stone-200 rounded-xl p-5 self-start"
            onSubmit={(e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              save.mutate({
                body: {
                  ...values,
                  kind,
                  id: current?.id,
                  revision: current?.revision,
                  sensitive: values.sensitive === 'on',
                },
              });
            }}
          >
            <h2 className="text-xl font-semibold">
              {kind === 'profile'
                ? 'Optional application details'
                : (edit ? 'Edit ' : 'Add ') + kind}
            </h2>
            <div
              className={
                kind === 'profile' ? 'grid sm:grid-cols-2 gap-x-5' : ''
              }
            >
              {Object.entries(fields[kind]).map(([k, label]) => (
                <label key={k} className="block my-3 text-sm">
                  {label}
                  {k === 'text' ? (
                    <textarea
                      className={input}
                      rows={6}
                      required
                      maxLength={8000}
                      name={k}
                      defaultValue={current?.text}
                    />
                  ) : (
                    <input
                      className={input}
                      type={k === 'years' ? 'number' : 'text'}
                      min="0"
                      max="99"
                      step="0.01"
                      required={k === 'name'}
                      name={k}
                      maxLength={300}
                      defaultValue={String(current?.[k as keyof Entry] ?? '')}
                    />
                  )}
                </label>
              ))}
            </div>
            {kind === 'answer' && (
              <label className="block mb-3">
                <input
                  name="sensitive"
                  type="checkbox"
                  defaultChecked={current?.sensitive}
                />{' '}
                Hide answer in lists
              </label>
            )}
            <button disabled={save.isPending} className={button}>
              Save {kind}
            </button>
            {edit && (
              <button
                type="button"
                className="ml-3"
                onClick={() => setEdit(undefined)}
              >
                Cancel
              </button>
            )}
          </form>
          {kind !== 'profile' && (
            <section>
              {kind === 'skill' && <ImportSkills owner={user?.id} />}
              <div className="flex gap-2">
                <input
                  aria-label="Search library"
                  className={input}
                  placeholder="Search library"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSelected([]);
                  }}
                />
                <select
                  aria-label="Role group"
                  className={input}
                  value={group}
                  onChange={(e) => {
                    setGroup(e.target.value);
                    setSelected([]);
                  }}
                >
                  <option value="">All roles</option>
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </div>
              {kind === 'skill' && (
                <div className="flex flex-wrap gap-3 my-4">
                  <select
                    aria-label="Copy format"
                    value={format}
                    onChange={(e) => setFormat(e.target.value)}
                  >
                    <option>Comma</option>
                    <option>Bullets</option>
                    <option>Lines</option>
                  </select>
                  <button
                    className={button}
                    disabled={!names.length}
                    onClick={() =>
                      copy(
                        names
                          .map((n) => (format === 'Bullets' ? '• ' + n : n))
                          .join(format === 'Comma' ? ', ' : '\n'),
                      )
                    }
                  >
                    Copy {selected.length ? 'selected' : 'all'} ({names.length})
                  </button>
                </div>
              )}
              {!shown.length && (
                <p className="py-10 text-center">No {kind}s here yet.</p>
              )}
              {shown.map((x) => (
                <article
                  key={x.id}
                  className="my-3 rounded-xl bg-white p-5 border border-stone-200 break-words"
                >
                  <h3 className="font-semibold">
                    {kind === 'skill' && (
                      <input
                        className="mr-3"
                        aria-label={'Select ' + x.name}
                        type="checkbox"
                        checked={selected.includes(x.id)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, x.id]
                              : selected.filter((i) => i !== x.id),
                          )
                        }
                      />
                    )}
                    {x.name}
                  </h3>
                  <p className="text-sm text-stone-500">
                    {[
                      x.group,
                      x.category,
                      x.level,
                      x.years && x.years + ' years',
                      x.version,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {x.text && (
                    <p className="whitespace-pre-wrap mt-2">
                      {x.sensitive ? 'Sensitive · edit to review' : x.text}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-4 mt-3 text-sm font-medium">
                    <button onClick={() => copy(x.text || x.name)}>Copy</button>
                    <button onClick={() => setEdit(x)}>Edit</button>
                    {kind === 'answer' && (
                      <button
                        onClick={() => setEdit({ ...x, id: '', version: '' })}
                      >
                        New version
                      </button>
                    )}
                    <button
                      disabled={save.isPending}
                      onClick={() => {
                        if (confirm('Delete this entry?'))
                          save.mutate({ body: x, remove: true });
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

function ImportSkills({ owner }: { owner?: string }) {
  const client = useQueryClient();
  const [text, setText] = useState('');
  const [role, setRole] = useState('');
  const resumes = useQuery({
    queryKey: ['skill-import', owner],
    queryFn: async () =>
      (
        await api.get<
          Array<{
            title: string;
            versionId: string;
            skills: string;
            targetRole: string;
          }>
        >('/resumes')
      ).data,
  });
  const names = text
    .split(/[,;\n•]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const upload = useMutation({
    mutationFn: () =>
      api.post('/library/skills/import', { names, group: role }),
    onSuccess: ({ data }) => {
      toast.success('Added ' + data.added + ' skills');
      setText('');
      client.invalidateQueries({ queryKey: ['library', owner] });
    },
  });
  return (
    <details className="bg-white p-4 rounded-lg my-4">
      <summary className="cursor-pointer font-medium">
        Import skills from a resume
      </summary>
      <select
        aria-label="Choose resume"
        className={input}
        defaultValue=""
        onChange={(e) => {
          const selected = resumes.data?.find(
            (r) => r.versionId === e.target.value,
          );
          setText(selected?.skills || '');
          setRole(selected?.targetRole || '');
        }}
      >
        <option value="">Choose a resume or paste skills</option>
        {resumes.data?.map((r) => (
          <option key={r.versionId} value={r.versionId}>
            {r.title}
          </option>
        ))}
      </select>
      <input
        aria-label="Import role"
        className={input}
        placeholder="Role group"
        maxLength={300}
        value={role}
        onChange={(e) => setRole(e.target.value)}
      />
      <textarea
        aria-label="Review skills"
        className={input}
        rows={4}
        placeholder="Review up to 100 skills, separated by commas or lines"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button
        className={button}
        disabled={!names.length || names.length > 100 || upload.isPending}
        onClick={() => upload.mutate()}
      >
        Import {names.length} skills
      </button>
    </details>
  );
}
