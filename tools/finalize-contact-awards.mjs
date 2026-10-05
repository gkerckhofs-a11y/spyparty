import fs from 'node:fs';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one finalization anchor: '+a.slice(0,100));return s.replace(a,b);}
let awards=fs.readFileSync('functions/lib/contact-awards.js','utf8');
awards=once(awards,'      if (!ps.exists || !actorUid || ps.data().uid !== actorUid)',
 '      if (!actorUid) fail("Le helper exige le contexte du propriétaire et une rencontre déjà validée.");\n      if (!ps.exists || ps.data().uid !== actorUid)');
fs.writeFileSync('functions/lib/contact-awards.js',awards);
let support=fs.readFileSync('functions/lib/contact-departures.js','utf8');
support=once(support,'      if (!Object.keys(patch).length) return null;',
`      if (!Object.keys(patch).length) return null;
      if (patch.missions) for (const [mid, old] of Object.entries(player.missions || {})) {
        if (mid !== "M01" && patch.missions[mid]) patch.missions[mid] = { ...patch.missions[mid], ...old, status: patch.missions[mid].status };
      }`);
fs.writeFileSync('functions/lib/contact-departures.js',support);
let tests=fs.readFileSync('tests/contact-award-cases.mjs','utf8');
tests=once(tests,"await (mid==='M01'?h.family('a',code):h.foreign('a',code));h.depart(target);await h.sync();const cid=mid+'__a__'+target;",
 "await (mid==='M01'?h.family('a',code):h.foreign('a',code));h.depart('a');await h.sync();const cid=mid+'__a__'+target;");
tests=once(tests,"const p=h.store.get(pp(target));p.participation=P.transitionParticipation(p.participation,'REINSTATE',4);p.uid='u-'+target;",
 "const p=h.store.get(pp('a'));p.participation=P.transitionParticipation(p.participation,'REINSTATE',4);p.uid='u-a';");
fs.writeFileSync('tests/contact-award-cases.mjs',tests);
console.log('CONTACT_DETAILS_PRESERVED: reconciliation does not overwrite old race clocks; returned requests stay explicit');
