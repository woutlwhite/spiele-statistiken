'use strict';
/* Spiele-Statistik: alles läuft im Browser, gespeichert wird in localStorage.
   Den Abgleich zwischen Geräten macht sync.js. */
const KEY = 'spiele-statistiken:v1';
const FARBEN = [['Rot', '#d0382b'], ['Blau', '#2468b4'], ['Gelb', '#f4bc1c'], ['Grün', '#3a9a52'],
  ['Orange', '#e5761f'], ['Violett', '#8450a8'], ['Weiß', '#f5f5f0'], ['Schwarz', '#262626']];
const ARTEN = { brett: 'Brettspiel', karten: 'Kartenspiel', wuerfel: 'Würfelspiel', sonst: 'Anderes Spiel' };
const WERTUNG = { hoch: 'Höchste Punktzahl gewinnt', tief: 'Niedrigste Punktzahl gewinnt', ohne: 'Ohne Punkte, nur Sieg' };
const SATZ = { '': 'Keine Sätze, jede Partie zählt einzeln', vorsprung: 'Satz endet bei einem Vorsprung', ziel: 'Satz endet bei einer Punktzahl' };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), dlg = $('#dlg'), meldung = $('#meldung');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const zahl = n => n.toLocaleString('de-AT', { maximumFractionDigits: 1 });
const nachName = (a, b) => a.name.localeCompare(b.name, 'de');
const gleich = (a, b) => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de');
const heute = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const datum = s => new Date(s + 'T12:00').toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const spanne = v => v.min === v.max ? `${v.min} Spieler` : `${v.min}–${v.max} Spieler`;
const kegel = (f, kl = '', stil = '') => `<svg class="kegel ${kl}" style="${stil}" viewBox="0 0 24 34" fill="${FARBEN[f][1]}" aria-hidden="true"><path d="M12 1.5a6.5 6.5 0 0 0-3.9 11.7C7.6 19 5.6 23.500 2.500 28v4.500h19V28c-3.100-4.500-5.100-9-5.600-14.800A6.500 6.500 0 0 0 12 1.500Z"/></svg>`;

/* ---------- Daten ---------- */
const start = () => ({ players: [], plays: [], games: [{ id: 'catan', name: 'Die Siedler von Catan', type: 'brett', rule: 'hoch',
  variants: [{ id: 'basis', name: 'Grundspiel', min: 3, max: 4 }, { id: 'erg', name: 'mit Ergänzung', min: 5, max: 6 }] }] });

/* Baut aus beliebigem JSON einen gültigen Datenstand oder wirft einen Fehler. */
function pruefen(d) {
  if (!d || !['players', 'games', 'plays'].every(k => Array.isArray(d[k]))) throw new Error('Format');
  const txt = (s, n = 60) => { if (typeof s !== 'string' || !s.trim()) throw new Error('Text'); return s.trim().slice(0, n); };
  const ganz = (n, a, b, x) => Number.isInteger(n) && n >= a && n <= b ? n : x;
  const weg = o => o.deleted ? { deleted: true } : {};
  const players = d.players.map(p => ({ id: txt(p.id), name: txt(p.name), color: ganz(p.color, 0, FARBEN.length - 1, 0), ...weg(p) }));
  const games = d.games.map(g => {
    const variants = g.variants.map(v => { const min = ganz(v.min, 1, 99, 1); return { id: txt(v.id), name: txt(v.name), min, max: Math.max(min, ganz(v.max, 1, 99, min)), ...weg(v) }; });
    if (!variants.length) throw new Error('Variante');
    return { id: txt(g.id), name: txt(g.name), type: Object.hasOwn(ARTEN, g.type) ? g.type : 'sonst', rule: Object.hasOwn(WERTUNG, g.rule) ? g.rule : 'hoch', variants, ...(g.satz && (g.satz.art === 'vorsprung' || g.satz.art === 'ziel') ? { satz: { art: g.satz.art, n: ganz(g.satz.n, 1, 99999, 5) } } : {}), ...weg(g) };
  });
  const pid = new Set(players.map(p => p.id)), gid = new Set(games.map(g => g.id));
  const plays = d.plays.map(p => {
    if (!gid.has(p.game) || !/^\d{4}-\d\d-\d\d$/.test(p.date) || isNaN(new Date(p.date + 'T12:00'))) throw new Error('Partie');
    const scores = p.scores.map(s => { if (!pid.has(s.p)) throw new Error('Spieler'); return { p: s.p, s: Number.isFinite(s.s) ? s.s : null }; });
    const q = { id: txt(p.id), game: p.game, variant: String(p.variant), date: p.date, scores, winners: p.winners.filter(w => scores.some(s => s.p === w)) };
    if (p.stand) { // Nachgetragener Stand: Siege je Spieler in der Reihenfolge von scores.
      if (p.stand.length !== scores.length || !p.stand.every(n => Number.isInteger(n) && n >= 0 && n < 100000)) throw new Error('Stand');
      return { ...q, scores: scores.map(x => ({ p: x.p, s: null })), winners: [], stand: [...p.stand] };
    }
    if (!p.runden) return q;
    // Ein Satz: mehrere Partien, jede mit Datum und Punkten in der Reihenfolge von scores.
    q.runden = p.runden.map(x => { if (x.s.length !== scores.length || !x.s.every(Number.isFinite) || !/^\d{4}-\d\d-\d\d$/.test(x.d)) throw new Error('Satz'); return { d: x.d, s: [...x.s] }; });
    q.scores = scores.map((x, i) => ({ p: x.p, s: summe(q.runden, i) }));
    if (p.offen) { q.offen = true; q.winners = []; }
    return q;
  });
  return { players, games, plays };
}

