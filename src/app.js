import config from '../firebase-config.js';
import { createStore } from './store.js';
import { readFile } from './importer.js';
import * as garmin from './garmin.js';
import {
  cleanRun, editRun, cleanChallenge, sameActivity, byNewest, progress, hmSeries, monday,
  challengeSpan, KINDS, today, add, fmtDate, km, clock, paceClock, seconds,
  weeklyVolume, monthlyVolume, paceTrend, bestTimes, bestPaces, peaks, dateOf,
  shortClock, weekRange, runTitle, initials, weekSummary, challengePhase
} from './model.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app'), modal = $('#modal');

// runs: Feed (begrenzt) · challengeRuns: alle Läufe im Zeitraum der Challenges
// weekRuns: Läufe aller Mitglieder in dieser und den vier Wochen davor (Wochenübersicht, Rudel)
// myRuns: alle eigenen Läufe für die Analytik, erst beim Öffnen geladen (null = noch nicht)
const state = { store: null, user: null, allowed: false, profiles: {}, runs: [], challengeRuns: [], weekRuns: [], challenges: [], myRuns: null };
const PAGE = 10;
const feed = { owner: 'all', limit: PAGE };
const nameOf = uid => state.profiles[uid]?.name || 'Unbekannt';
const isMine = x => x.owner === state.user?.uid;

function notice(text, bad = false) {
  const n = $('#notice'); n.textContent = text; n.className = bad ? 'bad' : '';
  // Als Popover liegt die Meldung auch über einem offenen Dialog
  if (n.matches(':popover-open')) n.hidePopover();
  n.showPopover();
  clearTimeout(notice.t); notice.t = setTimeout(() => n.hidePopover(), 4000);
}
async function guarded(fn) {
  try { await fn(); } catch (e) { console.error(e); notice(e.message || String(e), true); }
}
function openModal(title, html) { $('#modalTitle').textContent = title; $('#body').innerHTML = html; if (!modal.open) modal.showModal(); modal.scrollTop = 0; }
const closeModal = () => modal.close();

// ---------- Bausteine ----------
const ICONS = {
  trophy: 'M7 3H17V9C17 17 7 17 7 9ZM7 5H3V7Q3 12 8 12M17 5H21V7Q21 12 16 12M12 15V20M7 21H17',
  plus: 'M12 5V19M5 12H19', down: 'm6 9 6 6 6-6', pulse: 'M2 12H7L10 3L14 21L17 12H22',
  filter: 'M3 7H8M12 7H21M3 17H13M17 17H21M8 5H12V9H8ZM13 15H17V19H13Z',
  people: 'M16 21V19Q16 15 12 15H6Q2 15 2 19V21M13 7A4 4 0 1 1 5 7A4 4 0 1 1 13 7M17 3Q23 7 17 11M19 15Q22 16 22 21',
  edit: 'M4 20H8L20 8L16 4L4 16ZM13 7L17 11', sync: 'M20 11A8 8 0 0 0 5 8M4 4V8H8M4 13A8 8 0 0 0 19 16M20 20V16H16'
};
const icon = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
const n1 = n => km(+n.toFixed(1));
// Farbe hängt an der UID und bleibt deshalb auch bei Namensänderungen gleich
const avatar = uid => `<span class="avatar a${[...String(uid)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6}" aria-hidden="true">${esc(initials(state.profiles[uid]?.name))}</span>`;
const you = uid => uid === state.user?.uid ? ' (du)' : '';
const meter = (share, cls = '') => `<span class="meter ${cls}"><i style="width:${(Math.min(1, share) * 100).toFixed(1)}%"></i></span>`;
const banner = (title, text, actions = '') => `<section class="hero slim"><div><h1><i class="slash"></i>${title}</h1><p>${text}</p></div>${actions ? `<div class="actions">${actions}</div>` : ''}</section>`;

// ---------- Laden ----------
async function reload() {
  const week = monday(today());
  const [profiles, runs, challenges, weekRuns] = await Promise.all([
    state.store.profiles(), state.store.runs(), state.store.challenges(), state.store.runsBetween(add(week, -28), add(week, 6))
  ]);
  const span = challengeSpan(challenges);
  const challengeRuns = span ? await state.store.runsBetween(span.from, span.to) : [];
  Object.assign(state, { profiles, runs: runs.sort(byNewest), challengeRuns, weekRuns, challenges, myRuns: null });
  render();
}

// ---------- Ansichten ----------
const views = { feed: viewFeed, challenges: viewChallenges, analytik: viewAnalytics, konto: viewAccount };
const route = () => (location.hash.slice(1) || 'feed');

