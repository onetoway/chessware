"""Раскладывает логотип Chessware (branding/chessware-logo.png) по форматам Android.

Запуск из корня репозитория: python3 tools/make_logo.py   (нужен Pillow)

Рисунок не меняется: только обрезка по плитке, прозрачность вокруг неё, поля и уменьшение.
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "app/src/main/res"
LEFT, TOP, RIGHT, BOTTOM = 78, 78, 1173, 1173   # плитка значка на исходной картинке
RADIUS = 240                                    # скругление плитки
BASE = (27, 27, 31)                             # тёмный цвет плитки (#1b1b1f) для полей
# слой адаптивной иконки (108dp) в пикселях оригинала: конь целиком внутри безопасного круга 66dp
LAYER = 1665


def rounded(size, box, radius):
    """Сглаженная маска скруглённого прямоугольника."""
    k = 4
    mask = Image.new("L", (size[0] * k, size[1] * k), 0)
    ImageDraw.Draw(mask).rounded_rectangle([v * k for v in box], radius * k, fill=255)
    return mask.resize(size, Image.LANCZOS)


def save(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, optimize=True)
    print(path.relative_to(ROOT), image.size)


def main():
    source = Image.open(ROOT / "branding/chessware-logo.png").convert("RGB")

    # плитка с прозрачными углами: заставка и «О приложении»
    tile = source.convert("RGBA")
    tile.putalpha(rounded(source.size, (LEFT, TOP, RIGHT, BOTTOM), RADIUS))
    tile = tile.crop((LEFT, TOP, RIGHT, BOTTOM))
    save(tile.resize((192, 192), Image.LANCZOS), ROOT / "app/src/main/assets/web/logo.png")
    save(tile.resize((384, 384), Image.LANCZOS), RES / "drawable-xxhdpi/splash_logo.png")

    # слой адаптивной иконки: плитка без светлой кромки по краю, вокруг поля того же тёмного цвета
    inner = rounded(source.size, (LEFT + 8, TOP + 8, RIGHT - 8, BOTTOM - 8), RADIUS - 8)
    layer = Image.new("RGB", (LAYER, LAYER), BASE)
    offset = (LAYER - (LEFT + RIGHT)) // 2
    layer.paste(source, (offset, offset), inner)
    save(layer.resize((432, 432), Image.LANCZOS), RES / "mipmap-xxxhdpi/ic_launcher_art.png")


if __name__ == "__main__":
    main()
