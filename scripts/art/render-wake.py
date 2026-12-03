"""Render the original Wake Study plates. Requires NumPy and Pillow."""
from pathlib import Path
import math
import sys

import numpy as np
from PIL import Image, ImageDraw

WIDTH, HEIGHT = 1240, 860
SCALE = 2
ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets' / 'wake'
ROLL = float(sys.argv[2]) if len(sys.argv) > 2 else -0.37


def mix(start, end, amount):
    return tuple((np.array(start) * (1 - amount) + np.array(end) * amount).astype(int))


def make_geometry():
    t, q = np.meshgrid(
        np.linspace(0, 2 * np.pi, 245),
        np.linspace(0, 2 * np.pi, 57),
        indexing='ij',
    )
    width = 0.37 + 0.11 * np.cos(t - 0.7) + 0.07 * np.cos(3 * t)
    radius = (1.47 + 0.16 * np.cos(2 * t + 0.7)) + width * np.cos(q)
    x = radius * np.cos(t) + 0.05 * np.sin(q - t)
    y = radius * np.sin(t) * (0.79 + 0.09 * np.cos(t))
    z = 0.26 * np.sin(2 * t + 0.2) - 0.21 * np.cos(t) + (0.22 + 0.1 * np.sin(t)) * np.sin(q + 0.35 * np.cos(2 * t))
    tilt = 0.64
    up, depth = y * np.cos(tilt) - z * np.sin(tilt), y * np.sin(tilt) + z * np.cos(tilt)
    across = x * np.cos(ROLL) - up * np.sin(ROLL)
    up = x * np.sin(ROLL) + up * np.cos(ROLL)
    points = np.stack([across, up, depth], axis=-1)
    normal = np.cross(np.gradient(points, axis=0), np.gradient(points, axis=1))
    normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-7)
    return t, q, points, normal


def flow_line(draw, u, thermal):
    points = []
    for x in range(-45, WIDTH + 50, 7):
        bump = math.exp(-((x - 720) / 354) ** 2)
        y = HEIGHT * 0.53 + u + 0.13 * (588 - x)
        y += (1 if u >= 0 else -1) * (94 + 80 * math.exp(-abs(u) / 135)) * bump
        y += 51 * math.sin((x - 338) / 169 + u / 135) * bump
        points.append((x * SCALE, y * SCALE))
    if thermal:
        color = mix((33, 19, 13), (160, 60, 29), 0.50 * math.exp(-abs(u) / 300))
    else:
        color = mix((19, 21, 19), (107, 101, 86), 0.64 * math.exp(-abs(u) / 325))
    draw.line(points, fill=color, width=1 if round(u) % 4 else 2)


def texture(dimensions, thermal):
    bg = (19, 21, 19) if not thermal else (29, 17, 12)
    image = Image.new('RGB', (WIDTH * SCALE, HEIGHT * SCALE), bg)
    draw = ImageDraw.Draw(image)
    for i in range(70):
        flow_line(draw, (i - 34.5) * 11.6, thermal)

    t, q, points, normal = dimensions
    depth = points[:, :, 2]
    perspective = 1.0 / (1.0 - depth * 0.092)
    center_x, center_y = WIDTH * 0.55, HEIGHT * 0.50
    px = (center_x + points[:, :, 0] * 256 * perspective) * SCALE
    py = (center_y + points[:, :, 1] * 256 * perspective) * SCALE

    light = np.array([-0.51, -0.60, 0.62])
    half = light + np.array([0.10, -0.08, 1.0])
    half /= np.linalg.norm(half)
    diffuse = np.clip(normal @ light, 0, 1)
    specular = np.clip(normal @ half, 0, 1) ** 12
    rim = (1 - abs(normal[:, :, 2])) ** 3
    machined = 0.92 + 0.1 * np.cos(q * 22 + t * 2) + 0.04 * np.sin(t * 13)
    value = np.clip((0.10 + diffuse * 0.62 + specular * 0.47 + rim * 0.18) * machined, 0, 1)
    order = np.argsort(depth[:-1, :-1], axis=None)
    cols = depth.shape[1] - 1
    for index in order:
        a, b = divmod(index, cols)
        brightness = value[a, b]
        if thermal:
            if brightness < 0.55:
                fill = mix((33, 17, 14), (246, 62, 25), brightness / 0.55)
            else:
                fill = mix((246, 62, 25), (255, 219, 141), (brightness - 0.55) / 0.45)
        else:
            fill = mix((24, 25, 23), (229, 222, 201), brightness)
        cell = [(px[a+i, b+j], py[a+i, b+j]) for i, j in ((0, 0), (1, 0), (1, 1), (0, 1))]
        draw.polygon(cell, fill=fill)
        if b % 4 == 0:
            ink = mix(fill, (255, 214, 139) if thermal else (242, 235, 215), 0.24)
            draw.line(cell[:2], fill=ink, width=1)
        if (a % 17 == 0 or (a > 109 and a < 153 and a % 5 == 0)) and b % 3 == 0:
            draw.line((cell[0], cell[-1]), fill=mix(fill, (255, 229, 166), 0.35), width=1)

    for cx, cy, size in ((195, 243, 8), (1067, 192, 13), (978, 668, 10), (359, 680, 7)):
        color = (150, 62, 32) if thermal else (117, 110, 90)
        draw.line(((cx-size)*SCALE, cy*SCALE, (cx+size)*SCALE, cy*SCALE), fill=color, width=2)
        draw.line((cx*SCALE, (cy-size)*SCALE, cx*SCALE, (cy+size)*SCALE), fill=color, width=2)

    return image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    geometry = make_geometry()
    for name, thermal in [('surface', False), ('thermal', True)]:
        texture(geometry, thermal).save(OUT / f'{name}.webp', quality=84, method=6)
