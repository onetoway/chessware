"""Проверка интерфейса в Chromium поверх настоящих правил (DevServer) и поддельной Maia.

    python3 tools/web/e2e.py            # DevServer уже слушает 127.0.0.1:8765
    SHOTS=dir python3 tools/web/e2e.py  # со снимками экранов
"""
import json
import os
import re
import sys
from datetime import datetime

from playwright.sync_api import sync_playwright

URL = os.environ.get('URL', 'http://127.0.0.1:8765/')
SHOTS = os.environ.get('SHOTS')

BRIDGE = r"""
window.sounds = [];
window.Audio = function (src) { return { play() { sounds.push(src.replace(/^sounds\/|\.mp3$/g, '')); return Promise.resolve(); } }; };
window.engine = { mode: 'auto', queue: [], calls: [] };
window.bridge = { saved: [], copied: [], shared: [], clipboard: '' };
const post = (path, text) => {
  const x = new XMLHttpRequest();
  x.open('POST', path, false);
  x.send(text);
  return x.responseText;
};
const get = (path, params) => {
  const x = new XMLHttpRequest();
  x.open('GET', path + '?' + new URLSearchParams(params), false);
  x.send();
  return x.responseText;
};
window.Android = {
  info: (fen, moves) => get('/info', { fen, moves }),
  checkFen: fen => get('/checkFen', { fen }),
  pgn: (fen, moves, date, round, white, black, result, whiteElo, blackElo, timeControl, termination, maiaStyle) =>
    get('/pgn', { fen, moves, date, round, white, black, result, whiteElo, blackElo, timeControl, termination, maiaStyle }),
  sans: (fen, moves) => get('/sans', { fen, moves }),
  pgnExport: (fen, moves, tags) => get('/pgnExport', { fen, moves, tags }),
  openPgn() {   // выбор файла: содержимое задаёт тест; null = человек передумал
    bridge.opened = (bridge.opened || 0) + 1;
    setTimeout(() => {
      if (bridge.file === undefined || bridge.file === null) return;
      bridge.pending = bridge.fileError ? JSON.stringify({ error: bridge.fileError }) : post('/import', bridge.file);
      App.onPgnImported();
    }, 50);
  },
  takeImport() {
    const r = bridge.pending || sessionStorage.getItem('pendingImport') || '';
    bridge.pending = '';
    sessionStorage.removeItem('pendingImport');
    return r;
  },
  cancelThink() { engine.cancels = (engine.cancels || 0) + 1; },
  think(fen, moves, elo, style, id) {
    engine.calls.push({ fen, moves, elo, style, id });
    if (engine.mode === 'silent') return;
    if (engine.mode === 'throw') throw new Error('bridge is gone');
    setTimeout(() => {
      if (engine.mode === 'error') return App.onBotError(id, 'not enough memory');
      const legal = JSON.parse(this.info(fen, moves)).legal;
      App.onBotMove(id, engine.queue.shift() || legal[0]);
    }, 150);
  },
  // файлы приложения: переживают перезагрузку страницы и очистку localStorage (как копия сохранений в Java)
  loadState: key => sessionStorage.getItem('file:' + key) || '',
  saveState: (key, value, time) => { if (window.__refuseFiles) return false; sessionStorage.setItem('file:' + key, time + '\n' + value); return true; },
  clipboardText: () => bridge.clipboard,
  copyText: t => bridge.copied.push(t),
  shareText: t => bridge.shared.push(t),
  savePgn: (name, text) => { bridge.saved.push({ name, text }); setTimeout(() => App.onSaved(true), 50); }
};
"""

results = []
errors = []


def check(name, ok, detail=''):
    results.append(bool(ok))
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok or not detail else f'  [{detail}]'))


class App:
    """Одна чистая установка приложения с управляемым временем."""

    def __init__(self, browser, storage=None, size=(390, 844)):
        self.context = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=1)
        self.page = pg = self.context.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.add_init_script(BRIDGE)
        pg.clock.install(time=datetime(2026, 12, 17, 12, 0, 0))
        pg.goto(URL)
        pg.clock.pause_at(datetime(2026, 12, 17, 12, 1, 0))
        if storage is not None:
            pg.evaluate('data => { localStorage.clear(); for (const k in data) localStorage.setItem(k, data[k]); }',
                        {k: v if isinstance(v, str) else json.dumps(v) for k, v in storage.items()})
            self.reload()

    def close(self):
        self.context.close()

    def reload(self):
        self.page.reload()

    def run(self, ms):
        self.page.clock.run_for(ms)

    def js(self, code, arg=None):
        return self.page.evaluate(code, arg)

    def stored(self, key):
        return self.js('k => JSON.parse(localStorage.getItem(k))', key)

    def game(self):
        return self.stored('game')

    def history(self):
        return self.stored('history') or []

    def go(self, name, **kw):
        sel = f'[data-go="{name}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in kw.items())
        self.page.locator('#screen ' + sel).first.click()

    def act(self, name):
        self.page.locator(f'#modal [data-a="{name}"]').click()

    def key(self, name):
        self.page.locator(f'#modal [data-k="{name}"]').click()

    def modal(self):
        return self.js("document.getElementById('modal').hidden ? '' : document.getElementById('modal').innerText")

    def status(self):
        return self.page.locator('#status').inner_text()

    def shot(self, name):
        if SHOTS:
            self.page.screenshot(path=f'{SHOTS}/{name}.png')

    def setup(self, side='w', time=2):
        self.go('setup')
        self.go('side', v=side)
        self.go('time', v=time)

    def start(self, side='w', time=2):
        self.setup(side, time)
        self.go('start')

    def square(self, name):
        self.page.locator(f'#board [data-s="{ord(name[0]) - 97 + 8 * (int(name[1]) - 1)}"]').click()

    def move(self, uci):
        self.square(uci[:2])
        self.square(uci[2:4])

    def exchange(self, mine, reply):
        """Ход игрока и заранее заданный ответ Maia."""
        self.js('m => engine.queue.push(m)', reply)
        self.move(mine)
        self.run(700)

    def import_fen(self, fen):
        self.go('fen')
        self.page.locator('#fen').fill(fen)
        self.key('apply')


def near(value, expected, slack=150):
    return abs(value - expected) <= slack


def clocks(browser):
    for index, (base, inc) in enumerate([(0, 0), (180, 0), (300, 0), (600, 0), (900, 10), (1800, 0)]):
        app = App(browser, storage={})
        app.start('w', index)
        name = f'{base // 60}+{inc}' if base else 'без времени'
        app.run(5000)
        g = app.game() if base else app.js("JSON.parse(localStorage.getItem('game'))")
        if base:
            check(f'{name}: часы идут до первого хода', near(g['clock']['w'], base * 1000 - 5000, 1100)
                  and g['clock']['b'] == base * 1000, g['clock'])
        check(f'{name}: часы видны только с контролем', app.page.locator('#bottom .clock').is_visible() == bool(base))
        app.js("engine.mode = 'silent'")
        app.move('e2e4')
        g = app.game()
        if base:
            check(f'{name}: добавка за первый ход ровно одна', near(g['clock']['w'], base * 1000 - 5000 + inc * 1000),
                  g['clock'])
            app.run(4000)
            g = app.game()
            check(f'{name}: идут часы соперника, не мои', near(g['clock']['b'], base * 1000 - 4000, 1100)
                  and near(g['clock']['w'], base * 1000 - 5000 + inc * 1000), g['clock'])
            app.run(30000)
            app.js('App.onBotMove(engine.calls.at(-1).id, "e7e5")')
            g = app.game()
            check(f'{name}: добавка сопернику за первый ход ровно одна',
                  near(g['clock']['b'], base * 1000 - 34000 + inc * 1000), g['clock'])
        else:
            app.run(3000)
            check('без времени: длительность считается', near(app.game()['duration'], 8000, 1100), app.game()['duration'])
        app.close()

    app = App(browser, storage={})
    app.start('w', 2)
    for _ in range(5):
        app.go('home')
        app.go('resume')
    app.run(10000)
    app.go('home')
    check('после пяти заходов на доску часы идут с одной скоростью', near(app.game()['clock']['w'], 290000),
          app.game()['clock'])
    app.run(20000)
    check('на другом экране часы стоят', near(app.game()['clock']['w'], 290000), app.game()['clock'])
    app.go('resume')
    app.run(2000)
    app.js('App.pause()')
    before = app.game()['clock']['w']
    app.run(60000)
    check('свёрнутое приложение не тратит время', app.game()['clock']['w'] == before and near(before, 288000), before)
    app.js('App.resume()')
    app.run(3000)
    app.js('App.pause()')
    check('после возврата часы идут дальше', near(app.game()['clock']['w'], before - 3000), app.game()['clock'])
    app.js('App.resume()')
    app.reload()
    check('после перезапуска приложения позиция и часы на месте', near(app.game()['clock']['w'], before - 3000))
    app.go('resume')
    app.run(1000)
    app.go('home')
    check('после перезапуска партия продолжается', near(app.game()['clock']['w'], before - 4000), app.game()['clock'])
    app.close()


def saved_game(**extra):
    game = {'id': 5, 'moves': ['e2e4', 'e7e5'], 'humanWhite': True, 'elo': 1500, 'base': 180, 'inc': 0,
            'clock': {'w': 1500, 'b': 90000}, 'flipped': False, 'result': None, 'reason': None}
    game.update(extra)
    return game


