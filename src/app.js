import config from '../firebase-config.js';
import { createStore } from './store.js';
import { readFile } from './importer.js';
import * as garmin from './garmin.js';
import {
  cleanRun, editRun, cleanChallenge, sameActivity, byNewest, progress, hmSeries, weeklyKm, monday,
  challengeSpan, KINDS, today, add, fmtDate, km, clock, pace, seconds
} from './model.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app'), modal = $('#modal');

// runs: Feed (begrenzt) · challengeRuns: alle Läufe im Zeitraum der Challenges
const state = { store: null, user: null, allowed: false, profiles: {}, runs: [], challengeRuns: [], challenges: [] };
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
  Object.assign(state, { profiles, runs: runs.sort(byNewest), challengeRuns, challenges });
  render();
}

// ---------- Ansichten ----------
const views = { feed: viewFeed, challenges: viewChallenges, konto: viewAccount };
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
