"""One-time exact-source UI integration. No Firebase access or deployment."""
from pathlib import Path
import hashlib
base=Path('.')
def blob(path):
    b=(base/path).read_bytes()
    return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
expected={'public/app.js':'f81424ab3b34888241e371f9cecb710ca2c07abe','public/styles.css':'e9206eddc402d6649772242356b30f9a4e98eb5d','public/collected-info.js':'f65525bda41365b5fef5b976c33feea67a0cc29b'}
for path,sha in expected.items():
    assert blob(path)==sha, f'{path}: source changed, review required'
def change(path,old,new):
    p=base/path;s=p.read_text();assert s.count(old)==1,(path,old[:80],s.count(old));p.write_text(s.replace(old,new,1))
change('public/collected-info.js','card = el("section", undefined, "notice compact")','card = el("section", undefined, "card collected-info-card")')
change('public/collected-info.js','''    card.append(el("h3", "Info collectée"), el("p", "Une phrase de reconnaissance adverse découverte ? Transmettez-la. Les points sont retirés à l'agence ciblée, pas ajoutés à la vôtre.", "muted"));''','''    const heading = el("h2", "Informations collectées"); heading.id = "collectedInfoTitle"; heading.tabIndex = -1;
    card.setAttribute("aria-labelledby", heading.id);
    card.append(heading, el("p", "Vous avez identifié la phrase de reconnaissance d'un agent ennemi ? Choisissez son agence et encodez la phrase ci-dessous. Une validation retire des points à l'agence ciblée, sans en ajouter à la vôtre.", "muted"));
    const availability = statusNode(card, "collectedInfoAvailability");
    availability.className = "notice compact";''')
change('public/collected-info.js','"collectedInfoPhrase", "Phrase collectée"','"collectedInfoPhrase", "Phrase de reconnaissance adverse"')
change('public/collected-info.js','    phrase.placeholder = "Recopiez la phrase complète entendue…";','''    phrase.placeholder = "Recopiez la phrase complète entendue…";
    phrase.setAttribute("aria-describedby", "collectedInfoAvailability collectedInfoRules");''')
p=base/'public/collected-info.js';s=p.read_text().replace('"TRANSMETTRE L\'INFO"','"TRANSMETTRE LA PHRASE"');p.write_text(s)
change('public/collected-info.js','    const rules = el("p", undefined, "muted compact-text"); card.appendChild(rules);','    const rules = el("p", undefined, "muted compact-text"); rules.id = "collectedInfoRules"; card.appendChild(rules);')
change('public/collected-info.js','''      card.hidden = cfg?.enabled !== true;
      const available = cfg?.enabled === true && context.status === "RUNNING" && context.participation === "ACTIVE";''','''      // Keep the fields discoverable even when the session has not enabled them.
      // Visibility never enables matching, penalties or a server-side game mode.
      card.hidden = false;
      const available = cfg?.enabled === true && context.status === "RUNNING" && context.participation === "ACTIVE";
      availability.hidden = available;
      if (!context.status) availability.textContent = "Chargement des réglages de la partie…";
      else if (context.status === "FINISHED") availability.textContent = "Partie terminée : les transmissions sont fermées.";
      else if (cfg?.enabled !== true) availability.textContent = "La transmission des phrases adverses n'est pas activée pour cette partie. L'organisateur doit l'activer dans « Info collectée — réglages avant partie », avant le top départ.";
      else if (context.status === "READY") availability.textContent = "La transmission sera disponible au top départ.";
      else if (context.status === "PAUSED") availability.textContent = "Partie en pause : votre saisie est conservée sur cet écran, la transmission reprendra avec le jeu.";
      else if (context.participation !== "ACTIVE") availability.textContent = "La transmission nécessite une participation active. Contactez l'organisateur.";
      else if (!available) availability.textContent = "La partie ne permet pas de transmettre actuellement.";
      else availability.textContent = "";
      rules.textContent = "";''')
change('public/collected-info.js','''    send.onclick = async () => {
      if (!live() || send.disabled) return;''','''    send.onclick = async () => {
      refresh(); // Recheck current session state before acting on a click.
      if (!live() || send.disabled) return;''')
