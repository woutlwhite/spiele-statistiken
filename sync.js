'use strict';
/* Abgleich mit server/api.php (SQLite). Die App arbeitet immer lokal, übertragen werden nur Änderungen.
   Jeder Datensatz hat einen Schlüssel wie "plays/abc"; bei Konflikten gilt die zuletzt übertragene Fassung. */
const SKEY = KEY + ':sync';
// Auf GitHub Pages liegt nur die App, der Speicher ist auf dem eigenen Webspace.
const API = location.hostname.endsWith('.github.io') ? 'https://blosshaxat.at/spiele-statistiken/api.php' : 'server/api.php';
const TEILE = ['players', 'games', 'plays'];
let server = 'unbekannt'; // unbekannt | fehlt | neu | bereit | gestoert
let serverFehler = '', letzter = null, laeuft = false, nochmal = false, warte = 0;

// Spiele und Partien mit Sätzen (v2) und nachgetragene Stände (v3) werden verpackt übertragen. Eine ältere App-Version kann sie dann nicht lesen
// und bricht ab, statt sie ohne die Sätze zurückzuschreiben.
const packen = x => JSON.stringify(x.stand ? { id: x.id, v3: x } : x.satz || x.runden ? { id: x.id, v2: x } : x);
const auspacken = v => { const x = JSON.parse(v); return x.v3 || x.v2 || x; };
const karte = d => new Map(TEILE.flatMap(t => pruefen(d)[t].map(x => [`${t}/${x.id}`, packen(x)])));
function ausKarte(m) {
  const d = { players: [], games: [], plays: [] };
  m.forEach((v, k) => d[k.split('/')[0]].push(auspacken(v)));
  // Fehlt ein Bezug (z. B. nach gleichzeitigem Rückgängig), bleibt die Partie mit Platzhalter erhalten.
  const da = t => new Set(d[t].map(x => x.id)), ps = da('players'), gs = da('games');
  d.plays.forEach(p => {
    if (!gs.has(p.game)) { gs.add(p.game); d.games.push({ id: p.game, name: 'Unbekanntes Spiel', type: 'sonst', rule: 'hoch', variants: [{ id: p.variant, name: 'Grundspiel', min: 1, max: 99 }], deleted: true }); }
    p.scores.forEach(s => { if (!ps.has(s.p)) { ps.add(s.p); d.players.push({ id: s.p, name: 'Unbekannt', color: 6, deleted: true }); } });
  });
  return pruefen(d);
}
function unterschied(alt, neu) {
  const l = [];
  neu.forEach((v, k) => { if (alt.get(k) !== v) l.push([k, v]); });
  alt.forEach((_, k) => { if (!neu.has(k)) l.push([k, null]); });
  return l;
}
const einsetzen = (m, l) => { l.forEach(([k, v]) => { if (v == null) m.delete(k); else m.set(k, v); }); return m; };

const zustand = () => { try { return JSON.parse(localStorage.getItem(SKEY)); } catch { return null; } };
const merken = z => localStorage.setItem(SKEY, JSON.stringify(z));
const trennen = () => { try { localStorage.removeItem(SKEY); } catch { /* gesperrt */ } };

