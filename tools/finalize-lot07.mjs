import fs from 'node:fs';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected unique anchor '+a.slice(0,80));return s.replace(a,b);}
// The runtime harness fixes Timestamp.now() at 1,000,000 but the VM retains
// real Date.now(). Give these new timed fixtures one consistent test clock.
let tests=fs.readFileSync('tests/scan-routing-cases.mjs','utf8');
tests=once(tests,"    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});",
 "    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});\n    vm.runInContext('Date.now = () => Timestamp.now().toMillis();', h.context);");
const end=tests.lastIndexOf('\n}');if(end<0)throw new Error('Missing test registration end');
tests=tests.slice(0,end)+`
  test('Scan routing: a genuinely expired selected race fails without touching Flash or Triangulation',async()=>{
    const h=fixture('M13');h.only('M13');const before=collective(h);
    vm.runInContext('Date.now = () => Timestamp.now().toMillis() + 600000;',h.context);
    const r=await h.scan('M13','D03');assert.equal(r.operation.missionId,'M13');
    assert.equal(h.store.get(pp).missions.M13.status,'FAILED');assert.deepEqual(collective(h),before);
    assert.equal(h.store.get(pp).score,0);
  });
  test('Scan routing: Safe Route keeps its index on a wrong-order scan and does not fall through',async()=>{
    const h=fixture('M05');h.only('M05');const before=collective(h);
    const r=await h.scan('M05','D04');assert.equal(r.operation.missionId,'M05');
    assert.equal(h.store.get(pp).missions.M05.progressIndex,0);assert.deepEqual(collective(h),before);
  });
`+tests.slice(end);
fs.writeFileSync('tests/scan-routing-cases.mjs',tests);
let app=fs.readFileSync('public/app.js','utf8');
app=once(app,'function renderPlayerTerminal(sessionId, playerId, initialPlayer) {',
 'function renderPlayerTerminal(sessionId, playerId, initialPlayer) {\n  if (typeof locationRenderGeneration !== "undefined") locationRenderGeneration++;');
app=once(app,'  const generation = ++locationRenderGeneration;',
 '  const generation = ++locationRenderGeneration;\n  if (typeof disposeDepartureTerminal === "function") disposeDepartureTerminal();');
fs.writeFileSync('public/app.js',app);
let uiTests=fs.readFileSync('tests/scan-routing-ui.test.mjs','utf8');
uiTests+=`

test('Scan UI lifecycle: opening a location disposes the prior terminal callbacks',async()=>{
  const h=fixture();let disposed=0;h.context.disposeDepartureTerminal=()=>{disposed++;};
  await h.context.renderLocation('s','a',{},'D03');assert.equal(disposed,1);
  assert.match(app,/function renderPlayerTerminal\\(sessionId, playerId, initialPlayer\\) \\{\\s*if \\(typeof locationRenderGeneration !== "undefined"\\) locationRenderGeneration\\+\\+;/);
});
`;
fs.writeFileSync('tests/scan-routing-ui.test.mjs',uiTests);
console.log('LOT07_FINALIZED: consistent fixture clocks; previous terminal disposed and stale scan replies invalidated');