/* ---------- Sätze ---------- */
const summe = (runden, i) => Math.round(runden.reduce((a, x) => a + x.s[i], 0) * 1000) / 1000;
/* Stand eines Satzes: wer führt, wie weit, und ist er zu Ende? */
function satzStand(g, w) {
  const tief = g.rule === 'tief', l = [...w].sort((a, b) => tief ? a - b : b - a);
  const vorsprung = l.length > 1 ? Math.round(Math.abs(l[0] - l[1]) * 1000) / 1000 : 0, z = g.satz || { art: 'ziel', n: 0 };
  const fehlt = z.art === 'vorsprung' ? z.n - vorsprung : z.n - Math.max(...w);
  return { erster: w.indexOf(l[0]), vorsprung, fehlt, ende: fehlt <= 0 && (vorsprung > 0 || l.length === 1) };
}
function satzRechnen(p, g) {
  p.scores = p.scores.map((x, i) => ({ p: x.p, s: summe(p.runden, i) }));
  p.date = p.runden.map(x => x.d).sort().pop();
  const st = satzStand(g, p.scores.map(x => x.s));
  if (st.ende) { delete p.offen; p.winners = [p.scores[st.erster].p]; } else { p.offen = true; p.winners = []; }
}
const satzRegel = g => g.satz.art === 'vorsprung' ? `Satz bis ${zahl(g.satz.n)} ${g.satz.n === 1 ? 'Punkt' : 'Punkte'} Vorsprung` : `Satz bis ${zahl(g.satz.n)} ${g.satz.n === 1 ? 'Punkt' : 'Punkte'}`;
function satzText(g, p) {
  if (!g.satz) return '';
  const st = satzStand(g, p.scores.map(x => x.s));
  const rest = g.satz.art === 'ziel' ? (st.fehlt > 0 ? `Noch ${zahl(st.fehlt)} bis ${zahl(g.satz.n)}.` : 'Gleichstand, der Satz geht weiter.') : `Noch ${zahl(st.fehlt)} bis zum Satz.`;
  return `${st.vorsprung ? `${spieler(p.scores[st.erster].p).name} führt mit ${zahl(st.vorsprung)} Vorsprung.` : p.scores.length > 1 ? 'Gleichstand.' : ''} ${st.vorsprung === 0 && g.satz.art === 'vorsprung' ? `Der Satz endet bei ${zahl(g.satz.n)} Vorsprung.` : rest}`.replace('Gleichstand. Gleichstand,', 'Gleichstand,');
}
const offeneSaetze = () => neuste().filter(p => p.offen);
const siegeVon = p => p.stand.reduce((a, b) => a + b, 0);
const anzahl = l => l.reduce((a, p) => a + (p.stand ? siegeVon(p) : 1), 0);
const partien = n => n === 1 ? '1 Partie' : `${n} Partien`;

let db;
function laden() {
  let roh = null;
  try { roh = localStorage.getItem(KEY); db = roh ? pruefen(JSON.parse(roh)) : start(); }
  catch (e) {
    db = start();
    if (roh) { try { localStorage.setItem(KEY + ':defekt', roh); } catch { /* voll */ } setTimeout(() => melden('Gespeicherte Daten waren nicht lesbar. Lade unter „Verwalten“ deine letzte Sicherung.')); }
  }
}
function speichern() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch { melden('Speichern nicht möglich. Der Browser blockiert den Speicher oder er ist voll.'); return false; }
}
/* Änderung ausführen, speichern, optional „Rückgängig“ anbieten. */
function aendern(fn, text, undo) {
  const vorher = JSON.stringify(db), alt = karte(db);
  fn();
  const ok = speichern();
  if (!ok) db = JSON.parse(vorher);
  // Rückgängig setzt nur die eigene Änderung zurück, nicht was inzwischen von anderen Geräten kam.
  const zurueck = ok && undo ? unterschied(karte(db), alt) : null;
  if (ok) bald();
  zeichnen();
  if (ok && text) melden(text, undo && (() => { db = ausKarte(einsetzen(karte(db), zurueck)); speichern(); bald(); zeichnen(); melden('Wiederhergestellt'); }));
  return ok;
}
let uhr;
function melden(text, undo) {
  clearTimeout(uhr);
  meldung.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button">Rückgängig</button>' : ''}`;
  meldung.hidden = false;
  if (undo) $('button', meldung).onclick = undo;
  uhr = setTimeout(() => { meldung.hidden = true; }, undo ? 8000 : 4500);
}

const spieler = id => db.players.find(p => p.id === id);
const spiel = id => db.games.find(g => g.id === id);
const aktiv = l => l.filter(x => !x.deleted).sort(nachName);
const neuste = () => [...db.plays].sort((a, b) => b.date.localeCompare(a.date) || (a.id < b.id ? 1 : -1)); // IDs beginnen mit der Uhrzeit

function spielerAnlegen(name, color) {
  const alt = db.players.find(p => gleich(p.name, name));
  if (alt) { delete alt.deleted; if (color != null) alt.color = color; return alt; }
  if (color == null) {
    const n = FARBEN.map((_, i) => db.players.filter(p => !p.deleted && p.color === i).length);
    color = n.indexOf(Math.min(...n));
  }
  const p = { id: uid(), name, color };
  db.players.push(p);
  return p;
}

