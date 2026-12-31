import test from 'node:test';
import assert from 'node:assert/strict';
import { platform, profileValue, careerPage } from './assistant.mjs';

test('career providers require a matching domain, not a substring', () => {
  assert.equal(platform('jobs.lever.co'), 'Lever');
  assert.equal(platform('job-boards.greenhouse.io'), 'Greenhouse');
  assert.equal(platform('company.wd5.myworkdayjobs.com'), 'Workday');
  assert.equal(platform('jobs.lever.co.invalid'), 'Other');
});

test('only explicit, non-sensitive labels match', () => {
  const user = { firstName: 'Jane', email: 'jane@example.org' };
  assert.equal(profileValue('firstName', user, []), 'Jane');
  assert.equal(profileValue('Email Address *', user, []), user.email);
  assert.equal(profileValue('Skills', user, ['SQL','R']), 'SQL, R');
  for (const key of ['Email password', 'Work authorization', 'constructor', 'Credit card'])
    assert.equal(profileValue(key, user, []), undefined);
});

test('scan and fill omit hidden, credential, populated and changed fields, never submit', () => {
  class Field {
    constructor(type, name) { Object.assign(this, { type, name }); }
    getClientRects() { return [1]; }
    closest() { return null; }
    getAttribute() { return null; }
    dispatchEvent(event) { assert.ok(['input','change'].includes(event.type)); }
    set value(v) { this.content = v; }
    get value() { return this.content || ''; }
  }
  const elements = ['text','email','password','hidden','submit','file'].map(type => new Field(type, 'Email'));
  globalThis.document = { querySelectorAll: () => elements, querySelector: () => null };
  globalThis.getComputedStyle = () => ({ opacity: 1 });
  const updates = careerPage('scan').fields.map(field => ({ ...field, value: 'reviewed' }));
  assert.equal(updates.length, 2);
  elements[0].value = 'typed by user';
  elements[1].name = 'Other';
  assert.equal(careerPage('fill', updates), 0);
  elements[1].name = 'Email';
  assert.equal(careerPage('fill', updates), 1);
  assert.equal(elements[0].value, 'typed by user');
  assert.equal(elements[1].value, 'reviewed');
});

test('provider-specific field hints are scoped to matching sites and respect labels',()=>{
 const el={type:'text',getClientRects:()=>[1],closest:()=>null,getAttribute:()=>null};
 globalThis.getComputedStyle=()=>({opacity:1});
 function label(hostname,name,autocomplete=''){
   globalThis.document={location:{hostname},querySelector:()=>null,querySelectorAll:()=>[{...el,name,autocomplete}]};
   return careerPage('scan').fields[0].label;
 }
 assert.equal(label('careers.wd5.myworkdayjobs.com','legalNameSection_firstName'),'First name');
 assert.equal(label('boards.greenhouse.io','job_application[last_name]'),'last_name');
 assert.equal(label('jobs.lever.co','urls[LinkedIn]'),'LinkedIn');
 assert.equal(label('other.example','urls[LinkedIn]'),'urls[LinkedIn]');
 assert.equal(label('other.example','fname','given-name'),'First name');
 el.labels=[{innerText:'Recruiter name'}];
 assert.equal(label('jobs.lever.co','name'),'Recruiter name');
});
