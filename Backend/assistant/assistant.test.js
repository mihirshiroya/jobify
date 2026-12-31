const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createRouter } = require('./index');

test('only explicit, consented text reaches the provider and errors stay private', async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (previous !== undefined) process.env.OPENAI_API_KEY = previous;
    else delete process.env.OPENAI_API_KEY;
  });
  const calls = [];
  const router = createRouter(async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    if (calls.length > 1) throw Error('Private provider response');
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: 'Review draft' }],
        },
      ],
    });
  });
  const server = express()
    .use(
      express.json(),
      (req, res, next) => {
        req.user = { id: 'private-id', email: 'private-email' };
        next();
      },
      router,
    )
    .listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const send = (body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const data = {
    mode: 'Role match',
    context: 'I work with Go.',
    consent: true,
    private: 'unrelated',
  };
  assert.equal((await send(data)).status, 503);
  process.env.OPENAI_API_KEY = 'test-only';
  assert.equal((await send({ ...data, consent: 'true' })).status, 400);
  assert.equal(
    (await send({ ...data, context: 'x'.repeat(24001) })).status,
    400,
  );
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await send(data)).json(), { draft: 'Review draft' });
  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(calls[0].body.input, data.context);
  assert.equal(calls[0].body.store, false);
  assert.doesNotMatch(
    JSON.stringify(calls),
    /private-id|private-email|unrelated/,
  );
  const error = await send(data);
  assert.equal(error.status, 502);
  assert.doesNotMatch(await error.text(), /Private provider response/);
  assert.equal((await send(data)).status, 429);
});
