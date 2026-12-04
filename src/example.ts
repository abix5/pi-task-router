import {chmod, copyFile, link, lstat, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';

const source=new URL('../examples/task-router.json',import.meta.url);
export const exampleName='task-router.example.json';

async function present(path:string) {
  try { await lstat(path);return true; }
  catch(error) { if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error; }
}

/** Publish complete bytes without replacing even a dangling destination symlink. */
export async function provisionExample(dir:string,requested=false) {
  const path=join(dir,exampleName),active=join(dir,'task-router.json');
  if((!requested && await present(active)) || await present(path))return {path,created:false};
  await mkdir(dir,{recursive:true,mode:0o700});
  const staging=await mkdtemp(join(dir,'.task-router-')),file=join(staging,'example');
  try {
    await copyFile(source,file);await chmod(file,0o600);
    if(!requested && await present(active))return {path,created:false};
    try { await link(file,path); }
    catch(error) { if((error as NodeJS.ErrnoException).code==='EEXIST')return {path,created:false};throw error; }
    return {path,created:true};
  } finally { await rm(staging,{recursive:true,force:true}); }
}
