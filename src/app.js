import config from '../firebase-config.js';
import { createStore, trialData, markTrialMoved } from './store.js';
import { readFile, runFromText, garminLink, sha256 } from './importer.js';
import { readScreenshot } from './screenshot.js';
import { takeShared } from './share.js';
import * as garmin from './garmin.js';
import { guideChapters, guideFor } from './guide.js';
import { drawRecap, recapHeight, RECAP_WIDTH, RECAP_FONTS } from './recap.js';
import {
  cleanRun, editRun, cleanChallenge, sameActivity, byNewest, progress, hmSeries, monday,
  challengeSpan, KINDS, today, add, fmtDate, km, clock, paceClock, seconds,
  weeklyVolume, monthlyVolume, paceTrend, bestTimes, bestPaces, peaks, dateOf,
  shortClock, weekRange, runTitle, initials, weekSummary, challengePhase,
  GOALS, LEVELS, SESSIONS, createPlan, planSummary, planWeeks, nextSession, editSession, suggestStart, countsFor, createChallengePlan, firstGoal, isChallengePlan, planForecast, planForChallenge,
  RACES, cleanRace, parseDistances, raceLabel, byRaceDay, nextRace, raceCountdown, goalFor, raceResults, raceCalendar, trackPaths, withoutTrack, trialRest,
  typedDuration, typedSeconds, likelyTwin, knownRun, authMessage,
  iso, cleanComment, groupReactions, likedBy, COMMENT_MAX,
  EFFORTS, cleanMeetup, meetupStart, meetupTitle, meetupTime, comingMeetups, nextWeekday, meetupInvite,
  recapWeek, packWeek, recapChallenges, withPack, wolfForm, wolfRanking, WOLF_FORMS, WOLF_MAX
} from './model.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app'), modal = $('#modal');

// runs: Feed (begrenzt) · challengeRuns: alle Läufe im Zeitraum der Challenges
// weekRuns: Läufe aller Mitglieder in dieser und den vier Wochen davor (Wochenübersicht, Rudel)
// plan: eigener Trainingsplan · planRuns: eigene Läufe seit Planbeginn · planBlocked: Regeln noch ohne `plans`
// races: Rennkalender des Rudels · racesBlocked: Regeln noch ohne `races`
// meetups: Laufverabredungen seit Beginn der letzten Woche (für den Wolf der Woche) · meetupsBlocked: Regeln noch ohne `meetups`
// admin: ist Leitwolf, darf freischalten · requests: offene Beitrittsanfragen (nur für Leitwölfe)
// newcomer: Name, wenn das Konto freigeschaltet ist, aber noch nicht mit OK bestätigt hat (dann fehlt das Profil)
// leads: UIDs aller Leitwölfe · leadsBlocked: Regeln noch ohne diese Rolle · wolf: Wolf der Woche mit Punkten
// myRuns: alle eigenen Läufe für die Analytik, erst beim Öffnen geladen (null = noch nicht)
const state = { store: null, user: null, allowed: false, newcomer: null, profiles: {}, runs: [], challengeRuns: [], weekRuns: [], challenges: [], myRuns: null, plan: null, planRuns: [], planBlocked: false, races: [], racesBlocked: false, meetups: [], meetupsBlocked: false, admin: false, requests: [], leads: [], leadsBlocked: false, wolf: null };
// Likes und Kommentare je Lauf, nur für die sichtbaren Karten geladen. `turn` zählt eigene Änderungen und
// Neuladen, damit eine ältere Antwort nichts Neueres überschreibt. blocked: Regeln noch ohne Reaktionen
const reactions = { byRun: new Map(), fresh: new Set(), turn: 0, blocked: false };
const PAGE = 10;
const feed = { owner: 'all', limit: PAGE };
const nameOf = uid => state.profiles[uid]?.name || 'Unbekannt';
// Zusagen von Leuten, die nicht mehr im Rudel sind, bleiben gespeichert, werden aber nicht gezeigt
const stillHere = uids => uids.filter(uid => state.profiles[uid] || uid === state.user?.uid);
const isMine = x => x.owner === state.user?.uid;
// Wer etwas angelegt hat. Challenges bleiben bestehen, auch wenn die Person nicht mehr im Rudel ist
const byOwner = x => `von ${isMine(x) ? 'dir' : esc(state.profiles[x.owner]?.name || 'einem früheren Mitglied')}`;

function notice(text, bad = false) {
  const n = $('#notice'); n.textContent = text; n.className = bad ? 'bad' : '';
  // Als Popover liegt die Meldung auch über einem offenen Dialog
  if (n.matches(':popover-open')) n.hidePopover();
  n.showPopover();
  clearTimeout(notice.t); notice.t = setTimeout(() => n.hidePopover(), 4000);
}
async function guarded(fn) {
  try { await fn(); } catch (e) { console.error(e); notice(authMessage(e.code) || e.message || String(e), true); }
}
function openModal(title, html) { $('#modalTitle').textContent = title; $('#body').innerHTML = html; if (!modal.open) modal.showModal(); modal.scrollTop = 0; }
const closeModal = () => modal.close();

