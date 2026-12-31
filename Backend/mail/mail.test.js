const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const router = require('./index');

for (const provider of ['gmail', 'outlook']) {
  test(provider + ' uses single-use owner-bound OAuth state and fetches metadata only on review', async t => {
    const server = express().use(express.json(), (req, res, next) => {
      req.user = { id: req.get('actor') };
      next();
    }, router).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const local = fetch;
    const prefix = provider.toUpperCase();
    process.env[prefix + '_CLIENT_ID'] = 'test';
    process.env[prefix + '_CLIENT_SECRET'] = 'test';
    let reads = 0;
    t.mock.method(global, 'fetch', async (url, options) => {
      if (url.endsWith('/token')) {
        assert.ok(options.body.get('code_verifier'));
        return Response.json({ access_token: 'example', expires_in: 900 });
      }
      reads++;
      assert.equal(options.headers.Authorization, 'Bearer example');
      if (provider === 'outlook') {
        assert.match(url, /select=subject,from,receivedDateTime/);
        return Response.json({ value: [{ subject: 'Interview invitation' }, { subject: 'Account notice' }] });
      }
      if (url.includes('maxResults')) return Response.json({ messages: [{ id: 'abc' }] });
      assert.match(url, /format=metadata/);
      return Response.json({ payload: { headers: [{ name: 'Subject', value: 'Interview invitation' }] } });
    });
    async function request(path, status, body = {}, actor = 'alice', method = 'POST') {
      const response = await local('http://127.0.0.1:' + server.address().port + '/' + path, {
        method, headers: { actor, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, status);
      if (status === 200) return response.json();
    }
    const { url } = await request(provider + '/connect', 200);
    assert.ok(!url.includes('client_secret'));
    const parameters = new URL(url).searchParams;
    assert.equal(parameters.get('code_challenge_method'), 'S256');
    const input = { code: 'authorization', state: parameters.get('state') };
    await request('callback', 400, input, 'bob');
    await request('callback', 204, input);
    await request('callback', 400, input);
    await request(provider + '/review', 409, {}, 'bob');
    assert.equal(reads, 0);
    const rows = await request(provider + '/review', 200);
    assert.deepEqual(rows.map(row => row.stage), ['Interview']);
    await request(provider, 204, {}, 'alice', 'DELETE');
    await request(provider + '/review', 409);
  });
}
