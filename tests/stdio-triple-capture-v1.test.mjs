import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyTripleStdioCapture as verify} from '../bin/stdio-triple-capture-v1.mjs';
const c=JSON.parse(readFileSync(new URL('../fixtures/stdio-triple-endpoint/v1/manifest.json',import.meta.url),'utf8'));
const source=readFileSync(new URL('../'+c.fixture,import.meta.url),'utf8');
const capture=r=>({exitCode:r.exitCode,admissionFailure:r.admissionFailure,stdout:Buffer.from(r.stdout_hex,'hex'),stderr:Buffer.from(r.stderr_hex,'hex'),stdmeta:Buffer.from(r.stdmeta_hex,'hex')});
test('manifest is target-only, with all canonical aliases and distinct expected bytes',()=>{
 assert.equal(c.status,'TARGET_NOT_EXECUTED');assert.equal(c.aliases['stdio.meta'],'process.stdmeta');
 assert.match(source,/stdio\.meta\.write_line\("é"\)/);assert.match(source,/process\.stdmeta\.write_line\("😀"\)/);
 const [bound,fallback]=c.runs;
 assert.equal(capture(bound).stdmeta.toString('utf8'),'é\n😀\n\n');
 assert.equal(capture(bound).stdout.toString('utf8'),'out\ndone\n');
 assert.equal(capture(bound).stderr.toString('utf8'),'err\n');
 assert.equal(capture(fallback).stdout.toString('utf8'),'out\ndone\n');
 assert.equal(capture(fallback).stderr.toString('utf8'),'é\nerr\n😀\n\n');
 assert.equal(capture(fallback).stdmeta.length,0);assert.equal(fallback.admissionFailure,null);
 assert.equal(c.binding_policy.default,'stderr');
 for(const r of c.runs)assert.equal(verify(r,capture(r)),true);
});
test('false success, sink leakage, invalid encoding, missing captures and inconsistent exit fail closed',()=>{
 const r=c.runs[0];
 for(const mutate of [
  x=>delete x.stdmeta,x=>x.metadata=x.stdmeta,x=>x.stdout=Buffer.concat([x.stdout,x.stdmeta]),
  x=>{[x.stderr,x.stdmeta]=[x.stdmeta,x.stderr];},x=>x.stdmeta=Buffer.from('é\n😀\n'),
  x=>x.stdmeta=Uint8Array.of(0xff),x=>x.stdmeta='é\n😀\n\n',
  x=>x.exitCode=0,x=>x.admissionFailure='METADATA_UNAVAILABLE'
 ]){const x=capture(r);mutate(x);assert.throws(()=>verify(r,x));}
 const u=c.runs[1],x=capture(u);x.admissionFailure='METADATA_UNAVAILABLE';assert.throws(()=>verify(u,x));
 assert.throws(()=>verify(u,capture(r))); const y=capture(u);y.stderr=Buffer.from('err\né\n😀\n\n');assert.throws(()=>verify(u,y));
 assert.throws(()=>verify({...r,stdmeta_hex:'zz'},capture(r)));
});
