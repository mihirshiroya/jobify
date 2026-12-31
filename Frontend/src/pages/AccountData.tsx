import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../api/config';
import { useAppDispatch, useAppSelector } from '../hooks/redux';
import { clearAuth } from '../store/slices/authSlice';

export default function AccountData() {
  const [verification, setVerification] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const dispatch = useAppDispatch();
  const isAdmin = useAppSelector(state => state.auth.user?.role === 'ADMIN');
  const client = useQueryClient();
  const mode = useQuery({
    queryKey: ['account-verification'],
    queryFn: async () => (await api.get<{ password: boolean }>('/account')).data,
  });
  async function perform(action: 'export' | 'delete' | 'code') {
    if (action === 'delete' && !window.confirm('Permanently delete your Jobify account and all private records?')) return;
    setBusy(true);
    setNotice('');
    try {
      if (action === 'code') {
        await api.post('/account/code');
        setNotice('Check your verified email for a single-use code. It expires in five minutes.');
      } else if (action === 'export') {
        const response = await api.post('/account/export', { verification }, { responseType: 'blob', timeout: 120000 });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(response.data);
        link.download = 'jobify-export.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        setNotice('Download started. Store this private file securely.');
      } else {
        await api.delete('/account', { data: { confirmation, verification } });
        dispatch(clearAuth());
        client.clear();
        window.location.replace('/');
      }
    } catch {
      setNotice('Request failed. Check your verification or request a new code before trying again.');
    } finally {
      setVerification('');
      setBusy(false);
    }
  }
  const input = 'border rounded-lg block w-full p-2 my-2';
  const button = 'px-4 py-2 rounded-lg text-white disabled:opacity-50';
  return <main className="mx-auto max-w-2xl space-y-6 p-6 text-slate-800">
    <h1 className="text-3xl font-bold">Account data</h1>
    {mode.data ? <section className="space-y-3">
      <h2 className="text-lg font-semibold">Verify your identity</h2>
      {!mode.data.password && <button className="text-teal-700 underline" disabled={busy} onClick={() => perform('code')}>Email me a verification code</button>}
      <label className="block">{mode.data.password ? 'Current password' : 'Verification code'}
        <input className={input} type="password" autoComplete={mode.data.password ? 'current-password' : 'one-time-code'}
          value={verification} onChange={e => setVerification(e.target.value)} />
      </label>
    </section> : <p>{mode.isError ? 'Could not load verification method.' : 'Loading…'}</p>}
    <p role="status">{busy ? 'Processing…' : notice}</p>
    <section className="space-y-3">
      <h2 className="font-semibold text-lg">Download a copy</h2>
      <p>Export your profile, answers, skills, resumes, applications, timeline, schedule, contacts and documents as JSON. Files are included as Base64.</p>
      <button className={button + ' bg-teal-700'} disabled={!verification || busy} onClick={() => perform('export')}>Download my data</button>
    </section>
    {isAdmin ? <p>Ask another administrator to change your role before deleting this account.</p> :
    <section className="border border-red-200 rounded-lg p-4 space-y-3">
      <h2 className="font-semibold text-lg text-red-800">Delete account permanently</h2>
      <p>This removes your private data and signs you out everywhere. Applications sent to employers are unaffected. Revoke any connected mail permissions with your provider.</p>
      <label className="block">Type DELETE to enable deletion
        <input className={input} autoComplete="off" value={confirmation} onChange={e => setConfirmation(e.target.value)} />
      </label>
      <button className={button + ' bg-red-700'} disabled={confirmation !== 'DELETE' || !verification || busy} onClick={() => perform('delete')}>Delete my account</button>
    </section>}
  </main>;
}
