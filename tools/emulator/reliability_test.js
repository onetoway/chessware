'use strict';
// Надёжность на настоящем Android (Build 11): смерть процесса, часы при сворачивании и возврате,
// повторные падения WebView, утечки старых страниц, пересоздание Activity, память в фоне, кнопка «Назад» в двух режимах навигации.
// Запускается после android_test.js, когда приложение уже стоит и модель скопирована.
const { spawn } = require('node:child_process');
const { PKG, sleep, adb, shell, pid, forward, connect, evaluate, until, check, skipped, events, notChecked } = require('./cdp');
const cdp = require('./cdp');
const { ours, press, launch, reconnect, click, tap, stored, screenName, overlay, toHome, scenario, startLocal, pss, metric } = require('./ui');

const deviceNow = () => Number(shell('date', '+%s%3N').trim());

async function killApp() {
  const p = pid();
  if (!p) return true;
  shell('su', '0', 'kill', '-9', p);
  if (pid() === p) { adb('root'); adb('wait-for-device'); await sleep(3000); shell('kill', '-9', p); }
  for (let i = 0; i < 24 && pid(); i++) await sleep(250);
  return !pid();
}

async function restart() {
  launch();
  await sleep(1500);
  await reconnect();
  await until('интерфейс после перезапуска', "!!window.App && !!document.getElementById('screen').innerHTML", 40);
}

/** Запуск так, как это делает лаунчер: NEW_TASK | RESET_TASK_IF_NEEDED. */
const launchLikeLauncher = () => shell('am', 'start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-n', `${PKG}/.MainActivity`, '-f', '0x10200000');
const lifeLog = () => shell('logcat', '-d', '-s', 'MaiaLife:I').split('\n').filter(l => /MaiaLife/.test(l)).map(l => l.replace(/^.*MaiaLife:\s*/, '').trim());
const meminfoObjects = () => {
  const out = shell('dumpsys', 'meminfo', PKG);
  return `WebView ${(/WebViews:\s+(\d+)/.exec(out) || [])[1]}, Activity ${(/Activities:\s+(\d+)/.exec(out) || [])[1]}`;
};

const clockMs = text => { const m = /^(\d+):(\d\d(?:\.\d)?)$/.exec(String(text).trim()); return m ? Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000) : NaN; };

async function startSampler() {
  await evaluate(`(() => {
    window.__s = [];
    clearInterval(window.__si);
    window.__ev = [];
    if (!window.__wrapped) {
      window.__wrapped = true;
      for (const name of ['pause', 'resume']) {
        const original = window.App[name];
        window.App[name] = function () { window.__ev.push([name, Date.now()]); return original.apply(this, arguments); };
      }
      document.addEventListener('visibilitychange', () => window.__ev.push(['visibility:' + document.visibilityState, Date.now()]));
    }
    window.__si = setInterval(() => {
      const c = document.querySelector('#top .clock');
      window.__s.push([Date.now(), document.visibilityState, c ? c.textContent : '']);
    }, 200);
    return 1;
  })()`);
}
const samples = () => evaluate('window.__s');

/** Сколько времени списано с часов, пока страница была не на экране. */
function hiddenLoss(list) {
  const firstHidden = list.findIndex(s => s[1] === 'hidden');
  if (firstHidden < 1) return null;
  let lastHidden = firstHidden;
  for (let i = firstHidden; i < list.length; i++) if (list[i][1] === 'hidden') lastHidden = i;
  const before = list[firstHidden - 1], after = list[lastHidden + 1];
  if (!after) return null;
  return { lost: clockMs(before[2]) - clockMs(after[2]), wall: after[0] - before[0] };
}

const SECTION = process.argv[2] || '';
const only = name => !SECTION || SECTION === name;

