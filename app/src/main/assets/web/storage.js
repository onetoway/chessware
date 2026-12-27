'use strict';
/**
 * Сохранения: настройки, текущая партия и история. Всё прочитанное проверяется,
 * а перед тем как выбросить что-то испорченное, сырая строка уходит в ключ с .bak.
 * Формат Build 7 читается как есть, новые поля необязательны.
 */
(function (root) {
  const Look = typeof module !== 'undefined' ? require('./look.js') : root.Look;
  const MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
  const RESULTS = ['win', 'loss', 'draw'];
  const REASONS = ['checkmate', 'resign', 'time', 'time_material', 'stalemate', 'repetition', 'fifty_moves', 'material', 'abandoned'];
  const STYLES = ['balanced', 'aggressive', 'solid', 'experimental'];
  const MAX_HISTORY = 100;
  const MAX_IMPORTED = 100;   // свой лимит: импорт не вытесняет сыгранные партии
  const PGN_RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];

  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const num = (v, fallback) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
  const validMoves = v => Array.isArray(v) && v.every(m => typeof m === 'string' && MOVE.test(m));
  const fenOf = v => typeof v === 'string' && /^[1-8pnbrqkPNBRQK/]+ [wb] [-KQkq]+ [-a-h36]+( \d+){0,2}$/.test(v) ? v : '';

  /** Общая часть текущей партии и записи истории; null, если спасать нечего. */
  function common(raw) {
    if (!isObject(raw) || !validMoves(raw.moves) || typeof raw.humanWhite !== 'boolean') return null;
    if (num(raw.id, null) === null) return null;
    return {
      id: raw.id,
      number: num(raw.number, 0),
      moves: raw.moves.slice(),
      fen: fenOf(raw.fen),
      humanWhite: raw.humanWhite,
      mode: raw.mode === 'local' ? 'local' : 'maia',     // в Build 8 был только Maia
      style: STYLES.includes(raw.style) ? raw.style : 'balanced',
      elo: Math.min(2600, Math.max(600, num(raw.elo, 1500))),
      duration: num(raw.duration, null)
    };
  }

  function sanitizeGame(raw) {
    const game = common(raw);
    // партия из своей позиции без самой позиции превратилась бы в другую партию
    if (!game || (raw.fen && !game.fen)) return null;
    game.base = num(raw.base, 0);
    game.inc = num(raw.inc, 0);
    const clock = isObject(raw.clock) ? raw.clock : {};
    game.clock = { w: num(clock.w, game.base * 1000), b: num(clock.b, game.base * 1000) };
    game.handoff = raw.handoff === true && game.mode === 'local';
    game.flipped = typeof raw.flipped === 'boolean' ? raw.flipped : !game.humanWhite;
    game.result = RESULTS.includes(raw.result) ? raw.result : null;
    game.reason = game.result && REASONS.includes(raw.reason) ? raw.reason : null;
    if (game.result && !game.reason) game.reason = 'resign';
    return game;
  }

  function sanitizeRecord(raw) {
    const record = common(raw);
    if (!record || (raw.fen && !record.fen) || !REASONS.includes(raw.reason)) return null;
    if (!(RESULTS.includes(raw.result) || raw.result === null && raw.reason === 'abandoned')) return null;
    record.result = raw.result;
    record.reason = raw.reason;
    record.time = typeof raw.time === 'string' && /^(\d+(\.\d)? \+ \d+|без времени)$/.test(raw.time) ? raw.time : 'без времени';
    const timed = /^([\d.]+) \+ (\d+)$/.exec(record.time);
    record.base = num(raw.base, timed ? Math.round(Number(timed[1]) * 60) : 0);
    record.inc = num(raw.inc, timed ? Number(timed[2]) : 0);
    return record;
  }

  /** Партия из PGN: ходы, начальная позиция и заголовки файла как есть. */
  function sanitizeImported(raw) {
    if (!isObject(raw) || num(raw.id, null) === null || !validMoves(raw.moves) || !raw.moves.length) return null;
    if (!PGN_RESULTS.includes(raw.result) || (raw.fen && !fenOf(raw.fen))) return null;
    if (!Array.isArray(raw.tags) || !raw.tags.every(t => Array.isArray(t) && t.length === 2 && typeof t[0] === 'string' && typeof t[1] === 'string')) return null;
    return { id: raw.id, moves: raw.moves.slice(), fen: fenOf(raw.fen), result: raw.result, tags: raw.tags.map(t => [t[0], t[1]]) };
  }

  const tagOf = (record, name) => (record.tags.find(t => t[0] === name) || [name, ''])[1];

  /** По чему партия считается той же самой: позиция, ходы, игроки, дата и результат. */
  function gameKey(fen, moves, white, black, date, result) {
    return [String(fen || '').split(' ').slice(0, 4).join(' '), [].concat(moves).join(' '), white, black, date, result].join('|');
  }
  const keyOf = r => gameKey(r.fen, r.moves, tagOf(r, 'White'), tagOf(r, 'Black'), tagOf(r, 'Date'), r.result);

  /**
   * Что сделает импорт, до того как что-то менять: новые партии, сколько повторов, сколько не поместилось (left)
   * и сколько самых старых импортированных будет удалено (drop). own: ключи своих сыгранных партий.
   */
  function planImport(parsed, imported, own, now) {
    const seen = new Set([...own, ...imported.map(keyOf)]);
    const add = [];
    let duplicates = 0, left = 0;
    for (const g of parsed) {
      const record = sanitizeImported({ id: now + add.length, moves: String(g.moves).split(' ').filter(Boolean), fen: g.fen, result: g.result, tags: g.tags });
      if (!record) continue;
      const key = keyOf(record);
      if (seen.has(key)) { duplicates++; continue; }
      seen.add(key);
      if (add.length < MAX_IMPORTED) add.push(record); else left++;
    }
    return { add, duplicates, left, drop: Math.max(0, imported.length + add.length - MAX_IMPORTED) };
  }

  const addImported = (imported, add) => [...add, ...imported].slice(0, MAX_IMPORTED);

  function sanitizePrefs(raw) {
    const p = isObject(raw) ? raw : {};
    const custom = isObject(p.custom) ? p.custom : {};
    return {
      side: ['w', 'b', 'r'].includes(p.side) ? p.side : 'w',
      elo: Math.min(2600, Math.max(600, num(p.elo, 1500))),
      time: p.time === 'custom' || Number.isInteger(p.time) && p.time >= 0 && p.time <= 5 ? p.time : 2,
      sound: p.sound !== false,
      mode: p.mode === 'local' ? 'local' : 'maia',
      style: STYLES.includes(p.style) ? p.style : 'balanced',
      handoff: p.handoff === true,
      // Build 12: вид фигур и доски; нет поля или чужое значение - как в Build 11
      pieces: Look.validPieces(p.pieces) ? p.pieces : Look.DEFAULT_PIECES,
      board: Look.validBoard(p.board) ? p.board : Look.DEFAULT_BOARD,
      custom: { minutes: num(custom.minutes, 2), inc: num(custom.inc, 1) }
    };
  }

  function open(storage) {
    const raw = key => { try { return storage.getItem(key); } catch (e) { return null; } };
    const parse = text => { try { return JSON.parse(text); } catch (e) { return undefined; } };
    const write = (key, text) => { try { return storage.setItem(key, text) !== false; } catch (e) { return false; } };
    const save = (key, value) => write(key, JSON.stringify(value));
    const backup = key => { const text = raw(key); if (text !== null) write(`${key}.bak`, text); };

    const prefs = () => sanitizePrefs(parse(raw('prefs')));

    function game() {
      const text = raw('game');
      if (text === null) return null;
      const value = parse(text);
      if (value === null) return null;
      const clean = sanitizeGame(value);
      if (!clean) backup('game');
      return clean;
    }

    function history() {
      const text = raw('history');
      if (text === null) return [];
      const value = parse(text);
      if (!Array.isArray(value)) { backup('history'); return []; }
      const clean = value.map(sanitizeRecord).filter(Boolean);
      if (clean.length !== value.length) backup('history');
      // у партий из Build 7 номеров нет: даём по старшинству
      let next = Math.max(0, ...clean.map(r => r.number)) + 1;
      clean.filter(r => !r.number).sort((a, b) => a.id - b.id).forEach(r => { r.number = next++; });
      return clean;
    }

    function imported() {
      const text = raw('imported');
      if (text === null) return [];
      const value = parse(text);
      if (!Array.isArray(value)) { backup('imported'); return []; }
      const clean = value.map(sanitizeImported).filter(Boolean);
      if (clean.length !== value.length) backup('imported');
      return clean;
    }

    /** Номер для новой партии: счётчик не повторяется, даже если историю обрезали. */
    function nextNumber(list, current) {
      const known = Math.max(0, num(parse(raw('counter')), 0), current ? current.number : 0, ...list.map(r => r.number));
      save('counter', known + 1);
      return known + 1;
    }

    return { prefs, game, history, imported, nextNumber, save, backup };
  }

  /** Добавляет или заменяет запись партии в начале истории, не длиннее MAX_HISTORY. */
  function upsert(list, record) {
    return [record, ...list.filter(r => r.id !== record.id)].slice(0, MAX_HISTORY);
  }

  const MIRRORED = ['game', 'prefs', 'history', 'imported', 'counter', 'game.bak', 'prefs.bak', 'history.bak', 'imported.bak'];
  const jsonOk = text => { try { JSON.parse(text); return true; } catch (e) { return false; } };

  /**
   * Хранилище в двух местах: localStorage (как раньше) и файлы на стороне Android.
   * Chromium сбрасывает localStorage на диск с задержкой, и убитый процесс теряет последние секунды партии; файл пишется сразу.
   * Формат записей в localStorage не меняется, рядом ложится только метка времени «ts:<ключ>».
   * При открытии побеждает более свежее: файл, если он новее метки или localStorage пуст или испорчен.
   * Если Android-части нет (браузер, старый мост), всё работает как раньше.
   */
  function durable(storage, android, now) {
    const bridge = () => { try { const a = android(); return a && typeof a.saveState === 'function' && typeof a.loadState === 'function' ? a : null; } catch (e) { return null; } };
    const clock = now || Date.now;
    const read = key => { try { return storage.getItem(key); } catch (e) { return null; } };
    const stamp = key => { const n = Number(read('ts:' + key)); return Number.isFinite(n) && n > 0 ? n : 0; };

    function load(key) {
      try {
        const text = String(bridge().loadState(key) || '');
        const eol = text.indexOf('\n');
        const time = Number(text.slice(0, eol));
        return eol > 0 && Number.isFinite(time) && time > 0 ? { time, value: text.slice(eol + 1) } : null;
      } catch (e) { return null; }
    }

    function reconcile() {
      if (!bridge()) return;
      for (const key of MIRRORED) {
        const local = read(key), file = load(key), ts = stamp(key);
        if (file && file.value !== local) {
          // битый файл не вытесняет целое значение, как бы свеж он ни был; в .bak лежит сырой текст, его не проверяем
          const usable = key.endsWith('.bak') || jsonOk(file.value);
          const newer = local === null || usable && (file.time > ts || !key.endsWith('.bak') && !jsonOk(local));
          if (newer) {
            try { storage.setItem(key, file.value); storage.setItem('ts:' + key, String(file.time)); } catch (e) { /* файл останется главным */ }
            continue;
          }
        }
        if (local !== null && (!file || file.value !== local)) {
          try { bridge().saveState(key, local, String(ts || clock())); } catch (e) { /* запишется со следующим сохранением */ }
        }
      }
    }
    reconcile();

    return {
      getItem: key => storage.getItem(key),
      /** false: значение принято только localStorage, файл не записался (чаще всего нет места). */
      setItem(key, value) {
        // метка не убывает, даже если часы телефона перевели назад
        const time = Math.max(clock(), stamp(key) + 1);
        let failure = null;
        try { storage.setItem(key, value); storage.setItem('ts:' + key, String(time)); } catch (e) { failure = e; }
        let saved = false;
        const mirrored = MIRRORED.includes(key) && !!bridge();
        if (mirrored) { try { saved = bridge().saveState(key, String(value), String(time)) === true; } catch (e) { saved = false; } }
        if (failure && !saved) throw failure;
        return saved || !mirrored;
      }
    };
  }

  const Store = { open, upsert, durable, planImport, addImported, gameKey, tagOf, MAX_IMPORTED, MIRRORED, sanitizeGame, sanitizeRecord, sanitizePrefs, STYLES, MAX_HISTORY };
  if (typeof module !== 'undefined') module.exports = Store;
  else root.Store = Store;
})(this);
