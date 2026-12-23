"""Собирает монохромный слой иконки (для значков «в цвет темы») в res/drawable.

Цветную иконку и заставку из оригинала логотипа делает tools/make_logo.py.

Запуск из корня репозитория: python3 tools/make_icon.py

Контуры заданы в координатах исходной картинки 1254x1254, где плитка значка
занимает квадрат с центром (626, 626) и стороной 1094.
"""
from pathlib import Path

RES = Path(__file__).resolve().parent.parent / "app/src/main/res"
# плитка ложится на видимые 72dp из 108dp слоя
SCALE = 72 / 1094
SHIFT = 54 - 626 * SCALE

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


def path(d, fill, extra=""):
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


def monochrome():
    """Силуэт для тематических значков: цвет подставит система, глаз остаётся дыркой."""
    items = [path(HEAD + EYE, "#ffffff", ' android:fillType="evenOdd"'),
             path(COLLAR, "#ffffff"), path(FOOT, "#ffffff")]
    return vector(placed(items))


def main():
    (RES / "drawable/ic_launcher_monochrome.xml").write_text(monochrome())


if __name__ == "__main__":
    main()