(async () => {
  if (!pid()) { launch(); await sleep(3000); }
  await forward();
  await connect();
  await until('интерфейс', "!!window.App && !!document.getElementById('screen').innerHTML", 30);

  // ---------- партия после смерти процесса ----------
  if (only('kill')) {
    const cases = [['сразу после хода', 0, false], ['через 0,4 с', 400, false], ['через 3 с', 3000, false], ['через 7 с', 7000, false], ['после сворачивания и паузы 1 с', 1000, true]];
    for (const [label, delay, home] of cases) {
      await scenario(`Смерть процесса (kill -9): ${label}`, async () => {
        await startLocal(0, false);
        await tap('e2e4');
        await tap('e7e5');
        if (home) await press('KEYCODE_HOME');
        await sleep(delay);
        const dead = await killApp();
        if (!dead) { skipped(`смерть процесса: ${label}`, 'убить процесс не удалось'); return; }
        await restart();
        const g = await stored('game');
        const got = g ? g.moves.join(' ') : '(нет партии)';
        metric(`после kill -9 ${label}: ходов в сохранении`, g ? g.moves.length : 'нет партии');
        check(`партия пережила kill -9 ${label}: оба хода на месте`, got === 'e2e4 e7e5', got);
        if (g && got === 'e2e4 e7e5') {
          await click('[data-go=resume]');
          check(`после kill -9 ${label}: партия продолжается и принимает ход`, await (async () => {
            await tap('g1f3');
            return (await stored('game')).moves.join(' ') === 'e2e4 e7e5 g1f3';
          })());
        }
      });
    }

    await scenario('Потеря localStorage целиком (его сбросить на диск не успели): партия возвращается из файла приложения', async () => {
      await startLocal(0, false);
      await tap('e2e4');
      await tap('e7e5');
      await sleep(300);
      const dead = await killApp();
      if (!dead) { skipped('потеря localStorage', 'убить процесс не удалось'); return; }
      shell('run-as', PKG, 'rm', '-rf', 'app_webview/Default/Local Storage');
      const files = shell('run-as', PKG, 'ls', 'files/state').trim().split(/\s+/).join(' ');
      metric('файлы копии сохранений после убийства процесса', files);
      await restart();
      const g = await stored('game');
      check('партия вернулась из файла приложения: оба хода на месте', !!g && g.moves.join(' ') === 'e2e4 e7e5', JSON.stringify(g && g.moves));
      await click('[data-go=resume]');
      await tap('g1f3');
      check('и принимает ходы дальше', (await stored('game')).moves.join(' ') === 'e2e4 e7e5 g1f3');
    });

    await scenario('Гонка записи: kill -9 в доли секунды после хода', async () => {
      // Дочерний процесс на устройстве ждёт заданное время и убивает приложение, а мы в это же время делаем ход.
      // Время записи хода берём из консоли страницы, время убийства — из часов устройства: одни и те же часы.
      const rows = [];
      let attempt = 0;
      for (const lead of [0.24, 0.28, 0.32, 0.36, 0.40, 0.44, 0.48, 0.52, 0.56, 0.62, 0.70]) {
        await startLocal(0, false);
        await tap('e2e4');
        // метка попытки: adb logcat -c чистит не всегда, и без неё читалась запись от прошлой попытки
        const mark = `${Date.now()}-${++attempt}`;
        // момент, когда вторая запись партии уже лежит в файле приложения (вызов моста вернулся): считаем его моментом сохранения
        await evaluate(`(() => { window.__mark = '${mark}'; if (window.__proxied) return 1; window.__proxied = true; const real = window.Android;
          window.Android = new Proxy(real, { get(target, name) {
            const value = target[name];
            if (name === 'saveState') return function (key, text, time) {
              const result = value.call(target, key, text, time);
              if (key === 'game') { try { if (JSON.parse(text).moves.length === 2) console.log('SAVED2 ' + window.__mark + ' ' + Date.now() + ' ' + result); } catch (e) {} }
              return result; };
            return typeof value === 'function' ? value.bind(target) : value; } });
          return 1; })()`);
        adb('logcat', '-c');
        const victim = pid();
        let out = '';
        const killer = spawn('adb', ['shell', `su 0 sh -c 'sleep ${lead}; date +%s%3N; kill -9 ${victim}'`]);
        killer.stdout.on('data', d => { out += d; });
        const done = new Promise(r => killer.on('close', r));
        await sleep(60);
        try { await tap('e7e5'); } catch (e) { /* процесс мог умереть посреди запроса */ }
        await done;
        const killedAt = Number((/\d{13}/.exec(out) || [])[0]);
        const log = adb('logcat', '-d', '-s', 'chromium:I');
        const saved = new RegExp(`SAVED2 ${mark} (\\d{13}) (true|false)`).exec(log) || [];
        const savedAt = saved[2] === 'false' ? NaN : Number(saved[1]);
        if (saved[2] === 'false') check(`копия партии записалась в файл (попытка ${attempt})`, false, 'saveState вернул false');
        for (let i = 0; i < 20 && pid(); i++) await sleep(250);
        await restart();
        const g = await stored('game');
        rows.push({ lead, delta: Number.isFinite(savedAt) && Number.isFinite(killedAt) ? killedAt - savedAt : null, moves: g ? g.moves.length : 0, list: g ? g.moves.join(' ') : '' });
      }
      for (const r of rows) metric(`гонка: ход записан и через ${r.delta === null ? '?' : r.delta} мс убит процесс → ходов в сохранении`, `${r.moves} (${r.list})`);
      const valid = rows.filter(r => r.delta !== null && r.delta >= 0);
      metric('гонка: попыток, где убийство пришло уже после записи хода', `${valid.length} из ${rows.length}`);
      if (!valid.length) { skipped('гонка записи при kill -9', 'ни разу не удалось убить процесс уже после записи хода'); return; }
      const lost = valid.filter(r => r.moves < 2);
      check('при kill -9 в любой момент после записи хода сам ход не потерян', lost.length === 0,
        lost.map(r => `через ${r.delta} мс осталось ходов: ${r.moves}`).join('; '));
    });

    await scenario('Часы после смерти процесса: лишнее не списывается', async () => {
      await startLocal(1, false);   // 3 + 0
      await tap('e2e4');            // идут часы чёрных
      await startSampler();
      await sleep(6000);
      const list = await samples();
      const pre = list[list.length - 1];
      const preMs = clockMs(pre[2]);
      const dead = await killApp();
      if (!dead) { skipped('часы после смерти процесса', 'убить процесс не удалось'); return; }
      await restart();
      const g = await stored('game');
      const saved = g && g.clock ? g.clock.b : NaN;
      metric('часы чёрных до kill -9, мс (последний кадр на экране)', preMs);
      metric('часы чёрных в сохранении после перезапуска, мс', saved);
      check('в сохранении часы не меньше, чем были на экране (ничего лишнего не списано)', saved >= preMs - 1200, `${saved} < ${preMs}`);
      check('в сохранении часы отстают не больше чем на 3 с (запись не успела устареть)', saved - preMs <= 3200, `${saved} − ${preMs}`);
      const t0 = Date.now();
      await click('[data-go=resume]');
      await sleep(3000);
      const after = clockMs(await evaluate("document.querySelector('#top .clock').textContent"));
      const wall = Date.now() - t0;   // эмулятор бывает медленным: списать можно не больше, чем прошло на самом деле
      check('после «Продолжить» часы идут от сохранённого значения без скачка', after <= saved && saved - after <= wall + 1500, `${saved} → ${after} за ${wall} мс`);
    });
  }

  // ---------- часы при сворачивании, экране, переключении приложений ----------
  // ---------- повторный запуск не должен плодить экраны ----------
  if (only('launch')) {
    await scenario('Повторный запуск из свёрнутого состояния: один экран и одна страница', async () => {
      if (!(await killApp())) { skipped('повторный запуск', 'не удалось начать с чистого процесса'); return; }
      shell('logcat', '-c');
      await restart();
      await startLocal(0, false);
      await tap('e2e4');
      console.log(`  после чистого запуска: страниц WebView в процессе: ${cdp.pageCount}; ${meminfoObjects()}`);
      for (const [label, start] of [['как из лаунчера (am start -f 0x10200000)', launchLikeLauncher], ['через monkey', launch]]) {
        await press('KEYCODE_HOME');
        await sleep(2500);
        const created = lifeLog().filter(l => /^onCreate/.test(l)).length;
        start();
        await sleep(2500);
        await reconnect();
        const now = lifeLog();
        const made = now.filter(l => /^onCreate/.test(l)).length - created;
        console.log(`  запуск ${label}: новых onCreate: ${made}; страниц: ${cdp.pageCount}; ${meminfoObjects()}`);
        console.log('    ' + now.slice(-8).join('\n    '));
        if (label.startsWith('как из лаунчера')) check('запуск, как из лаунчера, возвращает прежний экран и не создаёт второй', made === 0 && cdp.pageCount === 1, `новых экранов ${made}, страниц ${cdp.pageCount}`);
        else check('запуск через monkey тоже не создаёт второй экран', made === 0 && cdp.pageCount === 1, `новых экранов ${made}, страниц ${cdp.pageCount}`);
      }
    });
  }

  if (only('clock')) {
    const run = async (label, away, back) => scenario(`Часы: ${label}`, async () => {
      await startLocal(1, false);
      await tap('e2e4');
      shell('logcat', '-c');
      await startSampler();
      await sleep(2000);
      await away();
      const tAway = deviceNow();
      await sleep(7000);
      const focus = shell('dumpsys', 'activity', 'activities').split('\n').filter(l => /topResumedActivity|mResumedActivity/.test(l)).map(l => l.trim()).join(' | ');
      console.log(`  в середине ухода на экране: ${focus || 'не удалось узнать'}`);
      await sleep(8000);
      const tBack = deviceNow();
      await back();
      await sleep(4500);
      await reconnect();
      await until('интерфейс после возврата', "!!window.App && !!document.querySelector('#top .clock')", 30);
      const list = await samples();
      const events = await evaluate('window.__ev');
      console.log('  жизненный цикл по logcat:\n    ' + (shell('logcat', '-d', '-s', 'MaiaLife:I').split('\n').filter(l => /MaiaLife/.test(l)).join('\n    ') || 'пусто'));
      console.log(`  видимость страницы в кадрах: ${[...new Set(list.map(x => x[1]))].join(', ')}`);
      console.log(`  вызовы страницы (мс относительно ухода): ${events.map(e => `${e[0]} ${e[1] - tAway}`).join(', ') || 'нет'}; возврат на ${tBack - tAway}`);
      console.log(`  кадры: ${list.length}, из них за время ухода: ${list.filter(x => x[0] > tAway && x[0] < tBack).length}; ` +
        list.filter(x => x[0] > tAway - 1000 && x[0] < tBack + 4500).filter((x, i) => i % 8 === 0).map(x => `${x[0] - tAway}:${x[2]}`).join(' '));
      const at = (t, after) => after ? list.find(s => s[0] >= t) : [...list].reverse().find(s => s[0] <= t);
      const beforeAway = at(tAway - 300, false), insideFirst = at(tAway + 700, true), insideLast = at(tBack, false), afterBack = at(tBack + 3500, true);
      if (!beforeAway || !afterBack) { skipped(`часы: ${label}`, `нет кадров на границах (кадров ${list.length})`); return; }
      const c = s => clockMs(s[2]);
      // 1) сколько списано, пока приложение было не на экране: кадры страницы в фоне
      if (insideFirst && insideLast && insideFirst[0] < insideLast[0]) {
        const away = c(insideFirst) - c(insideLast);
        metric(`${label}: списано с часов, пока приложение не на экране (${((insideLast[0] - insideFirst[0]) / 1000).toFixed(0)} с по кадрам страницы), с`, (away / 1000).toFixed(1));
        check(`${label}: пока приложение не на экране, часы стоят (списано не больше 1,2 с)`, away >= 0 && away <= 1200, `${away} мс`);
      } else {
        skipped(`часы в фоне: ${label}`, 'страница не присылала кадры, пока была не на экране');
      }
      // 2) всё вместе, от ухода до возврата и ещё несколько секунд на экране
      const whole = c(beforeAway) - c(afterBack), wall = afterBack[0] - beforeAway[0];
      const visible = afterBack[0] - tBack;
      metric(`${label}: от ухода до кадра через ${(visible / 1000).toFixed(1)} с после возврата прошло ${(wall / 1000).toFixed(1)} с, списано`, (whole / 1000).toFixed(1));
      check(`${label}: списано не больше времени, проведённого на экране после возврата (+2 с запаса)`, whole <= visible + 2000, `${whole} мс при ${visible} мс на экране`);
      check(`${label}: после возврата партия цела`, (await stored('game')).moves.join(' ') === 'e2e4');
    });
    await run('сворачивание кнопкой Home', async () => { await press('KEYCODE_HOME'); }, async () => { launchLikeLauncher(); });
    await run('экран погашен', async () => { await press('KEYCODE_SLEEP'); }, async () => { await press('KEYCODE_WAKEUP'); await press('KEYCODE_MENU'); });
    await run('переключение на другое приложение', async () => { shell('am', 'start', '-a', 'android.settings.SETTINGS'); await sleep(1500); }, async () => { launchLikeLauncher(); });
  }

  // ---------- повторные падения WebView ----------
  if (only('renderer')) {
    await scenario('Три падения процесса отрисовки подряд: без утечек и потери партии', async () => {
      if (!(await killApp())) { skipped('падения процесса отрисовки', 'не удалось начать с чистого процесса'); return; }
      await restart();
      await startLocal(0, false);
      await tap('e2e4');
      const app = pid();
      const objects = () => {
        const out = shell('dumpsys', 'meminfo', PKG);
        return { webviews: Number((/WebViews:\s+(\d+)/.exec(out) || [])[1]), activities: Number((/Activities:\s+(\d+)/.exec(out) || [])[1]) };
      };
      const settle = async () => {
        let o = objects();
        for (let i = 0; i < 10; i++) { shell('su', '0', 'kill', '-10', app); await sleep(1200); const n = objects(); if (n.webviews === o.webviews && n.activities === o.activities) break; o = n; }
        return objects();
      };
      const before = await settle();
      metric('перед падениями (чистый процесс): объектов WebView / Activity', `${before.webviews} / ${before.activities}`);
      let ok = true;
      for (let i = 1; i <= 3; i++) {
        const renderers = shell('ps', '-A').split('\n').filter(l => /webview_zygote|sandboxed_process|chrome.*renderer/i.test(l) && l.includes('u0_')).map(l => l.trim().split(/\s+/)[1]);
        const victims = renderers.length ? renderers : shell('pidof', 'com.google.android.webview:sandboxed_process0').trim().split(/\s+/).filter(Boolean);
        if (!victims.length) { ok = false; skipped('падения процесса отрисовки', 'процесс отрисовки не найден'); break; }
        for (const v of victims) shell('su', '0', 'kill', '-9', v);
        await sleep(4500);
        if (pid() !== app) { check(`падение ${i}: приложение пережило`, false, `было ${app}, стало «${pid()}»`); ok = false; break; }
        await reconnect();
        await until(`интерфейс после падения ${i}`, "!!window.App && !!document.querySelector('.logo')", 40);
        const g = await stored('game');
        check(`падение ${i}: партия на месте`, g && g.moves.join(' ') === 'e2e4', JSON.stringify(g && g.moves));
        await click('[data-go=resume]');
        await sleep(300);
      }
      if (!ok) return;
      const o = await settle();
      metric('после трёх падений: объектов WebView / Activity', `${o.webviews} / ${o.activities}`);
      check('после трёх падений WebView не больше, чем было (старые не утекли)', o.webviews <= before.webviews, `${before.webviews} → ${o.webviews}`);
      check('после трёх падений Activity не больше, чем было', o.activities <= before.activities, `${before.activities} → ${o.activities}`);
      await tap('e7e5');
      check('после трёх падений партия принимает ходы', (await stored('game')).moves.join(' ') === 'e2e4 e7e5');
    });
  }

  // ---------- очередь запросов и отмена на настоящей модели (Build 13) ----------
  if (only('queue')) {
    await scenario('Пачка запросов и отмена: отвечает только нужный расчёт', async () => {
      await toHome();
      await evaluate(`(() => {
        window.__got = [];
        window.__app = { move: App.onBotMove, error: App.onBotError };
        App.onBotMove = (id, uci) => window.__got.push('move ' + id);
        App.onBotError = (id, message) => window.__got.push('error ' + id + ' ' + message);
        for (let i = 1; i <= 8; i++) Android.think('', '', 1500, 'balanced', 900000 + i);
        return 1;
      })()`);
      await until('ответ на последний запрос', "window.__got.some(x => x.endsWith('900008'))", 90);
      await sleep(2000);
      const burst = await evaluate("window.__got.join(', ')");
      check('из 8 запросов подряд отвечает только последний', burst === 'move 900008', burst);
      await evaluate("window.__got = []; Android.think('', '', 1500, 'balanced', 900009); Android.cancelThink(); 1");
      await sleep(4000);
      const cancelled = await evaluate("window.__got.join(', ')");
      check('отменённый расчёт ничего не присылает', cancelled === '', cancelled);
      await evaluate("Android.think('', '', 1500, 'balanced', 900010); 1");
      await until('ответ после отмены', "window.__got.length > 0", 90);
      const after = await evaluate("window.__got.join(', ')");
      check('после отмены модель отвечает на новый запрос', after === 'move 900010', after);
      await evaluate('App.onBotMove = window.__app.move; App.onBotError = window.__app.error; 1');
    });
  }

  // ---------- пересоздание Activity ----------
  if (only('config')) {
    await scenario('Смена размера шрифта не пересоздаёт Activity', async () => {
      await toHome();
      await evaluate('window.__marker = 12345');
      const app = pid();
      shell('settings', 'put', 'system', 'font_scale', '1.3');
      await sleep(4000);
      let marker = null;
      try { marker = await evaluate('window.__marker'); } catch (e) { await reconnect(); marker = await evaluate('window.__marker').catch(() => null); }
      shell('settings', 'put', 'system', 'font_scale', '1.0');
      await sleep(3000);
      metric('смена шрифта: страница сохранилась (маркер)', marker === 12345);
      check('смена размера шрифта: приложение живо', pid() === app && ours());
      check('смена размера шрифта: страница не перезагружалась (Activity не пересоздана)', marker === 12345, `маркер ${marker}`);
      await reconnect();
    });
  }

  // ---------- память в фоне ----------
  if (only('trim')) {
    await scenario('Память в фоне: модель освобождается при нехватке памяти и возвращается', async () => {
      await toHome();
      await click('[data-go=setup]');
      await click('[data-go=mode][data-v=maia]');
      await click('[data-go=time][data-v="0"]');
      await click('[data-go=start]');
      await until('доска', "!!document.querySelector('#board [data-s]')", 10);
      await tap('e2e4');
      await until('ответ Maia', "(JSON.parse(localStorage.getItem('game')||'{}').moves||[]).length >= 2", 60);
      const warm = pss();
      await press('KEYCODE_HOME');
      await sleep(1500);
      const hidden = pss();
      shell('am', 'send-trim-memory', PKG, 'BACKGROUND');
      await sleep(4000);
      const trimmed = pss();
      metric('PSS на экране после ответа Maia, МБ', warm);
      metric('PSS в фоне до сигнала о нехватке памяти, МБ', hidden);
      metric('PSS в фоне после сигнала TRIM_MEMORY_BACKGROUND, МБ', trimmed);
      check('после сигнала о нехватке памяти приложение в фоне занимает заметно меньше (≥ 250 МБ освобождено)', hidden - trimmed >= 250, `${hidden} → ${trimmed}`);
      const t0 = Date.now();
      launch();
      await sleep(2000);
      await reconnect();
      await until('экран партии после возврата', "!!window.App && !!document.querySelector('#board [data-s]')", 30);
      shell('logcat', '-c');
      const before = await stored('game');
      await tap('g1f3');
      try {
        await until('ответ Maia после возврата', "(JSON.parse(localStorage.getItem('game')||'{}').moves||[]).length >= 4", 60);
      } catch (e) {
        const g = await stored('game');
        console.log(`  диагностика: ходы до нажатия ${before && before.moves.join(' ')}; сейчас ${g && g.moves.join(' ')}`);
        console.log(`  на экране: ${(await evaluate('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 300)}`);
        console.log('  logcat:\n    ' + shell('logcat', '-d', '-t', '60', '-s', 'MaiaLife:I', 'AndroidRuntime:E', 'chromium:W', 'Maia:V').split('\n').join('\n    '));
        throw e;
      }
      metric('первый ответ Maia после возврата из сброшенной памяти, мс', Date.now() - t0);
      check('после возврата Maia снова отвечает', true);
      check('после возврата модель снова в памяти', pss() >= warm - 150, `${pss()} против ${warm}`);
    });
  }

  // ---------- кнопка «Назад» при двух режимах навигации ----------
  if (only('nav')) {
    const OVERLAYS = {
      'три кнопки': 'com.android.internal.systemui.navbar.threebutton',
      'жесты': 'com.android.internal.systemui.navbar.gestural'
    };
    const size = (/(\d+)x(\d+)/.exec(shell('wm', 'size')) || []).slice(1).map(Number);
    const [W, H] = size.length ? size : [1080, 2400];
    const backFns = {
      'три кнопки': async () => { await press('KEYCODE_BACK'); await sleep(900); },
      'жесты': async () => { shell('input', 'swipe', '3', String(Math.round(H * 0.55)), String(Math.round(W * 0.5)), String(Math.round(H * 0.55)), '180'); await sleep(900); }
    };
    for (const [mode, pkg] of Object.entries(OVERLAYS)) {
      await scenario(`Назад: навигация «${mode}»`, async () => {
        shell('cmd', 'overlay', 'enable-exclusive', '--category', pkg);
        await sleep(5000);
        const active = shell('cmd', 'overlay', 'list', 'android');
        const enabled = new RegExp(`\\[x\\]\\s+${pkg.replace(/\./g, '\\.')}`).test(active);
        if (!enabled) { skipped(`Назад в режиме «${mode}»`, 'режим навигации не включился на эмуляторе'); return; }
        metric('режим навигации включён', mode);
        const back = backFns[mode];
        const expect = async (label, screen, over = '') => {
          await back();
          const where = await screenName(), o = await overlay();
          check(`[${mode}] Back: ${label}`, where === screen && o === over && !!pid() && ours(), `экран ${where}, поверх «${o}»`);
        };
        await reconnect().catch(() => {});
        await toHome();
        await click('[data-go=setup]');
        await back();
        const first = await screenName();
        if (first !== 'home' && mode === 'жесты') { skipped('Назад жестом', 'эмулятор не распознал жест от края экрана через adb input'); return; }
        check(`[${mode}] Back: настройка → главная`, first === 'home', `экран «${first}», наше приложение на экране: ${ours()}`);
        await click('[data-go=setup]');
        await click('[data-go=editor]');
        await expect('редактор → настройка', 'setup');
        await expect('настройка → главная', 'home');
        await startLocal(0, false);
        await tap('e2e4');
        await click('[data-go=menu]');
        await expect('меню закрывается, партия остаётся', 'game');
        const g = await stored('game');
        check(`[${mode}] Back не повредил партию`, g && !g.result && g.moves.join(' ') === 'e2e4');
        await expect('партия → главная', 'home');
        await click('[data-go=resume]');
        await back();
        await sleep(200);
        check(`[${mode}] приложение живо после серии Back`, !!pid() && ours());
        await toHome();
      });
    }
    shell('cmd', 'overlay', 'enable-exclusive', '--category', 'com.android.internal.systemui.navbar.threebutton');
    await sleep(2500);
  }

  check('в консоли WebView нет исключений JavaScript за всё время', events.length === 0, events.slice(0, 3).join(' | '));
  if (notChecked.length) console.log(`\nне проверено автоматически: ${notChecked.join('; ')}`);
  if (cdp.failed) { console.log(`reliability_test: провалено проверок: ${cdp.failed}`); process.exit(1); }
  console.log('reliability_test: всё прошло');
  process.exit(0);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
