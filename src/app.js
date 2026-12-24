import config from '../firebase-config.js';
import { createStore } from './store.js';
import { readFile } from './importer.js';
import * as garmin from './garmin.js';
import {
  cleanRun, editRun, cleanChallenge, sameActivity, byNewest, progress, hmSeries, weeklyKm, monday,
  challengeSpan, KINDS, today, add, fmtDate, km, clock, pace, paceClock, seconds,
  weeklyVolume, monthlyVolume, paceTrend, bestTimes, bestPaces, peaks, dateOf
} from './model.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app'), modal = $('#modal');

// runs: Feed (begrenzt) · challengeRuns: alle Läufe im Zeitraum der Challenges
// myRuns: alle eigenen Läufe für die Analytik, erst beim Öffnen geladen (null = noch nicht)
const state = { store: null, user: null, allowed: false, profiles: {}, runs: [], challengeRuns: [], challenges: [], myRuns: null };
const nameOf = uid => state.profiles[uid]?.name || 'Unbekannt';
const isMine = x => x.owner === state.user?.uid;

function notice(text, bad = false) {
  const n = $('#notice'); n.textContent = text; n.className = bad ? 'bad show' : 'show';
  clearTimeout(notice.t); notice.t = setTimeout(() => n.className = '', 4000);
}
async function guarded(fn) {
  try { await fn(); } catch (e) { console.error(e); notice(e.message || String(e), true); }
}
function openModal(title, html) { $('#modalTitle').textContent = title; $('#body').innerHTML = html; modal.showModal(); }
const closeModal = () => modal.close();

// ---------- Laden ----------
async function reload() {
  const [profiles, runs, challenges] = await Promise.all([state.store.profiles(), state.store.runs(), state.store.challenges()]);
  const span = challengeSpan(challenges);
  const challengeRuns = span ? await state.store.runsBetween(span.from, span.to) : [];
  Object.assign(state, { profiles, runs: runs.sort(byNewest), challengeRuns, challenges, myRuns: null });
  render();
}

// ---------- Ansichten ----------
const views = { feed: viewFeed, challenges: viewChallenges, analytik: viewAnalytics, konto: viewAccount };
const route = () => (location.hash.slice(1) || 'feed');

function render() {
  const r = route();
  document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('active', b.dataset.nav === r));
  $('#mode').textContent = state.store?.mode === 'cloud' ? 'Rudel-Modus (Firebase)' : 'Probemodus: nur dieser Browser';
  if (!state.user || !state.allowed) return viewAccount();
  (views[r] || viewFeed)();
}

function runCard(r) {
  return `<li class="run">
    <div class="who">${esc(nameOf(r.owner))}</div>
    <div class="what"><strong>${km(r.km)} km</strong> · ${clock(r.duration)} · ${pace(r)}${r.hr ? ` · ♥ ${r.hr}` : ''}</div>
    <div class="when">${fmtDate(r.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} <span class="tag">${esc(r.source)}</span>${r.edited ? ' <span class="tag" title="nachträglich korrigiert">bearbeitet</span>' : ''}</div>
    ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}
    ${isMine(r) ? `<div class="own"><button class="link" data-edit-run="${esc(r.id)}">bearbeiten</button> <button class="link" data-del-run="${esc(r.id)}">löschen</button></div>` : ''}
  </li>`;
}

function viewFeed() {
  const mine = state.runs.filter(isMine);
  const thisWeek = weeklyKm(mine)[monday(today())] || 0;
  app.innerHTML = `
    <section class="bar">
      <div><h1>Lauf-Feed</h1><p class="muted">Diese Woche: <strong>${km(thisWeek)} km</strong> · ${mine.length} eigene Läufe im Feed</p></div>
      <div class="actions">
        ${garmin.settings()?.key ? '<button id="garminSync">Von Garmin abrufen</button>' : ''}
        <button class="primary" id="addRun">Lauf eintragen</button>
        <label class="button">Datei importieren<input type="file" id="file" accept=".fit,.tcx,.gpx,.csv" hidden></label>
      </div>
    </section>
    ${garminReminder()}
    ${state.runs.length ? `<ul class="feed">${state.runs.map(runCard).join('')}</ul>`
      : `<p class="empty">Noch keine Läufe. Trag deinen ersten Lauf ein oder importiere eine Garmin-Datei (FIT, TCX, GPX oder die Aktivitäten-CSV aus Garmin Connect).</p>`}`;
  $('#addRun').onclick = manualDialog;
  if ($('#garminSync')) $('#garminSync').onclick = () => guarded(syncGarmin);
  $('#file').onchange = e => guarded(() => importDialog(e.target.files[0]));
  const runById = id => state.runs.find(r => r.id === id && isMine(r));
  app.querySelectorAll('[data-edit-run]').forEach(b => b.onclick = () => { const r = runById(b.dataset.editRun); if (r) editDialog(r); });
  app.querySelectorAll('[data-del-run]').forEach(b => b.onclick = () => { const r = runById(b.dataset.delRun); if (r) guarded(() => deleteRun(r)); });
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
    <div class="actions"><button class="primary">Speichern</button><button type="button" id="editDelete">Lauf löschen</button></div></form>`);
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
    <button class="primary">Speichern</button></form>`);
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
  $('#file').value = '';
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