change('public/app.js','''        <div data-panel="terminal">
          <section class="card">''','''        <div data-panel="terminal" id="player-panel-terminal">
          <div id="collectedInfoHost"></div>
          <section class="card">''')
change('public/app.js','''            <button id="notificationBell" class="notification-bell" type="button" aria-label="Ouvrir les alertes">🔔 <span id="notificationCount" hidden>0</span></button>
''','')
change('public/app.js','''        <div data-panel="alerts" hidden>''','''        <div data-panel="alerts" id="player-panel-alerts" hidden>''')
change('public/app.js','''            <h2>Alertes & activité de l'agence</h2>''','''            <h2 id="notificationsTitle" tabindex="-1">Notifications & messages</h2>''')
change('public/app.js','''        <div data-panel="missions" hidden>''','''        <div data-panel="missions" id="player-panel-missions" hidden>''')
change('public/app.js','''            <div id="missionBoard"></div>''','''            <button id="openCollectedInfo" type="button" class="button full collected-info-shortcut" aria-controls="collectedInfoPlayer">Transmettre une phrase adverse</button>
            <div id="missionBoard"></div>''')
change('public/app.js','''        <div data-panel="rules" hidden>''','''        <div data-panel="rules" id="player-panel-rules" hidden>''')
change('public/app.js','''              La cloche signale les demandes d'authentification,''','''              Le bouton <strong>NOTIFICATIONS</strong> dans la barre du bas signale les demandes d'authentification,''')
change('public/app.js','''              Si une nouvelle alerte apparaît, consultez-la.''','''              Le compteur indique les messages non lus et les demandes à confirmer. Ouvrez <strong>NOTIFICATIONS</strong> pour les consulter.''')
change('public/app.js','''<nav class="bottom-nav">
        <button data-tab="terminal" class="active">TERMINAL</button>
        <button data-tab="missions">MISSIONS</button>
        <button data-tab="rules">AIDE</button>
      </nav>''','''<nav class="bottom-nav" aria-label="Navigation du joueur">
        <button type="button" data-tab="terminal" class="active" aria-pressed="true" aria-controls="player-panel-terminal"><span class="nav-icon" aria-hidden="true">⌁</span><span class="nav-label">Terminal</span></button>
        <button type="button" data-tab="missions" aria-pressed="false" aria-controls="player-panel-missions"><span class="nav-icon" aria-hidden="true">◎</span><span class="nav-label">Missions</span></button>
        <button id="notificationBell" type="button" data-tab="alerts" class="notification-bell notification-nav" aria-pressed="false" aria-controls="player-panel-alerts" aria-label="Notifications : aucun message non lu ni demande en attente"><span class="nav-icon" aria-hidden="true">🔔 <span id="notificationCount" hidden>0</span></span><span class="nav-label">Notifications</span></button>
        <button type="button" data-tab="rules" aria-pressed="false" aria-controls="player-panel-rules"><span class="nav-icon" aria-hidden="true">?</span><span class="nav-label">Aide</span></button>
      </nav>''')
change('public/app.js','''  if (notificationBell) notificationBell.onclick = () => {
    switchTab("alerts");
    setTimeout(markNotificationsRead, 250);
  };''','''  if (notificationBell) notificationBell.onclick = openPlayerNotifications;
  const collectedInfoShortcut = document.getElementById("openCollectedInfo");
  if (collectedInfoShortcut) collectedInfoShortcut.onclick = openCollectedInfoForm;''')
change('public/app.js','''  if (bell) bell.classList.toggle("has-notifications", count > 0);''','''  if (bell) {
    bell.classList.toggle("has-notifications", count > 0);
    bell.setAttribute("aria-label", count > 0
      ? `Notifications : ${genericUnread} message(s) non lu(s), ${pendingRequests} demande(s) à confirmer`
      : "Notifications : aucun message non lu ni demande en attente");
  }''')
change('public/app.js','''    switchTab("alerts");
    markNotificationsRead();
    toast.hidden = true;''','''    openPlayerNotifications();
    toast.hidden = true;''')
