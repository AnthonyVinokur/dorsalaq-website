import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export function validate(content) {
  if (!content || content.version !== 1 || !Array.isArray(content.pages) || !content.pages.length) throw Error('Invalid content contract');
  const ids = new Set();
  for (const p of content.pages) {
    if (!p || !/^[a-z][a-z0-9-]*$/.test(p.id) || ids.has(p.id) || typeof p.text !== 'string' || !p.text.trim() || p.text.length > 10000 || !['ordinary','sensitive'].includes(p.classification)) throw Error('Invalid or duplicate content entry');
    ids.add(p.id);
    if (/<[^>]*>|[\u0000-\u0008]/u.test(p.text)) throw Error('Markup/control characters prohibited');
  }
  return content.pages;
}
export function render(template, pages) {
  const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  for (const p of pages) {
    const marker = `<!-- content:${p.id} -->`;
    const end = `<!-- /content:${p.id} -->`;
    const a = template.indexOf(marker), b = template.indexOf(end);
    if (a < 0 || b < a || template.lastIndexOf(marker)!==a || template.lastIndexOf(end)!==b) throw Error(`Missing or duplicate marker: ${p.id}`);
    template = template.slice(0,a+marker.length)+escape(p.text)+template.slice(b);
  }
  return template;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, manifest, html] = process.argv.slice(2);
  if (!['--check','--render'].includes(mode) || !manifest || !html) throw Error('Usage: content-gate.mjs --check|--render manifest html');
  const original = fs.readFileSync(html,'utf8');
  const output = render(original,validate(JSON.parse(fs.readFileSync(manifest,'utf8'))));
  if (mode==='--render') fs.writeFileSync(html,output);
  else if (output!==original) throw Error('Generated HTML drift');
}