/* ---------- Rangliste ---------- */
let filter = '';
function rangliste() {
  if (filter && !spiel(filter)) filter = '';
  const plays = db.plays.filter(p => !filter || p.game === filter);
  const g = spiel(filter), mitPunkten = g && g.rule !== 'ohne';
  const rang = aktiv(db.players).map(p => {
    const alle = plays.filter(x => x.scores.some(s => s.p === p.id)), m = alle.filter(x => !x.offen && !x.stand), vor = alle.filter(x => x.stand);
    // Einzelne Partien innerhalb der Sätze
    let rn = 0, rs = 0;
    if (g && g.satz) alle.forEach(x => { const i = x.scores.findIndex(s => s.p === p.id); (x.runden || []).forEach(q => { rn++; const best = g.rule === 'tief' ? Math.min(...q.s) : Math.max(...q.s); if (q.s[i] === best && q.s.filter(v => v === best).length === 1) rs++; }); });
    const pkt = m.map(x => x.scores.find(s => s.p === p.id).s).filter(s => s != null);
    const siege = m.filter(x => x.winners.includes(p.id)).length + vor.reduce((a, x) => a + x.stand[x.scores.findIndex(s => s.p === p.id)], 0), n = m.length + anzahl(vor);
    return { p, da: alle.length, rn, rs, n, siege, quote: n ? siege / n : 0,
      schnitt: pkt.length ? pkt.reduce((a, b) => a + b, 0) / pkt.length : null,
      best: pkt.length ? (g && g.rule === 'tief' ? Math.min(...pkt) : Math.max(...pkt)) : null };
  }).filter(r => r.da).sort((a, b) => b.siege - a.siege || b.quote - a.quote || nachName(a.p, b.p));
  const laufende = offeneSaetze().filter(p => !filter || p.game === filter), saetze = g && g.satz;
  const ziel = Math.max(5, ...rang.map(r => r.siege));
  const felder = ziel <= 20 ? Array.from({ length: ziel + 1 }, (_, i) => `<i style="left:${i / ziel * 100}%"></i>`).join('') : '';
  const gespielt = db.games.filter(x => db.plays.some(p => p.game === x.id)).sort(nachName);
  const oft = gespielt.map(x => ({ x, n: anzahl(db.plays.filter(p => p.game === x.id)), d: db.plays.filter(p => p.game === x.id).map(p => p.date).sort().pop() })).sort((a, b) => b.n - a.n);

  return `<div class="brett"><div class="breite">
    <div class="kopf"><h1>Rangliste</h1>${gespielt.length ? `<select id="filter" data-f="filter" aria-label="Spiel für die Rangliste"><option value="">Alle Spiele</option>${gespielt.map(x => `<option value="${esc(x.id)}" ${x.id === filter ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}</div>
    ${rang.length ? `<ul class="bahnen">${rang.map(r => `<li class="bahn"><b>${esc(r.p.name)}</b><span class="spur" aria-hidden="true">${felder}${kegel(r.p.color, '', `left:${r.siege / ziel * 100}%`)}</span><span class="siege zahl">${r.siege}<span class="sr"> ${r.siege === 1 ? 'Sieg' : 'Siege'}</span></span></li>`).join('')}</ul>`
      : `<p class="leer">Noch keine Partie eingetragen. Mit jedem Sieg rückt die Spielfigur ein Feld weiter.</p><a class="knopf haupt" href="#neu">Erste Partie eintragen</a>`}
  </div></div>
  ${abgleichHinweis()}
  ${laufende.length ? `<div class="breite"><section><h2>Laufende Sätze</h2><ul class="liste">${laufende.map(p => `<li class="partie"><div class="oben"><div><h3>${esc(spiel(p.game).name)}</h3><span class="leise">${esc(satzText(spiel(p.game), p))}</span></div><button class="knopf" data-a="weiter" data-id="${esc(p.id)}" aria-label="${esc(spiel(p.game).name)} weiterspielen">Weiterspielen</button></div>${punkteListe(p, spiel(p.game))}</li>`).join('')}</ul></section></div>` : ''}
  ${rang.length ? `<div class="breite">
    <section><h2>${g ? esc(g.name) : 'Alle Spieler'}</h2><div class="rollen"><table><thead><tr><th>Spieler</th><th>${saetze ? 'Sätze' : 'Partien'}</th><th>${saetze ? 'Gewonnen' : 'Siege'}</th><th>Quote</th>${saetze ? '<th>Partien</th>' : mitPunkten ? '<th>Schnitt</th><th>Bestwert</th>' : ''}</tr></thead><tbody class="zahl">
      ${rang.map(r => `<tr><td>${esc(r.p.name)}</td><td>${r.n}</td><td>${r.siege}</td><td>${r.n ? `${Math.round(r.quote * 100)} %` : '–'}</td>${saetze ? `<td>${r.rs} von ${r.rn}</td>` : mitPunkten ? `<td>${r.schnitt == null ? '–' : zahl(r.schnitt)}</td><td>${r.best == null ? '–' : zahl(r.best)}</td>` : ''}</tr>`).join('')}</tbody></table></div></section>
    ${g ? '' : `<section><h2>Gespielte Spiele</h2><table><thead><tr><th>Spiel</th><th>Partien</th><th>Zuletzt</th></tr></thead><tbody class="zahl">${oft.map(o => `<tr><td>${esc(o.x.name)}</td><td>${o.n}</td><td>${new Date(o.d + 'T12:00').toLocaleDateString('de-AT')}</td></tr>`).join('')}</tbody></table></section>`}
  </div>` : ''}`;
}

/* ---------- Eintragen ---------- */
let e = null; // aktueller Entwurf
function entwurf() {
  const letzte = neuste()[0];
  const g = letzte && !spiel(letzte.game).deleted ? letzte.game : (aktiv(db.games)[0] || {}).id;
  return { id: null, game: g, variant: null, fix: false, date: heute(), pl: [], pkt: {}, sieger: null };
}
function bearbeiten(p) {
  if (p.stand) { e = { id: p.id, game: p.game, variant: p.variant, fix: true, date: p.date, pl: p.scores.map(s => s.p), pkt: Object.fromEntries(p.scores.map((s, i) => [s.p, String(p.stand[i])])), sieger: null, nach: true }; return; }
  if (p.runden) { e = { id: p.id, game: p.game, variant: p.variant, pl: p.scores.map(s => s.p), pkt: {}, runden: p.runden.map(x => ({ d: x.d, s: x.s.map(String) })) }; return; }
  const pkt = {};
  p.scores.forEach(s => { pkt[s.p] = s.s == null ? '' : String(s.s); });
  e = { id: p.id, game: p.game, variant: p.variant, fix: true, date: p.date, pl: p.scores.map(s => s.p), pkt, sieger: [...p.winners] };
}
const varianten = g => g.variants.filter(v => !v.deleted || (e && e.id && v.id === e.variant));
function varianteWaehlen(g) {
  const vs = varianten(g), n = e.pl.length;
  let v = vs.find(x => x.id === e.variant);
  if (!v) { v = vs[0]; e.fix = false; }
  if (!e.fix && n && (n < v.min || n > v.max)) v = vs.find(x => n >= x.min && n <= x.max) || v;
  e.variant = v.id;
  return v;
}
const punkt = id => { const s = String(e.pkt[id] ?? '').trim(); return s === '' || !Number.isFinite(+s) ? null : +s; };
/* Sieger: von Hand gewählt, sonst aus den Punkten, sobald alle eingetragen sind. */
function sieger() {
  if (e.sieger) return e.sieger.filter(id => e.pl.includes(id));
  const g = spiel(e.game), w = e.pl.map(punkt);
  if (g.rule === 'ohne' || !w.length || w.includes(null)) return [];
  const z = g.rule === 'tief' ? Math.min(...w) : Math.max(...w);
  return e.pl.filter((_, i) => w[i] === z);
}
function standFelder(g) {
  const schon = db.plays.some(p => p.stand && p.game === g.id && p.id !== e.id && p.scores.some(s => e.pl.includes(s.p)));
  return `<fieldset><legend>${g.satz ? 'Bisher gewonnene Sätze' : 'Bisherige Siege'}</legend>
    ${e.pl.map(id => { const x = spieler(id); return `<div class="stand nach"><span class="name">${kegel(x.color, 'klein')}<span>${esc(x.name)}</span></span><input type="number" min="0" step="1" inputmode="numeric" data-pkt="${esc(id)}" data-f="s-${esc(id)}" value="${esc(e.pkt[id] ?? '')}" placeholder="0" aria-label="Bisherige Siege von ${esc(x.name)}" enterkeyhint="next"></div>`; }).join('')}
    <p class="leise" style="margin-top:.5rem">Die Rangliste zählt ab diesem Stand weiter. Die Summe gilt als Anzahl der gespielten ${g.satz ? 'Sätze' : 'Partien'}.</p>
    ${g.satz ? '<p class="leise" style="margin-top:.5rem">Meinst du die Punkte in einem laufenden Satz? Dann wähle oben „Neue Partie“ und trag die Punkte dort ein.</p>' : ''}
    ${schon ? '<p class="hinweis" style="margin-top:.6rem">Für dieses Spiel gibt es schon einen nachgetragenen Stand. Dieser hier wird dazugezählt. Den alten kannst du im Verlauf ändern.</p>' : ''}</fieldset>`;
}
function standSpeichern() {
  const f = $('#e-fehler'), w = e.pl.map(id => punkt(id) ?? 0), g = spiel(e.game);
  f.textContent = !e.date ? 'Wähle ein Datum.' : !e.pl.length ? 'Wähle aus, wer mitgespielt hat.' : $$('[data-pkt]').some(i => i.validity.badInput) || !w.every(n => Number.isInteger(n) && n >= 0 && n < 100000) ? 'Trage ganze Zahlen ab 0 ein.' : !w.some(n => n) ? 'Trage mindestens einen Sieg ein.' : '';
  if (f.textContent) return;
  const war = !!e.id, neu = { id: e.id || uid(), game: e.game, variant: e.variant, date: e.date, scores: e.pl.map(p => ({ p, s: null })), winners: [], stand: w };
  if (!aendern(() => { const i = db.plays.findIndex(x => x.id === neu.id); if (i < 0) db.plays.push(neu); else db.plays[i] = neu; })) return;
  e = null; gehe(war ? 'verlauf' : 'rang');
  melden(war ? 'Änderungen gespeichert' : `Stand für ${g.name} gespeichert`);
}
/* Der laufende Satz zur Auswahl: gleiches Spiel, gleiche Spieler. */
function laufenderSatz() {
  const l = offeneSaetze().filter(p => p.game === e.game && p.scores.length === e.pl.length && p.scores.every(s => e.pl.includes(s.p)));
  return l.find(p => p.id === e.satz) || l[0];
}
function satzFelder(g) {
  const p = laufenderSatz(), ohne = g.rule === 'ohne';
  if (p) e.pl = p.scores.map(s => s.p);
  return `<fieldset><legend>${p ? 'Laufender Satz' : 'Neuer Satz'}</legend>
    <p class="leise">${p ? esc(satzText(g, p)) : `${satzRegel(g)}.`}</p>
    ${e.pl.map((id, i) => { const x = spieler(id), st = p ? p.scores[i].s : 0; return `<div class="stand satz"><span class="name">${kegel(x.color, 'klein')}<span>${esc(x.name)}</span></span><span class="summe zahl"><span class="sr">Stand </span>${zahl(st)}</span>${ohne ? `<button type="button" class="knopf haupt" data-a="rundensieg" data-id="${esc(id)}" data-f="w-${esc(id)}" aria-label="Sieg für ${esc(x.name)} eintragen">+1 Sieg</button>` : `<input type="number" step="any" data-pkt="${esc(id)}" data-f="s-${esc(id)}" value="${esc(e.pkt[id] ?? '')}" placeholder="0" aria-label="Punkte von ${esc(x.name)} in dieser Partie" enterkeyhint="next">`}</div>`; }).join('')}
    <p class="leise" style="margin-top:.5rem">${ohne ? 'Tippe nach jeder Partie bei der Person, die gewonnen hat, auf „+1 Sieg“. Das wird sofort gespeichert.' : 'Links der Stand im Satz, rechts die Punkte aus dieser Partie. Leer zählt als 0.'}</p>
    ${p ? `<p class="zahl" style="margin-top:.6rem">Bisher ${partien(p.runden.length)}: ${p.runden.map(x => x.s.map(zahl).join('\u00a0:\u00a0')).join(', ')}</p><p class="leise" style="margin-top:.5rem">Alles gespeichert. Der Satz bleibt offen, du kannst jederzeit weiterspielen.</p>` : ''}</fieldset>`;
}
function rundeSpeichern(g) {
  tagPruefen();
  const f = $('#e-fehler'), ohne = g.rule === 'ohne', kaputt = $$('[data-pkt]').some(i => i.validity.badInput);
  const w = e.pl.map(id => ohne ? +(e.sieger || []).includes(id) : punkt(id));
  if (!ohne && !kaputt && laufenderSatz() && w.every(x => x == null)) { f.textContent = ''; melden('Der Stand ist schon gespeichert. Trag die Punkte ein, sobald die nächste Partie fertig ist.'); return; }
  f.textContent = !e.date ? 'Wähle ein Datum.' : e.pl.length < 2 ? 'Wähle mindestens zwei Spieler aus.' : kaputt ? 'Ein Punktestand ist keine Zahl.'
    : ohne && !w.includes(1) ? 'Tippe an, wer diese Partie gewonnen hat.' : !ohne && w.every(x => x == null) ? 'Trage die Punkte dieser Partie ein.' : '';
  if (f.textContent) return;
  const da = laufenderSatz(), id = da ? da.id : uid(), runde = { d: e.date, s: w.map(x => x || 0) };
  const neu = da ? JSON.parse(JSON.stringify(da)) : { id, game: e.game, variant: e.variant, date: e.date, scores: e.pl.map(p => ({ p, s: 0 })), winners: [], runden: [] };
  neu.runden.push(runde); satzRechnen(neu, g);
  const alt = e;
  e = { ...e, satz: id, pkt: {}, sieger: null };
  const text = neu.offen ? (ohne ? `Sieg für ${spieler(e.pl[w.indexOf(1)]).name} gespeichert` : 'Partie gespeichert') : `Satz gewonnen: ${spieler(neu.winners[0]).name} mit ${neu.scores.map(x => zahl(x.s)).join(' : ')}. Ein neuer Satz beginnt.`;
  if (!aendern(() => { const i = db.plays.findIndex(x => x.id === id); if (i < 0) db.plays.push(neu); else db.plays[i] = neu; }, text, true)) { e = alt; zeichnen(); return; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
function satzAendern() {
  const g = spiel(e.game);
  return `<div class="breite"><section><form class="block" id="partie" novalidate><div><h1>Satz ändern</h1><p class="leise">${esc(g.name)}${g.satz ? `, ${satzRegel(g)}` : ''}</p></div>
    <div class="rollen"><table class="runden"><thead><tr><th>Partie</th>${e.pl.map(id => `<th>${esc(spieler(id).name)}</th>`).join('')}<th><span class="sr">Entfernen</span></th></tr></thead><tbody>
    ${e.runden.map((x, i) => `<tr><td>${i + 1}</td>${x.s.map((v, j) => `<td><input type="number" step="any" data-r="${i}-${j}" value="${esc(v)}" aria-label="Partie ${i + 1}, ${esc(spieler(e.pl[j]).name)}"></td>`).join('')}<td><button type="button" class="knopf weg" data-a="runde-weg" data-id="${i}" aria-label="Partie ${i + 1} entfernen">×</button></td></tr>`).join('')}</tbody></table></div>
    <p class="leise">Beim Speichern wird neu berechnet, ob der Satz zu Ende ist und wer gewonnen hat.</p>
    <p class="fehler" id="e-fehler" role="alert"></p>
    <div class="reihe"><button class="knopf haupt">Änderungen speichern</button><button type="button" class="knopf" data-a="abbrechen">Abbrechen</button></div></form></section></div>`;
}
function satzSpeichern() {
  const f = $('#e-fehler'), g = spiel(e.game), alt = db.plays.find(x => x.id === e.id);
  const kaputt = $$('[data-r]').some(i => i.validity.badInput);
  f.textContent = !alt ? 'Dieser Satz wurde auf einem anderen Gerät gelöscht.' : kaputt ? 'Ein Punktestand ist keine Zahl.' : !e.runden.length ? 'Ein Satz braucht mindestens eine Partie. Zum Löschen geh im Verlauf auf „Ändern“ und dann auf „Löschen“.' : '';
  if (f.textContent) return;
  const neu = { ...alt, scores: e.pl.map(p => ({ p, s: 0 })), runden: e.runden.map(x => ({ d: x.d, s: x.s.map(v => Number(v) || 0) })) };
  satzRechnen(neu, g);
  if (!aendern(() => { db.plays[db.plays.findIndex(x => x.id === neu.id)] = neu; })) return;
  e = null; gehe('verlauf');
  melden(neu.offen ? 'Gespeichert, der Satz läuft noch' : `Gespeichert, der Satz geht an ${spieler(neu.winners[0]).name}`);
}
/* Bleibt die App über Nacht offen, gilt der neue Tag, außer das Datum wurde von Hand gewählt. */
const tagPruefen = () => { if (e && !e.id && !e.datFix) e.date = heute(); };
function eintragen() {
  if (!e) e = entwurf();
  if (e.runden) return satzAendern();
  tagPruefen();
  e.pl = e.pl.filter(spieler);
  if (!spiel(e.game) || (spiel(e.game).deleted && !e.id)) e.game = (aktiv(db.games)[0] || {}).id;
  const g = spiel(e.game);
  if (!g) return `<div class="breite"><section class="block"><h1>Partie eintragen</h1><p>Lege zuerst ein Spiel an, dann kannst du Partien eintragen.</p><div><button class="knopf haupt" data-a="spiel-neu">Spiel hinzufügen</button></div></section></div>`;
  const satz = g.satz && !e.id && !e.nach;
  // Einen laufenden Satz gleich mit seinen Spielern vorschlagen.
  if (satz && e.vor !== g.id) { e.vor = g.id; const p = offeneSaetze().find(x => x.game === g.id); if (p && !e.pl.length) e.pl = p.scores.map(s => s.p); }
  const v = varianteWaehlen(g), vs = varianten(g), n = e.pl.length, w = sieger();
  const games = aktiv(db.games); if (g.deleted) games.push(g);
  const ps = aktiv(db.players); e.pl.forEach(id => { if (spieler(id).deleted) ps.push(spieler(id)); });
  return `<div class="breite"><section><form class="block" id="partie" novalidate>
    <h1>${e.nach ? (e.id ? 'Stand ändern' : 'Stand nachtragen') : e.id ? 'Partie ändern' : 'Partie eintragen'}</h1>
    ${e.id ? '' : `<div class="wahl" role="group" aria-label="Was möchtest du eintragen?"><button type="button" class="chip" data-a="modus" data-id="" data-f="m-neu" aria-pressed="${!e.nach}">Neue Partie</button><button type="button" class="chip" data-a="modus" data-id="nach" data-f="m-nach" aria-pressed="${!!e.nach}">Bisheriger Stand</button></div>`}
    <div class="block" style="gap:.6rem"><label class="feld"><b>Spiel</b><select id="e-spiel" data-f="e-spiel">${games.map(x => `<option value="${esc(x.id)}" ${x === g ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${vs.length > 1 ? `<div class="wahl" role="group" aria-label="Variante">${vs.map(x => `<button type="button" class="chip" data-a="variante" data-id="${esc(x.id)}" data-f="v-${esc(x.id)}" aria-pressed="${x === v}">${esc(x.name)}, ${spanne(x)}</button>`).join('')}</div>` : `<p class="leise">${ARTEN[g.type]}, ${spanne(v)}</p>`}
      <div><button type="button" class="knopf" data-a="spiel-neu">Neues Spiel hinzufügen</button></div></div>
    <label class="feld"><b>${e.nach ? 'Stand vom' : 'Datum'}</b><input type="date" id="e-datum" value="${esc(e.date)}" required style="max-width:12rem"></label>
    <fieldset><legend>Wer spielt mit?</legend>
      <div class="wahl">${ps.map(p => `<button type="button" class="chip" data-a="mit" data-id="${esc(p.id)}" data-f="p-${esc(p.id)}" aria-pressed="${e.pl.includes(p.id)}">${kegel(p.color, 'klein')}${esc(p.name)}</button>`).join('')}</div>
      <div class="neu"><input id="e-neu" data-f="e-neu" maxlength="40" placeholder="Neuer Name" aria-label="Neuer Spielername" autocomplete="off" enterkeyhint="done"><button type="button" class="knopf" data-a="name-neu">Hinzufügen</button></div>
    </fieldset>
    ${n && (n < v.min || n > v.max) ? `<p class="hinweis">${esc(v.name)} ist für ${spanne(v)}, ausgewählt ${n === 1 ? 'ist 1' : `sind ${n}`}. Eintragen geht trotzdem.</p>` : ''}
    ${n && e.nach ? standFelder(g) : n && satz ? satzFelder(g) : n ? `<fieldset><legend>${g.rule === 'ohne' ? 'Wer hat gewonnen?' : 'Spielstand'}</legend>
      ${e.pl.map(id => { const p = spieler(id); return `<div class="stand ${g.rule === 'ohne' ? 'ohne' : ''}"><span class="name">${kegel(p.color, 'klein')}<span>${esc(p.name)}</span></span>${g.rule === 'ohne' ? '' : `<input type="number" step="any" data-pkt="${esc(id)}" data-f="s-${esc(id)}" value="${esc(e.pkt[id] ?? '')}" aria-label="Punkte von ${esc(p.name)}" enterkeyhint="next">`}<button type="button" class="chip sieg" data-a="sieg" data-id="${esc(id)}" data-f="w-${esc(id)}" aria-pressed="${w.includes(id)}" aria-label="${esc(p.name)} hat gewonnen">Sieg</button></div>`; }).join('')}
      ${g.rule === 'ohne' ? '' : `<p class="leise" style="margin-top:.5rem">${WERTUNG[g.rule]}. Der Sieg wird automatisch markiert, du kannst ihn antippen und ändern.</p>`}</fieldset>` : ''}
    <p class="fehler" id="e-fehler" role="alert"></p>
    <div class="reihe">${satz && n && g.rule === 'ohne' ? '' : `<button class="knopf haupt">${e.id ? 'Änderungen speichern' : e.nach ? 'Stand speichern' : 'Partie speichern'}</button>`}${e.id ? '<button type="button" class="knopf" data-a="abbrechen">Abbrechen</button>' : ''}</div>
  </form></section></div>`;
}
function siegerZeigen() { const w = sieger(); $$('.sieg').forEach(b => b.setAttribute('aria-pressed', w.includes(b.dataset.id))); }
function partieSpeichern() {
  tagPruefen();
  if (e.runden) return satzSpeichern();
  if (e.nach) return standSpeichern();
  if (spiel(e.game).satz && !e.id) return rundeSpeichern(spiel(e.game));
  const w = sieger(), f = $('#e-fehler');
  const kaputt = $$('[data-pkt]').find(i => i.validity.badInput);
  f.textContent = '';
  const fehl = !e.date ? 'Wähle ein Datum.' : !e.pl.length ? 'Wähle aus, wer mitgespielt hat.' : kaputt ? 'Ein Punktestand ist keine Zahl.' : !w.length ? 'Trage alle Punkte ein oder tippe bei der Person, die gewonnen hat, auf „Sieg“.' : '';
  if (fehl) { f.textContent = fehl; return; }
  const ohne = spiel(e.game).rule === 'ohne';
  const p = { id: e.id || uid(), game: e.game, variant: e.variant, date: e.date, scores: e.pl.map(id => ({ p: id, s: ohne ? null : punkt(id) })), winners: w };
  const war = !!e.id;
  if (!aendern(() => { const i = db.plays.findIndex(x => x.id === p.id); if (i < 0) db.plays.push(p); else db.plays[i] = p; })) return;
  // Gleiche Runde bleibt für die nächste Partie ausgewählt.
  e = war ? null : { ...entwurf(), game: p.game, pl: p.scores.map(s => s.p).filter(id => !spieler(id).deleted) };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  gehe(war ? 'verlauf' : 'rang');
  melden(war ? 'Änderungen gespeichert' : 'Partie gespeichert');
}

/* ---------- Verlauf ---------- */
function punkteListe(p, g) {
  if (p.stand) return `<ul class="punkte zahl">${p.scores.map((s, i) => [s, p.stand[i]]).sort((a, b) => b[1] - a[1]).map(([s, n]) => `<li>${kegel(spieler(s.p).color, 'klein')}<span>${esc(spieler(s.p).name)} ${n} ${n === 1 ? 'Sieg' : 'Siege'}</span></li>`).join('')}</ul>`;
  const sc = [...p.scores].sort((a, b) => p.winners.includes(b.p) - p.winners.includes(a.p) || (g.rule === 'tief' ? (a.s ?? Infinity) - (b.s ?? Infinity) : (b.s ?? -Infinity) - (a.s ?? -Infinity)) || 0);
  return `<ul class="punkte zahl">${sc.map(s => `<li class="${p.winners.includes(s.p) ? 'gewonnen' : ''}">${kegel(spieler(s.p).color, 'klein')}<span>${esc(spieler(s.p).name)}${s.s == null ? '' : ` ${zahl(s.s)}`}</span>${p.winners.includes(s.p) ? '<span class="krone">Sieg</span>' : ''}</li>`).join('')}</ul>`;
}
function verlauf() {
  const tage = new Map();
  neuste().forEach(p => tage.set(p.date, [...(tage.get(p.date) || []), p]));
  return `<div class="breite"><section><h1>Verlauf</h1></section>
  ${tage.size ? [...tage].map(([d, ps]) => `<section><h2>${datum(d)}</h2><ul class="liste">${ps.map(p => {
    const g = spiel(p.game), v = g.variants.find(x => x.id === p.variant);
    return `<li class="partie"><div class="oben"><div><h3>${esc(g.name)}</h3>${v && g.variants.length > 1 ? `<span class="leise">${esc(v.name)}</span>` : ''}${p.stand ? `<span class="leise">${v && g.variants.length > 1 ? ', ' : ''}Nachgetragener Stand</span>` : ''}${p.runden ? `<span class="leise">${v && g.variants.length > 1 ? ', ' : ''}${p.offen ? 'Satz läuft noch' : 'Satz'}, ${partien(p.runden.length)}</span>` : ''}</div><button class="knopf" data-a="partie-auf" data-id="${esc(p.id)}" aria-label="${esc(g.name)} ändern">Ändern</button></div>
    ${punkteListe(p, g)}</li>`;
  }).join('')}</ul></section>`).join('') : '<p>Hier erscheinen deine Partien, sobald du die erste eingetragen hast.</p><p style="margin-top:1rem"><a class="knopf haupt" href="#neu">Partie eintragen</a></p>'}</div>`;
}
function partieDialog(p) {
  dlg.innerHTML = `<form method="dialog"><h2>${esc(spiel(p.game).name)}</h2><p class="leise">${datum(p.date)}</p><div class="reihe"><button type="button" class="knopf haupt" data-a="partie-edit" data-id="${esc(p.id)}">${p.stand ? 'Stand' : p.runden ? 'Satz' : 'Partie'} ändern</button><button type="button" class="knopf weg" data-a="partie-weg" data-id="${esc(p.id)}">Löschen</button><button class="knopf">Schließen</button></div></form>`;
  dlg.showModal();
}

/* ---------- Verwalten ---------- */
function listen() {
  const gs = aktiv(db.games), ps = aktiv(db.players);
  return `<div class="breite"><section><h1>Verwalten</h1></section>
  <section><h2>Spieler</h2><ul class="liste">${ps.map(p => `<li><span class="name">${kegel(p.color, 'klein')}<span>${esc(p.name)}</span></span><button class="knopf" data-a="spieler-auf" data-id="${esc(p.id)}" aria-label="${esc(p.name)} ändern">Ändern</button></li>`).join('') || '<li class="leise">Noch keine Spieler angelegt.</li>'}</ul><p style="margin-top:.8rem"><button class="knopf haupt" data-a="spieler-neu">Spieler hinzufügen</button></p></section>
  <section><h2>Spiele</h2><ul class="liste">${gs.map(g => `<li><span><b style="font-weight:500">${esc(g.name)}</b><br><span class="leise">${ARTEN[g.type]}, ${g.variants.filter(v => !v.deleted).map((v, i) => i ? `${esc(v.name)} ${spanne(v)}` : spanne(v)).join(', ')}${g.satz ? `, ${satzRegel(g)}` : ''}</span></span><button class="knopf" data-a="spiel-auf" data-id="${esc(g.id)}" aria-label="${esc(g.name)} ändern">Ändern</button></li>`).join('') || '<li class="leise">Noch keine Spiele angelegt.</li>'}</ul><p style="margin-top:.8rem"><button class="knopf haupt" data-a="spiel-neu">Spiel hinzufügen</button></p></section>
  ${abgleichBereich()}
  <section class="block" style="gap:.8rem"><h2 style="margin:0">Sicherung</h2><p>${zustand() ? 'Eine geladene Sicherung ersetzt die Daten auf allen verbundenen Geräten.' : 'Alle Daten liegen nur in diesem Browser auf diesem Gerät. Speichere ab und zu eine Sicherung. Mit ihr kannst du die Daten auch auf ein anderes Gerät übertragen.'}</p><div class="reihe"><button class="knopf" data-a="export">Sicherung speichern</button><button class="knopf" data-a="import">Sicherung laden</button></div></section></div>`;
}
function spielerDialog(p) {
  dlg.innerHTML = `<form id="f-spieler" data-id="${p ? esc(p.id) : ''}"><h2>${p ? 'Spieler ändern' : 'Spieler hinzufügen'}</h2>
    <label class="feld">Name<input name="name" maxlength="40" required autocomplete="off" value="${p ? esc(p.name) : ''}"></label>
    <fieldset><legend>Spielfarbe</legend><div class="farben">${FARBEN.map(([n], i) => `<label title="${n}"><input type="radio" name="farbe" value="${i}" aria-label="${n}" ${p && p.color === i ? 'checked' : ''}>${kegel(i, 'klein')}</label>`).join('')}</div></fieldset>
    <p class="fehler" role="alert"></p>
    <div class="reihe"><button class="knopf haupt">Speichern</button><button type="button" class="knopf" data-a="zu">Abbrechen</button>${p ? `<button type="button" class="knopf weg" data-a="spieler-weg" data-id="${esc(p.id)}">Löschen</button>` : ''}</div></form>`;
  dlg.showModal();
}
const zusatz = v => `<div class="zusatz" data-id="${v ? esc(v.id) : ''}"><label class="feld">Name<input data-z="name" maxlength="40" value="${v ? esc(v.name) : 'mit Ergänzung'}"></label><label class="feld">von<input data-z="min" type="number" min="1" max="99" value="${v ? v.min : 5}"></label><label class="feld">bis<input data-z="max" type="number" min="1" max="99" value="${v ? v.max : 6}"></label><button type="button" class="knopf weg" data-a="zusatz-weg" aria-label="Ergänzung entfernen">×</button></div>`;
const satzFrage = art => art === 'ziel' ? 'Punkte, bei denen der Satz endet' : 'Punkte Vorsprung zum Gewinnen';
function spielDialog(g) {
  const vs = g ? g.variants.filter(v => !v.deleted) : [{ min: 2, max: 4 }];
  const opt = (o, w) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${k === w ? 'selected' : ''}>${t}</option>`).join('');
  dlg.innerHTML = `<form id="f-spiel" data-id="${g ? esc(g.id) : ''}" novalidate><h2>${g ? 'Spiel ändern' : 'Spiel hinzufügen'}</h2>
    <label class="feld">Name<input name="name" maxlength="60" autocomplete="off" value="${g ? esc(g.name) : ''}"></label>
    <label class="feld">Art<select name="art">${opt(ARTEN, g ? g.type : 'brett')}</select></label>
    <label class="feld">Wertung<select name="wertung">${opt(WERTUNG, g ? g.rule : 'hoch')}</select></label>
    <label class="feld">Sätze<select name="satzart">${opt(SATZ, g && g.satz ? g.satz.art : '')}</select></label>
    <label class="feld" id="satz-n" ${g && g.satz ? '' : 'hidden'}><span>${satzFrage(g && g.satz ? g.satz.art : '')}</span><input name="satzn" type="number" min="1" max="99999" value="${g && g.satz ? g.satz.n : 5}" style="max-width:8rem"></label>
    <div class="paar"><label class="feld">Spieler von<input name="min" type="number" min="1" max="99" value="${vs[0].min}"></label><label class="feld">bis<input name="max" type="number" min="1" max="99" value="${vs[0].max}"></label></div>
    <fieldset><legend>Ergänzungen</legend><div id="zusaetze">${vs.slice(1).map(zusatz).join('')}</div><button type="button" class="knopf" data-a="zusatz-neu">Ergänzung hinzufügen</button></fieldset>
    <p class="fehler" role="alert"></p>
    <div class="reihe"><button class="knopf haupt">Speichern</button><button type="button" class="knopf" data-a="zu">Abbrechen</button>${g ? `<button type="button" class="knopf weg" data-a="spiel-weg" data-id="${esc(g.id)}">Löschen</button>` : ''}</div></form>`;
  dlg.showModal();
}
function spielerSpeichern(f) {
  const name = f.elements.name.value.trim(), farbe = f.elements.farbe.value, id = f.dataset.id;
  const fehl = t => { $('.fehler', f).textContent = t; };
  if (!name) return fehl('Gib einen Namen ein.');
  const alt = db.players.find(p => p.id !== id && gleich(p.name, name));
  if (alt && (!alt.deleted || id)) return fehl(alt.deleted ? `${alt.name} gibt es schon in alten Partien. Wähle einen anderen Namen.` : `${alt.name} gibt es schon.`);
  dlg.close();
  aendern(() => {
    if (id) { const p = spieler(id); p.name = name; if (farbe) p.color = +farbe; }
    else spielerAnlegen(name, farbe ? +farbe : null);
  }, id ? 'Änderungen gespeichert' : `${name} hinzugefügt`);
}
function spielSpeichern(f) {
  const el = f.elements, id = f.dataset.id, name = el.name.value.trim(), g = spiel(id);
  const fehl = t => { $('.fehler', f).textContent = t; };
  if (!name) return fehl('Gib dem Spiel einen Namen.');
  const alt = db.games.find(x => x.id !== id && gleich(x.name, name));
  if (alt && (!alt.deleted || id)) return fehl(alt.deleted ? `${alt.name} gibt es schon in alten Partien. Wähle einen anderen Namen.` : `${alt.name} gibt es schon.`);
  const ziel = g || alt, basis = ziel && ziel.variants.find(v => !v.deleted);
  const variants = [{ id: basis ? basis.id : uid(), name: basis ? basis.name : 'Grundspiel', min: +el.min.value, max: +el.max.value },
    ...$$('.zusatz', f).map(z => ({ id: z.dataset.id || uid(), name: $('[data-z=name]', z).value.trim(), min: +$('[data-z=min]', z).value, max: +$('[data-z=max]', z).value }))];
  if (variants.some(v => !v.name)) return fehl('Gib jeder Ergänzung einen Namen.');
  if (variants.some(v => ![v.min, v.max].every(n => Number.isInteger(n) && n > 0 && n < 100) || v.min > v.max)) return fehl('Prüfe die Spielerzahl: „von“ darf nicht größer sein als „bis“.');
  const satz = el.satzart.value ? { art: el.satzart.value, n: +el.satzn.value } : null;
  if (satz && !(Number.isInteger(satz.n) && satz.n > 0 && satz.n < 100000)) return fehl('Gib bei den Sätzen eine ganze Zahl ab 1 ein.');
  dlg.close();
  const neuId = ziel ? ziel.id : uid();
  if (!aendern(() => {
    const neu = { id: neuId, name, type: el.art.value, rule: el.wertung.value, variants, ...(satz ? { satz } : {}) };
    if (!ziel) { db.games.push(neu); return; }
    // Entfernte Ergänzungen bleiben für alte Partien erhalten.
    ziel.variants.filter(v => !variants.some(x => x.id === v.id) && db.plays.some(p => p.game === ziel.id && p.variant === v.id)).forEach(v => variants.push({ ...v, deleted: true }));
    delete ziel.deleted; delete ziel.satz; Object.assign(ziel, neu);
  }, id ? 'Änderungen gespeichert' : `${name} hinzugefügt`)) return;
  if (!id && seite() === 'neu' && e) { e.game = neuId; e.fix = false; e.sieger = null; zeichnen(); }
}
/* Spieler und Spiele werden nur ausgeblendet: Auch ein anderes Gerät kann noch Partien mit ihnen haben. */
function loeschen(liste, id, text) {
  dlg.close();
  aendern(() => {
    if (liste === 'plays') db.plays = db.plays.filter(x => x.id !== id);
    else db[liste].find(x => x.id === id).deleted = true;
    if (e && liste === 'players') e.pl = e.pl.filter(x => x !== id);
  }, text, true);
}

/* ---------- Sicherung ---------- */
function exportieren() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
  a.download = `spiele-statistik-${heute()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('#datei').onchange = async ev => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  let neu;
  try { neu = pruefen(JSON.parse(await f.text())); }
  catch { melden('Diese Datei ist keine gültige Sicherung. Deine Daten sind unverändert.'); return; }
  e = null;
  aendern(() => { db = neu; }, `Sicherung geladen, ${partien(anzahl(neu.plays))}`, true);
};

/* ---------- Navigation und Ereignisse ---------- */
const SEITEN = { rang: rangliste, neu: eintragen, verlauf, listen };
const seite = () => { const h = location.hash.slice(1); return Object.hasOwn(SEITEN, h) ? h : 'rang'; };
function zeichnen() {
  const f = document.activeElement && document.activeElement.dataset.f;
  app.innerHTML = SEITEN[seite()]();
  $$('nav a').forEach(a => { if (a.hash === '#' + seite()) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (f) { const z = $(`[data-f="${CSS.escape(f)}"]`); if (z) z.focus({ preventScroll: true }); }
}
function gehe(s) { if (seite() === s) zeichnen(); else location.hash = s; }
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); if (e && e.id && seite() !== 'neu') e = null; zeichnen(); scrollTo(0, 0); app.focus({ preventScroll: true }); });
addEventListener('storage', ev => { if (ev.key === KEY) { laden(); if (!dlg.open) zeichnen(); } });

function nameNeu() {
  const i = $('#e-neu'), name = i.value.trim();
  if (!name) { i.focus(); return; }
  aendern(() => { const p = spielerAnlegen(name); if (!e.pl.includes(p.id)) e.pl.push(p.id); e.sieger = null; });
  $('#e-neu').focus();
}
const AKTION = {
  variante: id => { e.variant = id; e.fix = true; zeichnen(); },
  mit: id => { e.pl = e.pl.includes(id) ? e.pl.filter(x => x !== id) : [...e.pl, id]; e.sieger = null; zeichnen(); },
  sieg: id => { const w = sieger(); e.sieger = w.includes(id) ? w.filter(x => x !== id) : [...w, id]; siegerZeigen(); },
  modus: id => { e.nach = !!id; e.pkt = {}; e.sieger = null; zeichnen(); },
  rundensieg: id => {
    if (Date.now() - (e.getippt || 0) < 700) return; // Doppeltipp zählt nur einmal
    e.sieger = [id]; e.getippt = Date.now(); rundeSpeichern(spiel(e.game));
    e.sieger = null;
  },
  weiter: id => { const p = db.plays.find(x => x.id === id); if (!p) return; e = { ...entwurf(), game: p.game, variant: p.variant, fix: true, satz: id, vor: p.game, pl: p.scores.map(s => s.p) }; gehe('neu'); },
  'runde-weg': id => { e.runden.splice(+id, 1); zeichnen(); },
  'name-neu': nameNeu,
  abbrechen: () => { e = null; gehe('verlauf'); },
  'partie-auf': id => partieDialog(db.plays.find(p => p.id === id)),
  'partie-edit': id => { const p = db.plays.find(x => x.id === id); dlg.close(); if (!p) { zeichnen(); melden('Diese Partie wurde auf einem anderen Gerät gelöscht'); return; } bearbeiten(p); gehe('neu'); },
  'partie-weg': id => { const p = db.plays.find(x => x.id === id); loeschen('plays', id, p && p.stand ? 'Stand gelöscht' : p && p.runden ? 'Satz gelöscht' : 'Partie gelöscht'); },
  'spieler-neu': () => spielerDialog(),
  'spieler-auf': id => spielerDialog(spieler(id)),
  'spieler-weg': id => { const b = db.plays.some(p => p.scores.some(s => s.p === id)); loeschen('players', id, `${spieler(id).name} gelöscht${b ? ', alte Partien bleiben erhalten' : ''}`); },
  'spiel-neu': () => spielDialog(),
  'spiel-auf': id => spielDialog(spiel(id)),
  'spiel-weg': id => { const b = db.plays.some(p => p.game === id); loeschen('games', id, `${spiel(id).name} gelöscht${b ? ', alte Partien bleiben erhalten' : ''}`); },
  'zusatz-neu': () => { $('#zusaetze').insertAdjacentHTML('beforeend', zusatz()); $('#zusaetze').lastElementChild.querySelector('input').select(); },
  'zusatz-weg': (id, b) => b.closest('.zusatz').remove(),
  zu: () => dlg.close(),
  export: exportieren,
  import: () => $('#datei').click(),
};
document.addEventListener('click', ev => { const b = ev.target.closest('[data-a]'); if (b) AKTION[b.dataset.a](b.dataset.id, b); });
document.addEventListener('submit', ev => {
  const f = ev.target;
  if (f.id === 'partie') { ev.preventDefault(); partieSpeichern(); }
  if (f.id === 'f-spieler') { ev.preventDefault(); spielerSpeichern(f); }
  if (f.id === 'f-spiel') { ev.preventDefault(); spielSpeichern(f); }
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.pkt) { e.pkt[t.dataset.pkt] = t.value; e.sieger = null; siegerZeigen(); }
  if (t.dataset.r) { const [i, j] = t.dataset.r.split('-'); e.runden[i].s[j] = t.value; }
  if (t.id === 'e-datum') { e.date = t.value; e.datFix = true; }
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.name === 'satzart') { const l = $('#satz-n'); l.hidden = !t.value; $('span', l).textContent = satzFrage(t.value); }
  if (t.id === 'filter') { filter = t.value; zeichnen(); }
  if (t.id === 'e-spiel') { e.game = t.value; e.variant = null; e.fix = false; e.sieger = null; zeichnen(); }
});
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Enter') return;
  if (ev.target.id === 'e-neu') { ev.preventDefault(); nameNeu(); }
  if (ev.target.dataset.pkt) { // Enter springt zum nächsten Punktefeld
    const l = $$('[data-pkt]'), n = l[l.indexOf(ev.target) + 1];
    if (n) { ev.preventDefault(); n.focus(); }
  }
});

laden();
addEventListener('DOMContentLoaded', zeichnen);
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Neue Version: einmal neu laden, außer es wird gerade etwas eingegeben.
  const war = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (war && seite() !== 'neu' && !dlg.open) location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
