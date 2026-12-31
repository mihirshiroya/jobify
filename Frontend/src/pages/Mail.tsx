import { useEffect, useState } from 'react';
import api from '../api/config';

type Provider = { name: 'gmail' | 'outlook'; configured: boolean; connected: boolean };
type Application = { id: string; title: string; company: string; status: string };
type Message = { sender?: string; subject: string; date?: string; stage: string; match?: string };

function suggest(message: Message, applications: Application[]) {
  const text = (message.subject + ' ' + (message.sender || '')).toLowerCase();
  const matches = applications.filter(row => text.includes(row.company.toLowerCase()));
  const exact = matches.filter(row => text.includes(row.title.toLowerCase()));
  if (exact.length === 1) return exact[0].id;
  return matches.length === 1 ? matches[0].id : '';
}

export default function Mail() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setNotice('');
    try {
      setNotice(await work());
    } catch {
      setNotice('Request failed. Check your connection and permissions, then try again.');
    } finally {
      try {
        setProviders((await api.get<Provider[]>('/mail')).data);
      } catch { setNotice('Could not load mail settings.'); }
      setBusy(false);
    }
  }

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const code = query.get('code'), state = query.get('state');
    history.replaceState(history.state, '', location.pathname);
    void run(async () => {
      if (query.has('error')) return 'Connection cancelled or denied.';
      if (!code || !state) return '';
      await api.post('/mail/callback', { code, state });
      return 'Connected. Select Review to check for hiring updates.';
    });
  }, []);

  function review(name: string) {
    void run(async () => {
      setMessages([]);
      const records = (await api.get<Application[]>('/applications')).data.filter(row => row.status !== 'Saved');
      const rows = (await api.post<Message[]>('/mail/' + name + '/review', {}, { timeout: 75000 })).data;
      setApplications(records);
      setMessages(rows.map(row => ({ ...row, match: suggest(row, records) })));
      return rows.length ? 'Check each suggestion before updating your tracker.' : 'No hiring subjects recognized in the latest 20 messages.';
    });
  }

  const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50';
  return (
    <main className="max-w-3xl mx-auto px-5 py-10 space-y-5 text-slate-800">
      <h1 className="text-3xl font-bold">Inbox review</h1>
      <p>Connect for up to an hour. Review reads only subject, sender and date from your latest 20 inbox messages. Jobify checks English subject lines for hiring updates and stores no email content.</p>
      {providers.map(({ name, configured, connected }) => (
        <section key={name} className="flex flex-wrap gap-3 items-center rounded-xl border border-slate-200 p-4 bg-white">
          <strong className="mr-auto">{name === 'gmail' ? 'Gmail' : 'Outlook'}</strong>
          {!configured ? <span>OAuth setup required</span> : connected ? <>
            <button className={button} disabled={busy} onClick={() => review(name)}>Review latest 20</button>
            <button className={button} disabled={busy} onClick={() => run(async () => {
              await api.delete('/mail/' + name);
              setMessages([]);
              return 'Disconnected from Jobify.';
            })}>Disconnect</button>
          </> : <button className={button} disabled={busy} onClick={() => run(async () => {
            location.assign((await api.post('/mail/' + name + '/connect')).data.url);
            return 'Opening provider…';
          })}>Connect</button>}
        </section>
      ))}
      <p className="text-sm">Disconnect removes server access. Revoke provider consent in your <a className="underline" href="https://myaccount.google.com/connections">Google</a> or <a className="underline" href="https://account.live.com/consent/Manage">Microsoft</a> account.</p>
      <p role="status">{busy ? 'Working…' : notice}</p>
      {messages.map((message, index) => (
        <article key={index} className="rounded-xl bg-white p-5 border space-y-3 break-words">
          <h2 className="font-semibold">{message.subject}</h2>
          <p className="text-sm">{message.sender} · {message.date}</p>
          <label>Suggested stage · {message.stage}
            <select className="block border rounded-lg p-2 mt-2 w-full" value={message.match} onChange={event =>
              setMessages(messages.map(row => row === message ? { ...row, match: event.target.value } : row))}>
              <option value="">Select application</option>
              {applications.map(row => <option key={row.id} value={row.id}>{row.company} · {row.title} ({row.status})</option>)}
            </select>
          </label>
          <button disabled={busy || !message.match} className={button} onClick={() => {
            const row = applications.find(r => r.id === message.match);
            if (!row || !window.confirm('Change ' + row.title + ' at ' + row.company + ' from ' + row.status + ' to ' + message.stage + '?')) return;
            void run(async () => {
              await api.post('/applications/' + row.id + '/status', { status: message.stage, eventNote: 'Confirmed during inbox review' });
              setApplications(applications.map(a => a === row ? { ...a, status: message.stage } : a));
              setMessages(messages.filter(m => m !== message));
              return 'Application updated.';
            });
          }}>Confirm stage change</button>
          <button disabled={busy} className={button + ' ml-2'} onClick={() => setMessages(messages.filter(m => m !== message))}>Dismiss</button>
        </article>
      ))}
    </main>
  );
}
