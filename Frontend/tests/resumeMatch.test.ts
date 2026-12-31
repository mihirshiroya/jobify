import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankResumes } from '../src/pages/resumeMatch.ts';

const front = {versionId:'1', title:'Web', skills:'React.js, TS, JavaScript',
  active:true, version:1, targetRole:'Frontend', isDefault:false};
const back = {...front, versionId:'2', title:'Server', skills:'Java C++', targetRole:'Backend', isDefault:true};

test('ranking normalizes aliases, avoids substring matches and excludes inactive versions', () => {
  const results = rankResumes('Frontend', 'React and TypeScript with Java and C#', ['React.js', 'JS'], [
    back, front, {...front, active:false},
  ]);
  assert.equal(results.length, 2);
  assert.equal(results[0].candidate.title, 'Web');
  assert.equal(results[0].score, 60);
  assert.deepEqual(results[0].missing, ['Java','C#']);
  assert.deepEqual(results[1].matched, ['Java']);
});

test('use source labels, break ties by role and suppress empty comparisons', () => {
  assert.deepEqual(rankResumes('Designer', '', [], [front]), []);
  const matches = rankResumes('Senior Frontend', '', ['Communication'], [back,front]);
  assert.equal(matches[0].candidate.title, 'Web');
  assert.deepEqual(matches[0].missing, ['Communication']);
});
