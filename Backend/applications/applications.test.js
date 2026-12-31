const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
process.env.APPLICATIONS_DB = ':memory:';
const router = require('./index');

test('saved jobs, conversion, ownership, submission and timeline', async t => {
  const server = express().use(express.json(), (req,res,next) => {
    req.user = {id:req.get('actor')};
    next();
  },router).listen(0,'127.0.0.1');
  await require('node:events').once(server,'listening');
  t.after(() => server.close());
  async function request(method,path,status,body,actor='A') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
      method,headers:{actor,'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    const data = response.status === 204 ? null : await response.json();
    assert.equal(response.status,status,JSON.stringify(data));
    return data;
  }
  const job = {title:'Developer',company:'Company',url:'https://example.com/jobs/1',status:'Saved'};
  await request('POST','',400,{...job,url:'javascript:alert(1)'});
  const {id} = await request('POST','',201,job);
  assert.equal((await request("GET","analytics",200)).summary.saved,1);
  assert.equal((await request("GET","analytics",200,undefined,"B")).summary.saved,0);
  await request('POST','',409,job);
  await request('GET',id,404,undefined,'B');
  await request('DELETE',id,404,undefined,'B');
  await request('GET',id+'/timeline',404,undefined,'B');
  await request('PUT',id,404,job,'B');
  assert.deepEqual(await request('GET','',200,undefined,'B'),[]);
  await request('PUT',id,200,{status:'Preparing'});
  await request('POST',id+'/status',400,{status:'Applied'});
  const resumePath = require.resolve('../resumes');
  const previous = require.cache[resumePath];
  t.after(()=>{require.cache[resumePath]=previous;});
  require.cache[resumePath] = {loaded:true,exports:{getVersion:(owner,version) =>
    owner === 'A' && version === 'r1' ? {title:'Developer',version:2} : null}};
  await request('PUT',id,400,{resumeVersionId:'other'});
  const result = await request('PUT',id,200,{resumeVersionId:'r1',status:'Applied'});
  assert.ok(result.appliedAt);
  assert.equal(result.resumeTitle,'Developer · v2');
  assert.ok(router.isVersionInUse('A','r1'));
  await request('PUT',id,400,{resumeVersionId:null});
  await request('POST',id+'/events',200,{notes:'Recruiter called'});
  const timeline = await request('GET',id+'/timeline',200);
  assert.equal(timeline.length,4);
  assert.equal(timeline[0].notes,'Recruiter called');
  assert.equal(timeline[1].previousStatus,'Preparing');
  assert.equal(timeline[1].newStatus,'Applied');
  await request('DELETE',id,204);
  await request('GET',id+'/timeline',404);
  assert.equal(router.isVersionInUse('A','r1'),false);
});