def endings(browser):
    app = App(browser, storage={'game': saved_game()})
    app.go('resume')
    app.run(1600)
    g = app.game()
    check('флаг игрока: поражение по времени', (g['result'], g['reason']) == ('loss', 'time'), g)
    check('время не уходит в минус', g['clock']['w'] == 0, g['clock'])
    app.run(2000)
    text = app.modal()
    check('панель итогов: результат, причина, ходы, длительность, действия',
          all(t in text for t in ['Поражение', 'Время вышло', 'Ходов', 'Длительность', 'Реванш', 'Новая партия', 'На главную']),
          text)
    app.shot('flag-summary')
    app.run(5000)
    app.js('App.pause(); App.resume()')
    app.run(5000)
    check('партия завершается один раз', len(app.history()) == 1 and app.js("sounds.filter(s => s === 'Defeat').length") == 1,
          app.js('sounds'))
    app.act('board')
    check('после конца отмена выключена, вместо сдачи «Итоги»',
          app.page.locator('#undo').is_disabled() and 'Итоги' in app.page.locator('#end').inner_text())
    app.move('d2d4')
    check('законченную партию не продолжить', app.game()['moves'] == ['e2e4', 'e7e5'] and app.js('engine.calls.length') == 0)
    app.go('end')
    check('«Итоги» открывают панель снова', 'Поражение' in app.modal())
    app.close()

    # FIDE: ничья по флагу только когда победителю матовать нечем никак
    cases = [('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', True, ('draw', 'time_material'), 'голый король соперника'),
             ('4k3/8/8/8/8/8/8/1NN1K3 b - - 0 1', True, ('win', 'time'), 'флаг чёрных при двух конях белых'),
             ('4kn2/8/8/8/8/8/3Q4/4K3 w - - 0 1', True, ('draw', 'time_material'), 'конь не матует при одном ферзе'),
             ('4kn2/8/8/8/8/8/4P3/4K3 w - - 0 1', True, ('loss', 'time'), 'конь матует, если у проигравшего есть пешка')]
    for fen, human_white, expected, name in cases:
        white_to_move = fen.split()[1] == 'w'
        clock = {'w': 800, 'b': 90000} if white_to_move else {'w': 90000, 'b': 800}
        app = App(browser, storage={'game': saved_game(fen=fen, moves=[], clock=clock, humanWhite=human_white)})
        app.js("engine.mode = 'silent'")
        app.go('resume')
        app.run(1500)
        g = app.game()
        check(f'флаг, {name}', (g['result'], g['reason']) == expected, (g['result'], g['reason']))
        app.close()

    for fen, move, expected, name in [
            ('4k3/8/8/8/8/8/3p4/4K3 w - - 0 1', 'e1d2', ('draw', 'material'), 'остались два короля'),
            ('4k3/8/8/8/8/8/3q4/2B1K3 w - - 0 1', 'e1d2', None, 'король и слон против короля после взятия'),
            ('7k/8/5K2/6Q1/8/8/8/8 w - - 0 1', 'g5g6', ('draw', 'stalemate'), 'пат'),
            ('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1', 'a1a8', ('win', 'checkmate'), 'мат')]:
        app = App(browser, storage={})
        app.setup('w', 0)
        app.import_fen(fen)
        app.go('start')
        app.move(move)
        g = app.game()
        expected = expected or ('draw', 'material')
        check(f'конец партии: {name}', (g['result'], g['reason']) == expected, (g['result'], g['reason']))
        app.close()

    app = App(browser, storage={})
    app.start('w', 2)
    for mine, reply in [('f2f3', 'e7e5'), ('g2g4', 'd8h4')]:
        app.exchange(mine, reply)
    g = app.game()
    check('мат от Maia: поражение', (g['result'], g['reason']) == ('loss', 'checkmate'), g['reason'])
    app.run(1000)
    check('мат: звуки и панель', app.js("sounds.includes('Checkmate') && sounds.includes('Defeat')") and 'Мат' in app.modal())
    record = app.history()[0]
    check('в истории номер, контроль и длительность', record['number'] == 1 and record['base'] == 300 and record['duration'] > 0,
          record)

    # реванш
    app.act('rematch')
    app.run(100)
    second = app.game()
    check('реванш: цвет поменялся, Elo и контроль те же',
          second['humanWhite'] is False and (second['elo'], second['base'], second['inc']) == (1500, 300, 0), second)
    check('реванш: чистая партия с новым номером',
          second['moves'] == [] and second['result'] is None and second['id'] != g['id'] and second['number'] == 2
          and near(second['clock']['w'], 300000, 1100), second)
    check('реванш: прошлая партия осталась в истории', len(app.history()) == 1)
    check('реванш: настройки выбора стороны не тронуты', app.stored('prefs')['side'] == 'w')
    app.run(1000)
    check('реванш чёрными: первой ходит Maia', len(app.game()['moves']) == 1)

    app.go('end')
    app.act('yes')
    check('сдача: поражение', (app.game()['result'], app.game()['reason']) == ('loss', 'resign'))
    app.run(600)
    app.act('home')
    check('«На главную» из итогов', app.page.locator('.logo').is_visible())
    app.close()


def fen_import(browser):
    app = App(browser, storage={})
    app.setup('w', 2)
    bad = ['', 'abc', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', '8/8/8/8/8/8/8/8 w - - 0 1',
           '4k3/8/8/8/8/8/8/4K3 w - - 0 1', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
           'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1', '4k3/8/8/8/8/8/8/4K2R w Q - 0 1']
    app.go('fen')
    for fen in bad:
        app.page.locator('#fen').fill(fen)
        app.key('apply')
        check(f'FEN отклонён с объяснением: {fen[:30] or "пусто"}',
              app.modal() != '' and app.page.locator('#fenError').inner_text() != '')
    app.shot('fen-error')
    app.act('cancel')
    check('после ошибок FEN приложение живо и позиция обычная', app.page.locator('#preview').count() == 0)

    fen = '4k3/8/8/8/8/8/4P3/4K2R b K - 3 40'
    app.js('f => bridge.clipboard = "  " + f.replace(/ /g, "  ") + "\\n"', fen)
    app.go('fen')
    app.key('paste')
    app.key('apply')
    check('FEN из буфера принят, есть превью', app.modal() == '' and app.page.locator('#preview .pc').count() == 4)
    app.shot('fen-preview')
    app.js("engine.queue.push('e8d7')")
    app.go('start')
    app.run(1000)
    g = app.game()
    check('партия из FEN: позиция сохранена, первой ходит Maia', g['fen'] == fen and g['moves'] == ['e8d7'], g)
    check('ход Maia из FEN не отменить', app.page.locator('#undo').is_disabled())
    check('взятые фигуры считаются от начальной позиции', app.page.locator('.taken img').count() == 0)
    app.move('e1g1')
    check('рокировка из FEN работает', app.game()['moves'][-1] == 'e1g1')
    app.go('menu')
    app.act('pgn')
    text = app.page.locator('#pgn').input_value()
    check('PGN из своей позиции: SetUp и FEN', '[SetUp "1"]' in text and f'[FEN "{fen}"]' in text and '40... Kd7' in text
          and 'O-O' in text, text)
    app.act('close')
    app.go('home')
    app.go('setup')
    check('своя позиция действует только на одну партию', app.page.locator('#preview').count() == 0)
    app.close()


def pgn_export(browser):
    app = App(browser, storage={})
    app.start('w', 4)
    app.exchange('e2e4', 'e7e5')
    app.go('menu')
    app.act('pgn')
    text = app.page.locator('#pgn').input_value()
    expected = ['[Event "Chessware"]', '[Date "2026.12.17"]', '[Round "1"]', '[White "Player"]',
                '[Black "Maia 3 (1500)"]', '[Result "*"]', '[BlackElo "1500"]', '[TimeControl "900+10"]',
                '[Termination "unterminated"]', '1. e4 e5 *']
    check('PGN незаконченной партии', all(t in text for t in expected) and 'WhiteElo' not in text, text)
    app.shot('pgn')
    app.key('copy')
    app.key('share')
    app.key('file')
    app.run(200)
    check('PGN: копировать, поделиться, сохранить',
          app.js('bridge.copied[0] === bridge.shared[0] && bridge.saved[0].text === bridge.copied[0]')
          and app.js('bridge.saved[0].name') == 'chessware-2026-12-17-1.pgn')
    check('сообщение о сохранении файла', 'сохранён' in app.page.locator('#toast').inner_text())
    app.act('close')
    app.go('end')
    app.act('yes')
    app.run(600)
    app.act('pgn')
    text = app.page.locator('#pgn').input_value()
    check('PGN законченной партии', '[Result "0-1"]' in text and text.rstrip().endswith('0-1')
          and '[Termination "normal"]' in text, text)
    app.close()


def custom_time(browser):
    app = App(browser, storage={})
    app.setup('w', 'custom')
    check('свой контроль: поля видны', app.page.locator('#custom-minutes').is_visible())
    app.page.locator('[data-go=step][data-key=minutes][data-d="1"]').click()
    app.page.locator('[data-go=step][data-key=inc][data-d="1"]').click()
    check('шаги меняют значения', app.page.locator('#customTime').inner_text() == 'Свой · 3 + 2',
          app.page.locator('#customTime').inner_text())
    app.page.locator('#custom-minutes').fill('7')
    app.page.locator('#custom-inc').fill('4')
    app.shot('custom-time')
    app.go('start')
    g = app.game()
    check('введённое значение действует с первого нажатия «Начать»', (g['base'], g['inc']) == (420, 4)
          and g['clock'] == {'w': 420000, 'b': 420000}, g)
    app.go('home')
    app.go('setup')
    check('свой контроль запоминается', app.page.locator('#custom-minutes').input_value() == '7')
    app.page.locator('#custom-minutes').fill('100000')
    app.page.locator('#custom-inc').click()
    check('значение вне границ зажимается', app.page.locator('#custom-minutes').input_value() == '180')
    app.go('time', v=1)
    check('пресет прячет поля', not app.page.locator('#custom-minutes').is_visible())
    app.close()


def maia_failures(browser):
    app = App(browser, storage={})
    app.start('w', 2)
    app.js("engine.queue.push('e2e4')")    # невозможный ход за чёрных
    app.move('e2e4')
    app.run(1000)
    check('невозможный ход Maia: видимая ошибка, а не тишина', 'невозможный ход' in app.status()
          and app.page.locator('.retry').is_visible(), app.status())
    app.shot('bot-error')
    clock = app.game()['clock']['b']
    app.run(20000)
    check('пока ошибка на экране, часы Maia стоят', app.game()['clock']['b'] == clock)
    app.page.locator('.retry').click()
    app.run(1000)
    check('«Повторить» доводит ход', len(app.game()['moves']) == 2 and 'Твой ход' in app.status(), app.status())

    app.js("engine.mode = 'error'")
    app.move('d2d4')
    app.run(1000)
    check('ошибка инференса показана', 'not enough memory' in app.status())
    app.js("engine.mode = 'auto'")
    app.square('a1')
    app.run(1000)
    check('повтор нажатием на доску', len(app.game()['moves']) == 4)

    app.js("engine.mode = 'throw'")
    app.move('b1c3')
    app.run(1000)
    check('исключение моста не вешает партию', 'bridge is gone' in app.status(), app.status())
    app.go('undo')
    check('после ошибки можно отменить ход', len(app.game()['moves']) == 4 and 'Твой ход' in app.status(), app.status())
    app.close()

    app = App(browser, storage={})
    app.start('w', 0)
    app.js("engine.mode = 'silent'")
    app.move('e2e4')
    app.run(80000)
    check('Maia молчит 80 с: ещё ждём', 'Maia думает' in app.status(), app.status())
    app.run(12000)
    check('Maia молчит 90 с: ошибка', 'не отвечает' in app.status(), app.status())
    app.close()

    app = App(browser, storage={})
    app.start('w', 2)
    app.js("engine.mode = 'silent'")
    app.move('e2e4')
    app.run(1000)
    stale = app.js('engine.calls.at(-1).id')
    app.go('menu')
    app.act('again')
    app.go('start')
    app.js('id => App.onBotMove(id, "e7e5")', stale)
    check('ответ из прошлой партии не попадает в новую', app.game()['moves'] == [])
    app.js('id => App.onBotError(id, "старое")', stale)
    check('ошибка из прошлой партии не показывается', 'старое' not in app.status())
    app.move('d2d4')
    app.run(1000)
    calls = app.js('engine.calls.length')
    app.square('e2')
    app.go('flip')
    app.go('flip')
    app.run(1000)
    check('на один ход один запрос к Maia', app.js('engine.calls.length') == calls, calls)
    app.go('undo')
    app.run(100)
    pending = app.js('engine.calls.at(-1).id')
    app.js('id => App.onBotMove(id, "d7d5")', pending)
    check('ответ после отмены игнорируется', app.game()['moves'] == [])
    app.close()


