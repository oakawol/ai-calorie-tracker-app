#!/usr/bin/env python3
"""Generate the original Oakawol Phase 1 Lottie animations.

Motion is deliberately strong and clearly visible at small icon sizes:
bigger travel, scale change, rotation, glow and particles than the first
subtle pass. Run from the repo root:

    python3 scripts/generate-phase1-animations.py
"""
import json
import math
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'animations')
IND = [1000]


def kf(frames):
    """frames: list of (t, [values]) -> animated property with smooth easing."""
    out = []
    for i, (t, s) in enumerate(frames):
        item = {'t': t, 's': s}
        if i < len(frames) - 1:
            item['e'] = frames[i + 1][1]
            item['i'] = {'x': [0.42] * len(s), 'y': [1] * len(s)}
            item['o'] = {'x': [0.58] * len(s), 'y': [0] * len(s)}
        out.append(item)
    return {'a': 1, 'k': out}


def still(v):
    return {'a': 0, 'k': v}


def loop_keys(op, values, phase=0):
    """Evenly spaced looping keyframes through values, wrapping to start."""
    n = len(values)
    frames = []
    for i in range(n + 1):
        t = round(op * i / n)
        frames.append((t, values[(i + phase) % n]))
    return kf(frames)


def tr(p=(64, 64), a=(0, 0), s=(100, 100), r=0, o=100):
    return {
        'ty': 'tr',
        'p': p if isinstance(p, dict) else still(list(p)),
        'a': still(list(a)),
        's': s if isinstance(s, dict) else still(list(s)),
        'r': r if isinstance(r, dict) else still(r),
        'o': o if isinstance(o, dict) else still(o),
        'sk': still(0), 'sa': still(0),
        'nm': 'Transform',
    }


def fill(rgb, o=100):
    return {'ty': 'fl', 'c': still([c / 255 for c in rgb] + [1]),
            'o': o if isinstance(o, dict) else still(o), 'r': 1, 'bm': 0, 'nm': 'Fill'}


def stroke(rgb, w=6, o=100):
    return {'ty': 'st', 'c': still([c / 255 for c in rgb] + [1]),
            'o': o if isinstance(o, dict) else still(o), 'w': still(w),
            'lc': 2, 'lj': 2, 'ml': 4, 'bm': 0, 'nm': 'Stroke'}


def ellipse(w, h, p=(0, 0)):
    return {'ty': 'el', 'p': still(list(p)), 's': still([w, h]), 'nm': 'Ellipse'}


def rect(w, h, r=4, p=(0, 0)):
    return {'ty': 'rc', 'd': 1, 's': still([w, h]), 'p': still(list(p)), 'r': still(r), 'nm': 'Rect'}


def path(points, closed=True):
    """points: list of (x, y, in_dx, in_dy, out_dx, out_dy) relative tangents."""
    return {'ty': 'sh', 'ks': still({
        'i': [[p[2], p[3]] for p in points],
        'o': [[p[4], p[5]] for p in points],
        'v': [[p[0], p[1]] for p in points],
        'c': closed,
    }), 'nm': 'Path'}


def group(items, transform=None, name='Group'):
    return {'ty': 'gr', 'it': items + [transform or tr()], 'nm': name, 'bm': 0, 'hd': False}


def layer(name, op, shapes, transform=None, ip=0):
    IND[0] += 1
    t = transform or {}
    return {
        'ddd': 0, 'ind': IND[0], 'ty': 4, 'nm': name, 'sr': 1, 'st': 0,
        'ip': ip, 'op': op, 'ao': 0, 'bm': 0,
        'ks': {
            'o': t.get('o', still(100)),
            'r': t.get('r', still(0)),
            'p': t.get('p', still([64, 64, 0])),
            'a': still(t.get('a', [0, 0, 0])),
            's': t.get('s', still([100, 100, 100])),
        },
        'shapes': shapes,
    }


def doc(name, op, layers):
    return {'v': '5.9.0', 'fr': 60, 'ip': 0, 'op': op, 'w': 128, 'h': 128,
            'nm': name, 'ddd': 0, 'assets': [], 'layers': layers}


def flame_path(w, h):
    # Teardrop flame anchored at bottom center (0,0), tip at (0,-h).
    return path([
        (0, -h, -w * 0.55, h * 0.30, w * 0.10, h * 0.22),
        (w * 0.62, -h * 0.38, -w * 0.05, -h * 0.28, w * 0.30, h * 0.30),
        (0, 0, w * 0.55, 0, -w * 0.55, 0),
        (-w * 0.62, -h * 0.38, -w * 0.30, h * 0.30, w * 0.05, -h * 0.28),
    ])


