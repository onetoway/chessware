'use strict';
// Общие шаги управления приложением на эмуляторе: кнопки, экраны, партия вдвоём, память. Нужны нескольким сценариям.
const { PKG, sleep, shell, pid, forward, connect, evaluate, until, check } = require('./cdp');

const ours = () => shell('dumpsys', 'activity', 'activities').split('\n').some(l => /ResumedActivity/.test(l) && l.includes(PKG));
const press = async name => { shell('input', 'keyevent', name); await sleep(900); };
const launch = () => shell('monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1');
const reconnect = async () => { await forward(); await connect(); };
const click = sel => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('нет ${sel.replace(/'/g, '')}'); e.click(); return 1; })()`);
const sq = n => (n.charCodeAt(0) - 97) + 8 * (n.charCodeAt(1) - 49);
const tap = async uci => { await click(`#board [data-s="${sq(uci.slice(0, 2))}"]`); await click(`#board [data-s="${sq(uci.slice(2, 4))}"]`); };
const stored = async key => JSON.parse(await evaluate(`localStorage.getItem(${JSON.stringify(key)})`));

const SCREEN = `(() => {
  const q = s => document.querySelector(s);
  if (q('.logo')) return 'home';
  const h1 = q('h1') ? q('h1').textContent : '';
  if (h1.startsWith('Новая партия')) return 'setup';
  if (h1.startsWith('Последние партии')) return 'history';
  if (q('.brand') && q('.brand').textContent.includes('РЕДАКТОР')) return 'editor';
  if (q('#undo')) return 'game';
  if (q('#board')) return 'replay';
  return 'unknown';
})()`;
const OVERLAY = `(() => {
  const h = document.getElementById('handoff');
  if (h && !h.hidden) return 'handoff';
  return document.getElementById('modal').hidden ? '' : 'modal';
})()`;
const screenName = () => evaluate(SCREEN);
const overlay = () => evaluate(OVERLAY);

async function toHome() {
  for (let i = 0; i < 8; i++) {
    if ((await screenName()) === 'home' && !(await overlay())) return;
    await evaluate('App.back()');
    await sleep(200);
  }
  throw new Error('не вернулись на главный экран');
}

async function scenario(name, fn) {
  console.log(`--- ${name}`);
  try { await fn(); } catch (e) { check(`${name}: сценарий дошёл до конца`, false, String(e.message).slice(0, 400)); }
}

async function startLocal(timeIndex, handoff) {
  await toHome();
  await click('[data-go=setup]');
  await click('[data-go=mode][data-v=local]');
  await click(`[data-go=time][data-v="${timeIndex}"]`);
  const on = await evaluate("document.querySelector('[data-go=handoff]').classList.contains('on')");
  if (on !== handoff) await click('[data-go=handoff]');
  await click('[data-go=start]');
  await until('доска', "!!document.querySelector('#board [data-s]')", 10);
}

/** Партия против Maia без часов: человек за белых. */
async function startMaia() {
  await toHome();
  await click('[data-go=setup]');
  await click('[data-go=mode][data-v=maia]');
  await click('[data-go=time][data-v="0"]');
  await click('[data-go=start]');
  await until('доска', "!!document.querySelector('#board [data-s]')", 10);
}

/** Ход белых и ожидание ответа Maia (то есть модель на месте и работает). */
async function maiaAnswers(uci, seconds = 90) {
  await tap(uci);
  await until('ответ Maia', "(JSON.parse(localStorage.getItem('game')||'{}').moves||[]).length >= 2", seconds);
}

async function expectBack(label, expected, overlayExpected = '') {
  await press('KEYCODE_BACK');
  const where = await screenName(), over = await overlay();
  check(`Back: ${label}`, where === expected && over === overlayExpected && !!pid() && ours(), `экран ${where}, поверх «${over}»`);
}

function pss() {
  const out = shell('dumpsys', 'meminfo', PKG);
  const m = /TOTAL PSS:\s+(\d+)/.exec(out) || /^\s*TOTAL\s+(\d+)/m.exec(out);
  return m ? Math.round(Number(m[1]) / 1024) : NaN;
}
const metric = (name, value) => console.log(`МЕТРИКА ${name}: ${value}`);
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

module.exports = { ours, press, launch, reconnect, click, sq, tap, stored, SCREEN, OVERLAY, screenName, overlay, toHome, scenario, startLocal, startMaia, maiaAnswers, expectBack, pss, metric, median };
