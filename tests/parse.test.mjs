/* ============================================================
   Testy parseru tabule SŽ
   Testují se uložené HTML stránky z reálného webu (tests/fixtures)
   a pár ručně sestavených případů, které se v živých datech neobjeví
   pokaždé (výluky, neplatné řádky).
   Spuštění: npm test
   ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBoard } from '../board-parser.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

const TIME = /^\d{1,2}:\d{2}$/;
const LEFTOVER_ENTITY = /&(amp|nbsp|lt|gt|quot|apos|#\d+);/;
const MARKUP = /[<>]/;

/* ---------------- skutečné stránky ze SŽ ---------------- */

test('odjezdy Praha hl.n.: název stanice, počet řádků a první spoj', () => {
  const board = parseBoard(fixture('praha-dep.html'), 'dep');
  assert.equal(board.station, 'Praha hlavní nádraží');
  assert.equal(board.rows.length, 24);
  assert.deepEqual(board.rows[0], {
    time: '11:31',
    expected: '',
    train: 'SC 505',
    carrier: 'ČD',
    line: '',
    platform: '4S',
    dest: 'Ostrava hl.n.',
    via: 'Pardubice hl.n. – Olomouc hl.n. – Ostrava-Svinov'
  });
});

/* kolej SŽ u části spojů ještě nezná – prázdná kolej je platný stav,
   ale když už tam je, musí to být označení koleje a ne kus HTML */
test('odjezdy: každý řádek má čas, vlak a cíl; kolej je vyplněná, když ji SŽ zná', () => {
  const board = parseBoard(fixture('praha-dep.html'), 'dep');
  for (const row of board.rows) {
    assert.match(row.time, TIME);
    assert.ok(row.train, 'vlak nesmí být prázdný');
    assert.ok(row.dest, 'cíl nesmí být prázdný');
    assert.equal(typeof row.platform, 'string');
    if (row.platform) assert.match(row.platform, /^[0-9]{1,2}[A-Z]?$/);
    assert.ok(!('origin' in row), 'odjezd nemá mít směr příjezdu');
    for (const value of Object.values(row)) {
      assert.doesNotMatch(value, MARKUP);
      assert.doesNotMatch(value, LEFTOVER_ENTITY);
    }
  }
});

test('příjezdy Praha hl.n.: šest sloupců, ze směru místo cíle', () => {
  const board = parseBoard(fixture('praha-arr.html'), 'arr');
  assert.equal(board.station, 'Praha hlavní nádraží');
  assert.equal(board.rows.length, 24);
  const first = board.rows[0];
  assert.equal(first.time, '10:51');
  assert.equal(first.expected, '14:01');
  assert.equal(first.train, 'ES 453');
  assert.equal(first.origin, 'Bruxelles-Midi');
  assert.ok(!('dest' in first));
  assert.ok(!('via' in first));
});

test('příjezdy: zpoždění se pozná podle jiného očekávaného času', () => {
  const board = parseBoard(fixture('praha-arr.html'), 'arr');
  const late = board.rows.filter((row) => row.expected && row.expected !== row.time);
  assert.ok(late.length > 0, 'v uložené stránce je alespoň jedno zpoždění');
  for (const row of late) {
    assert.match(row.expected, TIME);
    assert.match(row.origin, /[A-Za-zÀ-ž]/);
  }
});

test('malá stanice: Přeštice má vlastní název i spoje', () => {
  const board = parseBoard(fixture('prestice-dep.html'), 'dep');
  assert.equal(board.station, 'Přeštice');
  assert.equal(board.rows.length, 10);
  assert.equal(board.rows[0].time, '11:52');
  assert.equal(board.rows[0].dest, 'Praha hl.n.');
  assert.equal(board.rows[0].line, 'R16');
});

/* ---------------- výluky a neplatné řádky ---------------- */

let noteId = 900;