function render() {
  const r = route();
  document.querySelectorAll('[data-nav]').forEach(b => {
    b.classList.toggle('active', b.dataset.nav === r);
    b.dataset.nav === r ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  });
  const member = !!(state.user && state.allowed);
  document.body.classList.toggle('guest', !member);
  $('.account').innerHTML = member ? avatar(state.user.uid) + icon('down') : '';
  $('#mode').textContent = state.store?.mode === 'cloud' ? 'Rudel-Modus (Firebase)' : 'Probemodus: nur dieser Browser';
  if (!state.user || !state.allowed) return viewAccount();
  (views[r] || viewFeed)();
}

function dayName(date) {
  if (date === today()) return 'Heute';
  if (date === add(today(), -1)) return 'Gestern';
  return fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function runCard(r) {
  const metric = (label, value, unit = '') => `<div><small>${label}</small><b>${value}${unit ? ` <span>${unit}</span>` : ''}</b></div>`;
  return `<li class="run panel">
    <div class="between"><div class="person">${avatar(r.owner)}<div><b>${esc(nameOf(r.owner))}${you(r.owner)}</b>
      <span class="small">${dayName(r.date)} · ${esc(r.source)}${r.edited ? ' · <span title="nachträglich korrigiert">bearbeitet</span>' : ''}</span></div></div>
      ${isMine(r) ? `<button class="iconbtn" data-edit-run="${esc(r.id)}" aria-label="Lauf bearbeiten oder löschen" title="Bearbeiten oder löschen">${icon('edit')}</button>` : ''}</div>
    <h3>${runTitle(r)}</h3>
    <div class="metrics">${metric('Distanz', km(r.km), 'km')}${metric('Pace', r.duration ? paceClock(r.duration / r.km) : '—', r.duration ? '/km' : '')}${metric('Zeit', shortClock(r.duration))}${r.hr ? metric('Ø Puls', r.hr, 'bpm') : ''}${r.up ? metric('Anstieg', r.up, 'm') : ''}</div>
    ${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}
  </li>`;
}

function weekHero() {
  const w = weekSummary(state.weekRuns.filter(isMine)), share = w.avg ? w.km / w.avg : 0;
  return `<section class="hero week"><div>
    <div class="weekline"><h1 class="eyebrow"><i class="slash"></i>Deine Woche</h1><span class="date">${weekRange(w.key)}</span></div>
    <div class="distance">${n1(w.km)}<span>km</span></div>
    <div class="summary"><div><b>${w.runs}</b><small>${w.runs === 1 ? 'Lauf' : 'Läufe'}</small></div><div><b>${w.duration ? clock(w.duration) : '—'}</b><small>Laufzeit</small></div><div><b>${w.pace ? paceClock(w.pace) + ' /km' : '—'}</b><small>Ø Pace</small></div></div>
    ${w.avg ? `<div class="goal"><div class="between"><span>Dein 4-Wochen-Schnitt: ${n1(w.avg)} km</span><b>${Math.floor(share * 100)} %</b></div>${meter(share)}</div>` : ''}
  </div></section>`;
}

function roster() {
  const week = monday(today()), sums = Object.fromEntries(Object.keys(state.profiles).map(uid => [uid, 0]));
  for (const r of state.weekRuns) if (monday(r.date) === week) sums[r.owner] = (sums[r.owner] || 0) + r.km;
  return `<ul class="panel roster">${Object.entries(sums).sort((a, b) => b[1] - a[1] || nameOf(a[0]).localeCompare(nameOf(b[0]), 'de'))
    .map(([uid, sum]) => `<li class="between"><div class="person">${avatar(uid)}<b>${esc(nameOf(uid))}${you(uid)}</b></div><b>${n1(sum)} km</b></li>`).join('')}</ul>`;
}

function viewFeed() {
  const owners = [...new Set(state.runs.map(r => r.owner))].filter(uid => uid !== state.user.uid).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de'));
  if (feed.owner !== 'all' && feed.owner !== state.user.uid && !owners.includes(feed.owner)) feed.owner = 'all';
  const runs = state.runs.filter(r => feed.owner === 'all' || r.owner === feed.owner);
  const open = state.challenges.filter(c => challengePhase(c).phase !== 'over').sort(byStart);
  const joined = open.filter(isIn), shown = (joined.length ? joined : open).slice(0, 2);
  const option = (value, label) => `<option value="${esc(value)}"${feed.owner === value ? ' selected' : ''}>${esc(label)}</option>`;
  app.innerHTML = `${weekHero()}${garminReminder()}
    <div class="columns">
      <section class="col-challenges"><div class="sectionhead"><h2>${icon('trophy')}Challenges</h2><a class="more" href="#challenges">Alle ansehen</a></div>
        ${shown.length ? `<div class="chlist">${shown.map(challengeCard).join('')}</div>` : '<p class="panel empty">Gerade läuft keine Challenge.</p>'}</section>
      <section class="col-feed"><div class="sectionhead"><h2>${icon('pulse')}Rudel-Feed</h2><div class="actions">
          ${garmin.settings()?.key ? `<button class="secondary sync" id="garminSync" aria-label="Von Garmin abrufen" title="Von Garmin abrufen">${icon('sync')}<span>Garmin abrufen</span></button>` : ''}
          <label class="filter">${icon('filter')}<select id="filter" aria-label="Läufe filtern">${option('all', 'Alle Läufe')}${option(state.user.uid, 'Meine Läufe')}${owners.map(uid => option(uid, nameOf(uid))).join('')}</select>${icon('down')}</label></div></div>
        ${runs.length ? `<ul class="feed">${runs.slice(0, feed.limit).map(runCard).join('')}</ul>`
          : `<p class="panel empty">${state.runs.length ? 'Keine Läufe in dieser Auswahl.' : 'Noch keine Läufe. Trag deinen ersten Lauf ein oder importiere eine Garmin-Datei (FIT, TCX, GPX oder die Aktivitäten-CSV aus Garmin Connect).'}</p>`}
        ${runs.length > feed.limit ? '<button class="secondary wide" id="moreRuns">Weitere Läufe anzeigen</button>' : ''}</section>
      <section class="col-roster"><div class="sectionhead"><h2>${icon('people')}Dein Rudel</h2><small>Diese Woche</small></div>${roster()}</section>
    </div>`;
  if ($('#garminSync')) $('#garminSync').onclick = () => guarded(() => syncGarmin());
  $('#filter').onchange = e => { Object.assign(feed, { owner: e.target.value, limit: PAGE }); render(); $('#filter').focus(); };
  if ($('#moreRuns')) $('#moreRuns').onclick = () => {
    const first = feed.limit; feed.limit += PAGE * 2; render();
    // Fokus auf den ersten neuen Lauf, damit man mit der Tastatur dort weiterliest
    const next = app.querySelectorAll('.run')[first]; if (next) { next.tabIndex = -1; next.focus({ preventScroll: true }); }
  };
  app.querySelectorAll('[data-edit-run]').forEach(b => b.onclick = () => { const r = state.runs.find(x => x.id === b.dataset.editRun && isMine(x)); if (r) editDialog(r); });
  bindChallenges();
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
    <label>Datum<input type="date" name="date" value="${esc(r.date)}" required></label>
    <label>Distanz (km)<input name="km" inputmode="decimal" value="${esc(String(r.km).replace('.', ','))}" required></label>
    <label>Dauer<input name="duration" value="${r.duration ? clock(r.duration) : ''}" placeholder="52:30 oder 1:52:30"></label>
    <label>Ø Puls<input name="hr" inputmode="numeric" value="${esc(r.hr ?? '')}" placeholder="optional"></label>
    <label>Höhenmeter<input name="up" inputmode="numeric" value="${esc(r.up ?? '')}" placeholder="optional"></label>
    <label>Notiz<input name="note" maxlength="500" value="${esc(r.note ?? '')}" placeholder="optional"></label>
    <div class="actions"><button class="primary">Speichern</button><button type="button" class="danger" id="editDelete">Lauf löschen</button></div></form>`);
  $('#editDelete').onclick = () => guarded(() => deleteRun(r));
  $('#editForm').onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = new FormData(e.target), num = k => String(f.get(k)).trim().replace(',', '.');
      const changed = editRun(r, { date: f.get('date'), km: num('km'), duration: seconds(String(f.get('duration')).trim()), hr: num('hr'), up: num('up'), note: String(f.get('note')).trim() });
      if (!changed) { closeModal(); notice('Keine Änderung.'); return; }
      await state.store.saveRun(changed); closeModal(); notice('Lauf aktualisiert.'); await reload();
    });
  };
}

function manualDialog() {
  openModal('Lauf eintragen', `<form id="runForm" class="form">
    <label>Datum<input type="date" name="date" value="${today()}" required></label>
    <label>Distanz (km)<input name="km" inputmode="decimal" placeholder="10,5" required></label>
    <label>Dauer<input name="duration" placeholder="52:30 oder 1:52:30"></label>
    <label>Notiz<input name="note" maxlength="500" placeholder="optional"></label>
    <button class="primary">Lauf speichern</button></form>
    <h3>Oder übernehmen</h3>
    <div class="importers"><label class="button secondary" tabindex="0">Datei importieren<input type="file" id="file" accept=".fit,.tcx,.gpx,.csv" hidden></label>
      ${garmin.settings()?.key ? '<button class="secondary" id="dialogSync">Von Garmin abrufen</button>' : '<a class="button secondary" id="garminSetup" href="#konto">Garmin einrichten</a>'}</div>
    <p class="muted small">FIT, TCX, GPX oder die Aktivitäten-CSV aus Garmin Connect.</p>`);
  const file = $('#file');
  file.onchange = () => { const chosen = file.files[0]; file.value = ''; guarded(() => importDialog(chosen)); };
  file.parentElement.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
  if ($('#dialogSync')) $('#dialogSync').onclick = () => { closeModal(); guarded(() => syncGarmin()); };
  if ($('#garminSetup')) $('#garminSetup').onclick = closeModal;
  $('#runForm').onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = new FormData(e.target);
      const run = cleanRun({ date: f.get('date'), km: String(f.get('km')).replace(',', '.'), duration: seconds(f.get('duration')), note: f.get('note'), source: 'manuell' });
      await state.store.saveRun(run); closeModal(); notice('Lauf gespeichert.'); await reload();
    });
  };
}

// Hinweis, wenn der Garmin-Schlüssel bald abläuft (Garmin erlaubt höchstens ein Jahr)
function garminReminder() {
  const d = garmin.daysLeft();
  if (d == null || d > 14) return '';
  return `<p class="warn">${d < 0 ? 'Dein Garmin-Schlüssel ist abgelaufen.' : `Dein Garmin-Schlüssel läuft in ${d} Tag(en) ab.`}
    Leg in <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener">Garmin Connect</a> einen neuen an und trag ihn unter <a href="#konto">Konto</a> ein.</p>`;
}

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
  const fresh = runs.filter(r => !mine.some(m => sameActivity(m, r) || (!r.start && m.date === r.date && Math.abs(m.km - r.km) < 0.05)));
  const dupes = runs.length - fresh.length;
  openModal(title, `
    <p>${runs.length} Lauf/Läufe erkannt${dupes ? `, davon ${dupes} schon vorhanden` : ''}${skipped.length ? `. ${skipped.length} Zeile(n) übersprungen (kein Lauf oder unvollständig)` : ''}.</p>
    ${fresh.length ? `<ul class="preview">${fresh.slice(0, 50).map(r => `<li>${fmtDate(r.date)} · ${km(r.km)} km · ${clock(r.duration)}${r.estimated ? ' (GPS-Schätzung)' : ''}</li>`).join('')}</ul>
    ${fresh.length > 50 ? `<p class="muted">… und ${fresh.length - 50} weitere</p>` : ''}
    <button class="primary" id="doImport">${fresh.length} übernehmen</button>` : '<p>Nichts Neues zu übernehmen.</p>'}`);
  const btn = $('#doImport');
  if (!btn) onDone();
  if (btn) btn.onclick = () => guarded(async () => {
    btn.disabled = true;
    for (const r of fresh) await state.store.saveRun(cleanRun(r));
    onDone();
    closeModal(); notice(`${fresh.length} Lauf/Läufe importiert.`); await reload();
  });
}

