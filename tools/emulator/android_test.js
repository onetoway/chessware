'use strict';
// Проверки того, что видно только на настоящем Android: кнопка «Назад», сворачивание, звук, выбор файла,
// падение процесса WebView, а также замеры времени и памяти. Управляет приложением через adb и CDP.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PKG, sleep, adb, shell, pid, forward, connect, evaluate, until, check, skipped, events, notChecked } = require('./cdp');
const cdp = require('./cdp');

const { ours, press, launch, reconnect, click, sq, tap, stored, SCREEN, OVERLAY, screenName, overlay, toHome, scenario, startLocal, expectBack, pss, metric, median } = require('./ui');

(async () => {
  await forward();
  await connect();
  await until('интерфейс', "!!window.App && !!document.getElementById('screen').innerHTML", 30);
  metric('Android API', shell('getprop', 'ro.build.version.sdk').trim());
  metric('WebView', (shell('dumpsys', 'webviewupdate').match(/Current WebView package.*|currentWebViewPackage.*/) || ['?'])[0].trim());

  // ---------- кнопка «Назад» ----------
  await scenario('Кнопка Back на каждом экране', async () => {
    await toHome();
    await click('[data-go=setup]');
    await expectBack('настройка → главная', 'home');
    await click('[data-go=setup]');
    await click('[data-go=editor]');
    await expectBack('редактор → настройка', 'setup');
    await expectBack('настройка → главная', 'home');
    await click('[data-go=history]');
    await click('[data-go=open]');
    check('просмотр партии открылся', (await screenName()) === 'replay');
    await expectBack('просмотр → история', 'history');
    await expectBack('история → главная', 'home');

    // партия вдвоём: Back уходит на главную, но партия остаётся
    await startLocal(0, false);
    await tap('e2e4');
    await click('[data-go=menu]');
    check('меню партии открылось', (await overlay()) === 'modal');
    await expectBack('окно меню закрывается, партия остаётся', 'game');
    await click('[data-go=end]');
    await expectBack('окно «Кто сдаётся?» закрывается', 'game');
    const g = await stored('game');
    check('Back не завершил и не испортил партию', g && g.result === null && g.moves.join(' ') === 'e2e4', JSON.stringify(g));
    await expectBack('партия → главная', 'home');
    check('партия сохранена и предлагается продолжить', !!(await evaluate("!!document.querySelector('[data-go=resume]')")));
    await click('[data-go=resume]');
    check('партия продолжилась с теми же ходами', (await screenName()) === 'game' && (await stored('game')).moves.length === 1);

    // экран передачи устройства
    await startLocal(0, true);
    await tap('e2e4');
    check('экран передачи показан', (await overlay()) === 'handoff');
    await expectBack('передача устройства → главная', 'home');
    await click('[data-go=resume]');
    check('после возврата снова нейтральный экран', (await overlay()) === 'handoff');
    await click('#ready');
    const sloppy = await evaluate("document.getElementById('handoff').hidden");
    check('«Я готов» убирает экран', sloppy === true);
    await toHome();
  });

  await scenario('Back во время расчёта Maia и быстрые переключения экранов', async () => {
    await toHome();
    await click('[data-go=setup]');
    await click('[data-go=mode][data-v=maia]');
    await click('[data-go=side][data-v=b]');
    await click('[data-go=time][data-v="0"]');
    await click('[data-go=start]');
    await until('Maia думает', "document.getElementById('status').textContent.includes('думает')", 10);
    await expectBack('во время расчёта → главная', 'home');
    for (let i = 0; i < 12; i++) {
      await click('[data-go=resume]');
      await click('.bar .back');
      await sleep(120);
    }
    await click('[data-go=resume]');
    await until('единственный ход Maia', "(JSON.parse(localStorage.getItem('game')).moves || []).length === 1", 120);
    await sleep(2500);
    const g = await stored('game');
    check('после серии переключений Maia сделала ровно один ход', g.moves.length === 1, JSON.stringify(g.moves));
    check('без ошибки Maia на экране', !(await evaluate("document.getElementById('status').textContent")).includes('Ошибка'));
    const legal = JSON.parse(await evaluate(`Android.info('', '${g.moves.join(' ')}')`)).legal;
    await tap(legal.includes('e7e5') ? 'e7e5' : legal[0]);
    await until('ответ Maia после возврата', "(JSON.parse(localStorage.getItem('game')).moves || []).length === 3", 90);
    check('партия идёт дальше после переключений', true);
    await toHome();
  });

  await scenario('Back на главном экране закрывает приложение, данные остаются', async () => {
    await toHome();
    const before = await stored('game');
    await press('KEYCODE_BACK');
    await sleep(1500);
    check('Back на главной уходит из приложения', !ours());
    launch();
    await sleep(2500);
    await reconnect();
    await until('главный экран после перезапуска', "!!document.querySelector('.logo')", 30);
    const after = await stored('game');
    check('партия и история пережили закрытие',
      before && after && after.id === before.id && after.moves.length === before.moves.length && (await stored('history')).length > 0);
  });

  // ---------- сворачивание и часы ----------
  await scenario('Сворачивание: часы стоят, пока приложение не на экране', async () => {
    await startLocal(1, false);   // 3 + 0
    await sleep(1500);
    const read = async () => (await stored('game')).clock.w;
    const before = await read();
    await press('KEYCODE_HOME');
    check('приложение свёрнуто', !ours());
    await sleep(20000);
    launch();
    await sleep(2000);
    await reconnect();
    const after = await read();
    const spent = before - after;
    check(`часы в фоне не идут: за 20 с фона списано ${(spent / 1000).toFixed(1)} с`, spent >= 0 && spent < 9000, `${before} → ${after}`);

    // экран гаснет и снова включается
    const mid = await read();
    await press('KEYCODE_SLEEP');
    await sleep(15000);
    await press('KEYCODE_WAKEUP');
    await press('KEYCODE_MENU');
    await sleep(1500);
    check('после пробуждения приложение на экране', ours());
    await reconnect();
    const woke = await read();
    check(`часы не идут при погашенном экране: за 15 с списано ${((mid - woke) / 1000).toFixed(1)} с`, mid - woke >= 0 && mid - woke < 8000, `${mid} → ${woke}`);
    await toHome();
  });

  // ---------- звук ----------
  await scenario('Звук: файлы декодируются и воспроизводятся в WebView', async () => {
    const names = fs.readdirSync('app/src/main/assets/web/sounds').filter(f => f.endsWith('.mp3')).map(f => f.replace('.mp3', ''));
    const res = await evaluate(`(async () => {
      const out = {};
      for (const n of ${JSON.stringify(names)}) {
        const a = new Audio('sounds/' + n + '.mp3');
        a.volume = 0;
        const info = await new Promise(ok => {
          a.oncanplaythrough = () => ok({ duration: a.duration });
          a.onerror = () => ok({ error: a.error && a.error.code });
          setTimeout(() => ok({ error: 'timeout' }), 8000);
          a.load();
        });
        if (!info.error) { try { await a.play(); info.played = true; a.pause(); } catch (e) { info.played = String(e.name); } }
        out[n] = info;
      }
      return out;
    })()`, { wait: true, timeout: 90000 });
    console.log(JSON.stringify(res));
    for (const n of names) {
      check(`звук ${n}: загружается, длительность > 0`, res[n] && !res[n].error && res[n].duration > 0, JSON.stringify(res[n]));
      check(`звук ${n}: play() разрешён без жеста`, res[n] && res[n].played === true, JSON.stringify(res[n]));
    }
  });

  await scenario('Звук: события не дублируются, выключение работает', async () => {
    await evaluate(`window.__plays = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () { __plays.push(this.src.split('/').pop().replace('.mp3', '')); return play.apply(this, arguments); }; 1`);
    await startLocal(0, false);
    for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) await tap(m);   // детский мат
    await sleep(1500);
    const plays = await evaluate('__plays');
    check('звуки партии: старт, 3 хода, мат, итог — по одному разу', JSON.stringify(plays) === JSON.stringify(['GenericNotify', 'Move', 'Move', 'Move', 'Checkmate', 'Victory']), JSON.stringify(plays));
    await toHome();
    await click('[data-go=settings]');
    await click('#modal [data-a=toggle]');
    await click('#modal [data-a=ok]');
    await evaluate('__plays.length = 0; 1');
    await startLocal(0, false);
    await tap('e2e4');
    await sleep(800);
    check('при выключенном звуке тишина', (await evaluate('__plays.length')) === 0, JSON.stringify(await evaluate('__plays')));
    await toHome();
    await click('[data-go=settings]');
    await click('#modal [data-a=toggle]');
    await click('#modal [data-a=ok]');
    check('звук включён обратно', (await stored('prefs')).sound === true);
  });

  // ---------- выбор файла ----------
  await scenario('Выбор файла: отмена и сохранение через системный диалог', async () => {
    const text = '[Event \\"Chessware\\"]\\n\\n1. e4 *\\n';
    await evaluate(`Android.savePgn('build10-test.pgn', "${text}")`);
    await sleep(3500);
    const doc = shell('dumpsys', 'activity', 'activities').split('\n').filter(l => /ResumedActivity/.test(l)).join(' ');
    check('открылся системный выбор файла', /documentsui|DocumentsActivity|CreateDocument/i.test(doc) && !ours(), doc);
    await press('KEYCODE_BACK');
    await sleep(1500);
    check('после отмены приложение на экране', ours());
    await reconnect();
    const toastText = await evaluate("(document.getElementById('toast') && !document.getElementById('toast').hidden) ? document.getElementById('toast').textContent : ''");
    check('отмена выбора не показывает ошибку', !/Не удалось|сохранён/.test(toastText), toastText);
    await toHome();

    // сохранение: ждём диалог, нажимаем «Сохранить», проверяем и ответ в приложение, и сам файл
    await evaluate("window.__saved = []; const o = App.onSaved; App.onSaved = ok => { __saved.push(ok); o(ok); }; 1");
    await evaluate(`Android.savePgn('build10-test.pgn', "${text}")`);
    let node = null, xml = '';
    for (let i = 0; i < 10 && !node; i++) {
      await sleep(1500);
      adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
      xml = shell('cat', '/sdcard/ui.xml');
      node = [...xml.matchAll(/<node [^>]*>/g)].map(m => m[0])
        .find(n => /text="(SAVE|Save|Сохранить)"/.test(n) && /clickable="true"/.test(n));
    }
    if (!node) {
      const labels = [...xml.matchAll(/text="([^"]+)"[^>]*clickable="true"/g)].map(m => m[1]).slice(0, 12);
      skipped('сохранение PGN через системный диалог', 'кнопка «Сохранить» не найдена; кнопки на экране: ' + labels.join(' | '));
      await press('KEYCODE_BACK');
    } else {
      console.log('нажимаем: ' + node.slice(0, 200));
      const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).slice(1).map(Number);
      shell('input', 'tap', String(Math.round((b[0] + b[2]) / 2)), String(Math.round((b[1] + b[3]) / 2)));
      await sleep(3000);
      check('после сохранения приложение на экране', ours());
      await reconnect();
      const saved = await evaluate('JSON.stringify(__saved)');
      const found = shell('find', '/storage/emulated/0', '-name', 'build10-test*').trim();
      console.log(`приложению сообщили: ${saved}; файлы: ${found || 'не найдены'}`);
      check('Java сообщила приложению об успешной записи', saved === '[true]', saved);
      const body = found ? shell('cat', found.split('\n')[0]) : '';
      check('файл PGN записан на устройство и содержит партию', body.includes('1. e4'), body.slice(0, 200));
    }
    await toHome();
  });

  // ---------- история и PGN ----------
  await scenario('PGN: запись ходов и экспорт на настоящем WebView', async () => {
    const sans = await evaluate("Android.sans('', 'e2e4 e7e5 g1f3')");
    check('запись ходов для списка', sans === 'e4 e5 Nf3', sans);
    const pgn = await evaluate("Android.pgnExport('', 'e2e4 e7e5', 'Event\\tКубок депо\\nWhite\\tИванов')");
    check('экспорт хранит заголовки, включая кириллицу', pgn.includes('[Event "Кубок депо"]') && pgn.includes('[White "Иванов"]') && pgn.includes('1. e4 e5'), pgn);
  });

  await scenario('Импорт PGN из файла через системный диалог', async () => {
    const file = 'chessware-e2e.pgn';
    const text = '[Event "Cup"]\n[White "Иванов"]\n[Black "Петров"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0\n\n'
      + '[Event "Bad"]\n\n1. e4 e5 2. Ke3 *\n\n[Event "Draw"]\n[Result "1/2-1/2"]\n\n1. d4 d5 1/2-1/2\n';
    const local = path.join(os.tmpdir(), file);
    fs.writeFileSync(local, text, 'utf8');
    adb('push', local, `/sdcard/Download/${file}`);
    shell('am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file:///sdcard/Download/${file}`);

    const nodes = () => {
      adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
      return [...shell('cat', '/sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(m => m[0]);
    };
    const tapNode = async node => {
      const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).slice(1).map(Number);
      shell('input', 'tap', String(Math.round((b[0] + b[2]) / 2)), String(Math.round((b[1] + b[3]) / 2)));
      await sleep(2000);
    };

    await toHome();
    const ownBefore = JSON.stringify(await stored('history'));
    await click('[data-go=history]');
    await click('[data-go=import]');
    await sleep(3500);
    const doc = shell('dumpsys', 'activity', 'activities').split('\n').filter(l => /ResumedActivity/.test(l)).join(' ');
    check('открылся системный выбор файла для импорта', /documentsui|DocumentsActivity|PickActivity/i.test(doc) && !ours(), doc);

    // файла может не быть в «Недавних»: тогда открываем боковое меню и «Загрузки»
    let all = [], found = null;
    for (let i = 0; i < 8 && !found; i++) {
      all = nodes();
      found = all.find(n => n.includes(`text="${file}"`));
      if (found) break;
      const downloads = all.find(n => /text="(Downloads|Download|Загрузки)"/.test(n));
      const roots = all.find(n => /content-desc="(Show roots|Показать корневые каталоги)"/.test(n));
      if (downloads) await tapNode(downloads);
      else if (roots) await tapNode(roots);
      else await sleep(1500);
    }
    if (!found) {
      const labels = all.map(n => (/text="([^"]+)"/.exec(n) || [])[1]).filter(Boolean).slice(0, 20);
      skipped('импорт PGN из файла', 'файл не найден в системном диалоге; на экране: ' + labels.join(' | '));
      for (let i = 0; i < 4 && !ours(); i++) await press('KEYCODE_BACK');
      await reconnect();
      await toHome();
      return;
    }
    // на API 30 `input tap` отдаёт касание с типом инструмента UNKNOWN: кнопки его принимают, а список файлов
    // системного диалога, судя по всему, пропускает (на 34 и 36 тип уже «палец», и файл выбирается сразу).
    // Поэтому дальше касание через консоль эмулятора, оно приходит как настоящее, и запасной путь с клавиатуры
    const bounds = node => /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).slice(1).map(Number);
    const ways = [
      ['нажатие через adb input', (x, y) => shell('input', 'tap', x, y)],
      ['касание пальцем через консоль эмулятора', async (x, y) => {
        console.log('  консоль эмулятора: ' + adb('emu', 'event', 'mouse', x, y, '0', '1').trim());
        await sleep(100);
        adb('emu', 'event', 'mouse', x, y, '0', '0');
      }],
      ['клавиатурой: фокус на файл и Enter', async (x, y) => {
        for (let k = 0; k < 12; k++) {
          shell('input', 'keyevent', 'KEYCODE_DPAD_DOWN');
          const focused = nodes().filter(n => n.includes('focused="true"')).map(bounds);
          // фокус должен стоять на строке с файлом, а не на всём списке
          if (focused.some(f => f[1] <= y && y <= f[3] && f[3] - f[1] < 100)) return shell('input', 'keyevent', 'KEYCODE_ENTER');
        }
        console.log('  фокус до файла не дошёл');
      }],
    ];
    for (let i = 0; i < ways.length && !ours(); i++) {
      await sleep(2000);
      const listView = nodes().find(n => /(text|content-desc)="(List view|Список)"/.test(n));
      if (listView) await tapNode(listView);
      const target = nodes().find(n => n.includes(`text="${file}"`));
      if (!target) break;
      const b = bounds(target);
      console.log(`выбираем файл: ${ways[i][0]}, подпись ${b.join(',')}`);
      await ways[i][1](String(Math.round((b[0] + b[2]) / 2)), String(Math.round((b[1] + b[3]) / 2)));
      for (let j = 0; j < 6 && !ours(); j++) await sleep(1000);
    }
    let seen = '';
    if (!ours()) {
      // диагностика в журнал: элементы диалога, события системы и снимок экрана (артефакты из CI доступны не всем)
      const attr = (n, name) => (new RegExp(` ${name}="([^"]*)"`).exec(n) || [])[1] || '';
      for (const n of nodes()) {
        console.log(`  узел ${attr(n, 'class').split('.').pop()} "${attr(n, 'text') || attr(n, 'content-desc')}" `
          + `clickable=${attr(n, 'clickable')} enabled=${attr(n, 'enabled')} selected=${attr(n, 'selected')} ${attr(n, 'bounds')}`);
      }
      console.log(shell('logcat', '-d', '-t', '600').split('\n').filter(l => /documentsui|InputDispatcher|PickActivity/i.test(l)).slice(-25).join('\n'));
      shell('screencap', '-p', '/sdcard/picker.png');
      console.log('СНИМОК-BASE64 ' + shell('base64', '/sdcard/picker.png').replace(/\s+/g, ''));
      seen = 'элементы и снимок экрана выше';
    }
    check('после выбора файла приложение на экране', ours(), seen);
    await reconnect();
    await until('окно импорта', "!document.getElementById('modal').hidden && document.getElementById('modal').textContent.includes('Импорт PGN')", 30);
    const modal = await evaluate("document.getElementById('modal').textContent");
    check('разобрано на устройстве: две партии годны, одна испорчена', modal.includes('Новых партий: 2') && modal.includes('Не удалось прочитать: 1'), modal);
    await click('#modal [data-a=import]');
    const saved = await stored('imported');
    check('обе партии сохранены, кириллица цела', saved && saved.length === 2 && JSON.stringify(saved).includes('Иванов'), JSON.stringify(saved).slice(0, 300));
    check('свои партии не изменились', JSON.stringify(await stored('history')) === ownBefore);

    await click('#games [data-id]');
    check('импортированная партия открывается', (await screenName()) === 'replay');
    await click('[data-go=last]');
    check('перемотка до конца', /Полуход (7 из 7|2 из 2)/.test(await evaluate("document.getElementById('status').textContent")));
    await click('[data-go=delete]');
    await click('#modal [data-a=yes]');
    check('удаление с подтверждением убирает одну партию', (await stored('imported')).length === 1);
    await click('[data-go=tab][data-v=own]');
    await toHome();
  });

  // ---------- замеры ----------
  await scenario('Замеры времени и памяти (эмулятор x86_64, не телефон)', async () => {
    shell('am', 'force-stop', PKG);
    await sleep(1500);
    const out = shell('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
    const total = /TotalTime:\s*(\d+)/.exec(out), wait = /WaitTime:\s*(\d+)/.exec(out);
    metric('холодный запуск, am start -W TotalTime, мс', total ? total[1] : '?');
    metric('холодный запуск, am start -W WaitTime, мс', wait ? wait[1] : '?');
    const t0 = Date.now();
    await reconnect();
    await until('главный экран', "!!document.querySelector('.logo')", 60);
    metric('от запуска до отрисованного главного экрана (с подключением отладчика), мс', Date.now() - t0);
    await sleep(4000);
    metric('PSS сразу после запуска, МБ', pss());

    // первый ход Maia после холодного запуска: загрузка сессии ONNX и расчёт
    await click('[data-go=setup]');
    await click('[data-go=mode][data-v=maia]');
    await click('[data-go=side][data-v=b]');
    await click('[data-go=time][data-v="0"]');
    const t1 = Date.now();
    await click('[data-go=start]');
    await until('первый ход Maia', "(JSON.parse(localStorage.getItem('game')).moves || []).length === 1", 180);
    const first = Date.now() - t1;
    metric('первый ход Maia после холодного запуска (модель уже скопирована), мс', first);
    check('первый ход Maia уложился в 90 с (таймер ожидания приложения)', first < 90000, String(first));
    metric('PSS после загрузки модели, МБ', pss());

    const latencies = [];
    for (let i = 0; i < 6; i++) {
      const g = await stored('game');
      const legal = JSON.parse(await evaluate(`Android.info('', '${g.moves.join(' ')}')`)).legal;
      // ходы наугад: Maia иногда ставит мат раньше, чем набраны все шесть замеров, и ходить больше нечем
      if (!legal.length) { metric('партия закончилась раньше замеров, набрано ответов', latencies.length); break; }
      const mv = legal.find(m => /^[a-h][27]/.test(m) && m !== 'a2a3') || legal[0];
      const t = Date.now();
      await tap(mv);
      await until('ответ Maia', `(JSON.parse(localStorage.getItem('game')).moves || []).length === ${g.moves.length + 2}`, 60);
      latencies.push(Date.now() - t - 500);   // 500 мс — намеренная пауза перед расчётом
    }
    metric('ответ Maia на ход (без паузы 500 мс), мс', latencies.join(', '));
    metric('ответ Maia, медиана, мс', median(latencies));
    check('ответ Maia в среднем быстрее 10 с на эмуляторе', median(latencies) < 10000, String(median(latencies)));

    // нагрузка: сотни переключений экранов и длинная партия вдвоём с отменами
    await toHome();
    const heapBefore = await evaluate('performance.memory ? performance.memory.usedJSHeapSize : 0');
    const pssBefore = pss();
    await evaluate(`(async () => {
      for (let i = 0; i < 300; i++) {
        document.querySelector('[data-go=setup]').click();
        document.querySelector('[data-go=home]').click();
        if (i % 20 === 0) await new Promise(r => setTimeout(r, 20));
      }
      for (let i = 0; i < 40; i++) {
        document.querySelector('[data-go=history]').click();
        document.querySelector('[data-go=home]').click();
      }
      return 1;
    })()`, { wait: true, timeout: 60000 });
    await startLocal(0, false);
    await evaluate(`(async () => {
      const sq = n => (n.charCodeAt(0) - 97) + 8 * (n.charCodeAt(1) - 49);
      const wait = ms => new Promise(r => setTimeout(r, ms));
      for (let ply = 0; ply < 160; ply++) {
        const g = JSON.parse(localStorage.getItem('game'));
        if (g.result) break;
        const info = JSON.parse(Android.info('', g.moves.join(' ')));
        if (!info.legal.length) break;
        const m = info.legal[(ply * 7) % info.legal.length];
        document.querySelector('#board [data-s="' + sq(m.slice(0, 2)) + '"]').click();
        document.querySelector('#board [data-s="' + sq(m.slice(2, 4)) + '"]').click();
        const promo = document.querySelector('#modal [data-a=q]');
        if (promo) promo.click();
        if (ply % 9 === 8) document.getElementById('undo').click();
        await wait(15);
      }
      return 1;
    })()`, { wait: true, timeout: 120000 });
    await toHome();
    await sleep(2000);
    const heapAfter = await evaluate('performance.memory ? performance.memory.usedJSHeapSize : 0');
    const pssAfter = pss();
    metric('JS-куча до/после нагрузки, КБ', `${Math.round(heapBefore / 1024)} / ${Math.round(heapAfter / 1024)}`);
    metric('PSS до/после нагрузки, МБ', `${pssBefore} / ${pssAfter}`);
    check('JS-куча после нагрузки выросла меньше чем на 30 МБ', heapAfter - heapBefore < 30 * 1024 * 1024, `${heapBefore} → ${heapAfter}`);
    check('PSS после нагрузки вырос меньше чем на 80 МБ', pssAfter - pssBefore < 80, `${pssBefore} → ${pssAfter}`);
    const cpu = shell('dumpsys', 'cpuinfo').split('\n').filter(l => l.includes(PKG)).slice(0, 2).join(' | ').trim();
    metric('нагрузка процессора по dumpsys cpuinfo', cpu || 'нет строки');
  });

  await scenario('Длинная партия с Maia: рост памяти', async () => {
    await toHome();
    await click('[data-go=setup]');
    await click('[data-go=mode][data-v=maia]');
    await click('[data-go=side][data-v=w]');
    await click('[data-go=time][data-v="0"]');
    await click('[data-go=start]');
    await until('доска', "!!document.querySelector('#board [data-s]')", 10);
    const series = [];
    for (let chunk = 0; chunk < 6; chunk++) {
      const done = await evaluate(`(async () => {
        const sq = n => (n.charCodeAt(0) - 97) + 8 * (n.charCodeAt(1) - 49);
        const wait = ms => new Promise(r => setTimeout(r, ms));
        for (let i = 0; i < 7; i++) {
          const g = JSON.parse(localStorage.getItem('game'));
          if (g.result) return g.moves.length;
          const legal = JSON.parse(Android.info('', g.moves.join(' '))).legal;
          const m = legal[(g.moves.length * 5 + i) % legal.length];
          document.querySelector('#board [data-s="' + sq(m.slice(0, 2)) + '"]').click();
          document.querySelector('#board [data-s="' + sq(m.slice(2, 4)) + '"]').click();
          const promo = document.querySelector('#modal [data-a=q]');
          if (promo) promo.click();
          const n = g.moves.length + 2;
          for (let t = 0; t < 600; t++) {
            const now = JSON.parse(localStorage.getItem('game'));
            if (now.result || now.moves.length >= n) break;
            await wait(100);
          }
        }
        return JSON.parse(localStorage.getItem('game')).moves.length;
      })()`, { wait: true, timeout: 300000 });
      await sleep(1500);
      series.push({ plies: done, pss: pss() });
    }
    metric('память во время партии с Maia (плиз → PSS, МБ)', series.map(x => `${x.plies}→${x.pss}`).join(', '));
    const summary = shell('dumpsys', 'meminfo', PKG).split('\n').filter(l => /Native Heap|Java Heap|Dalvik Heap|Code:|Graphics:|TOTAL PSS|^\s+TOTAL\s/.test(l)).slice(0, 8).join(' | ');
    metric('разбивка памяти (dumpsys meminfo)', summary.replace(/\s+/g, ' '));
    const model = shell('run-as', PKG, 'ls', '-l', 'files').trim().replace(/\s+/g, ' ');
    metric('файлы приложения (модель)', model);
    const mid = series[2].pss, last = series[series.length - 1].pss;
    check(`после ~${series[2].plies} полуходов память почти не растёт: ${mid} → ${last} МБ (${series[series.length - 1].plies} полуходов)`, last - mid < 120, `${mid} → ${last}`);
    await toHome();
  });

  // ---------- падение процесса WebView (последним: без обработчика убивает приложение) ----------
  const renderers = () => shell('ps', '-A').split('\n').filter(l => /sandboxed_process/.test(l)).map(l => l.trim().split(/\s+/)[1]);
  async function killRenderers() {
    const before = renderers();
    for (const p of before) {
      shell('su', '0', 'kill', '-9', p);
      if (renderers().includes(p)) { adb('root'); adb('wait-for-device'); await sleep(3000); shell('kill', '-9', p); }
    }
    await sleep(500);
    return { before, killed: before.length > 0 && !renderers().some(p => before.includes(p)) };
  }

  await scenario('Падение процесса отрисовки WebView: приложение на экране', async () => {
    await startLocal(0, false);
    await tap('e2e4');
    await sleep(1500);   // партия пишется раз в секунду
    const app = pid();
    const { before, killed } = await killRenderers();
    metric('процессы отрисовки WebView', before.length);
    if (!killed) { skipped('падение процесса отрисовки WebView (на экране)', 'убить процесс не удалось'); return; }
    await sleep(5000);
    const alive = pid();
    check('приложение пережило падение процесса отрисовки', alive !== '' && alive === app, `было ${app}, стало «${alive}»`);
    if (!alive) return;
    check('приложение осталось на экране', ours());
    await reconnect();
    await until('интерфейс снова отвечает', "!!window.App && !!document.querySelector('.logo')", 40);
    const g = await stored('game');
    check('партия на месте после пересоздания страницы', g && !g.result && g.moves.join(' ') === 'e2e4', JSON.stringify(g));
    await click('[data-go=resume]');
    await tap('e7e5');
    check('после восстановления можно играть дальше', (await stored('game')).moves.join(' ') === 'e2e4 e7e5');
  });

  await scenario('Падение процесса отрисовки WebView: приложение в фоне', async () => {
    await toHome();
    const app = pid();
    await press('KEYCODE_HOME');
    const { killed } = await killRenderers();
    if (!killed) { skipped('падение процесса отрисовки WebView (в фоне)', 'убить процесс не удалось'); return; }
    await sleep(4000);
    check('приложение пережило падение процесса отрисовки в фоне', pid() === app, `было ${app}, стало «${pid()}»`);
    launch();
    await sleep(2500);
    await reconnect();
    await until('интерфейс после возврата', "!!window.App && !!document.querySelector('.logo')", 40);
    check('после возврата из фона интерфейс работает', (await screenName()) === 'home' && ours());
  });

  const noJsErrors = events.length === 0;
  check('в консоли WebView нет исключений JavaScript за всё время', noJsErrors, events.slice(0, 3).join(' | '));
  if (notChecked.length) console.log(`\nне проверено автоматически: ${notChecked.join('; ')}`);
  if (cdp.failed) process.exit(1);
  console.log('android_test: всё прошло');
  process.exit(0);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