// ---------- Bausteine ----------
const ICONS = {
  heart: 'M12 20.5C5 15.5 2.5 12 2.5 8.5A4.8 4.8 0 0 1 12 6.8A4.8 4.8 0 0 1 21.5 8.5C21.5 12 19 15.5 12 20.5Z', comment: 'M12 3.5A8.5 8.5 0 1 1 8 19.5L3.5 20.5L4.5 16A8.5 8.5 0 0 1 12 3.5Z', trash: 'M4 7H20M9 7V4H15V7M6 7 7 21H17L18 7',
  image: 'M3 5H21V19H3ZM3 16 9 11 13 15 16 12 21 16M15.5 9V9.1', file: 'M6 3H14L19 8V21H6ZM14 3V8H19', share: 'M12 15V3M8 7 12 3 16 7M5 12V21H19V12',
  trophy: 'M7 3H17V9C17 17 7 17 7 9ZM7 5H3V7Q3 12 8 12M17 5H21V7Q21 12 16 12M12 15V20M7 21H17',
  plus: 'M12 5V19M5 12H19', down: 'm6 9 6 6 6-6', pulse: 'M2 12H7L10 3L14 21L17 12H22',
  filter: 'M3 7H8M12 7H21M3 17H13M17 17H21M8 5H12V9H8ZM13 15H17V19H13Z',
  chart: 'M4 20V13M11.5 20V4M19 20V9', phone: 'M7 2.5H17V21.5H7ZM10.5 18.5H13.5', book: 'M12 6Q8 3 3 4.5V19Q8 17.5 12 20.5Q16 17.5 21 19V4.5Q16 3 12 6ZM12 6V20',
  crown: 'M4 18H20M4 14 3 6 8.5 10 12 4 15.5 10 21 6 20 14Z',
  flag: 'M5 21V4H20L16.5 9 20 14H5', people: 'M16 21V19Q16 15 12 15H6Q2 15 2 19V21M13 7A4 4 0 1 1 5 7A4 4 0 1 1 13 7M17 3Q23 7 17 11M19 15Q22 16 22 21',
  edit: 'M4 20H8L20 8L16 4L4 16ZM13 7L17 11', check: 'm5 12 5 5L20 7', calendar: 'M4 5H20V21H4ZM4 10H20M8 3V7M16 3V7', sync: 'M20 11A8 8 0 0 0 5 8M4 4V8H8M4 13A8 8 0 0 0 19 16M20 20V16H16'
};
const icon = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
const n1 = n => km(+n.toFixed(1));
// Farbe hängt an der UID und bleibt deshalb auch bei Namensänderungen gleich
const tint = uid => [...String(uid)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
const avatar = uid => `<span class="avatar a${tint(uid)}" aria-hidden="true">${esc(initials(state.profiles[uid]?.name))}</span>`;
const you = uid => uid === state.user?.uid ? ' (du)' : '';
// Abzeichen hinter dem Namen: Leitwolf (Rolle) und Wolf der Woche (sportlicher Titel)
const titles = uid => {
  const form = wolfForm(state.profiles[uid]);
  return `${state.leads.includes(uid) ? `<i class="title lead">${icon('crown')}${form.lead}</i>` : ''}${state.wolf?.uid === uid ? `<i class="title">${icon('trophy')}${form.week}</i>` : ''}`;
};
const who = uid => `<span class="who"><b>${esc(nameOf(uid))}${you(uid)}</b>${titles(uid)}</span>`;
const meter = (share, cls = '') => `<span class="meter ${cls}"><i style="width:${(Math.min(1, share) * 100).toFixed(1)}%"></i></span>`;
// Fragezeichen im Titelbild: führt auf jeder Seite zum passenden Kapitel der Anleitung
const helpLink = () => { const id = guideFor(route()) || (views[page()] ? '' : guideFor('feed')); return id ? `<a class="help" href="#anleitung/${id}" aria-label="Anleitung zu dieser Seite" title="Anleitung zu dieser Seite">?</a>` : ''; };
const banner = (title, text, actions = '') => `<section class="hero slim">${helpLink()}<div><h1><i class="slash"></i>${title}</h1><p>${text}</p></div>${actions ? `<div class="actions">${actions}</div>` : ''}</section>`;

// ---------- Laden ----------
// Fehlt in Firebase noch die Regel für Pläne, soll der Rest der App trotzdem laufen.
async function loadPlan() {
  let plan = null, blocked = false;
  try { plan = await state.store.plan(); } catch (e) { if (e.code !== 'permission-denied') throw e; blocked = true; }
  const runs = plan && plan.from <= today() ? await state.store.runsBetween(plan.from, plan.race < today() ? plan.race : today()) : [];
  Object.assign(state, { plan, planBlocked: blocked, planRuns: runs.filter(isMine) });
}

async function loadRaces() {
  let races = [], blocked = false;
  try { races = await state.store.races(); } catch (e) { if (e.code !== 'permission-denied') throw e; blocked = true; }
  Object.assign(state, { races: races.sort(byRaceDay), racesBlocked: blocked });
}

async function loadMeetups() {
  const { user } = state;
  let meetups = [], blocked = false;
  try { meetups = await state.store.meetups(add(monday(today()), -7)); } catch (e) { if (e.code !== 'permission-denied') throw e; blocked = true; }
  if (state.user === user) Object.assign(state, { meetups, meetupsBlocked: blocked });
}

// Wer leitet das Rudel, und welche Anfragen warten? Ohne die neuen Regeln läuft der Rest weiter
async function loadRequests() {
  const { user, store } = state;
  let leads, blocked = false, requests = [];
  try { leads = await store.leads(); } catch (e) { if (e.code !== 'permission-denied') throw e; blocked = true; }
  if (state.user !== user) return;
  Object.assign(state, blocked ? { leads: state.admin ? [user.uid] : [] } : { leads, admin: leads.includes(user.uid) }, { leadsBlocked: blocked });
  if (state.admin) try { requests = await state.store.requests(); } catch (e) { if (e.code !== 'permission-denied') throw e; }
  if (state.user === user) state.requests = requests.sort((a, b) => a.created.localeCompare(b.created));
}

async function reload() {
  const week = monday(today());
  const [profiles, runs, saved, weekRuns] = await Promise.all([
    state.store.profiles(), state.store.runs(), state.store.challenges(), state.store.runsBetween(add(week, -28), add(week, 6)), loadPlan(), loadRaces(), loadMeetups(), loadRequests()
  ]);
  const challenges = withPack(saved, Object.keys(profiles)), span = challengeSpan(challenges);
  const challengeRuns = span ? await state.store.runsBetween(span.from, span.to) : [];
  reactions.fresh.clear(); reactions.turn++;
  Object.assign(state, { profiles, runs: runs.sort(byNewest), challengeRuns, weekRuns, challenges, myRuns: null });
  render();
}

// ---------- Ansichten ----------
const views = { feed: viewFeed, challenges: viewChallenges, plan: viewPlan, rennen: viewRaces, analytik: viewAnalytics, konto: viewAccount, anleitung: viewGuide };
const route = () => (location.hash.slice(1) || 'feed');
const page = () => route().split('/')[0]; // „anleitung/training“ gehört zur Seite „anleitung“

const lastWolf = () => wolfStanding(add(monday(today()), -7))[0] || null;

function render() {
  const r = route();
  document.querySelectorAll('[data-nav]').forEach(b => {
    b.classList.toggle('active', b.dataset.nav === r);
    b.dataset.nav === r ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  });
  const member = !!(state.user && state.allowed);
  state.wolf = member && lastWolf() || null;
  document.body.classList.toggle('guest', !member);
  $('.account').innerHTML = member ? avatar(state.user.uid) + icon('down') : '';
  $('#mode').textContent = state.store?.mode === 'cloud' ? 'Rudel-Modus (Firebase)' : 'Probemodus: nur dieser Browser';
  if (!state.user || !state.allowed) return viewAccount();
  (views[page()] || viewFeed)();
}

function dayName(date) {
  if (date === today()) return 'Heute';
  if (date === add(today(), -1)) return 'Gestern';
  return fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

// Streckenbilder auf den Laufkarten sind vorerst ausgeblendet. Gespeicherte Strecken bleiben erhalten,
// neue werden beim Import weiter gekürzt mitgespeichert. Mit true ist alles wieder da.
const SHOW_TRACKS = false;

// Gekürzte Strecke ohne Kartenhintergrund: Ein Kartendienst würde sonst erfahren, wo gelaufen wurde
function trackMap(r) {
  if (!SHOW_TRACKS) return '';
  const paths = trackPaths(r.track, 250, 150, 16);
  if (!paths.length) return '';
  const d = paths.join('');
  return `<svg class="track" viewBox="0 0 250 150" role="img" aria-label="Gelaufene Strecke, Start und Ziel ausgeblendet"><title>Start und Ziel sind ausgeblendet</title><path class="halo" d="${d}"/><path d="${d}"/></svg>`;
}

function runCard(r) {
  const map = trackMap(r);
  const metric = (label, value, unit = '') => `<div><small>${label}</small><b>${value}${unit ? ` <span>${unit}</span>` : ''}</b></div>`;
  return `<li class="run panel${map ? ' mapped' : ''}">
    <div class="between"><div class="person">${avatar(r.owner)}<div>${who(r.owner)}
      <span class="small">${dayName(r.date)} · ${esc(r.source)}${r.edited ? ' · <span title="nachträglich korrigiert">bearbeitet</span>' : ''}</span></div></div>
      ${isMine(r) ? `<button class="iconbtn" data-edit-run="${esc(r.id)}" aria-label="Lauf bearbeiten oder löschen" title="Bearbeiten oder löschen">${icon('edit')}</button>` : ''}</div>
    <h3>${esc(runTitle(r))}</h3>
    <div class="metrics">${metric('Distanz', km(r.km), 'km')}${metric('Pace', r.duration ? paceClock(r.duration / r.km) : '—', r.duration ? '/km' : '')}${metric('Zeit', shortClock(r.duration))}${r.hr ? metric('Ø Puls', r.hr, 'bpm') : ''}${r.up ? metric('Anstieg', r.up, 'm') : ''}</div>
    ${map}
    ${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}
    ${reactions.blocked ? '' : `<div class="reactions" data-reactions="${esc(r.id)}">${reactionBar(r)}</div>`}
  </li>`;
}

// ---------- Reaktionen ----------
function reactionBar(r) {
  const x = reactions.byRun.get(r.id), wait = x ? '' : ' disabled', likes = x?.likes || [], n = x?.comments.length ?? '';
  const liked = likes.includes(state.user.uid), count = x ? likes.length : '';
  return `<button data-like class="${liked ? 'liked' : ''}" aria-pressed="${liked}" aria-label="Gefällt mir, bisher ${count}"${wait}>${icon('heart')}<span>${count}</span></button>
    <button data-comments aria-label="${n === 1 ? '1 Kommentar' : `${n} Kommentare`}, ansehen und schreiben"${wait}>${icon('comment')}<span>${n}</span></button>`;
}

function showReactions(ids) {
  for (const box of app.querySelectorAll('[data-reactions]')) {
    const r = ids.includes(box.dataset.reactions) && state.runs.find(x => x.id === box.dataset.reactions);
    if (!r) continue;
    const focused = [...box.children].indexOf(document.activeElement);
    box.innerHTML = reactionBar(r);
    if (focused >= 0) box.children[focused].focus({ preventScroll: true });
  }
}

async function loadReactions(ids) {
  if (reactions.blocked || !ids.length) return;
  const { turn } = reactions, { user } = state;
  let found;
  try { found = await state.store.reactions(ids); } catch (e) {
    if (e.code !== 'permission-denied') throw e;
    if (state.user === user) { reactions.blocked = true; if (route() === 'feed') render(); }
    return;
  }
  if (state.user !== user) return;
  if (turn !== reactions.turn) return loadReactions(ids);
  for (const [id, x] of groupReactions(ids, found)) { reactions.byRun.set(id, x); reactions.fresh.add(id); }
  showReactions(ids);
}

function bindReactions(runs) {
  app.querySelectorAll('[data-reactions]').forEach(box => box.onclick = e => {
    const r = state.runs.find(x => x.id === box.dataset.reactions), b = e.target.closest('button');
    if (!r || !b) return;
    if ('like' in b.dataset) guarded(() => toggleLike(r)); else commentDialog(r);
  });
  const missing = runs.map(r => r.id).filter(id => !reactions.fresh.has(id));
  if (missing.length) guarded(() => loadReactions(missing));
}

const liking = new Set(); // Läufe, deren Like gerade gespeichert wird
async function toggleLike(r) {
  if (liking.has(r.id)) return;
  const me = state.user.uid, on = !reactions.byRun.get(r.id).likes.includes(me);
  // Sofort zeigen und bei einem Fehler zurücknehmen
  const show = liked => {
    const x = reactions.byRun.get(r.id), likes = x.likes.filter(uid => uid !== me);
    reactions.byRun.set(r.id, { ...x, likes: liked ? [...likes, me] : likes }); reactions.turn++; showReactions([r.id]);
  };
  liking.add(r.id); show(on);
  try { await state.store.setLike(r.id, on); reactions.turn++; } catch (e) { if (state.user?.uid === me) show(!on); throw e; } finally { liking.delete(r.id); }
}

function commentTime(created) {
  const d = new Date(created);
  return Number.isNaN(+d) ? '' : `${dayName(iso(d))}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
}

function commentDialog(r) {
  openModal(runTitle(r), `<p class="small talkinfo">${esc(nameOf(r.owner))}${you(r.owner)} · ${dayName(r.date)} · ${km(r.km)} km</p>
    <div id="talk"></div>
    <form id="commentForm" class="form"><label>Dein Kommentar<textarea name="text" rows="2" maxlength="${COMMENT_MAX}" required></textarea></label><button class="primary">Senden</button></form>`);
  const talk = $('#talk'), form = $('#commentForm');
  const draw = () => {
    if (!talk.isConnected) return;
    const { likes, comments } = reactions.byRun.get(r.id) || { likes: [], comments: [] };
    talk.innerHTML = `${likes.length ? `<p class="likedby">${icon('heart')}<span>${esc(likedBy(likes, state.user.uid, nameOf))}</span></p>` : ''}
      ${comments.length ? `<ul class="comments">${comments.map(c => `<li>${avatar(c.owner)}<div><b>${esc(nameOf(c.owner))}${you(c.owner)}</b> <small>${commentTime(c.created)}</small><p>${esc(c.text)}</p></div>
        ${isMine(c) || isMine(r) ? `<button class="iconbtn" data-drop="${esc(c.id)}" aria-label="Kommentar löschen" title="Kommentar löschen">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>`
        : '<p class="muted">Noch keine Kommentare.</p>'}`;
    talk.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => guarded(async () => {
      if (!confirm('Diesen Kommentar löschen?')) return;
      b.disabled = true;
      try { await change(() => state.store.deleteComment(b.dataset.drop)); } finally { b.disabled = false; }
    }));
  };
  const change = async fn => { await fn(); reactions.turn++; await loadReactions([r.id]); draw(); };
  form.onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const text = cleanComment(form.text.value), button = form.querySelector('.primary');
      button.disabled = true;
      try { await change(async () => { await state.store.addComment(r.id, text); form.reset(); }); talk.lastElementChild?.lastElementChild?.scrollIntoView({ block: 'nearest' }); } finally { button.disabled = false; }
    });
  };
  draw();
  // Vielleicht hat inzwischen jemand anderes geschrieben
  guarded(async () => { await loadReactions([r.id]); draw(); });
}

const rulesHint = () => {
  const missing = [reactions.blocked && 'Likes, Kommentare und eigene Lauftitel', state.meetupsBlocked && 'Laufverabredungen', state.leadsBlocked && 'Leitwolf-Rolle und Rudel-Challenges'].filter(Boolean);
  return missing.length && state.admin ? `<p class="warn first">${missing.join(' sowie ')} sind noch nicht freigeschaltet. Dafür müssen die aktuellen <a href="https://github.com/crsOne72/laufrudel/blob/main/firestore.rules" target="_blank" rel="noopener">Firestore-Regeln</a> einmal in der Firebase-Konsole veröffentlicht werden.</p>` : '';
};

// Speichert einen Lauf. Kennen die Regeln in Firebase den Titel noch nicht, dann ohne ihn (Ergebnis false).
async function saveRun(run) {
  try { await state.store.saveRun(run); return true; } catch (e) {
    if (e.code !== 'permission-denied' || !run.title) throw e;
    await state.store.saveRun({ ...run, title: undefined });
    return false;
  }
}
const NO_TITLE = 'Gespeichert, aber ohne Titel: Dafür müssen erst die neuen Firestore-Regeln veröffentlicht werden.';

function weekHero() {
  const w = weekSummary(state.weekRuns.filter(isMine)), planned = myWeeks().find(x => x.key === w.key)?.planned;
  // Mit Trainingsplan zählt das Wochenziel, sonst der Vergleich mit den letzten vier Wochen
  const goal = planned || w.avg, share = goal ? w.km / goal : 0;
  return `<section class="hero week">${helpLink()}<div>
    <div class="weekline"><h1 class="eyebrow"><i class="slash"></i>Deine Woche</h1><span class="date">${weekRange(w.key)}</span></div>
    <div class="distance">${n1(w.km)}<span>km</span></div>
    <div class="summary"><div><b>${w.runs}</b><small>${w.runs === 1 ? 'Lauf' : 'Läufe'}</small></div><div><b>${w.duration ? clock(w.duration) : '—'}</b><small>Laufzeit</small></div><div><b>${w.pace ? paceClock(w.pace) + ' /km' : '—'}</b><small>Ø Pace</small></div></div>
    ${goal ? `<div class="goal"><div class="between"><span>${planned ? 'Dein Wochenplan' : 'Dein 4-Wochen-Schnitt'}: ${n1(goal)} km</span><b>${Math.floor(share * 100)} %</b></div>${meter(share)}</div>` : ''}
  </div></section>`;
}

function roster() {
  const week = monday(today()), sums = Object.fromEntries(Object.keys(state.profiles).map(uid => [uid, 0]));
  for (const r of state.weekRuns) if (monday(r.date) === week && r.owner in sums) sums[r.owner] += r.km; // ohne Läufe von Entfernten
  return `<ul class="panel roster">${Object.entries(sums).sort((a, b) => b[1] - a[1] || nameOf(a[0]).localeCompare(nameOf(b[0]), 'de'))
    .map(([uid, sum]) => `<li class="between"><div class="person">${avatar(uid)}${who(uid)}</div><b>${n1(sum)} km</b></li>`).join('')}</ul>`;
}

const rosterBox = () => `<div class="sectionhead"><h2>${icon('people')}Dein Rudel</h2><small>Diese Woche</small></div>${dateOf(today()).getDay() === 1 ? '' : wolfPanel()}${roster()}
        <button class="secondary wide recapopen" data-recap>${icon('image')}Wochenrückblick teilen</button>`;
function bindRoster() {
  app.querySelectorAll('[data-recap]').forEach(b => b.onclick = () => guarded(recapDialog));
  app.querySelectorAll('[data-wolf]').forEach(b => b.onclick = () => wolfDialog(state.wolf ? add(monday(today()), -7) : monday(today())));
}

// Jemand ist dazugekommen oder heißt anders. Nur die Rudel-Liste neu zeichnen, damit Eingaben und Dialoge bleiben
function profilesChanged(profiles) {
  const uids = Object.keys(profiles), fresh = uids.filter(uid => !state.profiles[uid]);
  Object.assign(state, { profiles, challenges: withPack(state.challenges, uids) });
  state.wolf = lastWolf(); // zu zweit gibt es den Titel zum ersten Mal
  if ($('.col-roster')) { $('.col-roster').innerHTML = rosterBox(); bindRoster(); }
  if (fresh.length) notice(`${new Intl.ListFormat('de').format(fresh.map(nameOf))} ${fresh.length > 1 ? 'sind' : 'ist'} jetzt im Rudel.`);
}

function viewFeed() {
  const owners = [...new Set(state.runs.map(r => r.owner))].filter(uid => uid !== state.user.uid).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de'));
  if (feed.owner !== 'all' && feed.owner !== state.user.uid && !owners.includes(feed.owner)) feed.owner = 'all';
  const runs = state.runs.filter(r => feed.owner === 'all' || r.owner === feed.owner);
  const open = state.challenges.filter(c => challengePhase(c).phase !== 'over').sort(byStart);
  // Neben den eigenen immer auch eine zum Einsteigen, sonst bleiben neue Challenges unbemerkt
  const joined = open.filter(isIn), others = open.filter(c => !isIn(c)), shown = [...joined.slice(0, 2), ...others.slice(0, joined.length ? 1 : 2)];
  const option = (value, label) => `<option value="${esc(value)}"${feed.owner === value ? ' selected' : ''}>${esc(label)}</option>`;
  app.innerHTML = `${wrongBuild()}${rulesHint()}${requestBox()}${trialHint()}${guideHint() || installHint()}${weekHero()}${upNext()}${garminReminder()}${trackHint()}
    <section id="meetups"></section>
    <div class="columns">
      <section class="col-challenges"><div class="sectionhead"><h2>${icon('trophy')}Challenges</h2><a class="more" href="#challenges">Alle ansehen</a></div>
        ${shown.length ? `<div class="chlist">${shown.map(challengeCard).join('')}</div>` : '<p class="panel empty">Gerade läuft keine Challenge.</p>'}</section>
      <section class="col-feed"><div class="sectionhead"><h2>${icon('pulse')}Rudel-Feed</h2><div class="actions">
          ${garmin.settings()?.key ? `<button class="secondary sync" id="garminSync" aria-label="Von Garmin abrufen" title="Von Garmin abrufen">${icon('sync')}<span>Garmin abrufen</span></button>` : ''}
          <label class="filter">${icon('filter')}<select id="filter" aria-label="Läufe filtern">${option('all', 'Alle Läufe')}${option(state.user.uid, 'Meine Läufe')}${owners.map(uid => option(uid, nameOf(uid))).join('')}</select>${icon('down')}</label></div></div>
        ${runs.length ? `<ul class="feed">${runs.slice(0, feed.limit).map(runCard).join('')}</ul>`
          : `<p class="panel empty">${state.runs.length ? 'Keine Läufe in dieser Auswahl.' : 'Noch keine Läufe. Trag deinen ersten Lauf ein, von Hand, per Screenshot aus deiner Lauf-App oder als Datei.'}</p>`}
        ${runs.length > feed.limit ? '<button class="secondary wide" id="moreRuns">Weitere Läufe anzeigen</button>' : ''}</section>
      <section class="col-roster">${rosterBox()}</section>
    </div>`;
  if ($('#garminSync')) $('#garminSync').onclick = () => guarded(() => syncGarmin());
  if ($('#trackSync')) $('#trackSync').onclick = () => guarded(() => syncGarmin(missingRange()));
  bindTrial(); bindRequests(); bindInstall(); bindGuideHint();
  $('#filter').onchange = e => { Object.assign(feed, { owner: e.target.value, limit: PAGE }); render(); $('#filter').focus(); };
  if ($('#moreRuns')) $('#moreRuns').onclick = () => {
    const first = feed.limit; feed.limit += PAGE * 2; render();
    // Fokus auf den ersten neuen Lauf, damit man mit der Tastatur dort weiterliest
    const next = app.querySelectorAll('.run')[first]; if (next) { next.tabIndex = -1; next.focus({ preventScroll: true }); }
  };
  app.querySelectorAll('[data-edit-run]').forEach(b => b.onclick = () => { const r = state.runs.find(x => x.id === b.dataset.editRun && isMine(x)); if (r) editDialog(r); });
  bindRoster(); drawMeetups(); bindChallenges(); bindRaces(); bindReactions(runs.slice(0, feed.limit));
}

async function deleteRun(r) {
  const what = `${fmtDate(r.date)} · ${km(r.km)} km`;
  const again = r.source !== 'manuell' ? `\nEin späterer ${r.source === 'Garmin' ? 'Garmin-Abruf' : 'Import'} desselben Zeitraums würde ihn wieder anlegen.` : '';
  if (!confirm(`Lauf vom ${what} löschen?${again}`)) return;
  await state.store.deleteRun(r.id); closeModal(); notice('Lauf gelöscht.'); await reload();
}

// Eigenen Lauf korrigieren (z. B. falsch erkannte Distanz beim Import oder Tippfehler)
function editDialog(r) {
  openModal('Lauf bearbeiten', `<form id="editForm" class="form">
    <p class="muted">Quelle: ${esc(r.source)}${r.source !== 'manuell' ? ' – Herkunft und Startzeit bleiben für die Dublettenprüfung erhalten.' : ''}</p>
    <label>Titel<input name="title" maxlength="80" value="${esc(r.title ?? '')}" placeholder="${esc(runTitle({ ...r, title: '' }))}" autocomplete="off"></label>
    <label>Datum<input type="date" name="date" value="${esc(r.date)}" required></label>
    <label>Distanz (km)<input name="km" inputmode="decimal" value="${esc(String(r.km).replace('.', ','))}" required></label>
    <label>Dauer<input name="duration" inputmode="numeric" value="${r.duration ? shortClock(r.duration) : ''}" placeholder="52:30 oder 1:52:30"></label>
    <label>Ø Puls<input name="hr" inputmode="numeric" value="${esc(r.hr ?? '')}" placeholder="optional"></label>
    <label>Höhenmeter<input name="up" inputmode="numeric" value="${esc(r.up ?? '')}" placeholder="optional"></label>
    <label>Notiz<input name="note" maxlength="500" value="${esc(r.note ?? '')}" placeholder="optional"></label>
    ${r.track ? `<div class="trackrow"><span class="small">${SHOW_TRACKS ? 'Das Rudel sieht die Strecke ohne Start und Ziel.' : 'Die Strecke ist ohne Start und Ziel gespeichert, wird aber zurzeit nicht angezeigt.'}</span><button type="button" class="link" id="trackRemove">Strecke entfernen</button></div>` : ''}
    <div class="actions"><button class="primary">Speichern</button><button type="button" class="danger" id="editDelete">Lauf löschen</button></div></form>`);
  bindDuration($('#editForm').duration);
  $('#editDelete').onclick = () => guarded(() => deleteRun(r));
  if ($('#trackRemove')) $('#trackRemove').onclick = () => guarded(async () => {
    if (!confirm('Strecke von diesem Lauf entfernen? Der Lauf selbst bleibt erhalten.')) return;
    await saveRun(cleanRun({ ...r, track: '' })); closeModal(); notice('Strecke entfernt.'); await reload();
  });
  $('#editForm').onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = new FormData(e.target), num = k => String(f.get(k)).trim().replace(',', '.');
      const changed = editRun(r, { title: f.get('title'), date: f.get('date'), km: num('km'), duration: typedSeconds(f.get('duration')), hr: num('hr'), up: num('up'), note: String(f.get('note')).trim() });
      if (!changed) { closeModal(); notice('Keine Änderung.'); return; }
      const full = await saveRun(changed); closeModal(); notice(full ? 'Lauf aktualisiert.' : NO_TITLE, !full); await reload();
    });
  };
}

// Setzt die Doppelpunkte beim Tippen, weil die Zifferntastatur am Handy keine hat
function bindDuration(input) {
  let own = false; // wer selbst Doppelpunkte setzt oder einfügt, behält seine Schreibweise
  input.addEventListener('input', e => {
    if (!input.value) own = false;
    else if (!own && (e.data === ':' || (e.inputType === 'insertFromPaste' && input.value.includes(':')))) {
      own = true;
      if (e.data === ':') input.value = input.value.replace(/\D/g, '') + ':';
    }
    if (!own && input.selectionStart === input.value.length) input.value = typedDuration(input.value);
  });
}

// Handys kennen Endungen wie .fit oft nicht und würden die Dateien ausgrauen
const touch = matchMedia('(pointer: coarse)').matches;
const ACTIVITY_FILES = touch ? '' : ' accept=".fit,.tcx,.gpx,.csv,.zip"';

// shot: { file, text } aus einem Screenshot oder von „Teilen“, füllt das Formular vor
function manualDialog(shot) {
  openModal('Lauf eintragen', `<div class="importers">
      <label class="button secondary" tabindex="0">${icon('image')}Screenshot<input type="file" id="shot" accept="image/*" hidden></label>
      <label class="button secondary" tabindex="0">${icon('file')}Datei<input type="file" id="file"${ACTIVITY_FILES} hidden></label>
      ${garmin.settings()?.key ? `<button class="secondary" id="dialogSync">${icon('sync')}Garmin</button>` : ''}</div>
    <div id="shotState" role="status"></div>
    <form id="runForm" class="form">
    <div class="pair"><label>Distanz (km)<input name="km" inputmode="decimal" placeholder="10,5" autocomplete="off" enterkeyhint="next" required></label>
      <label>Dauer<input name="duration" inputmode="numeric" placeholder="52:30" autocomplete="off" enterkeyhint="done"></label></div>
    <output class="small" id="livePace">Dauer ohne Doppelpunkt tippen, z. B. 5230.</output>
    <fieldset><legend>Wann?</legend><div class="when"><button type="button" class="secondary" data-day="${today()}">Heute</button><button type="button" class="secondary" data-day="${add(today(), -1)}">Gestern</button>
      <input type="date" name="date" value="${today()}" max="${today()}" aria-label="Datum" required></div></fieldset>
    <label>Titel<input name="title" maxlength="80" placeholder="optional, z. B. Morgenrunde am See" autocomplete="off"></label>
    <label>Notiz<input name="note" maxlength="500" placeholder="optional" autocomplete="off"></label>
    <button class="primary">Lauf speichern</button></form>
    <div class="dialogfoot"><button class="link" id="appHelp">So kommst du an Läufe aus deiner Lauf-App</button></div>`);
  const form = $('#runForm'), box = $('#shotState');
  let sharedSport = null; // Sportart aus geteiltem Text, gilt wie der Link auch für den danach gewählten Screenshot
  let doubt = ''; // Grund, warum es kein Lauf sein könnte (Radfahrt)
  let hash = null, link = null, job = 0; // link: Garmin-Kennung aus geteiltem Text, gilt auch für den danach gewählten Screenshot
  const pick = (input, fn) => {
    input.onchange = () => { const chosen = input.files[0]; input.value = ''; if (chosen) fn(chosen); };
    input.parentElement.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
  };
  const update = () => {
    form.querySelectorAll('[data-day]').forEach(b => b.setAttribute('aria-pressed', b.dataset.day === form.date.value));
    const dist = Number(form.km.value.trim().replace(',', '.')), out = $('#livePace');
    let secs = null; try { secs = typedSeconds(form.duration.value); } catch { /* noch nicht fertig getippt */ }
    if (!(dist > 0) || !secs) { out.textContent = 'Dauer ohne Doppelpunkt tippen, z. B. 5230.'; out.classList.remove('odd'); return; }
    const pace = secs / dist, odd = pace < 150 || pace > 900;
    out.textContent = `Pace ${paceClock(pace)} /km${odd ? '. Stimmen Distanz und Dauer?' : ''}`;
    out.classList.toggle('odd', odd);
  };
  const recognize = async ({ file, text }) => {
    const mine = ++job, current = () => mine === job && box.isConnected;
    link = garminLink(text) || link; doubt = '';
    hash = link;
    try {
      const known = link && (await state.store.runsByHash([link])).find(isMine);
      if (known) {
        box.innerHTML = `<div class="shot"><p><b>Diesen Lauf hast du schon.</b> ${fmtDate(known.date)}, ${km(known.km)} km.</p></div>`;
        return;
      }
      let found = text ? runFromText(text) : null;
      if (file) {
        const url = URL.createObjectURL(file);
        box.innerHTML = `<div class="shot"><img src="${url}" alt="Dein Screenshot"><p id="shotText">Lese den Screenshot …</p></div>`;
        box.querySelector('img').onload = box.querySelector('img').onerror = () => URL.revokeObjectURL(url);
        const [seen, mark] = await Promise.all([
          readScreenshot(file, message => { if (current()) $('#shotText').textContent = message; }), file.arrayBuffer().then(sha256)
        ]);
        if (!current()) return;
        hash = link || mark; // mit Garmin-Kennung erkennt ein späterer Abruf den Lauf wieder
        // Text der Lauf-App ist verlässlicher als das Bild, das Bild ergänzt, was darin fehlt
        found = { km: found?.km ?? seen.km, duration: found?.duration ?? seen.duration, date: found?.date ?? seen.date, sport: found?.sport || seen.sport, speed: found?.speed || seen.speed };
      } else box.innerHTML = '<div class="shot"><p id="shotText"></p></div>';
      const out = $('#shotText');
      if (text) sharedSport = found.sport;
      found.sport ||= sharedSport;
      doubt = found.sport ? `Hier steht „${found.sport}“.` : found.speed ? `Hier stehen ${km(found.speed)} km/h, das ist für einen Lauf sehr schnell.` : '';
      if (doubt) box.insertAdjacentHTML('beforeend', `<p class="warn"><b>War das wirklich ein Lauf?</b> ${esc(doubt)} Laufrudel zählt nur Läufe.</p>`);
      if (!found.km && !found.duration) {
        out.innerHTML = `<b>Keine Laufwerte gefunden.</b> ${link && !file ? 'Der Link von Garmin verrät keine Werte. Mach in Garmin Connect einen Screenshot vom Lauf und wähl ihn oben aus.' : /https?:\/\//.test(text) && !file ? 'Der Link allein verrät der App keine Werte. Mach einen Screenshot vom Lauf und wähl ihn oben aus.' : file ? 'Am besten klappt die Seite deiner Lauf-App, auf der Distanz und Zeit zusammen stehen.' : 'Teile am besten einen Screenshot, auf dem Distanz und Zeit stehen.'} Oder trag den Lauf hier von Hand ein.`;
        return;
      }
      // Auch Fehlendes zurücksetzen, sonst blieben Werte vom vorigen Screenshot stehen
      form.km.value = found.km ? String(found.km).replace('.', ',') : '';
      form.duration.value = found.duration ? shortClock(found.duration) : '';
      form.date.value = found.date || today();
      update();
      const open = [!found.km && 'die Distanz', !found.duration && 'die Dauer'].filter(Boolean);
      out.innerHTML = `<b>${open.length ? `Fast fertig, ${open[0]} fehlt noch.` : 'Erkannt. Passt alles?'}</b> ${found.date ? `Datum: ${fmtDate(found.date, { weekday: 'long', day: 'numeric', month: 'long' })}.` : 'Ein Datum war nicht zu sehen, deshalb steht unten heute.'}`;
      if (open.length) form[found.km ? 'duration' : 'km'].focus();
    } catch (e) {
      console.error(e);
      if (current()) box.innerHTML = `<p class="warn">${esc(e.message || String(e))}</p>`;
    }
  };
  bindDuration(form.duration);
  form.addEventListener('input', update);
  form.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { form.date.value = b.dataset.day; update(); });
  pick($('#shot'), file => recognize({ file }));
  pick($('#file'), file => guarded(() => importDialog(file)));
  if ($('#dialogSync')) $('#dialogSync').onclick = () => { closeModal(); guarded(() => syncGarmin()); };
  $('#appHelp').onclick = appHelpDialog;
  update();
  form.onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = new FormData(form), button = form.querySelector('.primary');
      const run = cleanRun({ title: f.get('title'), date: f.get('date'), km: String(f.get('km')).trim().replace(',', '.'), duration: typedSeconds(f.get('duration')), note: String(f.get('note')).trim(), hash, source: 'manuell' });
      if (doubt && !confirm(`${doubt} Trotzdem als Lauf eintragen?`)) return;
      button.disabled = true;
      try {
        const known = [...await state.store.runsBetween(run.date, run.date), ...(hash ? await state.store.runsByHash([hash]) : [])].filter(isMine);
        const twin = likelyTwin(run, known);
        if (twin && !confirm(`Am ${fmtDate(twin.date)} hast du schon einen Lauf mit ${km(twin.km)} km. Trotzdem eintragen?`)) return;
        const full = await saveRun(run); closeModal(); notice(full ? 'Lauf gespeichert.' : NO_TITLE, !full); await reload();
      } finally { button.disabled = false; }
    });
  };
  if (shot) recognize(shot); else form.km.focus();
}

// ---------- Läufe aus anderen Lauf-Apps ----------
// Exportwege nach den Hilfeseiten der Anbieter, Stand Dezember 2026
function appHelpDialog() {
  openModal('Läufe aus deiner Lauf-App', `
    <h3>Per Screenshot, klappt mit jeder App</h3>
    <ol class="steps"><li>Öffne den Lauf in deiner App, sodass Distanz und Zeit zu sehen sind, und mach einen Screenshot.</li>
      <li>${canInstallShare() ? 'Tipp auf „Teilen“ und wähl Laufrudel. Das klappt, sobald du Laufrudel als App installiert hast. Sonst tipp hier' : 'Tipp hier'} auf „Lauf eintragen“ und dann auf „Screenshot“.</li>
      <li>Werte prüfen, speichern, fertig.</li></ol>
    <p class="small">Dein Handy liest das Bild selbst. Es wird weder hochgeladen noch gespeichert.</p>
    <h3>${SHOW_TRACKS ? 'Als Datei, dann ist die Strecke dabei' : 'Als Datei'}</h3>
    <details class="helper"><summary>Strava</summary><p>Geht nur auf der Webseite, nicht in der App. Auf strava.com anmelden, den Lauf öffnen, auf die drei Punkte tippen und „GPX exportieren“ wählen.</p></details>
    <details class="helper"><summary>Garmin Connect</summary><p>Auf connect.garmin.com unter „Aktivitäten“ den Lauf öffnen, oben rechts auf das Zahnrad klicken und den Datei-Export wählen. Die ZIP-Datei kannst du hier direkt auswählen.</p></details>
    <details class="helper"><summary>Polar Flow</summary><p>Auf flow.polar.com im Tagebuch die Einheit öffnen, oben rechts auf „Exportieren“ und dann FIT, TCX oder GPX wählen.</p></details>
    <details class="helper"><summary>Komoot</summary><p>In der App oder auf komoot.com in deinem Profil den aufgezeichneten Lauf öffnen und die GPX-Datei herunterladen. Die Region, in der er beginnt, muss bei dir freigeschaltet sein.</p></details>
    <details class="helper"><summary>adidas Running, Nike Run Club, Samsung Health, Apple Fitness</summary><p>Hier gibt es keinen verlässlichen Export für einzelne Läufe. Nimm einen Screenshot.</p></details>
    <p>Danach hier auf „Lauf eintragen“ und „Datei“ gehen. FIT, TCX, GPX, CSV und ZIP funktionieren.</p>
    <div class="actions"><button class="primary" id="helpBack">Lauf eintragen</button></div>`);
  $('#helpBack').onclick = () => manualDialog();
}

