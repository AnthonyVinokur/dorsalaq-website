import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validate,render,forFile,managedFiles} from './content-gate.mjs';
const pages=validate(JSON.parse(fs.readFileSync('content/site.json','utf8')));
for(const file of managedFiles){
 test(`${file}: bindings round trip and ordinary edit`,()=>{
  const original=fs.readFileSync(file,'utf8'), entries=forFile(pages,file);
  assert.ok(entries.length);assert.equal(render(original,entries),original);
  const target=entries.find(e=>e.classification==='ordinary');assert.ok(target);
  const changed=entries.map(e=>e===target?{...e,text:'New & revised label'}:e);
  const output=render(original,changed);assert.notEqual(output,original);assert.match(output,/New &amp; revised label/);assert.equal(render(output,entries),original);
 });
}
test('anatomy title editable',()=>assert.equal(pages.find(e=>e.id==='anatomy-title').classification,'ordinary'));
test('attribute edit safely escaped',()=>{
 const e=pages.find(e=>e.kind==='attribute'&&e.classification==='ordinary');assert.ok(e);
 const original=fs.readFileSync(e.file,'utf8');const changed={...e,text:'A "quoted" & label'};
 assert.match(render(original,[changed]),/A &quot;quoted&quot; &amp; label/);
});
test('path traversal rejected',()=>assert.throws(()=>validate({version:1,pages:[{...pages[0],file:'../index.html'}]})));
