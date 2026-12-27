'use strict';
// node --test tools/web
const test = require('node:test');
const assert = require('node:assert/strict');
const Clock = require('../../app/src/main/assets/web/clock.js');
const Store = require('../../app/src/main/assets/web/storage.js');

const fakeStorage = (data = {}) => ({
  data,
  getItem: k => k in data ? data[k] : null,
  setItem: (k, v) => { data[k] = String(v); }
});

test('пресеты контроля времени', () => {
  assert.deepEqual(Clock.PRESETS.map(p => [p[1], p[2]]),
    [[0, 0], [180, 0], [300, 0], [600, 0], [900, 10], [1800, 0]]);
  for (const [name, base, inc] of Clock.PRESETS) if (base) assert.equal(Clock.label(base, inc), name);
});

test('свой контроль зажимается в допустимые границы', () => {
  assert.deepEqual(Clock.custom(2, 1), { minutes: 2, base: 120, inc: 1 });
  assert.deepEqual(Clock.custom(0, -5), { minutes: 1, base: 60, inc: 0 });
  assert.deepEqual(Clock.custom(9999, 9999), { minutes: 180, base: 10800, inc: 180 });
  assert.deepEqual(Clock.custom('abc', ''), { minutes: 5, base: 300, inc: 0 });
  assert.deepEqual(Clock.custom('2.6', '3'), { minutes: 3, base: 180, inc: 3 });
});

test('чей ход, списание и отсутствие отрицательного времени', () => {
  assert.equal(Clock.mover(true, 0), 'w');
  assert.equal(Clock.mover(true, 1), 'b');
  assert.equal(Clock.mover(false, 0), 'b');
  const clock = Clock.create(3);
  assert.equal(Clock.spend(clock, 'w', 1000), false);
  assert.equal(clock.w, 2000);
  assert.equal(Clock.spend(clock, 'w', -500), false);
  assert.equal(clock.w, 2000);
  assert.equal(Clock.spend(clock, 'w', 5000), true);
  assert.equal(clock.w, 0);
  assert.equal(clock.b, 3000);
});

test('добавка и её возврат при отмене', () => {
  const clock = Clock.create(60);
  Clock.addIncrement(clock, 'b', 10);
  assert.equal(clock.b, 70000);
  Clock.takeBack(clock, 'b', 10);
  assert.equal(clock.b, 60000);
  const low = { w: 3000, b: 500 };
  Clock.takeBack(low, 'w', 10);
  Clock.takeBack(low, 'b', 10);
  assert.deepEqual(low, { w: 1000, b: 500 });
});

test('флаг: ничья только если победителю нечем матовать', () => {
  assert.deepEqual(Clock.flagResult('w', 'w', { w: true, b: true }), { result: 'loss', reason: 'time' });
  assert.deepEqual(Clock.flagResult('b', 'w', { w: true, b: true }), { result: 'win', reason: 'time' });
  assert.deepEqual(Clock.flagResult('w', 'w', { w: true, b: false }), { result: 'draw', reason: 'time_material' });
  assert.deepEqual(Clock.flagResult('b', 'w', { w: false, b: true }), { result: 'draw', reason: 'time_material' });
});

test('формат часов и длительности', () => {
  assert.equal(Clock.format(300000), '5:00');
  assert.equal(Clock.format(299001), '5:00');
  assert.equal(Clock.format(19900), '0:19.9');
  assert.equal(Clock.format(-10), '0:00.0');
  assert.equal(Clock.duration(null), '—');
  assert.equal(Clock.duration(65500), '1:05');
  assert.equal(Clock.duration(3723000), '1:02:03');
});

const game7 = { id: 1000, moves: ['e2e4', 'e7e5'], humanWhite: true, elo: 1500, base: 300, inc: 0,
  clock: { w: 250000, b: 290000 }, flipped: false, result: null, reason: null };
const record7 = (id, extra) => ({ id, moves: ['e2e4'], humanWhite: false, elo: 1100, result: 'loss',
  reason: 'resign', time: '15 + 10', ...extra });