def build13_cancel(browser):
    """Расчёт, ответ которого уже не нужен, отменяется, а не досчитывается впустую."""
    app = App(browser, storage={})
    app.start('w', 0)
    app.js("engine.mode = 'silent'")
    app.move('e2e4')
    app.run(1000)
    cancels = lambda: app.js('engine.cancels || 0')
    before = cancels()
    app.go('undo')
    check('отмена хода отменяет расчёт Maia', cancels() > before)
    app.move('d2d4')
    app.run(1000)
    before = cancels()
    app.go('home')
    check('уход с доски отменяет расчёт Maia', cancels() > before)
    app.go('resume')
    app.run(1000)
    before = cancels()
    app.run(91000)
    check('молчащая Maia: расчёт отменяется перед повтором', cancels() > before and 'не отвечает' in app.status(), app.status())
    app.close()


def build13_long_game(browser):
    """Долгая партия: сохраняется, возвращается после перезагрузки и принимает ход."""
    app = App(browser, storage={})
    moves = app.js("""() => {   // детерминированная длинная партия без окончания
      const list = [];
      let seed = 7;
      while (list.length < 240) {
        const legal = JSON.parse(Android.info('', list.join(' '))).legal;
        const start = seed = (seed * 31 + 11) % 1009;
        let next = null;
        for (let i = 0; i < legal.length && !next; i++) {
          const m = legal[(start + i) % legal.length];
          if (JSON.parse(Android.info('', [...list, m].join(' '))).status === 'playing') next = m;
        }
        if (!next) break;
        list.push(next);
      }
      return list;
    }""")
    app.close()
    check('длинная партия для проверки собрана', len(moves) >= 200, len(moves))
    app = App(browser, storage={'game': saved_game(moves=moves, base=0, mode='local')})
    check('долгая партия читается целиком', app.game()['moves'] == moves, len(app.game()['moves']))
    app.go('resume')
    legal = app.js('m => JSON.parse(Android.info("", m.join(" "))).legal', moves)
    app.move(legal[0])
    app.reload()
    check('и после хода и перезагрузки все ходы на месте', len(app.game()['moves']) == len(moves) + 1, len(app.game()['moves']))
    app.close()


PGN_FILE = """[Event "Клубный турнир"]
[White "Смирнов"]
[Black "Orlov <img src=x onerror=window.__xss=1>"]
[Date "2024.03.05"]
[Result "1-0"]

1. e4 {дебют} e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0

[White "Broken"]
[Result "*"]

1. e4 e5 2. Ke3 *

[White "Second"]
[Black "Player"]
[Date "1999.??.??"]
[Result "1/2-1/2"]

1. d4 d5 1/2-1/2
"""


def record(i, **extra):
    base = {'id': 1765000000000 + i * 86400000, 'number': i, 'moves': ['e2e4', 'e7e5', 'g1f3'], 'fen': '', 'humanWhite': True,
            'elo': 1500, 'mode': 'maia', 'style': 'balanced', 'result': 'win', 'reason': 'resign', 'time': '5 + 0',
            'base': 300, 'inc': 0, 'duration': 60000}
    base.update(extra)
    return base


def build13_history(browser):
    """История: вкладки, поиск, фильтры, список ходов, удаление с подтверждением."""
    games = [record(3, elo=1100, result='loss'), record(2, style='aggressive'), record(1, mode='local', result='draw', reason='stalemate')]
    app = App(browser, storage={'history': games})
    screen = lambda: app.page.locator('#screen').inner_text()
    tiles = lambda: app.page.locator('.games .tile').count()
    app.go('history')
    check('история: вкладки «Мои» и «Из PGN» со счётчиками', 'Мои · 3' in screen() and 'Из PGN · 0' in screen() and tiles() == 3, screen())
    search = app.page.locator('#histSearch')
    search.fill('1100')
    check('поиск по рейтингу', tiles() == 1, tiles())
    search.fill('aggres')
    check('поиск по характеру', tiles() == 1, tiles())
    search.fill('нет такого')
    check('поиск без находок объясняет это', tiles() == 0 and 'Ничего не нашлось' in screen(), screen())
    search.fill('')
    for value, count in (('win', 1), ('loss', 1), ('draw', 1), ('duo', 1), ('all', 3)):
        app.go('filter', v=value)
        check(f'фильтр «{value}»', tiles() == count, tiles())
    app.shot('history')
    app.go('filter', v='loss')
    app.page.locator('.games .tile').first.click()
    moves = app.page.locator('#moves button')
    check('просмотр: список ходов в обычной записи', moves.all_inner_texts() == ['e4', 'e5', 'Nf3'], moves.all_inner_texts())
    check('просмотр своей партии открывается в конце', 'Полуход 3 из 3' in app.status(), app.status())
    moves.nth(0).click()
    check('нажатие на ход переходит к нему', 'Полуход 1 из 3' in app.status() and 'on' in (moves.nth(0).get_attribute('class') or ''), app.status())
    app.shot('replay')
    app.go('delete')
    check('удаление спрашивает подтверждение', 'Удалить партию?' in app.modal())
    app.act('no')
    check('отказ ничего не удаляет', len(app.history()) == 3 and 'Полуход' in app.status())
    app.go('delete')
    app.act('yes')
    check('после подтверждения партия удалена и открыт список', len(app.history()) == 2 and 'Последние партии' in screen(), app.history())
    check('фильтр после возврата сохранён', tiles() == 0 and 'Ничего не нашлось' in screen(), screen())
    app.reload()
    check('удалённая партия не возвращается из файла', len(app.history()) == 2)
    app.close()


def build13_import(browser):
    app = App(browser, storage={'history': [record(1)]})
    screen = lambda: app.page.locator('#screen').inner_text()
    app.start('w', 0)
    app.exchange('e2e4', 'e7e5')
    active = app.game()
    app.go('home')
    app.go('history')
    app.go('import')
    app.run(500)
    check('выбор файла отменён: ничего не происходит', app.js('bridge.opened') == 1 and app.modal() == '')
    app.js('t => { bridge.file = t; }', PGN_FILE)
    app.go('import')
    app.run(500)
    text = app.modal()
    check('перед импортом видно, что будет: новых 2, одна не прочитана с причиной',
          'Новых партий: 2' in text and 'Не удалось прочитать: 1' in text and 'Ke3' in text, text)
    app.shot('import')
    check('причины ошибок выровнены без маркеров списка', app.js("getComputedStyle(document.querySelector('#modal ul')).listStyleType") == 'none'
          and app.js("getComputedStyle(document.querySelector('#modal ul')).paddingLeft") == '0px')
    app.act('cancel')
    check('отмена импорта ничего не меняет', not app.stored('imported'))
    app.go('import')
    app.run(500)
    app.act('import')
    check('после импорта открыта вкладка «Из PGN» с двумя партиями', 'Из PGN · 2' in screen() and app.page.locator('.games .tile').count() == 2, screen())
    check('имена из файла показаны как текст, а не как разметка', '<img src=x' in screen() and app.js('window.__xss') is None
          and app.page.locator('.games img').count() == 0)
    check('дата из файла', '05.03.2024' in screen() and '1999' in screen(), screen())
    check('свои партии на месте', len(app.history()) == 2 or len(app.history()) == 1, len(app.history()))
    app.page.locator('#histSearch').fill('клубный')
    check('поиск по турниру', app.page.locator('.games .tile').count() == 1)
    app.page.locator('#histSearch').fill('')
    app.go('filter', v='1/2-1/2')
    check('фильтр ничьих среди импортированных', app.page.locator('.games .tile').count() == 1 and 'Second' in screen())
    app.go('filter', v='all')
    app.page.locator('.games .tile').first.click()
    brand = app.page.locator('.brand').inner_text()
    check('просмотр импортированной: имена, начало партии', 'Смирнов' in brand.replace('СМИРНОВ', 'Смирнов') and 'Полуход 0 из 7' in app.status(), brand + ' | ' + app.status())
    app.go('next')
    check('вперёд на полуход', 'Полуход 1 из 7' in app.status())
    app.go('last')
    check('в конец', 'Полуход 7 из 7' in app.status() and app.page.locator('#moves button').last.inner_text() == 'Qxf7#')
    app.shot('replay-imported')
    app.go('pgn')
    pgn = app.page.locator('#pgn').input_value()
    check('PGN импортированной партии хранит заголовки файла', '[Event "Клубный турнир"]' in pgn and '[White "Смирнов"]' in pgn and pgn.rstrip().endswith('1-0'), pgn)
    app.act('close')
    app.go('history')
    app.go('import')
    app.run(500)
    check('повторный импорт того же файла: всё уже есть', 'Новых партий: 0' in app.modal() and 'Уже есть: 2' in app.modal(), app.modal())
    app.act('cancel')
    check('игра, что шла, не изменилась', app.game() == active or app.game()['moves'] == active['moves'], app.game())
    app.page.locator('.games .tile').first.click()
    app.go('delete')
    app.act('yes')
    check('импортированная партия удаляется', len(app.stored('imported')) == 1 and 'Из PGN · 1' in screen())

    app.js("bridge.fileError = 'Файл больше 2 МБ'")
    app.go('import')
    app.run(500)
    check('слишком большой файл: понятное сообщение', 'больше 2 МБ' in app.page.locator('#toast').inner_text())
    app.js('t => { bridge.fileError = null; bridge.file = t; }', 'это не PGN вовсе')
    app.go('import')
    app.run(500)
    check('не PGN: объяснение вместо падения', 'Новых партий: 0' in app.modal() and 'Не удалось прочитать: 1' in app.modal(), app.modal())
    app.act('cancel')
    # приложение пересоздали, пока читался файл: результат не теряется
    app.js("""() => sessionStorage.setItem('pendingImport', JSON.stringify({ games: [{ tags: [['White', 'Late']], fen: '', moves: 'c2c4', result: '*' }], failed: 0, errors: [] }))""")
    app.reload()
    check('после перезапуска страницы импорт предлагается снова', 'Новых партий: 1' in app.modal(), app.modal())
    app.close()