change('public/app.js','''    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
}

function parseLocationQr''','''    btn.classList.toggle("active", btn.dataset.tab === tab);
    btn.setAttribute?.("aria-pressed", String(btn.dataset.tab === tab));
  });
}

function openPlayerNotifications() {
  switchTab("alerts");
  const title = document.getElementById("notificationsTitle");
  title?.scrollIntoView?.({ block: "start" });
  title?.focus?.({ preventScroll: true });
  // Mark only on an intentional opening; pending contact requests stay actionable.
  // No delayed callback can accidentally act on a replacement terminal.
  markNotificationsRead();
}

function openCollectedInfoForm() {
  switchTab("terminal");
  refreshCollectedInfoPlayer();
  document.getElementById("collectedInfoPlayer")?.scrollIntoView?.({ block: "start" });
  const input = document.getElementById("collectedInfoPhrase");
  const target = input && !input.disabled ? input : document.getElementById("collectedInfoTitle");
  target?.focus?.({ preventScroll: true });
}

function parseLocationQr''')
change('public/app.js','''  const host = document.getElementById("acquiredIntel")?.parentElement;''','''  const host = document.getElementById("collectedInfoHost");''')
p=base/'public/styles.css';s=p.read_text();pos=s.index('/* ==========================================================\n   UX PLAYER NAV — 3 boutons centrés');assert s[pos:].count('.bottom-nav')==2
s=s[:pos]+'''/* Player UX: four persistent, labelled touch targets. */
.player-shell { padding-bottom: calc(104px + env(safe-area-inset-bottom)); }
.player-shell .bottom-nav {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, .8fr);
  gap: 4px;
  padding: 6px 8px calc(6px + env(safe-area-inset-bottom));
}
.player-shell .bottom-nav button {
  min-width: 0;
  min-height: 72px;
  padding: 6px 2px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  justify-content: center;
  align-items: center;
  color: var(--text);
  font-family: inherit;
  font-size: clamp(11px, 2.8vw, 14px);
  line-height: 1.2;
  font-weight: 800;
  letter-spacing: 0;
  text-align: center;
  cursor: pointer;
}
.player-shell .bottom-nav .nav-icon { font-size: 24px; line-height: 1.1; }
.player-shell .bottom-nav .nav-label { white-space: nowrap; }
.player-shell .bottom-nav .notification-nav {
  border: 1px solid var(--accent);
  border-radius: 10px;
  background: var(--panel-2);
}
.player-shell .bottom-nav button.active { color: var(--accent); }
.player-shell .bottom-nav .notification-nav.has-notifications {
  background: color-mix(in srgb, var(--accent) 18%, var(--panel));
  box-shadow: inset 0 0 0 1px var(--accent);
}
.player-shell .bottom-nav button:focus-visible,
.collected-info-card .input:focus-visible,
.collected-info-shortcut:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}
.player-shell .bottom-nav #notificationCount { font-size: 13px; min-width: 24px; height: 24px; }
.player-shell .bottom-nav #notificationCount[hidden] { display: none !important; }
.collected-info-card { border-left: 3px solid var(--accent); scroll-margin-top: 12px; }
.collected-info-card h2 { margin-top: 0; }
.collected-info-card textarea { min-height: 110px; resize: vertical; font: 500 16px/1.45 Arial, Helvetica, sans-serif; }
.collected-info-card select { min-height: 48px; font-size: 16px; }
.collected-info-card .eyebrow { display: block; margin: 14px 0 8px; line-height: 1.5; }
.collected-info-card .button { width: 100%; min-height: 48px; margin-top: 12px; }
.collected-info-card .input:disabled { opacity: .65; }
.collected-info-card [hidden] { display: none !important; }
.collected-info-shortcut { margin: 10px 0 18px; min-height: 48px; white-space: normal; }
/* The optional route overlay must not cover the fixed navigation. */
#spyRoute08Fab { bottom: calc(96px + env(safe-area-inset-bottom)) !important; }
#spyRoute08Panel { bottom: calc(146px + env(safe-area-inset-bottom)) !important; }
'''
p.write_text(s)
reviewed={'public/app.js':'e63360f5bb26593500cc3e705ba41e4cc0827b08','public/styles.css':'bc1108c5872aa0920a158a11aed0fa422d701ddf','public/collected-info.js':'96adc8544349ebc56cd1738636f1776f2af2839f'}
for path,sha in reviewed.items():
    assert blob(path)==sha, f'{path}: result differs from the locally tested source'
print('Applied exact reviewed UI sources; server and session configuration untouched.')