// Hinweis, wenn der Garmin-Schlüssel bald abläuft (Garmin erlaubt höchstens ein Jahr)
function garminReminder() {
  const d = garmin.daysLeft();
  if (d == null || d > 14) return '';
  return `<p class="warn">${d < 0 ? 'Dein Garmin-Schlüssel ist abgelaufen.' : `Dein Garmin-Schlüssel läuft in ${d} Tag(en) ab.`}
    Leg in <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener">Garmin Connect</a> einen neuen an und trag ihn unter <a href="#konto">Konto</a> ein.</p>`;
}

// Eigene Garmin-Läufe im Feed, die noch keine Strecke haben, und der passende Abrufzeitraum
const missingTracks = () => SHOW_TRACKS && garmin.settings()?.key && !localStorage.getItem(NO_TRACKS) ? withoutTrack(state.runs.filter(isMine)) : [];
function missingRange() {
  const dates = missingTracks().map(r => r.date).sort();
  return { from: add(dates[0], -1), to: add(dates.at(-1), 1) > today() ? today() : add(dates.at(-1), 1) };
}
function trackHint() {
  const n = missingTracks().length;
  return n ? `<div class="panel hint"><span><b>${n === 1 ? 'Einem deiner Läufe fehlt' : `${n} deiner Läufe fehlt`} noch die Strecke</b>
    <small>Sie erscheint danach direkt auf der Laufkarte im Rudel-Feed.</small></span><button class="secondary" id="trackSync">Strecken nachholen</button></div>` : '';
}

const HELPER_FILE = 'garmin-helfer-2.py'; // mit Version im Namen, damit nicht versehentlich der alte startet
const helperSteps = `<ol><li>Das Fenster mit dem alten Helfer schließen (Strg+C), falls noch eins offen ist.</li>
  <li><a href="./tools/garmin-helfer.py" download="${HELPER_FILE}">${HELPER_FILE}</a> herunterladen (einmalig).</li>
  <li>Im Ordner der Datei ein Terminal öffnen, <code>python ${HELPER_FILE}</code> starten und das Fenster offen lassen.</li></ol>`;

async function syncGarmin(range = garmin.defaultRange()) {
  notice('Frage Garmin ab …');
  const runs = await garmin.fetchRuns(range.from, range.to);
  if (!runs.length) { garmin.markSynced(range.to); notice(`Keine Läufe bei Garmin zwischen ${fmtDate(range.from)} und ${fmtDate(range.to)}.`); return; }
  // Abrufstand erst nach erfolgreichem Speichern weitersetzen
  await previewImport(runs, [], 'Garmin-Abruf prüfen', () => garmin.markSynced(range.to));
}

async function importDialog(file) {
  if (!file) return;
  const { runs, skipped } = await readFile(file);
  if (!runs.length) throw Error('In der Datei wurde kein Lauf gefunden.');
  await previewImport(runs, skipped, 'Import prüfen');
}

async function previewImport(runs, skipped, title, onDone = () => {}) {
  const dates = runs.map(r => r.date).sort();
  // ±1 Tag: dieselbe Aufzeichnung kann je nach Zeitzone des Browsers auf einem Nachbartag liegen
  // Korrigierte Läufe können auf einem anderen Datum liegen: zusätzlich über die Kennung
  // (Dateihash/Garmin-ID) und die eigenen Läufe im Feed abgleichen.
  const hashes = runs.map(r => r.hash).filter(Boolean);
  const [between, byHash] = await Promise.all([
    state.store.runsBetween(add(dates[0], -1), add(dates.at(-1), 1)),
    hashes.length ? state.store.runsByHash(hashes) : []
  ]);
  const mine = [...between, ...byHash, ...state.runs].filter(isMine);
  const fresh = runs.filter(r => !knownRun(r, mine));
  const dupes = runs.length - fresh.length;
  // Vorhandene Läufe ohne Strecke, für die diese Quelle eine liefern kann (nur anbieten, wenn man sie auch sieht)
  const canTrack = r => !!r.track || (r.source === 'Garmin' && r.gps !== false);
  const missing = !SHOW_TRACKS ? [] : runs.filter(r => !fresh.includes(r) && canTrack(r))
    .map(r => ({ from: r, run: knownRun(r, mine) })).filter(x => x.run && x.run.track == null);
  // Läufe ohne GPS (Laufband) einmal abhaken, damit sie nicht immer wieder als fehlend gelten
  const indoor = runs.filter(r => !fresh.includes(r) && r.gps === false).map(r => knownRun(r, mine)).filter(m => m && m.track == null);
  if (indoor.length) {
    const marks = await trackSource(false, 0, () => {});
    for (const m of indoor) await marks.save(m, '');
    await reload();
  }
  const possible = missing.length > 0 || fresh.some(canTrack);
  const outdated = possible && runs.some(r => r.source === 'Garmin') && await garmin.helperOutdated();
  const offer = possible && !outdated;
  openModal(title, `
    <p>${runs.length} Lauf/Läufe erkannt${dupes ? `, davon ${dupes} schon vorhanden` : ''}${skipped.length ? `. ${skipped.length} Zeile(n) übersprungen (kein Lauf oder unvollständig)` : ''}.</p>
    ${fresh.length ? `<ul class="preview">${fresh.slice(0, 50).map(r => `<li>${fmtDate(r.date)} · ${km(r.km)} km · ${clock(r.duration)}${r.estimated ? ' (GPS-Schätzung)' : ''}</li>`).join('')}</ul>
    ${fresh.length > 50 ? `<p class="muted">… und ${fresh.length - 50} weitere</p>` : ''}` : `<p>${missing.length ? 'Keine neuen Läufe.' : 'Nichts Neues zu übernehmen.'}</p>`}
    ${outdated && SHOW_TRACKS ? `<div class="warn helpersteps"><b>Für die Strecken fehlt der neue Garmin-Helfer</b><p>Auf deinem Rechner läuft noch der alte, der keine Strecken laden kann.</p>${helperSteps}<p>Danach den Abruf noch einmal starten.</p></div>` : ''}
    ${offer ? `<label class="check"><input type="checkbox" id="withTracks"${localStorage.getItem(NO_TRACKS) ? '' : ' checked'}><span><b>${missing.length ? `Strecken übernehmen, auch für ${missing.length} vorhandene${missing.length === 1 ? 'n Lauf' : ' Läufe'}` : 'Strecke übernehmen'}</b>
      <small>${SHOW_TRACKS ? 'Das Rudel sieht sie auf der Laufkarte.' : 'Sie wird gespeichert, aber zurzeit nicht angezeigt.'} Der Bereich um Start und Ziel (rund 300 bis 900 m) wird vorher abgeschnitten.</small></span></label>` : ''}
    ${fresh.length || (missing.length && !outdated) ? `<button class="primary" id="doImport">${fresh.length ? `${fresh.length} übernehmen` : 'Strecken ergänzen'}</button>` : ''}`);
  const btn = $('#doImport');
  if (!fresh.length) onDone();
  if (btn && !fresh.length && $('#withTracks')) { const box = $('#withTracks'), sync = () => { btn.disabled = !box.checked; }; box.onchange = sync; sync(); }
  if (btn) btn.onclick = () => guarded(async () => {
    btn.disabled = true;
    const box = $('#withTracks'), wanted = !!box?.checked;
    if (box) { box.disabled = true; wanted ? localStorage.removeItem(NO_TRACKS) : localStorage.setItem(NO_TRACKS, '1'); }
    const tracks = await trackSource(wanted, [...fresh, ...missing.map(x => x.from)].filter(canTrack).length, text => { btn.textContent = text; });
    for (const r of fresh) await tracks.save(r, r.gps === false ? '' : await tracks.of(r, canTrack(r)));
    if (fresh.length) onDone();
    let added = 0;
    if (wanted) for (const { from, run } of missing) {
      const track = await tracks.of(from, true);
      if (track != null && await tracks.save(run, track) && track) added++;
    }
    closeModal();
    const problem = SHOW_TRACKS && tracks.problem();
    if (problem) openModal('Strecken fehlen noch', `<p>${fresh.length ? `${fresh.length} Lauf/Läufe importiert. ` : ''}${added ? `${added} Strecke${added === 1 ? '' : 'n'} ergänzt. ` : ''}</p><p class="warn">${esc(problem)}</p>`);
    else notice([fresh.length && `${fresh.length} Lauf/Läufe importiert.`, added && `${added} Strecke${added === 1 ? '' : 'n'} ergänzt.`].filter(Boolean).join(' ') || 'Keine Strecke gefunden, die sich zeigen lässt.');
    await reload();
  });
}

const NO_TRACKS = 'laufrudel.ohneStrecken'; // merkt sich in diesem Browser, wenn jemand keine Strecken teilen will

// Liefert die Strecken beim Import: aus der Datei oder je Lauf einzeln von Garmin. Klappt das nicht,
// werden die Läufe trotzdem gespeichert, und problem() erklärt, was für die Strecken fehlt.
async function trackSource(wanted, total, progress) {
  let load = null, problem = '', failed = 0, reason = '', n = 0, blocked = false;
  const stop = text => { problem = text; load = null; };
  const old = 'Für die Strecken bitte den Garmin-Helfer unter Konto neu herunterladen, den alten beenden und den neuen starten.';
  return {
    async of(r, possible) {
      if (!wanted || !possible || blocked) return null;
      if (r.track != null) return r.track;
      if (problem) return null;
      progress(`Hole Strecke ${++n} von ${total} …`);
      try {
        load ??= await garmin.trackLoader();
        if (!load) { stop(old); return null; }
        return await load(r.hash);
      } catch (e) {
        console.error(e); failed++; reason = e.message || String(e);
        if (e.status === 429) stop('Garmin bremst gerade. Die übrigen Strecken kannst du später unter Konto nachholen.');
        return null;
      }
    },
    // true, wenn der Lauf mit Strecke gespeichert wurde
    async save(r, track) {
      const run = cleanRun({ ...r, track });
      if (run.track == null) { await saveRun(run); return false; }
      try { await saveRun(run); return true; } catch (e) {
        if (e.code !== 'permission-denied') throw e;
        // Regeln in Firebase kennen das Feld noch nicht
        await saveRun({ ...run, track: undefined });
        blocked = true; problem = 'Strecken sind noch nicht freigeschaltet: Bitte die aktuellen Firestore-Regeln veröffentlichen.';
        return false;
      }
    },
    problem: () => problem || (failed ? `${failed} Strecke${failed === 1 ? '' : 'n'} konnte${failed === 1 ? '' : 'n'} nicht geladen werden. Grund: ${reason}` : '')
  };
}

// Rudel-Challenges stehen immer vorn
const byStart = (a, b) => !!b.pack - !!a.pack || a.from.localeCompare(b.from) || a.title.localeCompare(b.title, 'de');
const isIn = c => c.participants.includes(state.user.uid);

// Abzeichen: Zahl und Farbe ergeben sich aus Art und Ziel der Challenge
function badge(c) {
  const hm = c.kind === 'months' && c.minKm >= 21 && c.minKm <= 21.2;
  const text = hm ? '21,1' : c.target >= 1000 ? n1(c.target / 1000) + 'k' : km(Math.round(c.target));
  const unit = hm ? 'HM' : { distance: 'KM', count: 'LÄUFE', months: 'MONATE' }[c.kind];
  return `<svg class="badge k-${c.kind}" viewBox="0 0 72 76" aria-hidden="true">
    <path class="shield" d="M36 1 66 13 68 45 56 63 36 75 16 63 4 45 6 13Z"/>
    <path class="edge" d="M36 5 62 16 64 44 53 60 36 70 19 60 8 44 10 16ZM18 22H54M25 57H47"/>
    <path class="star" d="M36 10l2 4 5 1-4 3 1 4-4-2-4 2 1-4-4-3 5-1ZM31 61h10l-5 5Z"/>
    <text class="num" transform="rotate(-8,36,37)" x="35" y="45" font-size="${text.length > 3 ? 23 : 28}">${text}</text>
    <text class="unit" x="36" y="54.5">${unit}</text></svg>`;
}

function phaseText(c) {
  const { phase, days } = challengePhase(c), inDays = `${days} ${days === 1 ? 'Tag' : 'Tage'}`;
  return phase === 'over' ? 'Beendet' : phase === 'soon' ? `Startet in ${inDays}${days === 1 ? '' : 'n'}` : days ? `Noch ${inDays}` : 'Letzter Tag';
}

// Steht der eigene Plan noch bevor oder läuft er, sagt er für jede offene Challenge den Stand am Ende voraus
const activePlan = () => state.plan && state.plan.race >= today() ? state.plan : null;
const joinedOpen = () => state.challenges.filter(c => isIn(c) && challengePhase(c).phase !== 'over').sort(byStart);
const forecastOf = c => activePlan() && isIn(c) && challengePhase(c).phase !== 'over' ? planForecast(c, myWeeks(), state.challengeRuns, state.user.uid) : null;
function forecastText(c, f, plan) {
  if (f.now.done) return 'Geschafft! Alles Weitere ist Zugabe.';
  if (!f.sessions) return 'In deinem Plan steht noch keine Einheit, die dafür zählt.';
  const goal = `${km(f.value)} von ${km(c.target)} ${KINDS[c.kind].unit === 'Monate' ? 'Monaten' : KINDS[c.kind].unit === 'Läufe' ? 'Läufen' : 'km'}`;
  if (f.done) return `Mit deinem Plan schaffst du das, voraussichtlich ${goal}.`;
  // Endet der Plan vor der Challenge, sagt der Fehlbetrag noch nichts aus
  const rest = plan.race < c.to ? `Dein Plan endet schon am ${longDate(plan.race)}.`
    : c.kind === 'distance' ? `Es fehlen ${n1(f.missing)} km, also rund ${n1(Math.max(0.1, f.perWeek))} km mehr pro Woche.`
    : f.missing <= 1 ? `Es fehlt noch ein ${c.kind === 'count' ? 'Lauf' : 'Monat'}.` : `Es fehlen noch ${km(f.missing)} ${KINDS[c.kind].unit}.`;
  return `Mit deinem Plan kommst du auf ${goal}. ${rest}`;
}
// Balken mit heutigem Stand und blass dahinter dem Stand laut Plan
const forecastMeter = f => `<span class="meter ahead"><i style="width:${(f.share * 100).toFixed(1)}%"></i><i style="width:${(f.now.share * 100).toFixed(1)}%"></i></span>`;

function challengeCard(c) {
  const unit = KINDS[c.kind].unit, me = state.user.uid, joined = isIn(c);
  // Eigener Stand auch ohne Teilnahme, damit man sieht, wie weit man schon wäre
  const p = progress({ ...c, participants: [me] }, state.challengeRuns)[0];
  const f = forecastOf(c), ahead = f && f.sessions && !p.done, over = challengePhase(c).phase === 'over';
  const team = c.participants.slice(0, 5), more = c.participants.length - team.length;
  return `<article class="panel challenge k-${c.kind}">
    ${badge(c)}
    <div class="ctitle">${c.pack ? '<i class="tag now">Rudel-Challenge</i>' : ''}<button data-open-ch="${esc(c.id)}">${esc(c.title)}</button><span class="small">${KINDS[c.kind].label}${c.minKm ? ` ab ${km(+c.minKm.toFixed(1))} km` : ''}</span><span class="by">${c.pack ? 'Ausgerufen' : 'Angelegt'} ${byOwner(c)}</span></div>
    <div class="between cprogress"><span><strong>${km(p.value)}</strong> / ${km(c.target)} ${unit}</span><b>${p.done && joined ? '✓ Geschafft' : Math.floor(p.share * 100) + ' %'}</b></div>
    ${ahead ? forecastMeter(f) : meter(p.share)}
    ${ahead ? `<p class="small forecast">${icon('calendar')}<span>Mit deinem Plan: <b>${km(f.value)} ${f.value === 1 ? { count: 'Lauf', months: 'Monat' }[c.kind] || unit : unit}</b>${f.done ? ' ✓' : ''}</span></p>` : ''}
    <div class="between chfoot"><span class="stack" role="img" aria-label="${c.participants.length} dabei">${team.map(avatar).join('')}${more > 0 ? `<small>+${more}</small>` : ''}</span>
      <span class="small">${phaseText(c)}</span>
      ${over ? '' : !joined ? `<button class="primary" data-join-ch="${esc(c.id)}">Bin dabei</button>` : c.pack ? '' : '<span class="tag now">Du bist dabei</span>'}</div></article>`;
}

function bindChallenges() {
  const byId = id => state.challenges.find(c => c.id === id);
  app.querySelectorAll('[data-open-ch]').forEach(b => b.onclick = () => challengeDetails(byId(b.dataset.openCh)));
  app.querySelectorAll('[data-join-ch]').forEach(b => b.onclick = () => participate(byId(b.dataset.joinCh), true, b));
}
const participate = (c, on, button) => guarded(async () => {
  const inDialog = modal.open;
  button.disabled = true;
  try { await state.store.setParticipation(c.id, on); } catch (e) {
    await reload();
    if (!state.challenges.some(x => x.id === c.id)) { closeModal(); throw Error('Diese Challenge wurde inzwischen gelöscht.'); }
    throw e;
  } finally { button.disabled = false; }
  notice(on ? 'Du bist dabei!' : 'Du bist ausgestiegen.'); await reload();
  const now = state.challenges.find(x => x.id === c.id);
  if (inDialog && button.isConnected && modal.open && now) challengeDetails(now);
});

// Im Dialog einer Challenge: was der eigene Trainingsplan dazu beiträgt, oder ein passender neuer Plan
function challengeTraining(c) {
  if (state.planBlocked || !isIn(c) || challengePhase(c).phase === 'over') return '';
  const f = forecastOf(c), fits = planForChallenge(c);
  // Reicht ein Plan auf einen Zieltag nicht, gibt es einen, der sich nach der Challenge richtet
  const better = f && fits && !f.done && !f.now.done && !isChallengePlan(state.plan);
  if (!f && (!fits || progress({ ...c, participants: [state.user.uid] }, state.challengeRuns)[0].done)) return '';
  return `<h3>Dein Training dafür</h3><div class="k-${c.kind} chplan">${f ? `${forecastMeter(f)}<p>${forecastText(c, f, state.plan)}</p><div class="actions"><button class="secondary" id="chToPlan">${icon('calendar')}Zum Plan</button>${better ? ' <button class="primary" id="chPlan">Passenden Plan erstellen</button>' : ''}</div>`
    : `<p>Du hast noch keinen laufenden Trainingsplan. Mit einem Plan siehst du hier, ob du das Ziel erreichst.</p><button class="secondary" id="chPlan">${icon('calendar')}Trainingsplan dafür</button>`}
    <small>Das siehst nur du.</small></div>`;
}

function challengeDetails(c) {
  const unit = KINDS[c.kind].unit, joined = isIn(c), over = challengePhase(c).phase === 'over';
  const rows = progress(c, state.challengeRuns).map(p => `<li><div class="between"><div class="person">${avatar(p.uid)}<b>${esc(nameOf(p.uid))}${you(p.uid)}${p.done ? ' ✓' : ''}</b></div>
    <small>${km(p.value)} / ${km(c.target)} ${unit}</small></div>${meter(p.share)}</li>`).join('');
  openModal(c.title, `<div class="chhead">${badge(c)}<div><b>${km(c.target)} ${unit}${c.minKm ? ` ab ${km(c.minKm)} km` : ''}</b>
      <span class="small">${longDate(c.from)} – ${longDate(c.to)}<br>${phaseText(c)} · ${c.pack ? 'ausgerufen' : 'angelegt'} ${byOwner(c)}</span></div></div>
    ${c.pack ? '<p class="small">Rudel-Challenge: Alle sind automatisch dabei.</p>' : ''}
    ${c.description ? `<p>${esc(c.description)}</p>` : ''}
    ${over || c.pack ? '' : `<div class="choices goingrow">${joined ? '<b>Du bist dabei</b><button class="link" id="chLeave">Doch nicht dabei</button>' : '<button class="primary wide" id="chJoin">Bin dabei</button>'}</div>`}
    ${challengeTraining(c)}
    <h3>Fortschritt im Rudel</h3><ul class="progress k-${c.kind}">${rows || '<li class="muted">Noch niemand dabei.</li>'}</ul>
    ${isMine(c) || (c.pack && state.admin) ? '<div class="actions"><button class="danger" id="chDelete">Challenge löschen</button></div>' : ''}`);
  if ($('#chJoin')) $('#chJoin').onclick = e => participate(c, true, e.currentTarget);
  if ($('#chLeave')) $('#chLeave').onclick = e => participate(c, false, e.currentTarget);
  if ($('#chToPlan')) $('#chToPlan').onclick = () => { closeModal(); location.hash = 'plan'; };
  if ($('#chPlan')) $('#chPlan').onclick = () => planDialog({ ...planForChallenge(c), title: c.title, challenge: c });
  if ($('#chDelete')) $('#chDelete').onclick = () => guarded(async () => {
    if (!confirm('Diese Challenge für alle löschen?')) return;
    await state.store.deleteChallenge(c.id); closeModal(); notice('Challenge gelöscht.'); await reload();
  });
}

