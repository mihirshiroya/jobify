const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
process.env.APPLICATIONS_DB = ':memory:';
const records = require('../applications');
const schedule = require('./index');

test('interview ownership, rescheduling, reminders, recurrence and cleanup', async (t) => {
  const server = express()
    .use(express.json(), (req, res, next) => {
      req.user = { id: req.get('actor') };
      next();
    })
    .use('/jobs', records)
    .use('/schedule', schedule)
    .listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => server.close());
  const request = async (method, path, status, body, actor = 'A') => {
    const response = await fetch(
      'http://127.0.0.1:' + server.address().port + '/' + path,
      {
        method,
        headers: { actor, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    assert.equal(response.status, status);
    return status === 204 ? null : response.json();
  };
  const { id } = await request('POST', 'jobs', 201, {
    company: 'Acme',
    title: 'Engineer',
  });
  const data = {
    applicationId: id,
    title: 'Technical round',
    kind: 'interview',
    scheduledAt: '2030-01-01T12:00:00.000Z',
    reminder: 15,
  };
  await request('POST', 'schedule', 400, data, 'B');
  await request('POST', 'schedule', 400, { ...data, timeZone: 'wrong' });
  await request('POST', 'schedule', 400, {
    ...data,
    meetingLink: 'javascript:bad()',
  });
  const interview = await request('POST', 'schedule', 201, data);
  assert.equal(interview.reminder, 15);
  assert.deepEqual(await request('GET', 'schedule', 200, undefined, 'B'), []);
  await request('DELETE', 'schedule/' + interview.id, 404, undefined, 'B');
  await request(
    'PUT',
    'schedule/' + interview.id,
    404,
    { status: 'Cancelled' },
    'B',
  );
  await request('PUT', 'schedule/' + interview.id, 200, {
    status: 'Rescheduled',
    scheduledAt: '2030-01-02T12:00:00.000Z',
  });
  const task = await request('POST', 'schedule', 201, {
    ...data,
    kind: 'task',
    repeat: 7,
  });
  for (let i = 0; i < 2; i++)
    await request('PUT', 'schedule/' + task.id, 200, { status: 'Completed' });
  const list = await request('GET', 'schedule', 200);
  assert.equal(list.length, 3);
  assert.equal(list[2].scheduledAt, '2030-01-08T12:00:00.000Z');
  assert.equal(list[2].status, 'Open');
  assert.equal(list[1].status, 'Rescheduled');
  await request('DELETE', 'jobs/' + id, 204);
  assert.deepEqual(await request('GET', 'schedule', 200), []);
});
