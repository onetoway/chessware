'use strict';
// Управляет настоящим приложением в эмуляторе через Chrome DevTools Protocol (порт 9222 уже проброшен).
const http = require('node:http');

const get = url => new Promise((resolve, reject) => {
  http.get(url, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => resolve(b)); }).on('error', reject);
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

let socket, nextId = 1;
const pending = new Map();

async function connect() {
  for (let i = 0; i < 30; i++) {
    try {
      const targets = JSON.parse(await get('http://127.0.0.1:9222/json'));
      const page = targets.find(t => t.type === 'page' && t.url.includes('index.html'));
      if (page) {
        socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
        socket.onmessage = e => {
          const m = JSON.parse(e.data);
          if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
        };
        return;
      }
    } catch (e) { /* ещё не готово */ }
    await sleep(1000);
  }
  throw new Error('страница WebView не нашлась');
}

function evaluate(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, m => m.result.exceptionDetails
      ? reject(new Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text))
      : resolve(m.result.result.value));
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  });
}

async function until(name, expression, seconds) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    try { last = await evaluate(expression); if (last) return last; } catch (e) { last = e.message; }
    await sleep(500);
  }
  throw new Error(`не дождались: ${name} (последнее значение: ${JSON.stringify(last)})`);
}

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  [${detail}]`}`);
  if (!ok) failed++;
}

(async () => {
  await connect();
  await until('главный экран', "!!document.querySelector('.logo') && !!window.App", 60);
  check('интерфейс загрузился из assets', true);

  // Java-мост: правила, FEN, PGN, буфер обмена
  const bridge = await evaluate(`(() => {
    const info = JSON.parse(Android.info('', 'e2e4 e7e5'));
    const pgn = Android.pgn('', 'e2e4 e7e5 g1f3', '2026.12.18', '1', 'Player', 'Maia 3 (1500)', '*', '', '1500', '300+0', 'unterminated', 'Aggressive');
    Android.copyText('fen-test');
    return {
      plies: info.plies, white: info.white, legal: info.legal.length,
      fenOk: Android.checkFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'),
      fenBad: Android.checkFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'),
      pgn, clip: Android.clipboardText(),
      pgnBad: Android.pgn('', 'e2e5', 'd', '1', 'a', 'b', '*', '', '', '-', 'normal', '')
    };
  })()`);
  check('Android.info: позиция после двух ходов', bridge.plies === 2 && bridge.white === true && bridge.legal === 29, JSON.stringify(bridge));
  check('Android.checkFen: верный и неверный FEN', bridge.fenOk === '' && bridge.fenBad !== '', JSON.stringify(bridge));
  check('Android.pgn: SAN и теги', bridge.pgn.includes('1. e4 e5 2. Nf3 *') && bridge.pgn.includes('[TimeControl "300+0"]'), bridge.pgn);
  check('Android.pgn: невозможный ход даёт пустую строку', bridge.pgnBad === '', bridge.pgnBad);
  check('буфер обмена туда и обратно', bridge.clip === 'fen-test', bridge.clip);

  // настоящая партия с настоящей Maia
  await evaluate("document.querySelector('[data-go=setup]').click()");
  await evaluate("document.querySelector('[data-go=side][data-v=w]').click()");
  await evaluate("document.querySelector('[data-go=time][data-v=\"2\"]').click()");
  await evaluate("document.querySelector('[data-go=start]').click()");
  await until('доска', "!!document.querySelector('#board [data-s]')", 10);
  const click = s => evaluate(`document.querySelector('#board [data-s="${s}"]').click()`);
  const startedAt = Date.now();
  await click(12); await click(28);   // e2-e4
  await until('ход Maia (первый запуск грузит модель, это долго)',
    "(JSON.parse(localStorage.getItem('game') || '{}').moves || []).length === 2", 240);
  console.log(`МЕТРИКА первый ответ Maia после установки (копирование модели, сессия ONNX, расчёт), мс: ${Date.now() - startedAt}`);
  const game = JSON.parse(await evaluate("localStorage.getItem('game')"));
  const answer = JSON.parse(await evaluate("Android.info('', 'e2e4')")).legal.includes(game.moves[1]);
  check('Maia ответила легальным ходом', answer, JSON.stringify(game.moves));
  check('без ошибки модели на экране', !(await evaluate("document.getElementById('status').textContent")).includes('Ошибка'));
  check('часы идут после хода', game.clock.w < 300000 + 1 && game.clock.b < 300000, JSON.stringify(game.clock));

  // второй ход, чтобы проверить повторное обращение к уже загруженной модели
  const now = JSON.parse(await evaluate("localStorage.getItem('game')")).moves.join(' ');
  const legal = JSON.parse(await evaluate(`Android.info('', '${now}')`)).legal;
  const move = legal.find(m => m === 'g1f3' || m === 'b1c3') || legal[0];
  const sq = n => (n.charCodeAt(0) - 97) + 8 * (n.charCodeAt(1) - 49);
  await click(sq(move.slice(0, 2))); await click(sq(move.slice(2, 4)));
  await until('второй ответ Maia', "(JSON.parse(localStorage.getItem('game')).moves || []).length === 4", 120);
  check('второй ход Maia', true);

  // сдача, панель итогов и PGN
  await evaluate("document.querySelector('[data-go=end]').click()");
  await evaluate("document.querySelector('#modal [data-a=yes]').click()");
  await until('панель итогов', "!document.getElementById('modal').hidden && document.getElementById('modal').innerText.includes('Реванш')", 10);
  await evaluate("document.querySelector('#modal [data-a=pgn]').click()");
  const pgn = await evaluate("document.getElementById('pgn').value");
  check('PGN партии с Maia', pgn.includes('[Result "0-1"]') && pgn.includes('[BlackElo "1500"]') && pgn.includes('1. e4'), pgn);

  if (failed) process.exit(1);
  console.log('эмулятор: всё прошло');
  process.exit(0);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
