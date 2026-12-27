'use strict';
(function () {
  const MIN_ELO = 600, MAX_ELO = 2600, BOT_DELAY = 500, BOT_TIMEOUT = 90000;
  const TIMES = Clock.PRESETS;
  const REASONS = { checkmate: 'мат', resign: 'сдача', time: 'время вышло', time_material: 'время вышло, матовать нечем',
    stalemate: 'пат', repetition: 'троекратное повторение', fifty_moves: 'правило 50 ходов', material: 'недостаточно материала',
    abandoned: 'не доиграна' };
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const STYLES = [['balanced', 'Balanced', 'Стандартное поведение: ходы как у людей этого рейтинга.'],
    ['aggressive', 'Aggressive', 'Чаще выбирает шахи и взятия.'],
    ['solid', 'Solid', 'Чаще рокируется и не оставляет фигуры под боем.'],
    ['experimental', 'Experimental', 'Менее предсказуем: чаще берёт необычные, но разумные ходы.']];
  const styleName = id => (STYLES.find(x => x[0] === id) || STYLES[0])[1];
  const ICONS = {
    back: 'M19 12H5M11 6l-6 6 6 6',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M10.3 3h3.4l.5 2.4 2.1 1.2 2.3-.8 1.7 3-1.8 1.6v2.4l1.8 1.6-1.7 3-2.3-.8-2.1 1.2-.5 2.4h-3.4l-.5-2.4-2.1-1.2-2.3.8-1.7-3 1.8-1.6v-2.4L3.700 8.800l1.7-3 2.300.8 2.100-1.200z',
    history: 'M3.500 12a8.500 8.500 0 1 0 2.600-6.100L3.500 8.500M3.500 3.500v5h5M12 7.500V12l3 2',
    dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01',
    menu: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    flip: 'M7 4v16M7 4L3 8M7 4l4 4M17 20V4M17 20l-4-4M17 20l4-4',
    undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6',
    flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
    cup: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3M12 13v4M8 20h8M10 17h4v3h-4z',
    trash: 'M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
    first: 'M18 6l-6 6 6 6M7 6v12', prev: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6', last: 'M6 6l6 6-6 6M17 6v12'
  };

  const screen = document.getElementById('screen');
  const modal = document.getElementById('modal');
  const icon = n => `<svg class="i" viewBox="0 0 24 24"><path d="${ICONS[n]}"/></svg>`;
  const piece = c => Look.pieceUrl(prefs.pieces, c);
  /** Все картинки фигур помечены data-pc: при смене набора меняется только src, экран не пересобирается. */
  const pieceImg = c => `<img src="${piece(c)}" data-pc="${c}" alt="">`;
  function refreshPieces() { document.querySelectorAll('img[data-pc]').forEach(i => { i.src = piece(i.dataset.pc); }); }
  function applyBoard() {
    const vars = Look.boardVars(prefs.board);
    for (const k in vars) document.documentElement.style.setProperty(k, vars[k]);
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const info = (fen, moves) => JSON.parse(window.Android.info(fen || '', moves.join(' ')));
  const square = name => (name.charCodeAt(0) - 97) + 8 * (name.charCodeAt(1) - 49);
  const startWhite = g => !g.fen || g.fen.split(' ')[1] === 'w';
  const capital = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const local = g => !!g && g.mode === 'local';
  // против Maia результат считается для человека, вдвоём - для белых (win = победили белые)
  const resultTitle = r => r === 'win' ? 'Победа!' : r === 'loss' ? 'Поражение' : r === 'draw' ? 'Ничья' : 'Не закончена';
  const titleOf = g => !local(g) ? resultTitle(g.result)
    : g.result === 'win' ? 'Победили белые' : g.result === 'loss' ? 'Победили чёрные' : g.result === 'draw' ? 'Ничья' : 'Не закончена';
  function reasonOf(g) {
    if (local(g) && g.reason === 'resign') return g.result === 'win' ? 'чёрные сдались' : 'белые сдались';
    if (local(g) && g.reason === 'time') return g.result === 'win' ? 'у чёрных вышло время' : 'у белых вышло время';
    return REASONS[g.reason] || '';
  }

  let storage;
  try { storage = window.localStorage; } catch (e) { storage = { getItem: () => null, setItem() {} }; }
  const store = Store.open(Store.durable(storage, () => window.Android));

  const prefs = store.prefs();
  let history = store.history();
  let game = store.game();
  let imported = store.imported();
  const listing = { tab: 'own', filter: 'all', query: '' };   // что показано в истории
  let view = 'home';
  let state = null;          // позиция текущей партии от Java
  let selected = -1;
  let request = Date.now() % 1000000;
  let watchdog = 0;
  let thinking = false, botError = null, paused = false, lowWarned = false;
  let lastTick = performance.now(), lastSave = 0;
  let replay = null;         // {record, ply, total, flipped}
  let setupFen = '';         // своя начальная позиция для следующей партии
  let handoff = false;       // виден экран передачи устройства
  let editor = null;         // состояние редактора позиции
  let editorDraft = null;    // недоделанная расстановка: возврат кнопкой «Назад» её не теряет

  const sounds = {};
  function sound(name) {
    if (!prefs.sound || paused) return;   // свёрнутое приложение молчит
    const a = sounds[name] || (sounds[name] = new Audio(`sounds/${name}.mp3`));
    a.currentTime = 0;
    const p = a.play();
    if (p) p.catch(() => {});
  }

  // что не удалось записать (чаще всего нет места): повторяем, пока не получится, и не молчим об этом
  const unsaved = new Map();
  function persist(key, value) {
    if (store.save(key, value)) unsaved.delete(key); else unsaved.set(key, value);
    let el = document.getElementById('savewarn');
    if (!el) {
      if (!unsaved.size) return;
      el = document.createElement('div');
      el.id = 'savewarn';
      el.setAttribute('role', 'alert');
      el.textContent = 'Партия не сохраняется — освободи место на телефоне';
      document.body.appendChild(el);
    }
    el.hidden = !unsaved.size;
    document.body.classList.toggle('unsaved', !!unsaved.size);
  }
  const retrySaves = () => unsaved.forEach((value, key) => persist(key, value));
  setInterval(retrySaves, 3000);

  const savePrefs = () => persist('prefs', prefs);
  function save() { lastSave = performance.now(); if (game) persist('game', game); }
  function saveHistory() { persist('history', history); }
  function saveImported() { persist('imported', imported); }

  // ---------- общие куски ----------

  /** data-a закрывает окно и выполняет действие, data-k выполняет, оставляя окно открытым. */
  function openModal(html, actions, dismissible = true, cls = '') {
    modal.innerHTML = `<div class="box ${cls}">${html}</div>`;
    modal.dataset.dismissible = dismissible ? '1' : '';
    modal.hidden = false;
    modal.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { closeModal(); actions[b.dataset.a](); });
    modal.querySelectorAll('[data-k]').forEach(b => b.onclick = () => actions[b.dataset.k](b));
  }
  function closeModal() { modal.hidden = true; modal.innerHTML = ''; }
  modal.onclick = e => { if (e.target === modal && modal.dataset.dismissible) closeModal(); };

  let toastTimer = 0;
  function toast(text) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  const APP_NAME = 'Chessware';

  function settingsModal() {
    openModal(`<h2>Настройки</h2><button class="flat" data-a="toggle">Звук: ${prefs.sound ? 'включён' : 'выключен'}</button>
      <button class="flat" data-k="look">Внешний вид</button><button class="flat" data-k="about">О приложении</button>
      <button class="primary" data-a="ok">Готово</button>`,
      { toggle: () => { prefs.sound = !prefs.sound; savePrefs(); settingsModal(); }, look: appearanceSheet, about: aboutSheet, ok: () => {} });
  }

  /** Внешний вид открывается поверх текущего экрана: партия, часы и Maia не трогаются, меняются только картинки и цвета. */
  function appearanceSheet() {
    const strip = id => ['K', 'Q', 'N', 'P', 'k', 'q', 'n', 'p'].map(c => `<img src="${Look.pieceUrl(id, c)}" alt="">`).join('');
    const sets = Look.PIECE_SETS.map(p => `<button class="pick ${p.id === prefs.pieces ? 'on' : ''}" data-k="set" data-v="${p.id}" aria-pressed="${p.id === prefs.pieces}"><span class="strip">${strip(p.id)}</span><b>${p.name}</b></button>`).join('');
    const boards = Look.BOARDS.map(b => {
      const vars = Look.boardVars(b.id);
      const style = Object.keys(vars).map(k => `${k}:${vars[k]}`).join(';');
      return `<button class="pick ${b.id === prefs.board ? 'on' : ''}" data-k="bd" data-v="${b.id}" aria-pressed="${b.id === prefs.board}"><span class="thumb" style="${style}"></span><b>${b.name}</b></button>`;
    }).join('');
    openModal(`<h2>Внешний вид</h2><div class="board preview" id="lookboard"></div>
      <h3>Фигуры</h3><div class="picks" id="lookpieces">${sets}</div>
      <h3>Доска</h3><div class="picks" id="lookboards">${boards}</div>
      <button class="flat" data-k="back">Назад</button><button class="primary" data-a="ok">Готово</button>`,
      {
        set: b => choose('pieces', b.dataset.v, '#lookpieces'),
        bd: b => choose('board', b.dataset.v, '#lookboards'),
        back: settingsModal, ok: () => {}
      }, true, 'wide');
    // просмотр: готовая позиция со всеми видами фигур, партию и Maia он не касается
    drawBoard(document.getElementById('lookboard'), Look.fenBoard(Look.PREVIEW_FEN), false, Look.PREVIEW_MOVE, false, { selected: -1, check: -1, targets: [] });
  }

  function choose(key, id, list) {
    if (!(key === 'pieces' ? Look.validPieces(id) : Look.validBoard(id))) return;
    prefs[key] = id;
    savePrefs();
    if (key === 'pieces') refreshPieces(); else applyBoard();
    document.querySelectorAll(`${list} .pick`).forEach(p => {
      const on = p.dataset.v === id;
      p.classList.toggle('on', on);
      p.setAttribute('aria-pressed', on);
    });
  }

  function aboutSheet() {
    openModal(`<img class="applogo" src="logo.png" alt=""><h2>${APP_NAME}</h2><p>Шахматы против нейросети Maia 3 79M, без интернета.</p>
      <p class="fine">Движок: Maia 3 79M (CSSLab), лицензия AGPL-3.0</p>
      <button class="flat" data-k="licenses">Лицензии</button><button class="flat" data-k="back">Назад</button><button class="primary" data-a="ok">Готово</button>`,
      { licenses: licensesSheet, back: settingsModal, ok: () => {} });
  }

  /** Тексты лицензий тяжёлые, поэтому licenses.js подгружается только здесь. */
  function withLicenseTexts(done) {
    if (window.LicenseTexts) return done();
    const el = document.createElement('script');
    el.src = 'licenses.js';
    el.onload = done;
    el.onerror = () => { window.LicenseTexts = {}; done(); };
    document.head.appendChild(el);
  }

  function licensesSheet() {
    withLicenseTexts(() => {
      const entry = (name, author, license, source, text) => `<details class="lic"><summary><b>${esc(name)}</b><span>${esc(license)}</span></summary>
        <p>Автор: ${esc(author)}</p><p>Источник: ${esc(source)}</p>
        ${text ? `<pre>${esc(text)}</pre>` : ''}</details>`;
      const texts = window.LicenseTexts || {};
      const items = [
        entry('Maia 3 79M (движок)', 'CSSLab; ONNX-конвертация bqrio', 'AGPL-3.0', 'https://github.com/CSSLab/maia3 , https://huggingface.co/bqrio/maia3-onnx', texts['AGPL-3.0']),
        entry('Звуки', 'Enigmahack (набор sfx Lichess)', 'AGPL-3.0+', 'https://github.com/lichess-org/lila/tree/master/public/sound', texts['AGPL-3.0'])
      ].concat(Look.PIECE_SETS.map(p => entry(`Фигуры: ${p.name}`, p.author, p.license, p.source, texts[p.license])));
      openModal(`<h2>Лицензии</h2><p class="fine">Доски нарисованы цветом в самом приложении, отдельных лицензий не требуют.</p>
        <div class="lics">${items.join('')}</div>
        <button class="flat" data-k="back">Назад</button><button class="primary" data-a="ok">Готово</button>`,
        { back: aboutSheet, ok: () => {} }, true, 'wide');
    });
  }

  function bind(map) {
    screen.querySelectorAll('[data-go]').forEach(b => b.onclick = () => map[b.dataset.go](b));
  }

  function show(name) {
    tick();   // время до ухода с доски ещё считается
    if (view === 'game' && name !== 'game') save();   // иначе на диске останутся часы секундной давности
    view = name;
    hideHandoff();
    if (name !== 'game') cancelBot();   // без доски бот не ходит, renderGame запустит его снова
    selected = -1;
    lastTick = performance.now();
    closeModal();
    ({ home: renderHome, setup: renderSetup, game: renderGame, history: renderHistory, replay: renderReplay, editor: renderEditor })[name]();
    screen.scrollTop = 0;
  }

  // ---------- главный экран и новая партия ----------

  function heroBoard() {
    const rows = ['rnbqkbnr', 'pppppppp', '', '', '', '', 'PPPPPPPP', 'RNBQKBNR'];
    let html = '';
    rows.forEach((row, r) => [...row].forEach((c, f) => {
      html += `<img src="${piece(c)}" data-pc="${c}" alt="" style="left:${f * 12.5}%;top:${r * 12.5}%">`;
    }));
    return `<div class="hero"><div class="plane">${html}</div></div>`;
  }

  function renderHome() {
    const unfinished = game && !game.result;
    screen.innerHTML = `<div class="page">
      <div class="top"><div class="logo">Chessware<small>NEURAL CHESS · MAIA 3 79M</small></div><button data-go="settings" aria-label="Настройки">${icon('gear')}</button></div>
      <div><h1>Твоя следующая партия.</h1><p class="sub">Против Maia 3 или вдвоём.</p></div>
      ${heroBoard()}
      ${unfinished ? `<button class="tile" data-go="resume"><span class="avatar">${pieceImg('N')}</span><span><b>Продолжить партию</b><span>${local(game) ? 'Вдвоём' : `${game.elo} Elo`} · ход ${Math.floor(game.moves.length / 2) + 1}</span></span></button>` : ''}
      <button class="primary" data-go="setup">НОВАЯ ПАРТИЯ<small>Начать игру</small></button>
      <button class="tile" data-go="history">${icon('history')}<span><b>Последние партии</b><span>История игр</span></span></button>
      <div class="foot">CHESSWARE · PLAY YOUR GAME</div>
    </div>`;
    bind({ settings: settingsModal, resume: () => show('game'), setup: () => show('setup'), history: () => show('history') });
  }

  const customControl = () => Clock.custom(prefs.custom.minutes, prefs.custom.inc);
  const customTitle = () => `Свой · ${customControl().minutes} + ${customControl().inc}`;

  function stepper(key, label, value) {
    const [min, max] = Clock.LIMITS[key === 'inc' ? 'increment' : 'minutes'];
    return `<div class="stepper"><span>${label}</span><button data-go="step" data-key="${key}" data-d="-1" aria-label="Меньше">−</button>
      <input type="number" inputmode="numeric" id="custom-${key}" data-key="${key}" min="${min}" max="${max}" value="${value}" aria-label="${label}">
      <button data-go="step" data-key="${key}" data-d="1" aria-label="Больше">+</button></div>`;
  }

  function renderSetup() {
    const sides = [['w', 'Белые', pieceImg('K')], ['b', 'Чёрные', pieceImg('k')], ['r', 'Случайно', icon('dice')]];
    const control = customControl();
    const duo = prefs.mode === 'local';
    const position = setupFen
      ? `<div class="board preview" id="preview"></div><p class="sub center">${startWhite({ fen: setupFen }) ? 'Первыми ходят белые' : 'Первыми ходят чёрные'}</p>
         <div class="pair"><button class="flat" data-go="editor">Редактор</button><button class="flat" data-go="fenReset">Обычная</button></div>`
      : '<div class="pair"><button class="flat" data-go="fen">Вставить FEN</button><button class="flat" data-go="editor">Собрать позицию</button></div>';
    const maiaPart = `<div class="card"><div class="row"><h2>Твой соперник</h2><span class="badge">OFFLINE</span></div>
        <div class="opp"><span class="avatar">${pieceImg('N')}</span><span><b>MAIA 3</b><span>Neural chess engine · 79M</span></span></div></div>
      <h2>Выбери сторону</h2>
      <div class="grid3">${sides.map(([id, label, pic]) => `<button class="opt ${prefs.side === id ? 'on' : ''}" data-go="side" data-v="${id}">${pic}${label}</button>`).join('')}</div>
      <hr>
      <div class="row"><h2>Сила Maia</h2><span class="elo" id="eloText">${prefs.elo} Elo</span></div>
      <div><input type="range" id="elo" min="${MIN_ELO}" max="${MAX_ELO}" step="100" value="${prefs.elo}"><div class="ends"><span>${MIN_ELO}</span><span>${MAX_ELO}</span></div></div>
      <hr>
      <h2>Характер</h2>
      <div class="grid2">${STYLES.map(([id, name]) => `<button class="opt ${prefs.style === id ? 'on' : ''}" data-go="style" data-v="${id}">${name}</button>`).join('')}</div>
      <p class="sub small" id="styleText">${STYLES.find(x => x[0] === prefs.style)[2]}</p>`;
    const duoPart = `<div class="card"><div class="row"><h2>Два игрока</h2><span class="badge">OFFLINE</span></div>
        <div class="opp"><span class="avatar">${pieceImg('K')}</span><span><b>НА ОДНОМ УСТРОЙСТВЕ</b><span>Первый играет белыми, второй чёрными</span></span></div></div>
      <button class="opt toggle ${prefs.handoff ? 'on' : ''}" data-go="handoff"><b>Передача устройства</b><span id="handoffText">${prefs.handoff ? 'Включена: после хода нейтральный экран скрывает доску' : 'Выключена: доска остаётся на экране'}</span></button>`;
    screen.innerHTML = `<div class="page">
      <div class="top"><button class="back" data-go="home">${icon('back')}Назад</button><span class="brand">CHESSWARE</span><button data-go="settings" aria-label="Настройки">${icon('gear')}</button></div>
      <div><h1>Новая партия.</h1><p class="sub">Настрой игру под себя.</p></div>
      <div class="seg" role="tablist"><button data-go="mode" data-v="maia" class="${duo ? '' : 'on'}">Против Maia</button><button data-go="mode" data-v="local" class="${duo ? 'on' : ''}">Вдвоём</button></div>
      ${duo ? duoPart : maiaPart}
      <hr>
      <h2>Контроль времени</h2>
      <div class="grid3">${TIMES.map((t, i) => `<button class="opt ${prefs.time === i ? 'on' : ''}" data-go="time" data-v="${i}">${t[0]}</button>`).join('')}
        <button class="opt wide ${prefs.time === 'custom' ? 'on' : ''}" data-go="time" data-v="custom" id="customTime">${customTitle()}</button></div>
      <div class="custom" id="custom" ${prefs.time === 'custom' ? '' : 'hidden'}>${stepper('minutes', 'Минуты на партию', control.minutes)}${stepper('inc', 'Добавка, сек', control.inc)}</div>
      <hr>
      <h2>Начальная позиция</h2>
      ${position}
      <button class="primary" data-go="start">НАЧАТЬ ПАРТИЮ</button>
    </div>`;
    const slider = document.getElementById('elo');
    const paint = () => slider.style.setProperty('--fill', `${(slider.value - MIN_ELO) / (MAX_ELO - MIN_ELO) * 100}%`);
    if (slider) {
      slider.oninput = () => { prefs.elo = Number(slider.value); document.getElementById('eloText').textContent = `${prefs.elo} Elo`; paint(); savePrefs(); };
      paint();
    }
    const preview = () => drawBoard(document.getElementById('preview'), info(setupFen, []).board, !duo && prefs.side === 'b', null, false,
      { selected: -1, targets: [], check: -1 });
    if (setupFen) preview();
    const pick = (key, value, button) => {
      prefs[key] = value;
      savePrefs();
      button.parentNode.querySelectorAll('.opt').forEach(o => o.classList.toggle('on', o === button));
    };
    // экран не перерисовываем: иначе потеряется нажатие, которое увело фокус из поля
    const setCustom = (key, value) => {
      prefs.custom[key] = value;
      const c = customControl();
      prefs.custom = { minutes: c.minutes, inc: c.inc };
      savePrefs();
      document.getElementById('customTime').textContent = customTitle();
    };
    screen.querySelectorAll('.stepper input').forEach(input => {
      input.oninput = () => { if (input.value !== '') setCustom(input.dataset.key, input.value); };
      input.onchange = () => { input.value = prefs.custom[input.dataset.key]; };
    });
    bind({ home: () => show('home'), settings: settingsModal,
      mode: b => { prefs.mode = b.dataset.v; savePrefs(); renderSetup(); },
      start: () => {
        const control = prefs.time === 'custom' ? customControl() : { base: TIMES[prefs.time][1], inc: TIMES[prefs.time][2] };
        const fen = setupFen;
        setupFen = '';
        editorDraft = null;
        if (duo) startGame({ mode: 'local', humanWhite: true, elo: prefs.elo, style: 'balanced', handoff: prefs.handoff, base: control.base, inc: control.inc, fen });
        else startGame({ mode: 'maia', humanWhite: prefs.side === 'r' ? Math.random() < 0.5 : prefs.side === 'w', elo: prefs.elo, style: prefs.style, handoff: false, base: control.base, inc: control.inc, fen });
      },
      side: b => { pick('side', b.dataset.v, b); if (setupFen) preview(); },
      style: b => { pick('style', b.dataset.v, b); document.getElementById('styleText').textContent = STYLES.find(x => x[0] === prefs.style)[2]; },
      handoff: b => {
        prefs.handoff = !prefs.handoff;
        savePrefs();
        b.classList.toggle('on', prefs.handoff);
        document.getElementById('handoffText').textContent = prefs.handoff ? 'Включена: после хода нейтральный экран скрывает доску' : 'Выключена: доска остаётся на экране';
      },
      time: b => {
        pick('time', b.dataset.v === 'custom' ? 'custom' : Number(b.dataset.v), b);
        document.getElementById('custom').hidden = prefs.time !== 'custom';
      },
      step: b => {
        setCustom(b.dataset.key, prefs.custom[b.dataset.key] + Number(b.dataset.d));
        document.getElementById(`custom-${b.dataset.key}`).value = prefs.custom[b.dataset.key];
      },
      fen: fenModal,
      editor: () => { editor = editorDraft || editorOf(setupFen); editorDraft = null; show('editor'); },
      fenReset: () => { setupFen = ''; editorDraft = null; renderSetup(); } });
  }

  function fenModal() {
    openModal(`<h2>Позиция из FEN</h2>
      <textarea id="fen" rows="4" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"></textarea>
      <div class="err" id="fenError"></div>
      <button class="flat" data-k="paste">Вставить из буфера</button>
      <button class="primary" data-k="apply">Поставить</button>
      <button class="flat" data-a="cancel">Отмена</button>`, {
      paste: () => {
        const text = window.Android.clipboardText().trim();
        document.getElementById('fen').value = text;
        document.getElementById('fenError').textContent = text ? '' : 'Буфер обмена пуст';
      },
      apply: () => {
        const fen = document.getElementById('fen').value.trim().replace(/\s+/g, ' ');
        const error = window.Android.checkFen(fen);
        if (error) {
          document.getElementById('fenError').textContent = error;
          return;
        }
        setupFen = fen;
        closeModal();
        renderSetup();
      },
      cancel: () => {}
    });
    document.getElementById('fen').value = setupFen;
  }

  // ---------- партия ----------

  function recordOf(g, result = g.result, reason = g.reason) {
    return { id: g.id, number: g.number, moves: g.moves.slice(), fen: g.fen, humanWhite: g.humanWhite, elo: g.elo,
      mode: g.mode, style: g.style, result, reason, time: Clock.label(g.base, g.inc), base: g.base, inc: g.inc,
      duration: g.duration === null ? null : Math.round(g.duration) };
  }

  function record(entry) {
    history = Store.upsert(history, entry);
    saveHistory();
  }

  function startGame({ mode, humanWhite, elo, style, handoff: pass, base, inc, fen }) {
    tick();
    cancelBot();
    const fresh = info(fen, []);
    if (fresh.error) { toast(fresh.error); return; }
    // недоигранная партия не пропадает, а уходит в историю
    if (game && !game.result && game.moves.length) record(recordOf(game, null, 'abandoned'));
    game = { id: Date.now(), number: store.nextNumber(history, game), moves: [], fen: fen || '', humanWhite, mode, style, handoff: pass,
      elo, base, inc, clock: Clock.create(base), flipped: mode === 'local' ? false : !humanWhite, result: null, reason: null, duration: 0 };
    state = fresh;
    lowWarned = false;
    paused = false;
    save();
    sound('GenericNotify');
    show('game');
  }

  function rematch() {
    const g = game;
    // вдвоём цвета остаются: люди сами решают, кто пересядет
    startGame({ mode: g.mode, humanWhite: local(g) ? true : !g.humanWhite, elo: g.elo, style: g.style, handoff: g.handoff,
      base: g.base, inc: g.inc, fen: g.fen });
  }

  // вдвоём ходит каждый по очереди, поэтому «ход человека» всегда
  const humanTurn = () => local(game) || state.white === game.humanWhite;
  const mateResult = () => local(game) ? (state.white ? 'loss' : 'win') : (humanTurn() ? 'loss' : 'win');

  function cancelBot() {
    // ждать этот ответ больше некому: пусть Java прервёт расчёт
    if (thinking && window.Android.cancelThink) window.Android.cancelThink();
    request++;
    clearTimeout(watchdog);
    thinking = false;
    botError = null;
  }

  function botFailed(id, message) {
    if (id !== request) return;
    tick();
    cancelBot();
    // длинный текст исключения не должен вытеснять кнопку «Повторить» за экран
    botError = String(message).replace(/\s+/g, ' ').trim().slice(0, 90) || 'неизвестная ошибка';
    save();
    updateGame();
  }

  function maybeBot() {
    if (!game || local(game) || game.result || thinking || paused || view !== 'game' || humanTurn()) return;
    thinking = true;
    botError = null;
    const id = ++request;
    const { fen, elo, style } = game, moves = game.moves.join(' ');
    setTimeout(() => {
      if (id !== request) return;
      // ответа может не быть совсем: не ждём вечно
      watchdog = setTimeout(() => botFailed(id, 'Maia не отвечает'), BOT_TIMEOUT);
      try { window.Android.think(fen, moves, elo, style || 'balanced', id); }
      catch (e) { botFailed(id, String(e && e.message || e)); }
    }, BOT_DELAY);
    updateGame();
  }

  function retryBot() {
    botError = null;
    lastTick = performance.now();
    maybeBot();
  }

  function play(uci) {
    if (!game || game.result) return;
    tick();
    if (game.result || !state.legal.includes(uci)) return;   // пока выбирали ход, могло кончиться время
    const mover = state.white ? 'w' : 'b';
    const capture = state.board[square(uci.slice(2, 4))] !== '.' ||
      (state.board[square(uci.slice(0, 2))].toLowerCase() === 'p' && uci[0] !== uci[2]);
    game.moves.push(uci);
    if (game.base) Clock.addIncrement(game.clock, mover, game.inc);
    selected = -1;
    state = info(game.fen, game.moves);
    if (state.status !== 'playing') {
      sound(state.status === 'checkmate' ? 'Checkmate' : capture ? 'Capture' : 'Move');
      finish(state.status === 'checkmate' ? mateResult() : 'draw', state.status);
    } else {
      sound(state.check >= 0 ? 'Check' : capture ? 'Capture' : 'Move');
      save();
      maybeBot();
      updateGame(uci);   // после maybeBot, чтобы не сбить анимацию
      showHandoff();
    }
  }

  function finish(result, reason) {
    if (!game || game.result) return;   // партия заканчивается только один раз
    cancelBot();
    game.result = result;
    game.reason = reason;
    selected = -1;
    save();
    if (game.moves.length) record(recordOf(game));
    if (view !== 'game') return;
    updateGame(game.moves[game.moves.length - 1]);
    const id = game.id;
    setTimeout(() => {
      if (view !== 'game' || !game || game.id !== id) return;
      sound(local(game) ? (game.result === 'draw' ? 'Draw' : 'Victory') : game.result === 'win' ? 'Victory' : game.result === 'loss' ? 'Defeat' : 'Draw');
      summary();
    }, 450);
  }

  function fullMoves(g) {
    return g.moves.length ? Math.ceil((g.moves.length + (startWhite(g) ? 0 : 1)) / 2) : 0;
  }

  function summary() {
    openModal(`<h2 class="big">${titleOf(game)}</h2><p>${capital(reasonOf(game))}</p>
      <div class="stats"><div><b>${fullMoves(game)}</b><span>Ходов</span></div><div><b>${Clock.duration(game.duration)}</b><span>Длительность</span></div></div>
      <button class="primary" data-a="rematch">Реванш</button>
      <div class="pair"><button class="flat" data-a="again">Новая партия</button><button class="flat" data-a="home">На главную</button></div>
      <div class="links"><button data-a="board">Посмотреть доску</button><button data-a="pgn">PGN</button></div>`,
      { rematch, again: () => show('setup'), home: () => show('home'), board: () => {}, pgn: () => pgnModal(recordOf(game)) });
  }

  /** Кто, когда и с каким результатом: общее для PGN и для поиска повторов при импорте. */
  function headersOf(r) {
    const duo = local(r), maia = `Maia 3 (${r.elo})`, date = new Date(r.id), two = n => String(n).padStart(2, '0');
    const day = `${date.getFullYear()}.${two(date.getMonth() + 1)}.${two(date.getDate())}`;
    const result = !r.result ? '*' : r.result === 'draw' ? '1/2-1/2' : (r.result === 'win') === r.humanWhite ? '1-0' : '0-1';
    return { day, result, white: duo ? 'Player 1' : r.humanWhite ? 'Player' : maia, black: duo ? 'Player 2' : r.humanWhite ? maia : 'Player' };
  }

  function pgnOf(r) {
    const duo = local(r), { day, result, white, black } = headersOf(r);
    const termination = !r.result ? 'unterminated' : r.reason === 'time' || r.reason === 'time_material' ? 'time forfeit' : 'normal';
    const text = window.Android.pgn(r.fen || '', r.moves.join(' '), day, String(r.number || '-'),
      white, black, result,
      duo || r.humanWhite ? '' : String(r.elo), duo || !r.humanWhite ? '' : String(r.elo),
      r.base ? `${r.base}+${r.inc}` : '-', termination, duo ? '' : styleName(r.style));
    return { text, name: `chessware-${day.replace(/\./g, '-')}-${r.number || 0}.pgn` };
  }

  function pgnModal(r) { showPgn(pgnOf(r)); }

  function showPgn({ text, name }) {
    if (!text) { toast('Не удалось собрать PGN: запись повреждена'); return; }
    openModal(`<h2>PGN</h2><textarea id="pgn" rows="10" readonly spellcheck="false"></textarea>
      <button class="primary" data-k="file">Сохранить файл</button>
      <div class="pair"><button class="flat" data-k="copy">Копировать</button><button class="flat" data-k="share">Поделиться</button></div>
      <button class="flat" data-a="close">Закрыть</button>`, {
      file: () => window.Android.savePgn(name, text),
      copy: () => { window.Android.copyText(text); toast('PGN скопирован'); },
      share: () => window.Android.shareText(text),
      close: () => {}
    });
    document.getElementById('pgn').value = text;
  }

  // после конца партии ход не вернуть; чужой первый ход тоже не отменяется
  function canUndo() {
    if (local(game)) return !game.result && game.moves.length > 0;
    return !!game && !game.result && game.moves.length > (startWhite(game) === game.humanWhite ? 0 : 1);
  }

  function undo() {
    tick();
    if (!canUndo()) return;
    cancelBot();
    do {
      game.moves.pop();
      // забираем добавку за отменённый ход, иначе время накручивается отменами
      if (game.base) Clock.takeBack(game.clock, Clock.mover(startWhite(game), game.moves.length), game.inc);
      state = info(game.fen, game.moves);
    } while (!humanTurn() && game.moves.length);
    selected = -1;
    save();
    sound('Move');
    updateGame();
    showHandoff();   // ход перешёл к другому игроку
  }

  function tap(s) {
    if (botError) { retryBot(); return; }
    if (game.result || thinking || !humanTurn() || handoff) return;
    const mine = local(game) ? state.white : game.humanWhite;
    const chosen = state.legal.filter(m => square(m.slice(0, 2)) === selected && square(m.slice(2, 4)) === s);
    if (chosen.length === 1) { play(chosen[0]); return; }
    if (chosen.length > 1) {
      const base = chosen[0].slice(0, 4);
      openModal(`<h2>Превращение</h2><div class="promo">${[['q', 'Ферзь'], ['r', 'Ладья'], ['b', 'Слон'], ['n', 'Конь']].map(([p, name]) => `<button data-a="${p}" aria-label="${name}">${pieceImg(mine ? p.toUpperCase() : p)}</button>`).join('')}</div>`,
        { q: () => play(base + 'q'), r: () => play(base + 'r'), b: () => play(base + 'b'), n: () => play(base + 'n') });
      return;
    }
    const c = state.board[s];
    const own = c !== '.' && (c === c.toUpperCase()) === mine;
    selected = own && s !== selected ? s : -1;
    updateGame();
  }

  /** Рисует доску; move: последний ход, animate: проехать фигурой по нему. */
  function drawBoard(el, board, flipped, move, animate, marks) {
    const pos = s => ({ left: (flipped ? 7 - s % 8 : s % 8) * 12.5, top: (flipped ? Math.floor(s / 8) : 7 - Math.floor(s / 8)) * 12.5 });
    const from = move ? square(move.slice(0, 2)) : -1, to = move ? square(move.slice(2, 4)) : -1;
    let squares = '', pieces = '';
    for (let s = 0; s < 64; s++) {
      const f = s % 8, r = Math.floor(s / 8), { left, top } = pos(s);
      const classes = ['sq'];
      if ((f + r) % 2 === 1) classes.push('l');
      if (s === from || s === to || s === marks.selected) classes.push('hl');
      if (s === marks.check) classes.push('check');
      if (marks.targets.includes(s)) classes.push(board[s] === '.' ? 'dot' : 'ring');
      const labels = (left === 0 ? `<i class="r">${r + 1}</i>` : '') + (top === 87.5 ? `<i class="f">${'abcdefgh'[f]}</i>` : '');
      squares += `<div class="${classes.join(' ')}" data-s="${s}" style="left:${left}%;top:${top}%">${labels}</div>`;
      if (board[s] !== '.') pieces += `<img class="pc" data-p="${s}" data-pc="${board[s]}" src="${piece(board[s])}" alt="" style="left:${left}%;top:${top}%">`;
    }
    el.innerHTML = squares + pieces;
    const moved = animate && el.querySelector(`[data-p="${to}"]`);
    if (moved) {
      const a = pos(from), b = pos(to);
      moved.style.left = `${a.left}%`;
      moved.style.top = `${a.top}%`;
      moved.getBoundingClientRect();
      moved.classList.add('slide');
      moved.style.left = `${b.left}%`;
      moved.style.top = `${b.top}%`;
    }
  }

  function playerRow(id) {
    return `<div class="player" id="${id}"><span class="avatar"></span><div class="who"><b></b><div class="taken"></div></div><div class="clock"></div></div>`;
  }

  /** Взятые фигуры считаются от начальной позиции этой партии. */
  function fillPlayer(el, white, board, start) {
    const human = local(game) || white === game.humanWhite;
    el.querySelector('.avatar').innerHTML = pieceImg(white ? (human ? 'P' : 'N') : (human ? 'p' : 'n'));
    const tag = game.style && game.style !== 'balanced' ? ` · ${styleName(game.style)}` : '';
    el.querySelector('b').innerHTML = local(game) ? (white ? 'Белые' : 'Чёрные') : human ? 'Ты' : `Maia 3 <span>(${game.elo}${tag})</span>`;
    const count = (b, c) => [...b].filter(x => x === c).length;
    let taken = '', diff = 0;
    for (const c of board) if (c !== '.') diff += (c === c.toUpperCase() ? 1 : -1) * VALUE[c.toLowerCase()];
    for (const type of ['p', 'n', 'b', 'r', 'q']) {
      const theirs = white ? type : type.toUpperCase();
      const lost = Math.max(0, count(start, theirs) - count(board, theirs));
      taken += pieceImg(theirs).repeat(lost);
    }
    const lead = white ? diff : -diff;
    el.querySelector('.taken').innerHTML = taken + (lead > 0 ? `<em>+${lead}</em>` : '');
  }

  let startBoard = '';

  function renderGame() {
    state = info(game.fen, game.moves);
    startBoard = info(game.fen, []).board;
    screen.innerHTML = `<div class="game">
      <div class="bar"><button class="back" data-go="home" aria-label="Назад">${icon('back')}</button><span class="brand">${local(game) ? 'ВДВОЁМ' : 'CHESSWARE'} · ${Clock.label(game.base, game.inc)}</span><button data-go="settings" aria-label="Настройки">${icon('gear')}</button></div>
      <div class="middle">${playerRow('top')}<div class="board" id="board"></div>${playerRow('bottom')}<div class="status" id="status"></div></div>
      <div class="nav">
        <button data-go="menu">${icon('menu')}Меню</button>
        <button data-go="flip">${icon('flip')}Перевернуть</button>
        <button data-go="undo" id="undo">${icon('undo')}Отменить</button>
        <button data-go="end" id="end"></button>
      </div></div>`;
    bind({
      home: () => show('home'), settings: settingsModal, undo,
      flip: () => { game.flipped = !game.flipped; save(); updateGame(); },
      end: () => {
        if (game.result) { summary(); return; }
        if (local(game)) {
          openModal(`<h2>Кто сдаётся?</h2><button class="primary" data-a="white">Белые</button><button class="primary" data-a="black">Чёрные</button><button class="flat" data-a="no">Играть дальше</button>`,
            { white: () => { tick(); finish('loss', 'resign'); }, black: () => { tick(); finish('win', 'resign'); }, no: () => {} });
          return;
        }
        openModal(`<h2>Сдаться?</h2><button class="primary" data-a="yes">Сдаться</button><button class="flat" data-a="no">Играть дальше</button>`,
          { yes: () => { tick(); finish('loss', 'resign'); }, no: () => {} });
      },
      menu: () => openModal(`<h2>Меню</h2><button class="primary" data-a="again">Новая партия</button><button class="flat" data-a="pgn">PGN партии</button><button class="flat" data-a="home">На главный экран</button><button class="flat" data-a="close">Закрыть</button>`,
        { again: () => show('setup'), pgn: () => pgnModal(recordOf(game)), home: () => show('home'), close: () => {} })
    });
    document.getElementById('board').onclick = e => {
      const cell = e.target.closest('[data-s]');
      if (cell) tap(Number(cell.dataset.s));
    };
    updateGame();
    maybeBot();
    if (state.plies > 0) showHandoff();   // после возвращения в приложение доску не показываем сразу
  }

  function updateGame(animate) {
    if (view !== 'game') return;
    const last = game.moves[game.moves.length - 1];
    const targets = selected >= 0 ? state.legal.filter(m => square(m.slice(0, 2)) === selected).map(m => square(m.slice(2, 4))) : [];
    drawBoard(document.getElementById('board'), state.board, game.flipped, last, animate && animate === last,
      { selected, targets, check: state.check });
    const bottomWhite = !game.flipped;
    fillPlayer(document.getElementById('top'), !bottomWhite, state.board, startBoard);
    fillPlayer(document.getElementById('bottom'), bottomWhite, state.board, startBoard);
    document.getElementById('undo').disabled = !canUndo();
    document.getElementById('end').innerHTML = game.result ? `${icon('cup')}Итоги` : `${icon('flag')}Сдаться`;
    const status = document.getElementById('status');
    status.classList.toggle('err', !game.result && !!botError);
    if (game.result) status.textContent = `${titleOf(game)} · ${reasonOf(game)}`;
    else if (botError) {
      status.textContent = '';
      const text = document.createElement('span');
      text.className = 'errtext';
      text.textContent = `Ошибка Maia: ${botError}`;
      status.appendChild(text);
      const retry = document.createElement('button');
      retry.className = 'retry';
      retry.textContent = 'Повторить';
      retry.onclick = retryBot;
      status.appendChild(retry);
    } else if (local(game)) status.textContent = `${state.check >= 0 ? 'Шах' : 'Ход'} ${state.white ? 'белых' : 'чёрных'}`;
    else status.textContent = humanTurn() ? (state.check >= 0 ? 'Тебе шах' : 'Твой ход') : 'Maia думает…';
    drawClocks();
  }

  function drawClocks() {
    for (const id of ['top', 'bottom']) {
      const el = document.querySelector(`#${id} .clock`);
      if (!el) return;
      const white = (id === 'bottom') !== game.flipped;
      const ms = game.clock[white ? 'w' : 'b'];
      el.hidden = !game.base;
      el.textContent = Clock.format(ms);
      const active = !game.result && state.white === white;
      el.classList.toggle('on', active);
      el.classList.toggle('low', active && ms < 20000);
    }
  }

  /** Время идёт с первой секунды партии, пока она открыта на экране. */
  const running = () => view === 'game' && !paused && !handoff && !!game && !game.result && !botError;

  function tick() {
    const now = performance.now();
    const passed = now - lastTick;
    lastTick = now;
    if (!running()) return;
    if (game.duration !== null) game.duration += passed;
    if (!game.base) return;
    const side = state.white ? 'w' : 'b';
    const flagged = Clock.spend(game.clock, side, passed);
    const human = game.humanWhite ? 'w' : 'b';
    if (!lowWarned && !flagged && (local(game) || side === human) && game.clock[side] < 20000 && game.base > 20) { lowWarned = true; sound('LowTime'); }
    if (flagged) {
      const outcome = Clock.flagResult(side, human, { w: state.mate[0], b: state.mate[1] });
      finish(outcome.result, outcome.reason);
    }
  }

  setInterval(() => {
    tick();
    if (view !== 'game' || !game) return;
    if (game.base) drawClocks();
    if (running() && performance.now() - lastSave > 1000) save();
  }, 100);

  // ---------- передача устройства ----------

  /** Нейтральный экран: ни позиции, ни ходов. Пока он виден, часы стоят. */
  function showHandoff() {
    if (!local(game) || !game.handoff || game.result || view !== 'game' || handoff) return;
    tick();
    handoff = true;
    let el = document.getElementById('handoff');
    if (!el) {
      el = document.createElement('div');
      el.id = 'handoff';
      document.body.appendChild(el);
    }
    el.innerHTML = `<div class="hand"><div class="avatar">${pieceImg(state.white ? 'P' : 'p')}</div>
      <h1>Передайте телефон</h1><p class="sub">Следующий ход: ${state.white ? 'белые' : 'чёрные'}</p>
      <button class="primary" id="ready">Я готов</button></div>`;
    el.hidden = false;
    document.getElementById('ready').onclick = () => { hideHandoff(); updateGame(); };
  }

  function hideHandoff() {
    const was = handoff;
    handoff = false;
    const el = document.getElementById('handoff');
    if (el) el.hidden = true;
    if (was) lastTick = performance.now();   // время передачи не списывается
  }

  // ---------- редактор позиции ----------

  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const EDIT_TOOLS = ['K', 'Q', 'R', 'B', 'N', 'P'];

  function editorOf(fen) {
    const text = fen || START_FEN, parts = text.split(' ');
    return { board: [...info(text, []).board], white: parts[1] === 'w',
      castle: { K: parts[2].includes('K'), Q: parts[2].includes('Q'), k: parts[2].includes('k'), q: parts[2].includes('q') },
      ep: parts[3] === '-' ? -1 : parts[3].charCodeAt(0) - 97, half: Number(parts[4]) || 0, full: Number(parts[5]) || 1,
      tool: 'move', from: -1 };
  }

  const castleAvailable = b => ({ K: b[4] === 'K' && b[7] === 'R', Q: b[4] === 'K' && b[0] === 'R',
    k: b[60] === 'k' && b[63] === 'r', q: b[60] === 'k' && b[56] === 'r' });

  /** Вертикали, где взятие на проходе возможно по расстановке: пешка только что прыгнула, поля за ней пусты. */
  function epFiles(e) {
    const b = e.board, files = [];
    for (let f = 0; f < 8; f++) {
      const ok = e.white ? b[f + 32] === 'p' && b[f + 40] === '.' && b[f + 48] === '.'
        : b[f + 24] === 'P' && b[f + 16] === '.' && b[f + 8] === '.';
      if (ok) files.push(f);
    }
    return files;
  }

  function editorFen(e) {
    const rows = [];
    for (let rank = 7; rank >= 0; rank--) {
      let row = '', empty = 0;
      for (let f = 0; f < 8; f++) {
        const c = e.board[rank * 8 + f];
        if (c === '.') { empty++; continue; }
        row += (empty || '') + c;
        empty = 0;
      }
      rows.push(row + (empty || ''));
    }
    const avail = castleAvailable(e.board);
    const rights = ['K', 'Q', 'k', 'q'].filter(c => e.castle[c] && avail[c]).join('') || '-';
    const ep = e.ep >= 0 && epFiles(e).includes(e.ep) ? `${'abcdefgh'[e.ep]}${e.white ? 6 : 3}` : '-';
    return `${rows.join('/')} ${e.white ? 'w' : 'b'} ${rights} ${ep} ${e.half} ${e.full}`;
  }

  function renderEditor() {
    const e = editor, avail = castleAvailable(e.board), eps = epFiles(e);
    if (!eps.includes(e.ep)) e.ep = -1;
    const fen = editorFen(e), error = window.Android.checkFen(fen);
    const tool = t => `<button class="pal ${t === t.toLowerCase() && t !== 'move' && t !== 'erase' ? 'dark' : ''} ${e.tool === t ? 'on' : ''}" data-go="tool" data-v="${t}" aria-label="${t === 'move' ? 'Двигать' : t === 'erase' ? 'Стереть' : t}">${
      t === 'move' ? icon('move') : t === 'erase' ? icon('trash') : pieceImg(t)}</button>`;
    const chip = (label, key) => `<button class="chip ${e.castle[key] && avail[key] ? 'on' : ''}" data-go="castle" data-v="${key}" ${avail[key] ? '' : 'disabled'}>${label}</button>`;
    screen.innerHTML = `<div class="page">
      <div class="top"><button class="back" data-go="back">${icon('back')}Назад</button><span class="brand">РЕДАКТОР ПОЗИЦИИ</span><span style="width:24px"></span></div>
      <div class="board" id="board"></div>
      <div class="palette">${EDIT_TOOLS.map(tool).join('')}${tool('move')}${EDIT_TOOLS.map(c => tool(c.toLowerCase())).join('')}${tool('erase')}</div>
      <p class="sub small">${e.tool === 'move' ? 'Нажми фигуру, затем клетку, куда её поставить.' : e.tool === 'erase' ? 'Нажимай на фигуры, чтобы убрать их.' : 'Нажимай на клетки, чтобы ставить фигуру.'}</p>
      <div class="pair"><button class="flat" data-go="clear">Очистить</button><button class="flat" data-go="start">Начальная</button></div>
      <h2>Чей ход</h2>
      <div class="seg"><button data-go="turn" data-v="w" class="${e.white ? 'on' : ''}">Белых</button><button data-go="turn" data-v="b" class="${e.white ? '' : 'on'}">Чёрных</button></div>
      <h2>Рокировка</h2>
      <div class="chips">${chip('O-O белых', 'K')}${chip('O-O-O белых', 'Q')}${chip('O-O чёрных', 'k')}${chip('O-O-O чёрных', 'q')}</div>
      <h2>Взятие на проходе</h2>
      ${eps.length ? `<div class="chips"><button class="chip ${e.ep < 0 ? 'on' : ''}" data-go="ep" data-v="-1">нет</button>${eps.map(f => `<button class="chip ${e.ep === f ? 'on' : ''}" data-go="ep" data-v="${f}">${'abcdefgh'[f]}${e.white ? 6 : 3}</button>`).join('')}</div>`
        : '<p class="sub small">В этой расстановке невозможно: нужна пешка соперника, только что прыгнувшая на две клетки.</p>'}
      <h2>FEN</h2>
      <textarea id="fenOut" rows="2" readonly spellcheck="false"></textarea>
      <div class="err" id="editError">${error}</div>
      <button class="primary" data-go="play" ${error ? 'disabled' : ''}>ИГРАТЬ С ЭТОЙ ПОЗИЦИИ</button>
      <button class="flat" data-go="copy" ${error ? 'disabled' : ''}>Копировать FEN</button>
    </div>`;
    document.getElementById('fenOut').value = fen;
    drawBoard(document.getElementById('board'), e.board, false, null, false, { selected: e.from, targets: [], check: -1 });
    document.getElementById('board').onclick = ev => {
      const cell = ev.target.closest('[data-s]');
      if (!cell) return;
      const sq = Number(cell.dataset.s);
      if (e.tool === 'erase') e.board[sq] = '.';
      else if (e.tool !== 'move') e.board[sq] = e.tool;
      else if (e.from < 0) { if (e.board[sq] !== '.') e.from = sq; }
      else {
        if (sq !== e.from) { e.board[sq] = e.board[e.from]; e.board[e.from] = '.'; }
        e.from = -1;
      }
      renderEditor();
    };
    bind({
      back: () => show('setup'),
      tool: b => { e.tool = b.dataset.v; e.from = -1; renderEditor(); },
      clear: () => { Object.assign(e, { board: Array(64).fill('.'), white: true, castle: { K: false, Q: false, k: false, q: false }, ep: -1, half: 0, full: 1, from: -1 }); renderEditor(); },
      start: () => { Object.assign(e, editorOf(START_FEN), { tool: e.tool }); renderEditor(); },
      turn: b => { e.white = b.dataset.v === 'w'; e.ep = -1; renderEditor(); },
      castle: b => { e.castle[b.dataset.v] = !e.castle[b.dataset.v]; renderEditor(); },
      ep: b => { e.ep = Number(b.dataset.v); renderEditor(); },
      play: () => { setupFen = fen; show('setup'); },
      copy: () => { window.Android.copyText(fen); toast('FEN скопирован'); }
    });
  }

  // ---------- история ----------

  const PGN_MARK = { '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½', '*': '*' };
  const known = value => value && !/^[?.]+$/.test(value) ? value : '';
  const playerOf = (r, color) => known(Store.tagOf(r, color)) || (color === 'White' ? 'Белые' : 'Чёрные');
  /** 2024.03.05 → 05.03.2024; известен только год → год. */
  function pgnDate(value) {
    const full = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(value);
    if (full) return `${full[3]}.${full[2]}.${full[1]}`;
    return (/^\d{4}/.exec(value) || [''])[0];
  }
  const pliesToMoves = r => fullMoves({ fen: r.fen, moves: r.moves });

  /** Строка списка: значок результата, заголовок, подробности. */
  function ownEntry(r) {
    const marks = { win: '1', loss: '0', draw: '½' };
    return {
      mark: local(r) ? { win: '1–0', loss: '0–1', draw: '½' }[r.result] || '*' : marks[r.result] || '*',
      cls: local(r) ? 'duo' : r.result || 'open',
      title: local(r) ? `Вдвоём · ${titleOf(r)}` : `${resultTitle(r.result)} · ${r.elo} Elo`,
      line: [local(r) ? null : r.humanWhite ? 'Белыми' : 'Чёрными', r.result ? capital(reasonOf(r)) : null,
        !local(r) && r.style !== 'balanced' ? styleName(r.style) : null,
        `ходов: ${fullMoves(r)}`, r.fen ? 'из FEN' : null, new Date(r.id).toLocaleDateString('ru-RU')].filter(Boolean).join(' · ')
    };
  }

  function importedEntry(r) {
    return {
      mark: PGN_MARK[r.result],
      cls: 'duo',
      title: `${playerOf(r, 'White')} — ${playerOf(r, 'Black')}`,
      line: [known(Store.tagOf(r, 'Event')), pgnDate(Store.tagOf(r, 'Date')), `ходов: ${pliesToMoves(r)}`, r.fen ? 'из FEN' : null].filter(Boolean).join(' · ')
    };
  }

  const FILTERS = {
    own: [['all', 'Все', () => true], ['win', 'Победы', r => !local(r) && r.result === 'win'], ['loss', 'Поражения', r => !local(r) && r.result === 'loss'],
      ['draw', 'Ничьи', r => r.result === 'draw'], ['duo', 'Вдвоём', r => local(r)]],
    imported: [['all', 'Все', () => true], ['1-0', 'Белые', r => r.result === '1-0'], ['0-1', 'Чёрные', r => r.result === '0-1'],
      ['1/2-1/2', 'Ничьи', r => r.result === '1/2-1/2']]
  };

  function renderHistory() {
    const own = listing.tab === 'own';
    const tab = (id, label, count) => `<button data-go="tab" data-v="${id}" class="${listing.tab === id ? 'on' : ''}">${label} · ${count}</button>`;
    screen.innerHTML = `<div class="page">
      <div class="top"><button class="back" data-go="home">${icon('back')}Назад</button><span class="brand">CHESSWARE</span><span style="width:24px"></span></div>
      <h1>Последние партии.</h1>
      <div class="seg">${tab('own', 'Мои', history.length)}${tab('imported', 'Из PGN', imported.length)}</div>
      <input type="search" id="histSearch" placeholder="${own ? 'Поиск: рейтинг, дата, итог' : 'Поиск: игрок, турнир, дата'}" aria-label="Поиск" autocomplete="off">
      <div class="chips">${FILTERS[listing.tab].map(([id, label]) => `<button class="chip ${listing.filter === id ? 'on' : ''}" data-go="filter" data-v="${id}">${label}</button>`).join('')}</div>
      <div class="games" id="games"></div>
      <button class="flat" data-go="import">Импортировать PGN</button>
    </div>`;
    const search = document.getElementById('histSearch');
    search.value = listing.query;
    // перерисовывается только список: поле поиска не теряет фокус
    search.oninput = () => { listing.query = search.value; paintGames(); };
    bind({ home: () => show('home'),
      tab: b => { if (listing.tab !== b.dataset.v) Object.assign(listing, { tab: b.dataset.v, filter: 'all', query: '' }); renderHistory(); },
      filter: b => { listing.filter = b.dataset.v; renderHistory(); },
      import: () => { if (window.Android.openPgn) window.Android.openPgn(); } });
    paintGames();
  }

  function paintGames() {
    const own = listing.tab === 'own', list = own ? history : imported;
    const match = (FILTERS[listing.tab].find(f => f[0] === listing.filter) || FILTERS[listing.tab][0])[2];
    const query = listing.query.trim().toLowerCase();
    const rows = list.filter(match).map(r => ({ r, e: own ? ownEntry(r) : importedEntry(r) }))
      .filter(({ r, e }) => !query || [e.title, e.line, ...(own ? [] : r.tags.map(t => t[1]))].join(' ').toLowerCase().includes(query));
    const games = document.getElementById('games');
    games.innerHTML = rows.length ? rows.map(({ r, e }) => `<button class="tile" data-go="open" data-id="${r.id}"><span class="res ${e.cls}">${e.mark}</span><span><b>${esc(e.title)}</b><span>${esc(e.line)}</span></span></button>`).join('')
      : `<p class="sub">${list.length ? 'Ничего не нашлось.' : own ? 'Пока пусто. Доиграй хотя бы одну партию.' : 'Пока пусто. Загрузи партии из файла .pgn.'}</p>`;
    games.querySelectorAll('[data-id]').forEach(b => b.onclick = () => openReplay(list.find(r => String(r.id) === b.dataset.id), own));
  }

  function openReplay(entry, own) {
    const full = info(entry.fen, entry.moves);
    if (full.error) { toast('Запись повреждена'); return; }
    // свою партию показываем с конца, чужую начинаем смотреть сначала
    replay = { record: entry, own, ply: own ? full.plies : 0, total: full.plies, flipped: own ? !entry.humanWhite : false };
    show('replay');
  }

  function confirmDelete() {
    const { record: r, own } = replay;
    openModal(`<h2>Удалить партию?</h2><p>Вернуть её не получится.</p><button class="primary" data-a="yes">Удалить</button><button class="flat" data-a="no">Отмена</button>`, {
      yes: () => {
        if (own) { history = history.filter(x => x.id !== r.id); saveHistory(); }
        else { imported = imported.filter(x => x.id !== r.id); saveImported(); }
        show('history');
        toast('Партия удалена');
      },
      no: () => {}
    });
  }

  function replayPgn() {
    const { record: r, own, total } = replay, moves = r.moves.slice(0, total);
    if (own) { pgnModal({ ...r, moves }); return; }
    const day = (pgnDate(Store.tagOf(r, 'Date')) || 'game').replace(/\./g, '-');
    showPgn({ text: window.Android.pgnExport(r.fen || '', moves.join(' '), r.tags.map(t => `${t[0]}\t${t[1]}`).join('\n')), name: `chessware-import-${day}.pgn` });
  }

  /** Номера ходов и записи: партия из своей позиции может начинаться с хода чёрных. */
  function moveList(r, total) {
    const sans = (window.Android.sans ? window.Android.sans(r.fen || '', r.moves.slice(0, total).join(' ')) : r.moves.join(' ')).split(' ').filter(Boolean);
    const first = Number((r.fen || '').split(' ')[5]) || 1, shift = startWhite(r) ? 0 : 1;
    return sans.map((san, i) => {
      const k = i + shift;
      const number = k % 2 === 0 || i === 0 ? `<i>${first + Math.floor(k / 2)}${k % 2 === 0 ? '.' : '…'}</i>` : '';
      return `${number}<button data-ply="${i + 1}">${esc(san)}</button>`;
    }).join('');
  }

  function renderReplay() {
    const { record: r, own, total } = replay;
    const broken = total < r.moves.length ? ' · запись повреждена, показано начало' : '';
    const title = !own ? `${playerOf(r, 'White')} — ${playerOf(r, 'Black')} · ${PGN_MARK[r.result]}`
      : `${local(r) ? `Вдвоём · ${titleOf(r)}` : `${resultTitle(r.result)} · ${r.elo} Elo`} · ${r.time}`;
    screen.innerHTML = `<div class="game replay">
      <div class="bar"><button class="back" data-go="history" aria-label="Назад">${icon('back')}</button><span class="brand">${esc(title)}</span>
        <span class="tools"><button class="pgn" data-go="pgn">PGN</button><button data-go="delete" aria-label="Удалить партию">${icon('trash')}</button><button data-go="flip" aria-label="Перевернуть">${icon('flip')}</button></span></div>
      <div class="middle"><div class="board" id="board"></div><div class="status" id="status"></div><div class="moves" id="moves">${moveList(r, total)}</div></div>
      <div class="nav">
        <button data-go="first">${icon('first')}В начало</button><button data-go="prev">${icon('prev')}Назад</button>
        <button data-go="next">${icon('next')}Вперёд</button><button data-go="last">${icon('last')}В конец</button>
      </div></div>`;
    const list = document.getElementById('moves');
    const step = (ply, animate) => {
      replay.ply = Math.max(0, Math.min(total, ply));
      const moves = r.moves.slice(0, replay.ply);
      const at = info(r.fen, moves);
      drawBoard(document.getElementById('board'), at.board, replay.flipped, moves[moves.length - 1], animate,
        { selected: -1, targets: [], check: at.check });
      document.getElementById('status').textContent = `Полуход ${replay.ply} из ${total}${broken}`;
      list.querySelectorAll('button').forEach(b => b.classList.toggle('on', Number(b.dataset.ply) === replay.ply));
      const current = list.querySelector('button.on');
      list.scrollTop = current ? current.offsetTop - list.clientHeight / 2 + current.offsetHeight / 2 : 0;
      if (!animate) return;
      const count = board => board.replace(/\./g, '').length;
      const capture = count(at.board) < count(info(r.fen, moves.slice(0, -1)).board);
      sound(at.status === 'checkmate' ? 'Checkmate' : at.check >= 0 ? 'Check' : capture ? 'Capture' : 'Move');
    };
    list.onclick = e => { const b = e.target.closest('[data-ply]'); if (b) step(Number(b.dataset.ply)); };
    bind({ history: () => show('history'), pgn: replayPgn, delete: confirmDelete,
      flip: () => { replay.flipped = !replay.flipped; step(replay.ply); },
      first: () => step(0), prev: () => step(replay.ply - 1), next: () => { if (replay.ply < total) step(replay.ply + 1, true); },
      last: () => step(total) });
    step(replay.ply);
  }

  // ---------- импорт PGN ----------

  /** Java разобрала файл. Сначала показываем, что изменится; без согласия ничего не пишется. */
  function receiveImport() {
    const text = window.Android.takeImport ? window.Android.takeImport() : '';
    if (!text) return;
    let data;
    try { data = JSON.parse(text); } catch (e) { data = { error: 'Не удалось прочитать файл' }; }
    if (data.error || !Array.isArray(data.games)) { toast(data.error || 'Не удалось прочитать файл'); return; }
    const own = history.map(r => { const h = headersOf(r); return Store.gameKey(r.fen, r.moves, h.white, h.black, h.day, h.result); });
    const plan = Store.planImport(data.games, imported, own, Date.now());
    if (!data.games.length && !data.failed) { toast('В файле нет партий'); return; }
    const lines = [`<p>Новых партий: <b>${plan.add.length}</b></p>`,
      plan.duplicates ? `<p>Уже есть: ${plan.duplicates}</p>` : '',
      plan.left ? `<p>Не поместятся (лимит ${Store.MAX_IMPORTED}): ${plan.left}</p>` : '',
      plan.drop ? `<p class="err">Будут удалены самые старые импортированные: ${plan.drop}</p>` : '',
      data.failed ? `<p>Не удалось прочитать: ${Number(data.failed)}</p><ul class="fine">${(data.errors || []).slice(0, 4).map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''];
    openModal(`<h2>Импорт PGN</h2>${lines.join('')}${plan.add.length ? '<button class="primary" data-a="import">Добавить</button>' : ''}<button class="flat" data-a="cancel">${plan.add.length ? 'Отмена' : 'Закрыть'}</button>`, {
      import: () => {
        imported = Store.addImported(imported, plan.add);
        saveImported();
        Object.assign(listing, { tab: 'imported', filter: 'all', query: '' });
        show('history');
      },
      cancel: () => {}
    });
  }

  // ---------- связь с Java ----------

  window.App = {
    onBotMove(id, uci) {
      if (id !== request || !game || game.result) return;
      clearTimeout(watchdog);
      tick();
      if (game.result) return;   // флаг упал раньше, чем пришёл ход
      if (!state.legal.includes(uci)) { botFailed(id, `невозможный ход ${String(uci).slice(0, 8)}`); return; }
      thinking = false;
      play(uci);
    },
    onBotError(id, message) { botFailed(id, message); },
    onPgnImported: receiveImport,
    onSaved(ok) { toast(ok ? 'Файл сохранён' : 'Не удалось сохранить файл'); },
    pause() {
      tick();
      paused = true;
      cancelBot();
      save();
    },
    resume() {
      paused = false;
      lastTick = performance.now();
      if (view === 'game') { updateGame(); maybeBot(); }
    },
    back() {
      if (!modal.hidden) { closeModal(); return true; }
      if (view === 'home') return false;
      if (view === 'editor') editorDraft = editor;
      show(view === 'replay' ? 'history' : view === 'editor' ? 'setup' : 'home');
      return true;
    }
  };

  /** Проверяет сохранённую партию: испорченное отрезается, копия остаётся в game.bak. */
  function restore() {
    if (history.length) saveHistory();   // закрепляем номера партий из старых версий
    if (!game) return;
    state = info(game.fen, game.moves);
    if (state.error) { store.backup('game'); game = null; return; }
    if (state.plies < game.moves.length) {
      store.backup('game');
      game.moves.length = state.plies;
    }
    if (!game.number) {
      const saved = history.find(r => r.id === game.id);
      game.number = saved ? saved.number : store.nextNumber(history, null);
    }
    // приложение могли убить между последним ходом и записью итога
    if (!game.result && state.status !== 'playing') {
      finish(state.status === 'checkmate' ? mateResult() : 'draw', state.status);
    }
    save();
  }

  applyBoard();
  restore();
  show('home');
  receiveImport();   // файл могли дочитать, пока страница пересоздавалась
})();
