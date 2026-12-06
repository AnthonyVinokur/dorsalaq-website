import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export function validate(content) {
  if (!content || content.version !== 1 || !Array.isArray(content.pages) || !content.pages.length) throw Error('Invalid content contract');
  const ids = new Set();
  const files = ['index.html','assistant.html','ai-lab.html'];
  for (const p of content.pages) {
    if (!p || !/^[a-z][a-z0-9-]*$/.test(p.id) || ids.has(p.id) || typeof p.text !== 'string' || !p.text.trim() || p.text.length > 10000 || !['ordinary','sensitive'].includes(p.classification)) throw Error('Invalid or duplicate content entry');
    if (p.file !== undefined && !files.includes(p.file)) throw Error('Invalid page');
    if (p.kind !== undefined && !['text','attribute','rawtext'].includes(p.kind)) throw Error('Invalid binding kind');
    ids.add(p.id);
    if (/<[^>]*>|[\u0000-\u0008]/u.test(p.text)) throw Error('Markup/control characters prohibited');
  }
  return content.pages;
}
export const managedFiles = ['index.html','assistant.html','ai-lab.html'];
export const forFile = (pages,file) => pages.filter(p=>(p.file || 'index.html')===file);
export function render(template, pages) {
  const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  for (const p of pages) {
    const value = p.original !== undefined && p.originalText === p.text ? p.original : escape(p.text);
    if (p.kind === 'attribute' || p.kind === 'rawtext') {
      const attr = p.kind === 'rawtext' ? 'title' : p.attribute;
      if (!['title','aria-label','alt','placeholder'].includes(attr)) throw Error('Invalid attribute');
      const marker = `data-content-${attr}="${p.id}"`;
      const tags = [...template.matchAll(/<[a-z][^>]*>/gi)].filter(m=>m[0].includes(marker));
      if(tags.length!==1) throw Error(`Missing or duplicate marker: ${p.id}`);
      const tag=tags[0];
      if(p.kind==='rawtext') {
        const start=tag.index+tag[0].length, end=template.indexOf('</title>',start);
        if(end<start || !/^<title\b/i.test(tag[0])) throw Error('Invalid title binding');
        template=template.slice(0,start)+value+template.slice(end);
      } else {
        const re=new RegExp(`(\\s${attr}\\s*=\\s*)(["'])([\\s\\S]*?)\\2`,'i');
        const m=tag[0].match(re);
        if(!m) throw Error('Missing attribute '+p.id);
        const updated=tag[0].replace(re,()=>m[1]+m[2]+value+m[2]);
        template=template.slice(0,tag.index)+updated+template.slice(tag.index+tag[0].length);
      }
      continue;
    }
    const marker = `<!-- content:${p.id} -->`;
    const end = `<!-- /content:${p.id} -->`;
    const a = template.indexOf(marker), b = template.indexOf(end);
    if (a < 0 || b < a || template.lastIndexOf(marker)!==a || template.lastIndexOf(end)!==b) throw Error(`Missing or duplicate marker: ${p.id}`);
    template = template.slice(0,a+marker.length)+value+template.slice(b);
  }
  return template;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, manifest, html] = process.argv.slice(2);
  if (!['--check','--render'].includes(mode) || !manifest || !html) throw Error('Usage: content-gate.mjs --check|--render manifest html');
  const pages=validate(JSON.parse(fs.readFileSync(manifest,'utf8')));
  for(const file of html==='--all'?managedFiles:[html]) {
    const original=fs.readFileSync(file,'utf8'); const output=render(original,forFile(pages,file));
    if(mode==='--render') fs.writeFileSync(file,output); else if(output!==original) throw Error('Generated HTML drift: '+file);
  }
}