def streak():
    op = 72
    layers = []
    # Pulsing glow behind the flame.
    layers.append(layer('glow', op, [group([ellipse(96, 96), fill((255, 122, 26), o=loop_keys(op, [[26], [48], [26], [44]]))])],
                        {'p': still([64, 72, 0]), 's': loop_keys(op, [[82, 82, 100], [112, 112, 100], [82, 82, 100], [106, 106, 100]])}))
    # Embers rising and fading.
    for i in range(7):
        x = 38 + (i * 53) % 52
        start = (i * 11) % op
        frames = []
        for step in range(5):
            t = start + step * 12
            frames.append((min(t, op), [x + math.sin(step * 1.7 + i) * 7, 96 - step * 19, 0]))
        layers.append(layer(f'ember{i}', op, [group([ellipse(7, 7), fill((255, 176, 32))])],
                            {'p': kf(frames), 'o': kf([(min(start, op), [0]), (min(start + 8, op), [95]),
                                                       (min(start + 40, op), [80]), (min(start + 48, op), [0])])}))
    # Three flame tongues flickering out of phase, anchored at the base.
    tongues = [
        ('outer flame', 62, 92, (249, 92, 18), 0, 9),
        ('mid flame', 44, 70, (255, 140, 26), 2, -11),
        ('inner flame', 26, 46, (255, 205, 66), 1, 13),
    ]
    for name, w, h, rgb, phase, sway in tongues:
        layers.append(layer(name, op, [group([flame_path(w, h), fill(rgb)])], {
            'p': still([64, 108, 0]),
            'r': loop_keys(op, [[-sway], [sway], [-sway * 0.6], [sway * 0.8]], phase),
            's': loop_keys(op, [[94, 88, 100], [106, 118, 100], [92, 96, 100], [108, 112, 100]], phase),
        }))
    return doc('streak flame burning', op, layers)


def water():
    op = 90
    drop = path([
        (0, -46, -26, 30, 26, 30),
        (30, 16, 4, -26, 0, 24),
        (0, 44, 22, 0, -22, 0),
        (-30, 16, 0, 24, -4, -26),
    ])
    layers = [
        layer('glow', op, [group([ellipse(92, 92), fill((56, 150, 255), o=loop_keys(op, [[18], [38], [18]]))])],
              {'p': still([64, 68, 0]), 's': loop_keys(op, [[85, 85, 100], [112, 112, 100], [85, 85, 100]])}),
        layer('drop', op, [group([drop, fill((64, 164, 255))])], {
            'p': loop_keys(op, [[64, 58, 0], [64, 72, 0], [64, 58, 0], [64, 70, 0]]),
            's': loop_keys(op, [[96, 108, 100], [108, 90, 100], [96, 108, 100], [106, 94, 100]]),
            'r': loop_keys(op, [[-5], [5], [-5], [4]]),
        }),
    ]
    # Moving wave bands inside the drop.
    for i, (y, rgb) in enumerate([(84, (150, 214, 255)), (96, (210, 240, 255))]):
        wave = path([(-34, 0, 0, 0, 10, -9), (-12, 0, -10, 9, 10, 9), (12, 0, -10, -9, 10, -9),
                     (34, 0, -10, 9, 0, 0)], closed=False)
        layers.append(layer(f'wave{i}', op, [group([wave, stroke(rgb, 7)])], {
            'p': loop_keys(op, [[52, y, 0], [76, y - 3, 0], [52, y, 0]], i),
        }))
    # Bubbles rising.
    for i in range(5):
        x = 46 + i * 9
        start = (i * 17) % 60
        layers.append(layer(f'bubble{i}', op, [group([ellipse(8, 8), fill((255, 255, 255), o=75)])], {
            'p': kf([(start, [x, 100, 0]), (start + 30, [x + 6, 62, 0])]),
            'o': kf([(start, [0]), (start + 6, [80]), (start + 26, [70]), (start + 30, [0])]),
        }))
    layers.append(layer('shine', op, [group([ellipse(13, 22), fill((255, 255, 255), o=80)])], {
        'p': loop_keys(op, [[48, 62, 0], [52, 70, 0], [48, 62, 0]]),
        'r': still(-18),
    }))
    return doc('water drop waves', op, layers)


