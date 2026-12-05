import {test} from 'node:test';import assert from 'node:assert/strict';import {entries,migrate} from './content-migrate.mjs';import {render,validate} from './content-gate.mjs';
const html=entries.map(([id,text,tag])=>tag+text+(tag.startsWith('<h2')?'</h2>':'</p>')).join('\r\n');
test('migration preserves all original bytes outside markers',()=>{const r=migrate(html);assert.equal(r.html.replace(/<!-- \/?content:[a-z-]+ -->/g,''),html);assert.equal(render(r.html,validate(r.manifest)),r.html)});
test('missing original fails',()=>assert.throws(()=>migrate('')));
test('ambiguous original fails',()=>assert.throws(()=>migrate(html+html)));
