const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
process.env.LIBRARY_DB = ':memory:';
const app = express();
app.use(
  express.json(),
  (req, res, next) => {
    req.user = { id: req.headers.owner };
    next();
  },
  require('./index'),
);
test('private library validates, isolates owners and rejects stale writes', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await require('events').once(server, 'listening');
  const call = (method = 'GET', path = '', body, owner = 'a') =>
    fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
      method,
      headers: { owner, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const answer = {
    kind: 'answer',
    name: 'Availability',
    text: 'May',
    sensitive: true,
  };
  const { id, revision } = await (await call('POST', '', answer)).json();
  assert.ok(id);
  const batch = { group: 'Web', names: ['HTML', 'html', 'CSS'] };
  assert.equal(
    (await (await call('POST', 'skills/import', batch)).json()).added,
    2,
  );
  assert.equal(
    (await (await call('POST', 'skills/import', batch)).json()).added,
    0,
  );
  assert.deepEqual(
    (await (await call('GET', '', undefined, 'b')).json()).entries,
    [],
  );
  const edit = { ...answer, revision, text: 'June' };
  assert.equal((await call('PUT', id, edit, 'b')).status, 409);
  assert.equal((await call('PUT', id, edit)).status, 204);
  assert.equal((await call('PUT', id, edit)).status, 409);
  assert.equal(
    (await (await call()).json()).entries.find((x) => x.id === id).text,
    'June',
  );
  assert.equal(
    (await call('DELETE', id + '?revision=2', undefined, 'b')).status,
    409,
  );
  assert.equal((await call('DELETE', id + '?revision=2')).status, 204);
  assert.equal(
    (await call('POST', '', { kind: 'skill', name: 'SQL', years: '-1' }))
      .status,
    400,
  );
  assert.equal(
    (await call('POST', '', { kind: 'skill', name: 'SQL', years: '3' })).status,
    201,
  );
  assert.equal(
    (await call('POST', '', { kind: 'profile', phone: '123' })).status,
    201,
  );
  assert.equal((await call('POST', '', { kind: 'profile' })).status, 409);
});
