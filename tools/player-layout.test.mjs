import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const start = app.indexOf('function renderPlayerTerminal(');
const template = app.slice(start, app.indexOf('\nfunction missionMessage(', start));
const panel = name => {
  const begin = template.indexOf(`<div data-panel="${name}"`);
  assert.ok(begin >= 0);
  const end = template.indexOf('<div data-panel=', begin + 1);
  return template.slice(begin, end < 0 ? undefined : end);
};
const layout = css.slice(css.indexOf('/* Player UX: four persistent, labelled touch targets. */'));

test('Player layout: there is exactly one collected-info host and it belongs only to Missions', () => {
  assert.equal((template.match(/id="collectedInfoHost"/g) || []).length, 1);
  assert.ok(panel('missions').includes('id="collectedInfoHost"'));
  for (const name of ['terminal', 'alerts', 'rules']) assert.ok(!panel(name).includes('id="collectedInfoHost"'), name);
});
test('Player layout: the phrase form is outside the frequently replaced mission board and its shortcut stays in Missions', () => {
  assert.match(panel('missions'), /<div id="missionBoard"><\/div>\s*<\/section>\s*<div id="collectedInfoHost"><\/div>/);
  assert.match(app, /function openCollectedInfoForm\(\) \{\s*switchTab\("missions"\)/);
  assert.ok(panel('missions').includes('id="openCollectedInfo"'));
  assert.ok(!panel('terminal').includes('id="openCollectedInfo"'));
});
test('Player layout: bottom navigation uses four equal columns without a larger Notifications track', () => {
  assert.match(layout, /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/);
  assert.ok(!layout.includes('1.6fr'));
  assert.ok(!layout.includes('.8fr'));
});
test('Player layout: all four buttons share their height and background, including unread Notifications', () => {
  const buttons = layout.match(/\.player-shell \.bottom-nav button \{([^}]+)\}/)?.[1];
  assert.ok(buttons);
  assert.match(buttons, /min-height:\s*64px/);
  assert.match(buttons, /border-radius:\s*0/);
  assert.match(buttons, /background:\s*transparent/);
  assert.match(buttons, /box-shadow:\s*none/);
  assert.ok(!layout.includes('.notification-nav {'));
  assert.ok(!layout.includes('.notification-nav.has-notifications'));
});
test('Player layout: the unread badge does not widen the icon or label and the full Notifications label remains', () => {
  const badge = layout.match(/\.player-shell \.bottom-nav #notificationCount \{([^}]+)\}/)?.[1];
  assert.match(badge || '', /position:\s*absolute/);
  assert.match(badge || '', /height:\s*18px/);
  assert.match(template, /class="nav-label">Notifications<\/span>/);
  assert.ok(template.includes('id="notificationCount"'));
});
