import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, UploadCloud } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../api/config';
import { useAuth } from '../hooks/useAuth';

type Resume = {
  id: string; version: number; versionId: string; title: string; format: string;
  skills: string; active: boolean; isDefault: boolean; targetRole: string; notes: string; tags: string;
  createdAt: string; fields: Record<string, string>; preview: string;
};

const action = 'cursor-pointer rounded-md border border-primary-200 bg-white px-3 py-2 text-sm font-medium hover:bg-primary-50';
const field = 'mt-1 block w-full rounded-md border border-primary-200 bg-white px-3 py-2 text-base font-normal text-gray-900';
const card = 'rounded-xl border border-primary-100 bg-white p-5';
const key = '/resumes';

function Upload({ onUpload, update = false }: { onUpload: (file: File) => void; update?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center justify-center gap-3 rounded-xl border-2 border-dashed border-primary-300 bg-primary-50 p-5 text-sm hover:bg-primary-100 focus-within:ring"
      onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault();
        const file = event.dataTransfer.files[0];
        if (file) onUpload(file);
      }}>
      <UploadCloud />
      <span><strong>{update ? 'Upload a replacement version' : 'Add a resume'}</strong>
        <span className="block">Drop or choose a PDF or DOCX up to 5 MB</span></span>
      <input className="sr-only" type="file" accept=".pdf,.docx" onChange={event => {
        const file = event.target.files?.[0];
        if (file) onUpload(file);
        event.target.value = '';
      }} />
    </label>
  );
}