function viewChallenges() {
  const hasHm = state.challenges.some(c => c.kind === 'months' && c.minKm >= 21 && c.from === '2027-01-01');
  const all = [...state.challenges].sort(byStart), over = c => challengePhase(c).phase === 'over';
  const section = (title, list) => list.length ? `<h2 class="space">${title}</h2><div class="grid2">${list.map(challengeCard).join('')}</div>` : '';
  app.innerHTML = `${banner('Challenges', 'Gemeinsame Ziele im Rudel. Jeder kann eigene anlegen.',
      `<button class="primary" id="newCh">${icon('plus')}Neue Challenge</button>${hasHm ? '' : '<button class="ghost" id="hm">12-HM-Serie 2027 anlegen</button>'}`)}
    ${all.length ? section('Du bist dabei', all.filter(c => !over(c) && isIn(c))) + section('Zum Mitmachen', all.filter(c => !over(c) && !isIn(c))) + section('Beendet', all.filter(over).reverse())
      : '<p class="panel empty space">Noch keine Challenges.</p>'}`;
  if (!hasHm) $('#hm').onclick = () => guarded(async () => { const c = await state.store.saveChallenge(hmSeries(state.user.uid)); notice('12-HM-Serie angelegt.'); await reload(); openChallenge(c.id); });
  $('#newCh').onclick = challengeDialog;
  bindChallenges();
}

// Nach dem Anlegen gleich zeigen, damit der Trainingsplan dafür nur einen Tipp entfernt ist
const openChallenge = id => { const c = state.challenges.find(x => x.id === id); if (c) challengeDetails(c); };

function challengeDialog() {
  openModal('Neue Challenge', `<form id="chForm" class="form">
    <label>Name<input name="title" maxlength="80" required placeholder="z. B. 100 km im Januar"></label>
    <label>Art<select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v.label} (${v.unit})</option>`).join('')}</select></label>
    <label>Ziel<input name="target" inputmode="decimal" required placeholder="100"></label>
    <label>Zählt ab km (optional)<input name="minKm" inputmode="decimal" placeholder="0"></label>
    <label>Von<input type="date" name="from" value="${today()}" required></label>
    <label>Bis<input type="date" name="to" value="${add(today(), 30)}" required></label>
    <label>Beschreibung<textarea name="description" maxlength="500" rows="3"></textarea></label>
    ${state.admin && !state.leadsBlocked ? '<label class="check"><input type="checkbox" name="pack" value="1"><span><b>Als Rudel-Challenge ausrufen</b><small>Alle sind automatisch dabei, auch wer später dazukommt.</small></span></label>' : ''}
    <button class="primary">Anlegen</button></form>`);
  $('#chForm').onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = Object.fromEntries(new FormData(e.target));
      const c = cleanChallenge({ ...f, target: f.target.replace(',', '.'), minKm: (f.minKm || '0').replace(',', '.'), owner: state.user.uid, participants: [state.user.uid] });
      const saved = await state.store.saveChallenge(c); closeModal(); notice(c.pack ? 'Rudel-Challenge ausgerufen. Alle sind dabei!' : 'Challenge angelegt.'); await reload(); openChallenge(saved.id);
    });
  };
}

// ---------- Rudel-Wochenrückblick ----------
// Zum Wochenwechsel (Sonntag und Montag) steht der Rückblick oben in der Übersicht, sonst nur unter „Dein Rudel“
function recapHint() {
  const w = [0, 1].includes(dateOf(today()).getDay()) && packWeek(state.weekRuns, recapWeek());
  return w && w.runs ? `<button class="panel nexttraining" data-recap><span class="daymark recapmark">${icon('image')}</span>
    <span><small>Rudel-Wochenrückblick</small><b>${n1(w.km)} km gemeinsam</b></span><span class="more">Ansehen</span></button>` : '';
}

let recapImages; // Titelbild und Logo, erst beim ersten Rückblick geladen
const loadRecapImages = () => recapImages ||= (async () => {
  const scene = new Image(), url = p => new URL(p, document.baseURI).href;
  scene.src = url('./assets/ruhr.webp');
  const [svg] = await Promise.all([fetch(url('./assets/wolf.svg')).then(r => { if (!r.ok) throw Error('Das Logo ließ sich nicht laden.'); return r.text(); }), scene.decode(), ...RECAP_FONTS.map(f => document.fonts.load(f))]);
  const wolf = [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path')].map(p => ({ fill: p.getAttribute('fill'), path: new Path2D(p.getAttribute('d')) }));
  return { scene, wolf };
})().catch(e => { recapImages = null; throw e; });

// Frisch laden: Die App kann seit Tagen offen sein, und das Bild soll auch die neuesten Läufe der anderen zeigen
async function loadRecap() {
  const now = monday(today()), last = add(now, -7), { store } = state;
  const [profiles, challenges, meetups] = await Promise.all([store.profiles(), store.challenges(), state.meetupsBlocked ? [] : store.meetups(last)]);
  const running = withPack(challenges, Object.keys(profiles)).filter(c => c.from <= add(now, 6) && c.to >= last);
  const runs = await store.runsBetween(running.reduce((from, c) => c.from < from ? c.from : from, add(last, -7)), add(now, 6));
  return { now, last, profiles, challenges: running, runs, meetups };
}

// Fertige Texte für das Bild, höchstens zwei Challenges mit den besten fünf bzw. je drei
const ONE = { count: 'Lauf', months: 'Monat' }; // Einzahl zu KINDS
function recapContent({ now, profiles, challenges, runs, meetups }, week) {
  const w = packWeek(runs, week), l = w.longest, who = uid => profiles[uid]?.name || 'Unbekannt';
  const list = recapChallenges(challenges, runs, week).slice(0, 2), top = list.length > 1 ? 3 : 5;
  const uids = Object.keys(profiles), wolf = uids.length > 1 && wolfRanking(runs, meetups, week, uids)[0];
  const badge = uid => ({ name: who(uid), initials: initials(profiles[uid]?.name), tint: tint(uid) });
  return {
    eyebrow: week === now && dateOf(today()).getDay() ? 'Unsere Woche bisher' : 'Unsere Woche', date: weekRange(week), km: n1(w.km),
    stats: [[String(w.runs), w.runs === 1 ? 'Lauf' : 'Läufe'], [String(w.runners), w.runners === 1 ? 'Person' : 'Leute'], ...(w.duration ? [[clock(w.duration), 'Laufzeit']] : [])],
    wolf: wolf && { ...badge(wolf.uid), value: points(wolf.total), label: `${wolfForm(profiles[wolf.uid]).week}${week === now ? ' · Zwischenstand' : ''}` },
    longest: { ...badge(l.owner), value: `${n1(l.km)} km`, label: `Längster Lauf · ${fmtDate(l.date, { weekday: 'long' })}` },
    challenges: list.map(({ challenge: c, standing }) => ({
      title: c.title, kind: c.kind, detail: `Challenge-Stand · Ziel: ${km(c.target)} ${KINDS[c.kind].unit} · bis ${longDate(c.to)}`,
      rows: standing.slice(0, top).map(p => ({ name: who(p.uid), share: p.share, value: `${km(p.value)} ${p.value === 1 && ONE[c.kind] || KINDS[c.kind].unit}${p.done ? ' ✓' : ''}` })),
      more: standing.length > top ? `und ${standing.length - top} ${standing.length - top === 1 ? 'weitere Person' : 'weitere'} dabei` : ''
    }))
  };
}

async function recapDialog() {
  openModal('Rudel-Wochenrückblick', '<p class="muted" id="recap">Das Bild wird vorbereitet …</p>');
  const mark = $('#recap'), open = () => mark.isConnected && modal.open;
  let data;
  try { [data] = await Promise.all([loadRecap(), loadRecapImages()]); } catch (e) { if (open()) closeModal(); throw e; }
  if (!open()) return;
  const has = week => packWeek(data.runs, week).runs > 0, usual = recapWeek(), other = usual === data.now ? data.last : data.now;
  await showRecap(data, !has(usual) && has(other) ? other : usual);
}

let recapUrl; // Adresse des gezeigten Bildes, das vorige wird beim nächsten freigegeben
async function showRecap(data, week) {
  const choice = (key, label) => `<button class="secondary" data-week="${key}" aria-pressed="${key === week}">${label}</button>`;
  const filled = packWeek(data.runs, week).runs > 0;
  $('#body').innerHTML = `<div class="choices recapweeks" id="recap">${choice(data.last, 'Letzte Woche')}${choice(data.now, 'Diese Woche')}</div>
    ${filled ? '<div class="recapimage"><p class="empty">Das Bild wird gezeichnet …</p></div><div class="actions" id="recapActions"></div>' : '<p class="empty">In dieser Woche ist noch niemand gelaufen.</p>'}`;
  const mark = $('#recap');
  mark.querySelectorAll('[data-week]').forEach(b => b.onclick = () => guarded(async () => { await showRecap(data, b.dataset.week); $(`[data-week="${b.dataset.week}"]`)?.focus(); }));
  if (!filled) return;

  const content = recapContent(data, week), canvas = document.createElement('canvas');
  canvas.width = RECAP_WIDTH; canvas.height = recapHeight(content);
  drawRecap(canvas.getContext('2d'), content, await loadRecapImages());
  // Das fertige Bild muss vor dem Tippen bereitliegen: Teilen und Kopieren erlaubt der Browser nur direkt danach
  // (toDataURL statt toBlob und convertToBlob: Beide brauchen in Chrome beim Wochenwechsel manchmal fast 7 Sekunden)
  const blob = await (await fetch(canvas.toDataURL('image/png'))).blob();
  if (!mark.isConnected || !modal.open) return;
  const file = new File([blob], `Laufrudel Woche ${week}.png`, { type: 'image/png' }), url = URL.createObjectURL(blob);
  const image = new Image(canvas.width, canvas.height);
  image.src = url; image.alt = `${content.eyebrow}, ${content.date}: ${content.km} km gemeinsam.${[content.wolf, content.longest].filter(Boolean).map(x => ` ${x.label}: ${x.name}, ${x.value}.`).join('')}`
    + content.challenges.map(c => ` ${c.title}: ${c.rows.map(r => `${r.name} ${r.value}`).join(', ')}.`).join('');
  $('.recapimage').replaceChildren(image);
  URL.revokeObjectURL(recapUrl); recapUrl = url;
  const canShare = touch && !!navigator.canShare?.({ files: [file] }), canCopy = !canShare && !!navigator.clipboard?.write && 'ClipboardItem' in window;
  $('#recapActions').innerHTML = `${canShare ? `<button class="primary" id="recapShare">${icon('share')}Bild teilen</button>` : canCopy ? '<button class="primary" id="recapCopy">Bild kopieren</button>' : ''}
    <a class="button ${canShare || canCopy ? 'secondary' : 'primary'}" href="${url}" download="${esc(file.name)}">Bild speichern</a>`;
  if (canShare) $('#recapShare').onclick = () => guarded(async () => { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') throw e; } });
  if (canCopy) $('#recapCopy').onclick = () => guarded(async () => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); notice('Bild kopiert. Füg es in WhatsApp in eure Gruppe ein.'); });
}

// ---------- Wolf der Woche ----------
// Der Titel gehört ab Montag der Person mit den meisten Punkten der Vorwoche. Gespeichert wird nichts,
// deshalb zählen auch nachgetragene Läufe. Allein im Rudel gibt es keinen Titel.
const points = n => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;
function wolfStanding(week) {
  const uids = Object.keys(state.profiles);
  return uids.length > 1 ? wolfRanking(state.weekRuns, state.meetups, week, uids) : [];
}

function wolfPanel() {
  if (Object.keys(state.profiles).length < 2) return '';
  const w = state.wolf;
  return `<button class="panel nexttraining wolfpanel" data-wolf>${w ? avatar(w.uid) : `<span class="daymark recapmark">${icon('trophy')}</span>`}
    <span><small>${w ? wolfForm(state.profiles[w.uid]).week : 'Wolf der Woche'}</small><b>${w ? esc(nameOf(w.uid)) + you(w.uid) : 'Der Titel ist noch frei'}</b></span><span class="more">${w ? points(w.total) : 'Ansehen'}</span></button>`;
}

function wolfDialog(week) {
  const now = monday(today()), last = add(now, -7), rows = wolfStanding(week);
  const choice = (key, label) => `<button class="secondary" data-week="${key}" aria-pressed="${key === week}">${label}</button>`;
  const max = Object.values(WOLF_MAX).reduce((a, b) => a + b), parts = { km: 'Kilometer', days: 'Lauftage', together: 'gemeinsam', growth: 'Steigerung' };
  openModal('Wolf der Woche', `<div class="choices recapweeks">${choice(last, 'Letzte Woche')}${choice(now, 'Diese Woche')}</div>
    <p class="small">${weekRange(week)}${week === now ? '. Zwischenstand, der Titel wird am Montag vergeben.' : ''}</p>
    ${rows.length ? `<ol class="progress wolfrows">${rows.map(r => `<li><div class="between"><div class="person">${avatar(r.uid)}<b>${esc(nameOf(r.uid))}${you(r.uid)}</b></div><b>${points(r.total)}</b></div>
      ${meter(r.total / max)}<small>${Object.entries(parts).filter(([k]) => r.points[k]).map(([k, label]) => `${r.points[k]} ${label}`).join(' + ')}</small></li>`).join('')}</ol>`
      : '<p class="empty">In dieser Woche ist noch niemand gelaufen.</p>'}
    <details class="helper"><summary>So werden die Punkte gezählt</summary><ul class="rules">
      <li><b>Kilometer:</b> 1 Punkt je km, höchstens ${WOLF_MAX.km}</li><li><b>Lauftage:</b> 5 Punkte je Tag, höchstens ${WOLF_MAX.days}</li>
      <li><b>Gemeinsam laufen:</b> 10 Punkte je Tag mit einer Verabredung in der App, zu der mindestens zwei zugesagt haben und gelaufen sind, höchstens ${WOLF_MAX.together}</li>
      <li><b>Steigerung:</b> 1 Punkt je Prozent mehr Kilometer als in deiner Vorwoche, höchstens ${WOLF_MAX.growth}. Zählt ab 5 km in der Vorwoche.</li></ul>
      <p class="small">Die Obergrenzen sorgen dafür, dass Ruhetage nichts kosten und sich niemand übernehmen muss.</p></details>`);
  $('#body').querySelectorAll('[data-week]').forEach(b => b.onclick = () => { wolfDialog(b.dataset.week); $(`#body [data-week="${b.dataset.week}"]`).focus(); });
}

// ---------- Laufverabredungen ----------
const meetupLimit = 3;
let allMeetups = false; // „Alle anzeigen“ angetippt
const isGoing = m => m.going.includes(state.user.uid);
const meetupWhen = m => `${sessionDay(m.date)}, ${meetupTime(m)}`;
const goingText = m => { const going = stillHere(m.going); return going.length === 1 ? (isGoing(m) ? 'Bisher nur du' : `Bisher nur ${nameOf(going[0])}`) : `${going.length} dabei`; };

function meetupCard(m) {
  const going = stillHere(m.going), more = going.length - 4;
  return `<article class="panel race meetup${isGoing(m) ? ' mine' : ''}">${raceDate(m.date)}
    <div class="ctitle"><button data-meetup="${esc(m.id)}">${meetupTitle(m)}</button><span class="small">${meetupWhen(m)}${m.place ? ` · ${esc(m.place)}` : ''}</span><span class="by">Eingeladen ${byOwner(m)}</span></div>
    <div class="between chfoot"><span class="stack">${going.slice(0, 4).map(avatar).join('')}<small>${more > 0 ? `+${more} · ` : ''}${esc(goingText(m))}</small></span>
      ${isGoing(m) ? `<span class="tag now">Du bist dabei</span>` : `<button class="primary" data-join="${esc(m.id)}">Bin dabei</button>`}</div></article>`;
}

// Eigener Behälter, damit Zusagen erscheinen, ohne die ganze Übersicht neu zu zeichnen
function drawMeetups() {
  const box = $('#meetups');
  if (!box || state.meetupsBlocked) return;
  const coming = comingMeetups(state.meetups), shown = allMeetups ? coming : coming.slice(0, meetupLimit);
  const focused = box.contains(document.activeElement) && (document.activeElement.dataset.meetup || document.activeElement.dataset.join);
  box.innerHTML = `<div class="sectionhead"><h2>${icon('people')}Zusammen laufen</h2><button class="secondary" id="newMeetup">${icon('plus')}<span><span class="long">Lauf </span>verabreden</span></button></div>
    ${shown.length ? `<div class="meetups">${shown.map(meetupCard).join('')}</div>` : '<p class="panel empty">Noch nichts verabredet. Schlag einen Lauf vor, das Rudel sagt mit einem Tipp zu.</p>'}
    ${coming.length > shown.length ? `<button class="link wide" id="allMeetups">Alle ${coming.length} Verabredungen anzeigen</button>` : ''}`;
  $('#newMeetup').onclick = () => meetupDialog();
  if ($('#allMeetups')) $('#allMeetups').onclick = () => { allMeetups = true; drawMeetups(); box.querySelectorAll('[data-meetup]')[meetupLimit]?.focus(); };
  box.querySelectorAll('[data-meetup]').forEach(b => { b.onclick = () => meetupDetails(b.dataset.meetup); if (b.dataset.meetup === focused) b.focus({ preventScroll: true }); });
  box.querySelectorAll('[data-join]').forEach(b => b.onclick = () => guarded(async () => {
    b.disabled = true;
    try { await setGoing(b.dataset.join, true); } finally { b.disabled = false; }
  }));
}

const refreshMeetups = async () => { await loadMeetups(); drawMeetups(); };

async function setGoing(id, on) {
  try { await state.store.setGoing(id, on); } catch (e) {
    await refreshMeetups();
    if (!state.meetups.some(m => m.id === id)) { closeModal(); throw Error('Diese Verabredung wurde inzwischen abgesagt.'); }
    throw e;
  }
  notice(on ? 'Du bist dabei!' : 'Du hast abgesagt.');
  await refreshMeetups();
}

const meetupLink = m => `${location.origin}${location.pathname}#verabredung/${m.id}`;

function meetupDetails(id, fresh = false) {
  const m = state.meetups.find(x => x.id === id);
  if (!m) return;
  const going = isGoing(m), own = isMine(m), text = meetupInvite(m);
  openModal(meetupTitle(m), `<div id="meetup" class="chhead">${raceDate(m.date)}<div><b>${meetupWhen(m)}</b><span class="small">${m.place ? `Treffpunkt: ${esc(m.place)}` : 'Treffpunkt noch offen'}<br>Eingeladen ${byOwner(m)}</span></div></div>
    ${m.note ? `<p class="racenote">${esc(m.note)}</p>` : ''}
    ${own ? '' : `<div class="choices goingrow">${going ? '<b>Du bist dabei</b><button class="link" id="meetupLeave">Doch nicht dabei</button>' : '<button class="primary wide" id="meetupJoin">Bin dabei</button>'}</div>`}
    <h3>${esc(goingText(m))}</h3><ul class="runners">${stillHere(m.going).map(uid => `<li class="between"><div class="person">${avatar(uid)}<b>${esc(nameOf(uid))}${you(uid)}</b></div>${uid === m.owner ? '<span class="small">hat eingeladen</span>' : ''}</li>`).join('')}</ul>
    ${state.store.mode === 'local' ? '<p class="small">Im Probemodus sieht nur dieser Browser die Verabredung. Einladen kannst du im Rudel-Modus.</p>'
      : `<h3>Wer soll noch mit?</h3><div class="actions"><a class="button primary" href="https://wa.me/?text=${encodeURIComponent(`${text}\n${meetupLink(m)}`)}" target="_blank" rel="noopener noreferrer">Per WhatsApp einladen</a>
        <button class="secondary" id="meetupShare">${icon('share')}${navigator.share && touch ? 'Anders teilen' : 'Text kopieren'}</button></div>`}
    <div class="actions racefoot"><button class="secondary" id="meetupIcs">${icon('calendar')}In meinen Kalender</button>
      ${own ? '<button class="secondary" id="meetupEdit">Ändern oder absagen</button>' : ''}</div>`);
  const answer = on => guarded(async () => {
    const button = $('#meetupJoin') || $('#meetupLeave'); button.disabled = true;
    try { await setGoing(id, on); } finally { button.disabled = false; }
    if (button.isConnected && modal.open) meetupDetails(id, true);
  });
  if ($('#meetupJoin')) $('#meetupJoin').onclick = () => answer(true);
  if ($('#meetupLeave')) $('#meetupLeave').onclick = () => answer(false);
  if ($('#meetupShare')) $('#meetupShare').onclick = () => guarded(() => shareText(text, meetupLink(m), 'Einladung kopiert. Füg sie in deine Nachricht ein.'));
  $('#meetupIcs').onclick = () => downloadCalendar([{ ...m, title: 'Laufrudel', distances: [m.km], entries: {} }], `Lauf ${m.date}`);
  if ($('#meetupEdit')) $('#meetupEdit').onclick = () => meetupDialog(m);
  // Vielleicht hat inzwischen jemand zugesagt oder etwas geändert
  if (!fresh) guarded(async () => {
    const before = JSON.stringify(m), head = $('#meetup');
    await refreshMeetups();
    if (!head.isConnected || !modal.open) return;
    const now = state.meetups.find(x => x.id === id);
    if (!now) { closeModal(); notice('Diese Verabredung wurde inzwischen abgesagt.', true); } else if (JSON.stringify(now) !== before) meetupDetails(id, true);
  });
}

