'use strict';
const worlds = require('./universes');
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
    pointsCorrect: number(input.pointsCorrect, 1), pointsComplete: number(input.pointsComplete, 3)
  };
}
// Within a team, each trio covers all rival agencies and all signal types.
const signals = ['approachPhrase', 'confirmationPhrase', 'gesture'];
function clueFor(event, p) {
  const others = AGENCIES.filter(a => a !== p.agencyId);
  // Previously registered players have no slot. Firestore map order is not stable.
  const slot = p.clueSlot ?? entries(event)
    .filter(q => q.agencyId === p.agencyId && q.clueSlot == null)
    .sort((a,b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .findIndex(q => q.id === p.id);
  const offset = event.clueOffsets?.[p.agencyId] ?? 0;
  const agencyId = others[(slot + offset) % 3];
  const kind = signals[(slot + Math.floor(slot / 3) + Math.floor(offset / 3)) % 3];
  return { agencyId, kind, value: event.protocols[agencyId][kind] };
}
function validateProtocols(input) {
  const seen = new Set();
  return Object.fromEntries(AGENCIES.map(id => [id, Object.fromEntries(signals.map(field => {
    const value = text(input?.[id]?.[field], 160).replace(/\s+/gu, ' ');
    const key = value.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!key || seen.has(key)) fail('Les phrases, réponses et gestes doivent être distincts.', 'invalid-argument');
    seen.add(key);
    return [field, value];
  }))]));
}
function createEvent(id, input, protocols, now = Date.now()) {
  const config = worlds.setup(input, AGENCIES, fail);
  const defaults = config.protocols || protocols;
  return { id, ...settings(input), status: 'INSCRIPTIONS', registrationOpen: true,
    participants: {}, boards: Object.fromEntries(AGENCIES.map(a => [a, {}])),
    universeId:config.universeId, protocolRevision:0,
    protocols:input.protocols === undefined ? defaults : validateProtocols(input.protocols),
    clueOffsets: Object.fromEntries(AGENCIES.map(a => [a, crypto.randomInt(9)])), revealed: false,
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
    uid: null, clueSlot: counts[agencyId],
    createdAt: now, lastConnection: null, emailStatus: 'NON ENVOYÉ', lastEmailQueued: 0 };
  event.participants[p.id] = p;
  event.rosterRevision++;
  return { participant: p, created: true };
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
}
function configure(event, input) {
  if (['EN JEU', 'TERMINÉ'].includes(event.status)) fail('La configuration est figée pendant la partie.');
  const next = settings({ ...event, ...input });
  if (next.maxParticipants < entries(event).length) fail('Capacité inférieure au nombre d’inscrits.');
  if (input?.protocols !== undefined) {
    if (input.protocolRevision !== (event.protocolRevision || 0))
      fail('Les protocoles ont été modifiés ailleurs. Actualisez la régie avant de les modifier.', 'aborted');
    next.protocols = validateProtocols(input.protocols);
    next.protocolRevision = (event.protocolRevision || 0) + 1;
  }
  Object.assign(event, next);
}
function assign(event, actorId, targetId, agencyId, now = Date.now()) {
  const actor = event.participants[actorId], target = event.participants[targetId];
  if (event.status !== 'EN JEU' || now < event.revealAt) fail('La grille est verrouillée.');
  if (!actor?.present || !target?.present) fail('Seuls les participants présents peuvent jouer.');
  if (typeof targetId !== 'string' || actor.id === target.id) fail('Seul un coéquipier peut modifier votre classement.', 'permission-denied');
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
      completePoints: complete * event.pointsComplete };
  });
  results.forEach(r => { r.points = r.normalPoints + r.completePoints; });
  results.sort((a, b) => b.points - a.points || b.complete - a.complete);
  results.forEach((r, i) => { r.rank = i && r.points === results[i - 1].points && r.complete === results[i - 1].complete ? results[i - 1].rank : i + 1; });
  return { rankings: results };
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
    event.status = action === 'start' ? 'EN JEU' : 'PRÊT';
    if (action === 'start') event.startedAt = now;
  } else fail('Action inconnue.', 'invalid-argument');
}
function publicEvent(event) {
  return { ...worlds.publicTheme(event), protocolRevision:event.protocolRevision||0, id: event.id, name: event.name, company: event.company, date: event.date,
    startTime: event.startTime, endTime: event.endTime, logoUrl: event.logoUrl,
    status: event.status, registrationOpen: event.registrationOpen,
    revealAt: event.revealAt, revealed: event.revealed,
    pointsCorrect: event.pointsCorrect, pointsComplete: event.pointsComplete,
    full: entries(event).length >= event.maxParticipants, revision: event.revision, rosterRevision: event.rosterRevision };
}
function dossier(event, id, now = Date.now()) {
  const p = event.participants[id];
  if (!p) fail('Accès au dossier refusé.', 'permission-denied');
  const base = { event: publicEvent(event), name: `${p.firstName} ${p.lastName}`, present: p.present };
  if (now < event.revealAt) return { ...base, sealed: true };
  return { ...base, sealed: false, participantId: p.id, agencyId: p.agencyId,
    protocol: event.protocols[p.agencyId], clue: clueFor(event, p) };
}
function boardView(event, agencyId) {
  return { event: publicEvent(event), assignments: event.boards[agencyId],
    roster: entries(event).filter(p => p.present).map(p => ({ id: p.id, name: `${p.firstName} ${p.lastName}` })) };
}
function finalView(event) {
  if (event.status !== 'TERMINÉ') return { closed: false };
  return { ...worlds.publicTheme(event), closed: true, name: event.name, revealed: event.revealed, rankings: event.result.rankings,
    ...(event.revealed ? { 
      roster: entries(event).filter(p => p.present).map(p => ({ name: `${p.firstName} ${p.lastName}`, agencyId: p.agencyId })) } : {}) };
}
module.exports = { AGENCIES, GameError, fail, entries, text, email, createEvent, register, configure,
  presence, assign, score, transition, publicEvent, dossier, boardView, finalView };
