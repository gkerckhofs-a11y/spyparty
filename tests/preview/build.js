// Local visual QA only. Does not alter public/ or connect to a live project.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const core=require('../../functions/light/core');
const root=path.resolve(__dirname,'../..'),dist=path.join(root,'dist');
fs.mkdirSync(path.join(dist,'light'),{recursive:true});
for(const file of ['app.js','style.css'])fs.copyFileSync(path.join(root,'public/light',file),path.join(dist,'light',file));
const source=fs.readFileSync(path.join(root,'functions/index.js'),'utf8');
const protocolText=source.slice(source.indexOf('const DEFAULT_PROTOCOLS = ')+26,source.indexOf('\n\nconst FLASH_LOCATION_CODES'));
const protocols=Function('return '+protocolText)();
const event=core.createEvent('operation-test',{universeId:process.argv[2]||'spy',name:'Opération Vertbois',company:'Soirée d’entreprise',date:'2026-12-04'},protocols);
const names=['Marie Dupont','Thomas Laurent','Emma Martin','Lucas Dubois','Camille Simon','Hugo Bernard','Louise Petit','Louis Moreau','Chloé Lambert','Jules Michel','Alice François','Arthur Leclerc','Léa Dumont','Gabriel Denis','Manon Robert','Raphaël Leroy'];
for(const name of names){const [firstName,lastName]=name.split(' ');const {participant:p}=core.register(event,{firstName,lastName,email:firstName.toLowerCase()+'@example.test'});core.presence(event,p.id,true);p.emailStatus='ENVOYÉ';}
if(process.argv[3]!=='edit')core.transition(event,'start');const player=core.entries(event)[0];core.entries(event).slice(1,8).forEach((p,i)=>event.boards[player.agencyId][p.id]=core.AGENCIES[i%4]);
const payload={catalog:require('../../functions/light/universes').catalog(protocols,core.AGENCIES,core.fail),event,playerId:player.id,dossier:core.dossier(event,player.id)};
fs.writeFileSync(path.join(dist,'fixture.json'),JSON.stringify(payload));
fs.copyFileSync(path.join(__dirname,'firebase-stub.js'),path.join(dist,'fixture.js'));
const html=fs.readFileSync(path.join(root,'public/light/index.html'),'utf8').replace(/<script src="\/__\/firebase\/[^>]+><\/script>/g,'').replace('<script src="/light/app.js">','<script src="/fixture.js"></script><script src="/light/app.js">').replace('<body>','<body><div style="background:#e2c46d;color:#090c10;text-align:center;padding:6px;font:14px Arial">APERÇU DE TEST — DONNÉES FICTIVES</div>');
fs.writeFileSync(path.join(dist,'index.html'),html);fs.writeFileSync(path.join(dist,'light/index.html'),html);
fs.mkdirSync(path.join(root,'.openai'),{recursive:true});fs.writeFileSync(path.join(root,'.openai/hosting.json'),JSON.stringify({static:{directory:'dist'}}));
