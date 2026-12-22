"""Собирает 12 SVG фигур в assets/web/pieces.

Запуск из корня репозитория: python3 tools/make_pieces.py

Координаты общие для всего комплекта: x = 0 это ось фигуры, y = 0 это линия основания.
Один viewBox на всех, поэтому относительные размеры фигур сохраняются.
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "app/src/main/assets/web/pieces"
VIEW_BOX = "-165 -312 330 330"
STROKE = 6.5

# fill: основной цвет, shade: тень справа, light: блик по левому краю, line: контур
COLORS = {
    "w": dict(fill="#f6f6f7", shade="#dededf", light=None, line="#262628"),
    "b": dict(fill="#4c4c51", shade="#3d3d42", light="#77777d", line="#131315"),
}


def base(half, top=-36, arch=0):
    c = half - 6
    return (f"M{-c} 0H{c}Q{half} 0 {half} -6V-16C{half} -28 {half - 6} {top} {half - 18} {top}"
            f"Q0 {top - arch} {18 - half} {top}C{6 - half} {top} {-half} -28 {-half} -16V-6Q{-half} 0 {-c} 0Z")


def neck(half, top, bend=-80):
    """Расширяющаяся книзу ножка пешки, слона, ферзя и короля."""
    return (f"M-60 -36Q-67 -36 -63 -43C-42 -63 {-half} {bend} {-half} {top}"
            f"H{half}C{half} {bend} 42 -63 63 -43Q67 -36 60 -36Z")


def collar(half, top, bottom):
    r = (bottom - top) / 2
    a = half - r
    return f"M{-a} {top}H{a}A{r} {r} 0 0 1 {a} {bottom}H{-a}A{r} {r} 0 0 1 {-a} {top}Z"


def neck_shade(top):
    return f"M-22 {top - 4}C2 {top + 2} 9 {top + 14} 9 {top + 32}C9 -62 11 -46 22 -34H90V{top - 4}Z"


def collar_shade(top, bottom):
    return f"M14 {top - 4}C24 {top + 10} 16 {bottom - 3} -4 {bottom}V{bottom + 6}H70V{top - 4}Z"


BASE = (base(76), "M10 -40C30 -34 36 -22 32 4H90V-40Z")


def pawn():
    head = "M-44.5 -176A44.5 44.5 0 1 1 44.5 -176A44.5 44.5 0 1 1 -44.5 -176Z"
    return [
        (head, "M28 -214C42 -180 14 -142 -30 -146V-120H60V-214Z"),
        BASE,
        (neck(28, -113), neck_shade(-113)),
        (collar(48, -138, -112), collar_shade(-138, -112)),
    ], ""


def rook():
    body = ("M-70 -40Q-79 -41 -73 -50C-55 -79 -46 -108 -46 -140C-46 -155 -47 -163 -49 -176H47"
            "C45 -163 45 -155 45 -140C45 -108 54 -79 72 -50Q78 -41 69 -40Q0 -45 -70 -40Z")
    top = ("M-64 -238H-36Q-31 -238 -31 -233V-219H-21V-233Q-21 -238 -16 -238H15Q20 -238 20 -233V-219H30"
           "V-233Q30 -238 35 -238H63Q71 -238 70 -231L67 -187Q66 -174 53 -174H-54Q-67 -174 -68 -187"
           "L-71 -231Q-72 -238 -64 -238Z")
    return [
        (base(82.5, -38, 4), "M14 -46C36 -36 44 -22 40 4H95V-46Z"),
        (body, "M-28 -178C6 -172 26 -150 27 -118C29 -84 30 -56 40 -38H90V-178Z"),
        (top, "M46 -242C45 -205 46 -182 30 -170H80V-242Z"),
    ], ""


def knight(c):
    horse = ("M-68 -39Q-77 -39 -73 -49C-62 -80 -48 -104 -25 -126C-10 -140 2 -150 7 -167"
             "C1 -153 -7 -150 -17 -150C-25 -150 -33 -156 -41 -147C-50 -137 -53 -131 -63 -131"
             "C-76 -132 -86 -149 -85 -164C-84 -171 -81 -174 -78 -178L-42 -219Q-35 -227 -26 -230"
             "L-25 -249Q-24 -256 -17 -253C-10 -250 -4 -246 1 -242C42 -237 75 -203 75 -159"
             "C75 -128 64 -105 64 -80C64 -62 68 -55 74 -47Q77 -39 68 -39Z")
    details = (f'<path d="M-32 -191C-27 -199 -24 -202 -18 -204L-8 -207C-12 -200 -16 -193 -24 -192Z" '
               f'fill="{c["line"]}" stroke="{c["line"]}" stroke-width="2.5" stroke-linejoin="round"/>'
               f'<path d="M0 -241C5 -236 7 -231 6 -224" fill="none" stroke="{c["line"]}" '
               f'stroke-width="3" stroke-linecap="round"/>')
    return [
        (base(79), "M14 -40C34 -34 40 -22 36 4H90V-40Z"),
        (horse, "M2 -246C30 -229 46 -205 46 -175C46 -140 14 -102 14 -68C14 -54 18 -46 28 -36H95V-256Z"),
    ], details


def bishop(c):
    # шарик и голова одним контуром, чтобы внутри не было лишней линии
    head = ("M-34 -127C-47 -138 -54 -153 -54 -170C-54 -196 -34 -218 -11 -234A18 18 0 1 1 11 -234"
            "C34 -218 53 -196 53 -170C53 -153 46 -138 33 -127Z")
    slit = (f'<path d="M7 -237C-2 -212 -10 -188 -13 -169C-15 -156 1 -156 2 -169C5 -190 10 -210 17 -231L12 -236Z" '
            f'fill="{c["line"]}" stroke="{c["line"]}" stroke-width="2" stroke-linejoin="round"/>')
    return [
        (head, "M14 -235C40 -205 44 -175 31 -153C20 -136 8 -131 -6 -129V-110H70V-245Z"),
        BASE,
        (neck(32, -105, -77), neck_shade(-105)),
        (collar(50, -129, -103), collar_shade(-129, -103)),
    ], slit


def queen():
    crown = ("M-39 -143L-59 -211A20 20 0 1 1 -38 -220L-25 -207C-21 -221 -16 -232 -11 -238"
             "A23 23 0 1 1 11 -238C16 -232 21 -221 25 -207L38 -220A20 20 0 1 1 59 -211L39 -143Z")
    return [
        (crown, "M4 -140V-237C13 -242 20 -256 15 -281H28V-215L25 -203L40 -218C56 -212 71 -224 68 -242H90V-140Z"),
        BASE,
        (neck(32, -116), neck_shade(-116)),
        (collar(50, -141, -115), collar_shade(-141, -115)),
    ], ""


def king():
    cross = ("M-13 -287Q-13 -292 -8 -292H8Q13 -292 13 -287V-274H27Q32 -274 32 -269V-256Q32 -251 27 -251H13"
             "V-222H-13V-251H-27Q-32 -251 -32 -256V-269Q-32 -274 -27 -274H-13Z")
    heart = ("M-48 -142C-62 -158 -78 -175 -78 -196C-78 -219 -60 -234 -37 -234C-21 -234 -6 -226 0 -214"
             "C6 -226 21 -234 37 -234C60 -234 77 -219 77 -196C77 -175 62 -158 48 -142Z")
    return [
        (cross, "M5 -296H40V-220H5Z"),
        (heart, "M1 -138V-186C1 -208 16 -224 37 -224C52 -224 65 -217 72 -208H90V-138Z"),
        BASE,
        (neck(36, -116, -84), neck_shade(-116)),
        (collar(56.5, -141, -115), collar_shade(-141, -115)),
    ], ""


def svg(color, piece):
    c = COLORS[color]
    builder = {"P": pawn, "R": rook, "N": knight, "B": bishop, "Q": queen, "K": king}[piece]
    parts, details = builder(c) if piece in "NB" else builder()
    body = []
    for i, (shape, shade) in enumerate(parts):
        body.append(f'<defs><path id="p{i}" d="{shape}"/><clipPath id="c{i}"><use href="#p{i}"/></clipPath></defs>')
        if c["light"]:
            # блик: светлая подложка, поверх неё та же форма со сдвигом вправо и вниз
            body.append(f'<use href="#p{i}" fill="{c["light"]}"/><g clip-path="url(#c{i})">'
                        f'<use href="#p{i}" x="8" y="5" fill="{c["fill"]}"/>')
        else:
            body.append(f'<use href="#p{i}" fill="{c["fill"]}"/><g clip-path="url(#c{i})">')
        body.append(f'<path d="{shade}" fill="{c["shade"]}"/></g>')
        body.append(f'<use href="#p{i}" fill="none" stroke="{c["line"]}" stroke-width="{STROKE}" '
                    f'stroke-linejoin="round"/>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VIEW_BOX}">'
            f'{"".join(body)}{details}</svg>\n')


if __name__ == "__main__":
    for color in COLORS:
        for piece in "PRNBQK":
            (OUT / f"{color}{piece}.svg").write_text(svg(color, piece))
    print("12 фигур записаны в", OUT)