def footprints():
    op = 96
    layers = []
    spots = [(42, 92, -14), (84, 70, 12), (42, 46, -14), (84, 24, 12)]
    for i, (x, y, rot) in enumerate(spots):
        shapes = [group([ellipse(24, 34, (0, 4)), fill((255, 107, 53))])]
        for t in range(4):
            shapes.append(group([ellipse(8, 10, (-13 + t * 9, -20 - (3 - abs(t - 1.5)) * 3)), fill((255, 140, 66))]))
        phase = i % 2
        layers.append(layer(f'foot{i}', op, shapes, {
            'p': loop_keys(op, [[x, y + 5, 0], [x, y - 7, 0], [x, y + 5, 0], [x, y - 4, 0]], phase * 2),
            'r': still(rot),
            's': loop_keys(op, [[82, 82, 100], [118, 118, 100], [82, 82, 100], [110, 110, 100]], phase * 2),
            'o': loop_keys(op, [[45], [100], [45], [90]], phase * 2),
        }))
    return doc('footprints marching', op, layers)


def ai():
    op = 90
    layers = []
    for i in range(2):
        layers.append(layer(f'ring{i}', op, [group([ellipse(74, 74), stroke((139, 92, 246), 5)])], {
            's': loop_keys(op, [[62, 62, 100], [128, 128, 100]], i),
            'o': loop_keys(op, [[85], [0]], i),
        }))
    layers.append(layer('orb', op, [
        group([ellipse(58, 58), fill((124, 92, 246))]),
        group([ellipse(40, 40, (-6, -8)), fill((56, 189, 248), o=85)]),
        group([ellipse(18, 14, (-12, -16)), fill((255, 255, 255), o=85)]),
    ], {
        'p': loop_keys(op, [[64, 56, 0], [64, 68, 0], [64, 56, 0]]),
        's': loop_keys(op, [[92, 92, 100], [114, 114, 100], [92, 92, 100], [108, 108, 100]]),
    }))
    for i in range(5):
        h = [34, 56, 72, 56, 34][i]
        layers.append(layer(f'bar{i}', op, [group([rect(11, h, 5), fill((255, 122, 89))])], {
            'p': still([34 + i * 15, 106, 0]),
            'a': [0, h / 2, 0],
            's': loop_keys(op, [[100, 35, 100], [100, 115, 100], [100, 45, 100], [100, 100, 100]], i),
        }))
    return doc('ai thinking orb', op, layers)


def scanner():
    op = 90
    layers = []
    corners = [(-44, -44, 1, 1), (44, -44, -1, 1), (44, 44, -1, -1), (-44, 44, 1, -1)]
    for i, (x, y, sx, sy) in enumerate(corners):
        bracket = path([(x + 22 * sx, y, 0, 0, 0, 0), (x, y, 0, 0, 0, 0), (x, y + 22 * sy, 0, 0, 0, 0)], closed=False)
        layers.append(layer(f'corner{i}', op, [group([bracket, stroke((34, 197, 94), 8)])], {
            's': loop_keys(op, [[92, 92, 100], [110, 110, 100], [92, 92, 100]]),
        }))
    layers.append(layer('food dot', op, [group([ellipse(40, 40), fill((255, 170, 60))]),
                                         group([ellipse(16, 16, (-8, -9)), fill((255, 220, 150))])], {
        's': loop_keys(op, [[90, 90, 100], [112, 112, 100], [90, 90, 100]]),
        'r': loop_keys(op, [[-8], [8], [-8]]),
    }))
    layers.append(layer('scan glow', op, [group([rect(96, 20, 10), fill((34, 197, 94), o=32)])], {
        'p': kf([(0, [64, 22, 0]), (45, [64, 106, 0]), (90, [64, 22, 0])]),
    }))
    layers.append(layer('scan line', op, [group([rect(96, 7, 3), fill((74, 222, 128))])], {
        'p': kf([(0, [64, 22, 0]), (45, [64, 106, 0]), (90, [64, 22, 0])]),
    }))
    return doc('scanner sweep', op, layers)


def burst(op, count, colors, dist=52, size=10, start=6, span=40):
    layers = []
    for i in range(count):
        ang = 2 * math.pi * i / count
        x2 = 64 + math.cos(ang) * dist
        y2 = 64 + math.sin(ang) * dist
        layers.append(layer(f'burst{i}', op, [group([rect(size, size * 0.55, 2), fill(colors[i % len(colors)])])], {
            'p': kf([(start, [64, 64, 0]), (start + span, [x2, y2 + 14, 0])]),
            'r': kf([(start, [0]), (start + span, [220 + i * 30])]),
            'o': kf([(start, [0]), (start + 5, [100]), (start + span - 8, [100]), (start + span, [0])]),
            's': kf([(start, [40, 40, 100]), (start + 12, [120, 120, 100]), (start + span, [80, 80, 100])]),
        }))
    return layers


