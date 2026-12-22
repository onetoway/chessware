'use strict';
// node --test tools/web   (Build 12: наборы фигур, доски, настройки внешнего вида, лицензии, бренд)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Look = require('../../app/src/main/assets/web/look.js');
const Store = require('../../app/src/main/assets/web/storage.js');

const WEB = path.join(__dirname, '../../app/src/main/assets/web');
const ROOT = path.join(__dirname, '../..');
const NAMES = ['K', 'Q', 'R', 'B', 'N', 'P'].flatMap(t => ['w', 'b'].map(c => c + t));
const lum = hex => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('каталог: у всего свой id, по умолчанию как в Build 11', () => {
  assert.equal(new Set(Look.PIECE_SETS.map(p => p.id)).size, Look.PIECE_SETS.length);
  assert.equal(new Set(Look.BOARDS.map(b => b.id)).size, Look.BOARDS.length);
  assert.ok(Look.PIECE_SETS.length >= 5 && Look.PIECE_SETS.length <= 8, 'наборов фигур 5-8');
  assert.ok(Look.BOARDS.length >= 5, 'досок не меньше пяти');
  assert.equal(Look.DEFAULT_PIECES, 'classic');
  assert.equal(Look.DEFAULT_BOARD, 'grey');
  for (const p of Look.PIECE_SETS) for (const f of ['name', 'author', 'license', 'source']) assert.ok(p[f], `${p.id}: нет поля ${f}`);
});

