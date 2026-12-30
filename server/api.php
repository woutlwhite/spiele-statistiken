<?php
/* Speicher für die Spiele-Statistik: eine SQLite-Datei, geschützt durch ein Passwort. Ab PHP 7.4. */
declare(strict_types=1);
ini_set('display_errors', '0');
header_remove('X-Powered-By');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');
header('Vary: Origin');

/* Nur die App auf GitHub Pages bekommt eine Antwort. Wer die Adresse im Browser öffnet, sieht "Not Found".
   Das versteckt den Speicher nur, geschützt sind die Daten durch Passwort und Gerätetoken. */
const ERLAUBT = ['https://woutlwhite.github.io'];
$herkunft = $_SERVER['HTTP_ORIGIN'] ?? '';
$methode = $_SERVER['REQUEST_METHOD'] ?? '';
$lokal = PHP_SAPI === 'cli-server'; // php -S zum Entwickeln
if (!in_array($methode, ['POST', 'OPTIONS'], true) || (!in_array($herkunft, ERLAUBT, true) && !$lokal)) {
  http_response_code(404);
  header('Content-Type: text/html; charset=utf-8');
  exit('<!doctype html><title>404 Not Found</title><h1>Not Found</h1>');
}
if (in_array($herkunft, ERLAUBT, true)) {
  header('Access-Control-Allow-Origin: ' . $herkunft);
  header('Access-Control-Allow-Headers: Content-Type, X-Spiele-Token');
  header('Access-Control-Allow-Methods: POST');
  header('Access-Control-Max-Age: 86400');
}
if ($methode === 'OPTIONS') { http_response_code(204); exit; }
header('Content-Type: application/json; charset=utf-8');

function antwort(array $d, int $code = 200): void { http_response_code($code); echo json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit; }
function fehler(string $was, int $code): void { antwort(['app' => 'spiele', 'fehler' => $was], $code); }
set_exception_handler(function (Throwable $e): void { error_log('spiele-statistiken: ' . $e->getMessage()); fehler('server', 500); });

/* Ordner für die Datenbank: oberhalb von public_html, damit er nicht übers Web erreichbar ist.
   Klappt das nicht, im App-Ordner mit Sperre und zufälligem Dateinamen. */
