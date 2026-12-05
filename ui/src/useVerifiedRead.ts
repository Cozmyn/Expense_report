import { useRef, useState } from 'react';

// Ignore an older read completing after a newer request. A failed refresh
// must not re-enable a stale action; mutation locking is synchronous.
export function useVerifiedRead() {
  const [state, setState] = useState<'loading'|'ready'|'failed'>('loading');
  const current=useRef(state), sequence=useRef(0);
  const [saving,setSaving]=useState(false);
  const lock=useRef(false);
  const mark=(next:typeof state)=>{current.current=next;setState(next);};
  const read=async <T,>(load:()=>Promise<T>,apply:(data:T)=>void)=>{
    const seq=++sequence.current;mark('loading');
    try{const data=await load();if(seq===sequence.current){apply(data);mark('ready');}}
    catch(error){if(seq===sequence.current){mark('failed');throw error;}}
  };
  const write=async(action:()=>Promise<void>)=>{
    if(lock.current||current.current!=='ready')return;
    lock.current=true;setSaving(true);
    try{await action();}finally{lock.current=false;setSaving(false);}
  };
  return {state,saving,read,write,blocked:state!=='ready'||saving};
}
