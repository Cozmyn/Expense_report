import { useState } from 'react';
import { readTableDensity, writeTableDensity, type TableDensity } from './tableDensity.mjs';

function localPreferences():Storage|undefined {
  try{return window.localStorage;}catch{return undefined;}
}

// Account-scoped UI preference. No server synchronization or authorization.
export function useTableDensity(userId:string|undefined) {
  const [override,setOverride]=useState<{userId:string;density:TableDensity}|null>(null);
  const density=override&&override.userId===userId
    ?override.density:readTableDensity(localPreferences(),userId);
  function toggle() {
    if(!userId)return;
    const value=density==='compact'?'comfort':'compact';
    writeTableDensity(localPreferences(),userId,value);
    setOverride({userId,density:value});
  }
  return {density,toggle};
}
