import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../public/terminal-recovery.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness(playerPage = false) {
  const elements = [];
  class El {
    constructor(tag) { this.tag = tag; this.children = []; this.textContent = ''; this.value = ''; this.isConnected = true; elements.push(this); }
    append(...values) { this.children.push(...values); }
    replaceChildren(...values) { this.children = values; }
    setAttribute(k, v) { this[k] = v; }
    closest() { return this; }
    after(el) { this.afterEl = el; }
    querySelector(tag) { return this.children.find(el => el.tag === tag); }
    focus() { this.focused = true; }
    select() { this.selected = true; }
  }
  const calls = []; const storage = new Map(); const history = [];
  const g = { sessionId: 'test', playerId: 'KGB-K05', agentCode: 'K12-845',
    recoveryToken: 'a'.repeat(48), grantId: 'grant1', expiresAtMs: 1_600_000 };
  const window = { location: { origin: 'https://game.example', hash: '#' + new URLSearchParams(g),
    replace: value => { window.redirect = value; } },
    history: { replaceState: (...args) => history.push(args) }, confirm: () => true };
  const document = { createElement: tag => new El(tag), getElementById: id => elements.find(el => el.id === id) || null };
  if (playerPage) {
    const root = new El('main'); root.id = 'recoveryApp'; root.append(new El('h1'));
    const message = new El('p'); message.id = 'recoveryMessage';
    const button = new El('button'); button.id = 'recoverTerminal'; button.disabled = true;
  } else { const cards = new El('section'); cards.id = 'cards'; }
  const call = name => async payload => {
    calls.push({ name, payload });
    return { data: name === 'issueTerminalRecovery' ? g : name === 'redeemTerminalRecovery' ?
      { sessionId: g.sessionId, playerId: g.playerId, token: 'real-card-token' } : { ok: true } };
  };
  const auth = { currentUser: { uid: 'new-phone' },
    onAuthStateChanged(fn) { queueMicrotask(fn); return () => {}; },
    async signInAnonymously() { auth.currentUser = { uid: 'anonymous-phone' }; } };
  const context = vm.createContext({ window, document, URL, URLSearchParams, Date,
    navigator: { clipboard: { writeText: async value => { window.copied = value; } } },
    firebase: { app: () => ({ auth: () => auth, functions: () => ({ httpsCallable: call }) }) },
    localStorage: { setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) } });
  vm.runInContext(source, context);
  return { window, document, elements, calls, storage, history, grant: g, call, auth };
}
test('recovery UI: secret is in the fragment, never the request query', () => {
  const h = harness(); const url = new URL(h.window.SpyRecovery.recoveryUrl(h.grant));
  assert.equal(url.pathname, '/recover.html'); assert.equal(url.search, '');
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('recoveryToken'), h.grant.recoveryToken);
});
test('recovery UI: organizer mounting is idempotent and creates no request', () => {
  const h = harness(); const args = { call: h.call, getSessionId: () => 'test' };
  h.window.SpyRecovery.mountOrganizer(args); h.window.SpyRecovery.mountOrganizer(args);
  assert.equal(h.elements.filter(e => e.id === 'terminalRecoveryPanel').length, 1);
  assert.equal(h.calls.length, 0);
});
test('recovery UI: organizer confirmation issues a link for the typed code and supports cancellation', async () => {
  const h = harness(); h.window.SpyRecovery.mountOrganizer({ call: h.call, getSessionId: () => 'test' });
  h.document.getElementById('recoveryAgentCode').value = 'K12-845';
  await h.elements.find(e => e.textContent === 'CRÉER UN LIEN DE RÉCUPÉRATION').onclick();
  assert.equal(h.calls[0].name, 'issueTerminalRecovery'); assert.equal(h.calls[0].payload.agentCode, 'K12-845');
  await h.elements.find(e => e.textContent === 'COPIER LE LIEN').onclick(); assert.ok(h.window.copied.includes('/recover.html#'));
  await h.elements.find(e => e.textContent === 'ANNULER CETTE AUTORISATION').onclick();
  assert.equal(h.calls[1].name, 'cancelTerminalRecovery'); assert.equal(h.calls[1].payload.grantId, 'grant1');
});
test('recovery UI: cancelling the organizer confirmation sends nothing', async () => {
  const h = harness(); h.window.confirm = () => false;
  h.window.SpyRecovery.mountOrganizer({ call: h.call, getSessionId: () => 'test' });
  h.document.getElementById('recoveryAgentCode').value = '006';
  await h.elements.find(e => e.textContent === 'CRÉER UN LIEN DE RÉCUPÉRATION').onclick(); assert.equal(h.calls.length, 0);
});
test('recovery UI: opening a player link clears the address but does not transfer automatically', async () => {
  const h = harness(true); await flush();
  assert.equal(h.history[0][2], '/recover.html'); assert.equal(h.calls.length, 0);
  assert.equal(h.document.getElementById('recoverTerminal').disabled, false);
});
test('recovery UI: explicit player confirmation stores only returned identity and opens the normal terminal', async () => {
  const h = harness(true); await flush(); await h.document.getElementById('recoverTerminal').onclick();
  assert.equal(h.calls[0].name, 'redeemTerminalRecovery');
  assert.equal(h.storage.get('SPY_AGENT_TOKEN'), 'real-card-token');
  assert.equal(h.storage.get('SPY_PLAYER_ID'), 'KGB-K05');
  assert.equal(new URL(h.window.redirect).searchParams.get('t'), 'real-card-token');
  assert.equal([...h.storage.values()].includes(h.grant.recoveryToken), false);
});
test('recovery UI: independent page does not load app.js or trigger the ordinary card claim', () => {
  const html = fs.readFileSync(new URL('../public/recover.html', import.meta.url), 'utf8');
  assert.ok(html.includes('no-referrer')); assert.ok(html.includes('terminal-recovery.js'));
  assert.equal(html.includes('src="/app.js"'), false);
});
