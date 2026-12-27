// Zeichnet den Rudel-Wochenrückblick auf eine Zeichenfläche (1080 Pixel breit). Kennt weder Seite noch Daten
// der App: Texte, Bilder und Farben kommen fertig herein. Farben wie in style.css.
export const RECAP_WIDTH = 1080;
const NIGHT = '#0e171e', PANEL = '#1b2730', ORANGE = '#ff591d', SOFT = '#c9d1d6', EDGE = 64, INNER = 32;
const TONES = { distance: '#19a398', count: '#9482db', months: '#ff6023' };
const TINTS = ['#8cc8ef', '#ffc18c', '#8fdcb5', '#cdb9ee', '#f6d56b', '#f7aeb0']; // .a0 bis .a5
export const RECAP_FONTS = ['italic 700 40px "Barlow Condensed"', '700 40px Inter', '400 40px Inter'];
const display = size => `italic 700 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
const sans = (size, weight = 400) => `${weight} ${size}px Inter, system-ui, sans-serif`;

const ROW = 56, HEAD = 104, LONGEST = 132, GAP = 20;
const boxHeight = c => HEAD + c.rows.length * ROW + (c.more ? 40 : 0) + 14;
export const recapHeight = recap => 856 + LONGEST + (recap.wolf ? LONGEST - 12 + GAP : 0) + recap.challenges.reduce((s, c) => s + GAP + boxHeight(c), 0) + 56;

// recap: { eyebrow, date, km, stats: [[Wert, Name]], wolf, longest: { name, initials, tint, value, label } (wolf darf fehlen),
//          challenges: [{ title, kind, detail, rows: [{ name, value, share }], more }] }
// images: { scene: Titelbild, wolf: [{ fill, path }] aus wolf.svg }
export function drawRecap(ctx, recap, { scene, wolf }) {
  const W = RECAP_WIDTH, H = recapHeight(recap), right = W - EDGE;
  const text = (value, x, y, font, color = '#fff', align = 'left') => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(value, x, y);
    return ctx.measureText(value).width;
  };
  // Kürzt zu lange Namen mit „…“, ohne Emojis zu zerschneiden
  const fit = (value, font, max) => {
    ctx.font = font;
    if (ctx.measureText(value).width <= max) return value;
    const chars = [...value];
    while (chars.length > 1 && ctx.measureText(chars.join('').trimEnd() + '…').width > max) chars.pop();
    return chars.join('').trimEnd() + '…';
  };
  const box = (x, y, w, h, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };
  const fade = (x0, y0, x1, y1, stops, w, h) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([at, color]) => g.addColorStop(at, color));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  };

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = NIGHT; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(scene, 700, 0, 1100, 600, 0, 0, W, 589);
  fade(0, 390, 0, 580, [[0, '#0e171e00'], [1, NIGHT]], W, 600);

  // Logo in Weiß auf einer dunklen Lasche, auf dem Himmel wäre das Orange kaum zu lesen
  box(-40, -40, 460 + 40, 146 + 40, 32, NIGHT);
  ctx.save(); ctx.translate(EDGE, 34); ctx.scale(1.45, 1.45);
  for (const { fill, path } of wolf) { ctx.fillStyle = { '#101a21': '#fff', '#fff': NIGHT }[fill] || fill; ctx.fill(path); }
  ctx.restore();
  const brand = text('LAUF', EDGE + 106, 96, display(66));
  text('RUDEL', EDGE + 106 + brand, 96, display(66), ORANGE);

  // Kopf: Zeitraum und gemeinsame Kilometer
  ctx.fillStyle = ORANGE;
  for (const x of [0, 14, 28]) { ctx.beginPath(); ctx.moveTo(EDGE + x + 9, 540); ctx.lineTo(EDGE + x + 18, 540); ctx.lineTo(EDGE + x + 9, 566); ctx.lineTo(EDGE + x, 566); ctx.fill(); }
  const eyebrow = text(recap.eyebrow.toUpperCase(), EDGE + 62, 564, sans(30, 700));
  ctx.fillStyle = '#ffffff50'; ctx.fillRect(EDGE + 62 + eyebrow + 24, 538, 2, 32);
  text(recap.date, EDGE + 62 + eyebrow + 50, 564, sans(30), SOFT);
  const total = text(recap.km, EDGE - 4, 726, display(190));
  text('km', EDGE + total + 14, 726, display(94), '#ff682d');
  let x = EDGE;
  recap.stats.forEach(([value, label], i) => {
    if (i) { ctx.fillStyle = '#ffffff47'; ctx.fillRect(x, 772, 2, 62); x += 34; }
    const width = Math.max(text(value, x, 800, sans(36, 700)), text(label, x, 832, sans(25), SOFT));
    x += width + 34;
  });

  // Wolf der Woche und längster Lauf
  let y = 856 + 12;
  for (const p of [recap.wolf, recap.longest].filter(Boolean)) {
    if (p !== (recap.wolf || recap.longest)) y += GAP;
    box(EDGE, y, W - 2 * EDGE, LONGEST - 12, 24, PANEL);
    if (p === recap.wolf) box(EDGE, y + 24, 8, LONGEST - 60, 4, ORANGE);
    const middle = y + (LONGEST - 12) / 2, name = EDGE + INNER + 90;
    ctx.fillStyle = TINTS[p.tint]; ctx.beginPath(); ctx.arc(EDGE + INNER + 34, middle, 34, 0, 7); ctx.fill();
    text(p.initials, EDGE + INNER + 34, middle + 10, sans(28, 700), '#121c24', 'center');
    const far = text(p.value, right - INNER, middle + 23, display(68), '#fff', 'right');
    const room = right - INNER - far - 30 - name;
    text(fit(p.label, sans(25), room), name, middle - 13, sans(25), SOFT);
    text(fit(p.name, sans(34, 700), room), name, middle + 28, sans(34, 700));
    y += LONGEST - 12;
  }

  // Challenge-Stand
  for (const c of recap.challenges) {
    y += GAP;
    const tone = TONES[c.kind], left = EDGE + INNER, end = right - INNER;
    box(EDGE, y, W - 2 * EDGE, boxHeight(c), 24, PANEL);
    text(fit(c.title, sans(32, 700), end - left), left, y + 48, sans(32, 700));
    text(c.detail, left, y + 82, sans(24), SOFT);
    c.rows.forEach((r, i) => {
      const line = y + HEAD + i * ROW + 34;
      text(fit(r.name, sans(27, 700), 250), left, line, sans(27, 700));
      box(left + 270, line - 16, 420, 13, 7, '#ffffff26');
      if (r.share > 0) box(left + 270, line - 16, Math.max(13, 420 * Math.min(1, r.share)), 13, 7, tone);
      text(r.value, end, line, sans(27, 700), '#fff', 'right');
    });
    if (c.more) text(c.more, left, y + HEAD + c.rows.length * ROW + 30, sans(24), SOFT);
    y += boxHeight(c);
  }
}
