import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

// Static checks only: never import the backend, run a seed, or contact Firebase.
const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const files = execFileSync('git', ['ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(Boolean);
const read = p => fs.readFileSync(p, 'utf8');
const backup = p => /(?:^|\/)(?:backups?|spy_party_firebase_(?:admin|mission_flow)[^/]*)(?:\/|$)/i.test(p) || /\.(?:bak|before|orig|pin-backup)(?:[.-]|$)/i.test(p) || /(?:^|\/)\.last_build/.test(p);
const groups = {};
for (const p of files) {
  const k = p.includes('/') ? p.split('/')[0] : '(root)';
  groups[k] ??= {files:0,bytes:0,backups:0};
  groups[k].files++;
  groups[k].bytes += fs.statSync(p).size;
  if (backup(p)) groups[k].backups++;
}
console.log('INVENTORY', JSON.stringify(groups));
console.log('TOTAL_TRACKED',files.length,'BACKUP_CANDIDATES',files.filter(backup).length);
let failures = 0;
for (const p of ['functions/index.js','public/app.js','public/vendor/jsQR.js', ...files.filter(p=>p.startsWith('tools/')&&p.endsWith('.mjs'))]) {
  if (!fs.existsSync(p)) continue;
  const result = spawnSync(process.execPath, ['--check',p], {encoding:'utf8'});
  console.log('SYNTAX',p,result.status===0?'PASS':'FAIL');
  if (result.status!==0) { failures++; console.log(result.stderr); }
}
for (const p of ['firebase.json','.firebaserc','firestore.indexes.json','functions/package.json','functions/package-lock.json','tools/package.json','tools/package-lock.json']) {
  if (!fs.existsSync(p)) { console.log('JSON_MISSING',p); continue; }
  try { JSON.parse(read(p)); console.log('JSON',p,'PASS'); } catch {failures++; console.log('JSON',p,'FAIL');}
}
const source = read('functions/index.js');
const front = read('public/app.js');
for (const [name,text] of [['functions/index.js',source],['public/app.js',front]]) {
  console.log('SOURCE_SIZE',name,Buffer.byteLength(text),text.split('\n').length,'lines');
  const names = new Map();
  for (const m of text.matchAll(/^(?:async\s+)?function\s+(\w+)\s*\(/gm)) {
    const lines=names.get(m[1])||[]; lines.push(text.slice(0,m.index).split('\n').length); names.set(m[1],lines);
  }
  console.log('DUPLICATE_FUNCTIONS',name,JSON.stringify([...names].filter(([,lines])=>lines.length>1)));
  if(name==='functions/index.js') console.log('BACKEND_FUNCTION_LINES',JSON.stringify(Object.fromEntries(names)));
}
const exported = [...source.matchAll(/exports\.(\w+)\s*=/g)].map(m=>m[1]);
console.log('EXPORTED_FUNCTIONS',JSON.stringify(exported));
const calls = [...new Set([...front.matchAll(/call\(["'](\w+)["']\)/g)].map(m=>m[1]))];
console.log('FRONT_CALLS_WITHOUT_EXPORT',JSON.stringify(calls.filter(n=>!exported.includes(n))));
console.log('REQUIRES',JSON.stringify([...new Set([...source.matchAll(/require\(["']([^"']+)["']\)/g)].map(m=>m[1]))]));
for(const p of ['functions/package-lock.json','tools/package-lock.json']) {
 if (!fs.existsSync(p)) continue;
 const lock=JSON.parse(read(p));
 console.log('LOCK',p,'version',lock.lockfileVersion,'packages',Object.keys(lock.packages||{}).length,'admin',lock.packages?.['node_modules/firebase-admin']?.version,'functions',lock.packages?.['node_modules/firebase-functions']?.version);
}
const privateKey = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;
const credentialFile = /(?:^|\/)(?:\.env(?:\..+)?|service[-_]?account[^/]*\.json|application_default_credentials\.json)$/i;
console.log('SENSITIVE_FILENAME_CANDIDATES',JSON.stringify(files.filter(credentialFile)));
const privateKeyPaths=files.filter(p=>!backup(p)&&fs.statSync(p).size<1000000&&/\.(?:json|js|mjs|txt|pem|key)$/.test(p)&&privateKey.test(read(p)));
console.log('PRIVATE_KEY_MARKER_PATHS',JSON.stringify(privateKeyPaths));
console.log('STATIC_SYNTAX_FAILURES',failures);
process.exitCode = failures ? 1 : 0;
