import fs from 'node:fs';
import {validate,render} from './content-gate.mjs';
const [id,...words]=process.argv.slice(2);const text=words.join(' ');const file='content/site.json';const htmlFile='index.html';
const original=fs.readFileSync(file,'utf8'),html=fs.readFileSync(htmlFile,'utf8');const data=JSON.parse(original);if(render(html,validate(data))!==html)throw Error('Existing HTML drift');const entry=data.pages.find(p=>p.id===id);if(!entry||entry.classification!=='ordinary')throw Error('Unknown or sensitive entry');entry.text=text;const output=render(html,validate(data));fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');try{fs.writeFileSync(htmlFile,output)}catch(e){fs.writeFileSync(file,original);throw e;}console.log('Updated '+id+'; run acceptance before committing');
