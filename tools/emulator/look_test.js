'use strict';
// Build 12 на настоящем устройстве (эмуляторе): внешний вид, наборы фигур из APK, доски, лицензии,
// сохранение выбора после убитого процесса, Maia после смены вида, замеры переключения.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { PKG, sleep, shell, evaluate, until, check, events } = require('./cdp');
const cdp = require('./cdp');
const { click, stored, launch, reconnect, toHome, scenario, startMaia, maiaAnswers, tap, pss, metric, median } = require('./ui');

const SHOTS = '/tmp/emu-shots';
const api = () => shell('getprop', 'ro.build.version.sdk').trim();
const shot = name => {
  fs.mkdirSync(SHOTS, { recursive: true });
  try { fs.writeFileSync(`${SHOTS}/api${api()}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 32 * 1024 * 1024 })); }
  catch (e) { console.log(`  снимок ${name} не получился: ${e.message}`); }
};
const size = sel => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()`);
const square = ([w, h]) => w >= 200 && Math.abs(w - h) <= 2;
// Картинка показана = загрузилась и имеет размер. decode() в старом WebView (83) может отклоняться и у загруженной
// картинки, поэтому его отказ не прячем, а печатаем отдельной метрикой с адресом картинки.
const refusals = new Set();
const loaded = async sel => {
  const r = await evaluate(`(async () => {
    await new Promise(r => setTimeout(r, 0));
    const imgs = [...document.querySelectorAll(${JSON.stringify(sel)})];
    await Promise.all(imgs.map(i => i.complete ? null : new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); })));
    const refused = [];
    await Promise.all(imgs.map(i => i.decode().catch(e => refused.push(i.getAttribute('src') + ' ' + e.name))));
    return { n: imgs.length, bad: imgs.filter(i => !i.complete || !i.naturalWidth).length, refused };
  })()`, { wait: true, timeout: 30000 });
  r.refused.forEach(x => refusals.add(x));
  return r;
};
/** Нажимает элемент и ждёт, пока 32 картинки доски просмотра стабильно готовы к показу; возвращает миллисекунды. */
const timed = sel => evaluate(`(async () => {
  const t = performance.now();
  document.querySelector(${JSON.stringify(sel)}).click();
  await new Promise((resolve, reject) => {
    const deadline = performance.now() + 30000;
    const ready = () => {
      const imgs = [...document.querySelectorAll('#lookboard img')];
      if (imgs.length === 32 && imgs.every(i => i.complete && i.naturalWidth > 0)) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const stable = [...document.querySelectorAll('#lookboard img')];
          if (stable.length === 32 && stable.every(i => i.complete && i.naturalWidth > 0)) resolve();
          else ready();
        }));
      } else if (performance.now() >= deadline) {
        reject(new Error('Доска просмотра: 32 изображения не загрузились за 30 секунд'));
      } else {
        setTimeout(ready, 25);
      }
    };
    ready();
  });
  return Math.round(performance.now() - t);
})()`, { wait: true, timeout: 30000 });
const openLook = async () => { await click('#screen [data-go=settings]'); await click('#modal [data-k=look]'); };

async function main() {
  await reconnect();
  console.log(`МЕТРИКА WebView: ${await evaluate('navigator.userAgent.match(/Chrome\\/([\\d.]+)/)[1]')}, API ${api()}`);

  await scenario('Build 12: бренд и окно «Внешний вид»', async () => {
    await toHome();
    check('на главной Chessware, старого названия нет', (await evaluate("document.querySelector('.logo').textContent")).includes('Chessware')
      && !(await evaluate('/maia chess/i.test(document.body.innerText)')));
    shot('home');
    const before = pss();
    await click('#screen [data-go=settings]');
    const openMs = await timed('#modal [data-k=look]');
    metric('открытие окна «Внешний вид» до готовности картинок, мс', openMs);
    check('окно «Внешний вид» открывается быстрее 3 с', openMs < 3000, openMs);
    check('доска просмотра квадратная и крупная', square(await size('#lookboard')), await size('#lookboard'));
    check('миниатюры досок видны', (await size('#lookboards .thumb'))[1] >= 30, await size('#lookboards .thumb'));
    const all = await loaded('#modal img');
    check('все картинки наборов из APK загрузились', all.bad === 0 && all.n === 96, JSON.stringify(all));
    shot('look');
    const sets = await evaluate("[...document.querySelectorAll('#lookpieces .pick')].map(b => b.dataset.v)");
    const boards = await evaluate("[...document.querySelectorAll('#lookboards .pick')].map(b => b.dataset.v)");
    const pieceMs = [], boardMs = [], broken = [];
    for (let round = 0; round < 3; round++) {
      for (const id of sets) {
        pieceMs.push(await timed(`#lookpieces [data-v="${id}"]`));
        const r = await loaded('#lookboard img');
        if (r.bad || r.n !== 32) broken.push(id);
        if (round === 0) shot(`set-${id}`);
      }
      for (const id of boards) boardMs.push(await timed(`#lookboards [data-v="${id}"]`));
    }
    metric('картинки, по которым decode() отказал (загрузка при этом проверена отдельно)', refusals.size ? `${refusals.size}: ${[...refusals].slice(0, 6).join('; ')}` : 'нет');
    check('все 8 наборов показываются на большой доске', broken.length === 0 && sets.length === 8, broken.join(','));
    metric('смена набора фигур, мс (медиана / максимум)', `${median(pieceMs)} / ${Math.max(...pieceMs)}`);
    metric('смена доски, мс (медиана / максимум)', `${median(boardMs)} / ${Math.max(...boardMs)}`);
    check('смена набора и доски быстрая (медиана до 500 мс)', median(pieceMs) < 500 && median(boardMs) < 500, `${median(pieceMs)} и ${median(boardMs)}`);
    const after = pss();
    metric('PSS приложения до и после трёх кругов по всем наборам и доскам, МБ', `${before} → ${after}`);
    check('память приложения от переключений выросла не больше чем на 40 МБ', after - before <= 40, `${before} → ${after}`);
    await click('#modal [data-a=ok]');
  });

  await scenario('Build 12: выбор переживает убитый процесс, партия с Maia не страдает', async () => {
    await toHome();
    await startMaia();
    await maiaAnswers('e2e4');
    const moves = (await stored('game')).moves;
    await toHome();
    await openLook();
    await click('#lookpieces [data-v="cburnett"]');
    await click('#lookboards [data-v="wood"]');
    await click('#modal [data-a=ok]');
    await sleep(300);
    shell('am', 'force-stop', PKG);   // сразу, без пауз: настройки должны быть уже в файле приложения
    await sleep(800);
    launch();
    await reconnect();
    await until('интерфейс', "!!window.App && !!document.querySelector('.logo')", 60);
    const prefs = await stored('prefs');
    check('после убитого процесса набор и доска те же', prefs.pieces === 'cburnett' && prefs.board === 'wood', JSON.stringify(prefs));
    check('цвета доски применены при запуске', (await evaluate("document.documentElement.style.getPropertyValue('--sq-d')")) === '#a06a3a');
    await click('#screen [data-go=resume]');
    check('партия восстановлена с теми же ходами', (await stored('game')).moves.join(' ') === moves.join(' '));
    check('доска в партии квадратная', square(await size('#board')), await size('#board'));
    const r = await loaded('#board .pc');
    check('фигуры выбранного набора на доске партии', r.bad === 0 && r.n > 0
      && await evaluate("[...document.querySelectorAll('#board .pc')].every(i => i.getAttribute('src').startsWith('pieces/cburnett/'))"), JSON.stringify(r));
    shot('game');
    const legal = await evaluate(`JSON.parse(Android.info('', ${JSON.stringify(moves.join(' '))})).legal[0]`);
    await tap(legal);
    await until('ответ Maia', `(JSON.parse(localStorage.getItem('game')).moves || []).length === ${moves.length + 2}`, 120);
    check('Maia отвечает после смены вида и перезапуска', true);
  });

  await scenario('Build 12: лицензии открываются из APK', async () => {
    await toHome();
    await click('#screen [data-go=settings]');
    await click('#modal [data-k=about]');
    await click('#modal [data-k=licenses]');
    await until('список лицензий', "document.querySelectorAll('.lic').length === 10", 20);
    check('тексты лицензий загрузились', await evaluate("[...document.querySelectorAll('.lic pre')].length === 10 && window.LicenseTexts['GPL-3.0+'].length > 30000"));
    shot('licenses');
    await click('#modal [data-a=ok]');
  });

  await scenario('Build 12: вернуть вид по умолчанию', async () => {
    await toHome();
    await openLook();
    await click('#lookpieces [data-v="classic"]');
    await click('#lookboards [data-v="grey"]');
    await click('#modal [data-a=ok]');
    check('вид по умолчанию восстановлен', (await stored('prefs')).pieces === 'classic' && (await stored('prefs')).board === 'grey');
  });

  check('за все проверки вида не было ошибок JavaScript', events.length === 0, events.slice(0, 5).join(' | '));
  process.exit(cdp.failed ? 1 : 0);
}

main().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
