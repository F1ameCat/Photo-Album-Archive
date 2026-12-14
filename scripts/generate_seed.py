"""Generate original, painterly seed imagery for the Lumen gallery demo.

The images are intentionally atmospheric rather than literal photographs. They
are generated locally so the demo has no external image dependencies.
"""
from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "public" / "assets" / "seed"
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261213)
random.seed(20261213)


def rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def gradient(size: tuple[int, int], stops: list[tuple[float, str]], angle: float = 90) -> Image.Image:
    w, h = size
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    if angle == 90:
        t = y / max(h - 1, 1)
    elif angle == 0:
        t = x / max(w - 1, 1)
    else:
        rad = math.radians(angle)
        t = (x * math.cos(rad) + y * math.sin(rad))
        t = (t - t.min()) / max(t.max() - t.min(), 1)
    out = np.zeros((h, w, 3), dtype=np.float32)
    stops = sorted((p, rgb(c)) for p, c in stops)
    for i in range(len(stops) - 1):
        p0, c0 = stops[i]
        p1, c1 = stops[i + 1]
        mask = (t >= p0) & (t <= p1)
        local = (t[mask] - p0) / max(p1 - p0, 1e-5)
        for ch in range(3):
            out[..., ch][mask] = c0[ch] + (c1[ch] - c0[ch]) * local
    out[t < stops[0][0]] = stops[0][1]
    out[t > stops[-1][0]] = stops[-1][1]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")


def value_noise(w: int, h: int, res: int) -> np.ndarray:
    small = rng.random((max(2, res), max(2, res))).astype(np.float32)
    img = Image.fromarray((small * 255).astype(np.uint8), "L").resize((w, h), Image.Resampling.BICUBIC)
    return np.asarray(img, dtype=np.float32) / 255.0


def clouds(w: int, h: int, seed: int, scale: int = 20) -> np.ndarray:
    rng = np.random.default_rng(seed)
    a = np.zeros((h, w), dtype=np.float32)
    for octave, weight in [(1, 0.55), (2, 0.27), (4, 0.13), (8, 0.05)]:
        small = rng.random((max(2, scale * octave), max(2, int(scale * octave * h / w)))).astype(np.float32)
        layer = Image.fromarray((small * 255).astype(np.uint8), "L").resize((w, h), Image.Resampling.BICUBIC)
        a += np.asarray(layer, dtype=np.float32) / 255.0 * weight
    a = (a - a.min()) / max(a.max() - a.min(), 1e-5)
    return a


