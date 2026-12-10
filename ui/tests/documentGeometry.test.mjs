import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRegion, normalizeRegions, receiptRegionBounds } from '../src/documentGeometry.mjs';

test('all three receipt crops survive the exact decimal string API format', () => {
  const regions = [
    { page: 1, x: '0.0', y: '0.0', width: '0.332667', height: '1.0' },
    { page: 1, x: '0.332667', y: '0.0', width: '0.332666', height: '1.0' },
    { page: 1, x: '0.665333', y: '0.0', width: '0.334667', height: '1.0' },
  ];
  for (const region of regions) {
    const normalized = normalizeRegion(region);
    const bounds = receiptRegionBounds([region], 1);
    assert.ok(bounds);
    assert.equal(bounds.x, Number(region.x));
    assert.ok(Math.abs(bounds.width - Number(region.width)) < 1e-8);
    assert.equal(bounds.height, 1);
    assert.ok(Math.abs(normalized.width - bounds.width) < 1e-8);
  }
  assert.equal(receiptRegionBounds(regions, 2), null);
});

test('mixed visible rectangles retain their page and do not expand beyond it', () => {
  const regions = [
    { page: 2, x: '.1', y: '0.1', width: '0.2', height: '0.1' },
    { page: 2, x: '0.4', y: '0.5', width: '0.2', height: '0.3' },
  ];
  // The wire format always uses a leading zero; malformed values are rejected.
  assert.equal(normalizeRegion(regions[0]), null);
  regions[0].x = '0.1';
  const bounds = receiptRegionBounds(regions, 2);
  assert.equal(bounds.x, 0.1);
  assert.equal(bounds.y, 0.1);
  assert.ok(Math.abs(bounds.width - 0.5) < 1e-8);
  assert.ok(Math.abs(bounds.height - 0.7) < 1e-8);
  assert.equal(receiptRegionBounds([{page:1,x:0,y:0,width:1,height:1}], 1), null);
});

test('invalid coordinates are not converted into fake full-page evidence', () => {
  const good = {page:1,x:0,y:0,width:0.5,height:1};
  for (const region of [{...good, x:null}, {...good, width:'0.3x'}, {...good,y:''},
    {...good,page:1.5}, {...good,width:2}, {...good,height:0}]) {
    assert.equal(normalizeRegion(region), null);
  }
  assert.deepEqual(normalizeRegions([good,null]), [good]);
});
