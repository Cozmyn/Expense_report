import test from 'node:test';
import assert from 'node:assert/strict';
import { routeInventory } from '../scripts/ui-inventory.mjs';
import { pageGuide, pageGuides } from '../src/pageGuides.mjs';
import { canVisit, readRoute } from '../src/routes.mjs';

test('every authenticated destination and report tab has a bilingual contextual guide',()=>{
  const routes=routeInventory();
  const pages=[...new Set(routes.map(route=>route.page))].sort();
  assert.deepEqual(Object.keys(pageGuides).sort(),pages);
  const art=new Set();
  for(const page of pages){
    const guide=pageGuide(page);
    art.add(guide.art);
    assert.equal(guide.steps.length,3,page);
    for(const pair of [guide.goal,...guide.steps,...(guide.note?[guide.note]:[])]){
      assert.equal(pair.length,2,page);
      assert.ok(pair.every(value=>typeof value==='string'&&value.trim().length>0),page);
      assert.notEqual(pair[0],pair[1],page);
    }
  }
  assert.equal(art.size,8);
  assert.equal(pageGuide('not-found'),null);
  assert.equal(pageGuide('forbidden'),null);
  assert.equal(pageGuide('constructor'),null);
});
test('new guides do not change destination authorization',()=>{
  for(const page of ['finance-tax','finance-currency','finance-vehicles','erp-acceptance','ocr-templates','employee-import']){
    assert.ok(pageGuide(page));
    assert.equal(canVisit(readRoute('/'+page),['Admin']),true,page);
    assert.equal(canVisit(readRoute('/'+page),['Employee']),false,page);
    assert.equal(canVisit(readRoute('/'+page),['Finance']),false,page);
  }
  assert.equal(canVisit(readRoute('/card-exceptions'),['Finance']),true);
  assert.equal(canVisit(readRoute('/card-exceptions'),['Admin']),false);
});