function meetupDialog(m) {
  const saturday = nextWeekday(6), sunday = nextWeekday(0), others = m ? stillHere(m.going).filter(uid => uid !== m.owner).map(nameOf) : [];
  openModal(m ? 'Verabredung ändern' : 'Lauf verabreden', `<form id="meetupForm" class="form">
    ${others.length ? `<p class="warn">${esc(new Intl.ListFormat('de').format(others))} ${others.length === 1 ? 'hat' : 'haben'} schon zugesagt. Sag kurz Bescheid, wenn du etwas änderst, die App verschickt keine Nachricht.</p>` : ''}
    <fieldset><legend>Wann?</legend><div class="when"><button type="button" class="secondary" data-day="${saturday}" aria-label="Samstag">Sa</button><button type="button" class="secondary" data-day="${sunday}" aria-label="Sonntag">So</button>
      <input type="date" name="date" value="${m?.date || sunday}" min="${today()}" aria-label="Datum" required></div></fieldset>
    <div class="pair"><label>Uhrzeit<input type="time" name="time" value="${m?.time || '10:00'}" required></label>
      <label>Distanz (km)<input name="km" inputmode="decimal" value="${m ? String(m.km).replace('.', ',') : ''}" placeholder="12" autocomplete="off" required></label></div>
    <fieldset><legend>Tempo</legend><div class="days efforts">${Object.entries(EFFORTS).map(([k, e]) => `<label><input type="radio" name="effort" value="${k}"${k === (m?.effort || 'locker') ? ' checked' : ''}><span>${e.label}</span></label>`).join('')}</div></fieldset>
    <label>Treffpunkt (optional)<input name="place" maxlength="80" value="${esc(m?.place)}" placeholder="z. B. Parkplatz am See" autocomplete="off"></label>
    <label>Notiz (optional)<textarea name="note" maxlength="500" rows="2" placeholder="z. B. Pace um 6:00, danach Kaffee">${esc(m?.note)}</textarea></label>
    <div class="actions"><button class="primary">${m ? 'Speichern' : 'Verabreden'}</button>${m ? '<button type="button" class="danger" id="meetupDelete">Absagen</button>' : ''}</div></form>`);
  const form = $('#meetupForm'), mark = () => form.querySelectorAll('[data-day]').forEach(b => b.setAttribute('aria-pressed', b.dataset.day === form.date.value));
  form.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { form.date.value = b.dataset.day; mark(); });
  form.date.oninput = mark; mark();
  if (m) $('#meetupDelete').onclick = () => guarded(async () => {
    if (!confirm(`Diesen Lauf für alle absagen?${others.length ? '\nDie App verschickt keine Nachricht, sag den anderen bitte selbst Bescheid.' : ''}`)) return;
    await state.store.deleteMeetup(m.id); closeModal(); notice('Verabredung abgesagt.'); await refreshMeetups();
  });
  form.onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const next = cleanMeetup({ ...Object.fromEntries(new FormData(form)), id: m?.id }), button = form.querySelector('.primary');
      if ((next.date !== m?.date || next.time !== m?.time) && meetupStart(next) < new Date()) throw Error('Dieser Zeitpunkt ist schon vorbei.');
      button.disabled = true;
      try {
        const id = await state.store.saveMeetup(next);
        notice(m ? 'Verabredung geändert.' : 'Steht! Jetzt noch einladen.'); await refreshMeetups();
        if (form.isConnected && modal.open) meetupDetails(id, true); // gleich weiter zum Einladen
      } finally { button.disabled = false; }
    });
  };
}

// Link aus einer Einladung. Er bleibt in der Adresse, bis man angemeldet und freigeschaltet ist.
const invitedTo = () => route().match(/^verabredung\/([\w-]+)$/)?.[1];
async function openMeetupLink() {
  const id = invitedTo();
  if (!id) return;
  history.replaceState(null, '', '#feed'); render();
  await refreshMeetups();
  const m = state.meetups.find(x => x.id === id);
  if (m && comingMeetups([m]).length) meetupDetails(id, true);
  else notice(state.meetupsBlocked ? 'Laufverabredungen sind noch nicht freigeschaltet.' : 'Diese Verabredung ist vorbei oder wurde abgesagt.', true);
}

// ---------- Trainingsplan ----------
const LONG_DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const PHASES = {
  Basis: 'Grundlage legen, alles ruhig.', Aufbau: 'Umfang und Tempo steigen langsam.',
  Wettkampf: 'Die härtesten Wochen, hier kommt der längste Lauf.', Taper: 'Weniger Kilometer, damit du am Zieltag frisch bist.',
  Challenge: 'Diese Woche steht dein Challenge-Lauf an, drumherum bleibt es ruhig.', 'Form halten': 'Gleichmäßig weiterlaufen und Stück für Stück ans Ziel kommen.'
};
const myWeeks = () => state.plan ? planWeeks(state.plan, state.planRuns) : [];
const planName = p => p.title || planGoal(p);
const planGoal = p => isChallengePlan(p) ? firstGoal(p) ? `Challenge-Läufe über ${n1(firstGoal(p).km)} km` : 'Challenge-Plan' : GOALS[p.goal].label;
const sessionDay = date => date === today() ? 'Heute' : date === add(today(), 1) ? 'Morgen' : fmtDate(date, { weekday: 'long', day: 'numeric', month: 'short' });
const countdown = date => { const n = Math.round((dateOf(date) - dateOf(today())) / 864e5); return n > 1 ? `Noch ${n} Tage` : n === 1 ? 'Morgen ist es so weit' : n === 0 ? 'Heute ist es so weit' : 'Der Zieltag ist vorbei'; };

// Übersicht: nächste Trainingseinheit und nächstes Rennen nebeneinander
const upNext = () => { const items = (dateOf(today()).getDay() === 1 ? wolfPanel() : '') + nextTraining() + nextRaceHint() + recapHint(); return items && `<div class="upnext">${items}</div>`; };

// Hinweis auf die nächste Einheit in der Übersicht
function nextTraining() {
  const s = nextSession(myWeeks());
  return s ? `<a class="panel nexttraining t-${s.type}" href="#plan"><span class="daymark">${icon('calendar')}</span>
    <span><small>${sessionDay(s.date)} im Plan</small><b>${SESSIONS[s.type].label}, ${n1(s.km)} km</b></span><span class="more">Zum Plan</span></a>` : '';
}

// Im Plan: die eigenen Challenges und wie weit der Plan dafür reicht
function planChallenges() {
  const list = joinedOpen().filter(c => c.from <= state.plan.race && c.to >= state.plan.from);
  if (!activePlan()) return '';
  if (!list.length) return state.challenges.some(c => challengePhase(c).phase !== 'over' && !isIn(c))
    ? `<a class="panel nexttraining" href="#challenges"><span class="daymark chmark">${icon('trophy')}</span><span><small>Trainiere fürs Rudel mit</small><b>Bei einer Challenge einsteigen</b></span><span class="more">Ansehen</span></a>` : '';
  return `<h2 class="space">Deine Challenges</h2><ul class="panel planch">${list.map(c => { const f = forecastOf(c);
    return `<li class="k-${c.kind}"><div class="between"><button class="link" data-open-ch="${esc(c.id)}">${esc(c.title)}</button><small>${km(f.now.value)} / ${km(c.target)} ${KINDS[c.kind].unit}</small></div>${forecastMeter(f)}<p class="small">${forecastText(c, f, state.plan)}</p></li>`; }).join('')}</ul>`;
}
const countsText = s => { const list = joinedOpen().filter(c => countsFor(c, s)); return list.length ? `<p class="small counts">${icon('trophy')}<span>Zählt für: ${list.map(c => esc(c.title)).join(', ')}</span></p>` : ''; };

function sessionRow(s) {
  const note = { done: `Gelaufen: ${n1(s.ran ?? 0)} km`, today: 'Heute', open: '', missed: 'Nicht gelaufen' }[s.status];
  return `<li><button class="session t-${s.type} s-${s.status}" data-session="${s.index}">
    <span class="daymark">${s.status === 'done' ? icon('check') : fmtDate(s.date, { weekday: 'short' }).replace('.', '')}</span>
    <span class="sname"><b>${SESSIONS[s.type].label}</b><small>${fmtDate(s.date, { weekday: 'short', day: 'numeric', month: 'short' })}${note ? ` · ${note}` : ''}</small></span>
    <span class="skm">${n1(s.km)} <span>km</span></span></button></li>`;
}

function weekCard(w, open) {
  const current = w.key === monday(today()), done = w.sessions.filter(s => s.status === 'done').length;
  return `<details class="panel week"${open ? ' open' : ''}><summary>
      <span class="wname"><b>Woche ${w.nr}</b><small>${weekRange(w.key)}</small></span>
      <span class="tags">${current ? '<i class="tag now">Diese Woche</i>' : ''}<i class="tag">${w.phase}</i>${w.recovery ? '<i class="tag rest">Ruhige Woche</i>' : ''}</span>
      <span class="wkm"><b>${n1(w.planned)} km</b><small>${w.key <= today() ? `${done} von ${w.sessions.length} erledigt` : `${w.sessions.length} ${w.sessions.length === 1 ? 'Einheit' : 'Einheiten'}`}</small></span>${icon('down')}
    </summary>${w.sessions.length ? `<ul class="sessions">${w.sessions.map(sessionRow).join('')}</ul>` : '<p class="empty">In dieser Woche steht nichts an.</p>'}</details>`;
}

function viewPlan() {
  const plan = state.plan;
  if (state.planBlocked) {
    app.innerHTML = `${banner('Dein Trainingsplan', 'Schritt für Schritt bis zum Zieltag.')}
      <p class="warn">Trainingspläne sind für das Rudel noch nicht freigeschaltet. Dafür müssen die aktuellen <a href="https://github.com/crsOne72/laufrudel/blob/main/firestore.rules" target="_blank" rel="noopener">Firestore-Regeln</a> einmal in der Firebase-Konsole veröffentlicht werden.</p>`;
    return;
  }
  if (!plan) {
    app.innerHTML = `${banner('Dein Trainingsplan', 'Schritt für Schritt bis zum Zieltag. Nur du siehst ihn.', `<button class="primary" id="newPlan">${icon('plus')}Plan erstellen</button>`)}
      <section class="card planintro"><h2>So funktioniert’s</h2><ol>
        <li><b>Ziel wählen.</b> 5 km, 10 km, Halbmarathon oder Marathon, dazu der Tag. Es muss kein Rennen sein.</li>
        <li><b>Lauftage festlegen.</b> Der Plan passt sich deinem Niveau und deinem bisher längsten Lauf an.</li>
        <li><b>Einfach laufen.</b> Deine Läufe haken die Einheiten von selbst ab, egal ob eingetragen, importiert oder von Garmin.</li></ol></section>`;
    $('#newPlan').onclick = () => planDialog();
    return;
  }
  const weeks = myWeeks(), now = monday(today()), current = weeks.find(w => w.key === now), over = today() > plan.race;
  const due = weeks.flatMap(w => w.sessions).filter(s => s.status === 'done' || s.date < today()), done = due.filter(s => s.status === 'done').length;
  const next = nextSession(weeks), info = planSummary(plan);
  const tile = (label, value, sub) => `<div class="tile"><span class="muted">${label}</span><strong>${value}</strong><span class="muted">${sub}</span></div>`;
  const past = weeks.filter(w => w.key < now), rest = weeks.filter(w => w.key > now);
  app.innerHTML = `${banner(esc(planName(plan)), `${plan.title ? `${planGoal(plan)} · ` : ''}${isChallengePlan(plan) ? `bis ${longDate(plan.race)}` : `${longDate(plan.race)} · ${countdown(plan.race)}`}`,
      `<button class="${over ? 'primary' : 'ghost'}" id="newPlan">Neuer Plan</button><button class="ghost" id="delPlan">Löschen</button>`)}
    <section class="tiles">
      ${current ? tile('Woche', `${current.nr} von ${weeks.length}`, current.phase) : tile('Dauer', `${weeks.length} Wochen`, over ? 'abgeschlossen' : `Start am ${shortDate(plan.from)}`)}
      ${current ? tile('Diese Woche', `${n1(current.actual)} km`, `von ${n1(current.planned)} km`) : tile('Stärkste Woche', `${n1(info.peak)} km`, 'laut Plan')}
      ${tile('Erledigt', `${done} von ${due.length}`, 'Einheiten bisher')}
      ${tile('Längster Lauf', `${n1(info.long)} km`, 'laut Plan')}
    </section>
    ${next && !over ? `<section class="card today t-${next.type}"><small>${sessionDay(next.date)}</small><h2>${SESSIONS[next.type].label}, ${n1(next.km)} km</h2><p>${SESSIONS[next.type].text}</p>${countsText(next)}</section>` : ''}
    ${planChallenges()}
    ${current ? `<h2 class="space">Diese Woche</h2><p class="muted phasehint">${current.recovery ? 'Ruhige Woche zum Erholen, danach geht es weiter.' : PHASES[current.phase]}</p>${weekCard(current, true)}` : ''}
    ${rest.length ? `<h2 class="space">${current ? 'So geht es weiter' : 'Alle Wochen'}</h2><div class="weeks">${rest.map((w, i) => weekCard(w, !current && !i)).join('')}</div>` : ''}
    ${past.length ? `<h2 class="space">Bisher</h2><div class="weeks">${past.reverse().map(w => weekCard(w, false)).join('')}</div>` : ''}`;
  $('#newPlan').onclick = () => planDialog();
  $('#delPlan').onclick = () => guarded(async () => {
    if (!confirm('Trainingsplan löschen? Deine Läufe bleiben erhalten.')) return;
    await state.store.deletePlan(); notice('Plan gelöscht.'); await reload();
  });
  app.querySelectorAll('[data-session]').forEach(b => b.onclick = () => sessionDialog(+b.dataset.session));
  bindChallenges();
}

function sessionDialog(index) {
  const s = myWeeks().flatMap(w => w.sessions).find(x => x.index === index), type = SESSIONS[s.type];
  openModal(type.label, `<p class="sessioninfo"><b>${n1(s.km)} km</b> · ${sessionDay(s.date)}${s.status === 'done' ? ` · ${n1(s.ran)} km gelaufen ✓` : ''}</p><p>${type.text}</p>${s.status === 'today' || s.status === 'open' ? countsText(s) : ''}
    ${s.type === 'rennen' ? '<p class="muted">Der Zieltag steht fest. Hat er sich geändert, erstell einen neuen Plan.</p>' : `<form id="sessionForm" class="form">
      <label>Tag<input type="date" name="date" value="${s.date}" min="${state.plan.from}" max="${state.plan.race}" required></label>
      <label>Distanz (km)<input name="km" inputmode="decimal" value="${String(s.km).replace('.', ',')}" required></label>
      <div class="actions"><button class="primary">Speichern</button><button type="button" class="danger" id="dropSession">Streichen</button></div></form>`}`);
  if (s.type === 'rennen') return;
  const store = (change, text) => guarded(async () => { await state.store.savePlan(editSession(state.plan, index, change)); closeModal(); notice(text); await reload(); });
  $('#dropSession').onclick = () => { if (confirm('Diese Einheit aus dem Plan streichen?')) store(null, 'Einheit gestrichen.'); };
  $('#sessionForm').onsubmit = e => {
    e.preventDefault(); const f = new FormData(e.target);
    store({ date: f.get('date'), km: String(f.get('km')).trim().replace(',', '.') }, 'Einheit geändert.');
  };
}

// preset: Ziel, Zieltag und Name aus einem Rennen im Kalender oder einer Challenge, dort auch der Planbeginn
function planDialog(preset) {
  // Vorschlag aus den eigenen Läufen der letzten Wochen, sonst der Wert der Stufe
  const recent = Math.max(0, ...state.weekRuns.filter(isMine).map(r => r.km));
  const old = state.plan, level = old?.level || 'mid', days = old?.days || LEVELS[level].days;
  const target = preset?.challenge, doneRuns = state.challengeRuns.filter(isMine);
  openModal(old ? 'Neuer Plan' : 'Plan erstellen', `<form id="planForm" class="form">
    ${old ? '<p class="warn">Der neue Plan ersetzt deinen bisherigen. Deine Läufe bleiben erhalten.</p>' : ''}
    ${target ? `<p class="small">${target.kind === 'months' && target.minKm ? `Alle vier Wochen und in jedem Monat ein Lauf über ${n1(Math.ceil(target.minKm * 10) / 10)} km, dazwischen Training.` : 'Der Plan verteilt auf deine Lauftage, was dir bis zum Ziel noch fehlt.'} Er läuft bis zum ${longDate(preset.race)}.</p><input type="hidden" name="goal" value="${preset.goal}"><input type="hidden" name="race" value="${preset.race}">` : ''}
    ${target ? '' : `<label>Ziel<select name="goal">${Object.entries(GOALS).map(([k, g]) => `<option value="${k}"${k === (preset?.goal || old?.goal || 'hm') ? ' selected' : ''}>${g.label}</option>`).join('')}</select></label>
    <label>Zieltag (Rennen oder eigener Termin)<input type="date" name="race" min="${add(monday(today()), 21)}" value="${preset?.race || ''}" required></label>`}
    <label>Name (optional)<input name="title" maxlength="80" value="${esc(preset?.title || '')}" placeholder="z. B. Frühjahrslauf"></label>
    <label>Dein Niveau<select name="level">${Object.entries(LEVELS).map(([k, l]) => `<option value="${k}"${k === level ? ' selected' : ''}>${l.label}: ${l.hint}</option>`).join('')}</select></label>
    <fieldset><legend>Lauftage (3 bis 6)</legend><div class="days">${DAYS.map((d, i) => `<label><input type="checkbox" name="days" value="${i}"${days.includes(i) ? ' checked' : ''}><span>${d}</span></label>`).join('')}</div>
      ${target ? '' : '<small>Der lange Lauf liegt am letzten Lauftag der Woche.</small>'}</fieldset>
    ${target ? `<label>${target.kind === 'months' && target.minKm ? 'Challenge-Lauf und lange Läufe' : 'Lange Läufe'} immer am<select name="longDay">${LONG_DAYS.map((d, i) => `<option value="${i}"${i === 6 ? ' selected' : ''}>${d}</option>`).join('')}</select></label>` : ''}
    <label>Längster Lauf in letzter Zeit (km)<input name="longest" inputmode="decimal" value="${n1(recent || LEVELS[level].long).replace('.', '')}" required></label>
    <label>Planbeginn<input type="date" name="from" min="${today()}" value="${preset?.from || (preset ? suggestStart(preset.goal, preset.race) : today())}" required></label>
    <div class="planpreview" id="planPreview" role="status"></div>
    <button class="primary">Plan ${old ? 'ersetzen' : 'erstellen'}</button></form>`);
  const form = $('#planForm'), touched = new Set(preset?.from && preset.race ? ['from'] : []);
  const read = () => { const f = new FormData(form); return { ...Object.fromEntries(f), days: f.getAll('days'), longest: String(f.get('longest')).trim().replace(',', '.') }; };
  const make = v => target ? createChallengePlan(v, target, doneRuns) : createPlan(v);
  const preview = () => {
    const box = $('#planPreview'), v = read();
    box.className = 'planpreview';
    if (!v.race) { box.textContent = 'Wähl den Zieltag, dann siehst du hier, was auf dich zukommt.'; return; }
    try {
      const plan = make(v), s = planSummary(plan), g = isChallengePlan(plan) && firstGoal(plan), weeks = planWeeks(plan, doneRuns);
      const usual = weekSummary(state.weekRuns.filter(isMine)).avg, jump = target && usual && s.peak > usual * 1.5;
      const list = joinedOpen().filter(c => c.from <= plan.race && c.to >= plan.from), first = preset?.challenge?.id;
      const chances = list.sort((a, b) => (b.id === first) - (a.id === first)).slice(0, 3).map(c => `<span class="chance">${icon('trophy')}<span><b>${esc(c.title)}:</b> ${forecastText(c, planForecast(c, weeks, state.challengeRuns, state.user.uid), plan)}</span></span>`).join('');
      box.innerHTML = `<b>${s.weeks} Wochen, ${s.perWeek} Läufe pro Woche</b><span>Stärkste Woche ${n1(s.peak)} km, längster Lauf ${n1(s.long)} km.</span>
        ${s.short ? `<span class="tight">Das ist knapp: Üblich sind lange Läufe bis etwa ${n1(s.usual)} km. Mehr Zeit bis zum Zieltag wäre besser.</span>` : ''}${g ? `<span${g.tight ? ' class="tight"' : ''}>Erster Lauf über ${n1(g.km)} km: ${longDate(g.date)}.${g.tight ? ` Das ist ein schneller Aufbau, der längste Lauf davor hat nur ${n1(g.before)} km. Geh es ruhig an und plan Gehpausen ein. Ist dir das zu früh, streich ihn, dann fehlt er aber für die Challenge.` : ''}</span>` : ''}${jump ? `<span class="tight">Das ist deutlich mehr als zuletzt, dein Schnitt der letzten vier Wochen liegt bei ${n1(usual)} km pro Woche.</span>` : ''}${chances}`;
    } catch (e) { box.classList.add('bad'); box.textContent = e.message; }
  };
  form.oninput = e => {
    const name = e.target.name; touched.add(name);
    if (name === 'level') {
      const l = LEVELS[form.level.value];
      if (!touched.has('days') && !old) form.querySelectorAll('[name=days]').forEach(c => { c.checked = l.days.includes(+c.value); });
      if (!touched.has('longest') && !recent) form.longest.value = l.long;
    }
    if ((name === 'goal' || name === 'race') && !touched.has('from') && form.race.value) form.from.value = suggestStart(form.goal.value, form.race.value);
    preview();
  };
  form.onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const plan = make(read());
      if (plan.from < today()) throw Error('Der Plan kann frühestens heute beginnen.');
      try { await state.store.savePlan(plan); } catch (e) {
        if (e.code !== 'permission-denied' || plan.sessions.length <= 200) throw e;
        throw Error('So lange Pläne sind noch nicht freigeschaltet, dafür fehlen die neuen Firestore-Regeln. Mit weniger Lauftagen pro Woche klappt es schon jetzt.');
      }
      closeModal(); notice('Dein Plan steht!'); location.hash = 'plan'; await reload();
    });
  };
  preview();
}

