#!/usr/bin/env python3
"""Build 60 fps realistic companion sprite atlases from generated key sheets.

Input layout:
  <input>/<sprite>/source/<activity>.png
Each sheet is a 4 by 2 grid on a solid magenta background with one character
and its props in every cell. Output is one opaque WebP frame atlas per
activity. The cream background matches the companion intro stage.
"""
import argparse
import concurrent.futures
import glob
import hashlib
import json
import math
import os
import shutil
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

SPRITES = ['male-01', 'male-02', 'male-03', 'female-01', 'female-02', 'female-03']
ACTIVITIES = [
    'sleepWake', 'sleepStay', 'stretching', 'laptop', 'gaming', 'eating',
    'waving', 'reading', 'watering', 'fishing', 'cooking', 'drinking',
    'alert', 'brushing', 'bathing', 'yoga', 'running', 'cycling',
    'dumbbell', 'painting', 'singing', 'dancing', 'football', 'basketball',
    'skateboarding', 'knitting', 'baking', 'dishes', 'sweeping', 'guitar',
    'photography',
]
BG = (255, 243, 214)
COLS, ROWS = 4, 2
KEY_SIZE = 288
CELL = 176
ATLAS_COLS = 12
FRAMES = 120
FPS = 60
DURATION = FRAMES / FPS


def font(size=22):
    try:
        return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', size)
    except Exception:
        return ImageFont.load_default()


