'use strict';
// Сравнение скорости и памяти двух сборок на одном эмуляторе в одном прогоне, по очереди и по несколько раз.
// Каждая сборка ставится заново (как первая установка), потом 3 прохода по 32 позициям партии через Android.think; время считается в самой странице.
// Запуск: node perf_compare.js старая=путь новая=путь [кругов]
const { PKG, adb, sleep, shell, forward, connect, evaluate, until, check } = require('./cdp');

const GAME = 'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 c1g5 b7b5 c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8 d1d8'.split(' ');
const builds = process.argv.slice(2, 4).map(a => { const i = a.indexOf('='); return { label: a.slice(0, i), apk: a.slice(i + 1) }; });
const ROUNDS = Number(process.argv[4] || 3);
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const pss = () => { const m = /TOTAL PSS:\s+(\d+)/.exec(shell('dumpsys', 'meminfo', PKG)) || /^\s*TOTAL\s+(\d+)/m.exec(shell('dumpsys', 'meminfo', PKG)); return m ? Math.round(Number(m[1]) / 1024) : NaN; };

async function measure(build) {
  adb('uninstall', PKG);
  adb('install', '-r', build.apk);
  const t0 = Date.now();
  const start = shell('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
  const cold = Number((/TotalTime:\s+(\d+)/.exec(start) || [])[1]);
  await forward();
  await connect();
  await until('интерфейс', "!!window.App && !!document.getElementById('screen').innerHTML", 60);
  const ui = Date.now() - t0;
  await evaluate(`(() => { window.__r = {}; window.__t = {}; const a = window.App; a.onBotMove = (id, uci) => { window.__r[id] = [Date.now(), uci]; }; a.onBotError = (id, m) => { window.__r[id] = [Date.now(), 'ERR ' + m]; }; return 1; })()`);
  const lat = [];
  let sent = null;
  let first = null, id = 900000, afterFirst = NaN;
  for (let pass = 0; pass < 3; pass++) {
    for (let n = 1; n < GAME.length; n++) {
      id++;
      if (sent === null) sent = Date.now() - t0;
      await evaluate(`window.__t[${id}] = Date.now(); Android.think('', ${JSON.stringify(GAME.slice(0, n).join(' '))}, 1500, 'balanced', ${id}); 1`);
      await until('ответ Maia', `!!window.__r[${id}]`, 120);
      const r = await evaluate(`window.__r[${id}]`);
      if (String(r[1]).startsWith('ERR')) throw new Error(`${build.label}: ${r[1]}`);
      const ms = r[0] - (await evaluate(`window.__t[${id}]`));
      if (first === null) first = Date.now() - t0; else lat.push(ms);
    }
    if (pass === 0) afterFirst = pss();
  }
  const end = pss();
  // тот же первый ответ, когда модель уже скопирована: отделяет копирование из APK от загрузки сессии
  shell('am', 'force-stop', PKG);
  const t1 = Date.now();
  shell('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
  await forward();
  await connect();
  await until('интерфейс', "!!window.App && !!document.getElementById('screen').innerHTML", 60);
  await evaluate(`(() => { window.__r = {}; const a = window.App; a.onBotMove = (id, uci) => { window.__r[id] = uci; }; a.onBotError = (id, m) => { window.__r[id] = 'ERR ' + m; }; Android.think('', 'e2e4', 1500, 'balanced', 1); return 1; })()`);
  await until('ответ Maia после перезапуска', '!!window.__r[1]', 120);
  const again = Date.now() - t1;
  return { cold, ui, sent, again, first, median: median(lat), p90: [...lat].sort((a, b) => a - b)[Math.floor(lat.length * 0.9)], afterFirst, end };
}

(async () => {
  console.log(`МЕТРИКА Android API: ${shell('getprop', 'ro.build.version.sdk').trim()}, ядер: ${shell('nproc').trim()}`);
  const rows = { [builds[0].label]: [], [builds[1].label]: [] };
  for (let round = 1; round <= ROUNDS; round++) {
    const order = round % 2 ? builds : [...builds].reverse();
    for (const b of order) {
      const r = await measure(b);
      rows[b.label].push(r);
      console.log(`ЗАМЕР ${b.label} (круг ${round}): холодный старт ${r.cold} мс, первый ответ после установки ${r.first} мс (интерфейс ${r.ui}, запрос ${r.sent}), после перезапуска ${r.again} мс, медиана ${r.median} мс, p90 ${r.p90} мс, PSS после 1-го прохода ${r.afterFirst} МБ, в конце ${r.end} МБ`);
    }
  }
  const sum = {};
  for (const [label, list] of Object.entries(rows)) {
    sum[label] = { cold: median(list.map(r => r.cold)), first: median(list.map(r => r.first)), again: median(list.map(r => r.again)), median: median(list.map(r => r.median)), p90: median(list.map(r => r.p90)), pss: median(list.map(r => r.end)), after: median(list.map(r => r.afterFirst)) };
    const s = sum[label];
    console.log(`ИТОГ ${label}: холодный старт ${s.cold} мс, первый ответ ${s.first} мс, после перезапуска ${s.again} мс, медиана ответа ${s.median} мс, p90 ${s.p90} мс, PSS в партии ${s.pss} МБ (после 1-го прохода ${s.after})`);
  }
  const [a, b] = builds.map(x => sum[x.label]);
  check(`скорость ответа Maia не хуже чем на 15 % (${builds[1].label} ${b.median} мс против ${builds[0].label} ${a.median} мс)`, b.median <= a.median * 1.15);
  check(`память в партии не больше прежней (${b.pss} МБ против ${a.pss} МБ)`, b.pss <= a.pss + 20);
  check(`холодный запуск не хуже чем на 25 % (${b.cold} мс против ${a.cold} мс)`, b.cold <= a.cold * 1.25 + 200);
  for (const [key, name] of [['first', 'первый ответ после установки'], ['again', 'первый ответ после перезапуска']]) {
    check(`${name} не хуже чем на 25 % (${b[key]} мс против ${a[key]} мс)`, b[key] <= a[key] * 1.25 + 500);
  }
  process.exit(require('./cdp').failed ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