function challengeCard(c) {
  const kind = KINDS[c.kind];
  const joined = c.participants.includes(state.user.uid);
  const rows = progress(c, state.challengeRuns).map(p => `<li>
      <span class="who">${esc(nameOf(p.uid))}${p.done ? ' ✓' : ''}</span>
      <span class="meter"><span style="width:${(p.share * 100).toFixed(1)}%"></span></span>
      <span class="val">${km(p.value)} / ${km(c.target)} ${kind.unit}</span></li>`).join('');
  return `<article class="challenge">
    <h2>${esc(c.title)}</h2>
    <p class="muted">${fmtDate(c.from, { day: 'numeric', month: 'short', year: 'numeric' })} – ${fmtDate(c.to, { day: 'numeric', month: 'short', year: 'numeric' })} · ${kind.label}${c.minKm ? ` (ab ${km(c.minKm)} km)` : ''} · von ${esc(nameOf(c.owner))}</p>
    ${c.description ? `<p>${esc(c.description)}</p>` : ''}
    <ul class="progress">${rows || '<li class="muted">Noch niemand dabei.</li>'}</ul>
    <div class="actions">
      ${isMine(c) ? `<button class="link" data-del-ch="${esc(c.id)}">löschen</button>`
        : `<button data-join="${esc(c.id)}" data-on="${joined ? '' : '1'}">${joined ? 'Aussteigen' : 'Mitmachen'}</button>`}
    </div></article>`;
}

