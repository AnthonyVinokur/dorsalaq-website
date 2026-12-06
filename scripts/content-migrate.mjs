import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validate,render,forFile} from './content-gate.mjs';
export const entries=[['product-video-eyebrow','Product demonstration','<p class="eyebrow">'],['product-video-title','Dorsal AQ in the water','<h2 id="product-video-title">'],['product-video-description','A short underwater demonstration clip.','<p class="lead">']];
export function migrate(html){
 const pages=entries.map(([id,text])=>({id,text,classification:'ordinary'}));
 for(const [id,text,tag] of entries){
  const needle=tag+text; if(html.split(needle).length!==2) throw Error('Expected exactly one original node: '+id);
  html=html.replace(needle,tag+`<!-- content:${id} -->${text}<!-- /content:${id} -->`);
 }
 const manifest={version:1,pages}; if(render(html,validate(manifest))!==html) throw Error('Migration drift');
 return {html,manifest};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const html='index.html', manifest='content/site.json';
 if(fs.existsSync(manifest)) {const original=fs.readFileSync(html,'utf8');if(render(original,forFile(validate(JSON.parse(fs.readFileSync(manifest,'utf8'))),html))!==original)throw Error('Existing manifest drift'); console.log('Already migrated');}
 else {const original=fs.readFileSync(html,'utf8');const result=migrate(original);fs.mkdirSync('content',{recursive:true});fs.writeFileSync(manifest,JSON.stringify(result.manifest,null,2)+'\n',{flag:'wx'});try{fs.writeFileSync(html,result.html)}catch(e){fs.unlinkSync(manifest);throw e;}console.log('Migrated three unchanged text nodes');}
}