def extract_keys(source):
    """Isolate each cell by connected components assigned by centroid.

    A neighbouring character is one component whose centroid belongs to its
    own cell, so fragments crossing a cell edge never enter this cell. Props
    such as a ball or plant are separate components with centroids in the
    correct cell and are kept.
    """
    im = Image.open(source).convert('RGB')
    a = np.array(im).astype(np.float32)
    h, w = a.shape[:2]
    cell_w, cell_h = w / COLS, h / ROWS
    # Estimate the actual magenta from the four corners. Generated sheets do
    # not always use exactly the same magenta value.
    corners = np.array([a[2, 2], a[2, w - 3], a[h - 3, 2], a[h - 3, w - 3]])
    bg = np.median(corners, axis=0)
    dist = np.sqrt(((a - bg) ** 2).sum(axis=2))
    mask = dist > 42
    labels, count = ndimage.label(mask)
    if count == 0:
        raise RuntimeError(f'No character pixels in {source}')
    objects = ndimage.find_objects(labels)
    sizes = ndimage.sum(mask, labels, range(1, count + 1))
    centres = ndimage.center_of_mass(mask, labels, range(1, count + 1))

    by_cell = {}
    for index, sl in enumerate(objects, 1):
        if sl is None or sizes[index - 1] < 80:
            continue
        cy, cx = centres[index - 1]
        col = min(COLS - 1, max(0, int(cx // cell_w)))
        row = min(ROWS - 1, max(0, int(cy // cell_h)))
        by_cell.setdefault((row, col), []).append(index)

    keys = []
    report = []
    for row in range(ROWS):
        for col in range(COLS):
            components = by_cell.get((row, col), [])
            if not components:
                raise RuntimeError(f'Empty cell {row},{col} in {source}')
            keep = np.isin(labels, components)
            allowed = ndimage.binary_dilation(keep, iterations=2)
            alpha = np.zeros((h, w), dtype=np.uint8)
            soft = np.clip((dist - 24) / 58, 0, 1) * 255
            alpha[allowed] = soft[allowed].astype(np.uint8)
            alpha[keep] = 255
            rgba = np.dstack([np.array(im), alpha])
            edge = (alpha > 0) & (alpha < 255)
            rgba[..., 1][edge] = np.maximum(
                rgba[..., 1][edge],
                (np.minimum(rgba[..., 0][edge], rgba[..., 2][edge]) * 0.55).astype(np.uint8),
            )
            # Expanded window keeps a hand or prop that crosses the exact
            # grid line. Neighbour components are already masked out, so no
            # side character can enter through the wider window.
            margin_x, margin_y = cell_w * 0.08, cell_h * 0.08
            left, top = round(col * cell_w - margin_x), round(row * cell_h - margin_y)
            right, bottom = round((col + 1) * cell_w + margin_x), round((row + 1) * cell_h + margin_y)
            layer = Image.fromarray(rgba, 'RGBA')
            cell = Image.new('RGBA', (right - left, bottom - top), (0, 0, 0, 0))
            crop_left, crop_top = max(0, left), max(0, top)
            crop = layer.crop((crop_left, crop_top, min(w, right), min(h, bottom)))
            cell.alpha_composite(crop, (crop_left - left, crop_top - top))
            # Uniform scale for every pose. No per frame centering or height
            # normalization, so the anchor stays where the generator put it.
            cell = cell.resize((KEY_SIZE, KEY_SIZE), Image.LANCZOS)
            canvas = Image.new('RGBA', (KEY_SIZE, KEY_SIZE), BG + (255,))
            canvas.alpha_composite(cell)
            keys.append(canvas.convert('RGB'))
            report.append({
                'cell': row * COLS + col,
                'components': len(components),
                'pixels': int(sum(sizes[i - 1] for i in components)),
            })
    return keys, report


def interpolate(keys, work):
    key_dir = os.path.join(work, 'keys')
    frame_dir = os.path.join(work, 'frames')
    os.makedirs(key_dir)
    os.makedirs(frame_dir)
    for index, key in enumerate(keys + [keys[0]]):
        key.save(os.path.join(key_dir, f'{index:03d}.png'))
    input_fps = len(keys) / DURATION
    vf = (
        'minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:'
        'vsbmc=1:scd=none,tpad=stop_mode=clone:stop_duration=1'
    )
    subprocess.run([
        'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error',
        '-framerate', str(input_fps), '-i', os.path.join(key_dir, '%03d.png'),
        '-vf', vf, '-frames:v', str(FRAMES), '-start_number', '0',
        os.path.join(frame_dir, '%03d.png'),
    ], check=True)
    files = sorted(glob.glob(os.path.join(frame_dir, '*.png')))
    if len(files) != FRAMES:
        raise RuntimeError(f'Expected {FRAMES} frames, got {len(files)}')
    return [Image.open(path).convert('RGB') for path in files]


def build_one(job):
    sprite, activity, source, output_root = job
    keys, report = extract_keys(source)
    with tempfile.TemporaryDirectory(prefix=f'{sprite}-{activity}-') as work:
        frames = interpolate(keys, work)
    rows = math.ceil(FRAMES / ATLAS_COLS)
    atlas = Image.new('RGB', (ATLAS_COLS * CELL, rows * CELL), BG)
    for index, frame in enumerate(frames):
        thumb = frame.resize((CELL, CELL), Image.LANCZOS)
        atlas.paste(thumb, ((index % ATLAS_COLS) * CELL, (index // ATLAS_COLS) * CELL))
    sprite_dir = os.path.join(output_root, sprite)
    os.makedirs(sprite_dir, exist_ok=True)
    temp_path = os.path.join(sprite_dir, f'.{activity}.tmp.webp')
    atlas.save(temp_path, quality=68, method=6)
    data = open(temp_path, 'rb').read()
    digest = hashlib.sha256(data).hexdigest()
    file_name = f'{activity}.{digest[:16]}.webp'
    final_path = os.path.join(sprite_dir, file_name)
    os.replace(temp_path, final_path)

    # Quality signals for the report. Mean frame change should be visible
    # but not huge. Magenta pixels should be gone after isolation.
    samples = [np.array(frames[i]).astype(np.float32) for i in range(0, FRAMES, 6)]
    changes = [float(np.abs(samples[i + 1] - samples[i]).mean()) for i in range(len(samples) - 1)]
    magenta = 0
    for sample in samples:
        magenta += int(((sample[..., 0] > 180) & (sample[..., 1] < 110) & (sample[..., 2] > 150)).sum())
    return sprite, activity, {
        'file': file_name,
        'bytes': len(data),
        'sha256': digest,
        'frames': FRAMES,
        'fps': FPS,
        'columns': ATLAS_COLS,
        'rows': rows,
        'cell': CELL,
    }, {
        'keys': len(keys),
        'components': [item['components'] for item in report],
        'meanSampleChange': round(float(np.mean(changes)), 3),
        'maxSampleChange': round(float(np.max(changes)), 3),
        'magentaPixelsInSamples': magenta,
    }, keys, frames[::10]


def contact_sheet(sprite, entries, output_root):
    # One row per activity with keyframes. This is the visual audit sheet.
    label_w, thumb, row_h = 190, 132, 154
    sheet = Image.new('RGB', (label_w + 8 * thumb, len(ACTIVITIES) * row_h), BG)
    draw = ImageDraw.Draw(sheet)
    for row, activity in enumerate(ACTIVITIES):
        y = row * row_h
        draw.text((12, y + 58), activity, fill=(91, 58, 32), font=font(21))
        for col, key in enumerate(entries[activity]['keys']):
            sheet.paste(key.resize((thumb, thumb), Image.LANCZOS), (label_w + col * thumb, y + 10))
    path = os.path.join(output_root, f'{sprite}-keyframes-contact.png')
    sheet.save(path)
    return path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--manifest', required=True)
    parser.add_argument('--workers', type=int, default=4)
    args = parser.parse_args()

    jobs = []
    missing = []
    for sprite in SPRITES:
        for activity in ACTIVITIES:
            source = os.path.join(args.input, sprite, 'source', f'{activity}.png')
            if os.path.exists(source):
                jobs.append((sprite, activity, source, args.output))
            else:
                missing.append(source)
    if missing:
        raise SystemExit('Missing source sheets:\n' + '\n'.join(missing))

    os.makedirs(args.output, exist_ok=True)
    assets = {sprite: {} for sprite in SPRITES}
    quality = {sprite: {} for sprite in SPRITES}
    contacts = {sprite: {} for sprite in SPRITES}
    with concurrent.futures.ProcessPoolExecutor(max_workers=args.workers) as pool:
        futures = [pool.submit(build_one, job) for job in jobs]
        for future in concurrent.futures.as_completed(futures):
            sprite, activity, asset, report, keys, samples = future.result()
            assets[sprite][activity] = asset
            quality[sprite][activity] = report
            contacts[sprite][activity] = {'keys': keys, 'samples': samples}
            print(sprite, activity, asset['bytes'], report, flush=True)

    version_source = ''.join(
        assets[sprite][activity]['sha256']
        for sprite in SPRITES for activity in ACTIVITIES
    )
    version = 'v1-' + hashlib.sha256(version_source.encode()).hexdigest()[:12]
    version_dir = os.path.join(args.output, version)
    if os.path.exists(version_dir):
        shutil.rmtree(version_dir)
    os.makedirs(version_dir)
    for sprite in SPRITES:
        shutil.move(os.path.join(args.output, sprite), os.path.join(version_dir, sprite))
    contact_paths = {}
    for sprite in SPRITES:
        contact_paths[sprite] = contact_sheet(sprite, contacts[sprite], args.output)
    manifest = {'version': version, 'assets': assets}
    with open(args.manifest, 'w') as handle:
        json.dump(manifest, handle, indent=2)
        handle.write('\n')
    report = {
        'version': version,
        'sprites': len(SPRITES),
        'activitiesPerSprite': len(ACTIVITIES),
        'assets': len(jobs),
        'totalBytes': sum(asset['bytes'] for sprite in assets.values() for asset in sprite.values()),
        'minBytes': min(asset['bytes'] for sprite in assets.values() for asset in sprite.values()),
        'maxBytes': max(asset['bytes'] for sprite in assets.values() for asset in sprite.values()),
        'contactSheets': contact_paths,
        'quality': quality,
    }
    with open(os.path.join(args.output, 'build-report.json'), 'w') as handle:
        json.dump(report, handle, indent=2)
    print(json.dumps({key: report[key] for key in (
        'version', 'sprites', 'activitiesPerSprite', 'assets',
        'totalBytes', 'minBytes', 'maxBytes',
    )}, indent=2))


if __name__ == '__main__':
    main()