async function download(item: Resume) {
  try {
    const response = await api.get<Blob>(key + '/versions/' + item.versionId + '/file', { responseType: 'blob' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(response.data);
    link.download = item.title + '-v' + item.version + '.' + item.format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch {
    toast.error('Could not download this version.');
  }
}

export default function Resumes() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: ['resumes', user?.id],
    queryFn: async () => (await api.get<Resume[]>(key)).data,
  });
  const id = selected || list.data?.[0]?.id;
  const path = key + '/' + id;
  const details = useQuery({
    queryKey: ['resumes', user?.id, id],
    enabled: !!id,
    queryFn: async () => {
      const [current, versions] = await Promise.all([
        api.get<Resume>(path), api.get<Resume[]>(path + '/versions'),
      ]);
      return { ...current.data, history: versions.data };
    },
  });
  const resume = details.data;

  async function change(work: () => Promise<{ data: Resume | null }>) {
    if (busy) return;
    setBusy(true);
    try {
      const { data } = await work();
      select(data?.id || '');
      await client.invalidateQueries({ queryKey: ['resumes'] });
      toast.success(data ? 'Saved version ' + data.version : 'Resume deleted');
    } catch {
      // The shared client displays API errors.
    } finally {
      setBusy(false);
    }
  }

  function upload(file: File, replacement = false) {
    if (!file.size || file.size > 5242880 || !/\.(pdf|docx)$/i.test(file.name)) {
      toast.error('Choose a PDF or DOCX up to 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => toast.error('Could not open this file.');
    reader.onload = () => change(() => api.post(replacement ? path + '/versions' : key, {
      title: replacement ? resume?.title : file.name.replace(/\.[^.]+$/, '').slice(0, 180),
      data: String(reader.result).split(',')[1],
    }, { timeout: 30000 }));
    reader.readAsDataURL(file);
  }

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 text-primary-800">
      <h1 className="font-serif text-5xl tracking-tight">My resumes</h1>
      <p className="mb-7 mt-2">Keep a private copy for each role. Each save preserves the previous version.</p>
      <fieldset disabled={busy} className="grid min-w-0 items-start gap-6 disabled:opacity-70 md:grid-cols-[minmax(260px,1fr)_2fr]">
        <aside className="grid gap-3">
          <Upload onUpload={file => upload(file)} />
          {list.isPending && <p>Loading library…</p>}
          {list.isError && <button className={action} onClick={() => list.refetch()}>Retry library</button>}
          {list.data?.map(item => (
            <button key={item.id} aria-pressed={id === item.id} onClick={() => select(item.id)}
              className={card + ' cursor-pointer text-left wrap-anywhere aria-pressed:ring-2 aria-pressed:ring-primary-500'}>
              <span className="flex items-start gap-2 font-semibold"><FileText size={18} className="mt-1 shrink-0" />{item.title}</span>
              <span className="mt-1 block text-sm">{item.targetRole || 'No role assigned'} · v{item.version}
                {item.isDefault && ' · Default'}{!item.active && ' · Inactive'}</span>
            </button>
          ))}
        </aside>
        {list.data?.length === 0 && <p className={card}>Add your first resume to review extracted skills, assign a target role and start a version history.</p>}
        {details.isError && <button className={action} onClick={() => details.refetch()}>Retry resume</button>}
        {details.isLoading && <p>Opening resume…</p>}
        {resume && <div className="grid min-w-0 gap-5">
          <section className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <strong className="mr-auto">Version {resume.version} · {resume.format.toUpperCase()}</strong>
              <button className={action} onClick={() => download(resume)}>Download</button>
              <button className={action} onClick={() => change(() => api.post(path + '/duplicate'))}>Duplicate</button>
              <button className={action + ' text-red-700'} onClick={() => {
                if (confirm('Delete this resume and all its versions?')) change(() => api.delete(path));
              }}>Delete</button>
            </div>
            <details className="my-4">
              <summary className="cursor-pointer font-medium">Preview extracted text</summary>
              <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap wrap-anywhere rounded bg-gray-50 p-4 font-sans text-sm">{resume.preview || 'No text detected. Enter details manually below.'}</pre>
            </details>
            <Upload update onUpload={file => upload(file, true)} />
          </section>
          <form className={card + ' grid gap-4 text-sm font-medium'} key={resume.versionId}
            onSubmit={event => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              const fields = Object.fromEntries(Object.keys(resume.fields).map(name => [name, values.get(name)]));
              change(() => api.put(path, {
                versionId: resume.versionId, title: values.get('title'), targetRole: values.get('targetRole'),
                tags: values.get('tags'), notes: values.get('notes'), active: values.has('active'),
                isDefault: values.has('isDefault'), fields,
              }));
            }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <label>Title<input className={field} name="title" required maxLength={180} defaultValue={resume.title} /></label>
              <label>Target role<input className={field} name="targetRole" maxLength={180} defaultValue={resume.targetRole} /></label>
            </div>
            <label>Tags<input className={field} name="tags" maxLength={500} defaultValue={resume.tags} /></label>
            <label>Private notes<textarea className={field} name="notes" maxLength={5000} defaultValue={resume.notes} /></label>
            <div className="flex flex-wrap gap-5">
              <label><input type="checkbox" name="active" defaultChecked={resume.active} /> Active</label>
              <label><input type="checkbox" name="isDefault" defaultChecked={resume.isDefault} /> Default when active</label>
            </div>
            <div className="border-t border-primary-100 pt-5">
              <h2 className="font-serif text-3xl">Review parsed details</h2>
              <p className="my-2 font-normal">Check for missing or inaccurate text. Edits update your Jobify data and leave the original file intact.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.entries(resume.fields).map(([name, value]) => (
                <label key={name} className="capitalize">{name}
                  <textarea className={field} name={name} rows={value.length > 80 ? 5 : 2} defaultValue={value} />
                </label>
              ))}
            </div>
            <button className="cursor-pointer rounded-md bg-primary-700 p-3 text-white hover:bg-primary-600">Save as version {resume.version + 1}</button>
          </form>
          <section className={card}>
            <h2 className="mb-3 font-serif text-3xl">Version history</h2>
            {resume.history.map(item => <details key={item.versionId} className="border-t border-primary-100 py-3 text-sm wrap-anywhere">
              <summary className="cursor-pointer">v{item.version} · {item.title} · {new Date(item.createdAt).toLocaleString()}</summary>
              <p className="my-2">{item.targetRole} · {item.skills || 'No skills recorded'}</p>
              <button className={action} onClick={() => download(item)}><Download className="inline" size={15}/> Download v{item.version}</button>
            </details>)}
          </section>
        </div>}
      </fieldset>
    </main>
  );
}