async function api(aktion, daten = {}, token = '') {
  let r, j;
  try { r = await fetch(API, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Spiele-Token': token }, body: JSON.stringify({ aktion, ...daten }) }); }
  catch { throw new Error('offline'); }
  try { j = await r.json(); } catch { j = null; }
  if (!j || j.app !== 'spiele') throw new Error(r.status >= 500 ? 'server' : 'fehlt');
  if (j.fehler) throw new Error(j.fehler);
  return j;
}
const TEXTE = {
  offline: 'Keine Verbindung. Deine Einträge sind auf diesem Gerät gespeichert und werden später abgeglichen.',
  passwort: 'Das Passwort stimmt nicht.',
  'passwort-laenge': 'Das Passwort braucht 8 bis 72 Zeichen.',
  'schon-eingerichtet': 'Es wurde schon ein Passwort festgelegt. Lade die Seite neu und melde dich damit an.',
  'zu-oft': 'Zu viele falsche Versuche. Probiere es in 15 Minuten wieder.',
  anmeldung: 'Dieses Gerät ist nicht mehr angemeldet. Gib das Passwort neu ein.',
  sqlite: 'PHP auf dem Webspace hat kein SQLite. Aktiviere dort die Erweiterung pdo_sqlite.',
  ordner: 'Der Webspace darf keinen Ordner für die Datenbank anlegen. Prüfe die Schreibrechte.',
  speicher: 'Der Browser konnte die abgeglichenen Daten nicht speichern.',
};
const fehlerText = f => TEXTE[f] || 'Der Abgleich hat nicht funktioniert. Deine Einträge sind auf diesem Gerät gespeichert.';

/* Neu zeichnen, ohne jemanden beim Tippen zu stören. */
function auffrischen() {
  const a = document.activeElement;
  if (dlg.open || (a && a.matches('main input, main select'))) { offen = true; return; }
  zeichnen();
}
let offen = false;
// Solange ein Finger oder die Maus gedrückt ist, nicht neu zeichnen, sonst ginge der Klick verloren.
let gedrueckt = false;
const nachholen = () => setTimeout(() => { if (gedrueckt) nachholen(); else if (offen) { offen = false; auffrischen(); } }, 150);
addEventListener('pointerdown', () => { gedrueckt = true; }, true);
['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => { gedrueckt = false; }, true));
dlg.addEventListener('close', nachholen);
app.addEventListener('focusout', nachholen);

function abgleichen() {
  if (laeuft) { nochmal = true; return; }
  if (!zustand()) return;
  laeuft = true;
  // Nur ein Tab gleicht gleichzeitig ab.
  const los = navigator.locks ? navigator.locks.request(SKEY, einmal) : einmal();
  return los.catch(f => {
    serverFehler = f.message;
    if (f.message === 'anmeldung') { trennen(); return api('status').then(r => { server = r.eingerichtet ? 'bereit' : 'neu'; }, () => { server = 'bereit'; }).then(auffrischen); }
    auffrischen();
  }).finally(() => { laeuft = false; if (nochmal) { nochmal = false; bald(); } });
}
async function einmal() {
  const z = zustand();
  if (!z) return;
  const basis = new Map(z.basis), gesendet = karte(db), l = unterschied(basis, gesendet);
  const r = await api('abgleich', { seit: z.rev, aenderungen: l }, z.token);
  if (!zustand() || zustand().token !== z.token) return; // inzwischen getrennt
  einsetzen(einsetzen(basis, l), r.eintraege);
  const jetzt = karte(db);
  // Was während der Übertragung hier geändert wurde, bleibt und geht beim nächsten Mal mit.
  const rein = r.eintraege.filter(([k, v]) => jetzt.get(k) === gesendet.get(k) && (jetzt.get(k) ?? null) !== v);
  if (rein.length) {
    const vorher = db;
    db = ausKarte(einsetzen(jetzt, rein));
    if (!speichern()) { db = vorher; throw new Error('speicher'); }
  }
  try { merken({ token: z.token, rev: r.rev, basis: [...basis] }); } catch { throw new Error('speicher'); }
  const war = serverFehler;
  serverFehler = ''; server = 'bereit'; letzter = new Date();
  if (unterschied(basis, karte(db)).length) nochmal = true;
  if (rein.length || war || seite() === 'listen') auffrischen();
}
const bald = () => { clearTimeout(warte); warte = setTimeout(abgleichen, 400); };

/* Erstes Verbinden: Daten vom Server und von diesem Gerät zusammenführen, gleiche Namen gelten als gleich. */
async function verbinden(aktion, passwort) {
  const { token } = await api(aktion, { passwort });
  const r = await api('abgleich', { seit: 0, aenderungen: [] }, token);
  const dort = einsetzen(new Map(), r.eintraege), weg = new Set(r.eintraege.filter(x => x[1] == null).map(x => x[0]));
  const fern = t => [...dort].filter(([k]) => k.startsWith(t + '/')).map(([, v]) => auspacken(v));
  const hier = pruefen(db), sp = {}, vm = {}, gm = {}, erg = new Map(dort);
  const fp = fern('players'), fg = fern('games');
  hier.players.forEach(p => {
    const t = fp.find(x => x.id === p.id) || fp.find(x => gleich(x.name, p.name));
    sp[p.id] = t ? t.id : p.id;
    if (!t) erg.set('players/' + p.id, packen(p));
  });
  hier.games.forEach(g => {
    const t = fg.find(x => x.id === g.id) || fg.find(x => gleich(x.name, g.name));
    gm[g.id] = t ? t.id : g.id; vm[g.id] = {};
    if (!t) { erg.set('games/' + g.id, packen(g)); return; }
    g.variants.forEach(v => {
      const tv = t.variants.find(x => x.id === v.id) || t.variants.find(x => gleich(x.name, v.name));
      if (tv) vm[g.id][v.id] = tv.id;
      else if (hier.plays.some(p => p.game === g.id && p.variant === v.id)) t.variants.push(v);
    });
    erg.set('games/' + t.id, packen(t));
  });
  hier.plays.forEach(p => {
    const k = 'plays/' + p.id;
    if (dort.has(k) || weg.has(k)) return;
    const f = x => sp[x] || x;
    erg.set(k, packen({ ...p, variant: vm[p.game][p.variant] || p.variant, game: gm[p.game], scores: p.scores.map(s => ({ ...s, p: f(s.p) })), winners: p.winners.map(f) }));
  });
  const vorher = db;
  db = ausKarte(erg);
  if (!speichern()) { db = vorher; throw new Error('speicher'); }
  try { merken({ token, rev: r.rev, basis: [...dort] }); } catch { throw new Error('speicher'); }
  e = null; server = 'bereit'; serverFehler = '';
}

/* ---------- Anzeige ---------- */
const sicher = () => location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
function abgleichHinweis() {
  if (zustand() || (server !== 'bereit' && server !== 'neu')) return '';
  return `<div class="breite"><p class="hinweis" style="margin-top:1.5rem">${server === 'neu' ? 'Lege ein Passwort fest, damit alle Geräte dieselben Daten sehen.' : 'Dieses Gerät ist noch nicht verbunden.'} <a href="#listen" style="color:inherit;font-weight:600">${server === 'neu' ? 'Passwort festlegen' : 'Jetzt verbinden'}</a></p></div>`;
}
function abgleichBereich() {
  const kopf = '<section class="block" style="gap:.8rem"><h2 style="margin:0">Geräte abgleichen</h2>', f = serverFehler ? `<p class="fehler">${esc(fehlerText(serverFehler))}</p>` : '';
  if (zustand()) return `${kopf}<p>Dieses Gerät ist verbunden. Einträge werden automatisch mit deinem Webspace abgeglichen${letzter ? `, zuletzt um ${letzter.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })} Uhr` : ''}.</p>${f}<div class="reihe"><button class="knopf" data-a="abgleich">Jetzt abgleichen</button><button class="knopf" data-a="trennen">Gerät trennen</button></div></section>`;
  if (server === 'gestoert') return `${kopf}${f}</section>`;
  if (server !== 'neu' && server !== 'bereit') return '';
  if (!sicher()) return `${kopf}<p>Öffne die Seite mit <b>https://</b> am Anfang, damit dein Passwort verschlüsselt übertragen wird.</p></section>`;
  const neu = server === 'neu';
  return `${kopf}<p>${neu ? 'Lege ein Passwort fest. Damit verbindest du jedes weitere Gerät.' : 'Gib das Passwort ein, das du beim Einrichten festgelegt hast. Einträge von diesem Gerät bleiben erhalten.'}</p>
    <form id="f-sync" class="block" style="gap:.6rem;max-width:24rem"><input type="text" name="username" value="Spiele-Statistik" autocomplete="username" hidden><label class="feld">Passwort<input type="password" name="passwort" ${neu ? 'minlength="8"' : ''} maxlength="72" required autocomplete="${neu ? 'new-password' : 'current-password'}"></label><p class="fehler" role="alert">${serverFehler ? esc(fehlerText(serverFehler)) : ''}</p><div><button class="knopf haupt">${neu ? 'Passwort festlegen' : 'Gerät verbinden'}</button></div></form></section>`;
}
document.addEventListener('submit', async ev => {
  const f = ev.target;
  if (f.id !== 'f-sync') return;
  ev.preventDefault();
  const b = $('button', f), aus = $('.fehler', f);
  b.disabled = true; aus.textContent = '';
  try {
    await verbinden(server === 'neu' ? 'einrichten' : 'anmelden', f.elements.passwort.value);
    zeichnen(); melden('Gerät verbunden'); abgleichen();
  } catch (x) {
    b.disabled = false;
    aus.textContent = x.message === 'offline' ? 'Keine Verbindung zum Webspace. Probiere es noch einmal.' : fehlerText(x.message);
  }
});
AKTION.abgleich = async () => { await abgleichen(); if (!serverFehler) melden('Abgeglichen'); };
AKTION.trennen = () => {
  const z = zustand();
  if (z) api('abmelden', {}, z.token).catch(() => {});
  trennen(); server = 'bereit'; serverFehler = ''; zeichnen(); melden('Gerät getrennt, die Daten bleiben hier gespeichert');
};

async function serverSuchen() {
  if (zustand()) { abgleichen(); return; }
  try { server = (await api('status')).eingerichtet ? 'bereit' : 'neu'; serverFehler = ''; }
  catch (x) { server = !API.startsWith('https:') && ['fehlt', 'offline'].includes(x.message) ? 'fehlt' : 'gestoert'; serverFehler = server === 'gestoert' ? x.message : ''; }
  if (server !== 'fehlt') auffrischen();
}
addEventListener('online', serverSuchen);
document.addEventListener('visibilitychange', () => { if (!document.hidden) serverSuchen(); });
setInterval(() => { if (!document.hidden && zustand()) abgleichen(); }, 30000);
serverSuchen();
