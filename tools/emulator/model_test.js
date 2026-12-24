'use strict';
// Копирование модели из APK в память приложения: прерванное копирование и нехватка места. Запускается на чистой установке.
const { PKG, sleep, adb, shell, pid, forward, connect, evaluate, until, check, skipped, events, notChecked } = require('./cdp');
const cdp = require('./cdp');
const { launch, reconnect, tap, startMaia, maiaAnswers, scenario, metric } = require('./ui');

const size = name => { const out = shell('run-as', PKG, 'stat', '-c', '%s', `files/${name}`).trim(); return /^\d+$/.test(out) ? Number(out) : null; };
const MODEL = 'maia3.onnx';
const wait = async (what, fn, seconds) => { const end = Date.now() + seconds * 1000; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error(`не дождались: ${what}`); await sleep(100); } };

async function killApp() {
  const p = pid();
  if (!p) return;
  shell('su', '0', 'kill', '-9', p);
  if (pid() === p) { adb('root'); adb('wait-for-device'); await sleep(3000); shell('kill', '-9', p); }
  for (let i = 0; i < 24 && pid(); i++) await sleep(250);
}

async function freshStart() {
  shell('am', 'force-stop', PKG);
  shell('pm', 'clear', PKG);
  await sleep(1000);
}

(async () => {
  await scenario('Модель: приложение убито посреди копирования', async () => {
    await freshStart();
    check('после чистой установки модели и .part нет', size(MODEL) === null && size(`${MODEL}.part`) === null);
    shell('am', 'start', '-n', `${PKG}/.MainActivity`);
    const part = await wait('появился .part', () => { const n = size(`${MODEL}.part`); return n && n > 5 * 1024 * 1024 ? n : 0; }, 60);
    await killApp();
    const left = size(`${MODEL}.part`);
    metric('в момент смерти процесса недокопировано, МБ', Math.round((left || 0) / 1048576));
    check('убитый процесс оставил недокопированный .part (то самое состояние, которое проверяем)', left !== null && left > 0 && size(MODEL) === null, `${left} / ${size(MODEL)}`);
    launch();
    await sleep(2000);
    await reconnect();
    await until('интерфейс', "!!window.App && !!document.querySelector('.logo')", 40);
    await startMaia();
    await maiaAnswers('e2e4', 120);
    check('после перезапуска модель скопирована целиком, Maia отвечает', size(MODEL) > 100 * 1048576, `${size(MODEL)}`);
    check('после перезапуска недокопированный .part удалён', size(`${MODEL}.part`) === null, `${size(`${MODEL}.part`)}`);
    metric('размер модели на устройстве, байт', size(MODEL));
  });

  await scenario('Модель: копия на устройстве повреждена, размер прежний', async () => {
    const before = size(MODEL);
    if (!before) { skipped('повреждённая модель', 'копии модели на устройстве нет'); return; }
    shell('am', 'force-stop', PKG);
    shell('run-as', PKG, 'dd', 'if=/dev/zero', `of=files/${MODEL}`, 'bs=1048576', 'count=1', 'conv=notrunc');
    check('начало файла модели испорчено, размер не изменился', size(MODEL) === before, `${before} → ${size(MODEL)}`);
    launch();
    await sleep(2000);
    await reconnect();
    await until('интерфейс', "!!window.App && !!document.querySelector('.logo')", 40);
    await startMaia();
    await maiaAnswers('e2e4', 180);
    const head = shell('run-as', PKG, 'od', '-An', '-tx1', '-N', '8', `files/${MODEL}`).replace(/\s+/g, '');
    check('повреждённая копия заменена целой, Maia отвечает', size(MODEL) === before && /[1-9a-f]/.test(head), `${size(MODEL)} ${head}`);
  });

  await scenario('Модель: на устройстве не хватает места', async () => {
    await freshStart();
    const df = shell('df', '-k', '/data').trim().split('\n').pop().trim().split(/\s+/);
    const freeMb = Math.floor(Number(df[3]) / 1024);
    metric('свободно на /data до заполнения, МБ', freeMb);
    const keep = 90;   // модель весит около 150 МБ, этого заведомо не хватит
    if (freeMb < keep + 200) { skipped('нехватка места при копировании модели', `слишком мало места, чтобы смоделировать (${freeMb} МБ)`); return; }
    const fill = freeMb - keep;
    shell('dd', 'if=/dev/zero', 'of=/data/local/tmp/fill.bin', 'bs=1048576', `count=${fill}`);
    try {
      const free = Math.floor(Number(shell('df', '-k', '/data').trim().split('\n').pop().trim().split(/\s+/)[3]) / 1024);
      metric('свободно на /data после заполнения, МБ', free);
      if (free > keep + 60) { skipped('нехватка места при копировании модели', `не удалось занять место (осталось ${free} МБ)`); return; }
      shell('am', 'start', '-n', `${PKG}/.MainActivity`);
      await forward();
      await connect();
      await until('интерфейс', "!!window.App && !!document.querySelector('.logo')", 60);
      await startMaia();
      await tap('e2e4');
      const text = await until('сообщение об ошибке Maia', "(document.querySelector('.status.err')||{}).textContent", 90);
      metric('сообщение на экране', String(text).replace(/\s+/g, ' ').slice(0, 80));
      check('при нехватке места пользователь видит ошибку Maia и кнопку «Повторить»', /Ошибка Maia/.test(text) && !!(await evaluate("!!document.querySelector('.retry')")));
      await sleep(1500);
      check('после неудачного копирования .part не остался', size(`${MODEL}.part`) === null, `${size(`${MODEL}.part`)} байт`);
      check('после неудачного копирования нет обрубка модели', size(MODEL) === null, `${size(MODEL)} байт`);
    } finally {
      shell('rm', '-f', '/data/local/tmp/fill.bin');
    }
    await sleep(1500);
    await evaluate("document.querySelector('.retry').click()");
    await until('ответ Maia после освобождения места', "(JSON.parse(localStorage.getItem('game')||'{}').moves||[]).length >= 2", 120);
    check('после освобождения места «Повторить» работает: модель скопирована, Maia ответила', size(MODEL) > 100 * 1048576 && size(`${MODEL}.part`) === null, `${size(MODEL)}`);
  });

  check('в консоли WebView нет исключений JavaScript', events.length === 0, events.slice(0, 3).join(' | '));
  if (notChecked.length) console.log(`\nне проверено автоматически: ${notChecked.join('; ')}`);
  if (cdp.failed) { console.log(`model_test: провалено проверок: ${cdp.failed}`); process.exit(1); }
  console.log('model_test: всё прошло');
  process.exit(0);
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
