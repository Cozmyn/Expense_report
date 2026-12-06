import test from 'node:test';
import assert from 'node:assert/strict';
import { tableDensityKey, readTableDensity, writeTableDensity, supportsTableDensity } from '../src/tableDensity.mjs';
import { canVisit } from '../src/routes.mjs';

function memoryStorage(){
  const data=new Map();
  return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
}
test('table density is account-scoped, opt-in and persists only valid values',()=>{
  const storage=memoryStorage();
  assert.equal(readTableDensity(storage,'demo-finance'),'comfort');
  assert.equal(writeTableDensity(storage,'demo-finance','compact'),true);
  assert.equal(readTableDensity(storage,'demo-finance'),'compact');
  assert.equal(readTableDensity(storage,'demo-admin'),'comfort');
  assert.equal(writeTableDensity(storage,'demo-admin','comfort'),true);
  assert.notEqual(tableDensityKey('demo-finance'),tableDensityKey('demo-admin'));
  assert.equal(writeTableDensity(storage,'demo-finance','invalid'),false);
  assert.equal(readTableDensity(storage,'demo-finance'),'compact');
  assert.equal(readTableDensity(storage,undefined),'comfort');
  assert.equal(writeTableDensity(storage,undefined,'compact'),false);
  assert.equal(writeTableDensity(undefined,'demo-finance','compact'),false);
  const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};
  assert.equal(readTableDensity(blocked,'demo-finance'),'comfort');
  assert.equal(writeTableDensity(blocked,'demo-finance','compact'),false);
});
test('density preference is presentation only and never widens canVisit',()=>{
  const pages=['dashboard','reports','detail','finance','finance-suppliers','posting','cards','card-exceptions','finance-overview','users','settings','jobs','audit','finance-tax','ocr-templates','forbidden'];
  for(const roles of [['Employee'],['Employee','Manager'],['Finance'],['Admin'],['Auditor'],['Finance','Admin']]){
    for(const page of pages){
      if(supportsTableDensity(page,roles))assert.equal(canVisit({page},roles),true);
      if(!roles.some(r=>r==='Finance'||r==='Admin'||r==='Auditor'))assert.equal(supportsTableDensity(page,roles),false);
    }
  }
  assert.equal(supportsTableDensity('finance',['Finance']),true);
  assert.equal(supportsTableDensity('users',['Admin']),true);
  assert.equal(supportsTableDensity('audit',['Admin']),true);
  assert.equal(supportsTableDensity('audit',['Auditor']),true);
  assert.equal(supportsTableDensity('finance-overview',['Auditor']),true);
  for(const page of ['finance','users','posting','detail','reports','settings'])
    assert.equal(supportsTableDensity(page,['Auditor']),false);
  assert.equal(supportsTableDensity('detail',['Finance']),false);
  assert.equal(supportsTableDensity('finance',['Admin']),false);
});