test('сохранения Build 7 читаются без потерь', () => {
  const store = Store.open(fakeStorage({
    prefs: JSON.stringify({ side: 'b', elo: 1900, time: 4, sound: false }),
    game: JSON.stringify(game7),
    history: JSON.stringify([record7(3000), record7(2000, { time: 'без времени' })])
  }));
  const prefs = store.prefs();
  assert.equal(prefs.side, 'b');
  assert.equal(prefs.time, 4);
  assert.equal(prefs.sound, false);
  const game = store.game();
  assert.deepEqual(game.moves, game7.moves);
  assert.deepEqual(game.clock, game7.clock);
  assert.equal(game.fen, '');
  assert.equal(game.duration, null);
  const history = store.history();
  assert.equal(history.length, 2);
  assert.deepEqual(history.map(r => r.number), [2, 1]);
  assert.deepEqual([history[0].base, history[0].inc], [900, 10]);
  assert.deepEqual([history[1].base, history[1].inc], [0, 0]);
});

test('испорченные сохранения не роняют приложение и копируются в .bak', () => {
  const data = { prefs: '{', game: '{"id":1,"moves":"e2e4"}', history: 'not json' };
  const store = Store.open(fakeStorage(data));
  assert.equal(store.prefs().elo, 1500);
  assert.equal(store.game(), null);
  assert.equal(data['game.bak'], data.game);
  assert.deepEqual(store.history(), []);
  assert.equal(data['history.bak'], 'not json');
});

test('из истории выпадают только испорченные записи', () => {
  const list = [record7(1), null, 5, { id: 2 }, record7(3, { moves: ['<img>'] }),
    record7(4, { result: 'x' }), record7(5, { reason: 'x' }), record7(6, { fen: 'мусор' }),
    record7(7, { result: null, reason: 'abandoned' }), record7(8, { time: '<b>' })];
  const data = { history: JSON.stringify(list) };
  const history = Store.open(fakeStorage(data)).history();
  assert.deepEqual(history.map(r => r.id), [1, 7, 8]);
  assert.equal(history[2].time, 'без времени');
  assert.equal(data['history.bak'], data.history);
});

test('партия из своей позиции без годной позиции не подменяется обычной', () => {
  assert.equal(Store.sanitizeGame({ ...game7, fen: 'сломано' }), null);
  const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
  assert.equal(Store.sanitizeGame({ ...game7, fen }).fen, fen);
});

test('история не длиннее 100, запись с тем же id заменяется', () => {
  let list = [];
  for (let i = 1; i <= 130; i++) list = Store.upsert(list, record7(i));
  assert.equal(list.length, 100);
  assert.equal(list[0].id, 130);
  assert.equal(list[99].id, 31);
  list = Store.upsert(list, record7(130, { result: 'win' }));
  assert.equal(list.length, 100);
  assert.equal(list.filter(r => r.id === 130).length, 1);
});

test('номера партий не повторяются', () => {
  const store = Store.open(fakeStorage());
  assert.equal(store.nextNumber([], null), 1);
  assert.equal(store.nextNumber([], null), 2);
  assert.equal(store.nextNumber([{ number: 40 }], null), 41);
  assert.equal(store.nextNumber([], { number: 7 }), 42);
});

test('переполненное хранилище не роняет запись', () => {
  const store = Store.open({ getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } });
  assert.equal(store.save('game', {}), false);
  assert.doesNotThrow(() => store.nextNumber([], null));
});

test('Build 8: записи без режима и характера читаются как «против Maia, balanced»', () => {
  const store = Store.open(fakeStorage({
    game: JSON.stringify({ ...game7, number: 4, duration: 1000 }),
    history: JSON.stringify([record7(1, { number: 2, duration: 5000 })])
  }));
  const game = store.game(), record = store.history()[0];
  assert.deepEqual([game.mode, game.style, game.handoff], ['maia', 'balanced', false]);
  assert.deepEqual([record.mode, record.style], ['maia', 'balanced']);
  assert.deepEqual([store.prefs().mode, store.prefs().style, store.prefs().handoff], ['maia', 'balanced', false]);
});

test('режим вдвоём, характер и передача устройства сохраняются и проверяются', () => {
  const duo = Store.sanitizeGame({ ...game7, mode: 'local', handoff: true, style: 'aggressive' });
  assert.deepEqual([duo.mode, duo.handoff, duo.style], ['local', true, 'aggressive']);
  assert.equal(Store.sanitizeGame({ ...game7, handoff: true }).handoff, false);   // передача только вдвоём
  assert.equal(Store.sanitizeGame({ ...game7, style: 'berserk' }).style, 'balanced');
  assert.equal(Store.sanitizeGame({ ...game7, mode: 'online' }).mode, 'maia');
  const rec = Store.sanitizeRecord(record7(1, { mode: 'local', style: 'solid' }));
  assert.deepEqual([rec.mode, rec.style], ['local', 'solid']);
  const prefs = Store.sanitizePrefs({ mode: 'local', style: 'experimental', handoff: true });
  assert.deepEqual([prefs.mode, prefs.style, prefs.handoff], ['local', 'experimental', true]);
  assert.deepEqual(Store.sanitizePrefs({ mode: 5, style: 7, handoff: 'yes' }).style, 'balanced');
  assert.deepEqual(Store.STYLES, ['balanced', 'aggressive', 'solid', 'experimental']);
});

