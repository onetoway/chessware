'use strict';
/**
 * Внешний вид: каталог наборов фигур и досок. Доски нарисованы цветом и градиентом (файлов нет),
 * фигуры лежат в pieces/<id>/ (набор classic - в корне pieces/, как в Build 11).
 * Здесь только данные и чистые функции, поэтому файл работает и в браузере, и в Node (тесты).
 */
(function (root) {
  const DEFAULT_PIECES = 'classic';
  const DEFAULT_BOARD = 'grey';
  const TYPES = ['K', 'Q', 'R', 'B', 'N', 'P'];

  // license - ключ в Look.LICENSES; text - что показывать в разделе «Лицензии»
  const PIECE_SETS = [
    { id: 'classic', name: 'Базовые', author: 'проект Chessware (набор из Build 11)', license: 'AGPL-3.0', source: 'Собственная работа проекта', dir: 'pieces' },
    { id: 'cburnett', name: 'Cburnett', author: 'Colin M. L. Burnett', license: 'GPL-2.0+', source: 'https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces (набор «cburnett» из Lichess)', dir: 'pieces/cburnett' },
    { id: 'merida', name: 'Merida', author: 'Armando Hernandez Marroquin', license: 'GPL-2.0+', source: 'https://github.com/lichess-org/lila/tree/master/public/piece/merida', dir: 'pieces/merida' },
    { id: 'mpchess', name: 'Mpchess', author: 'Maxime Chupin', license: 'GPL-3.0+', source: 'https://github.com/chupinmaxime/mpchess-pieces', dir: 'pieces/mpchess' },
    { id: 'rhosgfx', name: 'Rhos', author: 'RhosGFX', license: 'CC0-1.0', source: 'https://rhosgfx.itch.io/vector-chess-pieces', dir: 'pieces/rhosgfx' },
    { id: 'chessnut', name: 'Chessnut', author: 'Alexis Luengas', license: 'Apache-2.0', source: 'https://github.com/LexLuengas/chessnut-pieces', dir: 'pieces/chessnut' },
    { id: 'celtic', name: 'Celtic', author: 'Maurizio Monge', license: 'MIT', source: 'https://github.com/maurimo/chess-art', dir: 'pieces/celtic' },
    { id: 'spatial', name: 'Spatial', author: 'Maurizio Monge', license: 'MIT', source: 'https://github.com/maurimo/chess-art', dir: 'pieces/spatial' }
  ];

  // d - тёмная клетка, l - светлая, hd/hl - подсветка хода, cd/cl - цвет подписей на тёмной/светлой, tex - необязательный градиент поверх цвета
  const BOARDS = [
    { id: 'classic', name: 'Классика', d: '#b58863', l: '#f0d9b5', hd: '#aaa23a', hl: '#cdd26a', cd: '#f0d9b5', cl: '#b58863' },
    { id: 'wood', name: 'Дерево', d: '#a06a3a', l: '#dfb77c', hd: '#a39a3c', hl: '#cfc36e', cd: '#e9cfa0', cl: '#8a5a2f',
      tex: 'repeating-linear-gradient(92deg,#0000 0 7px,#0000000f 7px 8px,#0000 8px 15px,#ffffff0d 15px 16px),linear-gradient(105deg,#ffffff10,#0000 45%,#00000012)' },
    { id: 'green', name: 'Зелёная', d: '#769656', l: '#eeeed2', hd: '#b9ca43', hl: '#f5f682', cd: '#eeeed2', cl: '#769656' },
    { id: 'blue', name: 'Синяя', d: '#8ca2ad', l: '#dee3e6', hd: '#6f9ec6', hl: '#a9c9e3', cd: '#dee3e6', cl: '#6b8290' },
    { id: 'grey', name: 'Серая', d: '#6b6b6b', l: '#9e9e9e', hd: '#647788', hl: '#8395a6', cd: '#c6c6c6', cl: '#454545' },
    { id: 'dark', name: 'Тёмная', d: '#515a6b', l: '#8591a5', hd: '#4a769c', hl: '#7ea2c4', cd: '#c9d0dc', cl: '#3d4657' }
  ];

  const byId = (list, id) => list.find(x => x.id === id);
  const pieceSet = id => byId(PIECE_SETS, id) || byId(PIECE_SETS, DEFAULT_PIECES);
  const board = id => byId(BOARDS, id) || byId(BOARDS, DEFAULT_BOARD);
  const validPieces = id => typeof id === 'string' && !!byId(PIECE_SETS, id);
  const validBoard = id => typeof id === 'string' && !!byId(BOARDS, id);

  /** Путь к файлу фигуры; c - символ из FEN ('K', 'p' ...). Неизвестный набор даёт базовый. */
  function pieceUrl(setId, c) {
    return `${pieceSet(setId).dir}/${c === c.toUpperCase() ? 'w' : 'b'}${c.toUpperCase()}.svg`;
  }

  /** CSS-переменные доски как объект {имя: значение}. */
  function boardVars(id) {
    const b = board(id);
    return { '--sq-d': b.d, '--sq-l': b.l, '--sq-hd': b.hd, '--sq-hl': b.hl, '--sq-cd': b.cd, '--sq-cl': b.cl, '--sq-tex': b.tex || 'none' };
  }

  /** FEN (только расстановка) в строку из 64 символов: индекс = 8 * (горизонталь - 1) + вертикаль, '.' - пусто. */
  function fenBoard(fen) {
    const rows = String(fen).split(' ')[0].split('/');
    const out = new Array(64).fill('.');
    rows.forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (/[1-8]/.test(ch)) f += +ch;
        else out[8 * (7 - i) + f++] = ch;
      }
    });
    return out.join('');
  }

  // Позиция для просмотра: все шесть видов фигур обоих цветов, последний ход чёрных f8b4
  const PREVIEW_FEN = 'rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 3 4';
  const PREVIEW_MOVE = 'f8b4';

  const Look = { DEFAULT_PIECES, DEFAULT_BOARD, TYPES, PIECE_SETS, BOARDS, pieceSet, board, validPieces, validBoard, pieceUrl, boardVars, fenBoard, PREVIEW_FEN, PREVIEW_MOVE };
  if (typeof module !== 'undefined') module.exports = Look;
  else root.Look = Look;
})(this);
