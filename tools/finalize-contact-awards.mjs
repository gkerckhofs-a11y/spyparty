import fs from 'node:fs';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one finalization anchor');return s.replace(a,b);}
let code=fs.readFileSync('functions/lib/contact-awards.js','utf8');
code=once(code,'      if(!ps.exists||!uid||ps.data().uid!==uid)throw new HttpsError("permission-denied","Ce terminal n\'est plus autorisé.");\n      const p=ps.data();if(P.participationStatus(p)!=="ACTIVE")fail("Le personnage ne participe plus.");',
 '      if(!ps.exists)fail("Le personnage ne participe plus.");\n      const p=ps.data();if(P.participationStatus(p)!=="ACTIVE")fail("Le personnage ne participe plus.");\n      if(!uid||p.uid!==uid)throw new HttpsError("permission-denied","Ce terminal n\'est plus autorisé.");');
fs.writeFileSync('functions/lib/contact-awards.js',code);
let tests=fs.readFileSync('tests/contact-award-cases.mjs','utf8');
tests=once(tests,"h.store.get(pp('d')).foreignContactTargetAgencyId='KGB';await h.foreign('a','d');",
 "h.store.get(pp('d')).foreignContactTargetAgencyId='KGB';\n    h.store.set(pp('k'),{...h.store.get(pp('e')),agentKey:'k',agencyId:'KGB',agentCode:'K01',uid:'uk'});\n    await h.foreign('a','d');");
fs.writeFileSync('tests/contact-award-cases.mjs',tests);
let server=fs.readFileSync('functions/index.js','utf8');
const start=server.indexOf('exports.confirmForeignContact = onCall('),end=server.indexOf('async function stageVisitAnswer(',start);
let handler=server.slice(start,end);
handler=once(handler,'  await db.runTransaction(async tx => {\n    const contactSnap', '  await db.runTransaction(async tx => {\n    atomicContact = false;\n    nextPlayers = [];\n    const contactSnap');
server=server.slice(0,start)+handler+server.slice(end);fs.writeFileSync('functions/index.js',server);
console.log('CONTACT_VALIDATION_RETAINED: departed state rejected, fixture has a real foreign target, retry state reset');
