import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Pack = require('../functions/lib/location-qr-pack.js');
const decoder = require('../public/vendor/jsQR.js');
const source = fs.readFileSync(new URL('../public/qr-print.js', import.meta.url),'utf8');
const packSource = fs.readFileSync(new URL('../public/qr-pack-client.js', import.meta.url),'utf8');
const encoderSource = fs.readFileSync(new URL('../public/vendor/qrcode-arase.js', import.meta.url),'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function fixture() {
  // Fictitious, predictable fixture, never installed in Firebase.
  const rows = Pack.IDS.map(locationId => ({ locationId, name: `Lieu ${locationId} — Échange` }));
  const descriptor = Pack.makeDescriptor('demo-qr-print', rows);
  const entries = rows.map((row, i) => {
    const token = 'L1_' + (i + 1).toString(16).padStart(2,'0').repeat(32);
    const url = new URL(descriptor.baseUrl); url.searchParams.set('loc', row.locationId); url.hash = new URLSearchParams({ locationToken: token }).toString();
    return { ...row, token, url: url.href };
  });
  return { schemaVersion: 1, kind: 'PRIVATE_LOCATION_QR_PACK', setId: 'print-fixture', descriptor, entries };
}
const file = data => { const text = typeof data === 'string' ? data : JSON.stringify(data); return { size: Buffer.byteLength(text), async text() { return text; } }; };
class Element {
  constructor(tag) { this.tagName=tag.toUpperCase(); this.children=[]; this.attributes={}; this.dataset={}; this.textContent=''; this.value=''; this.files=[]; this.checked=false; this.disabled=false; this.sheet={}; }
  append(...nodes) { this.children.push(...nodes); }
  appendChild(node) { this.children.push(node); return node; }
  replaceChildren(...nodes) { this.children=[...nodes]; }
  setAttribute(key,value) { this.attributes[key]=value; }
}
function setup(ui=false) {
  const nodes=new Map(), body=new Element('body'), classes=new Set(), events=new Map(), traps=[];
  body.classList={add:v=>classes.add(v),remove:v=>classes.delete(v),toggle:(v,on)=>on?classes.add(v):classes.delete(v)};
  const document={body, createElement:tag=>new Element(tag), createElementNS:(_,tag)=>new Element(tag), getElementById:id=>nodes.get(id)||null};
  if(ui)for(const id of ['printBackup','printSheets','printFormat','printSelection','printGo','printClear','printStatus','printSummary','printConfirm','printPageStyle']) nodes.set(id,new Element(id));
  if(ui) nodes.get('printFormat').value='a6';
  const trap=new Proxy({}, { get(){traps.push('storage');throw new Error('No persistent state permitted');} });
  const ctx=vm.createContext({document,URL,URLSearchParams,TextEncoder,isSecureContext:true,
    crypto:{subtle:crypto.webcrypto.subtle,getRandomValues(){traps.push('random');throw new Error('Must not generate keys');}},
    jsQR:decoder,localStorage:trap,sessionStorage:trap,fetch(){traps.push('network');},console:{log(){traps.push('log');},error(){traps.push('error');}},
    addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),print(){traps.push('print');}
  });
  vm.runInContext(encoderSource+'\n'+packSource+'\n'+source,ctx);
  return{api:ctx.SpyQrPrint,ctx,nodes,events,classes,traps,document,node:id=>nodes.get(id),
    async upload(value){const input=nodes.get('printBackup');input.files=[file(value)];await input.onchange();}};
}
function decodeSvg(svg) {
  const side=Number(svg.attributes.viewBox.split(' ')[2]),scale=4,width=side*scale;
  const data=new Uint8ClampedArray(width*width*4);data.fill(255);
  const ink=svg.children.find(child=>child.tagName==='PATH').attributes.d;
  const pattern=/M(\d+) (\d+)h1v1h-1z/g;
  let match;while((match=pattern.exec(ink))){const x=Number(match[1]),y=Number(match[2]);
    for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){const i=((y*scale+dy)*width+x*scale+dx)*4;data[i]=data[i+1]=data[i+2]=0;}
  }
  return decoder(data,width,width,{inversionAttempts:'dontInvert'})?.data;
}
const texts=node=>node.textContent+node.children.map(texts).join('');