function viewChallenges() {
  const hasHm = state.challenges.some(c => c.kind === 'months' && c.minKm >= 21 && c.from === '2027-01-01');
  app.innerHTML = `
    <section class="bar">
      <div><h1>Challenges</h1><p class="muted">Gemeinsame Ziele im Rudel. Jeder kann eigene anlegen.</p></div>
      <div class="actions">
        ${hasHm ? '' : '<button id="hm">12-HM-Serie 2027 anlegen</button>'}
        <button class="primary" id="newCh">Neue Challenge</button>
      </div>
    </section>
    ${state.challenges.length ? state.challenges.sort((a, b) => a.from.localeCompare(b.from)).map(challengeCard).join('') : '<p class="empty">Noch keine Challenges.</p>'}`;
  if (!hasHm) $('#hm').onclick = () => guarded(async () => { await state.store.saveChallenge(hmSeries(state.user.uid)); notice('12-HM-Serie angelegt.'); await reload(); });
  $('#newCh').onclick = challengeDialog;
  app.querySelectorAll('[data-join]').forEach(b => b.onclick = () => guarded(async () => {
    await state.store.setParticipation(b.dataset.join, !!b.dataset.on); await reload();
  }));
  app.querySelectorAll('[data-del-ch]').forEach(b => b.onclick = () => guarded(async () => {
    if (!confirm('Diese Challenge für alle löschen?')) return;
    await state.store.deleteChallenge(b.dataset.delCh); await reload();
  }));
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
    app.innerHTML = '<h1>Analytik</h1><p class="empty">Lädt deine Läufe …</p>';
    guarded(loadMyRuns);
    return;
  }
  const runs = state.myRuns, now = today();
  if (!runs.length) {
    app.innerHTML = '<h1>Analytik</h1><p class="empty">Noch keine eigenen Läufe. Sobald du welche einträgst oder importierst, siehst du hier Umfänge, Pace-Trend und Bestzeiten.</p>';
    return;
  }
  const weeks = weeklyVolume(runs, 12, now), months = monthlyVolume(runs, 12, now);
  const trendFrom = add(now, -364), trend = paceTrend(runs, trendFrom, now);
  const year = now.slice(0, 4), yearKm = runs.filter(r => r.date.startsWith(year) && r.date <= now).reduce((s, r) => s + r.km, 0);
  const fullWeeks = weeks.slice(-5, -1), avgWeek = fullWeeks.reduce((s, w) => s + w.km, 0) / 4;
  const top = peaks(runs);
  const tile = (label, value, sub) => `<div class="tile"><span class="muted">${label}</span><strong>${value}</strong><span class="muted">${sub}</span></div>`;
  const round = n => km(+n.toFixed(1));
  const weekLabel = w => `${shortDate(w.key)} bis ${shortDate(add(w.key, 6))}`;

  app.innerHTML = `
    <h1>Analytik</h1><p class="muted">${runCount(runs.length)} seit ${longDate(runs.reduce((m, r) => r.date < m ? r.date : m, now))}. Nur deine eigenen.</p>
    <section class="tiles">
      ${tile('Diese Woche', `${round(weeks.at(-1).km)} km`, runCount(weeks.at(-1).runs))}
      ${tile('Schnitt pro Woche', `${round(avgWeek)} km`, 'letzte 4 volle Wochen')}
      ${tile('Dieser Monat', `${round(months.at(-1).km)} km`, runCount(months.at(-1).runs))}
      ${tile(`Jahr ${year}`, `${round(yearKm)} km`, 'bis heute')}
    </section>
    <section class="card"><h2>Kilometer pro Woche</h2><p class="muted">Letzte 12 Wochen, Beginn jeweils Montag. Der helle Balken läuft noch.</p>
      <div class="chart" id="weekChart"></div>
      <details><summary>Als Tabelle</summary>${table(['Woche', 'km', 'Läufe', 'Zeit'], weeks.map(w => [weekLabel(w), km(w.km), w.runs, w.duration ? clock(w.duration) : '—']).reverse())}</details></section>
    <section class="card"><h2>Kilometer pro Monat</h2><p class="muted">Letzte 12 Monate. Der helle Balken läuft noch.</p>
      <div class="chart" id="monthChart"></div>
      <details><summary>Als Tabelle</summary>${table(['Monat', 'km', 'Läufe', 'Zeit'], months.map(m => [monthName(m.key), km(m.km), m.runs, m.duration ? clock(m.duration) : '—']).reverse())}</details></section>
    <section class="card"><h2>Pace-Trend</h2><p class="muted">Letzte 12 Monate in min/km, weiter oben ist schneller.</p>
      ${trend.length ? `<p class="legend"><span><i class="dot"></i>einzelner Lauf</span><span><i class="line"></i>Schnitt der letzten 28 Tage</span></p>
      <div class="chart" id="paceChart"></div>
      <details><summary>Als Tabelle</summary>${table(['Datum', 'km', 'Pace', '28-Tage-Schnitt'], trend.map(p => [tableDate(p.date), km(p.km), paceClock(p.pace), paceClock(p.avg)]).reverse())}</details>`
      : '<p class="empty">Keine Läufe mit Zeitangabe in diesem Zeitraum.</p>'}</section>
    <section class="card"><h2>Bestzeiten</h2><p class="muted">Schnellster Lauf, dessen Gesamtdistanz passt (bis 5 % länger). Teilstrecken aus längeren Läufen zählen nicht.</p>
      ${table(['Distanz', 'Zeit', 'min/km', 'Gelaufen'], bestTimes(runs).map(({ label, run }) => run
        ? [label, `<strong>${clock(run.duration)}</strong>`, paceClock(run.duration / run.km), ran(run)] : [label, '—', '—', '—']))}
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

function viewAccount() {
  const s = state.store;
  if (!s) { app.innerHTML = '<p class="empty">Lädt …</p>'; return; }
  if (s.mode === 'cloud' && !state.user) {
    app.innerHTML = `<section class="card narrow"><h1>Anmelden</h1>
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
    app.innerHTML = `<section class="card narrow"><h1>Noch nicht freigeschaltet</h1>
      <p>Dein Konto ist angemeldet, aber noch nicht im Rudel. Schick diese Kennung an Christian:</p>
      <p><code>${esc(state.user.uid)}</code></p><button id="out">Abmelden</button></section>`;
    $('#out').onclick = () => guarded(() => s.logout());
    return;
  }
  const name = state.profiles[state.user.uid]?.name || '';
  app.innerHTML = `<section class="card narrow"><h1>Konto</h1>
    <p class="muted">${s.mode === 'cloud' ? `Angemeldet als ${esc(state.user.email)}` : 'Probemodus: Deine Daten bleiben nur in diesem Browser. Für das gemeinsame Rudel wird Firebase eingerichtet (siehe README).'}</p>
    <form id="profile" class="form"><label>Anzeigename im Rudel<input name="name" maxlength="40" value="${esc(name)}" required></label><button class="primary">Speichern</button></form>
    ${garminSection()}
    ${s.mode === 'local' ? '<button id="export">Daten als JSON sichern</button>' : '<button id="out">Abmelden</button>'}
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
      <li>Hier oder im Feed „Läufe abrufen“ klicken. Fragt der Browser nach Zugriff auf lokale Geräte, bitte erlauben.</li></ol>
    </details>
    <form id="garminForm" class="form">
      <label>Schlüssel<input type="password" name="key" autocomplete="off" placeholder="${g?.key ? 'gespeichert – zum Ändern neu eintragen' : 'Personal API Key'}" ${g?.key ? '' : 'required'}></label>
      <label>Gültig bis (wie in Garmin Connect gewählt)<input type="date" name="expires" value="${esc(g?.expires || '')}"></label>
      <div class="actions"><button class="primary">Speichern</button>${g?.key ? '<button type="button" id="garminForget">Schlüssel entfernen</button>' : ''}</div>
    </form>
    ${g?.key ? `<p class="muted">${d == null ? 'Kein Ablaufdatum hinterlegt.' : d < 0 ? 'Schlüssel abgelaufen.' : `Läuft in ${d} Tag(en) ab.`}${g.lastSync ? ` Zuletzt abgerufen bis ${fmtDate(g.lastSync)}.` : ''}</p>
    <form id="garminFetch" class="form inline">
      <label>Von<input type="date" name="from" value="${range.from}" required></label>
      <label>Bis<input type="date" name="to" value="${range.to}" required></label>
      <button>Läufe abrufen</button>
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
$('#close').onclick = closeModal;
addEventListener('hashchange', render);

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