test('у каждого набора все 12 файлов, у каждого viewBox и нет внешних зависимостей', () => {
  for (const set of Look.PIECE_SETS) {
    for (const n of NAMES) {
      const file = path.join(WEB, set.dir, n + '.svg');
      assert.ok(fs.existsSync(file), `нет файла ${set.id}/${n}.svg`);
      const svg = fs.readFileSync(file, 'utf8');
      assert.match(svg, /<svg[^>]*viewBox="[^"]+"/, `${set.id}/${n}: нет viewBox`);
      assert.doesNotMatch(svg, /<script|<image|@import|url\(\s*["']?https?:|xlink:href="https?:|href="https?:/, `${set.id}/${n}: внешняя ссылка или скрипт`);
    }
  }
});

test('pieceUrl: белые и чёрные, неизвестный набор даёт базовый', () => {
  assert.equal(Look.pieceUrl('classic', 'K'), 'pieces/wK.svg');
  assert.equal(Look.pieceUrl('cburnett', 'n'), 'pieces/cburnett/bN.svg');
  assert.equal(Look.pieceUrl('merida', 'P'), 'pieces/merida/wP.svg');
  assert.equal(Look.pieceUrl('нет-такого', 'q'), 'pieces/bQ.svg');
  assert.equal(Look.pieceUrl(undefined, 'q'), 'pieces/bQ.svg');
});

test('настройки: поля pieces и board, значения по умолчанию, мусор отбрасывается', () => {
  const old = Store.sanitizePrefs({ side: 'b', elo: 1900, time: 4, sound: false });   // настройки Build 11 без новых полей
  assert.deepEqual([old.pieces, old.board], ['classic', 'grey']);
  assert.equal(old.side, 'b');
  const ok = Store.sanitizePrefs({ pieces: 'merida', board: 'wood' });
  assert.deepEqual([ok.pieces, ok.board], ['merida', 'wood']);
  for (const bad of [undefined, null, 5, '', 'alpha', '../x', {}, [], 'MERIDA', 'cburnett/../x']) {
    const p = Store.sanitizePrefs({ pieces: bad, board: bad });
    assert.deepEqual([p.pieces, p.board], ['classic', 'grey'], `значение ${JSON.stringify(bad)}`);
  }
  assert.deepEqual([Store.sanitizePrefs(null).pieces, Store.sanitizePrefs('x').board], ['classic', 'grey']);
});

test('выбор переживает перезапуск и испорченные настройки', () => {
  const data = {};
  const storage = { getItem: k => k in data ? data[k] : null, setItem: (k, v) => { data[k] = String(v); } };
  const store = Store.open(storage);
  const prefs = store.prefs();
  prefs.pieces = 'celtic'; prefs.board = 'dark';
  store.save('prefs', prefs);
  const again = Store.open(storage).prefs();
  assert.deepEqual([again.pieces, again.board], ['celtic', 'dark']);
  data.prefs = '{"pieces":"celtic","board":';   // оборвана запись
  const broken = Store.open(storage).prefs();
  assert.deepEqual([broken.pieces, broken.board], ['classic', 'grey']);
});

test('fenBoard: стартовая и проверочная позиции', () => {
  const start = Look.fenBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.equal(start.length, 64);
  assert.equal(start.slice(0, 8), 'RNBQKBNR');      // первая горизонталь, a1 = индекс 0
  assert.equal(start.slice(8, 16), 'PPPPPPPP');
  assert.equal(start.slice(56), 'rnbqkbnr');
  assert.equal(Look.fenBoard('8/8/8/8/8/8/8/8').replace(/\./g, ''), '');
});

test('просмотр: позиция содержит все шесть видов фигур обоих цветов, последний ход есть на доске', () => {
  const b = Look.fenBoard(Look.PREVIEW_FEN);
  for (const c of 'KQRBNPkqrbnp') assert.ok(b.includes(c), `нет фигуры ${c}`);
  const sq = n => (n.charCodeAt(0) - 97) + 8 * (n.charCodeAt(1) - 49);
  assert.equal(b[sq(Look.PREVIEW_MOVE.slice(2, 4))], 'b', 'на поле хода стоит чёрный слон');
  assert.equal(b[sq(Look.PREVIEW_MOVE.slice(0, 2))], '.', 'с исходного поля фигура ушла');
});

test('доски: корректные цвета, достаточный контраст клеток, переменные CSS', () => {
  for (const b of Look.BOARDS) {
    for (const f of ['d', 'l', 'hd', 'hl', 'cd', 'cl']) assert.match(b[f], /^#[0-9a-f]{6}$/i, `${b.id}.${f}`);
    assert.ok(ratio(b.d, b.l) >= 1.4, `${b.id}: тёмная и светлая клетки сливаются (${ratio(b.d, b.l).toFixed(2)})`);
    assert.ok(ratio(b.d, '#000000') >= 2.2, `${b.id}: чёрные фигуры теряются на тёмной клетке (${ratio(b.d, '#000000').toFixed(2)})`);
    assert.ok(ratio(b.hd, '#000000') >= 2.2, `${b.id}: чёрные фигуры теряются на подсвеченной тёмной клетке`);
    assert.notEqual(b.hd, b.d, `${b.id}: подсветка тёмной клетки не отличается`);
    assert.notEqual(b.hl, b.l, `${b.id}: подсветка светлой клетки не отличается`);
    assert.ok(ratio(b.cd, b.d) >= 2, `${b.id}: подписи на тёмной клетке`);
    assert.ok(ratio(b.cl, b.l) >= 2, `${b.id}: подписи на светлой клетке`);
    const v = Look.boardVars(b.id);
    assert.deepEqual(Object.keys(v), ['--sq-d', '--sq-l', '--sq-hd', '--sq-hl', '--sq-cd', '--sq-cl', '--sq-tex']);
  }
  assert.equal(Look.boardVars('нет')['--sq-d'], Look.board('grey').d, 'неизвестная доска даёт серую');
});

test('лицензии: тексты есть для каждой лицензии в каталоге, в THIRD_PARTY_NOTICES указан каждый набор и автор', () => {
  const src = fs.readFileSync(path.join(WEB, 'licenses.js'), 'utf8');
  const texts = new Function('window', src + ';return window.LicenseTexts;')({});
  const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  for (const p of Look.PIECE_SETS) {
    assert.ok(texts[p.license] && texts[p.license].length > 500, `нет текста лицензии ${p.license}`);
    assert.ok(notices.includes(p.author), `в THIRD_PARTY_NOTICES нет автора ${p.author}`);
    assert.ok(notices.includes(p.name), `в THIRD_PARTY_NOTICES нет набора ${p.name}`);
  }
  assert.match(texts['GPL-2.0+'], /GNU GENERAL PUBLIC LICENSE\s+Version 2/);
  assert.match(texts['GPL-3.0+'], /GNU GENERAL PUBLIC LICENSE\s+Version 3/);
  assert.match(texts['Apache-2.0'], /Apache License\s+Version 2\.0/);
  assert.match(texts['CC0-1.0'], /CC0 1\.0 Universal/);
  assert.match(texts.MIT, /MIT License/);
});

test('бренд: имя приложения Chessware, старое имя не осталось в интерфейсе, движок называется Maia 3', () => {
  const read = f => fs.readFileSync(path.join(WEB, f), 'utf8');
  const ui = read('app.js') + read('index.html');
  assert.doesNotMatch(ui, /MAIA CHESS|Maia Chess|maia-chess/i);
  assert.match(read('index.html'), /<title>Chessware<\/title>/);
  assert.match(fs.readFileSync(path.join(ROOT, 'app/src/main/AndroidManifest.xml'), 'utf8'), /android:label="Chessware"/);
  assert.match(ui, /Maia 3/);
  // идентификаторы совместимости не менялись
  const gradle = fs.readFileSync(path.join(ROOT, 'app/build.gradle.kts'), 'utf8');
  assert.match(gradle, /com\.khaos\.maiachess/);
});
