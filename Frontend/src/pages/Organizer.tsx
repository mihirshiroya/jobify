import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { useAuth } from '../hooks/useAuth';
import api from '../api/config';

const labels = { company: 'Company', designation: 'Designation', email: 'Email', phone: 'Phone', linkedin: 'LinkedIn profile' };
type Kind = 'contact' | 'document';
type Item = Partial<Record<keyof typeof labels, string>> & {
  id: string; name: string; kind: Kind; category?: string; applicationId: string | null; notes?: string;
  versions?: {version: number; format: string; createdAt: string}[];
  history?: {id: number; activity: string; notes: string; happened: string}[];
};
type Library = { items: Item[]; categories: string[]; activities: string[] };
type Job = { id: string; title: string; company: string };
const button = 'cursor-pointer rounded-md border border-primary-200 bg-white px-4 py-2 text-sm font-medium hover:bg-primary-50 aria-pressed:bg-primary-700 aria-pressed:text-white';
const submit = 'cursor-pointer rounded-md bg-primary-700 px-4 py-2 text-white hover:bg-primary-600';
const panel = 'grid min-w-0 gap-4 rounded-xl border border-primary-100 bg-white p-5 text-sm font-medium';
const input = 'mt-1 block w-full rounded-md border border-primary-200 bg-white p-2 font-normal';
const path = '/organizer';
const attachment = <label>PDF or DOCX · up to 5 MB<input type="file" required className={input} name="file" accept=".pdf,.docx" /></label>;

