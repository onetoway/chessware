"""Сверка наших правил, SAN, PGN и разбора FEN с python-chess.

    java -cp out com.khaos.maiachess.DiffGen 1 300 | python3 tools/diff_check.py
Нужен пакет python-chess (в CI ставится через pip).
"""
import io
import json
import sys

import chess
import chess.pgn

bad = []
stats = {'games': 0, 'positions': 0, 'moves': 0, 'fens_ok': 0, 'fens_rejected': 0, 'stricter': 0}


def fail(where, what):
    if len(bad) < 40:
        print(f'FAIL {where}: {what}')
    bad.append(where)


def expected_status(board):
    if board.is_checkmate():
        return 'CHECKMATE'
    if board.is_stalemate():
        return 'STALEMATE'
    if board.is_insufficient_material():
        return 'MATERIAL'
    if board.halfmove_clock >= 100:
        return 'FIFTY_MOVES'
    if board.is_repetition(3):
        return 'REPETITION'
    return 'PLAYING'


def check_game(n, g):
    stats['games'] += 1
    where = f'партия {n} ({g["fen"] or "старт"})'
    board = chess.Board(g['fen']) if g['fen'] else chess.Board()
    if not board.is_valid():
        fail(where, f'наш FEN python-chess считает неверным: {board.status()!r}')
        return
    for ply, pos in enumerate(g['positions']):
        stats['positions'] += 1
        here = f'{where}, полуход {ply}'
        ours = pos['fen'].split()
        theirs = board.fen().split()
        if ours[:3] != theirs[:3] or ours[4] != theirs[4]:
            fail(here, f'позиция {pos["fen"]} против {board.fen()}')
            return
        legal = sorted(m.uci() for m in board.legal_moves)
        if legal != pos['legal'] and pos['status'] == 'PLAYING':
            fail(here, f'ходы различаются: {set(legal) ^ set(pos["legal"])}')
            return
        if pos['white'] != (not board.has_insufficient_material(chess.WHITE)) or \
                pos['black'] != (not board.has_insufficient_material(chess.BLACK)):
            fail(here, f'может ли мат: наши {pos["white"], pos["black"]}, python-chess '
                       f'{not board.has_insufficient_material(chess.WHITE), not board.has_insufficient_material(chess.BLACK)}, {board.fen()}')
            return
        if pos['status'] != expected_status(board):
            fail(here, f'статус {pos["status"]} против {expected_status(board)}, {board.fen()}')
            return
        if ply < len(g['moves']):
            stats['moves'] += 1
            move = chess.Move.from_uci(g['moves'][ply])
            if move not in board.legal_moves:
                fail(here, f'ход {g["moves"][ply]} невозможен по python-chess')
                return
            if board.san(move) != g['san'][ply]:
                fail(here, f'SAN {g["san"][ply]} против {board.san(move)}')
                return
            board.push(move)

    text = g['pgn']
    if text.startswith('ERROR'):
        fail(where, f'PGN не собрался: {text}')
        return
    parsed = chess.pgn.read_game(io.StringIO(text))
    if parsed is None or parsed.errors:
        fail(where, f'PGN не разобрался: {parsed and parsed.errors}')
        return
    if [m.uci() for m in parsed.mainline_moves()] != g['moves']:
        fail(where, 'ходы в PGN не совпали')
    if g['fen'] and (parsed.headers.get('FEN') != g['fen'] or parsed.headers.get('SetUp') != '1'):
        fail(where, 'у PGN из своей позиции нет SetUp/FEN')
    if parsed.headers.get('Round') != str(n + 1) or parsed.headers.get('Date') != '2026.12.18':
        fail(where, f'заголовки PGN: {dict(parsed.headers)}')
    if max((len(line) for line in text.split('\n')), default=0) > 255:
        fail(where, 'слишком длинная строка PGN')
    # PGN перечитывается ещё раз и записывается обратно самим python-chess: ходы те же
    again = chess.pgn.read_game(io.StringIO(str(parsed)))
    if [m.uci() for m in again.mainline_moves()] != g['moves']:
        fail(where, 'после перезаписи python-chess ходы изменились')


def check_fen(f):
    try:
        theirs = chess.Board(f['fen']).is_valid()
    except ValueError:
        theirs = False
    if f['ok']:
        stats['fens_ok'] += 1
        if not theirs:
            fail(f'FEN {f["fen"]!r}', 'принят нами, но python-chess считает его неверным')
    else:
        stats['fens_rejected'] += 1
        if theirs:
            stats['stricter'] += 1   # мы строже: например, позиция уже закончена или поля счётчиков


for n, line in enumerate(sys.stdin):
    item = json.loads(line)
    if item['kind'] == 'game':
        check_game(n, item)
    else:
        check_fen(item)

print(stats)
print('расхождений:', len(bad))
sys.exit(1 if bad or not stats['games'] else 0)
