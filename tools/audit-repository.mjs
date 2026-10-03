import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

// Static checks only: do not import the backend, run a seed or contact Firebase.
const root=path.resolve(import.meta.dirname,'..');
process.chdir(root);
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const read=p=>fs.readFileSync(p,'utf8');
const backup=p=>/(?:^|\/)(?:backups?|spy_party_firebase_(?:admin|mission_flow)[^/]*)(?:\/|$)/i.test(p)||/\.(?:bak|before|orig|pin-backup)(?:[.-]|$)/i.test(p)||/(?:^|\/)\.last_build/.test(p);
const groups={};
for(const p of files){const k=p.includes('/')?p.split('/')[0]:'(root)';groups[k]??={files:0,bytes:0,backups:0};groups[k].files++;groups[k].bytes+=fs.statSync(p).size;if(backup(p))groups[k].backups++;}
console.log('INVENTORY',JSON.stringify(groups));
console.log('TOTAL_TRACKED',files.length,'BACKUP_CANDIDATES',files.filter(backup).length);
let failures=0;
for(const p of ['functions/index.js','public/app.js','public/vendor/jsQR.js',...files.filter(p=>(p.startsWith('tools/')||p.startsWith('tests/'))&&p.endsWith('.mjs'))]){
 if(!fs.existsSync(p))continue;
 const result=spawnSync(process.execPath,['--check',p],{encoding:'utf8'});
 console.log('SYNTAX',p,result.status===0?'PASS':'FAIL');
 if(result.status!==0){failures++;console.log(result.stderr);}
}
for(const p of ['firebase.json','.firebaserc','firestore.indexes.json','functions/package.json','functions/package-lock.json','tools/package.json','tools/package-lock.json']){
 if(!fs.existsSync(p)){console.log('JSON_MISSING',p);failures++;continue;}
 try{JSON.parse(read(p));console.log('JSON',p,'PASS');}catch{failures++;console.log('JSON',p,'FAIL');}
}
const source=read('functions/index.js');const front=read('public/app.js');
for(const [name,text] of [['functions/index.js',source],['public/app.js',front]]){
 console.log('SOURCE_SIZE',name,Buffer.byteLength(text),text.split('\n').length,'lines');
 const names=new Map();
 for(const m of text.matchAll(/^(?:async\s+)?function\s+(\w+)\s*\(/gm)){const lines=names.get(m[1])||[];lines.push(text.slice(0,m.index).split('\n').length);names.set(m[1],lines);}
 const duplicates=[...names].filter(([,lines])=>lines.length>1);
 console.log('DUPLICATE_FUNCTIONS',name,JSON.stringify(duplicates));if(duplicates.length)failures++;
 if(name==='functions/index.js')console.log('BACKEND_FUNCTION_LINES',JSON.stringify(Object.fromEntries(names)));
 const b=Buffer.from(text);console.log('GIT_BLOB',name,crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'));
}
const exported=[...source.matchAll(/exports\.(\w+)\s*=/g)].map(m=>m[1]);
console.log('EXPORTED_FUNCTIONS',JSON.stringify(exported));
const calls=[...new Set([...front.matchAll(/call\(["'](\w+)["']\)/g)].map(m=>m[1]))];
const missing=calls.filter(n=>!exported.includes(n));console.log('FRONT_CALLS_WITHOUT_EXPORT',JSON.stringify(missing));if(missing.length)failures++;
console.log('REQUIRES',JSON.stringify([...new Set([...source.matchAll(/require\(["']([^"']+)["']\)/g)].map(m=>m[1]))]));
for(const p of ['functions/package-lock.json','tools/package-lock.json']){const lock=JSON.parse(read(p));console.log('LOCK',p,'version',lock.lockfileVersion,'packages',Object.keys(lock.packages||{}).length,'admin',lock.packages?.['node_modules/firebase-admin']?.version,'functions',lock.packages?.['node_modules/firebase-functions']?.version);}
const credentialFile=/(?:^|\/)(?:\.env(?:\..+)?|service[-_]?account[^/]*\.json|application_default_credentials\.json)$/i;
const credentialPaths=files.filter(p=>credentialFile.test(p)&&!p.endsWith('.env.example'));
console.log('SENSITIVE_FILENAME_CANDIDATES',JSON.stringify(credentialPaths));
const privateKey=/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;
const privateKeyPaths=files.filter(p=>fs.statSync(p).size<1000000&&/\.(?:json|js|mjs|txt|pem|key)$/.test(p)&&privateKey.test(read(p)));
console.log('PRIVATE_KEY_MARKER_PATHS',JSON.stringify(privateKeyPaths));if(credentialPaths.length||privateKeyPaths.length)failures++;
const deployedBackups=files.filter(p=>(p.startsWith('public/')||p.startsWith('functions/'))&&backup(p));
console.log('DEPLOYABLE_BACKUPS',deployedBackups.length);if(deployedBackups.length)failures++;
const config=JSON.parse(read('firebase.json'));
for(const section of ['functions','hosting']){
 const ignore=config[section]?.ignore||[];
 for(const required of ['**/*.bak*','**/*.before-*','**/*.orig','**/*.pin-backup'])if(!ignore.includes(required)){console.log('MISSING_IGNORE',section,required);failures++;}
}
const baseline='d4e90b7fb8fe9495817946e68af8f5f8799891b8';
try{
 const diff=execFileSync('git',['diff','--name-status',baseline,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
 const deleted=diff.filter(x=>x.startsWith('D\t')).map(x=>x.slice(2));
 const changedRuntime=diff.filter(x=>/\t(?:functions\/index\.js|public\/(?:app\.js|index\.html|styles\.css)|firestore\.rules)$/.test(x));
 console.log('CLEANUP_DELETED_FILES',deleted.length);console.log('ACTIVE_RUNTIME_CHANGES',JSON.stringify(changedRuntime));
 const original=execFileSync('git',['ls-tree','-r','--long',baseline],{encoding:'utf8'}).trim().split('\n');
 let bytesRemoved=0;const removed=new Set(deleted);
 for(const row of original){const [meta,p]=row.split('\t');if(removed.has(p))bytesRemoved+=Number(meta.trim().split(/\s+/).at(-1));}
 console.log('CLEANUP_REMOVED_BYTES',bytesRemoved,'BASELINE_TRACKED_FILES',original.length);
}catch{console.log('BASELINE_DIFF_UNAVAILABLE: fetch full Git history for a cleanup comparison');}
console.log('STATIC_CHECK_FAILURES',failures);
process.exitCode=failures?1:0;
