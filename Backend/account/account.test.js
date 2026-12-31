const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const bcrypt = require('bcryptjs');

test('export and permanent deletion require verification and isolate all private records', async t => {
  for (const key of ['RESUME_DB', 'APPLICATIONS_DB', 'LIBRARY_DB']) process.env[key] = ':memory:';
  const removed = [];
  const user = {
    findUnique: async () => ({ password: bcrypt.hashSync('valid', 4) }),
    delete: async ({ where }) => removed.push(where.id),
  };
  const path = require.resolve('../config/database');
  const previous = require.cache[path];
  require.cache[path] = { loaded: true, exports: { user, $transaction: callback => callback({ user }) } };
  t.after(() => { require.cache[path] = previous; });
  const router = require('./index');
  const server = express().use(express.json(), (req, res, next) => {
    req.user = { id: req.get('actor') };
    next();
  }, router).listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => server.close());
  async function request(actor, method, status, verification, confirmation) {
    const url = 'http://127.0.0.1:' + server.address().port + (method === 'POST' ? '/export' : '/');
    const response = await fetch(url, { method, headers: { actor, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verification, confirmation }) });
    assert.equal(response.status, status);
    if (status === 200) return response.json();
  }
  const { db: apps } = require('../applications');
  const { db: library } = require('../library');
  const { db: resumes } = require('../resumes');
  for (const id of ['alice', 'bob']) {
    apps.prepare("INSERT INTO records VALUES(?,?,'{}','now')").run(id, id);
    apps.prepare("INSERT INTO organizer_items VALUES(?,?,'document',?,'{}')").run(id, id, id);
    apps.prepare("INSERT INTO organizer_files VALUES(?,1,'pdf','now','',X'41')").run(id);
    apps.prepare("INSERT INTO schedule VALUES(?,?,'now','{}')").run(id, id);
    resumes.prepare("INSERT INTO resumes VALUES(?,?,0,1)").run(id, id);
    resumes.prepare("INSERT INTO documents VALUES(?,'pdf',X'42','')").run(id);
    resumes.prepare("INSERT INTO versions VALUES(?,?,1,?,'title','','','','{}','now')").run(id, id, id);
    library.prepare("INSERT INTO entries VALUES(?,?,'answer','{}',1)").run(id, id);
  }
  await request('alice', 'POST', 403, 'incorrect');
  await request('alice', 'DELETE', 400, 'valid', 'no');
  assert.deepEqual(removed, []);
  const data = await request('alice', 'POST', 200, 'valid');
  assert.equal(JSON.stringify(data).includes('bob'), false);
  assert.equal(data.documents[0].base64, 'QQ==');
  assert.equal(data.resumeFiles[0].base64, 'Qg==');
  await request('alice', 'DELETE', 204, 'valid', 'DELETE');
  assert.deepEqual(removed, ['alice']);
  for (const [db, tables] of [[apps, ['records','organizer_items','organizer_files','schedule']],
    [library, ['entries']], [resumes, ['resumes','documents','versions']]]) {
    for (const table of tables) assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 1);
  }
  const remaining = await request('bob', 'POST', 200, 'valid');
  assert.equal(remaining.resumeFiles[0].fileId, 'bob');
  assert.equal(remaining.library[0].owner, 'bob');

  await t.test('legacy endpoint requires an administrator and cleans all associated data', async () => {
    const controller = require('../controllers/userController');
    async function remove(id, role, expected) {
      const response = {
        code: 200,
        status(code) { this.code = code; return this; },
        json(data) { assert.equal(data.success, expected === 200); },
      };
      await controller.deleteUser({ user: { id, role }, params: { id: 'bob' } }, response);
      assert.equal(response.code, expected);
    }
    await remove('bob', 'USER', 403);
    await remove('outsider', 'USER', 403);
    await remove('bob', 'ADMIN', 400);
    assert.deepEqual(removed, ['alice']);
    await remove('administrator', 'ADMIN', 200);
    assert.deepEqual(removed, ['alice', 'bob']);
    for (const [db, tables] of [[apps, ['records','organizer_items','organizer_files','schedule']],
      [library, ['entries']], [resumes, ['resumes','documents','versions']]]) {
      for (const table of tables) assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0);
    }
  });
});
