import { platform, profileValue, careerPage } from './assistant.mjs';

const $ = id => document.getElementById(id);
const say = message => { $('message').textContent = message; };
const local = { origins: ['http://localhost/*'] };
let appTab;
function action(id, handler) {
  $(id).onclick = async () => {
    $(id).disabled = true;
    try { await handler(); }
    catch (error) { say(error.message || 'Reopen Jobify and try again.'); }
    finally { $(id).disabled = false; }
  };
}

async function api(path, method = 'GET', body) {
  const [response] = await chrome.scripting.executeScript({
    target: { tabId: appTab }, args: [path, method, body ?? null],
    func: async (path, method, body) => {
      if (location.origin !== 'http://localhost:3000') return;
      const result = await fetch('http://localhost:5000/api' + path, {
        method, credentials: 'include', redirect: 'error', cache: 'no-store',
        ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!result.ok) return { error: result.status };
      if (path.endsWith('/file')) {
        const blob = await result.blob();
        const reader = new FileReader();
        return new Promise(resolve => {
          reader.onload = () => resolve({ value: reader.result.split(',')[1] });
          reader.onerror = () => resolve({ error: 500 });
          reader.readAsDataURL(blob);
        });
      }
      return { value: await result.json() };
    },
  });
  if (!response?.result || response.result.error === 401) throw Error('Sign in again on localhost:3000 and reopen the assistant.');
  if (response.result.error) throw Error('Jobify request failed (' + response.result.error + '). Check your details or existing saved jobs.');
  return response.result.value;
}

function copy(value) {
  if (!value) return say('Nothing selected.');
  return navigator.clipboard.writeText(value).then(() => say('Copied to clipboard.'));
}

async function connect() {
  const tabs = await chrome.tabs.query({ url: 'http://localhost/*', currentWindow: true });
  appTab = tabs.find(tab => new URL(tab.url).origin === 'http://localhost:3000')?.id;
  if (!appTab) return say('Open Jobify on localhost:3000 in this window, sign in, then reconnect.');
  const { user, entries } = await api('/library');
  const resumes = (await api('/resumes')).filter(r => r.active);
  $('connect').hidden = true;
  $('disconnect').hidden = false;
  document.querySelector('main').hidden = false;
  say('Connected as ' + user.email);
  const skills = entries.filter(e => e.kind === 'skill');
  const profile = { ...entries.find(e => e.kind === 'profile'), ...user };
  const answers = entries.filter(e => e.kind === 'answer');
  for (const group of new Set(skills.map(e => e.group).filter(Boolean))) $('skills').add(new Option(group, group));
  for (const answer of answers) $('answers').add(new Option((answer.sensitive ? 'Sensitive · ' : '') + answer.name, answer.id));
  const selected = () => skills.filter(e => !$('skills').value || e.group === $('skills').value).map(e => e.name);
  action('profile', () => copy(user.firstName + ' ' + user.lastName + '\n' + user.email));
  action('comma', () => copy(selected().join(', ')));
  action('bullets', () => copy(selected().map(name => '• ' + name).join('\n')));
  action('copy', () => {
    const answer = answers.find(e => e.id === $('answers').value);
    if (!answer?.sensitive || confirm('Copy this sensitive answer to the clipboard?')) return copy(answer?.text);
  });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab.url?.startsWith('https://')) return;
  const url = new URL(tab.url);
  const site = platform(url.hostname);
  const [scan] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: careerPage, args: ['scan'] });
  const { title, company, fields } = scan.result;
  const update = async updates => {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [scan.documentId] }, func: careerPage, args: ['fill', updates],
    });
    say((result?.result || 0) + ' fields filled. Verify the form before submitting it yourself.');
  };
  $('tracking').hidden = false;
  $('platform').textContent = 'Track job · ' + url.hostname;
  $('title').value = title;
  $('company').value = company || (['Greenhouse', 'Lever', 'Ashby', 'Workable', 'SmartRecruiters'].includes(site)
    ? url.pathname.split('/')[1] : site === 'Workday' ? url.hostname.split('.')[0] : '');
  $('url').value = url.origin + url.pathname;
  for (const resume of resumes) {
    $('resume').add(new Option(resume.title + ' · v' + resume.version, resume.versionId));
  }
  const suggested = resumes.find(r => r.targetRole && title.toLowerCase().includes(r.targetRole.toLowerCase())) ||
    resumes.find(r => r.isDefault);
  if (suggested) $('recommendation').textContent = 'Suggested · ' + suggested.title + ' v' + suggested.version;
  const upload = fields.find(field => field.type === 'file');
  $('attach').hidden = !upload;
  action('attach', async () => {
    const resume = resumes.find(r => r.versionId === $('resume').value);
    if (!resume) return say('Choose a resume version first.');
    if (!confirm('Share ' + resume.title + ' v' + resume.version + ' with ' + url.hostname + '? The site may upload immediately.')) return;
    const base64 = await api('/resumes/versions/' + resume.versionId + '/file');
    const mime = resume.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    await update([{ ...upload, base64, mime, name: 'resume.' + resume.format }]);
  });

  function review() {
    $('fields').replaceChildren();
    const choices = [];
    for (const field of fields) {
      if (field.type === 'file') continue;
      const value = profileValue(field.label, profile, selected());
      if (!value) continue;
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      label.append(box, field.label + ' → ' + value);
      $('fields').append(label);
      choices.push({ box, data: { ...field, value } });
    }
    $('review').hidden = !choices.length;
    action('fill', () => {
      const updates = choices.filter(c => c.box.checked).map(c => c.data);
      return updates.length ? update(updates) : say('Check the fields you want to share.');
    });
  }
  review();
  $('skills').onchange = review;

  async function record(status) {
    const title = $('title').value.trim(), company = $('company').value.trim(), url = $('url').value;
    if (!title || !company || !url.startsWith('https://')) return say('Check the role, company and HTTPS link.');
    const resumeVersionId = $('resume').value || null;
    if (status === 'Applied') {
      if (!resumeVersionId) return say('Choose the exact version you submitted.');
      if (!confirm('Did you submit ' + title + ' at ' + company + ' using ' + $('resume').selectedOptions[0].text + '?')) return;
    }
    const records = await api('/applications');
    const existing = records.find(row => row.url === url);
    if (existing && (existing.status !== 'Saved' || status === 'Saved')) return say('Already tracked. Review in Applications.');
    await api(existing ? '/applications/' + existing.id : '/applications', existing ? 'PUT' : 'POST',
      { title, company, url, platform: site, status, resumeVersionId, source: 'extension' });
    say(status === 'Saved' ? 'Job saved.' : 'Submission recorded.');
  }
  action('save', () => record('Saved'));
  action('apply', () => record('Applied'));
}

action('disconnect', async () => { await chrome.permissions.remove(local); window.close(); });
action('connect', async () => {
  if (await chrome.permissions.request(local)) await connect();
});
if (await chrome.permissions.contains(local)) {
  $('disconnect').hidden = false;
  connect().catch(error => say(error.message));
}
