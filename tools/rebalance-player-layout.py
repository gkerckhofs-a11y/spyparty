"""One-time bounded UI edit. Refuse any source drift; no Firebase access."""
from pathlib import Path
from hashlib import sha1

expected = {
    'public/app.js': 'e63360f5bb26593500cc3e705ba41e4cc0827b08',
    'public/styles.css': 'bc1108c5872aa0920a158a11aed0fa422d701ddf',
    'tests/player-ux.test.mjs': '8089d70a23338178bd44abe0126efd4d07e232c7',
}
contents = {}
for name, digest in expected.items():
    data = Path(name).read_bytes()
    actual = sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
    if actual != digest:
        raise RuntimeError(f'{name}: source changed; inspect rather than overwrite')
    contents[name] = data.decode('utf-8')

def replace(name, old, new):
    text = contents[name]
    if text.count(old) != 1:
        raise RuntimeError(f'{name}: expected one anchor, got {text.count(old)}: {old[:90]!r}')
    contents[name] = text.replace(old, new, 1)

app = 'public/app.js'
replace(app, '<div data-panel="terminal" id="player-panel-terminal">\n          <div id="collectedInfoHost"></div>',
             '<div data-panel="terminal" id="player-panel-terminal">')
replace(app, '<div id="missionBoard"></div>\n          </section>\n        </div>\n        <div data-panel="rules"',
             '<div id="missionBoard"></div>\n          </section>\n          <div id="collectedInfoHost"></div>\n        </div>\n        <div data-panel="rules"')
replace(app, 'function openCollectedInfoForm() {\n  switchTab("terminal");',
             'function openCollectedInfoForm() {\n  switchTab("missions");')

css = 'public/styles.css'
replace(css, 'grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, .8fr);',
             'grid-template-columns: repeat(4, minmax(0, 1fr));')
replace(css, '.player-shell .bottom-nav button {\n  min-width: 0;\n  min-height: 72px;',
             '.player-shell .bottom-nav button {\n  min-width: 0;\n  min-height: 64px;\n  border-radius: 0;\n  background: transparent;\n  box-shadow: none;')
replace(css, '.player-shell .bottom-nav .nav-icon { font-size: 24px; line-height: 1.1; }',
             '.player-shell .bottom-nav .nav-icon { position: relative; display: block; width: 28px; height: 24px; font-size: 22px; line-height: 24px; }')
replace(css, '.player-shell .bottom-nav .notification-nav {\n  border: 1px solid var(--accent);\n  border-radius: 10px;\n  background: var(--panel-2);\n}\n', '')
replace(css, '.player-shell .bottom-nav button.active { color: var(--accent); }',
             '.player-shell .bottom-nav button.active { color: var(--accent); box-shadow: inset 0 3px 0 var(--accent); }')
replace(css, '.player-shell .bottom-nav .notification-nav.has-notifications {\n  background: color-mix(in srgb, var(--accent) 18%, var(--panel));\n  box-shadow: inset 0 0 0 1px var(--accent);\n}\n', '')
replace(css, '.player-shell .bottom-nav #notificationCount { font-size: 13px; min-width: 24px; height: 24px; }',
             '.player-shell .bottom-nav #notificationCount { position: absolute; top: -4px; right: -10px; margin-left: 0; padding: 0 4px; font-size: 10px; min-width: 18px; height: 18px; }')

test = 'tests/player-ux.test.mjs'
replace(test, 'phrase shortcut opens Terminal and focuses', 'phrase shortcut stays in Missions and focuses')
replace(test, 'assert.equal(h.panels[0].hidden,false);h.ids.collectedInfoPhrase.disabled=true;',
              'assert.equal(h.panels[0].hidden,true);assert.equal(h.panels[1].hidden,false);h.ids.collectedInfoPhrase.disabled=true;')
replace(test, "assert.ok(terminal.indexOf('id=\"collectedInfoHost\"')<terminal.indexOf('id=\"acquiredIntel\"'));",
              "assert.ok(terminal.indexOf('id=\"collectedInfoHost\"')>terminal.indexOf('id=\"player-panel-missions\"'));assert.ok(terminal.indexOf('id=\"collectedInfoHost\"')<terminal.indexOf('id=\"player-panel-rules\"'));")
replace(test, "assert.ok(css.includes('min-height: 72px'));", "assert.ok(css.includes('min-height: 64px'));")

# Validate every anchor in memory before writing any changed source.
for name, text in contents.items():
    Path(name).write_text(text, encoding='utf-8')
print('UI patched: four equal buttons, compact badge, single Missions form. Server untouched.')