function depRow(over) {
  const r = Object.assign({
    time: '12:10', expected: '', train: 'R 1', carrier: 'ČD',
    line: 'R1', dest: 'Plzeň', via: '', platform: '1'
  }, over || {});
  const id = noteId++;
  return '<tr id="xDXDataRow' + id + '"><td>' + r.time + '</td><td>' + r.expected + '</td><td></td>' +
    '<td><div>' + r.train + '</div><div>' + r.carrier + '</div></td><td>' + r.line + '</td><td></td>' +
    '<td>' + r.dest + '</td><td>' + r.via + '</td><td></td><td>' + r.platform + '</td></tr>';
}

function noteRow(text, span) {
  return '<tr id="xDXDataRow' + (noteId++) + '"><td colspan="' + (span || 10) + '">' + text + '</td></tr>';
}

const page = (title, body) => '<html><head><title>' + title + '</title></head><body><table>' + body + '</table></body></html>';

test('výluka pod vlakem se přilepí k tomu vlaku', () => {
  const board = parseBoard(page('Test (odjezdy)',
    depRow() + noteRow('Náhradní doprava autobusem do Berouna')
  ), 'dep');
  assert.equal(board.rows.length, 1);
  assert.equal(board.rows[0].note, 'Náhradní doprava autobusem do Berouna');
  assert.equal(board.rows[0].dest, 'Plzeň');
});

test('dvě výluky pod sebou se spojí do jedné poznámky', () => {
  const board = parseBoard(page('Test (odjezdy)',
    depRow() + noteRow('Výluka tratě') + noteRow('Náhradní autobus')
  ), 'dep');
  assert.equal(board.rows[0].note, 'Výluka tratě Náhradní autobus');
});

test('výluka před prvním vlakem se zahodí a nic nespadne', () => {
  const board = parseBoard(page('Test (odjezdy)',
    noteRow('Výluka') + depRow()
  ), 'dep');
  assert.equal(board.rows.length, 1);
  assert.ok(!board.rows[0].note);
});

test('řádek s neplatným časem nebo málo buňkami se přeskočí', () => {
  const board = parseBoard(page('Test (odjezdy)',
    depRow({ time: 'odjíždí' }) +
    '<tr id="xDXDataRow1"><td>12:20</td><td></td></tr>' +
    depRow({ time: '12:30' })
  ), 'dep');
  assert.equal(board.rows.length, 1);
  assert.equal(board.rows[0].time, '12:30');
});

test('tečka v čase se převede na dvojtečku, pomlčka na prázdno', () => {
  const board = parseBoard(page('Test (odjezdy)',
    depRow({ time: '9.05', line: '–', platform: '–' })
  ), 'dep');
  assert.equal(board.rows[0].time, '9:05');
  assert.equal(board.rows[0].line, '');
  assert.equal(board.rows[0].platform, '');
});

test('entity se dekódují a dlouhá pomlčka v „přes“ se sjednotí', () => {
  const board = parseBoard(page('Test (odjezdy)',
    depRow({ dest: 'Kladno &amp; okolí', via: 'Praha&#160;hl.n. — Kladno' })
  ), 'dep');
  assert.equal(board.rows[0].dest, 'Kladno & okolí');
  assert.equal(board.rows[0].via, 'Praha hl.n. – Kladno');
});

test('prázdné HTML vrátí prázdnou tabuli a pozná, že jde o cizí stránku', () => {
  for (const html of ['', '<html></html>']) {
    for (const mode of ['dep', 'arr']) {
      const board = parseBoard(html, mode);
      assert.equal(board.station, '');
      assert.deepEqual(board.rows, []);
      assert.equal(board.drift, true);
    }
  }
});

/* ---------------- změna vzhledu stránky SŽ ---------------- */

test('parser pozná změnu vzhledu stránky, ne prázdnou tabuli', () => {
  const broken = parseBoard('<html><body><h1>Tabule se přestěhovala</h1></body></html>', 'dep');
  assert.equal(broken.drift, true, 'bez mřížky i názvu stanice je to změna vzhledu');
  assert.equal(broken.rows.length, 0);
  assert.equal(broken.matched, 0);

  const real = parseBoard(fixture('praha-dep.html'), 'dep');
  assert.equal(real.drift, false);
  assert.equal(real.grid, true);
  assert.ok(real.matched >= 24, 'uložená stránka má aspoň 24 řádků mřížky');
  assert.ok(real.rows.length <= real.matched);
});