async function readFile(file: File) {
  if (!file.size || file.size > 5242880) throw new Error('File size');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function Version({ url, filename }: { url: string; filename: string }) {
  const [open, setOpen] = useState(false);
  const preview = useQuery({
    queryKey: ['preview', url], enabled: open, gcTime: 0,
    queryFn: async () => (await api.get<{text: string}>(url + '?preview=1')).data.text,
  });
  async function download() {
    try {
      const response = await api.get<Blob>(url, {responseType: 'blob'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(response.data);
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      toast.error('Download failed');
    }
  }
  return <>
    <button className={button} onClick={() => setOpen(!open)}>{open ? 'Hide preview' : 'Preview'}</button>
    <button className={button} onClick={download}>Download</button>
    {open && <pre className="max-h-72 w-full overflow-auto bg-gray-50 p-3 font-sans font-normal whitespace-pre-wrap wrap-anywhere">
      {preview.isPending ? 'Opening…' : preview.data || 'No preview text available'}
    </pre>}
  </>;
}

export default function Organizer() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [kind, setKind] = useState<Kind>('document');
  const [id, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, search] = useState('');
  const queryKey = ['organizer', user?.id];
  const library = useQuery({
    queryKey, queryFn: async () => (await api.get<Library>(path)).data,
  });
  const jobs = useQuery({
    queryKey: ['organizer-jobs', user?.id],
    queryFn: async () => (await api.get<Job[]>('/applications')).data,
  });
  const current = library.data?.items.find(item => item.id === id);
  const items = library.data?.items.filter(item => item.kind === kind &&
    [item.name, item.category, item.company].join(' ').toLowerCase().includes(filter.trim().toLowerCase()));

  async function save(event: FormEvent<HTMLFormElement>, section = '') {
    event.preventDefault();
    const form = event.currentTarget;
    const { file, ...fields } = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      let data;
      if (file instanceof File) {
        try {
          data = await readFile(file);
        } catch {
          toast.error('Choose a readable PDF or DOCX up to 5 MB.');
          return;
        }
      }
      const result = await api.request({
        url: id ? path + '/' + id + section : path,
        method: id && !section ? 'PUT' : 'POST',
        data: { kind, ...fields, data }, timeout: 30000,
      });
      if (section) form.reset();
      await client.invalidateQueries({ queryKey });
      if (!id) select(result.data.id);
      toast.success('Saved');
    } catch {
      // API errors appear through the shared client.
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!confirm('Delete this ' + kind + ' and its entire history?')) return;
    setBusy(true);
    try {
      await api.delete(path + '/' + id);
      select('');
      await client.invalidateQueries({ queryKey });
    } catch {
      toast.error('Could not delete this item.');
    } finally {
      setBusy(false);
    }
  }
  if (library.isError || jobs.isError) return <button className={button} onClick={() => {
    library.refetch(); jobs.refetch();
  }}>Retry organizer</button>;
  if (!library.data || !jobs.data) return <p className="p-6">Opening organizer…</p>;
  return (
    <main className="mx-auto max-w-6xl px-5 py-10 text-primary-800">
      <h1 className="font-serif text-5xl tracking-tight">Documents & contacts</h1>
      <p className="mt-2 mb-6">Keep private files and recruiter conversations linked to the right opportunities.</p>
      <fieldset disabled={busy} className="min-w-0 disabled:opacity-70">
        <div className="mb-5 flex flex-wrap gap-2">
          {(['document', 'contact'] as const).map(tab => <button key={tab} className={button}
            aria-pressed={kind === tab} onClick={() => { setKind(tab); select(''); search(''); }}>
            {tab === 'document' ? 'Documents' : 'Contacts'}
          </button>)}
          <button className={button + ' ml-auto'} onClick={() => select('')}>+ New {kind}</button>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-[1fr_2fr]">
          <aside className="grid min-w-0 gap-2">
            <input type="search" className={input} placeholder={'Search ' + kind + 's'} value={filter}
              aria-label="Search" onChange={event => search(event.target.value)} />
            {!items?.length && <p className="p-3 text-sm">No {kind}s found.</p>}
            {items?.map(item => <button key={item.id} className={button + ' text-left wrap-anywhere'}
              aria-pressed={item.id === id} onClick={() => select(item.id)}>
              <strong className="block">{item.name}</strong>
              {item.category || item.company}
              {item.history?.length ? ' · Last contact ' + item.history[0].happened : ''}
            </button>)}
          </aside>
          <div className="grid min-w-0 gap-4" key={kind + id}>
            <form className={panel} onSubmit={event => save(event)}>
              <h2 className="font-serif text-3xl">{current ? 'Edit' : 'New'} {kind}</h2>
              <label>Name<input name="name" className={input} required maxLength={300} defaultValue={current?.name} /></label>
              <label>Related application<select name="applicationId" defaultValue={current?.applicationId || ''} className={input}>
                <option value="">None</option>
                {jobs.data.map(job => <option value={job.id} key={job.id}>{job.company} · {job.title}</option>)}
              </select></label>
              {kind === 'document' ? <>
                <label>Category<select className={input} name="category" defaultValue={current?.category}>
                  {library.data.categories.map(value => <option key={value}>{value}</option>)}
                </select></label>
                {!current && attachment}
              </> : <>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(Object.keys(labels) as (keyof typeof labels)[]).map(key => <label key={key}>{labels[key]}
                    <input className={input} name={key} defaultValue={current?.[key]} maxLength={300}
                      type={key === 'email' ? 'email' : key === 'linkedin' ? 'url' : 'text'} />
                  </label>)}
                </div>
                <label>Notes<textarea name="notes" maxLength={5000} className={input} defaultValue={current?.notes} /></label>
              </>}
              <div className="flex justify-between gap-2">
                <button className={submit}>Save {kind}</button>
                {current && <button type="button" className={button + ' text-red-700'} onClick={remove}>Delete</button>}
              </div>
            </form>
            {current?.versions && <section className={panel}>
              <h2 className="font-serif text-3xl">File versions</h2>
              {current.versions.map(v => <div className="flex flex-wrap items-center gap-2" key={v.version}>
                <span className="mr-auto">v{v.version} · {new Date(v.createdAt).toLocaleDateString()}</span>
                <Version url={path + '/' + id + '/versions/' + v.version} filename={current.name + '-v' + v.version + '.' + v.format} />
              </div>)}
              <form className="grid gap-3 border-t border-primary-100 pt-4" onSubmit={event => save(event, '/versions')}>
                {attachment}<button className={submit}>Upload next version</button>
              </form>
            </section>}
            {current?.history && <section className={panel}>
              <h2 className="font-serif text-3xl">Communication history</h2>
              <form className="grid gap-3" onSubmit={event => save(event, '/history')}>
                <label>Activity<select className={input} name="activity">
                  {library.data.activities.map(value => <option key={value}>{value}</option>)}
                </select></label>
                <label>Date<input className={input} type="date" name="happened" required /></label>
                <label>Notes<textarea className={input} name="notes" maxLength={5000} /></label>
                <button className={submit}>Log interaction</button>
              </form>
              {current.history.map(event => <article className="border-t border-primary-100 pt-3" key={event.id}>
                {event.happened} · {event.activity}
                <p className="whitespace-pre-wrap wrap-anywhere font-normal">{event.notes}</p>
              </article>)}
            </section>}
          </div>
        </div>
      </fieldset>
    </main>
  );
}
