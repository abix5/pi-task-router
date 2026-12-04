import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseConfig} from '../src/config.ts';
import {post} from '../src/adapters/http.ts';
import {bridgeSource} from '../src/quota-source.ts';

const policy=()=>JSON.parse(readFileSync(new URL('../examples/task-router.json',import.meta.url)));
for(const target of ['classifier','quota'])test(`${target} requires one valid key reference`,()=>{
 const p=policy(),ref=target==='classifier'?p.classifier:p.quota.source;
 ref.apiKeyFile='~/child.key';assert.throws(()=>parseConfig(p));
 delete ref.apiKeyEnv;assert.doesNotThrow(()=>parseConfig(p));
 for(const path of ['',false,'relative','~other/key']){ref.apiKeyFile=path;assert.throws(()=>parseConfig(p));}
 delete ref.apiKeyFile;assert.throws(()=>parseConfig(p));
});
test('remote transports reread private tokens and refuse unsafe files without a request',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'child-key-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const apiKeyFile=join(dir,'key'),calls=[],signal=new AbortController().signal;
 const transport={env:{},fetch:async(url,init)=>{calls.push(new Headers(init.headers).get('Authorization'));return Response.json({});}};
 const ref={apiKeyFile},bridge=bridgeSource({source:{...ref,origin:'https://quota.example',providers:{p:'claude'},timeoutMs:1000}},transport);
 const classify=()=>post({...ref,endpoint:'https://classifier.example'},transport,{},signal);
 const quota=()=>bridge({provider:'p',model:'worker',session:'child'},signal);
 for(const key of ['first-test-token','rotated-test-token']){
   writeFileSync(apiKeyFile,key+'\n',{mode:0o600});await classify();await quota();
   assert.deepEqual(calls.splice(0),Array(2).fill(`Bearer ${key}`));
 }
 const rejected=async()=>{await assert.rejects(classify(),{message:'auth'});assert.equal(await quota(),null);assert.deepEqual(calls,[]);};
 chmodSync(apiKeyFile,0o640);await rejected();chmodSync(apiKeyFile,0o600);
 writeFileSync(apiKeyFile,'\n');await rejected();rmSync(apiKeyFile);await rejected();
 const other=join(dir,'private');writeFileSync(other,'other-test-token',{mode:0o600});symlinkSync(other,apiKeyFile);
 await classify();await quota();assert.deepEqual(calls.splice(0),Array(2).fill('Bearer other-test-token'));
 chmodSync(other,0o640);await rejected();rmSync(other);await rejected();
});
