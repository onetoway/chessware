'use strict';
/** Правила контроля времени без привязки к экрану: их же гоняют тесты в Node. */
(function (root) {
  const PRESETS = [['Без времени', 0, 0], ['3 + 0', 180, 0], ['5 + 0', 300, 0], ['10 + 0', 600, 0],
    ['15 + 10', 900, 10], ['30 + 0', 1800, 0]];
  const LIMITS = { minutes: [1, 180], increment: [0, 180] };

  function clamp(value, [low, high], fallback) {
    const n = Math.round(Number(value));
    if (value === '' || value === null || !Number.isFinite(n)) return fallback;
    return Math.min(high, Math.max(low, n));
  }

  /** Свой контроль: минуты на партию и добавка в секундах. */
  function custom(minutes, increment) {
    const m = clamp(minutes, LIMITS.minutes, 5), inc = clamp(increment, LIMITS.increment, 0);
    return { minutes: m, base: m * 60, inc };
  }

  const create = base => ({ w: base * 1000, b: base * 1000 });

  /** Чей ход номер ply (с нуля), если партию начинают белые или чёрные. */
  const mover = (startWhite, ply) => (ply % 2 === 0) === startWhite ? 'w' : 'b';

  /** Списывает время; true, если флаг упал. */
  function spend(clock, side, ms) {
    clock[side] = Math.max(0, clock[side] - Math.max(0, ms));
    return clock[side] === 0;
  }

  function addIncrement(clock, side, inc) { clock[side] += inc * 1000; }

  /** Отмена хода забирает его добавку, но не роняет флаг. */
  function takeBack(clock, side, inc) {
    clock[side] = Math.max(Math.min(clock[side], 1000), clock[side] - inc * 1000);
  }

  /** Флаг по FIDE: ничья, если соперник не может дать мат никакой последовательностью ходов. */
  function flagResult(flagged, human, canMate) {
    const winner = flagged === 'w' ? 'b' : 'w';
    if (!canMate[winner]) return { result: 'draw', reason: 'time_material' };
    return { result: flagged === human ? 'loss' : 'win', reason: 'time' };
  }

  function format(ms) {
    const left = Math.max(0, ms);
    if (left < 20000) return `0:${(left / 1000).toFixed(1).padStart(4, '0')}`;
    const s = Math.ceil(left / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  const label = (base, inc) => base ? `${+(base / 60).toFixed(1)} + ${inc}` : 'без времени';

  /** Длительность партии; null у партий, начатых до появления счётчика. */
  function duration(ms) {
    if (ms === null || ms === undefined) return '—';
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    const tail = `${String(s % 60).padStart(2, '0')}`;
    return h ? `${h}:${String(m).padStart(2, '0')}:${tail}` : `${m}:${tail}`;
  }

  const Clock = { PRESETS, LIMITS, clamp, custom, create, mover, spend, addIncrement, takeBack, flagResult, format, label, duration };
  if (typeof module !== 'undefined') module.exports = Clock;
  else root.Clock = Clock;
})(this);