// ---------- Rennkalender ----------
const upcoming = r => r.date >= today();
const myDistance = r => r.entries[state.user.uid];
const runnersOf = r => stillHere(Object.keys(r.entries)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de'));
const raceWhen = (r, opts) => [fmtDate(r.date, opts), r.time && `${r.time} Uhr`, r.place && esc(r.place)].filter(Boolean).join(' · ');
const raceDate = date => `<span class="racedate"><b>${Number(date.slice(8))}</b><small>${fmtDate(date, { month: 'short' }).replace('.', '')}</small></span>`;

function downloadCalendar(races, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([raceCalendar(races, state.user.uid)], { type: 'text/calendar;charset=utf-8' }));
  link.download = `${name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'rennen'}.ics`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  notice('Kalenderdatei gespeichert. Öffne sie, um den Termin zu übernehmen.');
}

function nextRaceHint() {
  const r = nextRace(state.races, state.user.uid);
  if (!r) return '';
  const mine = myDistance(r), n = runnersOf(r).length;
  return `<button class="panel nexttraining" data-race="${esc(r.id)}">${raceDate(r.date)}
    <span><small>${raceCountdown(r.date)}${mine ? ` · ${raceLabel(mine)}` : n ? ` · ${n} aus dem Rudel` : ''}</small><b>${esc(r.title)}</b></span><span class="more">${mine ? 'Ansehen' : 'Mitlaufen?'}</span></button>`;
}

function raceCard(r) {
  const mine = myDistance(r), team = runnersOf(r), more = team.length - 5;
  return `<article class="panel race${mine ? ' mine' : ''}">${raceDate(r.date)}
    <div class="ctitle"><button data-race="${esc(r.id)}">${esc(r.title)}</button><span class="small">${raceWhen(r, { weekday: 'long' })}</span></div>
    <div class="tags">${r.distances.map(d => `<i class="tag${d === mine ? ' now' : ''}">${d === mine ? 'Du: ' : ''}${raceLabel(d)}</i>`).join('')}</div>
    <div class="between"><span class="stack"${team.length ? ` role="img" aria-label="${team.length} dabei"` : ''}>${team.slice(0, 5).map(avatar).join('')}${more > 0 ? `<small>+${more}</small>` : ''}${team.length ? '' : '<small>Noch niemand dabei</small>'}</span>
      <span class="small">${raceCountdown(r.date)}</span></div></article>`;
}

function bindRaces() {
  app.querySelectorAll('[data-race]').forEach(b => b.onclick = () => raceDetails(b.dataset.race));
}

function viewRaces() {
  const title = ['Rennkalender', 'Was steht an, und wer läuft wo mit?'];
  if (state.racesBlocked) {
    app.innerHTML = `${banner(...title)}
      <p class="warn">Der Rennkalender ist für das Rudel noch nicht freigeschaltet. Dafür müssen die aktuellen <a href="https://github.com/crsOne72/laufrudel/blob/main/firestore.rules" target="_blank" rel="noopener">Firestore-Regeln</a> einmal in der Firebase-Konsole veröffentlicht werden.</p>`;
    return;
  }
  const next = state.races.filter(upcoming), past = state.races.filter(r => !upcoming(r)).reverse(), mine = next.filter(myDistance);
  const months = [...new Set(next.map(r => r.date.slice(0, 7)))];
  app.innerHTML = `${banner(...title, `<button class="primary" id="newRace">${icon('plus')}Rennen eintragen</button>${mine.length ? `<button class="ghost" id="myIcs">${icon('calendar')}Meine Rennen exportieren</button>` : ''}`)}
    ${next.length ? months.map(m => `<h2 class="space">${monthName(m)}</h2><div class="grid2">${next.filter(r => r.date.startsWith(m)).map(raceCard).join('')}</div>`).join('')
      : '<p class="panel empty space">Noch kein Rennen geplant. Trag das erste ein, dann kann sich das ganze Rudel dazu eintragen.</p>'}
    ${past.length ? `<h2 class="space">Gelaufen</h2><div class="grid2">${past.map(raceCard).join('')}</div>` : ''}`;
  $('#newRace').onclick = () => raceDialog();
  if ($('#myIcs')) $('#myIcs').onclick = () => downloadCalendar(mine, 'laufrudel-rennen');
  bindRaces();
}

// Wer läuft was? Ab dem Renntag stehen die Zeiten aus den eingetragenen Läufen dabei.
function raceRunners(r, runs) {
  const rows = raceResults(r, runs).filter(x => stillHere([x.uid]).length);
  return [...new Set(rows.map(x => x.km))].map(dist => `<h3>${raceLabel(dist)}</h3><ul class="runners">${rows.filter(x => x.km === dist)
    .map(({ uid, run }) => `<li class="between"><div class="person">${avatar(uid)}<b>${esc(nameOf(uid))}${you(uid)}</b></div>${run ? `<b>${shortClock(run.duration)}</b>` : ''}</li>`).join('')}</ul>`).join('')
    + (rows.some(x => x.run) ? '<p class="small">Zeiten aus den eingetragenen Läufen, nicht die offiziellen.</p>' : '');
}