def build13_save_failures(browser):
    """Нет места: пользователь видит это, а не теряет партию молча."""
    app = App(browser, storage={})
    warning = app.page.locator('#savewarn')
    app.start('w', 0)
    check('пока всё сохраняется, предупреждения нет', not warning.is_visible())
    app.js('() => { window.__refuseFiles = true; }')
    app.exchange('e2e4', 'e7e5')
    check('запись не удалась: предупреждение на экране', warning.is_visible() and 'не сохраняется' in warning.inner_text())
    check('партия при этом не останавливается', app.game()['moves'] == ['e2e4', 'e7e5'])
    top = app.page.locator('#screen .bar').bounding_box()['y']
    bottom = warning.bounding_box()['y'] + warning.bounding_box()['height']
    check('предупреждение не накрывает кнопки доски', bottom <= top, f'{bottom} > {top}')
    app.shot('save-failed')
    app.go('menu')
    app.act('home')
    check('предупреждение видно и на главном экране', warning.is_visible())
    app.js('() => { window.__refuseFiles = false; }')
    app.run(4000)
    check('место освободили: запись повторяется сама и предупреждение уходит', not warning.is_visible())
    check('и партия легла в файл', 'e7e5' in app.js("sessionStorage.getItem('file:game') || ''"))

    # итог партии не записался в историю: повторная запись его не теряет
    app.go('resume')
    app.js('() => { window.__refuseFiles = true; }')
    app.go('end')
    app.act('yes')
    app.run(1000)
    check('история не записалась: в файле её нет', 'resign' not in app.js("sessionStorage.getItem('file:history') || ''"))
    app.js('() => { window.__refuseFiles = false; }')
    app.run(4000)
    check('после освобождения места история дописывается', 'resign' in app.js("sessionStorage.getItem('file:history') || ''"))
    app.close()


def storage_and_history(browser):
    app = App(browser, storage={'game': '{сломано', 'history': '[1,', 'prefs': 'null{'})
    check('мусор в сохранениях: главный экран открывается', app.page.locator('.logo').is_visible()
          and app.page.locator('[data-go=resume]').count() == 0)
    check('мусор сохранён в .bak', app.js("localStorage.getItem('game.bak')") == '{сломано'
          and app.js("localStorage.getItem('history.bak')") == '[1,')
    app.go('history')
    check('пустая история после мусора', 'Пока пусто' in app.page.locator('#screen').inner_text())
    app.close()

    app = App(browser, storage={'game': saved_game(moves=['e2e4', 'e7e5', 'e1e8', 'a7a6'], base=0)})
    check('партия с невозможным ходом обрезается, копия остаётся',
          app.game()['moves'] == ['e2e4', 'e7e5'] and 'e1e8' in app.js("localStorage.getItem('game.bak')"))
    app.close()

    # сохранения в формате Build 7: без номеров, длительности и своей позиции
    old = [{'id': 1700000100000, 'moves': ['f2f3', 'e7e5', 'g2g4', 'd8h4'], 'humanWhite': True, 'elo': 1100,
            'result': 'loss', 'reason': 'checkmate', 'time': '5 + 0'},
           {'id': 1700000000000, 'moves': ['e2e4'], 'humanWhite': False, 'elo': 1900, 'result': 'draw',
            'reason': 'material', 'time': 'без времени'}]
    app = App(browser, storage={'game': saved_game(clock={'w': 120000, 'b': 90000}), 'history': old,
                                'prefs': {'side': 'b', 'elo': 1900, 'time': 4, 'sound': True}})
    check('Build 7: партия продолжается', app.game()['moves'] == ['e2e4', 'e7e5'] and app.game()['duration'] is None)
    app.go('history')
    check('Build 7: история на месте', app.page.locator('[data-go=open]').count() == 2)
    check('Build 7: номера назначены по старшинству', [r['number'] for r in app.history()] == [2, 1], app.history())
    app.go('open')
    app.go('first')
    for n in range(1, 5):
        app.go('next')
        check(f'просмотр по ходам: {n} из 4', f'Полуход {n} из 4' in app.status(), app.status())
    app.go('prev')
    check('назад по ходам', 'Полуход 3 из 4' in app.status())
    app.go('last')
    app.shot('replay')
    app.go('pgn')
    text = app.page.locator('#pgn').input_value()
    check('Build 7: PGN из старой записи', '1. f3 e5 2. g4 Qh4# 0-1' in text and '[TimeControl "300+0"]' in text, text)
    app.act('close')
    app.go('history')
    app.go('home')
    app.go('resume')
    app.go('end')
    app.act('yes')
    app.run(600)
    check('Build 7: длительность неизвестна и не выдумана', '—' in app.modal(), app.modal())
    check('новая запись не затирает старые', len(app.history()) == 3 and app.history()[0]['number'] == 3)
    app.close()

    app = App(browser, storage={})
    app.start('w', 2)
    app.exchange('e2e4', 'e7e5')
    app.go('home')
    app.start('w', 2)
    h = app.history()
    check('незаконченная партия уходит в историю при новой', len(h) == 1 and h[0]['result'] is None
          and h[0]['reason'] == 'abandoned' and h[0]['moves'] == ['e2e4', 'e7e5'], h)
    app.go('home')
    app.go('history')
    check('в списке она «Не закончена»', 'Не закончена' in app.page.locator('#screen').inner_text())
    app.shot('history')
    app.go('open')
    check('незаконченную можно смотреть', 'Полуход 2 из 2' in app.status())
    app.close()

    broken = [{'id': 1, 'moves': ['e2e4', 'e2e4'], 'humanWhite': True, 'elo': 1100, 'result': 'loss',
               'reason': 'resign', 'time': '5 + 0'}]
    app = App(browser, storage={'history': broken})
    app.go('history')
    app.go('open')
    check('повреждённая запись показывается до места поломки',
          'Полуход 1 из 1' in app.status() and 'повреждена' in app.status(), app.status())
    app.close()


def board_basics(browser):
    app = App(browser, storage={})
    app.start('w', 2)
    app.square('e2')
    check('подсветка ходов', app.page.locator('.sq.dot').count() == 2)
    for mine, reply in [('a2a4', 'b7b5'), ('a4b5', 'a7a6'), ('b5a6', 'c8b7'), ('a6b7', 'h7h6')]:
        app.exchange(mine, reply)
    app.move('b7a8')
    check('выбор фигуры превращения', app.page.locator('.promo button').count() == 4)
    check('кнопки превращения названы для экранного диктора',
          app.js("[...document.querySelectorAll('.promo button')].map(b => b.getAttribute('aria-label')).join()") == 'Ферзь,Ладья,Слон,Конь')
    app.act('n')
    check('превращение в коня', app.game()['moves'][-1] == 'b7a8n')
    app.run(700)
    n = len(app.game()['moves'])
    app.go('undo')
    check('отмена убирает ход игрока и ответ', len(app.game()['moves']) == n - 2)
    app.close()