test('Build 11: история от Build 10 при чтении и повторной записи не теряет ничего (меняется только порядок ключей)', () => {
  // так запись создаёт app.js (recordOf), порядок ключей именно такой
  const made = { id: 1700000000000, number: 3, moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'], fen: '', humanWhite: true, elo: 1500,
    mode: 'local', style: 'balanced', result: 'loss', reason: 'checkmate', time: 'без времени', base: 0, inc: 0, duration: 12 };
  const written = JSON.stringify([made]);
  const storage = fakeStorage({ history: written });
  const store = Store.open(storage);
  const read = store.history();
  assert.deepEqual(read, [made], 'ни одно поле не потеряно и не изменено');
  store.save('history', read);
  const rewritten = storage.data.history;
  assert.equal(rewritten.length, written.length, 'длина та же');
  assert.deepEqual(JSON.parse(rewritten), JSON.parse(written), 'содержимое то же');
  const sorted = text => JSON.stringify(JSON.parse(text), (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
  assert.equal(sorted(rewritten), sorted(written));
  // повторное чтение и запись больше ничего не меняет
  const again = Store.open(fakeStorage({ history: rewritten }));
  const second = JSON.stringify(again.history());
  assert.equal(second, rewritten, 'после первой нормализации запись устойчива');
});

// ---------- Build 11: копия сохранений в файлах Android ----------

const fakeAndroid = (files = new Map(), opts = {}) => ({
  files,
  loadState: key => { if (opts.broken) throw new Error('мост недоступен'); const f = files.get(key); return f ? `${f.time}\n${f.value}` : ''; },
  saveState: (key, value, time) => { if (opts.broken || opts.refuse) { if (opts.broken) throw new Error('мост недоступен'); return false; } files.set(key, { time: Number(time), value }); return true; }
});
const gameJson = moves => JSON.stringify({ id: 1700000000000, number: 1, moves, fen: '', humanWhite: true, elo: 1500, mode: 'local', style: 'balanced',
  base: 0, inc: 0, clock: { w: 0, b: 0 }, handoff: false, flipped: false, result: null, reason: null, duration: null });

test('durable: без Android-части всё работает как раньше', () => {
  const data = {};
  const s = Store.durable(fakeStorage(data), () => undefined, () => 5);
  s.setItem('game', 'x');
  assert.equal(s.getItem('game'), 'x');
  assert.equal(data['ts:game'], '5');
});

test('durable: данные Build 10 (есть только localStorage) переносятся в файлы и ничего не меняется', () => {
  const data = { game: gameJson(['e2e4']), history: '[]', prefs: '{"sound":false}', counter: '4' };
  const android = fakeAndroid();
  const s = Store.durable(fakeStorage(data), () => android, () => 1000);
  assert.equal(data.game, gameJson(['e2e4']));
  assert.equal(data.prefs, '{"sound":false}');
  assert.equal(android.files.get('game').value, gameJson(['e2e4']));
  assert.equal(android.files.get('counter').value, '4');
  assert.equal(android.files.has('game.bak'), false);
  assert.equal(s.getItem('counter'), '4');
});

test('durable: запись попадает и в localStorage, и в файл', () => {
  const data = {};
  const android = fakeAndroid();
  const s = Store.durable(fakeStorage(data), () => android, () => 2000);
  s.setItem('game', gameJson(['e2e4', 'e7e5']));
  assert.equal(data.game, gameJson(['e2e4', 'e7e5']));
  assert.equal(android.files.get('game').value, gameJson(['e2e4', 'e7e5']));
  assert.equal(android.files.get('game').time, 2000);
  s.setItem('ts:evil', '1');   // чужие ключи в файлы не уходят
  assert.equal(android.files.has('ts:evil'), false);
});

test('durable: localStorage потерял последние записи после убийства процесса — побеждает файл', () => {
  const android = fakeAndroid();
  let t = 1000;
  const before = {};
  const first = Store.durable(fakeStorage(before), () => android, () => t);
  first.setItem('game', gameJson(['e2e4']));
  t = 2000;
  first.setItem('game', gameJson(['e2e4', 'e7e5', 'g1f3']));
  // Chromium сбросил на диск только первую запись
  const restored = { game: gameJson(['e2e4']), 'ts:game': '1000' };
  const store = Store.open(Store.durable(fakeStorage(restored), () => android, () => 3000));
  assert.deepEqual(store.game().moves, ['e2e4', 'e7e5', 'g1f3']);
  assert.equal(restored.game, gameJson(['e2e4', 'e7e5', 'g1f3']), 'localStorage подтянут до файла');
  assert.equal(restored['ts:game'], '2000');
});

test('durable: пустой localStorage при живом файле — партия возвращается', () => {
  const android = fakeAndroid(new Map([['game', { time: 500, value: gameJson(['d2d4']) }], ['history', { time: 400, value: '[]' }]]));
  const data = {};
  const store = Store.open(Store.durable(fakeStorage(data), () => android, () => 9));
  assert.deepEqual(store.game().moves, ['d2d4']);
  assert.deepEqual(store.history(), []);
});

test('durable: испорченное значение в localStorage заменяется целым из файла', () => {
  const android = fakeAndroid(new Map([['game', { time: 100, value: gameJson(['e2e4']) }]]));
  const data = { game: '{"moves":["e2e4"', 'ts:game': '9999' };
  const store = Store.open(Store.durable(fakeStorage(data), () => android, () => 20000));
  assert.deepEqual(store.game().moves, ['e2e4']);
});

test('durable: если файл отстал (запись не удалась), побеждает более свежий localStorage и файл догоняется', () => {
  const android = fakeAndroid(new Map([['game', { time: 100, value: gameJson(['e2e4']) }]]));
  const data = { game: gameJson(['e2e4', 'e7e5']), 'ts:game': '500' };
  const store = Store.open(Store.durable(fakeStorage(data), () => android, () => 600));
  assert.deepEqual(store.game().moves, ['e2e4', 'e7e5']);
  assert.equal(android.files.get('game').value, gameJson(['e2e4', 'e7e5']));
});

test('durable: переполненный localStorage не мешает, если файл записан; если не записано нигде — ошибка как раньше', () => {
  const full = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
  const android = fakeAndroid();
  const ok = Store.durable(full, () => android, () => 7);
  assert.doesNotThrow(() => ok.setItem('game', 'z'));
  assert.equal(android.files.get('game').value, 'z');
  const none = Store.durable(full, () => fakeAndroid(new Map(), { refuse: true }), () => 7);
  assert.throws(() => none.setItem('game', 'z'));
  assert.equal(Store.open(none).save('game', { a: 1 }), false, 'Store.save по-прежнему возвращает false, а не падает');
});

test('durable: сломанный мост не роняет страницу', () => {
  const data = { game: gameJson(['e2e4']) };
  const s = Store.durable(fakeStorage(data), () => fakeAndroid(new Map(), { broken: true }), () => 1);
  assert.doesNotThrow(() => s.setItem('game', gameJson(['e2e4', 'e7e5'])));
  assert.equal(s.getItem('game'), gameJson(['e2e4', 'e7e5']));
});

// ---------- Build 13: сохранность данных ----------

test('durable: файл не записался (нет места) — save() говорит об этом, даже если localStorage принял', () => {
  const data = {};
  const store = Store.open(Store.durable(fakeStorage(data), () => fakeAndroid(new Map(), { refuse: true }), () => 7));
  assert.equal(store.save('history', [record7(1)]), false);
  assert.ok(data.history.includes('e2e4'), 'в localStorage значение всё равно есть');
  assert.equal(Store.open(Store.durable(fakeStorage({}), () => fakeAndroid(), () => 7)).save('history', []), true);
  assert.equal(Store.open(Store.durable(fakeStorage({}), () => undefined, () => 7)).save('history', []), true, 'без Android всё по-прежнему');
});

test('durable: свежий по времени, но битый файл не затирает целую копию и сам чинится', () => {
  const android = fakeAndroid(new Map([['game', { time: 2000, value: '{обрывок' }]]));
  const data = { game: gameJson(['e2e4']), 'ts:game': '1000' };
  const store = Store.open(Store.durable(fakeStorage(data), () => android, () => 3000));
  assert.deepEqual(store.game().moves, ['e2e4']);
  assert.equal(android.files.get('game').value, gameJson(['e2e4']));
});

test('durable: сырая копия .bak восстанавливается из файла, хотя это не JSON', () => {
  const android = fakeAndroid(new Map([['game.bak', { time: 2000, value: '{новее' }]]));
  const data = { 'game.bak': '{старее', 'ts:game.bak': '1000' };
  Store.durable(fakeStorage(data), () => android, () => 3000);
  assert.equal(data['game.bak'], '{новее');
});

test('durable: часы телефона перевели назад — новая запись всё равно свежее старой', () => {
  const android = fakeAndroid();
  let t = 5000;
  const data = {};
  const first = Store.durable(fakeStorage(data), () => android, () => t);
  first.setItem('game', gameJson(['e2e4']));
  const flushed = { ...data };          // это Chromium успел сбросить на диск
  t = 3000;                             // часы перевели назад
  first.setItem('game', gameJson(['e2e4', 'e7e5']));
  const store = Store.open(Store.durable(fakeStorage(flushed), () => android, () => 3100));
  assert.deepEqual(store.game().moves, ['e2e4', 'e7e5']);
});

test('durable: копии .bak тоже сохраняются', () => {
  const android = fakeAndroid();
  const data = { game: '{"x":1}' };
  const store = Store.open(Store.durable(fakeStorage(data), () => android, () => 3));
  store.backup('game');
  assert.equal(android.files.get('game.bak').value, '{"x":1}');
});

// ---------- Build 13: импортированные партии ----------

const parsed = (white, moves = 'e2e4 e7e5', extra = {}) => ({ tags: [['White', white], ['Black', 'B'], ['Date', '2024.01.02']], fen: '', moves, result: '1-0', ...extra });

test('импорт: новые партии добавляются, повторы нет (ни из файла, ни уже импортированные, ни свои)', () => {
  const first = Store.planImport([parsed('a'), parsed('a'), parsed('b')], [], [], 1000);
  assert.equal(first.add.length, 2);
  assert.equal(first.duplicates, 1);
  assert.deepEqual(first.add[0], { id: 1000, moves: ['e2e4', 'e7e5'], fen: '', result: '1-0', tags: [['White', 'a'], ['Black', 'B'], ['Date', '2024.01.02']] });
  assert.notEqual(first.add[0].id, first.add[1].id);
  const own = [Store.gameKey('', ['e2e4', 'e7e5'], 'c', 'B', '2024.01.02', '1-0')];
  const second = Store.planImport([parsed('a'), parsed('c'), parsed('d')], first.add, own, 2000);
  assert.equal(second.duplicates, 2);
  assert.deepEqual(second.add.map(r => r.tags[0][1]), ['d']);
});

test('импорт: не больше 100, лишние не берутся, а вытесняются только самые старые импортированные и об этом известно заранее', () => {
  const many = Array.from({ length: 130 }, (_, i) => parsed('w' + i));
  const plan = Store.planImport(many, [], [], 1);
  assert.equal(plan.add.length, 100);
  assert.equal(plan.left, 30);
  assert.equal(plan.drop, 0);
  const more = Store.planImport([parsed('x'), parsed('y')], plan.add, [], 5000);
  assert.equal(more.drop, 2);
  assert.equal(more.add.length, 2);
  const list = Store.addImported(plan.add, more.add);
  assert.equal(list.length, 100);
  assert.equal(list[0].tags[0][1], 'x');
  assert.equal(list[99].tags[0][1], 'w97');
});

test('импорт: лимит своих партий не меняется и свои партии импортом не задеты', () => {
  const data = { history: JSON.stringify([record7(1)]) };
  const store = Store.open(fakeStorage(data));
  store.save('imported', Store.planImport([parsed('a')], [], [], 1).add);
  assert.equal(store.history().length, 1);
  assert.equal(store.imported().length, 1);
  assert.equal(Store.MAX_HISTORY, 100);
  assert.ok(Store.MIRRORED.includes('imported') && Store.MIRRORED.includes('imported.bak'));
});

test('импорт: испорченные записи не роняют приложение и копируются в .bak', () => {
  const good = Store.planImport([parsed('a')], [], [], 1).add[0];
  const data = { imported: JSON.stringify([good, { id: 2, moves: ['zz'] }, null, { ...good, id: 3, result: 'win' }, { ...good, id: 4, tags: 'x' }]) };
  const store = Store.open(fakeStorage(data));
  assert.equal(store.imported().length, 1);
  assert.ok(data['imported.bak'].includes('zz'));
  assert.deepEqual(Store.open(fakeStorage({ imported: '{' })).imported(), []);
});