function raceDetails(id) {
  const r = state.races.find(x => x.id === id);
  if (!r) return;
  const mine = myDistance(r), open = upcoming(r), goal = mine && goalFor(mine), planned = state.plan?.race === r.date;
  const canPlan = goal && !planned && r.date >= add(monday(today()), 21) && !state.planBlocked;
  openModal(r.title, `<div class="chhead">${raceDate(r.date)}<div><b>${raceCountdown(r.date)}</b><span class="small">${raceWhen(r, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span></div></div>
    ${r.note ? `<p class="racenote">${esc(r.note)}</p>` : ''}
    ${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Zur Webseite des Rennens</a></p>` : ''}
    ${open ? `<h3>${mine ? 'Du bist dabei' : 'Läufst du mit?'}</h3><div class="choices">${r.distances.map((d, i) => `<button class="secondary" data-dist="${i}" aria-pressed="${d === mine}">${raceLabel(d)}</button>`).join('')}
      ${mine ? '<button class="link" id="raceLeave">Doch nicht dabei</button>' : ''}</div>` : ''}
    <div id="runners">${raceRunners(r, []) || '<p class="muted">Noch niemand dabei.</p>'}</div>
    ${planned && mine ? '<p class="small">Dein Trainingsplan endet an diesem Tag.</p>' : ''}
    <div class="actions racefoot">${open ? `<button class="primary" id="raceIcs">${icon('calendar')}In meinen Kalender</button>` : ''}
      ${canPlan ? '<button class="secondary" id="racePlan">Trainingsplan dafür</button>' : ''}
      ${isMine(r) ? '<button class="secondary" id="raceEdit">Bearbeiten</button>' : ''}</div>`);
  const enter = (dist, text) => guarded(async () => {
    await state.store.setRaceEntry(id, dist); notice(text); await reload();
    if (modal.open) raceDetails(id);
  });
  $('#body').querySelectorAll('[data-dist]').forEach(b => b.onclick = () => {
    const dist = r.distances[+b.dataset.dist];
    if (dist !== mine) enter(dist, `Du läufst ${raceLabel(dist)}!`);
  });
  if ($('#raceLeave')) $('#raceLeave').onclick = () => enter(null, 'Du bist ausgetragen.');
  if ($('#raceIcs')) $('#raceIcs').onclick = () => downloadCalendar([r], r.title);
  if ($('#racePlan')) $('#racePlan').onclick = () => planDialog({ goal, race: r.date, title: r.title });
  if ($('#raceEdit')) $('#raceEdit').onclick = () => raceDialog(r);
  if (r.date <= today() && Object.keys(r.entries).length) guarded(async () => {
    const box = $('#runners'), runs = await state.store.runsBetween(r.date, r.date);
    if (box.isConnected) box.innerHTML = raceRunners(r, runs);
  });
}

function raceDialog(r) {
  const usual = RACES.map(x => x.km), has = d => r?.distances.includes(d), other = (r?.distances || []).filter(d => !usual.includes(d));
  openModal(r ? 'Rennen bearbeiten' : 'Rennen eintragen', `<form id="raceForm" class="form">
    <label>Name<input name="title" maxlength="80" value="${esc(r?.title)}" required placeholder="z. B. Frühjahrslauf"></label>
    <div class="pair"><label>Datum<input type="date" name="date" value="${esc(r?.date)}" required></label>
      <label>Startzeit (optional)<input type="time" name="time" value="${esc(r?.time)}"></label></div>
    <label>Ort (optional)<input name="place" maxlength="80" value="${esc(r?.place)}"></label>
    <fieldset><legend>Distanzen</legend><div class="days dists">${RACES.map(x => `<label><input type="checkbox" name="distances" value="${x.km}"${has(x.km) ? ' checked' : ''}><span>${x.label}</span></label>`).join('')}</div></fieldset>
    <label>Andere Distanzen in km (optional)<input name="other" value="${other.map(d => String(d).replace('.', ',')).join('; ')}" placeholder="z. B. 7,5; 15"></label>
    <label>Webseite (optional)<input name="url" inputmode="url" maxlength="300" value="${esc(r?.url)}"></label>
    <label>Notiz fürs Rudel (optional)<textarea name="note" maxlength="500" rows="2">${esc(r?.note)}</textarea></label>
    <div class="actions"><button class="primary">${r ? 'Speichern' : 'Eintragen'}</button>${r ? '<button type="button" class="danger" id="raceDelete">Löschen</button>' : ''}</div></form>`);
  if (r) $('#raceDelete').onclick = () => guarded(async () => {
    if (!confirm('Dieses Rennen für alle löschen?')) return;
    await state.store.deleteRace(r.id); closeModal(); notice('Rennen gelöscht.'); await reload();
  });
  $('#raceForm').onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = new FormData(e.target), { title, date, time, place, url, note } = Object.fromEntries(f);
      const id = await state.store.saveRace(cleanRace({ id: r?.id, entries: r?.entries, title, date, time, place, url, note, distances: [...f.getAll('distances'), ...parseDistances(f.get('other'))] }));
      notice(r ? 'Rennen geändert.' : 'Rennen eingetragen.'); location.hash = 'rennen'; await reload();
      raceDetails(id); // gleich zur Frage, wer welche Distanz läuft
    });
  };
}

// ---------- Analytik ----------
const longDate = s => fmtDate(s, { day: 'numeric', month: 'short', year: 'numeric' });
const shortDate = s => fmtDate(s, { day: 'numeric', month: 'numeric' });
const tableDate = s => fmtDate(s, { day: '2-digit', month: '2-digit', year: '2-digit' });
const monthName = (m, opts = { month: 'long', year: 'numeric' }) => fmtDate(m + '-01', opts);
const ran = r => `<span>${km(r.km)} km</span> <span>am ${tableDate(r.date)}</span>`;
const runCount = n => `${n} ${n === 1 ? 'Lauf' : 'Läufe'}`;
const table = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr>${r.map((c, i) => i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;

async function loadMyRuns() {
  const { uid } = state.user;
  const runs = await state.store.runsOf(uid);
  if (state.user?.uid !== uid) return; // inzwischen abgemeldet
  state.myRuns = runs;
  if (route() === 'analytik') render();
}

function viewAnalytics() {
  if (!state.myRuns) {
    app.innerHTML = banner('Deine Statistik', 'Nur deine eigenen Läufe.') + '<p class="empty">Lädt deine Läufe …</p>';
    guarded(loadMyRuns);
    return;
  }
  const runs = state.myRuns, now = today();
  if (!runs.length) {
    app.innerHTML = banner('Deine Statistik', 'Nur deine eigenen Läufe.') + '<p class="panel empty space">Noch keine eigenen Läufe. Sobald du welche einträgst oder importierst, siehst du hier Umfänge, Pace-Trend und Bestzeiten.</p>';
    return;
  }
  const weeks = weeklyVolume(runs, 12, now), months = monthlyVolume(runs, 12, now);
  const trendFrom = add(now, -364), trend = paceTrend(runs, trendFrom, now);
  const year = now.slice(0, 4), yearKm = runs.filter(r => r.date.startsWith(year) && r.date <= now).reduce((s, r) => s + r.km, 0);
  const fullWeeks = weeks.slice(-5, -1), avgWeek = fullWeeks.reduce((s, w) => s + w.km, 0) / 4;
  const top = peaks(runs);
  const tile = (label, value, sub) => `<div class="tile"><span class="muted">${label}</span><strong>${value}</strong><span class="muted">${sub}</span></div>`;
    const weekLabel = w => `${shortDate(w.key)} bis ${shortDate(add(w.key, 6))}`;

  app.innerHTML = `
    ${banner('Deine Statistik', `${runCount(runs.length)} seit ${longDate(runs.reduce((m, r) => r.date < m ? r.date : m, now))}. Nur deine eigenen.`)}
    <section class="tiles">
      ${tile('Diese Woche', `${n1(weeks.at(-1).km)} km`, runCount(weeks.at(-1).runs))}
      ${tile('Schnitt pro Woche', `${n1(avgWeek)} km`, 'letzte 4 volle Wochen')}
      ${tile('Dieser Monat', `${n1(months.at(-1).km)} km`, runCount(months.at(-1).runs))}
      ${tile(`Jahr ${year}`, `${n1(yearKm)} km`, 'bis heute')}
    </section>
    <div class="grid2"><section class="card"><h2>Kilometer pro Woche</h2><p class="muted">Letzte 12 Wochen, Beginn jeweils Montag. Der helle Balken läuft noch.</p>
      <div class="chart" id="weekChart"></div>
      <details><summary>Als Tabelle</summary>${table(['Woche', 'km', 'Läufe', 'Zeit'], weeks.map(w => [weekLabel(w), km(w.km), w.runs, w.duration ? clock(w.duration) : '—']).reverse())}</details></section>
    <section class="card"><h2>Kilometer pro Monat</h2><p class="muted">Letzte 12 Monate. Der helle Balken läuft noch.</p>
      <div class="chart" id="monthChart"></div>
      <details><summary>Als Tabelle</summary>${table(['Monat', 'km', 'Läufe', 'Zeit'], months.map(m => [monthName(m.key), km(m.km), m.runs, m.duration ? clock(m.duration) : '—']).reverse())}</details></section></div>
    <section class="card"><h2>Pace-Trend</h2><p class="muted">Letzte 12 Monate in min/km, weiter oben ist schneller.</p>
      ${trend.length ? `<p class="legend"><span><i class="dot"></i>einzelner Lauf</span><span><i class="line"></i>Schnitt der letzten 28 Tage</span></p>
      <div class="chart" id="paceChart"></div>
      <details><summary>Als Tabelle</summary>${table(['Datum', 'km', 'Pace', '28-Tage-Schnitt'], trend.map(p => [tableDate(p.date), km(p.km), paceClock(p.pace), paceClock(p.avg)]).reverse())}</details>`
      : '<p class="empty">Keine Läufe mit Zeitangabe in diesem Zeitraum.</p>'}</section>
    <section class="card records"><h2>Bestzeiten</h2><p class="muted">Schnellster Lauf, dessen Gesamtdistanz passt (bis 5 % länger). Teilstrecken aus längeren Läufen zählen nicht.</p>
      ${table(['Distanz', 'Zeit', 'min/km', 'Gelaufen'], bestTimes(runs).map(({ label, run }) => run
        ? [label, `<strong>${shortClock(run.duration)}</strong>`, paceClock(run.duration / run.km), ran(run)] : [label, '—', '—', '—']))}
      ${bestPaces(runs).length ? `<h3>Schnellste Pace nach Distanz</h3>
      ${table(['Bereich', 'min/km', 'Gelaufen'], bestPaces(runs).map(({ label, run }) => [label, `<strong>${paceClock(run.duration / run.km)}</strong>`, ran(run)]))}` : ''}
      <h3>Rekorde</h3>
      ${table(['Rekord', 'Umfang', 'Wann'], [
        ['Längster Lauf', `<strong>${km(top.longest.km)} km</strong>`, tableDate(top.longest.date)],
        ['Stärkste Woche', `<strong>${km(top.week.km)} km</strong>`, `ab ${tableDate(top.week.key)}`],
        ['Stärkster Monat', `<strong>${km(top.month.km)} km</strong>`, monthName(top.month.key)]])}</section>`;

  drawCharts = () => {
    barChart($('#weekChart'), weeks, 'Kilometer pro Woche', w => shortDate(w.key), weekLabel);
    barChart($('#monthChart'), months, 'Kilometer pro Monat', m => monthName(m.key, { month: 'short' }), m => monthName(m.key));
    if (trend.length) paceChart($('#paceChart'), trend, trendFrom, now);
  };
  drawCharts();
}

// Diagramme werden in echter Pixelbreite gezeichnet, damit die Schrift auf dem Handy lesbar bleibt.
let drawCharts = () => {};
addEventListener('resize', () => { clearTimeout(drawCharts.t); drawCharts.t = setTimeout(() => { if ($('#weekChart')) drawCharts(); }, 150); });

const CHART = { height: 210, left: 40, right: 12, top: 20, bottom: 26 };
function niceStep(max, ticks, steps) {
  const fixed = steps.find(s => max / s <= ticks);
  if (fixed) return fixed;
  const pow = 10 ** Math.floor(Math.log10(max / ticks));
  return [1, 2, 5, 10].map(f => f * pow).find(s => max / s <= ticks);
}
const svgOpen = (w, label) => `<svg width="${w}" height="${CHART.height}" viewBox="0 0 ${w} ${CHART.height}" role="group" aria-label="${esc(label)}">`;
const gridLine = (w, y, text) => `<line class="grid" x1="${CHART.left}" x2="${w - CHART.right}" y1="${y}" y2="${y}"/><text x="${CHART.left - 6}" y="${y + 4}" text-anchor="end">${text}</text>`;

function showTip(box, x, y, value, label) {
  const tip = box.querySelector('.tip');
  tip.replaceChildren(Object.assign(document.createElement('strong'), { textContent: value }), Object.assign(document.createElement('span'), { textContent: label }));
  tip.hidden = false;
  tip.style.left = Math.max(0, Math.min(box.clientWidth - tip.offsetWidth, x - tip.offsetWidth / 2)) + 'px';
  tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + 'px';
}
const hideTip = box => { box.querySelector('.tip').hidden = true; };

function barChart(box, data, title, axisLabel, tipLabel) {
  const w = box.clientWidth, { height, left, right, top, bottom } = CHART;
  const max = Math.max(...data.map(d => d.km), 1), step = niceStep(max, 4, [1, 2, 5, 10, 20, 25, 50, 100]);
  const yMax = Math.ceil(max / step) * step, base = height - bottom;
  const y = v => base - v / yMax * (base - top), band = (w - left - right) / data.length, bw = Math.min(24, band * 0.65);
  const every = band < 38 ? 2 : 1, peak = data.reduce((m, d) => d.km > m.km ? d : m, data[0]);
  let svg = svgOpen(w, title);
  for (let v = 0; v <= yMax; v += step) svg += gridLine(w, y(v), v);
  data.forEach((d, i) => {
    const cx = left + band * (i + 0.5), x = cx - bw / 2, h = base - y(d.km), r = Math.min(4, h), current = i === data.length - 1;
    svg += `<g class="bar${current ? ' current' : ''}" tabindex="0" role="img" data-i="${i}" aria-label="${esc(tipLabel(d))}: ${km(d.km)} km, ${runCount(d.runs)}">
      <rect class="hit" x="${cx - band / 2}" y="${top}" width="${band}" height="${base - top}"/>
      ${h > 0 ? `<path d="M${x},${base}V${base - h + r}q0,${-r} ${r},${-r}H${x + bw - r}q${r},0 ${r},${r}V${base}Z"/>` : ''}
      ${d.km > 0 && (d === peak || current) ? `<text class="cap" x="${cx}" y="${y(d.km) - 5}" text-anchor="middle">${km(Math.round(d.km))}</text>` : ''}
      ${(data.length - 1 - i) % every ? '' : `<text x="${cx}" y="${height - 8}" text-anchor="middle">${esc(axisLabel(d))}</text>`}</g>`;
  });
  box.innerHTML = svg + '</svg><div class="tip" hidden></div>';
  box.querySelectorAll('.bar').forEach(g => {
    const i = +g.dataset.i, d = data[i];
    g.onpointerenter = g.onfocus = () => showTip(box, left + band * (i + 0.5), y(d.km), `${km(d.km)} km`, `${tipLabel(d)} · ${runCount(d.runs)}`);
    g.onpointerleave = g.onblur = () => hideTip(box);
  });
}

function paceChart(box, points, from, to) {
  const w = box.clientWidth, { height, left, right, top, bottom } = CHART, base = height - bottom;
  const values = points.flatMap(p => [p.pace, p.avg]), lo = Math.min(...values), hi = Math.max(...values);
  const step = niceStep(Math.max(hi - lo, 30), 4, [10, 15, 30, 60, 120, 300]);
  const yMin = Math.floor(lo / step) * step, yMax = Math.max(Math.ceil(hi / step) * step, yMin + step);
  const day = s => Math.round(dateOf(s) / 864e5), days = day(to) - day(from);
  // Schnellere Pace (weniger Sekunden) liegt oben
  const x = s => left + 6 + (day(s) - day(from)) / days * (w - left - right - 12), y = v => top + (v - yMin) / (yMax - yMin) * (base - top);
  let svg = svgOpen(w, 'Pace-Trend');
  for (let v = yMin; v <= yMax; v += step) svg += gridLine(w, y(v), paceClock(v));
  const firsts = Array.from({ length: 13 }, (_, i) => { const d = dateOf(from.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + i); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), '01'].join('-'); }).filter(s => s >= from && s <= to);
  firsts.forEach((s, i) => { if (!(i % (w < 480 ? 3 : 1)) && x(s) < w - 24) svg += `<text x="${x(s)}" y="${height - 8}" text-anchor="middle">${monthName(s.slice(0, 7), { month: 'short' })}</text>`; });
  svg += points.map(p => `<circle class="dot" cx="${x(p.date)}" cy="${y(p.pace)}" r="4"/>`).join('');
  svg += `<path class="trend" d="${points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.avg).toFixed(1)}`).join('')}"/>
    <line class="cross" y1="${top}" y2="${base}" hidden/>
    <rect class="hit" tabindex="0" role="img" aria-label="Pace-Trend, mit Pfeiltasten durch die Läufe blättern" x="${left}" y="${top}" width="${w - left - right}" height="${base - top}"/></svg><div class="tip" hidden></div>`;
  box.innerHTML = svg;
  const cross = box.querySelector('.cross'), hit = box.querySelector('.hit');
  let active = points.length - 1;
  const show = i => {
    active = i; const p = points[i], px = x(p.date);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.removeAttribute('hidden');
    const text = `${longDate(p.date)} · ${km(p.km)} km · 28-Tage-Schnitt ${paceClock(p.avg)}`;
    showTip(box, px, y(p.pace), `${paceClock(p.pace)} /km`, text);
    hit.setAttribute('aria-label', `Pace ${paceClock(p.pace)} pro km, ${text}`);
  };
  const hide = () => { cross.setAttribute('hidden', ''); hideTip(box); };
  hit.onpointermove = hit.onpointerdown = e => {
    const rect = box.getBoundingClientRect(), mx = e.clientX - rect.left, my = e.clientY - rect.top;
    // Nächster Tag zählt zuerst, bei mehreren Läufen am selben Tag entscheidet die Höhe
    const dist = p => Math.abs(x(p.date) - mx) * 1000 + Math.abs(y(p.pace) - my);
    show(points.reduce((m, p, i) => dist(p) < dist(points[m]) ? i : m, 0));
  };
  hit.onpointerleave = hit.onblur = hide;
  hit.onfocus = () => show(active);
  hit.onkeydown = e => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { e.preventDefault(); show(Math.max(0, Math.min(points.length - 1, active + move))); }
  };
}

const welcome = '<section class="hero welcome"><p class="distance">Zusammen<br><span>läuft’s.</span></p></section>';

function viewAccount() {
  const s = state.store;
  if (!s) { app.innerHTML = '<p class="empty">Lädt …</p>'; return; }
  if (s.mode === 'cloud' && !state.user) return viewGate();
  if (state.newcomer) return viewAdmitted();
  if (s.mode === 'cloud' && !state.allowed) return viewWaiting();
  const name = state.profiles[state.user.uid]?.name || '';
  app.innerHTML = `<section class="card narrow"><h1>Konto</h1>
    <div class="person">${avatar(state.user.uid)}<b>${esc(name || 'Noch ohne Namen')}</b></div>
    <a class="panel nexttraining guidelink" href="#anleitung"><span class="daymark recapmark">${icon('book')}</span><span><small>So geht Laufrudel</small><b>Anleitung</b></span><span class="more">Öffnen</span></a>
    <p class="muted">${s.mode === 'cloud' ? `Angemeldet als ${esc(state.user.email)}` : 'Probemodus: Deine Daten bleiben nur in diesem Browser. Für das gemeinsame Rudel wird Firebase eingerichtet (siehe README).'}</p>
    <form id="profile" class="form"><label>Anzeigename im Rudel<input name="name" maxlength="40" value="${esc(name)}" required></label>
      ${s.mode === 'cloud' && !state.leadsBlocked ? `<label>So heißen deine Titel<select name="form">${Object.entries(WOLF_FORMS).map(([k, f]) => `<option value="${k}"${f === wolfForm(state.profiles[state.user.uid]) ? ' selected' : ''}>${f.lead}, ${f.week}</option>`).join('')}</select></label>` : ''}
      <button class="primary">Speichern</button></form>
    ${trialHint()}
    ${leadSection()}
    ${inviteSection()}
    ${installSection()}
    ${garminSection()}
    ${s.mode === 'local' ? '<button class="secondary" id="export">Daten als JSON sichern</button>' : '<button class="secondary" id="out">Abmelden</button>'}
  </section>`;
  $('#profile').onsubmit = e => { e.preventDefault(); guarded(async () => { const f = new FormData(e.target), n = f.get('name').trim(); if (!n) throw Error('Bitte einen Namen angeben.'); await s.setProfile({ name: n, form: f.get('form') === 'woelfin' ? 'woelfin' : undefined }); notice('Gespeichert.'); await reload(); }); };
  bindGarmin(); bindTrial(); bindRequests(); bindInstall(); bindLead();
  if ($('#invite')) $('#invite').onclick = () => guarded(invite);
  if ($('#installHelp')) $('#installHelp').onclick = appHelpDialog;
  if ($('#out')) $('#out').onclick = () => guarded(() => s.logout());
  if ($('#export')) $('#export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(s.exportAll(), null, 2)], { type: 'application/json' }));
    a.download = `laufrudel-${today()}.json`; a.click();
  };
}

// ---------- Anmelden, einladen, freischalten ----------
let gate = 'login', typedMail = '';   // login, reset, sent oder join · Adresse bleibt beim Wechseln stehen
let joining = null;                   // läuft gerade eine Anmeldung samt Anfrage?

function viewGate() {
  const mail = (label = 'E-Mail') => `<label>${label}<input type="email" name="email" autocomplete="username" value="${esc(typedMail)}" required></label>`;
  const page = {
    login: `<h1>Anmelden</h1>${invitedTo() ? '<p class="muted">Du bist zu einem Lauf eingeladen. Melde dich an, dann kannst du zusagen.</p>' : ''}<form id="gateForm" class="form">${mail()}
        <label>Passwort<input type="password" name="password" autocomplete="current-password" required></label>
        <button class="primary">Anmelden</button></form>
      <div class="gatelinks"><button class="link" data-gate="reset">Passwort vergessen?</button><button class="link" data-gate="join">Eingeladen? Konto anlegen</button></div>`,
    reset: `<h1>Neues Passwort</h1><p class="muted">Du bekommst eine E-Mail mit einem Link. Dort vergibst du das neue Passwort.</p>
      <form id="gateForm" class="form">${mail('Deine E-Mail')}<button class="primary">Link schicken</button></form>
      <div class="gatelinks"><button class="link" data-gate="login">Zurück zum Anmelden</button></div>`,
    sent: `<h1>Schau in dein Postfach</h1><p>Gibt es zu <b>${esc(typedMail)}</b> ein Konto, ist der Link jetzt unterwegs.</p>
      <p class="muted">Nichts angekommen? Sieh im Spam-Ordner nach und prüf die Adresse auf Tippfehler.</p>
      <button class="primary wide" data-gate="login">Zum Anmelden</button>
      <div class="gatelinks"><button class="link" data-gate="reset">Adresse ändern oder noch einmal schicken</button></div>`,
    join: `<h1>Ins Rudel kommen</h1><p class="muted">Laufrudel ist ein geschlossener Kreis. Leg dein Konto an, danach schaltet dich die Leitung des Rudels frei.</p>
      <form id="gateForm" class="form"><label>Dein Name im Rudel<input name="name" maxlength="40" autocomplete="name" required></label>${mail()}
        <label>Passwort wählen<input type="password" name="password" autocomplete="new-password" minlength="6" required><small>Mindestens 6 Zeichen.</small></label>
        <button class="primary">Konto anlegen</button></form>
      <div class="gatelinks"><button class="link" data-gate="login">Ich habe schon ein Konto</button></div>`
  }[gate];
  app.innerHTML = `${welcome}<section class="card narrow">${page}</section>`;
  const form = $('#gateForm');
  if ($('#notice').matches(':popover-open')) $('#notice').hidePopover(); // alte Fehlermeldung gehört nicht zur neuen Seite
  app.querySelectorAll('[data-gate]').forEach(b => b.onclick = () => { if (form?.email) typedMail = form.email.value.trim(); gate = b.dataset.gate; viewGate(); });
  if (!form) return;
  form.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(form), button = form.querySelector('.primary');
    typedMail = String(f.get('email')).trim();
    guarded(async () => {
      button.disabled = true;
      try {
        if (gate === 'reset') { await state.store.resetPassword(typedMail); gate = 'sent'; viewGate(); }
        else if (gate === 'join') await join(String(f.get('name')).trim(), typedMail, f.get('password'));
        else await state.store.login(typedMail, f.get('password'));
      } finally { button.disabled = false; }
    });
  };
}

async function join(name, email, password) {
  if (!name) throw Error('Bitte einen Namen angeben.');
  joining = (async () => {
    await state.store.signUp(email, password);
    // Klappt die Anfrage nicht, lässt sie sich auf der Warteseite nachholen
    try { await state.store.requestAccess(name); } catch (e) { console.error(e); }
  })();
  try { await joining; } finally { joining = null; }
}

// Laufende Beobachtungen, jeweils höchstens eine: eigene Freischaltung und Rudel-Liste
const watching = {};
function watch(key, start) { watching[key]?.(); watching[key] = start?.(); }

// Freigeschaltet: Mit dem OK entsteht das Profil, und damit steht man in der Rudel-Liste
function viewAdmitted() {
  const { user, newcomer: name } = state;
  app.innerHTML = `${welcome}<section class="card narrow"><h1>Du bist freigeschaltet, ${esc(name)}!</h1>
    <p>Willkommen im Rudel. Tipp auf OK, dann sehen dich die anderen in der Liste, und es geht los.</p>
    <button class="primary wide" id="admitted">OK</button></section>`;
  $('#admitted').onclick = e => guarded(async () => {
    const button = e.currentTarget; button.disabled = true;
    try { await state.store.setProfile({ name }); if (state.user === user) await enter(true); } finally { button.disabled = false; }
  });
}

// Angemeldet, aber noch nicht freigeschaltet
async function viewWaiting() {
  const uid = state.user.uid;
  app.innerHTML = `${welcome}<section class="card narrow"><p class="empty">Lädt …</p></section>`;
  watch('access', () => state.store.watchAccess(uid, () => { if (state.user?.uid === uid && !state.allowed && !state.newcomer) guarded(() => enter()); }));
  let request = null, blocked = false;
  try { request = await state.store.myRequest(); } catch (e) { console.error(e); blocked = e.code === 'permission-denied'; }
  if (state.user?.uid !== uid || state.allowed || state.newcomer) return; // inzwischen ab- oder freigemeldet
  app.innerHTML = `${welcome}<section class="card narrow">${request
    ? `<h1>Fast geschafft, ${esc(request.name)}</h1><p>Deine Anfrage ist da. Die Leitung des Rudels sieht sie aber erst beim nächsten Öffnen der App. Am schnellsten geht es, wenn du der Person, die dich eingeladen hat, kurz Bescheid gibst. Sobald du freigeschaltet bist, steht es hier.</p>`
    : blocked ? `<h1>Noch nicht freigeschaltet</h1><p>Dein Konto ist angelegt, aber noch nicht im Rudel. Schick diese Kennung an die Person, die dich eingeladen hat:</p><p><code>${esc(uid)}</code></p>`
      : `<h1>Noch nicht freigeschaltet</h1><p>Schick eine Anfrage, dann kann dich die Leitung des Rudels hereinlassen.</p>
        <form id="askForm" class="form"><label>Dein Name im Rudel<input name="name" maxlength="40" autocomplete="name" required></label><button class="primary">Anfrage schicken</button></form>`}
    ${request || blocked ? `<button class="primary wide" id="tell">${icon('share')}Bescheid geben</button>` : ''}
    <div class="actions waitfoot"><button class="secondary" id="recheck">Nochmal prüfen</button><button class="secondary" id="out">Abmelden</button></div></section>`;
  $('#out').onclick = () => guarded(() => state.store.logout());
  if ($('#tell')) $('#tell').onclick = () => guarded(() => shareText(
    `Hallo, ich habe mir ein Konto im Laufrudel angelegt (${request ? `${request.name}, ` : ''}${state.user.email}). Schaltest du mich frei?${request ? '' : ` Meine Kennung: ${uid}`}`,
    location.origin + location.pathname, 'Nachricht kopiert. Füg sie in einen Chat mit der Person ein, die dich eingeladen hat.'));
  $('#recheck').onclick = () => guarded(async () => { if (!await enter() && state.user) notice('Noch nicht freigeschaltet.'); });
  if ($('#askForm')) $('#askForm').onsubmit = e => {
    e.preventDefault(); const name = new FormData(e.target).get('name').trim();
    guarded(async () => { if (!name) throw Error('Bitte einen Namen angeben.'); await state.store.requestAccess(name); await viewWaiting(); });
  };
}

// Eigener Behälter, damit sich die Anfragen auffrischen lassen, ohne die Seite neu zu zeichnen
const requestBox = () => `<div id="requests">${requestHint()}</div>`;
function requestHint() {
  return state.requests.map(r => `<div class="panel hint first"><span><b>${esc(r.name)} möchte ins Rudel</b><small>${esc(r.email)}. Lass nur Leute rein, die du kennst: Sie sehen alle Läufe.</small></span>
    <span class="actions"><button class="primary" data-admit="${esc(r.id)}">Freischalten</button><button class="secondary" data-refuse="${esc(r.id)}">Ablehnen</button></span></div>`).join('');
}
function bindRequests() {
  const find = id => state.requests.find(r => r.id === id);
  const act = (b, fn, text, then) => guarded(async () => { b.disabled = true; try { await fn(); notice(text); then?.(); await reload(); } finally { b.disabled = false; } });
  app.querySelectorAll('[data-admit]').forEach(b => b.onclick = () => { const r = find(b.dataset.admit); act(b, () => state.store.admit(r), `${r.name} ist freigeschaltet.`, () => admittedDialog(r.name)); });
  app.querySelectorAll('[data-refuse]').forEach(b => b.onclick = () => { const r = find(b.dataset.refuse); if (confirm(`Anfrage von ${r.name} (${r.email}) ablehnen?`)) act(b, () => state.store.dropRequest(r.id), 'Anfrage abgelehnt.'); });
}

// Laufrudel verschickt selbst nichts. Ist die App bei der Person zu, erfährt sie es nur über diese Nachricht
function admittedDialog(name) {
  openModal(`${name} ist freigeschaltet`, `<p>Ist die App dort offen, erscheint die Freischaltung von selbst. Sonst gib kurz Bescheid. Nach dem Tipp auf OK steht ${esc(name)} in deiner Rudel-Liste.</p>
    <div class="actions"><button class="primary" id="tellAdmitted">${icon('share')}Bescheid geben</button><button class="secondary" id="admittedDone">Fertig</button></div>`);
  $('#admittedDone').onclick = closeModal;
  $('#tellAdmitted').onclick = () => guarded(() => shareText(`Hallo ${name}, du bist freigeschaltet! Öffne Laufrudel und tipp auf OK, dann bist du im Rudel:`,
    location.origin + location.pathname, 'Nachricht kopiert. Füg sie in einen Chat ein.'));
}

// Rudel leiten: Rolle teilen, weitergeben oder abgeben
function leadSection() {
  if (!state.admin || state.leadsBlocked) return '';
  const me = state.user.uid, others = state.leads.filter(uid => uid !== me);
  const members = Object.keys(state.profiles).filter(uid => !state.leads.includes(uid)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de'));
  return `<h2>Dein Rudel leiten</h2><p class="titleline">${titles(me)}</p>
    <p class="muted">Du schaltest neue Leute frei und rufst unter „Neue Challenge“ Rudel-Challenges aus.${others.length ? ` Mit dir leitet ${esc(new Intl.ListFormat('de').format(others.map(nameOf)))} das Rudel.` : ''}</p>
    ${members.length ? `<form id="leadForm" class="form"><label>Wer soll das Rudel leiten?<select name="uid">${members.map(uid => `<option value="${esc(uid)}">${esc(nameOf(uid))}</option>`).join('')}</select></label>
      <div class="actions"><button class="secondary" value="share">Rolle teilen</button><button class="secondary" value="pass">Rolle weitergeben</button></div></form>` : others.length ? '' : '<p class="small">Sobald jemand im Rudel ist, kannst du die Rolle hier teilen oder weitergeben.</p>'}
    ${others.length ? '<button class="link" id="leadLeave">Meine Rolle abgeben</button>' : ''}
    ${members.length ? `<h2>Mitglieder</h2><ul class="panel roster">${members.map(uid => `<li class="between"><div class="person">${avatar(uid)}<b>${esc(nameOf(uid))}</b></div><button class="link" data-remove="${esc(uid)}" aria-label="${esc(nameOf(uid))} entfernen">Entfernen</button></li>`).join('')}</ul>` : ''}`;
}

// Nachfrage vor dem Entfernen, mit der Zahl der Läufe: So fällt auf, wenn es die falsche Person ist
async function removeDialog(uid) {
  const name = nameOf(uid), { length: runs } = await state.store.runsOf(uid);
  const coming = state.meetups.filter(m => m.owner === uid && m.date >= today()).length;
  openModal(`${name} entfernen?`, `<form id="removeForm" class="form">
    <p>${esc(name)} verliert den Zugang und verschwindet aus der Rudel-Liste.${coming ? ` ${coming === 1 ? 'Eine geplante Verabredung wird' : `${coming} geplante Verabredungen werden`} abgesagt, sag den anderen bitte selbst Bescheid.` : ''}</p>
    <label class="check"><input type="checkbox" name="everything" value="1" checked><span><b>Auch ${runs === 1 ? 'einen Lauf, ' : runs ? `alle ${runs} Läufe, ` : ''}Likes, Kommentare und Trainingsplan löschen</b><small>Das lässt sich nicht rückgängig machen. Ohne Haken bleiben sie unter „Unbekannt“ stehen.</small></span></label>
    <div class="actions"><button class="danger">Aus dem Rudel entfernen</button><button type="button" class="secondary" id="removeCancel">Abbrechen</button></div></form>`);
  $('#removeCancel').onclick = closeModal;
  $('#removeForm').onsubmit = e => {
    e.preventDefault();
    const button = e.target.querySelector('.danger'), everything = new FormData(e.target).has('everything');
    guarded(async () => {
      button.disabled = true; button.textContent = 'Wird entfernt …';
      try { await state.store.removeMember(uid, { from: today(), everything }); } catch (err) {
        throw err.code === 'permission-denied' ? Error(`Das ging nicht. Entweder sind die neuen Firestore-Regeln noch nicht veröffentlicht, oder ${name} leitet das Rudel inzwischen mit.`) : err;
      } finally { button.disabled = false; button.textContent = 'Aus dem Rudel entfernen'; }
      closeModal(); notice(`${name} ist nicht mehr im Rudel.`); await reload();
    });
  };
}
function bindLead() {
  app.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => guarded(() => removeDialog(b.dataset.remove)));
  if ($('#leadForm')) $('#leadForm').onsubmit = e => {
    e.preventDefault();
    const uid = new FormData(e.target).get('uid'), name = nameOf(uid), keep = e.submitter?.value !== 'pass', buttons = e.target.querySelectorAll('button');
    if (!confirm(keep ? `Rolle mit ${name} teilen? Zurücknehmen kannst du das in der App nicht, nur ${name} selbst kann die Rolle wieder abgeben.`
      : `Rolle an ${name} weitergeben? Du kannst danach niemanden mehr freischalten und bekommst die Rolle nur von ${name} zurück.`)) return;
    guarded(async () => {
      buttons.forEach(b => { b.disabled = true; });
      try { await state.store.passLead(uid, keep); } catch (err) {
        throw ['permission-denied', 'not-found'].includes(err.code) ? Error(`Das hat nicht geklappt. Vielleicht hat ${name} keinen Zugang mehr.`) : err;
      } finally { buttons.forEach(b => { b.disabled = false; }); }
      notice(keep ? `${name} leitet das Rudel jetzt mit dir.` : `${name} leitet jetzt das Rudel.`); await reload();
    });
  };
  if ($('#leadLeave')) $('#leadLeave').onclick = () => guarded(async () => {
    if (!confirm('Deine Rolle abgeben? Du kannst danach niemanden mehr freischalten.')) return;
    // Das Rudel soll nie ohne Leitung dastehen
    if (!await state.store.leaveLead()) { await reload(); throw Error('Das ging nicht, gerade hat noch jemand die Rolle abgegeben. Leitet außer dir niemand mehr das Rudel, gib sie zuerst weiter.'); }
    notice('Du hast die Rolle abgegeben.'); await reload();
  });
}

const inviteSection = () => state.admin ? `<h2>Freunde einladen</h2>${requestBox()}
  <p class="muted">Schick den Link weiter. Deine Freunde legen damit ihr Konto an, und du schaltest sie hier frei.</p>
  <button class="secondary wide" id="invite">${icon('share')}Einladung teilen</button>` : '';
const invite = () => shareText('Komm in unser Laufrudel! Leg dir über den Link ein Konto an, dann schalte ich dich frei:',
  `${location.origin}${location.pathname}#einladung`, 'Einladung kopiert. Füg sie in deine Nachricht ein.');

// Am Handy das Teilen-Menü (WhatsApp, SMS …), sonst in die Zwischenablage
async function shareText(text, url, copied) {
  if (navigator.share && touch) { try { await navigator.share({ title: 'Laufrudel', text, url }); } catch (e) { if (e.name !== 'AbortError') throw e; } return; }
  await navigator.clipboard.writeText(`${text} ${url}`); notice(copied);
}

// Zurück in der App: Alle sehen neue Zusagen, Admins neue Anfragen, Wartende ihre Freischaltung, alles ohne Neuladen
let checking = false;
document.addEventListener('visibilitychange', async () => {
  const { user, store } = state;
  if (document.hidden || checking || joining || store?.mode !== 'cloud' || !user) return;
  checking = true;
  try {
    if (state.newcomer) return; // wartet auf das OK
    if (!state.allowed) { await enter(); return; }
    await Promise.all([refreshMeetups(), loadRequests()]);
    // Nur die Anfragen auffrischen: Eingaben und offene Dialoge bleiben, und kein Knopf zeigt auf eine erledigte Anfrage
    if (state.user === user && $('#requests')) { $('#requests').innerHTML = requestHint(); bindRequests(); }
  } catch (e) { console.warn('Nachladen', e); } finally { checking = false; }
});

// ---------- Anleitung ----------
// Rundgang (Schritt für Schritt, öffnet sich nach dem Freischalten) und Seite zum Nachschlagen. Texte in guide.js
const GUIDE_SEEN = 'laufrudel.anleitungGesehen';
const GUIDE_ACTIONS = {
  addRun: () => manualDialog(),
  appHelp: () => appHelpDialog(),
  meetup: () => meetupDialog(),
  wolf: () => wolfDialog(monday(today())),
  recap: () => guarded(recapDialog)
};
const chapters = () => guideChapters({ reactions: !reactions.blocked, meetups: !state.meetupsBlocked, plans: !state.planBlocked, races: !state.racesBlocked, lead: state.admin });
const guidePoints = c => `<p>${c.lead}</p><ul class="guidepoints">${c.points.map(([label, text]) => `<li><b>${label}</b> ${text}</li>`).join('')}</ul>`;
const guideButton = ([label, target], cls) => target.startsWith('#') ? `<a class="button ${cls}" href="${target}">${label}</a>` : `<button class="${cls}" data-guide="${target}">${label}</button>`;

function viewGuide() {
  localStorage.setItem(GUIDE_SEEN, '1');
  const list = chapters(), wanted = route().split('/')[1];
  app.innerHTML = `${banner('Anleitung', 'Alles, was Laufrudel kann, der Reihe nach.', '<button class="primary" id="tour">Rundgang starten</button>')}
    <div class="weeks guide">${list.map((c, i) => `<details class="panel week" id="kapitel-${c.id}"${c.id === wanted || (!wanted && !i) ? ' open' : ''}><summary>
        <span class="daymark recapmark">${icon(c.icon)}</span><span class="wname"><b>${i + 1}. ${c.title}</b></span>${icon('down')}</summary>
      <div class="guidebody">${guidePoints(c)}<div class="actions">${guideButton(c.go, 'secondary')}${c.more ? guideButton(c.more, 'link') : ''}</div></div></details>`).join('')}</div>`;
  $('#tour').onclick = () => tourDialog();
  app.querySelectorAll('[data-guide]').forEach(b => b.onclick = GUIDE_ACTIONS[b.dataset.guide]);
}

// Alle Schritte liegen übereinander, damit die Knöpfe beim Weiterblättern an derselben Stelle bleiben
function tourDialog() {
  localStorage.setItem(GUIDE_SEEN, '1');
  const list = chapters(), name = state.profiles[state.user.uid]?.name;
  const steps = [
    { icon: 'people', title: state.store.mode === 'cloud' && name ? `Willkommen, ${esc(name)}!` : 'Willkommen!', html: `<p>Laufrudel ist euer gemeinsames Lauftagebuch. In ${list.length} kurzen Schritten siehst du, was du hier machen kannst.</p><p class="muted">Keine Zeit? Du kannst jederzeit abbrechen und später weiterlesen.</p>` },
    ...list.map(c => ({ icon: c.icon, title: c.title, html: guidePoints(c) })),
    { icon: 'check', title: 'Das war’s!', html: `<p>Am besten trägst du gleich deinen ersten Lauf ein.</p><p>Die Anleitung findest du jederzeit wieder: über das <span class="help still">?</span> oben rechts im Titelbild jeder Seite, ganz unten in der App und im Konto.</p>` }
  ];
  openModal('So geht Laufrudel', `<div class="toursteps" aria-live="polite">${steps.map(s => `<section class="tourstep"><div class="person"><span class="daymark recapmark">${icon(s.icon)}</span><h3>${s.title}</h3></div>${s.html}</section>`).join('')}</div>
    <div class="tourfoot"><span class="small" id="tourCount"></span><div class="actions"><button class="secondary" id="tourBack">Zurück</button><button class="primary" id="tourNext"></button></div></div>`);
  let at = 0;
  const sections = document.querySelectorAll('.tourstep'), last = steps.length - 1;
  const show = i => {
    at = i; modal.scrollTop = 0;
    sections.forEach((s, n) => s.classList.toggle('on', n === i));
    $('#tourCount').innerHTML = `${i && i < last ? `Schritt ${i} von ${list.length}` : ''}${meter(i / last)}`;
    $('#tourBack').textContent = i === last ? 'Fertig' : i ? 'Zurück' : 'Später';
    $('#tourNext').textContent = i === last ? 'Lauf eintragen' : i ? 'Weiter' : 'Los geht’s';
  };
  // Wer vorher abbricht, erfährt, wo die Anleitung steht
  modal.addEventListener('close', () => { if (at < last) notice('Die Anleitung findest du über das Fragezeichen oben rechts.'); }, { once: true });
  $('#tourBack').onclick = () => at && at < last ? show(at - 1) : closeModal();
  $('#tourNext').onclick = () => at < last ? show(at + 1) : manualDialog();
  show(0); $('#tourNext').focus();
}

function guideHint() {
  if (localStorage.getItem(GUIDE_SEEN)) return '';
  return `<div class="panel hint first"><span><b>Neu im Rudel?</b><small>Der Rundgang zeigt dir der Reihe nach, was Laufrudel kann.</small></span>
    <span class="actions"><button class="primary" id="guideStart">Rundgang starten</button><button class="secondary" id="guideOff">Ausblenden</button></span></div>`;
}
function bindGuideHint() {
  if (!$('#guideStart')) return;
  $('#guideStart').onclick = () => { tourDialog(); render(); };
  $('#guideOff').onclick = () => { localStorage.setItem(GUIDE_SEEN, '1'); render(); notice('Die Anleitung findest du über das Fragezeichen oben rechts.'); };
}

// ---------- Als App aufs Handy ----------
const HINT_OFF = 'laufrudel.installHinweisAus';
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iphone = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const canInstallShare = () => /Android/.test(navigator.userAgent); // Teilen an Web-Apps kann nur Android, nicht iOS
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (state.allowed && !modal.open && ['feed', 'konto'].includes(route())) render(); });
addEventListener('appinstalled', () => { installPrompt = null; localStorage.setItem(HINT_OFF, '1'); notice('Laufrudel liegt jetzt auf deinem Startbildschirm.'); if (state.allowed) render(); });

