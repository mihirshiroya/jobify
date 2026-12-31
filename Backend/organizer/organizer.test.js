const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
process.env.APPLICATIONS_DB = ':memory:';
const applications = require('../applications');
const organizer = require('./index');
const data = 'UEsDBBQAAAAIAESKn13IOoMtTAAAAHUAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK1GoyM3JK7Yqt1UqT1Gysym3SspPqQTRBSCixM4xJdFGH8QAkQVIEsHZmTk5xVYKXsE6Cs7BwSiK9GHG6CMssgMAUEsBAhQDFAAAAAgARIqfXcg6gy1MAAAAdQAAABEAAAAAAAAAAAAAAIABAAAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAABAAEAPwAAAHsAAAAAAA==';

test('private document versions, contacts and application ownership',async t => {
  const app = express().use(express.json(), (req,res,next) => {
    req.user = { id:req.get('actor') };
    next();
  });
  app.use('/applications',applications);
  app.use(organizer);
  app.use((error,req,res,next) => res.status(error.status || 500).json({message:error.message}));
  const server = app.listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  async function request(method,path,status,body,actor = 'A') {
    const result = await fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
      method,headers:{actor,'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    const response = Buffer.from(await result.arrayBuffer());
    assert.equal(result.status,status,response.toString());
    return result.headers.get('content-type')?.startsWith('application/json') ? JSON.parse(response) : response;
  }
  const { id:applicationId } = await request('POST','applications',201,{title:'Dev',company:'Example'});
  const contact = { kind:'contact',name:'Ada',applicationId };
  await request('POST','',404,contact,'B');
  const { id } = await request('POST','',201,contact);
  const event = { activity:'Follow-up sent',happened:'2026-01-01' };
  await request('POST',id+'/history',404,event,'B');
  await request('POST',id+'/history',400,{...event,happened:'2026-02-31'});
  await request('POST',id+'/history',201,event);
  const doc = { kind:'document',name:'Offer',category:'Offer letter',applicationId,data };
  const { id:file } = await request('POST','',201,doc);
  await request('POST',file+'/versions',201,{data});
  await request('GET',file+'/versions/1',404,undefined,'B');
  await request('DELETE',file,404,undefined,'B');
  assert.deepEqual(await request('GET',file+'/versions/1',200),Buffer.from(data,'base64'));
  assert.match((await request('GET',file+'/versions/2?preview=1',200)).text,/Ada/);
  await request('DELETE','applications/'+applicationId,204);
  const { items } = await request('GET','',200);
  assert.ok(items.every(item => item.applicationId === null));
  assert.equal(items[0].versions.length,2);
  assert.equal(items[1].history[0].activity,event.activity);
  await request('DELETE',file,204);
  await request('GET',file+'/versions/2',404);
});