def add_glow(base: Image.Image, cx: float, cy: float, radius: float, color: str, strength: float = 1.0) -> Image.Image:
    w, h = base.size
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    dist = np.sqrt(((x - cx * w) / (radius * w)) ** 2 + ((y - cy * h) / (radius * w)) ** 2)
    alpha = np.exp(-(dist**2) * 2.8) * strength
    col = np.array(rgb(color), dtype=np.float32)
    arr = np.asarray(base, dtype=np.float32)
    arr = arr + (col - arr) * np.clip(alpha[..., None], 0, 1)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def add_grain(base: Image.Image, amount: float = 6.0, vignette: float = 0.22) -> Image.Image:
    w, h = base.size
    arr = np.asarray(base, dtype=np.float32)
    noise = rng.normal(0, amount, (h, w, 1)).astype(np.float32)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    dist = np.sqrt(((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2)
    vig = np.clip(1.0 - vignette * (dist / 1.35) ** 2.2, 0, 1)[..., None]
    arr = arr * vig + noise
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def soft_shape(size: tuple[int, int], points: list[tuple[float, float]], fill: str, blur: float = 3, opacity: int = 255) -> Image.Image:
    w, h = size
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    draw.polygon([(x * w, y * h) for x, y in points], fill=(*rgb(fill), opacity))
    if blur:
        layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return layer


def over(base: Image.Image, layer: Image.Image) -> Image.Image:
    if base.mode != "RGBA":
        base = base.convert("RGBA")
    return Image.alpha_composite(base, layer).convert("RGB")


def mountain_layer(size, base_y, peaks, color, blur=0, opacity=255):
    points = [(0, 1.0), (0, base_y)]
    for x, y in peaks:
        points.append((x, y))
    points.extend([(1.0, base_y), (1.0, 1.0)])
    return soft_shape(size, points, color, blur=blur, opacity=opacity)


def save(img: Image.Image, name: str, quality: int = 90) -> None:
    img = add_grain(img)
    img.save(OUT / name, "JPEG", quality=quality, optimize=True, progressive=True)
    print(f"saved {name} {img.size[0]}x{img.size[1]}")


def coast() -> Image.Image:
    size = (1600, 1100)
    w, h = size
    img = gradient(size, [(0, "#183044"), (0.35, "#4f6570"), (0.55, "#e3a27b"), (0.58, "#d98b6b"), (0.62, "#385c63"), (1, "#101f27")])
    img = add_glow(img, 0.69, 0.51, 0.11, "#ffd7a1", 0.95)
    # Long clouds.
    c = clouds(w, h, 12, 11)
    arr = np.asarray(img, dtype=np.float32)
    tint = np.array(rgb("#f3c6a2"), dtype=np.float32)
    mask = np.clip((c - 0.58) * 2.0, 0, 0.32) * np.clip((0.57 - np.linspace(0, 1, h))[:, None] * 8, 0, 1)
    arr = arr + (tint - arr) * mask[..., None]
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")
    # Sea shimmer.
    sea = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(sea)
    for i in range(55):
        t = i / 55
        y = 0.62 + t * 0.38
        half = 0.02 + t * 0.24
        cx = 0.69 + math.sin(i * 1.7) * 0.03 * t
        alpha = int(85 * (1 - t) ** 1.4)
        d.line([((cx - half) * w, y * h), ((cx + half) * w, (y + 0.002) * h)], fill=(255, 218, 174, alpha), width=max(1, int(1 + t * 4)))
    sea = sea.filter(ImageFilter.GaussianBlur(2))
    img = over(img, sea)
    # Headlands.
    img = over(img, mountain_layer(size, 0.63, [(0.0, 0.55), (0.08, 0.58), (0.14, 0.54), (0.2, 0.63)], "#263c3f", blur=3, opacity=210))
    img = over(img, mountain_layer(size, 1.0, [(0, 0.5), (0.04, 0.62), (0.12, 0.82), (0.16, 1.0)], "#121f24", blur=5))
    # Foreground cliff.
    img = over(img, mountain_layer(size, 1.0, [(0.78, 1.0), (0.82, 0.86), (0.9, 0.78), (0.96, 0.88), (1.0, 0.82), (1.0, 1.0)], "#111d21", blur=7))
    return img


def alpine() -> Image.Image:
    size = (1600, 1200)
    w, h = size
    img = gradient(size, [(0, "#d9d8cd"), (0.38, "#c8d0cd"), (0.7, "#7e9b98"), (1, "#486c68")])
    img = add_glow(img, 0.25, 0.2, 0.2, "#fff2cf", 0.45)
    layers = [
        (0.68, [(0, 0.52), (0.1, 0.4), (0.18, 0.52), (0.3, 0.33), (0.42, 0.5), (0.55, 0.39), (0.68, 0.53), (0.82, 0.35), (1.0, 0.5)], "#aebcba", 5, 220),
        (0.8, [(0, 0.65), (0.14, 0.54), (0.24, 0.67), (0.37, 0.46), (0.52, 0.64), (0.64, 0.52), (0.75, 0.68), (0.9, 0.48), (1, 0.6)], "#768e8c", 3, 235),
        (1.0, [(0, 0.78), (0.12, 0.7), (0.27, 0.79), (0.4, 0.63), (0.52, 0.74), (0.67, 0.68), (0.8, 0.81), (0.92, 0.67), (1, 0.74), (1, 1), (0, 1)], "#334f4f", 2, 255),
    ]
    for base_y, peaks, color, blur, op in layers:
        img = over(img, mountain_layer(size, base_y, peaks, color, blur=blur, opacity=op))
    # Fog ribbons.
    fog = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(fog)
    for i in range(7):
        y = 0.55 + i * 0.055
        d.ellipse([(-0.2) * w, (y - 0.025) * h, 1.2 * w, (y + 0.04) * h], fill=(225, 231, 224, 35 + i * 4))
    fog = fog.filter(ImageFilter.GaussianBlur(22))
    return over(img, fog)


def forest() -> Image.Image:
    size = (1200, 1500)
    w, h = size
    img = gradient(size, [(0, "#9eb29b"), (0.3, "#4f6b57"), (0.67, "#233b31"), (1, "#101f1b")])
    # Light shafts.
    shafts = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(shafts)
    for i, x in enumerate([0.35, 0.48, 0.63, 0.78]):
        d.polygon([(x * w, 0), ((x + 0.055) * w, 0), ((x + 0.24) * w, h), ((x - 0.09) * w, h)], fill=(230, 221, 174, 30 - i * 3))
    shafts = shafts.filter(ImageFilter.GaussianBlur(16))
    img = over(img, shafts)
    # Far trunks.
    for i in range(20):
        x = random.random()
        wd = random.uniform(0.006, 0.016)
        top = random.uniform(0.0, 0.15)
        col = "#526852" if i % 2 else "#405a47"
        img = over(img, soft_shape(size, [(x, top), (x + wd, top), (x + wd * 1.5, 1), (x - wd * 0.5, 1)], col, blur=2, opacity=180))
    # Near trunks.
    for x, wd, op in [(0.07, 0.045, 255), (0.86, 0.055, 255), (0.22, 0.023, 210), (0.72, 0.026, 220)]:
        img = over(img, soft_shape(size, [(x, 0), (x + wd, 0), (x + wd * 1.8, 1), (x - wd * 0.6, 1)], "#12251c", blur=1, opacity=op))
    # Ground light.
    ground = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ground)
    d.ellipse([0.16 * w, 0.87 * h, 0.65 * w, 1.02 * h], fill=(192, 183, 126, 45))
    ground = ground.filter(ImageFilter.GaussianBlur(30))
    return over(img, ground)


def lake() -> Image.Image:
    size = (1600, 1100)
    w, h = size
    img = gradient(size, [(0, "#c9b6a5"), (0.22, "#7d7c83"), (0.5, "#3d4f60"), (0.52, "#293d4c"), (0.75, "#1e3440"), (1, "#0f202c")])
    img = add_glow(img, 0.7, 0.47, 0.08, "#ffddb0", 0.85)
    img = over(img, mountain_layer(size, 0.53, [(0, 0.35), (0.12, 0.27), (0.22, 0.4), (0.35, 0.3), (0.47, 0.44), (0.6, 0.31), (0.7, 0.42), (0.84, 0.32), (1, 0.4)], "#31434e", blur=4, opacity=230))
    img = over(img, mountain_layer(size, 0.54, [(0, 0.45), (0.15, 0.4), (0.3, 0.49), (0.45, 0.38), (0.61, 0.47), (0.76, 0.4), (0.91, 0.5), (1, 0.44), (1, 0.55), (0, 0.55)], "#172c36", blur=2))
    # Reflection.
    arr = np.asarray(img, dtype=np.float32)
    horiz = int(0.53 * h)
    refl = arr[horiz - 1 : horiz - 240 : -1, :]
    target = arr[horiz + 1 : horiz + 1 + refl.shape[0], :]
    ripple = np.sin(np.linspace(0, 14, target.shape[0]))[:, None, None] * 4
    blended = target * 0.52 + refl * 0.48 + ripple
    arr[horiz + 1 : horiz + 1 + refl.shape[0], :] = blended
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")
    # Warm cabin light.
    img = add_glow(img, 0.32, 0.51, 0.012, "#f6b26f", 0.9)
    return img


def dunes() -> Image.Image:
    size = (1600, 1200)
    w, h = size
    img = gradient(size, [(0, "#e6c7ab"), (0.45, "#d9a57f"), (0.72, "#c0795c"), (1, "#673f36")])
    # Dune curves layered.
    for i in range(9):
        y0 = 0.42 + i * 0.065
        color = ["#d9a57f", "#c98f6e", "#b8785e", "#9e5f4e", "#7f4a42"][min(i // 2, 4)]
        pts = [(0, y0), (0.18, y0 - 0.08), (0.38, y0 - 0.02), (0.58, y0 - 0.13), (0.8, y0 - 0.03), (1, y0 - 0.09), (1, 1), (0, 1)]
        img = over(img, soft_shape(size, pts, color, blur=10, opacity=225))
        # sunlit crest
        crest = [(0.0, y0), (0.18, y0 - 0.08), (0.38, y0 - 0.02), (0.58, y0 - 0.13), (0.8, y0 - 0.03), (1, y0 - 0.09)]
        img = over(img, soft_shape(size, crest + [(1, y0 + 0.008), (0.8, y0 - 0.015), (0.58, y0 - 0.115), (0.38, y0 - 0.005), (0.18, y0 - 0.065), (0, y0 + 0.01)], "#f4cfad", blur=3, opacity=65))
    # Long shadow.
    shadow = [(0.2, 0.57), (0.52, 0.68), (0.74, 1.0), (0.36, 1.0)]
    img = over(img, soft_shape(size, shadow, "#6f4039", blur=25, opacity=95))
    # Tiny travelers.
    d = ImageDraw.Draw(img)
    for i in range(3):
        x = 0.58 + i * 0.018
        y = 0.69 + i * 0.009
        d.ellipse([x * w, (y - 0.012) * h, x * w + 4, (y - 0.002) * h], fill=(55, 39, 35))
        d.line([(x * w + 2, y * h), (x * w + 2, y * h + 17)], fill=(55, 39, 35), width=3)
    return img


def meadow() -> Image.Image:
    size = (1600, 1100)
    w, h = size
    img = gradient(size, [(0, "#cacfc2"), (0.38, "#99a894"), (0.56, "#687d65"), (1, "#2d3d31")])
    img = add_glow(img, 0.7, 0.2, 0.25, "#fff2cd", 0.5)
    img = over(img, mountain_layer(size, 0.5, [(0, 0.4), (0.21, 0.31), (0.35, 0.43), (0.5, 0.34), (0.67, 0.45), (0.83, 0.33), (1, 0.38), (1, 0.53), (0, 0.53)], "#7e917b", blur=5, opacity=180))
    # Field bands.
    for i, col in enumerate(["#83936c", "#6f815e", "#5a6d50", "#455640"]):
        y = 0.52 + i * 0.11
        img = over(img, soft_shape(size, [(0, y), (0.2, y - 0.035), (0.44, y + 0.01), (0.67, y - 0.04), (1, y + 0.005), (1, 1), (0, 1)], col, blur=5, opacity=220))
    # Wind-blown grass and flowers in foreground; keep edge soft.
    arr = np.asarray(img, dtype=np.float32)
    for i in range(900):
        x = int(rng.random() * w)
        y = int((0.71 + rng.random() * 0.3) * h)
        length = int(12 + rng.random() * 70)
        alpha = 0.2 + rng.random() * 0.45
        col = np.array(rgb(random.choice(["#a9a071", "#c4b985", "#e0d3a0", "#7f825c"])), dtype=np.float32)
        for j in range(min(length, h - y)):
            yy = y + j
            xx = int(x + math.sin(j / max(length, 1) * 2.2) * 7)
            if 0 <= xx < w:
                arr[yy, xx] = arr[yy, xx] * (1 - alpha) + col * alpha
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")
    # Shallow depth of field: blur top and bottom edges less on focal band.
    blur = img.filter(ImageFilter.GaussianBlur(6))
    mask = Image.new("L", size, 0)
    dm = ImageDraw.Draw(mask)
    dm.rectangle([0, int(h * 0.38), w, int(h * 0.8)], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(90))
    img = Image.composite(img, blur, mask)
    return img


def snow() -> Image.Image:
    size = (1600, 1200)
    w, h = size
    img = gradient(size, [(0, "#b7c3ca"), (0.3, "#98a7b3"), (0.55, "#6f8292"), (0.75, "#344553"), (1, "#1b2934")])
    img = add_glow(img, 0.18, 0.16, 0.2, "#fff5dd", 0.65)
    img = over(img, mountain_layer(size, 0.68, [(0, 0.55), (0.12, 0.33), (0.18, 0.36), (0.28, 0.18), (0.39, 0.43), (0.5, 0.27), (0.59, 0.41), (0.72, 0.17), (0.82, 0.42), (0.93, 0.31), (1, 0.47)], "#6c7b85", blur=2))
    # Snow patches on peaks.
    snow_layer = Image.new("RGBA", size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(snow_layer)
    for cx, cy, rx, ry in [(0.28, 0.19, 0.035, 0.09), (0.72, 0.18, 0.043, 0.1), (0.5, 0.28, 0.035, 0.075)]:
        sd.polygon([(cx * w, cy * h), ((cx + rx) * w, (cy + ry) * h), ((cx + rx * 0.2) * w, (cy + ry * 0.65) * h), ((cx - rx * 0.3) * w, (cy + ry * 0.8) * h), ((cx - rx) * w, (cy + ry * 0.95) * h)], fill=(235, 235, 228, 185))
    snow_layer = snow_layer.filter(ImageFilter.GaussianBlur(4))
    img = over(img, snow_layer)
    img = over(img, mountain_layer(size, 0.8, [(0, 0.63), (0.18, 0.55), (0.33, 0.66), (0.48, 0.54), (0.63, 0.65), (0.78, 0.56), (0.91, 0.63), (1, 0.57), (1, 1), (0, 1)], "#263945", blur=5, opacity=240))
    # Mist.
    mist = Image.new("RGBA", size, (0, 0, 0, 0))
    md = ImageDraw.Draw(mist)
    md.ellipse([-0.1 * w, 0.55 * h, 1.1 * w, 0.76 * h], fill=(209, 217, 219, 40))
    mist = mist.filter(ImageFilter.GaussianBlur(30))
    return over(img, mist)


def dawn() -> Image.Image:
    size = (1200, 1500)
    w, h = size
    img = gradient(size, [(0, "#2f4156"), (0.25, "#646273"), (0.45, "#be877e"), (0.58, "#e9b18d"), (0.61, "#7e7778"), (0.78, "#314451"), (1, "#12242f")])
    img = add_glow(img, 0.66, 0.59, 0.075, "#ffdfb5", 0.9)
    # Cloud streaks.
    for i in range(11):
        y = 0.15 + random.random() * 0.34
        x0 = random.uniform(-0.15, 0.55)
        x1 = x0 + random.uniform(0.2, 0.55)
        img = over(img, soft_shape(size, [(x0, y), (x1, y - 0.006), (x1 + 0.05, y + 0.012), (x0 - 0.02, y + 0.02)], "#d8a59a", blur=9, opacity=55))
    # Sea horizon.
    sea = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(sea)
    for i in range(70):
        y = 0.62 + (i / 70) ** 1.3 * 0.38
        alpha = int(70 * (1 - i / 70))
        d.line([(0, y * h), (w, y * h)], fill=(235, 196, 164, alpha), width=1 + i // 28)
    sea = sea.filter(ImageFilter.GaussianBlur(2))
    return over(img, sea)


def wave() -> Image.Image:
    size = (1600, 1100)
    w, h = size
    img = gradient(size, [(0, "#789b97"), (0.3, "#517f7d"), (0.55, "#2f6668"), (1, "#173f43")])
    # Broad translucent wave bands.
    for i in range(20):
        y = 0.25 + i * 0.04
        pts = [(0, y), (0.15, y - 0.03), (0.3, y + 0.01), (0.45, y - 0.05), (0.62, y + 0.005), (0.78, y - 0.03), (1, y + 0.02), (1, y + 0.07), (0, y + 0.07)]
        img = over(img, soft_shape(size, pts, "#88b4ab", blur=7, opacity=32 + i * 2))
    # Foam curves.
    foam = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(foam)
    for k in range(3):
        points = []
        for i in range(80):
            x = -0.05 + i / 80 * 1.1
            y = 0.5 + k * 0.12 + math.sin(i * 0.35 + k) * 0.022 + math.sin(i * 0.09) * 0.04
            points.append((x * w, y * h))
        d.line(points, fill=(235, 241, 231, 150 - k * 25), width=8 - k * 2, joint="curve")
    foam = foam.filter(ImageFilter.GaussianBlur(2))
    img = over(img, foam)
    # Spray.
    spray = Image.new("RGBA", size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(spray)
    for i in range(900):
        x, y = random.random(), 0.47 + random.random() * 0.15
        r = random.uniform(0.5, 2.8)
        sd.ellipse([x * w, y * h, x * w + r, y * h + r], fill=(242, 246, 236, random.randint(20, 100)))
    return over(img, spray.filter(ImageFilter.GaussianBlur(1)))


def road() -> Image.Image:
    size = (1600, 1100)
    w, h = size
    img = gradient(size, [(0, "#d9c4a2"), (0.33, "#b9ad8c"), (0.58, "#788266"), (1, "#2c3a2d")])
    img = add_glow(img, 0.5, 0.56, 0.09, "#f4c98e", 100)
    # Hills.
    img = over(img, soft_shape(size, [(0, 0.52), (0.2, 0.45), (0.38, 0.54), (0.52, 0.48), (0.7, 0.53), (0.87, 0.46), (1, 0.5), (1, 1), (0, 1)], "#8a906f", blur=9, opacity=210))
    img = over(img, soft_shape(size, [(0, 0.61), (0.18, 0.55), (0.36, 0.63), (0.52, 0.56), (0.7, 0.62), (0.86, 0.55), (1, 0.6), (1, 1), (0, 1)], "#606e51", blur=7, opacity=230))
    # Road.
    img = over(img, soft_shape(size, [(0.47, 0.52), (0.53, 0.52), (0.78, 1), (0.2, 1)], "#3f423d", blur=3, opacity=245))
    img = over(img, soft_shape(size, [(0.491, 0.52), (0.497, 0.52), (0.515, 1), (0.485, 1)], "#c8b58c", blur=1, opacity=170))
    # Fence posts.
    d = ImageDraw.Draw(img, "RGBA")
    for side in (0.19, 0.81):
        for i in range(8):
            y = 0.7 + i * 0.04
            spread = (i / 8) ** 0.7
            x = 0.44 + (side - 0.44) * (1.0 + spread * 1.1)
            d.rectangle([x * w, y * h, x * w + 3 + i, y * h + 11 + i * 3], fill=(51, 49, 40, 180))
    return img


def city() -> Image.Image:
    size = (1200, 1500)
    w, h = size
    img = gradient(size, [(0, "#1a2233"), (0.45, "#3f4354"), (0.7, "#6d5a57"), (1, "#1b181c")])
    # Distant buildings silhouettes.
    x = 0.0
    while x < 1.0:
        bw = random.uniform(0.04, 0.12)
        top = random.uniform(0.44, 0.66)
        col = random.choice(["#262b38", "#202634", "#2f3140"])
        img = over(img, soft_shape(size, [(x, top), (x + bw, top), (x + bw, 0.82), (x, 0.82)], col, blur=1, opacity=240))
        # windows
        d = ImageDraw.Draw(img, "RGBA")
        for wx in np.arange(x + 0.008, x + bw - 0.008, 0.015):
            for wy in np.arange(top + 0.02, 0.8, 0.027):
                if random.random() < 0.18:
                    d.rectangle([wx * w, wy * h, wx * w + 3, wy * h + 3], fill=(230, 183, 118, random.randint(80, 200)))
        x += bw + 0.006
    # Bokeh foreground.
    bokeh = Image.new("RGBA", size, (0, 0, 0, 0))
    bd = ImageDraw.Draw(bokeh)
    for i in range(28):
        cx = random.random() * w
        cy = (0.55 + random.random() * 0.42) * h
        r = random.uniform(10, 70)
        col = random.choice([(241, 175, 105), (208, 113, 82), (240, 208, 161), (122, 151, 145)])
        bd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*col, random.randint(18, 65)))
    bokeh = bokeh.filter(ImageFilter.GaussianBlur(13))
    img = over(img, bokeh)
    # Rain streak texture.
    rain = Image.new("RGBA", size, (0, 0, 0, 0))
    rd = ImageDraw.Draw(rain)
    for i in range(220):
        x0, y0 = random.random() * w, random.random() * h
        length = random.uniform(10, 45)
        rd.line([(x0, y0), (x0 + 3, y0 + length)], fill=(190, 200, 210, random.randint(8, 28)), width=1)
    return over(img, rain)


def bloom() -> Image.Image:
    size = (1600, 1100)
    w, h = size
    img = gradient(size, [(0, "#c4d0c2"), (0.36, "#859c85"), (0.62, "#4b6552"), (1, "#243a2d")])
    # Blurred background stems.
    bg = Image.new("RGBA", size, (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    for i in range(120):
        x = random.random() * w
        y0 = random.random() * h
        col = random.choice([(157, 179, 145), (202, 199, 164), (113, 137, 112)])
        bd.line([(x, y0), (x + random.uniform(-60, 60), y0 + random.uniform(80, 300))], fill=(*col, random.randint(50, 120)), width=random.randint(1, 4))
    bg = bg.filter(ImageFilter.GaussianBlur(7))
    img = over(img, bg)
    # Focus flowers.
    fg = Image.new("RGBA", size, (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)
    for i in range(11):
        cx = random.uniform(0.08, 0.92) * w
        cy = random.uniform(0.25, 0.8) * h
        size_px = random.uniform(8, 30)
        stem = (105, 123, 92)
        fd.line([(cx, cy), (cx + random.uniform(-30, 30), cy + random.uniform(100, 360))], fill=(*stem, 220), width=3)
        petal = random.choice([(232, 219, 184), (213, 177, 146), (191, 196, 158)])
        for p in range(7):
            ang = p / 7 * math.tau + random.random() * 0.3
            px = cx + math.cos(ang) * size_px
            py = cy + math.sin(ang) * size_px
            fd.ellipse([px - size_px * 0.7, py - size_px * 0.4, px + size_px * 0.7, py + size_px * 0.4], fill=(*petal, 220))
        fd.ellipse([cx - size_px * 0.38, cy - size_px * 0.38, cx + size_px * 0.38, cy + size_px * 0.38], fill=(142, 111, 67, 240))
    fg = fg.filter(ImageFilter.GaussianBlur(2))
    return over(img, fg)


if __name__ == "__main__":
    save(coast(), "coast.jpg")
    save(alpine(), "alpine.jpg")
    save(forest(), "forest.jpg")
    save(lake(), "lake.jpg")
    save(dunes(), "dunes.jpg")
    save(meadow(), "meadow.jpg")
    save(snow(), "snow.jpg")
    save(dawn(), "dawn.jpg")
    save(wave(), "wave.jpg")
    save(road(), "road.jpg")
    save(city(), "city.jpg")
    save(bloom(), "bloom.jpg")
