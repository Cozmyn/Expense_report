import { useRef, useState } from 'react';

// One mutation at a time; a failed refresh must not re-enable stale actions.
export function useVerifiedRead() {
  const [state, setState] = useState<'loading'|'ready'|'failed'>('loading');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const read = async <T,>(load:()=>Promise<T>, apply:(data:T)=>void) => {
    setState('loading');
    try {const data=await load();apply(data);setState('ready');}
    catch(error){setState('failed');throw error;}
  };
  const write = async (action:()=>Promise<void>) => {
    if(lock.current || state!=='ready')return;
    lock.current=true;setSaving(true);
    try{await action();}finally{lock.current=false;setSaving(false);}
  };
  return {state,saving,read,write,blocked:state!=='ready'||saving};
}