const byStart = (a, b) => a.from.localeCompare(b.from) || a.title.localeCompare(b.title, 'de');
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

function challengeCard(c) {
  const unit = KINDS[c.kind].unit, me = state.user.uid, joined = isIn(c);
  // Eigener Stand auch ohne Teilnahme, damit man sieht, wie weit man schon wäre
  const p = progress({ ...c, participants: [me] }, state.challengeRuns)[0];
  const team = c.participants.slice(0, 5), more = c.participants.length - team.length;
  return `<article class="panel challenge k-${c.kind}">
    ${badge(c)}
    <div class="ctitle"><button data-open-ch="${esc(c.id)}">${esc(c.title)}</button><span class="small">${KINDS[c.kind].label}${c.minKm ? ` ab ${km(+c.minKm.toFixed(1))} km` : ''}</span></div>
    <div class="between cprogress"><span><strong>${km(p.value)}</strong> / ${km(c.target)} ${unit}</span><b>${p.done && joined ? '✓ Geschafft' : Math.floor(p.share * 100) + ' %'}</b></div>
    ${meter(p.share)}
    <div class="between chfoot"><span class="stack" role="img" aria-label="${c.participants.length} dabei">${team.map(avatar).join('')}${more > 0 ? `<small>+${more}</small>` : ''}</span>
      <span class="small">${phaseText(c)}</span>
      ${joined || challengePhase(c).phase === 'over' ? '' : `<button class="primary" data-join="${esc(c.id)}">Mitmachen</button>`}</div></article>`;
}