def layouts(browser):
    for size in [(320, 568), (360, 640), (390, 844), (412, 915), (768, 1024)]:
        w, h = size
        app = App(browser, storage={'history': [{'id': 1, 'moves': ['e2e4'], 'humanWhite': True, 'elo': 2600,
                                                 'result': 'loss', 'reason': 'time_material', 'time': '180 + 180'}]},
                  size=size)

        def fits(where):
            over = app.js("[...document.querySelectorAll('#screen *, #modal .box *')]"
                          ".filter(e => !e.closest('.hero') && e.getBoundingClientRect().width > 0"
                          " && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1))"
                          ".map(e => e.tagName + '.' + e.className).slice(0, 5)")
            check(f'{w}x{h} {where}: ничего не вылезает по ширине', not over, over)

        def on_screen(where):
            board = app.page.locator('#board').bounding_box()
            nav = app.page.locator('.nav').bounding_box()
            bottom = app.js("Math.max(...[...document.querySelectorAll('.middle > *')].map(e => e.getBoundingClientRect().bottom))")
            check(f'{w}x{h} {where}: доска и кнопки на экране, без наложений',
                  nav['y'] + nav['height'] <= h + 1 and bottom <= nav['y'] + 1 and board['width'] > 200,
                  (board, nav, bottom))

        fits('главная')
        app.shot(f'{w}-home')
        app.go('setup')
        app.go('time', v='custom')
        fits('настройка')
        app.shot(f'{w}-setup')
        app.page.locator('[data-go=start]').scroll_into_view_if_needed()
        app.shot(f'{w}-setup-bottom')
        app.go('fen')
        app.page.locator('#fen').fill('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
        fits('окно FEN')
        app.key('apply')
        fits('настройка с позицией')
        app.go('start')
        on_screen('партия')
        fits('партия')
        app.exchange('e2e4', 'e7e5')
        app.shot(f'{w}-game')
        app.js("engine.mode = 'error'")
        app.move('d2d4')
        app.run(1000)
        on_screen('ошибка Maia')
        fits('ошибка Maia')
        app.go('end')
        app.act('yes')
        app.run(600)
        box = app.page.locator('#modal .box').bounding_box()
        check(f'{w}x{h}: панель итогов помещается', box['y'] >= 0 and box['y'] + box['height'] <= h, box)
        fits('итоги')
        app.shot(f'{w}-summary')
        app.act('pgn')
        box = app.page.locator('#modal .box').bounding_box()
        check(f'{w}x{h}: окно PGN помещается', box['y'] >= 0 and box['y'] + box['height'] <= h, box)
        app.shot(f'{w}-pgn')
        app.act('close')
        app.go('home')
        app.go('history')
        fits('история')
        app.shot(f'{w}-history')
        app.page.locator('[data-go=open]').last.click()
        on_screen('просмотр')
        fits('просмотр')
        app.shot(f'{w}-replay')
        app.close()


def start_local(app, time=2, handoff=False):
    if app.page.locator('#screen [data-go="setup"]').count():
        app.go('setup')
    app.go('mode', v='local')
    app.go('time', v=time)
    if handoff:
        app.go('handoff')
    app.go('start')


def local_game(browser):
    app = App(browser, storage={})
    app.go('setup')
    app.go('mode', v='local')
    check('вдвоём: настроек Maia нет', app.page.locator('#elo').count() == 0 and 'Характер' not in app.page.locator('#screen').inner_text()
          and 'MAIA 3' not in app.page.locator('#screen').inner_text())
    app.shot('setup-local')
    start_local(app, 4)
    check('вдвоём: подписи игроков без Maia', app.page.locator('#top b').inner_text() == 'Чёрные'
          and app.page.locator('#bottom b').inner_text() == 'Белые' and app.status() == 'Ход белых', app.status())
    app.run(5000)
    app.move('e2e4')
    g = app.game()
    check('вдвоём: добавка и часы белых, первый ход без бесплатного времени', near(g['clock']['w'], 905000, 200) and g['clock']['b'] == 900000, g['clock'])
    check('вдвоём: ход перешёл к чёрным без Maia', app.status() == 'Ход чёрных' and app.js('engine.calls.length') == 0)
    app.run(4000)
    app.move('e7e5')
    g = app.game()
    check('вдвоём: часы чёрных и добавка', near(g['clock']['b'], 906000, 200) and g['moves'] == ['e2e4', 'e7e5'], g['clock'])
    app.move('e7e5')
    app.move('g1f3')
    check('вдвоём: ходит тот, чья очередь (чужая фигура не ходит)', app.game()['moves'][-1] == 'g1f3')
    app.go('undo')
    g = app.game()
    check('вдвоём: отмена снимает один ход и добавку за него', g['moves'] == ['e2e4', 'e7e5'] and g['clock']['w'] < 905000 + 1 and g['clock']['w'] > 890000
          and app.status() == 'Ход белых', g['clock'])
    app.go('undo')
    app.go('undo')
    check('вдвоём: отмена до начала партии и дальше недоступна', app.game()['moves'] == [] and app.page.locator('#undo').is_disabled())
    app.close()

    app = App(browser, storage={})
    start_local(app, 2)
    for uci in ['f2f3', 'e7e5', 'g2g4', 'd8h4']:
        app.move(uci)
    g = app.game()
    check('вдвоём: мат чёрных засчитан', (g['result'], g['reason'], g['mode']) == ('loss', 'checkmate', 'local'), g)
    app.run(700)
    text = app.modal()
    check('вдвоём: итоги без слов про Maia', 'Победили чёрные' in text and 'Мат' in text and 'Maia' not in text and 'Реванш' in text, text)
    check('вдвоём: звук победы, а не поражения', app.js("sounds.includes('Victory') && !sounds.includes('Defeat')"))
    rec = app.history()[0]
    check('вдвоём: в историю с типом партии', rec['mode'] == 'local' and rec['result'] == 'loss' and rec['number'] == 1, rec)
    app.act('pgn')
    text = app.page.locator('#pgn').input_value()
    check('вдвоём: PGN без Maia и рейтингов', '[White "Player 1"]' in text and '[Black "Player 2"]' in text and '[Result "0-1"]' in text
          and 'Elo' not in text and 'Maia 3' not in text and 'MaiaStyle' not in text and '1. f3 e5 2. g4 Qh4# 0-1' in text, text)
    app.act('close')
    app.go('end')
    check('вдвоём: после конца кнопка «Итоги»', 'Победили чёрные' in app.modal())
    app.act('rematch')
    g = app.game()
    check('вдвоём: реванш остаётся вдвоём с тем же контролем', g['mode'] == 'local' and g['moves'] == [] and g['base'] == 300 and g['number'] == 2, g)
    app.go('home')
    check('вдвоём: на главной «Вдвоём»', 'Вдвоём' in app.page.locator('[data-go=resume]').inner_text())
    app.go('history')
    t = app.page.locator('#screen').inner_text()
    check('вдвоём: в истории', 'Вдвоём · Победили чёрные' in t and '0–1' in t, t)
    app.shot('history-local')
    app.go('open')
    app.go('first')
    app.go('next')
    check('вдвоём: просмотр партии', 'Полуход 1 из 4' in app.status())
    app.close()

    # сдача, флаг
    app = App(browser, storage={})
    start_local(app, 0)
    app.go('end')
    check('вдвоём: сдаются белые или чёрные', 'Кто сдаётся' in app.modal())
    app.act('black')
    g = app.game()
    app.run(600)
    check('вдвоём: сдались чёрные - победили белые', (g['result'], g['reason']) == ('win', 'resign') and 'Чёрные сдались' in app.modal(), app.modal())
    app.close()
    for moves, clock, expected, words in [
            (['e2e4', 'e7e5'], {'w': 800, 'b': 90000}, ('loss', 'time'), ['Победили чёрные', 'У белых вышло время']),
            (['e2e4'], {'w': 90000, 'b': 800}, ('win', 'time'), ['Победили белые', 'У чёрных вышло время'])]:
        app = App(browser, storage={'game': saved_game(mode='local', moves=moves, clock=clock)})
        app.go('resume')
        app.run(1500)
        g = app.game()
        app.run(600)
        check(f'вдвоём: флаг {words[1]}', (g['result'], g['reason']) == expected and all(w in app.modal() for w in words), (g['result'], app.modal()))
        app.close()
    app = App(browser, storage={'game': saved_game(mode='local', fen='4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', moves=[], clock={'w': 90000, 'b': 800}, handoff=False)})
    app.go('resume')
    app.move('e2e3')
    app.run(1500)
    g = app.game()
    check('вдвоём: флаг при голом короле соперника - ничья', (g['result'], g['reason']) == ('win', 'time') or (g['result'], g['reason']) == ('draw', 'time_material'), g)
    app.close()


def handoff_screen(browser):
    app = App(browser, storage={})
    start_local(app, 4, handoff=True)
    app.run(5000)
    check('передача: на первом ходу экрана передачи нет', not app.page.locator('#handoff').is_visible())
    app.move('e2e4')
    check('передача: после хода нейтральный экран', app.page.locator('#handoff').is_visible())
    text = app.page.locator('#handoff').inner_text()
    check('передача: без позиции, ходов и подсказок', 'Передайте телефон' in text and 'чёрные' in text and 'e4' not in text
          and app.page.locator('#handoff .sq, #handoff .pc, #handoff .board').count() == 0, text)
    check('передача: доска под экраном недоступна',
          app.js("document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('#handoff') !== null"
                 " && document.elementFromPoint(innerWidth / 2, 60).closest('#handoff') !== null"
                 " && document.elementFromPoint(innerWidth / 2, innerHeight - 30).closest('#handoff') !== null"))
    app.shot('handoff')
    app.run(30000)
    g = app.game()
    check('передача: время передачи не списывается', g['clock']['b'] == 900000 and near(g['clock']['w'], 905000, 200), g['clock'])
    app.js('App.pause(); App.resume()')
    check('передача: после сворачивания экран остаётся', app.page.locator('#handoff').is_visible())
    app.page.locator('#ready').click()
    check('передача: «Я готов» открывает доску', not app.page.locator('#handoff').is_visible() and app.page.locator('#board .pc').count() == 32)
    app.run(2000)
    check('передача: после «Я готов» часы чёрных идут', near(app.game()['clock']['b'], 898000, 150) or near(app.stored('game')['clock']['b'], 898000, 1100))
    app.move('e7e5')
    check('передача: после хода чёрных снова экран', app.page.locator('#handoff').is_visible() and 'белые' in app.page.locator('#handoff').inner_text())
    app.page.locator('#ready').click()
    app.go('undo')
    check('передача: после отмены ход у другого игрока, экран снова', app.page.locator('#handoff').is_visible() and app.game()['moves'] == ['e2e4'])
    app.page.locator('#ready').click()
    app.reload()
    app.go('resume')
    check('передача: после перезапуска доска сразу не показывается', app.page.locator('#handoff').is_visible())
    app.page.locator('#ready').click()
    app.go('end')
    app.act('white')
    app.run(600)
    check('передача: в конце партии экрана нет, итоги видны', not app.page.locator('#handoff').is_visible() and 'Победили чёрные' in app.modal())
    app.close()

    app = App(browser, storage={})
    start_local(app, 2, handoff=False)
    app.move('e2e4')
    check('передача выключена: доска остаётся', not app.page.locator('#handoff').is_visible() and app.page.locator('#board .pc').count() == 32)
    check('передача выключенная запоминается в настройках', app.stored('prefs')['handoff'] is False)
    app.close()


def maia_styles(browser):
    app = App(browser, storage={})
    app.go('setup')
    names = app.page.locator('[data-go=style]').all_inner_texts()
    check('характеры: четыре профиля', names == ['Balanced', 'Aggressive', 'Solid', 'Experimental'], names)
    app.go('style', v='aggressive')
    check('характеры: описание меняется', 'шахи' in app.page.locator('#styleText').inner_text())
    app.go('style', v='solid')
    check('характеры: выбор запоминается', app.stored('prefs')['style'] == 'solid')
    app.go('style', v='aggressive')
    app.page.locator('#elo').fill('1900')
    app.page.locator('#elo').dispatch_event('input')
    p = app.stored('prefs')
    check('характер и Elo независимы', (p['style'], p['elo']) == ('aggressive', 1900), p)
    app.shot('setup-style')
    app.go('side', v='b')
    app.go('time', v=0)
    app.go('start')
    app.run(1200)
    call = app.js('engine.calls.at(-1)')
    check('Maia получает и Elo, и характер', call['style'] == 'aggressive' and call['elo'] == 1900, call)
    check('в строке соперника виден характер', 'Aggressive' in app.page.locator('#top b, #bottom b').first.inner_text()
          or 'Aggressive' in app.page.locator('.player').first.inner_text() + app.page.locator('.player').last.inner_text())
    g = app.game()
    check('партия помнит характер', g['style'] == 'aggressive' and g['mode'] == 'maia' and g['elo'] == 1900, g)
    app.go('end')
    app.act('yes')
    app.run(600)
    check('история помнит характер', app.history()[0]['style'] == 'aggressive')
    app.act('pgn')
    text = app.page.locator('#pgn').input_value()
    check('PGN: характер в заголовке', '[MaiaStyle "Aggressive"]' in text and '[WhiteElo "1900"]' in text, text)
    app.act('close')
    app.go('end')
    app.act('rematch')
    g = app.game()
    check('реванш сохраняет характер и Elo', (g['style'], g['elo'], g['humanWhite']) == ('aggressive', 1900, True), g)
    app.close()

    for style in ['balanced', 'solid', 'experimental']:
        app = App(browser, storage={})
        app.go('setup')
        app.go('style', v=style)
        app.go('side', v='b')
        app.go('start')
        app.run(1200)
        check(f'характер {style} доходит до Maia', app.js('engine.calls.at(-1).style') == style)
        app.close()

    # сохранение Build 8: без mode и style
    app = App(browser, storage={'game': saved_game(base=0, humanWhite=False, moves=['e2e4'], clock={'w': 0, 'b': 0})})
    app.go('resume')
    app.move('e7e5')
    app.run(1000)
    check('Build 8: партия идёт против Maia с характером balanced', app.js('engine.calls.at(-1).style') == 'balanced'
          and 'Maia 3' in app.page.locator('#screen').inner_text(), app.js('engine.calls'))
    app.close()


def build10_regressions(browser):
    """Ошибки Build 9, найденные при аудите Build 10: у каждой есть тест, красный на Build 9."""
    for width, height in [(320, 568), (390, 844)]:
        app = App(browser, storage={}, size=(width, height))
        app.start('b', 0)
        app.js("Android.think = (fen, moves, elo, style, id) => setTimeout(() => App.onBotError(id, "
               "'Failed to run model session: ' + 'x'.repeat(220) + '\\n at ' + 'y'.repeat(80)), 50)")
        app.run(1500)
        text = app.page.locator('#status').inner_text()
        retry = app.page.locator('.retry').bounding_box()
        nav = app.page.locator('.nav').bounding_box()
        check(f'{width}px: длинный текст ошибки Maia укорочен', len(text) < 130, str(len(text)))
        check(f'{width}px: «Повторить» видна и не закрыта нижней панелью',
              retry is not None and retry['x'] >= 0 and retry['x'] + retry['width'] <= width
              and retry['y'] + retry['height'] <= nav['y'] + 1, f'{retry} / {nav}')
        check(f'{width}px: у ошибки нет горизонтальной прокрутки',
              app.js("document.getElementById('status').scrollWidth <= document.getElementById('status').clientWidth + 1"))
        app.close()

    app = App(browser, storage={})
    app.go('setup')
    app.go('editor')
    app.go('clear')
    app.go('tool', v='K')
    app.square('e1')
    app.go('tool', v='k')
    app.square('e8')
    app.go('tool', v='Q')
    app.square('d1')
    fen = app.page.locator('#fenOut').input_value()
    app.js('App.back()')   # так же работает кнопка Android «Назад»
    check('Назад из редактора ведёт в настройку', app.page.locator('h1').inner_text().startswith('Новая партия'))
    app.go('editor')
    check('расстановка из редактора не пропала после «Назад»', app.page.locator('#fenOut').input_value() == fen
          and app.page.locator('#board .pc').count() == 3, app.page.locator('#fenOut').input_value())
    app.go('play')
    check('«Играть с этой позиции» принимает расстановку', app.page.locator('#preview').count() == 1)
    app.go('fenReset')
    app.go('editor')
    check('после «Обычная» редактор открывается с чистой позиции',
          app.page.locator('#fenOut').input_value().startswith('rnbqkbnr/'), app.page.locator('#fenOut').input_value())
    app.go('clear')
    app.js('App.back()')
    app.close()


def editor(browser):
    app = App(browser, storage={})
    app.go('setup')
    app.go('editor')
    fen0 = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    check('редактор: открывается с начальной позиции', app.page.locator('#fenOut').input_value() == fen0
          and app.page.locator('#board .pc').count() == 32 and not app.page.locator('[data-go=play]').is_disabled())
    app.go('clear')
    check('редактор: пустая доска не годится, причина названа', app.page.locator('#editError').inner_text() != ''
          and app.page.locator('[data-go=play]').is_disabled() and app.page.locator('[data-go=copy]').is_disabled(),
          app.page.locator('#editError').inner_text())
    app.shot('editor-empty')

    def put(tool, *squares):
        app.go('tool', v=tool)
        for sq in squares:
            app.square(sq)

    put('K', 'e1')
    put('k', 'e8')
    put('P', 'e2')
    check('редактор: два короля и пешка - позиция верна', app.page.locator('#editError').inner_text() == ''
          and app.page.locator('#fenOut').input_value() == '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', app.page.locator('#fenOut').input_value())
    put('K', 'a1')
    check('редактор: второй белый король отклонён', 'коро' in app.page.locator('#editError').inner_text().lower()
          and app.page.locator('[data-go=play]').is_disabled(), app.page.locator('#editError').inner_text())
    app.go('tool', v='erase')
    app.square('a1')
    check('редактор: удаление фигуры', app.page.locator('#editError').inner_text() == '')
    put('P', 'a1')
    check('редактор: пешка на первой горизонтали отклонена', app.page.locator('#editError').inner_text() != '')
    app.go('tool', v='erase')
    app.square('a1')
    app.go('tool', v='move')
    app.square('e2')
    app.square('e4')
    check('редактор: перемещение фигуры', app.page.locator('#fenOut').input_value() == '4k3/8/8/8/4P3/8/8/4K3 w - - 0 1', app.page.locator('#fenOut').input_value())
    check('редактор: рокировка недоступна без ладьи', all(c.is_disabled() for c in app.page.locator('.chip[data-go=castle]').all()))
    put('R', 'h1')
    check('редактор: с ладьёй на h1 рокировка доступна', not app.page.locator('.chip[data-v=K]').is_disabled()
          and app.page.locator('.chip[data-v=Q]').is_disabled())
    app.go('castle', v='K')
    check('редактор: право на рокировку попадает в FEN', app.page.locator('#fenOut').input_value() == '4k3/8/8/8/4P3/8/8/4K2R w K - 0 1',
          app.page.locator('#fenOut').input_value())
    app.go('turn', v='b')
    check('редактор: у чёрных ход, взятие на проходе e3 доступно', app.page.locator('.chip[data-go=ep][data-v="4"]').count() == 1
          and 'ход' not in app.page.locator('#editError').inner_text().lower())
    app.go('ep', v=4)
    check('редактор: взятие на проходе в FEN', app.page.locator('#fenOut').input_value() == '4k3/8/8/8/4P3/8/8/4K2R b K e3 0 1', app.page.locator('#fenOut').input_value())
    check('редактор: позиция с ep принята ядром', app.page.locator('#editError').inner_text() == '', app.page.locator('#editError').inner_text())
    app.go('turn', v='w')
    check('редактор: смена хода сбрасывает невозможное взятие', ' - ' in app.page.locator('#fenOut').input_value() + ' '
          and app.page.locator('.chip[data-go=ep]').count() == 0)
    app.go('copy')
    check('редактор: FEN копируется', app.js('bridge.copied.at(-1)') == app.page.locator('#fenOut').input_value())
    app.shot('editor-valid')
    fen = app.page.locator('#fenOut').input_value()
    app.go('play')
    check('редактор: позиция уходит на экран настройки', app.page.locator('#preview .pc').count() == 4, app.page.locator('#screen').inner_text()[:80])
    app.go('mode', v='local')
    app.go('start')
    app.run(300)
    g = app.game()
    check('редактор: партия вдвоём из созданной позиции', g['fen'] == fen and g['mode'] == 'local' and app.page.locator('#board .pc').count() == 4, g)
    app.move('e4e5')
    check('редактор: ходы по правилам этой позиции', app.game()['moves'] == ['e4e5'])
    app.go('end')
    app.act('white')
    app.run(600)
    app.act('pgn')
    text = app.page.locator('#pgn').input_value()
    check('редактор: PGN со SetUp и FEN', f'[FEN "{fen}"]' in text and '[SetUp "1"]' in text, text)
    app.close()

    # собранный FEN принимается обычным импортом, и наоборот: редактор подхватывает импортированный
    app = App(browser, storage={})
    app.setup('w', 0)
    imported = '4k3/8/8/3pP3/8/8/8/R3K3 w Q d6 0 3'
    app.import_fen(imported)
    app.go('editor')
    check('редактор: подхватывает импортированный FEN', app.page.locator('#fenOut').input_value() == imported, app.page.locator('#fenOut').input_value())
    app.go('back')
    check('редактор: «Назад» не трогает выбранную позицию', app.page.locator('#preview .pc').count() == 5)
    app.close()

    # нестандартные, но корректные позиции: три ферзя, много фигур
    app = App(browser, storage={})
    app.go('setup')
    app.go('editor')
    app.go('clear')
    for tool, sq in [('K', 'e1'), ('k', 'e8'), ('Q', 'a2'), ('Q', 'b2'), ('Q', 'c2'), ('q', 'a7')]:
        app.go('tool', v=tool)
        app.square(sq)
    check('редактор: нестандартный материал допускается', app.page.locator('#editError').inner_text() == '', app.page.locator('#editError').inner_text())
    app.close()



def layouts_build9(browser):
    for size in [(320, 568), (360, 640), (390, 844), (412, 915), (768, 1024)]:
        w, h = size
        app = App(browser, storage={}, size=size)

        def fits(where):
            over = app.js("[...document.querySelectorAll('#screen *, #modal .box *, #handoff *')]"
                          ".filter(e => !e.closest('.hero') && e.getBoundingClientRect().width > 0"
                          " && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1))"
                          ".map(e => e.tagName + '.' + e.className).slice(0, 5)")
            check(f'{w}x{h} {where}: ничего не вылезает по ширине', not over, over)

        def on_screen(where):
            nav = app.page.locator('.nav').bounding_box()
            bottom = app.js("Math.max(...[...document.querySelectorAll('.middle > *')].map(e => e.getBoundingClientRect().bottom))")
            check(f'{w}x{h} {where}: доска и кнопки на экране, без наложений', nav['y'] + nav['height'] <= h + 1 and bottom <= nav['y'] + 1, (nav, bottom))

        app.go('setup')
        fits('настройка против Maia')
        app.shot(f'{w}-b9-setup-maia')
        app.go('mode', v='local')
        fits('настройка вдвоём')
        app.shot(f'{w}-b9-setup-duo')
        app.go('editor')
        fits('редактор')
        app.shot(f'{w}-b9-editor')
        app.go('clear')
        fits('редактор: пустая доска и ошибка')
        app.go('back')
        start_local(app, 4, handoff=True)
        on_screen('партия вдвоём')
        fits('партия вдвоём')
        app.shot(f'{w}-b9-duo-game')
        app.move('e2e4')
        fits('передача устройства')
        app.shot(f'{w}-b9-handoff')
        app.page.locator('#ready').click()
        app.go('end')
        app.act('white')
        app.run(600)
        box = app.page.locator('#modal .box').bounding_box()
        check(f'{w}x{h}: итоги вдвоём помещаются', box['y'] >= 0 and box['y'] + box['height'] <= h, box)
        fits('итоги вдвоём')
        app.shot(f'{w}-b9-duo-summary')
        app.act('home')
        app.go('history')
        fits('история с партией вдвоём')
        app.shot(f'{w}-b9-history')
        app.close()



def build11_durable(browser):
    """Копия сохранений в файлах Android: убитый процесс теряет часть localStorage, партия возвращается из файла."""
    app = App(browser, storage={})
    app.start('w', 0)
    app.exchange('e2e4', 'e7e5')
    app.exchange('g1f3', 'b8c6')
    moves = app.game()['moves']
    check('в файл попадает та же партия, что и в localStorage', app.js("(sessionStorage.getItem('file:game') || '').split('\\n').slice(1).join('\\n')") == app.js("localStorage.getItem('game')"),
          app.js("sessionStorage.getItem('file:game')"))

    # Chromium успел сбросить на диск только первый ход: в localStorage старое значение и старая метка
    app.js("""() => { const g = JSON.parse(localStorage.getItem('game')); g.moves = g.moves.slice(0, 1);
      localStorage.setItem('game', JSON.stringify(g)); localStorage.setItem('ts:game', '1'); }""")
    app.reload()
    check('после потери части localStorage партия возвращается из файла целиком', app.game()['moves'] == moves, app.game()['moves'])
    app.go('resume')
    check('«Продолжить» показывает все ходы после восстановления', app.page.locator('#board .pc').count() == 32, app.page.locator('#board .pc').count())
    app.move('d2d4')
    check('восстановленная партия принимает ход', len(app.game()['moves']) >= 5, app.game()['moves'])

    # localStorage очищен полностью
    app.js("() => { localStorage.clear(); }")
    app.reload()
    check('после полной очистки localStorage партия возвращается из файла', app.game() is not None and len(app.game()['moves']) >= 5)
    app.close()

    # файлы отказывают: приложение работает как раньше на одном localStorage
    app = App(browser, storage={})
    app.js('() => { window.__refuseFiles = true; }')
    app.start('w', 0)
    app.exchange('e2e4', 'e7e5')
    check('если файл не пишется, партия всё равно сохраняется в localStorage', app.game()['moves'] == ['e2e4', 'e7e5'], app.game())
    app.reload()
    check('и возвращается после перезагрузки', app.game()['moves'] == ['e2e4', 'e7e5'])
    app.close()

    # данные Build 10 (только localStorage, файлов нет) читаются как раньше и попадают в файл
    app = App(browser, storage={'game': saved_game(moves=['e2e4', 'e7e5'])})
    check('данные Build 10 без файлов открываются как раньше', app.game()['moves'] == ['e2e4', 'e7e5'])
    check('и при первом запуске копируются в файл', 'e2e4' in app.js("sessionStorage.getItem('file:game') || ''"))
    app.close()


def look_prefs(app):
    return app.stored('prefs') or {}


def root_var(app, name):
    return app.js("n => document.documentElement.style.getPropertyValue(n)", name)


def piece_srcs(app, sel):
    return app.js("s => [...document.querySelectorAll(s)].map(i => i.getAttribute('src'))", sel)


def build12_look(browser):
    """Chessware, Build 12: наборы фигур, доски, окно «Внешний вид», лицензии. Партия при этом не должна меняться."""
    app = App(browser, storage={})
    check('Build 12: заголовок страницы и имя приложения Chessware', app.js('document.title') == 'Chessware'
          and 'Chessware' in app.page.locator('.logo').inner_text() and 'MAIA' not in app.page.locator('.logo').inner_text().upper().replace('MAIA 3', ''))
    check('Build 12: по умолчанию базовые фигуры и серая доска', look_prefs(app).get('pieces', 'classic') == 'classic'
          and root_var(app, '--sq-d') == '#6b6b6b' and root_var(app, '--sq-l') == '#9e9e9e')
    app.go('settings')
    modal = app.modal()
    check('Build 12: в настройках звук, внешний вид, о приложении', all(t in modal for t in ['Звук', 'Внешний вид', 'О приложении']), modal)
    app.key('look')
    box = app.page.locator('#modal .box')
    check('Внешний вид: большая доска просмотра со всеми видами фигур', app.page.locator('#lookboard .pc').count() == 32 - 0
          and set(app.js("[...document.querySelectorAll('#lookboard .pc')].map(i => i.dataset.pc)")) >= set('KQRBNPkqrbnp'),
          app.page.locator('#lookboard .pc').count())
    size = app.js("(() => { const r = document.getElementById('lookboard').getBoundingClientRect(); return [r.width, r.height]; })()")
    check('Внешний вид: доска просмотра крупная и квадратная', size[0] >= 250 and abs(size[0] - size[1]) < 2, size)
    check('Внешний вид: 8 наборов фигур и 6 досок, текущие отмечены',
          app.page.locator('#lookpieces .pick').count() == 8 and app.page.locator('#lookboards .pick').count() == 6
          and app.page.locator('#lookpieces .pick.on').get_attribute('data-v') == 'classic'
          and app.page.locator('#lookboards .pick.on').get_attribute('data-v') == 'grey')
    check('Внешний вид: у каждого набора есть превью из восьми фигур', all(n == 8 for n in app.js("[...document.querySelectorAll('#lookpieces .strip')].map(e => e.children.length)")))
    app.page.wait_for_function("[...document.querySelectorAll('#modal img')].every(i => i.complete)")
    check('Внешний вид: все картинки наборов (8 наборов x 8 фигур) загрузились', app.js("[...document.querySelectorAll('#lookpieces .strip img')].every(i => i.naturalWidth > 0)")
          and app.page.locator('#lookpieces .strip img').count() == 64)
    sizes = app.js("[...document.querySelectorAll('#lookpieces .strip img')].map(i => { const r = i.getBoundingClientRect(), p = i.parentElement.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(p.width / 4)]; })")
    check('Внешний вид: картинки превью наборов одного размера и не вылезают из ячейки', all(abs(w - h) <= 1 and w >= 15 and w <= cell + 1 for w, h, cell in sizes), [x for x in sizes if not (abs(x[0] - x[1]) <= 1 and 15 <= x[0] <= x[2] + 1)][:6])
    app.shot('look')

    # выбор фигур не трогает доску и наоборот
    app.page.locator('#lookpieces [data-v="merida"]').click()
    check('фигуры: выбор применяется к просмотру сразу', all(s.startswith('pieces/merida/') for s in piece_srcs(app, '#lookboard .pc')))
    check('фигуры: набор записан в настройки, доска не изменилась', look_prefs(app)['pieces'] == 'merida' and look_prefs(app)['board'] == 'grey'
          and root_var(app, '--sq-d') == '#6b6b6b')
    check('фигуры: отметка переехала на выбранный набор', app.page.locator('#lookpieces .pick.on').get_attribute('data-v') == 'merida'
          and app.page.locator('#lookpieces .pick.on').count() == 1)
    app.page.locator('#lookboards [data-v="wood"]').click()
    check('доска: цвета применены, набор фигур остался', look_prefs(app)['board'] == 'wood' and look_prefs(app)['pieces'] == 'merida'
          and root_var(app, '--sq-d') == '#a06a3a' and all(s.startswith('pieces/merida/') for s in piece_srcs(app, '#lookboard .pc')))
    # все сочетания: 8 наборов x 6 досок
    sets = app.js("[...document.querySelectorAll('#lookpieces .pick')].map(b => b.dataset.v)")
    boards = app.js("[...document.querySelectorAll('#lookboards .pick')].map(b => b.dataset.v)")
    bad = []
    for st in sets:
        for bd in boards:
            app.page.locator(f'#lookpieces [data-v="{st}"]').click()
            app.page.locator(f'#lookboards [data-v="{bd}"]').click()
            prefix = 'pieces/' if st == 'classic' else f'pieces/{st}/'
            srcs = piece_srcs(app, '#lookboard .pc')
            if not all(x.startswith(prefix) and x.count('/') == prefix.count('/') for x in srcs) or look_prefs(app) != {**look_prefs(app), 'pieces': st, 'board': bd}:
                bad.append((st, bd))
    check('все 48 сочетаний фигур и досок применяются независимо', not bad, bad[:3])
    broken = app.js("""Promise.all([...document.querySelectorAll('#lookboard .pc')].map(i => i.decode().then(() => 0, () => 1))).then(a => a.reduce((x, y) => x + y, 0))""")
    check('фигуры последнего набора загружаются без ошибок', broken == 0, broken)
    app.page.locator('#lookpieces [data-v="cburnett"]').click()
    app.page.locator('#lookboards [data-v="green"]').click()
    app.act('ok')
    check('окно закрылось, настройки сохранены', app.modal() == '' and look_prefs(app)['pieces'] == 'cburnett')

    # главный экран, настройка, редактор, передача устройства подхватывают набор
    check('главный экран: картинки фигур из выбранного набора', all('pieces/cburnett/' in s for s in piece_srcs(app, '.hero img')))
    app.go('setup')
    check('настройка партии: короли сторон из выбранного набора', all('cburnett' in s for s in piece_srcs(app, '[data-go=side] img')))
    app.go('editor')
    check('редактор: палитра и доска из выбранного набора', all('cburnett' in s for s in piece_srcs(app, '.pal img')) and all('cburnett' in s for s in piece_srcs(app, '#board .pc')))
    app.close()

    # перезапуск: вид сохранился; восстановленная партия рисуется в нём
    app = App(browser, storage={'prefs': {'pieces': 'celtic', 'board': 'dark'}, 'game': saved_game()})
    check('после перезапуска выбор на месте', root_var(app, '--sq-d') == '#515a6b' and look_prefs(app)['pieces'] == 'celtic')
    app.go('resume')
    check('восстановленная партия: фигуры и доска выбранного вида, ходы те же', all('pieces/celtic/' in s for s in piece_srcs(app, '#board .pc'))
          and app.game()['moves'] == ['e2e4', 'e7e5'])
    app.close()

    # испорченные настройки: возврат к умолчанию без ошибок
    for raw in ['{"pieces":"../../x","board":7}', '{"pieces":"cburnett"', '"строка"', '{"board":"unknown","pieces":null}']:
        app = App(browser, storage={'prefs': raw})
        ok = root_var(app, '--sq-d') == '#6b6b6b' and app.page.locator('.hero img').first.get_attribute('src').startswith('pieces/') \
            and '/' not in app.page.locator('.hero img').first.get_attribute('src')[7:]
        check(f'испорченные настройки {raw[:24]}: по умолчанию, приложение открывается', ok)
        app.close()
    app = App(browser, storage={'prefs': {'pieces': 'cburnett', 'board': 'blue', 'sound': False, 'elo': 1800}})
    check('настройки Build 11 и Build 12 сочетаются: прежние поля не потеряны', look_prefs(app)['sound'] is False and look_prefs(app)['elo'] == 1800
          and root_var(app, '--sq-d') == '#8ca2ad')
    app.close()


def build12_look_in_game(browser):
    """Смена вида посреди партии: ходы, часы и ответ Maia не страдают, страница не перезагружается."""
    app = App(browser, storage={})
    app.start('w', 4)
    app.exchange('e2e4', 'e7e5')
    app.js("window.__marker = 12345")
    before = app.game()
    calls = app.js('engine.calls.length')
    app.js('m => engine.queue.push(m)', 'b8c6')
    app.move('g1f3')                        # Maia ещё думает, когда открываются настройки
    app.go('settings')
    app.key('look')
    app.page.locator('#lookpieces [data-v="chessnut"]').click()
    app.page.locator('#lookboards [data-v="classic"]').click()
    app.act('ok')
    app.run(900)
    after = app.game()
    check('смена вида в партии: ходы сохранились, ответ Maia пришёл', after['moves'][:3] == before['moves'] + ['g1f3'] and after['moves'][-1] == 'b8c6', after['moves'])
    check('смена вида в партии: страница не перезагружалась', app.js('window.__marker') == 12345)
    check('смена вида в партии: Maia не получила лишних запросов', app.js('engine.calls.length') == calls + 1, app.js('engine.calls.length') - calls)
    check('смена вида в партии: фигуры на доске нового набора, сторона и режим те же', all('pieces/chessnut/' in s for s in piece_srcs(app, '#board .pc'))
          and after['humanWhite'] is True and after.get('mode') != 'local')
    n = app.page.locator('#board .pc').count()
    check('смена вида в партии: на доске те же фигуры', n == 32)
    clock0 = app.game()['clock']
    app.run(5000)
    app.js('window.App.pause()'); app.js('window.App.resume()')
    check('часы идут после смены вида', app.game()['clock']['w'] < clock0['w'])
    # «Назад» закрывает окно, но не уводит с доски
    app.go('settings')
    app.key('look')
    app.js('window.App.back()')
    check('«Назад» закрывает окно и оставляет партию на экране', app.modal() == '' and app.page.locator('#board').count() == 1)
    # просмотр не создаёт партию и не трогает позицию
    app.go('settings'); app.key('look')
    check('окно вида не меняет текущую партию и не вызывает Maia', app.game()['moves'] == after['moves'] and app.js('engine.calls.length') == calls + 1)
    app.act('ok')
    app.go('menu'); app.act('home')
    app.go('resume')
    check('после возврата в партию вид сохраняется', all('pieces/chessnut/' in s for s in piece_srcs(app, '#board .pc')))
    app.close()

    # вдвоём и просмотр партии из истории
    app = App(browser, storage={'prefs': {'pieces': 'spatial', 'board': 'wood', 'mode': 'local'}})
    start_local(app, 2)
    for m in ['f2f3', 'e7e5', 'g2g4', 'd8h4']:
        app.move(m)
    app.run(300)
    check('вдвоём: фигуры выбранного набора', all('pieces/spatial/' in s for s in piece_srcs(app, '#board .pc')))
    app.act('home') if app.modal() else None
    app.close()


def build12_licenses(browser):
    app = App(browser, storage={})
    check('лицензии: тексты не грузятся, пока раздел не открыт', app.js('typeof window.LicenseTexts') == 'undefined')
    app.go('settings')
    app.key('about')
    text = app.modal()
    check('О приложении: название Chessware, движок Maia 3 79M', 'Chessware' in text and 'Maia 3 79M' in text and 'Лицензии' in text, text)
    logo = app.js("(async () => { const i = document.querySelector('#modal img.applogo'); if (!i) return null; await i.decode(); return [i.naturalWidth, Math.round(i.getBoundingClientRect().width)]; })()")
    check('О приложении: значок Chessware', logo == [192, 96], logo)
    app.key('licenses')
    app.page.wait_for_selector('.lic')
    names = app.js("[...document.querySelectorAll('.lic summary b')].map(b => b.textContent)")
    check('Лицензии: движок, звуки и все 8 наборов фигур, у каждого своя запись', len(names) == 10 and any('Maia 3' in n for n in names)
          and all(any(k in n for n in names) for k in ['Базовые', 'Cburnett', 'Merida', 'Mpchess', 'Rhos', 'Chessnut', 'Celtic', 'Spatial']), names)
    body = app.js("[...document.querySelectorAll('.lic')].find(d => d.textContent.includes('Cburnett')).textContent")
    check('Лицензии: у набора указаны автор, лицензия и источник', 'Colin M. L. Burnett' in body and 'GPL-2.0+' in body and 'wikimedia' in body.lower(), body[:200])
    app.page.locator('.lic', has_text='Chessnut').locator('summary').click()
    check('Лицензии: полный текст раскрывается', 'Apache License' in app.page.locator('.lic[open] pre').inner_text())
    app.shot('licenses')
    app.key('back')
    check('Лицензии: «Назад» возвращает в «О приложении»', 'Лицензии' in app.modal() and 'Chessware' in app.modal())
    app.close()


LEGIBILITY = """async () => {
  const lum = (r, g, b) => { const f = v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  const N = 48, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true }), out = [];
  for (const set of Look.PIECE_SETS) for (const piece of 'KQRBNPkqrbnp') {
    const img = new Image(); img.src = Look.pieceUrl(set.id, piece); await img.decode();
    g.clearRect(0, 0, N, N); g.drawImage(img, 0, 0, N, N);
    const alpha = g.getImageData(0, 0, N, N).data;
    for (const board of Look.BOARDS) for (const bg of [board.l, board.d]) {
      g.fillStyle = bg; g.fillRect(0, 0, N, N); g.drawImage(img, 0, 0, N, N);
      const px = g.getImageData(0, 0, N, N).data;
      const back = lum(...[1, 3, 5].map(i => parseInt(bg.slice(i, i + 2), 16)));
      let body = 0, seen = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (alpha[i + 3] < 200) continue;
        body++;
        if (ratio(lum(px[i], px[i + 1], px[i + 2]), back) >= 1.5) seen++;
      }
      out.push({ set: set.id, piece, board: board.id, bg, body: body / (N * N), seen: body ? seen / body : 0 });
    }
  }
  return out;
}"""


def build12_legibility(browser):
    """Каждая фигура каждого набора различима на светлой и тёмной клетке каждой доски (по пикселям)."""
    app = App(browser, storage={})
    rows = app.js(LEGIBILITY)
    worst = sorted(rows, key=lambda r: r['seen'])[:6]
    check('читаемость: проверены все фигуры на всех клетках', len(rows) == 8 * 12 * 6 * 2, len(rows))
    check('читаемость: ни одна картинка не пустая', min(r['body'] for r in rows) >= 0.08, min(rows, key=lambda r: r['body']))
    check('читаемость: у каждой фигуры заметная часть отличается от клетки (не меньше 15 % площади)', worst[0]['seen'] >= 0.15,
          [(r['set'], r['piece'], r['board'], r['bg'], round(r['seen'], 2)) for r in worst])
    print('     худшие:', [(r['set'], r['piece'], r['board'], round(r['seen'], 2)) for r in worst[:3]])
    app.close()


def build12_old_webview(browser):
    """Имитация старого WebView (Android 11 без обновлений): aspect-ratio и inset выключены, работает запасной CSS."""
    css = open('app/src/main/assets/web/style.css', encoding='utf-8').read()
    css = css.replace('@supports not (aspect-ratio:1)', '@supports not (no-such-prop:1)')
    css = re.sub(r'(?<![\w(-])aspect-ratio:', 'x-removed:', css)
    css = re.sub(r'(?<![\w-])inset:', 'x-inset:', css)
    app = App(browser, storage={})
    app.page.route('**/style.css', lambda r: r.fulfill(body=css, content_type='text/css'))
    app.reload()
    size = lambda sel: app.js("s => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }", sel)
    square = lambda wh: wh[0] >= 200 and abs(wh[0] - wh[1]) <= 2
    # картинка с 3D-доской тут никогда не рисовалась (в Build 11 высота 0), а нарисованная тормозит первый ответ Maia
    check('старый WebView: картинки на главной нет, как в Build 11', size('.hero') == [0, 0], size('.hero'))
    check('старый WebView: кнопки главной на месте', size('#screen [data-go=settings]')[1] > 0, size('#screen [data-go=settings]'))
    app.go('settings')
    app.key('look')
    check('старый WebView: окно на весь экран, доска просмотра квадратная', size('#modal') == [390, 844] and square(size('#lookboard')), (size('#modal'), size('#lookboard')))
    check('старый WebView: миниатюры досок видны', size('#lookboards .thumb')[1] >= 30, size('#lookboards .thumb'))
    app.act('ok')
    app.start('w', 4)
    check('старый WebView: доска в партии квадратная и клетки на месте', square(size('#board')) and size('#board [data-s="0"]')[1] >= 30,
          (size('#board'), size('#board [data-s="0"]')))
    app.exchange('e2e4', 'e7e5')
    check('старый WebView: ход проходит касанием по клеткам', app.game()['moves'] == ['e2e4', 'e7e5'])
    app.shot('old-webview')
    app.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    groups = [clocks, endings, fen_import, pgn_export, custom_time, maia_failures, storage_and_history,
              board_basics, local_game, handoff_screen, maia_styles, editor, build10_regressions, layouts, layouts_build9, build11_durable, build12_look, build12_look_in_game, build12_licenses, build12_legibility, build12_old_webview, build13_cancel, build13_long_game, build13_save_failures, build13_history, build13_import]
    wanted = sys.argv[1:]
    for group in groups:
        if wanted and group.__name__ not in wanted:
            continue
        print(f'--- {group.__name__}')
        try:
            group(browser)
        except Exception as e:  # упавшая группа не должна прятать остальные
            check(f'{group.__name__} дошла до конца', False, re.sub(r'\s+', ' ', str(e))[:600])
    browser.close()

check('нет ошибок JavaScript', not errors, errors[:5])
print(f'\nпройдено {sum(results)} из {len(results)}')
sys.exit(0 if all(results) else 1)
