"""Измерительный аудит интерфейса: размеры нажимаемых элементов, обрезанный текст, выход за экран.

    python3 tools/web/ux_audit.py           # DevServer уже слушает 127.0.0.1:8765
Печатает находки; код возврата 1, если есть находки уровня «ошибка».
Размеры: пять телефонных портретных, плюс широкий планшет и альбомная ориентация (Android 16 на
экранах от 600 dp игнорирует запрет поворота).
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('URL', 'http://127.0.0.1:8765/')

# e2e.py выполняет проверки при импорте, поэтому берём только то, что нужно, из его текста
SRC = open(os.path.join(os.path.dirname(__file__), 'e2e.py'), encoding='utf-8').read()
BRIDGE = SRC.split('BRIDGE = r"""')[1].split('"""')[0]
URL = os.environ['URL']
PGN_FILE = SRC.split('PGN_FILE = """')[1].split('"""')[0]

SIZES = [(320, 568), (360, 640), (390, 844), (412, 915), (768, 1024), (844, 390), (1024, 768), (390, 420)]   # последний: разделённый экран
MIN_TARGET = 40          # px: минимум для нажимаемого элемента (рекомендация Android 48 dp, берём с запасом на плотность)

MEASURE = r"""
() => {
  const out = { overflowX: document.documentElement.scrollWidth > innerWidth + 1, small: [], outside: [], clipped: [], unnamed: [] };
  const vis = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[hidden]'); };
  const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ').join('.') : '')
    + (e.dataset && e.dataset.go ? '[go=' + e.dataset.go + (e.dataset.v ? ':' + e.dataset.v : '') + ']' : '');
  for (const e of document.querySelectorAll('button, input, textarea, [data-go]')) {
    if (!vis(e) || e.closest('.hero') || e.matches('.sq')) continue;
    const r = e.getBoundingClientRect();
    if (e.tagName === 'BUTTON' && !(e.getAttribute('aria-label') || e.textContent.trim() || e.querySelector('img[alt]:not([alt=""])'))) out.unnamed.push(name(e));
    if (e.matches('.retry')) continue;   // низкая строка, область нажатия расширена ::after до 46 px
    if (e.matches('.pal') && innerWidth < 360) continue;   // плотная палитра 7×2: на 320 px клетка 35 px, осознанно
    if (Math.min(r.width, r.height) < %d) out.small.push({ el: name(e), w: Math.round(r.width), h: Math.round(r.height), text: (e.innerText || e.getAttribute('aria-label') || '').slice(0, 20) });
  }
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e) || e.closest('.hero') || e.matches('.pc, .slide')) continue;
    const r = e.getBoundingClientRect();
    if (r.right > innerWidth + 1 || r.left < -1) out.outside.push(name(e));
    const s = getComputedStyle(e);
    if (e.children.length === 0 && e.innerText && e.scrollWidth > e.clientWidth + 1 && s.overflow !== 'visible') out.clipped.push(name(e) + ' «' + e.innerText.slice(0, 24) + '»');
  }
  out.unnamed = [...new Set(out.unnamed)].slice(0, 8); out.small = out.small.slice(0, 12); out.outside = [...new Set(out.outside)].slice(0, 8); out.clipped = [...new Set(out.clipped)].slice(0, 8);
  return out;
}
""" % MIN_TARGET

findings = []


def measure(page, size, where):
    m = page.evaluate(MEASURE)
    label = f'{size[0]}x{size[1]} {where}'
    if m['overflowX']:
        findings.append(('ошибка', label, 'горизонтальная прокрутка'))
    for key, title, level in [('small', 'мелкий элемент', 'ошибка'), ('outside', 'вылезает за экран', 'ошибка'),
                              ('clipped', 'обрезанный текст', 'замечание'), ('unnamed', 'кнопка без имени для диктора', 'ошибка')]:
        for item in m[key]:
            findings.append((level, label, f'{title}: {json.dumps(item, ensure_ascii=False)}'))


def game_layout(page, size, where):
    """Партия: доска не меньше 200 px, строки игроков и кнопки не наезжают на неё и не уходят за экран."""
    m = page.evaluate("""(() => { const r = s => document.querySelector(s).getBoundingClientRect();
        const b = r('#board'), over = s => { const o = r(s); return o.left < b.right - 1 && o.right > b.left + 1 && o.top < b.bottom - 1 && o.bottom > b.top + 1; };
        return { side: Math.round(b.width), over: ['#top', '#bottom', '#status', '.nav', '.bar'].filter(over),
          below: ['#top', '#bottom', '.nav'].filter(s => r(s).bottom > innerHeight + 1),
          gap: Math.round(r('#bottom .clock').right - b.right) }; })()""")
    label = f'{size[0]}x{size[1]} {where}'
    if m['side'] < 200:
        findings.append(('ошибка', label, f"доска всего {m['side']} px"))
    if m['over'] or m['below']:
        findings.append(('ошибка', label, f"наезжает на доску: {m['over']}, ниже экрана: {m['below']}"))
    if size[0] > size[1] and size[1] > 600 and m['gap'] > 40:
        findings.append(('ошибка', label, f"часы на {m['gap']} px в стороне от доски"))


def run(browser, size):
    ctx = browser.new_context(viewport={'width': size[0], 'height': size[1]})
    page = ctx.new_page()
    page.add_init_script(BRIDGE)
    page.goto(URL)
    page.evaluate("localStorage.clear()")
    long_name = [{'id': 1, 'number': 1, 'moves': ['e2e4', 'e7e5'], 'humanWhite': True, 'elo': 2600, 'style': 'experimental',
                  'result': 'loss', 'reason': 'time_material', 'time': '180 + 180', 'base': 10800, 'inc': 180, 'fen': ''},
                 {'id': 2, 'number': 2, 'moves': ['e2e4'], 'humanWhite': True, 'elo': 600, 'mode': 'local', 'result': 'win',
                  'reason': 'resign', 'time': '3 + 2', 'base': 180, 'inc': 2, 'fen': ''}]
    page.evaluate('h => localStorage.setItem("history", JSON.stringify(h))', long_name)
    page.reload()
    click = lambda sel: page.locator(sel).first.click()
    measure(page, size, 'главная')
    cut = page.evaluate("""(() => { const h = document.querySelector('.hero'); if (!h) return 0; const b = h.getBoundingClientRect().bottom;
        return Math.round(Math.max(0, ...[...h.querySelectorAll('img')].map(i => i.getBoundingClientRect().bottom - b))); })()""")
    if cut > 2:
        findings.append(('ошибка', f'{size[0]}x{size[1]} главная', f'фигуры на картинке обрезаны снизу на {cut} px'))
    # Build 12: настройки, внешний вид, о приложении, лицензии
    click('#screen [data-go=settings]')
    measure(page, size, 'настройки')
    page.locator('#modal [data-k=look]').click()
    page.wait_for_function("[...document.images].every(i => i.complete)")
    measure(page, size, 'внешний вид')
    side = page.evaluate("(() => { const r = document.getElementById('lookboard').getBoundingClientRect(); return [r.width, r.height]; })()")
    if side[0] < 240 or abs(side[0] - side[1]) > 2:
        findings.append(('ошибка', f'{size[0]}x{size[1]} внешний вид', f'доска просмотра {side}'))
    page.locator('#modal [data-k=back]').click()
    page.locator('#modal [data-k=about]').click()
    measure(page, size, 'о приложении')
    page.locator('#modal [data-k=licenses]').click()
    page.wait_for_selector('.lic')
    page.locator('.lic summary').first.click()
    measure(page, size, 'лицензии')
    page.locator('#modal [data-a=ok]').click()
    click('[data-go=setup]')
    measure(page, size, 'настройка против Maia')
    click('[data-go=time][data-v=custom]')
    measure(page, size, 'настройка: свой контроль')
    click('[data-go=mode][data-v=local]')
    click('[data-go=handoff]')
    measure(page, size, 'настройка вдвоём')
    click('[data-go=editor]')
    measure(page, size, 'редактор')
    page.locator('[data-go=clear]').click()
    measure(page, size, 'редактор: пустая доска')
    page.locator('[data-go=back]').click()
    click('[data-go=fen]')
    measure(page, size, 'окно FEN')
    page.locator('#modal [data-a=cancel]').click()
    click('[data-go=start]')
    measure(page, size, 'партия вдвоём')
    game_layout(page, size, 'партия вдвоём')
    page.locator('#board [data-s="12"]').click()
    page.locator('#board [data-s="28"]').click()
    measure(page, size, 'передача устройства')
    page.locator('#ready').click()
    game_layout(page, size, 'партия после хода')
    page.evaluate("document.body.classList.add('unsaved')")
    game_layout_unsaved = page.evaluate("Math.round(document.getElementById('board').getBoundingClientRect().width)")
    if game_layout_unsaved < 160:
        findings.append(('ошибка', f'{size[0]}x{size[1]} партия с предупреждением', f'доска всего {game_layout_unsaved} px'))
    if page.evaluate("document.querySelector('.nav').getBoundingClientRect().bottom > innerHeight + 1"):
        findings.append(('ошибка', f'{size[0]}x{size[1]} партия с предупреждением', 'кнопки ниже экрана'))
    page.evaluate("document.body.classList.remove('unsaved')")
    click('[data-go=menu]')
    measure(page, size, 'меню партии')
    page.locator('#modal [data-a=close]').click()
    click('[data-go=end]')
    measure(page, size, 'кто сдаётся')
    page.locator('#modal [data-a=white]').click()
    page.wait_for_timeout(600)
    measure(page, size, 'итоги вдвоём')
    page.locator('#modal [data-a=pgn]').click()
    measure(page, size, 'окно PGN')
    page.locator('#modal [data-a=close]').click()
    page.locator('#modal [data-a=home]').count() and page.locator('#modal [data-a=home]').click()
    page.evaluate("App.back()")
    click('[data-go=history]')
    measure(page, size, 'история')
    page.locator('[data-go=open]').first.click()
    measure(page, size, 'просмотр партии')
    click('[data-go=delete]')
    measure(page, size, 'подтверждение удаления')
    page.locator('#modal [data-a=no]').click()
    # Build 13: импорт PGN с длинными именами и разбор ошибки
    click('[data-go=history]')
    page.evaluate('t => { bridge.file = t; }', PGN_FILE.replace('Смирнов', 'Константинопольский-Задунайский Владислав Всеволодович'))
    click('[data-go=import]')
    page.wait_for_selector('#modal [data-a=import]')
    measure(page, size, 'окно импорта')
    page.locator('#modal [data-a=import]').click()
    measure(page, size, 'история: из PGN')
    page.locator('[data-go=open]').last.click()
    click('[data-go=last]')
    measure(page, size, 'просмотр импортированной')
    side = page.evaluate("document.getElementById('board').getBoundingClientRect().width")
    if side < 200:
        findings.append(('ошибка', f'{size[0]}x{size[1]} просмотр импортированной', f'доска всего {side} px'))
    ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for size in SIZES:
        try:
            run(browser, size)
        except Exception as e:
            findings.append(('ошибка', f'{size[0]}x{size[1]}', f'сценарий оборвался: {str(e)[:300]}'))
    browser.close()

seen = set()
for level, where, what in findings:
    line = f'{level:9} {where}: {what}'
    if line not in seen:
        seen.add(line)
        print(line)
print(f'\nнаходок: {len(seen)}, из них ошибок: {sum(1 for l in seen if l.startswith("ошибка"))}')
sys.exit(1 if any(l.startswith('ошибка') for l in seen) else 0)