function bindChallenges() {
  const byId = id => state.challenges.find(c => c.id === id);
  app.querySelectorAll('[data-open-ch]').forEach(b => b.onclick = () => challengeDetails(byId(b.dataset.openCh)));
  app.querySelectorAll('[data-join]').forEach(b => b.onclick = () => participate(byId(b.dataset.join), true));
}
const participate = (c, on) => guarded(async () => {
  await state.store.setParticipation(c.id, on); closeModal(); notice(on ? 'Du bist dabei!' : 'Du bist ausgestiegen.'); await reload();
});

function challengeDetails(c) {
  const unit = KINDS[c.kind].unit, joined = isIn(c);
  const rows = progress(c, state.challengeRuns).map(p => `<li><div class="between"><div class="person">${avatar(p.uid)}<b>${esc(nameOf(p.uid))}${you(p.uid)}${p.done ? ' ✓' : ''}</b></div>
    <small>${km(p.value)} / ${km(c.target)} ${unit}</small></div>${meter(p.share)}</li>`).join('');
  openModal(c.title, `<div class="chhead">${badge(c)}<div><b>${km(c.target)} ${unit}${c.minKm ? ` ab ${km(c.minKm)} km` : ''}</b>
      <span class="small">${longDate(c.from)} – ${longDate(c.to)}<br>${phaseText(c)} · von ${esc(nameOf(c.owner))}</span></div></div>
    ${c.description ? `<p>${esc(c.description)}</p>` : ''}
    <h3>Fortschritt im Rudel</h3><ul class="progress k-${c.kind}">${rows || '<li class="muted">Noch niemand dabei.</li>'}</ul>
    <div class="actions">${joined ? '' : '<button class="primary" id="chJoin">Mitmachen</button>'}
      ${isMine(c) ? '<button class="danger" id="chDelete">Challenge löschen</button>' : joined ? '<button class="secondary" id="chLeave">Aussteigen</button>' : ''}</div>`);
  if ($('#chJoin')) $('#chJoin').onclick = () => participate(c, true);
  if ($('#chLeave')) $('#chLeave').onclick = () => participate(c, false);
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
  if (!hasHm) $('#hm').onclick = () => guarded(async () => { await state.store.saveChallenge(hmSeries(state.user.uid)); notice('12-HM-Serie angelegt.'); await reload(); });
  $('#newCh').onclick = challengeDialog;
  bindChallenges();
}

