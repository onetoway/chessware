"""Собирает адаптивную иконку (фон, конь, монохромный слой) в res/drawable.

Запуск из корня репозитория: python3 tools/make_icon.py [preview.svg]

Контуры заданы в координатах исходной картинки 1254x1254, где плитка значка
занимает квадрат с центром (626, 626) и стороной 1094.
"""
import sys
from pathlib import Path

RES = Path(__file__).resolve().parent.parent / "app/src/main/res"
# плитка ложится на видимые 72dp из 108dp слоя
SCALE = 72 / 1094
SHIFT = 54 - 626 * SCALE

BACK, TILE = "#1b1b1f", "#34343a"
LINE, FILL, SHADE, LIGHT = "#0e0e11", "#f0f0f2", "#d1d0d4", "#ffffff"

HEAD = ("M437 840C438 780 455 735 490 686C525 638 580 598 612 560C634 534 648 500 650 473"
        "C628 500 598 516 560 518C522 518 500 520 478 537C455 555 440 589 403 589"
        "C380 588 366 572 357 540C351 518 349 500 351 488C353 476 362 470 378 460"
        "C410 438 435 412 458 380C485 344 508 317 549 301L549 226C585 240 620 268 636 296L642 316"
        "C644 296 640 280 630 264C745 278 846 376 846 512C846 575 825 620 805 665"
        "C792 698 785 725 785 752C785 790 795 820 811 841L805 844L468 844L441 848Z")
COLLAR = "M442 873H805C828 873 839 890 839 910Q839 923 826 923H421Q408 923 408 910C408 890 420 873 442 873Z"
FOOT = ("M412 946H846C870 946 883 964 883 985V1012Q883 1024 871 1024H383Q371 1024 371 1012V985"
        "C371 964 388 946 412 946Z")
EYE = "M508 419L515 388Q517 381 526 378L588 353C583 372 576 390 564 398C550 405 525 413 508 419Z"
NOSTRIL = "M377 510C377 498 383 492 393 490C390 500 385 506 377 510Z"
PARTS = [
    (HEAD, "M636 280C700 305 750 370 750 470C750 570 643 720 643 795C643 820 648 834 656 844V870H900V250H630Z"),
    (COLLAR, "M660 871C700 875 712 900 714 925H900V865Z"),
    (FOOT, "M700 944C742 950 762 975 759 1030H900V940Z"),
]


def tiles():
    """Светлые клетки с наклоном, как на картинке: (колонка, ряд)."""
    cols = [25, 260, 485, 707, 933, 1170, 1405]   # x границ на высоте y = 556
    rows = [82, 330, 556, 762, 964, 1172]
    x = lambda col, y: round(cols[col] - 0.315 * (y - 556))
    for col, row in [(3, 0), (4, 1), (1, 2), (3, 2), (0, 3), (4, 3), (1, 4)]:
        top, bottom = rows[row], rows[row + 1]
        yield (f"M{x(col, top)} {top}L{x(col + 1, top)} {top}"
               f"L{x(col + 1, bottom)} {bottom}L{x(col, bottom)} {bottom}Z")


def path(d, fill="#00000000", extra=""):
    return f'<path android:fillColor="{fill}" android:pathData="{d}"{extra}/>'


def vector(body):
    return ('<?xml version="1.0" encoding="utf-8"?>\n'
            '<!-- собрано tools/make_icon.py -->\n'
            '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
            '    android:width="108dp" android:height="108dp"\n'
            '    android:viewportWidth="108" android:viewportHeight="108">\n'
            f'{body}\n</vector>\n')


def placed(items):
    return (f'<group android:scaleX="{SCALE:.6f}" android:scaleY="{SCALE:.6f}" '
            f'android:translateX="{SHIFT:.4f}" android:translateY="{SHIFT:.4f}">\n'
            + "\n".join(items) + "\n</group>")


def background():
    return vector(path("M0 0H108V108H0Z", BACK) + "\n" + placed([path(d, TILE) for d in tiles()]))


def foreground():
    outline = f' android:strokeColor="{LINE}" android:strokeWidth="58" android:strokeLineJoin="round"'
    items = [path(d, LINE, outline) for d, _ in PARTS]
    for d, shade in PARTS:
        # блик: белая подложка, поверх та же форма со сдвигом, затем тень справа
        items.append(f'<group><clip-path android:pathData="{d}"/>{path(d, LIGHT)}'
                     f'<group android:translateX="15" android:translateY="9">{path(d, FILL)}</group>'
                     f'{path(shade, SHADE)}</group>')
    items += [path(EYE, LINE), path(NOSTRIL, LINE)]
    return vector(placed(items))


def monochrome():
    """Силуэт для тематических значков: цвет подставит система, глаз остаётся дыркой."""
    items = [path(HEAD + EYE, "#ffffff", ' android:fillType="evenOdd"'),
             path(COLLAR, "#ffffff"), path(FOOT, "#ffffff")]
    return vector(placed(items))


def preview():
    """Та же картинка в SVG, чтобы посмотреть без Android."""
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">'
           f'<rect width="108" height="108" fill="{BACK}"/>'
           f'<g transform="translate({SHIFT} {SHIFT}) scale({SCALE})">']
    out += [f'<path d="{d}" fill="{TILE}"/>' for d in tiles()]
    out += [f'<path d="{d}" fill="{LINE}" stroke="{LINE}" stroke-width="58" stroke-linejoin="round"/>'
            for d, _ in PARTS]
    for i, (d, shade) in enumerate(PARTS):
        out.append(f'<clipPath id="c{i}"><path d="{d}"/></clipPath><g clip-path="url(#c{i})">'
                   f'<path d="{d}" fill="{LIGHT}"/><path d="{d}" fill="{FILL}" transform="translate(15 9)"/>'
                   f'<path d="{shade}" fill="{SHADE}"/></g>')
    out += [f'<path d="{d}" fill="{LINE}"/>' for d in (EYE, NOSTRIL)]
    return "".join(out) + "</g></svg>\n"


if __name__ == "__main__":
    (RES / "drawable").mkdir(parents=True, exist_ok=True)
    for name, content in [("background", background()), ("foreground", foreground()),
                          ("monochrome", monochrome())]:
        (RES / f"drawable/ic_launcher_{name}.xml").write_text(content)
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(preview())
    print("слои иконки записаны в", RES / "drawable")
