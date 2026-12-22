'use strict';
// Если ожидание в тесте повисло и событий больше нет, node молча выходит с кодом 0: это нельзя принимать за успех.
process.on('beforeExit', () => { console.log('FAIL тест оборвался: ожидаемого ответа так и не пришло, других событий нет'); process.exitCode = 1; });
// Общие куски для проверок в эмуляторе: подключение к WebView через Chrome DevTools Protocol, ожидания, adb.
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const PKG = 'com.khaos.maiachess';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = url => new Promise((resolve, reject) => {
  http.get(url, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => resolve(b)); }).on('error', reject);
});

function adb(...args) {
  try {
    return execFileSync('adb', args, { encoding: 'utf8', timeout: 90000 }).replace(/\r/g, '');
  } catch (e) {
    return `${e.stdout || ''}${e.stderr || ''}`.replace(/\r/g, '');
  }
}
const shell = (...args) => adb('shell', ...args);
const pid = () => shell('pidof', PKG).trim().split(/\s+/)[0] || '';

/** Пробрасывает порт отладки WebView текущего процесса приложения. */
async function forward(seconds = 60) {
  for (let i = 0; i < seconds; i++) {
    const p = pid();
    if (p && shell('cat', '/proc/net/unix').includes(`webview_devtools_remote_${p}`)) {
      adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${p}`);
      return p;
    }
    if (!p && i === 8) {
      // процесса нет: узнаём, почему, и запускаем заново один раз (на медленном эмуляторе систему иногда выгружает приложение)
      console.log('  процесса приложения нет, журнал системы:');
      console.log('    ' + shell('logcat', '-d', '-b', 'all', '-t', '4000').split('\n').filter(l => /maiachess|am_proc_died|am_kill|lmkd|Low on memory/.test(l)).slice(-15).join('\n    '));
      shell('monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1');
    }
    await sleep(1000);
  }
  throw new Error('отладочный сокет WebView не появился');
}

let socket = null, nextId = 1, pageCount = 0;
const pending = new Map();
const events = [];     // исключения JavaScript и ошибки консоли

async function connect() {
  if (socket) { try { socket.close(); } catch (e) { /* уже закрыт */ } socket = null; }
  pending.clear();
  for (let i = 0; i < 40; i++) {
    try {
      const targets = JSON.parse(await get('http://127.0.0.1:9222/json'));
      const pages = targets.filter(t => t.type === 'page' && t.url.includes('index.html'));
      const page = pages[pages.length - 1];
      pageCount = pages.length;
      if (page) {
        const s = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { s.onopen = ok; s.onerror = no; });
        s.onmessage = e => {
          const m = JSON.parse(e.data);
          if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
          else if (m.method === 'Runtime.exceptionThrown') {
            events.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
          } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
            events.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
          }
        };
        socket = s;
        await send('Runtime.enable');
        return;
      }
    } catch (e) { /* ещё не готово */ }
    await sleep(1000);
  }
  throw new Error('страница WebView не нашлась');
}

function send(method, params = {}, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP ${method}: нет ответа за ${timeout} мс`)); }, timeout);
    pending.set(id, m => { clearTimeout(timer); resolve(m); });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression, { wait = false, timeout = 15000 } = {}) {
  const m = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: wait }, timeout);
  if (m.result.exceptionDetails) {
    throw new Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text);
  }
  return m.result.result.value;
}

async function until(name, expression, seconds) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    try { last = await evaluate(expression); if (last) return last; } catch (e) { last = e.message; }
    await sleep(300);
  }
  throw new Error(`не дождались: ${name} (последнее значение: ${JSON.stringify(last)})`);
}

let failed = 0;
const notChecked = [];
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  [${detail}]`}`);
  if (!ok) failed++;
}
/** Проверка, которую не удалось выполнить: печатается отдельно и не считается пройденной. */
function skipped(name, why) {
  console.log(`НЕ ПРОВЕРЕНО ${name}  [${why}]`);
  notChecked.push(name);
}

module.exports = { PKG, sleep, adb, shell, pid, forward, connect, evaluate, until, check, skipped, events,
  get failed() { return failed; }, get pageCount() { return pageCount; }, notChecked };
