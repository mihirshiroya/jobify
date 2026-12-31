const { Router } = require('express');
const { createHash, randomBytes } = require('node:crypto');
const router = Router();
const providers = {
  gmail: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/gmail.metadata',
  },
  outlook: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'https://graph.microsoft.com/Mail.ReadBasic',
  },
};
const callback = () => new URL('/mail', process.env.CLIENT_URL || 'http://localhost:3000').href;
const credentials = name => ({
  client_id: process.env[name.toUpperCase() + '_CLIENT_ID'],
  client_secret: process.env[name.toUpperCase() + '_CLIENT_SECRET'],
});
const configured = name => Object.values(credentials(name)).every(Boolean);
const random = () => randomBytes(32).toString('base64url');
const sessions = new Map();
const pending = new Map();
const key = (owner, provider) => owner + ':' + provider;
const current = (map, id) => {
  const value = map.get(id);
  if (value?.expires > Date.now()) return value;
  map.delete(id);
};
setInterval(() => {
  for (const map of [sessions, pending]) for (const id of map.keys()) current(map, id);
}, 60000).unref();

function classify(subject) {
  if (/not (?:moving|proceeding|selected)|unfortunately|rejection|regret to|unsuccessful/i.test(subject)) return 'Rejected';
  if (/offer (?:letter|of employment)|job offer|employment offer/i.test(subject)) return 'Offer';
  if (/interview|phone screen|schedule a call/i.test(subject)) return 'Interview';
  if (/application (?:received|confirmation|submitted)|thank(s| you) for applying|received your application/i.test(subject)) return 'Acknowledged';
}

async function request(url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error('Provider request failed');
  return response.json();
}

// Fetch only sender, date and subject. No mailbox content is persisted.
async function review(provider, token) {
  const options = { headers: { Authorization: 'Bearer ' + token } };
  if (provider === 'outlook') {
    const data = await request('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$select=subject,from,receivedDateTime&$top=20&$orderby=receivedDateTime%20desc', options);
    return data.value.map(row => ({
      subject: row.subject, sender: row.from?.emailAddress?.address, date: row.receivedDateTime,
    }));
  }
  const base = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
  const list = await request(base + '?labelIds=INBOX&maxResults=20', options);
  const rows = [];
  const ids = list.messages || [];
  for (let i = 0; i < ids.length; i += 4) {
    rows.push(...await Promise.all(ids.slice(i, i + 4).map(async ({ id }) => {
      const message = await request(base + '/' + encodeURIComponent(id) +
        '?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date', options);
      const header = name => message.payload.headers.find(h => h.name.toLowerCase() === name)?.value;
      return { subject: header('subject'), sender: header('from'), date: header('date') };
    })));
  }
  return rows;
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.get('/', (req, res) => res.json(Object.keys(providers).map(name => ({
  name, configured: configured(name), connected: !!current(sessions, key(req.user.id, name)),
}))));
router.post('/callback', async (req, res) => {
  const { code, state } = req.body || {};
  const flow = current(pending, state);
  if (!flow || flow.owner !== req.user.id || typeof code !== 'string') return res.sendStatus(400);
  pending.delete(state);
  const { provider, verifier } = flow;
  try {
    const token = await request(providers[provider].token, {
      method: 'POST',
      body: new URLSearchParams({ ...credentials(provider), code, code_verifier: verifier,
        grant_type: 'authorization_code', redirect_uri: callback() }),
    });
    if (!token.access_token || !(token.expires_in > 0)) throw Error('No access');
    sessions.set(key(req.user.id, provider), {
      token: token.access_token, expires: Date.now() + Math.min(token.expires_in, 3600) * 1000,
    });
    res.sendStatus(204);
  } catch { res.sendStatus(502); }
});
router.param('provider', (req, res, next, name) => {
  if (!Object.hasOwn(providers, name)) return res.sendStatus(404);
  next();
});
router.post('/:provider/connect', (req, res) => {
  const { provider } = req.params;
  if (!configured(provider)) return res.sendStatus(503);
  const state = random(), verifier = random();
  pending.set(state, { owner: req.user.id, provider, verifier, expires: Date.now() + 600000 });
  const url = new URL(providers[provider].authorize);
  url.search = new URLSearchParams({
    client_id: credentials(provider).client_id, scope: providers[provider].scope, redirect_uri: callback(),
    response_type: 'code', state, code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  res.json({ url: url.href });
});
router.post('/:provider/review', async (req, res) => {
  const { provider } = req.params;
  const session = current(sessions, key(req.user.id, provider));
  if (!session) return res.sendStatus(409);
  try {
    const messages = await review(provider, session.token);
    res.json(messages.map(row => ({ ...row, stage: classify(row.subject) })).filter(row => row.stage));
  } catch { res.sendStatus(502); }
});
router.delete('/:provider', (req, res) => {
  const { provider } = req.params;
  sessions.delete(key(req.user.id, provider));
  for (const [id, flow] of pending)
    if (flow.provider === provider && flow.owner === req.user.id) pending.delete(id);
  res.sendStatus(204);
});
router.dropConnections = owner => {
  for (const provider of Object.keys(providers)) sessions.delete(key(owner, provider));
  for (const [id, flow] of pending) if (flow.owner === owner) pending.delete(id);
};
module.exports = router;
