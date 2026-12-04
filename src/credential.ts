import {closeSync,constants,fstatSync,openSync,readSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

export type KeyReference={apiKeyEnv:string;apiKeyFile?:never}|{apiKeyFile:string;apiKeyEnv?:never};

/** Resolve only for the outbound request. No path, contents or fs error escapes. */
export function requestKey(ref:KeyReference,env:Readonly<Record<string,string|undefined>>):string|undefined {
  if(ref.apiKeyEnv!==undefined){
    const value=Object.hasOwn(env,ref.apiKeyEnv)?env[ref.apiKeyEnv]:undefined;
    return value?.trim()?value:undefined;
  }
  try {
    const path=ref.apiKeyFile.startsWith('~/')?join(homedir(),ref.apiKeyFile.slice(2)):ref.apiKeyFile;
    const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
      const st=fstatSync(fd);
      if(!st.isFile() || st.uid!==process.getuid?.() || (st.mode&0o077) || st.size<1 || st.size>16384)return;
      const bytes=Buffer.alloc(st.size+1),n=readSync(fd,bytes);
      if(n!==st.size)return;
      const token=bytes.toString('utf8',0,n).trim();return /^[\x21-\x7e]+$/.test(token)?token:undefined;
    } finally {closeSync(fd);}
  } catch {return undefined;}
}
