import fs from 'node:fs';
import crypto from 'node:crypto';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one exact anchor: '+a.slice(0,80));return s.replace(a,b);}
let ui=fs.readFileSync('public/departures.js','utf8');
const bytes=Buffer.from(ui); const sha=crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
if(sha!=='1bfd4992b25f56fd4ac0d87c4540a94453bf9399')throw new Error('UI base changed');
ui=once(ui,'    return Object.freeze({ refresh, dispose() { disposed = true; refresh(); } });',`    return Object.freeze({ refresh,
      restorePendingTo(host) {
        if (!pending || disposed || !host) return false;
        card.open = true;
        (host.querySelector?.(".wrap") || host).appendChild(card);
        refresh();
        return true;
      },
      dispose() { disposed = true; refresh(); }
    });`);
let app=fs.readFileSync('public/app.js','utf8');
app=once(app,'    SpyDepartures.renderClosed({ host: app, message, status });',
  '    SpyDepartures.renderClosed({ host: app, message, status });\n    // A permission event can precede a lost callable reply: keep only its confirmed retry.\n    departureControls?.restorePendingTo(app);');
let tests=fs.readFileSync('tests/departure-ui.test.mjs','utf8');
tests+=`

test('departure UI: pending confirmed retry survives access-loss screen before a lost reply',async()=>{
  const h=setup(); const d=deferred(); h.respond(()=>d.promise); const controls=h.api.mountPlayer(h.deps);
  const request=h.node('departureLeave').onclick();
  h.api.renderClosed({host:h.host,message:'Accès modifié',status:'ACCESS_LOST'});
  assert.equal(controls.restorePendingTo(h.host),true);
  d.reject(error('unavailable')); await request;
  assert.equal(h.node('departureLeave').disabled,false);
  h.respond(async(_,data)=>result(data,'LEFT')); await h.node('departureLeave').onclick();
  assert.deepEqual(h.requests[0],h.requests[1]); assert.equal(h.exits[0].status,'LEFT');
  assert.equal(controls.restorePendingTo(h.host),false);
});
test('departure UI: idle or disposed controls never restore a departure button after access loss',()=>{
  const h=setup(); const controls=h.api.mountPlayer(h.deps);
  h.api.renderClosed({host:h.host,message:'Accès modifié',status:'ACCESS_LOST'});
  assert.equal(controls.restorePendingTo(h.host),false); controls.dispose();
  assert.equal(controls.restorePendingTo(h.host),false);
});
`;
fs.writeFileSync('public/departures.js',ui);
fs.writeFileSync('public/app.js',app);
fs.writeFileSync('tests/departure-ui.test.mjs',tests);
// These two branch-local scripts have completed their single purpose.
fs.unlinkSync('tools/integrate-lot05b2.mjs');
fs.unlinkSync('tools/finalize-lot05b2.mjs');
console.log('FINALIZED_UI: confirmed retry retained; temporary integration scripts removed');