test('QR print: encoder is vendored byte-for-byte from the inspected upstream source',()=>{
  const b=Buffer.from(encoderSource);assert.equal(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex'),'df13f829bf41f36b82f0ed85751ed3b4c39cfeb8');
});
test('QR print: ten verified saved URLs become immutable matrices without random calls or writes',async()=>{
  const h=setup(),pack=fixture(),before=JSON.stringify(pack),model=await h.api.readModel(file(pack));
  assert.equal(model.entries.length,10);assert.equal(Object.isFrozen(model.entries[0].matrix[0]),true);assert.equal(JSON.stringify(pack),before);
  assert.equal(model.fingerprint,Pack.manifestDigest(Pack.toManifest(pack)));assert.deepEqual(h.traps,[]);
  for(const e of pack.entries)assert.equal(JSON.stringify(model).includes(e.token),false);
});
for(const id of Pack.IDS)test('QR print vector: '+id+' independently decodes to the exact original URL and token',async()=>{
  const h=setup(),pack=fixture(),model=await h.api.readModel(file(pack));
  const entry=model.entries.find(e=>e.locationId===id),svg=h.api.svgFor(entry);
  assert.equal(decodeSvg(svg),pack.entries.find(e=>e.locationId===id).url);
  assert.equal(texts(svg).includes('L1_'),false);assert.equal(svg.attributes['aria-label'],'QR du lieu '+id);
});
test('QR print: four white modules remain around all sides of the encoded matrix',async()=>{
  const h=setup(),model=await h.api.readModel(file(fixture()));
  for(const {matrix} of model.entries)for(let y=0;y<matrix.length;y++)for(let x=0;x<matrix.length;x++)if(x<4||y<4||x>=matrix.length-4||y>=matrix.length-4)assert.equal(matrix[y][x],false);
});
test('QR print: reimport and reprint preserve the exact matrix, not just the location ID',async()=>{
  const h=setup(),pack=fixture();const a=await h.api.readModel(file(pack)),b=await h.api.readModel(file(pack));assert.deepEqual(plain(a),plain(b));assert.deepEqual(h.traps,[]);
});
test('QR print: missing decoder, mismatched decode or broken encoder refuses all output',async()=>{
  for(const mode of ['missing','wrong','encoder']){const h=setup();if(mode==='missing')h.ctx.jsQR=null;if(mode==='wrong')h.ctx.jsQR=()=>({data:'wrong'});if(mode==='encoder')h.ctx.qrcode=()=>{throw new Error('private token');};
    await assert.rejects(h.api.readModel(file(fixture())),e=>!e.message.includes('private token'));
  }
});
test('QR print: incomplete pack and hash-only manifest are not printable backups',async()=>{
  const h=setup(),pack=fixture();await assert.rejects(h.api.readModel(file(Pack.toManifest(pack))));pack.entries.pop();await assert.rejects(h.api.readModel(file(pack)));
});
test('QR print: corrupted private URL or mismatched label fails without leaking secret content',async()=>{
  for(const field of ['url','name']){const h=setup(),pack=fixture();pack.entries[0][field]+='BAD_PRIVATE_MARKER';await assert.rejects(h.api.readModel(file(pack)),e=>!e.message.includes('BAD_PRIVATE_MARKER'));}
});
test('QR print: A6 makes ten pages, A4 makes three sheets without duplicating cards',async()=>{
  const h=setup(),model=await h.api.readModel(file(fixture())),host=new Element('div');
  assert.deepEqual(plain(h.api.renderSheets(host,model,Pack.IDS,'a6')),{cards:10,pages:10});
  assert.deepEqual(plain(h.api.renderSheets(host,model,Pack.IDS,'a4')),{cards:10,pages:3});assert.deepEqual(host.children.map(n=>n.children.length),[4,4,2]);
});
test('QR print: selected places reprint in canonical order, with no extra or blank sheet',async()=>{
  const h=setup(),model=await h.api.readModel(file(fixture())),host=new Element('div');h.api.renderSheets(host,model,['D10','D02'],'a4');
  assert.deepEqual(host.children[0].children.map(n=>n.dataset.location),['D02','D10']);assert.equal(host.children.length,1);
  for(const ids of [[],['D99'],['D01','D01']])assert.throws(()=>h.api.renderSheets(host,model,ids,'a6'));
});
test('QR print: names remain exact text, including markup-like names and long labels',async()=>{
  const h=setup(),pack=fixture();const name='<img onerror=x> '+ 'W'.repeat(140);pack.descriptor.locations[0].name=name;pack.entries[0].name=name;
  pack.descriptor.catalogueSha256=Pack.catalogueDigest(pack.descriptor.locations);
  const model=await h.api.readModel(file(pack)),host=new Element('div');h.api.renderSheets(host,model,['D01'],'a6');
  const title=host.children[0].children[0].children.find(n=>n.tagName==='H2');assert.equal(title.textContent,name);assert.equal(title.children.length,0);
});
test('QR print UI: opening the page neither loads a file nor opens print',()=>{
  const h=setup(true);assert.equal(h.node('printGo').disabled,true);assert.equal(h.node('printSheets').children.length,0);assert.deepEqual(h.traps,[]);
});
test('QR print UI: explicit confirmation needed; no automatic installation implied',async()=>{
  const h=setup(true);await h.upload(fixture());assert.equal(h.node('printSheets').children.length,10);assert.equal(h.node('printGo').disabled,true);
  assert.match(h.node('printSummary').textContent,/Installation Firebase non vérifiée/);
  h.node('printConfirm').checked=true;h.node('printConfirm').onchange();assert.equal(h.node('printGo').disabled,false);
  h.node('printGo').onclick();assert.deepEqual(h.traps,['print']);assert.match(h.node('printStatus').textContent,/n'est pas confirmé/);
});
test('QR print UI: invalid second file clears the old printable content and confirmation',async()=>{
  const h=setup(true);await h.upload(fixture());h.node('printConfirm').checked=true;h.node('printConfirm').onchange();
  await h.upload('not json');assert.equal(h.node('printSheets').children.length,0);assert.equal(h.node('printGo').disabled,true);assert.equal(h.node('printConfirm').checked,false);
});
test('QR print UI: closing a pending load makes its late result unable to restore old QR',async()=>{
  const h=setup(true);let resolve;const promise=new Promise(r=>{resolve=r;});h.node('printBackup').files=[{size:200,text:()=>promise}];
  const pending=h.node('printBackup').onchange();h.node('printClear').onclick();resolve(JSON.stringify(fixture()));await pending;
  assert.equal(h.node('printSheets').children.length,0);assert.equal(h.node('printGo').disabled,true);
});
test('QR print UI: format/selection changes reset consent; zero places disables printing',async()=>{
  const h=setup(true);await h.upload(fixture());h.node('printConfirm').checked=true;h.node('printConfirm').onchange();
  h.node('printFormat').value='a4';h.node('printFormat').onchange();assert.equal(h.node('printSheets').children.length,3);assert.equal(h.node('printGo').disabled,true);
  for(const label of h.node('printSelection').children){const checkbox=label.children[0];checkbox.checked=false;checkbox.onchange();}
  assert.equal(h.node('printGo').disabled,true);assert.equal(h.node('printSheets').children.length,0);
});
test('QR print UI: browser print shortcut stays blocked before confirmation, cleanup removes state',async()=>{
  const h=setup(true);await h.upload(fixture());h.events.get('beforeprint')();assert.equal(h.classes.has('print-ready'),false);
  h.node('printConfirm').checked=true;h.node('printConfirm').onchange();h.events.get('beforeprint')();assert.equal(h.classes.has('print-ready'),true);
  h.events.get('afterprint')();assert.equal(h.classes.has('print-ready'),false);h.events.get('pagehide')();assert.equal(h.node('printSheets').children.length,0);assert.equal(h.node('printGo').disabled,true);
});
test('QR print isolation: no Firebase, external QR service, session identity, persistent storage or auto-print code',()=>{
  const html=fs.readFileSync(new URL('../public/qr-print.html',import.meta.url),'utf8');assert.match(html,/connect-src 'none'/);
  assert.equal(html.includes('firebase-'),false);assert.equal(html.includes('/app.js'),false);assert.equal(html.includes('http://'),false);
  for(const marker of ['localStorage','sessionStorage','fetch(','httpsCallable','getRandomValues','SpyQrPack.prepare','installLocationQrSet'])assert.equal(source.includes(marker),false);
  assert.ok(html.includes('/vendor/qrcode-arase.js'));assert.ok(html.includes('/vendor/jsQR.js'));
});
test('QR print wiring: organizer offers a file-only print page, no token or pack in its URL',()=>{
  const org=fs.readFileSync(new URL('../public/qr-organizer.js',import.meta.url),'utf8');assert.ok(org.includes('"/qr-print.html"'));assert.ok(org.includes('noopener noreferrer'));
});