def meal():
    op = 72
    layers = burst(op, 10, [(34, 197, 94), (255, 190, 60), (56, 189, 248)], dist=50, start=14, span=44)
    layers.append(layer('ring burst', op, [group([ellipse(84, 84), stroke((34, 197, 94), 6)])], {
        's': kf([(10, [45, 45, 100]), (44, [128, 128, 100])]),
        'o': kf([(10, [90]), (44, [0])]),
    }))
    check = path([(-24, 2, 0, 0, 0, 0), (-7, 19, 0, 0, 0, 0), (27, -20, 0, 0, 0, 0)], closed=False)
    layers.append(layer('circle', op, [group([ellipse(82, 82), fill((34, 197, 94))])], {
        's': kf([(0, [0, 0, 100]), (16, [122, 122, 100]), (26, [94, 94, 100]), (36, [106, 106, 100]), (48, [100, 100, 100])]),
    }))
    layers.append(layer('check', op, [group([check, stroke((255, 255, 255), 13)])], {
        's': kf([(8, [0, 0, 100]), (24, [128, 128, 100]), (34, [96, 96, 100]), (46, [108, 108, 100]), (58, [100, 100, 100])]),
        'r': kf([(8, [-16]), (26, [6]), (40, [0])]),
    }))
    return doc('meal added check pop', op, layers)


def goal():
    op = 90
    layers = burst(op, 18, [(255, 122, 89), (255, 200, 60), (56, 189, 248), (167, 139, 250), (52, 211, 153)],
                   dist=56, size=11, start=8, span=58)
    layers.append(layer('ring burst', op, [group([ellipse(92, 92), stroke((255, 190, 60), 7)])], {
        's': kf([(6, [40, 40, 100]), (50, [135, 135, 100])]),
        'o': kf([(6, [95]), (50, [0])]),
    }))
    layers.append(layer('glow', op, [group([ellipse(96, 96), fill((255, 190, 60), o=40)])], {
        's': kf([(0, [60, 60, 100]), (30, [118, 118, 100]), (60, [100, 100, 100]), (90, [112, 112, 100])]),
        'o': kf([(0, [0]), (20, [70]), (90, [45])]),
    }))
    cup = path([(-26, -30, 0, 0, 0, 0), (26, -30, 0, 0, 0, 0), (20, 8, 2, -16, -6, 10),
                (0, 20, 10, 2, -10, 2), (-20, 8, 6, 10, -2, -16)])
    layers.append(layer('trophy', op, [
        group([cup, fill((255, 190, 60))]),
        group([rect(12, 20, 3, (0, 28)), fill((245, 158, 11))]),
        group([rect(44, 10, 4, (0, 42)), fill((217, 119, 6))]),
        group([ellipse(20, 26, (-33, -14)), stroke((245, 158, 11), 7)]),
        group([ellipse(20, 26, (33, -14)), stroke((245, 158, 11), 7)]),
        group([ellipse(16, 16, (0, -12)), fill((255, 240, 200))]),
    ], {
        'p': kf([(0, [64, 86, 0]), (22, [64, 52, 0]), (36, [64, 66, 0]), (52, [64, 58, 0]), (90, [64, 62, 0])]),
        's': kf([(0, [40, 40, 100]), (22, [122, 122, 100]), (36, [96, 96, 100]), (52, [110, 110, 100]), (90, [104, 104, 100])]),
        'r': kf([(0, [-14]), (26, [9]), (44, [-5]), (64, [3]), (90, [0])]),
    }))
    return doc('goal complete celebration', op, layers)


BUILDERS = {
    'streak-flame': streak,
    'water-drop': water,
    'footprints': footprints,
    'ai-thinking': ai,
    'scanner': scanner,
    'meal-check': meal,
    'goal-celebration': goal,
}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, build in BUILDERS.items():
        data = build()
        file = os.path.join(OUT, name + '.json')
        with open(file, 'w') as fh:
            json.dump(data, fh, separators=(',', ':'))
        print(name, os.path.getsize(file), 'bytes', len(data['layers']), 'layers')
