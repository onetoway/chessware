'use strict';
// Обновление поверх предыдущей сборки: сохранения, настройки, текущая партия и модель должны пережить установку нового APK.
//   node update_test.js seed    — на старой сборке создаёт партии и пишет снимок в /tmp/update-snapshot.json
//   node update_test.js verify  — на новой сборке, поставленной поверх, сверяет всё со снимком
const fs = require('node:fs');
const { PKG, sleep, shell, pid, forward, connect, evaluate, until, check, events, notChecked } = require('./cdp');
const cdp = require('./cdp');
const { click, tap, stored, startLocal, startMaia, maiaAnswers, toHome, scenario, metric } = require('./ui');

const SNAP = '/tmp/update-snapshot.json';
const keys = ['game', 'history', 'prefs', 'counter'];
const read = async () => Object.fromEntries(await Promise.all(keys.map(async k => [k, await evaluate(`localStorage.getItem(${JSON.stringify(k)})`)])));
const modelStat = () => shell('run-as', PKG, 'stat', '-c', "'%s %Y'", 'files/maia3.onnx').trim();

async function seed() {
  // 1) законченная партия: детский мат
  await startLocal(0, false);
  for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) await tap(m);
  await until('партия закончилась', "(JSON.parse(localStorage.getItem('history')||'[]')).length >= 1", 20);
  // 2) партия против Maia: модель скопирована и работает
  await toHome();
  await startMaia();
  await maiaAnswers('e2e4');
  // 3) настройки: звук выключен, режим «Вдвоём», контроль 3 + 0
  await toHome();
  await click('[data-go=settings]');
  await click('[data-a=toggle]');
  // не вид по умолчанию: проверяем, что выбор фигур и доски тоже переживает обновление
  await click('[data-k=look]');
  await click('[data-k=set][data-v=cburnett]');
  await click('[data-k=bd][data-v=green]');
  await click('[data-k=back]');
  await click('[data-a=ok]');
  // 4) текущая незаконченная партия вдвоём
  await startLocal(1, false);
  for (const m of ['e2e4', 'e7e5', 'g1f3']) await tap(m);
  await sleep(2500);   // запись партии идёт раз в секунду
  await toHome();
  await sleep(1500);
  const snap = await read();
  const prefs = JSON.parse(snap.prefs), game = JSON.parse(snap.game), history = JSON.parse(snap.history);
  check('исходные данные собраны: звук выключен, режим «Вдвоём», 3 + 0', prefs.sound === false && prefs.mode === 'local' && prefs.time === 1, snap.prefs);
  check('исходные данные собраны: в истории партии, текущая партия из трёх ходов', history.length >= 2 && game.moves.join(' ') === 'e2e4 e7e5 g1f3', `${history.length} / ${game.moves}`);
  check('исходные данные собраны: свои фигуры и доска', prefs.pieces === 'cburnett' && prefs.board === 'green', snap.prefs);
  fs.writeFileSync(SNAP, JSON.stringify({ snap, model: modelStat(), version: shell('dumpsys', 'package', PKG).match(/versionCode=(\d+)/)?.[1] }));
  metric('сборка до обновления, versionCode', JSON.parse(fs.readFileSync(SNAP, 'utf8')).version);
  await sleep(7000);   // дать Chromium сбросить хранилище на диск: здесь проверяется обновление, а не задержка записи
}

async function verify() {
  const before = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  const now = await read();
  const version = shell('dumpsys', 'package', PKG).match(/versionCode=(\d+)/)?.[1];
  metric('сборка после обновления, versionCode', version);
  check('versionCode вырос (это действительно обновление)', Number(version) > Number(before.version), `${before.version} → ${version}`);
  // Приложение при каждом запуске перечитывает историю и записывает заново (так делала и Build 12), порядок ключей при этом
  // может смениться. Важно, чтобы не изменилось и не пропало ни одно значение: сравниваем содержимое, а не байты.
  const canonical = text => JSON.stringify(JSON.parse(text), (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
  metric('история: тот же текст байт в байт', now.history === before.snap.history);
  check('история партий не изменилась (те же записи, те же значения всех полей)', !!now.history && canonical(now.history) === canonical(before.snap.history),
    `${(now.history || '').length} против ${before.snap.history.length} символов`);
  const listing = shell('run-as', PKG, 'ls', 'files/state').trim().split(/\s+/);
  check('при первом запуске новой сборки после обновления файлы сохранений в приложении на месте', ['game.state', 'history.state', 'prefs.state', 'counter.state'].every(f => listing.includes(f)), listing.join(' '));
  check('настройки не изменились', now.prefs === before.snap.prefs, now.prefs);
  const g0 = JSON.parse(before.snap.game), g1 = JSON.parse(now.game);
  check('текущая партия на месте: те же ходы, тот же номер и режим', g1.moves.join(' ') === g0.moves.join(' ') && g1.id === g0.id && g1.number === g0.number && g1.mode === g0.mode, now.game);
  check('часы текущей партии не изменились и не больше исходных', g1.clock.w === g0.clock.w && g1.clock.b === g0.clock.b, `${JSON.stringify(g0.clock)} → ${JSON.stringify(g1.clock)}`);
  check('счётчик номеров партий не изменился', now.counter === before.snap.counter, `${before.snap.counter} → ${now.counter}`);
  metric('модель до/после обновления (размер, время изменения)', `${before.model} / ${modelStat()}`);
  check('файл модели на месте и не пересоздавался (то же время изменения)', modelStat() === before.model, `${before.model} → ${modelStat()}`);

  check('после обновления выбранные фигуры и доска на месте',
    await evaluate("document.documentElement.style.getPropertyValue('--sq-d') === '#769656' && !!document.querySelector('.hero img[src^=\"pieces/cburnett/w\"]')"));

  await scenario('после обновления: продолжить партию и сыграть с Maia', async () => {
    await click('[data-go=resume]');
    await tap('b8c6');
    check('текущая партия принимает ход после обновления', (await stored('game')).moves.join(' ') === 'e2e4 e7e5 g1f3 b8c6');
    await toHome();
    await startMaia();
    await maiaAnswers('d2d4');
    check('Maia отвечает после обновления (модель работает)', true);
    await toHome();
    await click('[data-go=history]');
    check('история открывается и показывает прежние партии', (await evaluate("document.querySelectorAll('[data-go=open]').length")) >= 2);
  });
}

(async () => {
  await forward();
  await connect();
  await until('интерфейс', "!!window.App && !!document.getElementById('screen').innerHTML", 40);
  const mode = process.argv[2];
  if (mode === 'seed') await seed();
  else if (mode === 'verify') await verify();
  else throw new Error('нужен аргумент seed или verify');
  check('в консоли WebView нет исключений JavaScript', events.length === 0, events.slice(0, 3).join(' | '));
  if (notChecked.length) console.log(`\nне проверено автоматически: ${notChecked.join('; ')}`);
  if (cdp.failed) { console.log(`update_test ${mode}: провалено проверок: ${cdp.failed}`); process.exit(1); }
  console.log(`update_test ${mode}: всё прошло`);
  process.exit(0);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
