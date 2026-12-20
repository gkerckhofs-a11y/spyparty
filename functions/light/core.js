'use strict';
const crypto = require('node:crypto');
const AGENCIES = Object.freeze(['SIS', 'CIA', 'KGB', 'SDECE']);
class GameError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (message, code = 'failed-precondition') => { throw new GameError(code, message); };
const pick = values => values[crypto.randomInt(values.length)];
const entries = event => Object.values(event.participants);
function text(value, max = 100) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail('Texte manquant ou trop long.', 'invalid-argument');
  return value.trim();
}
function email(value) {
  const result = text(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail('Adresse e-mail invalide.', 'invalid-argument');
  return result;
}
function number(value, fallback, max = 100) {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(n) || n < 0 || n > max) fail('Valeur numérique invalide.', 'invalid-argument');
  return n;
}
function settings(input = {}) {
  const maxParticipants = number(input.maxParticipants, 200, 500);
  if (!maxParticipants) fail('Prévoir au moins un participant.', 'invalid-argument');
  const revealAt = input.revealAt ? Number(input.revealAt) : 0;
  if (!Number.isFinite(revealAt) || revealAt < 0) fail('Date de révélation invalide.', 'invalid-argument');
  const logoUrl = String(input.logoUrl || '');
  if (logoUrl && (!/^https:\/\//.test(logoUrl) || logoUrl.length > 2000)) fail('Le logo doit utiliser une URL HTTPS.', 'invalid-argument');
  return {
    name: text(input.name), company: String(input.company || '').slice(0, 120),
    date: String(input.date || '').slice(0, 10), startTime: String(input.startTime || '').slice(0, 5),
    endTime: String(input.endTime || '').slice(0, 5), logoUrl, maxParticipants, revealAt,
    doubles: input.doubles === true, announceDoubles: input.announceDoubles !== false,
    pointsCorrect: number(input.pointsCorrect, 1), pointsComplete: number(input.pointsComplete, 3),
    pointsInfiltration: number(input.pointsInfiltration, 3)
  };
}
function cycle() {
  const order = [...AGENCIES];
  for (let i = order.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]];
  }
  return Object.fromEntries(order.map((agency, i) => [agency, order[(i + 1) % order.length]]));
}
function createEvent(id, input, protocols, now = Date.now()) {
  const universeId = input.universeId ?? 'spy';
  if (!['spy','western','mafia'].includes(universeId)) fail('Univers inconnu.', 'invalid-argument');
  if (input.mafiaFamilies!==undefined && universeId!=='mafia') fail('Univers incompatible.');
  if (universeId !== 'spy') protocols = require('./universes').protocols(universeId, AGENCIES);
  return { id, universeId, universeVersion: 1, ...settings(input), status: 'INSCRIPTIONS', registrationOpen: true,
    participants: {}, boards: Object.fromEntries(AGENCIES.map(a => [a, {}])),
    protocols,
    ...(universeId==='mafia'?require('./universes').selectFamilies(input.mafiaFamilies===undefined?['bellavita','moretti','valenti','damaro']:input.mafiaFamilies,AGENCIES,fail):{}),
    ...(universeId==='western'?require('./universes').selectWest(input.westernFactions===undefined?['marshals','outlaws','railroad','ranchers']:input.westernFactions,AGENCIES,fail):{}), targets: cycle(), rolesPrepared: false, revealed: false,
    result: null, revision: 0, rosterRevision: 0, createdAt: now };
}
function register(event, input, now = Date.now(), manual = false) {
  const address = email(input.email);
  const existing = entries(event).find(p => p.email === address);
  if (existing) return { participant: existing, created: false };
  if ((!event.registrationOpen && !manual) || event.status === 'TERMINÉ') fail('Les inscriptions sont fermées.');
  if (entries(event).length >= event.maxParticipants) fail('Cet événement est complet.');
  const counts = Object.fromEntries(AGENCIES.map(a => [a, entries(event).filter(p => p.agencyId === a).length]));
  const minimum = Math.min(...Object.values(counts));
  const agencyId = pick(AGENCIES.filter(a => counts[a] === minimum));
  const p = { id: crypto.randomBytes(12).toString('hex'), firstName: text(input.firstName, 60),
    lastName: text(input.lastName, 60), email: address, agencyId, present: event.status === 'EN JEU' || (manual && input.present === true),
    uid: null, doubleAgent: null,
    createdAt: now, lastConnection: null, emailStatus: 'NON ENVOYÉ', lastEmailQueued: 0 };
  event.participants[p.id] = p;
  event.rosterRevision++;
  return { participant: p, created: true };
}
function prepareDoubles(event) {
  if (event.status === 'EN JEU' || event.status === 'TERMINÉ') return;
  if (!event.doubles) {
    entries(event).forEach(p => { p.doubleAgent = null; });
    return;
  }
  if (!event.rolesPrepared) return;
  for (const agencyId of AGENCIES) {
    const team = entries(event).filter(p => p.agencyId === agencyId);
    const current = team.find(p => p.doubleAgent && p.present);
    team.forEach(p => { if (p !== current) p.doubleAgent = null; });
    const candidates = team.filter(p => p.present);
    if (!current && candidates.length) pick(candidates).doubleAgent = { targetAgencyId: event.targets[agencyId] };
  }
}
function presence(event, id, present) {
  if (event.status === 'TERMINÉ') fail('La présence est figée après clôture.');
  const p = event.participants[id];
  if (!p || typeof present !== 'boolean') fail('Participant ou présence invalide.', 'invalid-argument');
  if (p.present !== present) {
    p.present = present;
    event.rosterRevision++;
    // A returning/late participant always starts unidentified in every board.
    for (const agency of AGENCIES) delete event.boards[agency][id];
  }
  prepareDoubles(event);
}
function configure(event, input) {
  if (['EN JEU', 'TERMINÉ'].includes(event.status)) fail('La configuration est figée pendant la partie.');
  if (input.universeId && input.universeId !== (event.universeId || 'spy')) fail('Créez une nouvelle partie pour changer d’univers.');
  if (input.mafiaFamilies !== undefined) {
    if(event.universeId!=='mafia'||entries(event).length||input.codes||input.westernFactions!==undefined)fail('Sélection verrouillée ou incompatible.');
    Object.assign(event,require('./universes').selectFamilies(input.mafiaFamilies,AGENCIES,fail));
  }
  if (input.westernFactions !== undefined) {
    if(event.universeId!=='western'||entries(event).length||input.codes)fail('Sélection verrouillée ou incompatible.');
    Object.assign(event,require('./universes').selectWest(input.westernFactions,AGENCIES,fail));
  }
  if (input.codes) {
    if (entries(event).length) fail('Codes verrouillés après inscription.');
    event.protocols = Object.fromEntries(AGENCIES.map(a=>[a,Object.fromEntries(['approachPhrase','confirmationPhrase','gesture'].map(k=>[k,text(input.codes[a]?.[k],160)]))]));
  }
  const next = settings({ ...event, ...input });
  if (next.maxParticipants < entries(event).length) fail('Capacité inférieure au nombre d’inscrits.');
  Object.assign(event, next);
  prepareDoubles(event);
}
function assign(event, actorId, targetId, agencyId, now = Date.now()) {
  const actor = event.participants[actorId], target = event.participants[targetId];
  if (event.status !== 'EN JEU' || now < event.revealAt) fail('La grille est verrouillée.');
  if (!actor?.present || !target?.present) fail('Seuls les participants présents peuvent jouer.');
  if (agencyId !== null && !AGENCIES.includes(agencyId)) fail('Agence invalide.', 'invalid-argument');
  if (agencyId === null) delete event.boards[actor.agencyId][targetId];
  else event.boards[actor.agencyId][targetId] = agencyId;
}
function score(event) {
  const roster = entries(event).filter(p => p.present);
  const results = AGENCIES.map(agencyId => {
    const board = event.boards[agencyId];
    const correct = roster.filter(p => board[p.id] === p.agencyId).length;
    const complete = AGENCIES.filter(a => a !== agencyId &&
      roster.some(p => p.agencyId === a) &&
      roster.every(p => (p.agencyId === a) === (board[p.id] === a))).length;
    return { agencyId, correct, complete, normalPoints: correct * event.pointsCorrect,
      completePoints: complete * event.pointsComplete, infiltrationPoints: 0 };
  });
  const infiltrations = event.doubles ? entries(event).filter(p => p.doubleAgent).map(p => {
    const target = p.doubleAgent.targetAgencyId;
    const placedAs = event.boards[target][p.id] || null;
    const success = p.present && placedAs === target;
    const bonus = success ? event.pointsInfiltration : 0;
    results.find(r => r.agencyId === p.agencyId).infiltrationPoints += bonus;
    return { id: p.id, name: `${p.firstName} ${p.lastName}`, agencyId: p.agencyId,
      targetAgencyId: target, present: p.present, placedAs, success, bonus };
  }) : [];
  results.forEach(r => { r.points = r.normalPoints + r.completePoints + r.infiltrationPoints; });
  results.sort((a, b) => b.points - a.points || b.complete - a.complete);
  results.forEach((r, i) => { r.rank = i && r.points === results[i - 1].points && r.complete === results[i - 1].complete ? results[i - 1].rank : i + 1; });
  return { rankings: results, infiltrations };
}
function transition(event, action, now = Date.now()) {
  if (action === 'close') {
    if (event.status === 'TERMINÉ') return;
    event.result = score(event); event.status = 'TERMINÉ'; event.closedAt = now; event.registrationOpen = false;
  } else if (action === 'reveal') {
    if (event.status !== 'TERMINÉ') fail('Clôturez d’abord l’opération.');
    event.revealed = true;
  } else if (action === 'ready' || action === 'start') {
    if (['EN JEU', 'TERMINÉ'].includes(event.status)) fail('La partie a déjà commencé ou est terminée.');
    event.rolesPrepared = true; prepareDoubles(event);
    event.status = action === 'start' ? 'EN JEU' : 'PRÊT';
    if (action === 'start') event.startedAt = now;
  } else fail('Action inconnue.', 'invalid-argument');
}
function publicEvent(event) {
  return { ...(event.mafiaFamilies?{mafiaFamilies:event.mafiaFamilies}:{}), ...(event.westernFactions?{westernFactions:event.westernFactions}:{}), universeId: event.universeId || 'spy', id: event.id, name: event.name, company: event.company, date: event.date,
    startTime: event.startTime, endTime: event.endTime, logoUrl: event.logoUrl,
    status: event.status, registrationOpen: event.registrationOpen,
    revealAt: event.revealAt, revealed: event.revealed,
    announceDoubles: event.doubles && event.announceDoubles,
    pointsCorrect: event.pointsCorrect, pointsComplete: event.pointsComplete,
    full: entries(event).length >= event.maxParticipants, revision: event.revision, rosterRevision: event.rosterRevision };
}
function dossier(event, id, now = Date.now()) {
  const p = event.participants[id];
  if (!p) fail('Accès au dossier refusé.', 'permission-denied');
  const base = { event: publicEvent(event), name: `${p.firstName} ${p.lastName}`, present: p.present };
  if (now < event.revealAt) return { ...base, sealed: true };
  const result = { ...base, sealed: false, agencyId: p.agencyId, protocol: event.protocols[p.agencyId] };
  if (event.doubles && p.doubleAgent) {
    const target = p.doubleAgent.targetAgencyId;
    result.doubleAgent = { targetAgencyId: target, approachPhrase: event.protocols[target].approachPhrase, bonus: event.pointsInfiltration };
  }
  return result;
}
function boardView(event, agencyId) {
  return { event: publicEvent(event), assignments: event.boards[agencyId],
    roster: entries(event).filter(p => p.present).map(p => ({ id: p.id, name: `${p.firstName} ${p.lastName}` })) };
}
function finalView(event) {
  if (event.status !== 'TERMINÉ') return { closed: false };
  return { closed: true, name: event.name, revealed: event.revealed, rankings: event.result.rankings,
    ...(event.revealed ? { infiltrations: event.result.infiltrations,
      roster: entries(event).filter(p => p.present).map(p => ({ name: `${p.firstName} ${p.lastName}`, agencyId: p.agencyId })) } : {}) };
}
module.exports = { AGENCIES, GameError, fail, entries, text, email, createEvent, register, configure,
  prepareDoubles, presence, assign, score, transition, publicEvent, dossier, boardView, finalView };

