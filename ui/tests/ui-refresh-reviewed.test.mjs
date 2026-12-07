import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReviewedVisualRows,reviewedFingerprint } from '../e2e/ui-refresh-reviewed.mjs';

const row='login 390 '+'a'.repeat(64)+' 100,110,4000 100,110,4001 100,110,4002 100,110,4003';
const reasons={login:'Reviewed footer reflow'};
test('review binds every individual theme/language to explicit geometry and count',()=>{
  const review=parseReviewedVisualRows(row,['login-390'],reasons);
  assert.equal(review.cases.size,4);
  assert.deepEqual(review.cases.get('login-390-dark-en').expectedDimensions,{before:[390,100],after:[390,110]});
  assert.equal(review.cases.get('login-390-dark-en').maxChangedRatio,4003/42900);
  assert.throws(()=>parseReviewedVisualRows(row,['login-390','login-1440'],reasons),/coverage/);
  assert.throws(()=>parseReviewedVisualRows(row+'\n'+row,['login-390'],reasons),/duplicate/);
  assert.throws(()=>parseReviewedVisualRows(row,['login-390'],{}),/Invalid/);
  assert.throws(()=>parseReviewedVisualRows(row.replace('100,110,4000','100,110,999999'),['login-390'],reasons),/geometry/);
});
test('exact fingerprints reject changed images even when the changed pixel count and dimensions match',()=>{
  const pair={key:'login-390-light-ro',beforeSha256:'a'.repeat(64),afterSha256:'b'.repeat(64),before:[390,100],after:[390,110],changed:4000};
  const digest=reviewedFingerprint([pair]);
  assert.match(digest,/^[a-f0-9]{64}$/);
  assert.notEqual(reviewedFingerprint([{...pair,afterSha256:'c'.repeat(64)}]),digest);
  assert.notEqual(reviewedFingerprint([{...pair,changed:3999}]),digest);
  assert.notEqual(reviewedFingerprint([]),digest);
});