function datenbankDatei(): string {
  $eigen = getenv('SPIELE_DATEN');
  $orte = $eigen ? [$eigen] : [];
  if (!$eigen) {
    if (preg_match('~^(.*?)/(public_html|htdocs|httpdocs|www|html)(/|$)~', str_replace('\\', '/', __DIR__), $m) && $m[1] !== '') $orte[] = $m[1] . '/spiele-statistiken-daten';
    $orte[] = __DIR__ . '/daten';
  }
  foreach ($orte as $o) if ($da = @glob($o . '/spiele-*.sqlite')) return $da[0];
  foreach ($orte as $o) {
    if (!@is_dir($o) && !@mkdir($o, 0700, true)) continue;
    if (!@is_writable($o)) continue;
    @file_put_contents($o . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
    @file_put_contents($o . '/index.html', '');
    // Sperre, damit zwei erste Aufrufe nicht zwei Datenbanken anlegen.
    $sperre = fopen($o . '/.sperre', 'c');
    if (!$sperre || !flock($sperre, LOCK_EX)) continue;
    if ($da = glob($o . '/spiele-*.sqlite')) return $da[0];
    $datei = $o . '/spiele-' . bin2hex(random_bytes(12)) . '.sqlite';
    if (!touch($datei)) continue;
    chmod($datei, 0600);
    return $datei;
  }
  fehler('ordner', 500);
  return '';
}

if (!in_array('sqlite', class_exists('PDO') ? PDO::getAvailableDrivers() : [], true)) fehler('sqlite', 500);
$roh = (string) file_get_contents('php://input', false, null, 0, 6000001);
if (strlen($roh) > 6000000) fehler('gross', 413);
$ein = json_decode($roh, true);
if (!is_array($ein)) fehler('anfrage', 400);

$db = new PDO('sqlite:' . datenbankDatei(), null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_NUM, PDO::ATTR_TIMEOUT => 8]);
$db->exec('CREATE TABLE IF NOT EXISTS eintraege (schluessel TEXT PRIMARY KEY, daten TEXT, rev INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS eintraege_rev ON eintraege (rev);
  CREATE TABLE IF NOT EXISTS einstellungen (name TEXT PRIMARY KEY, wert TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS geraete (token TEXT PRIMARY KEY, seit TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS versuche (ip TEXT NOT NULL, zeit INTEGER NOT NULL);');

function sql(string $q, array $p = []): PDOStatement { global $db; $s = $db->prepare($q); $s->execute($p); return $s; }
function passwortHash(): ?string { $w = sql("SELECT wert FROM einstellungen WHERE name = 'passwort'")->fetchColumn(); return $w === false ? null : (string) $w; }
function geraet(): array { $t = bin2hex(random_bytes(32)); sql('INSERT INTO geraete VALUES (?, ?)', [hash('sha256', $t), date('c')]); return ['app' => 'spiele', 'token' => $t]; }
$passwort = is_string($ein['passwort'] ?? null) ? $ein['passwort'] : '';

switch ($ein['aktion'] ?? '') {
  case 'status':
    antwort(['app' => 'spiele', 'eingerichtet' => passwortHash() !== null]);

  case 'einrichten':
    if (strlen($passwort) < 8 || strlen($passwort) > 72) fehler('passwort-laenge', 400);
    // INSERT OR IGNORE: nur die erste Einrichtung zählt, auch bei gleichzeitigen Anfragen.
    if (sql("INSERT OR IGNORE INTO einstellungen VALUES ('passwort', ?)", [password_hash($passwort, PASSWORD_DEFAULT)])->rowCount() !== 1) fehler('schon-eingerichtet', 409);
    antwort(geraet());

  case 'anmelden':
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    sql('DELETE FROM versuche WHERE zeit < ?', [time() - 900]);
    if (sql('SELECT COUNT(*) FROM versuche WHERE ip = ?', [$ip])->fetchColumn() >= 10 || sql('SELECT COUNT(*) FROM versuche')->fetchColumn() >= 200) fehler('zu-oft', 429);
    // Versuch vor der Prüfung zählen, damit parallele Anfragen das Limit nicht umgehen.
    sql('INSERT INTO versuche VALUES (?, ?)', [$ip, time()]);
    $h = passwortHash();
    if ($h === null || !password_verify($passwort, $h)) fehler('passwort', 403);
    sql('DELETE FROM versuche WHERE ip = ?', [$ip]);
    antwort(geraet());
}

$token = hash('sha256', (string) ($_SERVER['HTTP_X_SPIELE_TOKEN'] ?? ''));
if (!sql('SELECT 1 FROM geraete WHERE token = ?', [$token])->fetchColumn()) fehler('anmeldung', 401);

switch ($ein['aktion'] ?? '') {
  case 'abmelden':
    sql('DELETE FROM geraete WHERE token = ?', [$token]);
    antwort(['app' => 'spiele']);

  case 'abgleich':
    $seit = $ein['seit'] ?? null; $neu = $ein['aenderungen'] ?? null;
    if (!is_int($seit) || !is_array($neu)) fehler('anfrage', 400);
    foreach ($neu as $n) {
      if (!is_array($n) || !is_string($n[0] ?? null) || !preg_match('~^(players|games|plays)/.{1,80}$~u', $n[0])) fehler('anfrage', 400);
      if (!array_key_exists(1, $n) || ($n[1] !== null && (!is_string($n[1]) || strlen($n[1]) > 100000 || !is_array(json_decode($n[1], true))))) fehler('anfrage', 400);
    }
    $db->exec('BEGIN IMMEDIATE');
    $rev = (int) sql('SELECT COALESCE(MAX(rev), 0) FROM eintraege')->fetchColumn();
    foreach ($neu as $n) {
      $alt = sql('SELECT daten FROM eintraege WHERE schluessel = ?', [$n[0]])->fetch();
      if ($alt && $alt[0] === $n[1]) continue;
      sql('INSERT OR REPLACE INTO eintraege VALUES (?, ?, ?)', [$n[0], $n[1], ++$rev]);
    }
    $liste = sql('SELECT schluessel, daten FROM eintraege WHERE rev > ? ORDER BY rev', [$seit])->fetchAll();
    $db->exec('COMMIT');
    antwort(['app' => 'spiele', 'rev' => $rev, 'eintraege' => $liste]);
}
fehler('aktion', 400);