const installSteps = () => iphone ? `<ol class="steps"><li>Öffne diese Seite in Safari.</li><li>Tipp auf „Teilen“. Siehst du das Symbol nicht, tipp zuerst auf die Seitenmenü-Taste neben der Adresse.</li>
    <li>Wähl „Zum Home-Bildschirm“, lass „Als Web-App öffnen“ an und tipp auf „Hinzufügen“.</li></ol><p class="small">Beim ersten Öffnen meldest du dich noch einmal an.</p>`
  : installPrompt ? '' : '<p>Öffne im Browser das Menü (drei Punkte) und wähl „App installieren“ oder „Zum Startbildschirm hinzufügen“. Am besten klappt es mit Chrome.</p>';
const installButton = () => installPrompt ? '<button class="primary" data-install>App installieren</button>' : '';

function installHint() {
  if (!touch || installed || localStorage.getItem(HINT_OFF)) return '';
  return `<div class="panel hint first"><span><b>Leg dir Laufrudel aufs Handy</b><small>Als Symbol auf dem Startbildschirm, ohne App Store.</small></span>
    <span class="actions">${installButton() || '<button class="primary" id="installHow">So geht’s</button>'}<button class="secondary" id="installOff">Ausblenden</button></span></div>`;
}
const installSection = () => `<h2>App aufs Handy</h2>${installed ? '<p class="muted">Du nutzt Laufrudel schon als App.</p>'
  : touch ? installSteps() + installButton() : '<p class="muted">Öffne Laufrudel auf dem Handy und geh dort auf „Konto“. Da steht, wie du das Symbol auf den Startbildschirm legst.</p>'}
  <button class="link" id="installHelp">Läufe aus anderen Lauf-Apps übernehmen</button>`;
function bindInstall() {
  app.querySelectorAll('[data-install]').forEach(b => b.onclick = () => guarded(async () => {
    const prompt = installPrompt; installPrompt = null; await prompt.prompt(); await prompt.userChoice; render();
  }));
  if ($('#installHow')) $('#installHow').onclick = () => openModal('Laufrudel aufs Handy', installSteps());
  if ($('#installOff')) $('#installOff').onclick = () => { localStorage.setItem(HINT_OFF, '1'); render(); };
}

// ---------- Von einer Lauf-App geteilt (Android) ----------
async function openShared() {
  if (route() !== 'teilen') return;
  history.replaceState(null, '', '#feed'); render();
  const shared = await takeShared();
  if (!shared) { notice('Es kam nichts an. Versuch es bitte noch einmal.', true); return; }
  if (shared.file && !shared.file.type.startsWith('image/')) await importDialog(shared.file);
  else manualDialog(shared);
}

// ---------- Probemodus und Umzug ----------
// Auf GitHub Pages ohne Firebase-Konfiguration ist die falsche Fassung online: Alles bliebe unbemerkt nur in diesem Browser
const wrongBuild = () => !config && location.hostname.endsWith('.github.io') ? `<p class="warn first"><b>Die App läuft gerade nur im Probemodus.</b> Deine Läufe bleiben in diesem Browser, das Rudel sieht sie nicht.
  Abhilfe: in GitHub unter <a href="https://github.com/crsOne72/laufrudel/settings/pages" target="_blank" rel="noopener">Settings → Pages</a> bei „Source“ <b>GitHub Actions</b> wählen und die App neu veröffentlichen.</p>` : '';

function trialHint() {
  const t = state.store?.mode === 'cloud' ? trialData() : null;
  if (!t) return '';
  const parts = [t.runs.length && `${t.runs.length} ${t.runs.length === 1 ? 'Lauf' : 'Läufe'}`, t.plan && 'Trainingsplan', t.races.length && `${t.races.length} Rennen`, t.challenges.length && `${t.challenges.length} ${t.challenges.length === 1 ? 'Challenge' : 'Challenges'}`].filter(Boolean);
  return `<div class="panel hint first"><span><b>In diesem Browser liegen noch Daten aus dem Probemodus</b><small>${parts.join(', ')}. Übernimm sie nur, wenn es deine sind: Läufe, Rennen und Challenges sieht dann das Rudel.</small></span><button class="primary" id="trialMove">In mein Konto übernehmen</button></div>`;
}
function bindTrial() {
  const btn = $('#trialMove');
  if (btn) btn.onclick = () => guarded(async () => { btn.disabled = true; try { await moveTrial(); } finally { btn.disabled = false; } });
}
// Doppelt klicken oder nach einem Abbruch wiederholen ist ungefährlich: Vorhandenes wird übersprungen
async function moveTrial() {
  const s = state.store, me = state.user.uid, blocked = [];
  const rest = trialRest(trialData(), { runs: await s.runsOf(me), challenges: state.challenges, races: state.races, plan: state.plan });
  const attempt = async (label, fn) => { try { await fn(); } catch (e) { if (e.code !== 'permission-denied') throw e; blocked.push(label); } };
  const tracks = await trackSource(false, 0, () => {});
  for (const r of rest.runs) await tracks.save(r, r.track);
  for (const { run, track } of rest.tracks) if (!tracks.problem()) await tracks.save(run, track);
  // Lehnen die Regeln Strecken noch ab, bleibt der Umzug offen und holt sie beim nächsten Mal nach
  if (tracks.problem()) blocked.push('Strecken');
  if (rest.challenges.length) await attempt('Challenges', async () => { for (const c of rest.challenges) await s.saveChallenge(cleanChallenge({ ...c, id: undefined, owner: me, participants: c.participants.length ? [me] : [] })); });
  if (rest.races.length) await attempt('Rennen', async () => {
    for (const r of rest.races) {
      const id = await s.saveRace(cleanRace({ ...r, id: undefined, entries: {} })), dist = r.entries?.lokal;
      if (dist != null) await s.setRaceEntry(id, dist);
    }
  });
  if (rest.plan) await attempt('Trainingsplan', () => s.savePlan(rest.plan));
  garmin.adoptTrialKey();
  if (!blocked.length) markTrialMoved();
  await reload();
  if (blocked.length) openModal('Noch nicht alles übernommen', `<p class="warn">Noch nicht freigeschaltet: ${blocked.join(', ')}. Bitte die aktuellen <a href="https://github.com/crsOne72/laufrudel/blob/main/firestore.rules" target="_blank" rel="noopener">Firestore-Regeln</a> veröffentlichen und noch einmal übernehmen.</p>`);
  else notice('Alles in dein Konto übernommen.');
}

// ---------- Garmin im Konto ----------
function garminSection() {
  const g = garmin.settings(), d = garmin.daysLeft(g), range = garmin.defaultRange(g);
  return `<h2>Garmin</h2>
    <p class="muted">Leg in <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener">Garmin Connect → Personal API Key</a> einen Schlüssel an und trag ihn hier ein.
    Er wird nur in diesem Browser gespeichert, nicht im Rudel.</p>
    <details class="helper" ${g?.lastSync ? '' : 'open'}><summary>Garmin-Helfer starten (einmal pro Sitzung)</summary>
      <p>Garmin erlaubt keine Abrufe direkt von Webseiten. Deshalb läuft ein kleiner Helfer auf deinem Rechner, der nur die Abrufe an Garmin weiterreicht und nichts speichert.${SHOW_TRACKS ? ' Fehlen die Strecken auf deinen Laufkarten, lade ihn einmal neu herunter.' : ''}</p>
      ${helperSteps}
      <p>Dann hier „Läufe abrufen“ oder in der Übersicht „Garmin abrufen“ klicken. Fragt der Browser nach Zugriff auf lokale Geräte, bitte erlauben.</p>
    </details>
    <form id="garminForm" class="form">
      <label>Schlüssel<input type="password" name="key" autocomplete="off" placeholder="${g?.key ? 'gespeichert – zum Ändern neu eintragen' : 'Personal API Key'}" ${g?.key ? '' : 'required'}></label>
      <label>Gültig bis (wie in Garmin Connect gewählt)<input type="date" name="expires" value="${esc(g?.expires || '')}"></label>
      <div class="actions"><button class="primary">Speichern</button>${g?.key ? '<button type="button" class="secondary" id="garminForget">Schlüssel entfernen</button>' : ''}</div>
    </form>
    ${g?.key ? `<p class="muted">${d == null ? 'Kein Ablaufdatum hinterlegt.' : d < 0 ? 'Schlüssel abgelaufen.' : `Läuft in ${d} Tag(en) ab.`}${g.lastSync ? ` Zuletzt abgerufen bis ${fmtDate(g.lastSync)}.` : ''}</p>
    <form id="garminFetch" class="form inline">
      <label>Von<input type="date" name="from" value="${range.from}" required></label>
      <label>Bis<input type="date" name="to" value="${range.to}" required></label>
      <button class="secondary">Läufe abrufen</button>
    </form>` : ''}`;
}

function bindGarmin() {
  const form = $('#garminForm');
  if (!form) return;
  form.onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = new FormData(form), old = garmin.settings();
      const key = String(f.get('key') || '').trim() || old?.key;
      if (!key) throw Error('Bitte den Schlüssel eintragen.');
      garmin.saveSettings({ key, expires: f.get('expires') || null, lastSync: key === old?.key ? old?.lastSync : null });
      notice('Garmin-Schlüssel gespeichert.'); render();
    });
  };
  if ($('#garminForget')) $('#garminForget').onclick = () => { garmin.saveSettings(null); notice('Schlüssel entfernt.'); render(); };
  if ($('#garminFetch')) $('#garminFetch').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    guarded(() => syncGarmin({ from: f.get('from'), to: f.get('to') }));
  };
}

// ---------- Start ----------
document.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => { location.hash = b.dataset.nav; });
$('#addRun').onclick = () => manualDialog();
$('#close').onclick = closeModal;
addEventListener('hashchange', () => { openInvitation(); render(); scrollTo(0, 0); if (page() === 'anleitung') $(`#kapitel-${CSS.escape(route().split('/')[1] || '')}`)?.scrollIntoView(); if (state.allowed) guarded(openMeetupLink); });

// Einladungslink: gleich zum Konto-Anlegen
function openInvitation() {
  if (route() !== 'einladung') return;
  gate = 'join'; history.replaceState(null, '', '#feed');
}

// Prüft die Freigabe des angemeldeten Kontos und lädt die App. false, wenn sie noch fehlt.
// Neu Freigeschaltete sehen zuerst viewAdmitted, nach ihrem OK geht es mit welcomed = true weiter.
async function enter(welcomed = false) {
  const { user, store } = state, [access, known] = await Promise.all([store.access(user.uid), store.hasProfile(user.uid)]);
  if (state.user !== user) return false; // inzwischen abgemeldet
  const newcomer = access.allowed && !known && access.name || null;
  Object.assign(state, { allowed: access.allowed && !newcomer, admin: access.admin, newcomer });
  if (!access.allowed) return false;
  watch('access');
  if (newcomer) { render(); return true; }
  await reload();
  if (state.user !== user) return false;
  if (store.watchProfiles) watch('profiles', () => store.watchProfiles(p => { if (state.user === user) profilesChanged(p); }));
  if (!state.profiles[user.uid]) { location.hash = 'konto'; notice('Willkommen! Bitte zuerst einen Anzeigenamen festlegen.'); }
  await openShared(); await openMeetupLink();
  // Neu freigeschaltet: Rundgang. Wer über eine Einladung oder „Teilen“ kommt, findet ihn danach in der Übersicht
  if (welcomed && state.user === user) { if (modal.open) notice(`Willkommen im Rudel, ${access.name}!`); else { tourDialog(); if (route() === 'feed') render(); } }
  return true;
}

// Nötig fürs Teilen aus anderen Apps. Zwischengespeichert wird nichts, damit immer die neueste Fassung läuft.
navigator.serviceWorker?.register('./sw.js').catch(e => console.warn('Service Worker', e));

guarded(async () => {
  openInvitation(); render();
  state.store = await createStore(config);
  state.store.onUser(user => guarded(async () => {
    watch('access'); watch('profiles');
    Object.assign(state, { user, allowed: false, newcomer: null, admin: false, requests: [], leads: [], leadsBlocked: false });
    Object.assign(reactions, { byRun: new Map(), fresh: new Set(), blocked: false }); reactions.turn++;
    garmin.setUser(user?.uid);
    if (user && joining) await joining.catch(() => {});
    if (state.user !== user) return;
    if (!user) { closeModal(); render(); return; }
    gate = 'login';
    if (!await enter() && state.user === user) render();
  }));
});