function challengeDialog() {
  openModal('Neue Challenge', `<form id="chForm" class="form">
    <label>Name<input name="title" maxlength="80" required placeholder="z. B. 100 km im Januar"></label>
    <label>Art<select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v.label} (${v.unit})</option>`).join('')}</select></label>
    <label>Ziel<input name="target" inputmode="decimal" required placeholder="100"></label>
    <label>Zählt ab km (optional)<input name="minKm" inputmode="decimal" placeholder="0"></label>
    <label>Von<input type="date" name="from" value="${today()}" required></label>
    <label>Bis<input type="date" name="to" value="${add(today(), 30)}" required></label>
    <label>Beschreibung<textarea name="description" maxlength="500" rows="3"></textarea></label>
    <button class="primary">Anlegen</button></form>`);
  $('#chForm').onsubmit = e => {
    e.preventDefault();
    guarded(async () => {
      const f = Object.fromEntries(new FormData(e.target));
      const c = cleanChallenge({ ...f, target: f.target.replace(',', '.'), minKm: (f.minKm || '0').replace(',', '.'), owner: state.user.uid, participants: [state.user.uid] });
      await state.store.saveChallenge(c); closeModal(); notice('Challenge angelegt.'); await reload();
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
  if (s.mode === 'cloud' && !state.user) {
    app.innerHTML = `${welcome}<section class="card narrow"><h1>Anmelden</h1>
      <p class="muted">Laufrudel ist ein geschlossener Kreis. Zugang gibt es nur per Einladung.</p>
      <form id="login" class="form">
        <label>E-Mail<input type="email" name="email" autocomplete="username" required></label>
        <label>Passwort<input type="password" name="password" autocomplete="current-password" required></label>
        <button class="primary">Anmelden</button> <button type="button" class="link" id="reset">Passwort vergessen</button>
      </form></section>`;
    $('#login').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); guarded(() => s.login(f.get('email'), f.get('password'))); };
    $('#reset').onclick = () => guarded(async () => { const m = $('[name=email]').value; if (!m) throw Error('Bitte zuerst die E-Mail eintragen.'); await s.resetPassword(m); notice('E-Mail zum Zurücksetzen verschickt.'); });
    return;
  }
  if (s.mode === 'cloud' && !state.allowed) {
    app.innerHTML = `${welcome}<section class="card narrow"><h1>Noch nicht freigeschaltet</h1>
      <p>Dein Konto ist angemeldet, aber noch nicht im Rudel. Schick diese Kennung an Christian:</p>
      <p><code>${esc(state.user.uid)}</code></p><button class="secondary" id="out">Abmelden</button></section>`;
    $('#out').onclick = () => guarded(() => s.logout());
    return;
  }
  const name = state.profiles[state.user.uid]?.name || '';
  app.innerHTML = `<section class="card narrow"><h1>Konto</h1>
    <div class="person">${avatar(state.user.uid)}<b>${esc(name || 'Noch ohne Namen')}</b></div>
    <p class="muted">${s.mode === 'cloud' ? `Angemeldet als ${esc(state.user.email)}` : 'Probemodus: Deine Daten bleiben nur in diesem Browser. Für das gemeinsame Rudel wird Firebase eingerichtet (siehe README).'}</p>
    <form id="profile" class="form"><label>Anzeigename im Rudel<input name="name" maxlength="40" value="${esc(name)}" required></label><button class="primary">Speichern</button></form>
    ${garminSection()}
    ${s.mode === 'local' ? '<button class="secondary" id="export">Daten als JSON sichern</button>' : '<button class="secondary" id="out">Abmelden</button>'}
  </section>`;
  $('#profile').onsubmit = e => { e.preventDefault(); guarded(async () => { const n = new FormData(e.target).get('name').trim(); if (!n) throw Error('Bitte einen Namen angeben.'); await s.setProfile(n); notice('Gespeichert.'); await reload(); }); };
  bindGarmin();
  if ($('#out')) $('#out').onclick = () => guarded(() => s.logout());
  if ($('#export')) $('#export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(s.exportAll(), null, 2)], { type: 'application/json' }));
    a.download = `laufrudel-${today()}.json`; a.click();
  };
}

// ---------- Garmin im Konto ----------
function garminSection() {
  const g = garmin.settings(), d = garmin.daysLeft(g), range = garmin.defaultRange(g);
  return `<h2>Garmin</h2>
    <p class="muted">Leg in <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener">Garmin Connect → Personal API Key</a> einen Schlüssel an und trag ihn hier ein.
    Er wird nur in diesem Browser gespeichert, nicht im Rudel.</p>
    <details class="helper" ${g?.lastSync ? '' : 'open'}><summary>Garmin-Helfer starten (einmal pro Sitzung)</summary>
      <p>Garmin erlaubt keine Abrufe direkt von Webseiten. Deshalb läuft ein kleiner Helfer auf deinem Rechner, der nur die Abrufe an Garmin weiterreicht und nichts speichert.</p>
      <ol><li><a href="./tools/garmin-helfer.py" download>garmin-helfer.py</a> herunterladen (einmalig).</li>
      <li>In einem Terminal <code>python garmin-helfer.py</code> starten und das Fenster offen lassen.</li>
      <li>Hier „Läufe abrufen“ oder in der Übersicht „Garmin abrufen“ klicken. Fragt der Browser nach Zugriff auf lokale Geräte, bitte erlauben.</li></ol>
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
$('#addRun').onclick = manualDialog;
$('#close').onclick = closeModal;
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });

guarded(async () => {
  render();
  state.store = await createStore(config);
  state.store.onUser(user => guarded(async () => {
    state.user = user;
    garmin.setUser(user?.uid);
    state.allowed = user ? await state.store.isAllowed(user.uid) : false;
    if (state.allowed) {
      await reload();
      if (!state.profiles[user.uid]) { location.hash = 'konto'; notice('Willkommen! Bitte zuerst einen Anzeigenamen festlegen.'); }
    } else render();
  }));
});
