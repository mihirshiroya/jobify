const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
process.env.RESUME_DB = process.env.APPLICATIONS_DB = ':memory:';
const resumes = require('./index');
const applications = require('../applications');

// Minimal document part containing "Ada" and "Skills: JS, CSS".
const data = 'UEsDBBQAAAAIAESKn13IOoMtTAAAAHUAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK1GoyM3JK7Yqt1UqT1Gysym3SspPqQTRBSCixM4xJdFGH8QAkQVIEsHZmTk5xVYKXsE6Cs7BwSiK9GHG6CMssgMAUEsBAhQDFAAAAAgARIqfXcg6gy1MAAAAdQAAABEAAAAAAAAAAAAAAIABAAAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAABAAEAPwAAAHsAAAAAAA==';

test('private documents, immutable versions, defaults and application retention', async t => {
  const app = express().use(express.json(), (req, res, next) => {
    req.user = { id: req.get('actor') };
    next();
  });
  app.use('/applications', applications);
  app.use(resumes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({message: error.message}));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  async function request(method, path, status, body, actor = 'A') {
    const result = await fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
      method, headers: {actor, 'Content-Type':'application/json'}, body:JSON.stringify(body)
    });
    const response = Buffer.from(await result.arrayBuffer());
    assert.equal(result.status, status, response.toString());
    return result.headers.get('content-type')?.startsWith('application/json') ? JSON.parse(response) : response;
  }
  await request('POST', '', 422, {data:'abcd',title:'Broken'});
  const first = await request('POST', '', 201, {data,title:'Frontend',isDefault:true});
  assert.equal(first.skills, 'JS, CSS');
  assert.equal(first.fields.name, 'Ada');
  const file = 'versions/' + first.versionId + '/file';
  assert.deepEqual(await request('GET',file,200), Buffer.from(data, 'base64'));
  await request('GET',file,404,undefined,'B');
  await request('GET',first.id,404,undefined,'B');
  await request('DELETE',first.id,404,undefined,'B');
  assert.equal(resumes.getVersion('B', first.versionId), undefined);
  const second = await request('PUT',first.id,200,{...first,title:'Full stack',fields:{skills:'Python'}});
  assert.equal(second.version,2);
  assert.equal(second.skills,'Python');
  await request('PUT',first.id,409,first);
  assert.equal(resumes.getVersion('A',first.versionId).skills,first.skills);
  const third = await request('POST',first.id+'/versions',201,{data});
  assert.equal(third.version,3);
  assert.equal((await request('GET',first.id+'/versions',200)).length,3);
  const copy = await request('POST',first.id+'/duplicate',201);
  await request('PUT',copy.id,200,{...copy,isDefault:true});
  assert.equal((await request('GET',first.id,200)).isDefault,false);
  await request('DELETE',copy.id,204);
  await request('POST','applications',201,{
    title:'Dev',company:'Jobify',url:'https://example.com',status:'Saved',resumeVersionId:first.versionId
  });
  await request('DELETE',first.id,409);
  assert.deepEqual(await request('GET',file,200), Buffer.from(data, 'base64'));
});
