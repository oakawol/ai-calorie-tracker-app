"""Generate full-bleed pixel app icons for every theme.

The board fills the whole 1024x1024 canvas edge to edge (no cream/white
margins), while the apple, leaves and rivets stay inside the safe area so
iOS rounded-corner masking and Android adaptive-icon cropping never cut
them. Art is drawn on a 64x64 pixel grid and scaled up with nearest
neighbour to keep the Stardew pixel look crisp.
"""

from PIL import Image, ImageDraw

GRID = 64
SCALE = 16
SIZE = GRID * SCALE

# plank_a, plank_b, seam, frame_dark, frame_light, rivet
THEMES = {
    "stardew": ((122, 79, 43), (108, 68, 36), (58, 36, 20), (58, 36, 20), (166, 106, 58), (216, 170, 92)),
    "parchment": ((236, 223, 196), (219, 201, 169), (160, 124, 82), (140, 106, 66), (250, 242, 222), (176, 132, 72)),
    "midnight": ((30, 30, 42), (22, 22, 32), (8, 8, 12), (8, 8, 12), (64, 64, 88), (216, 170, 92)),
    "matcha": ((34, 84, 54), (25, 70, 47), (12, 42, 28), (12, 42, 28), (74, 140, 96), (232, 200, 120)),
}

APPLE = (196, 48, 49)
APPLE_DARK = (110, 22, 34)
APPLE_LIGHT = (232, 106, 86)
STEM = (58, 36, 20)
LEAF = (62, 160, 72)
LEAF_LIGHT = (116, 196, 104)


def draw_board(theme):
    plank_a, plank_b, seam, frame_dark, frame_light, rivet = theme
    img = Image.new("RGB", (GRID, GRID), plank_a)
    px = img.load()
    # Horizontal planks across the full canvas, seam every 8 rows.
    for y in range(GRID):
        band = (y // 8) % 2
        for x in range(GRID):
            px[x, y] = plank_b if band else plank_a
            if y % 8 == 7:
                px[x, y] = seam
    d = ImageDraw.Draw(img)
    # Full-bleed frame: dark edge, light inner line, dark inner line.
    d.rectangle([0, 0, GRID - 1, GRID - 1], outline=frame_dark, width=2)
    d.rectangle([2, 2, GRID - 3, GRID - 3], outline=frame_light, width=1)
    d.rectangle([3, 3, GRID - 4, GRID - 4], outline=frame_dark, width=1)
    # Rivets well inside the rounded-corner safe area.
    for cx, cy in [(8, 8), (GRID - 9, 8), (8, GRID - 9), (GRID - 9, GRID - 9)]:
        d.rectangle([cx - 1, cy - 2, cx + 1, cy + 2], fill=rivet)
        d.rectangle([cx - 2, cy - 1, cx + 2, cy + 1], fill=rivet)
    return img


def draw_apple(img):
    px = img.load()
    cx, cy, rx, ry = 31.5, 40.0, 15.5, 15.0
    for y in range(GRID):
        for x in range(GRID):
            dx = (x - cx) / rx
            dy = (y - cy) / ry
            # Slight top notch where the stem sits.
            notch = 0.18 * max(0.0, 1.0 - abs(x - cx) / 5.0) if y < cy - ry * 0.55 else 0.0
            if dx * dx + dy * dy <= 1.0 - notch:
                edge = dx * dx + dy * dy > 0.82
                px[x, y] = APPLE_DARK if edge else APPLE
    d = ImageDraw.Draw(img)
    # Highlight blob upper left.
    d.ellipse([21, 31, 27, 42], fill=APPLE_LIGHT)
    d.ellipse([22, 30, 26, 34], fill=APPLE_LIGHT)
    # Stem.
    d.rectangle([30, 18, 33, 27], fill=STEM)
    # Two leaves.
    d.polygon([(31, 19), (20, 13), (19, 18), (24, 21), (31, 21)], fill=LEAF)
    d.polygon([(33, 18), (45, 11), (46, 17), (39, 21), (33, 20)], fill=LEAF_LIGHT)
    return img


def make_icon(theme_name):
    img = draw_apple(draw_board(THEMES[theme_name]))
    return img.resize((SIZE, SIZE), Image.NEAREST)


def main():
    stardew = make_icon("stardew")
    stardew.save("assets/icon.png")
    stardew.resize((64, 64), Image.NEAREST).save("assets/favicon.png")
    # Android adaptive foreground: artwork inside the centre safe zone on
    # transparency, so launcher masks crop only empty space.
    adaptive = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    inner = stardew.resize((704, 704), Image.NEAREST)
    adaptive.paste(inner, ((SIZE - 704) // 2, (SIZE - 704) // 2))
    adaptive.save("assets/adaptive-icon.png")
    for name in THEMES:
        make_icon(name).save(f"assets/logos/logo-{name}.png")
    print("icons written")


if __name__ == "__main__":
    main()
