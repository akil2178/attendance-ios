from pathlib import Path
from PIL import Image, ImageDraw
src = Image.open("native/icon-1024.png").convert("RGB")
splash = Image.open("native/splash.png").convert("RGB")
res = Path("native/android-res")
def put(img, folder, name):
    (res / folder).mkdir(parents=True, exist_ok=True)
    img.save(res / folder / name, optimize=True)
for dpi, k in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
    s = round(48 * k)
    put(src.resize((s, s), Image.LANCZOS), f"mipmap-{dpi}", "ic_launcher.png")
    mask = Image.new("L", (s * 4, s * 4), 0); ImageDraw.Draw(mask).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    round_icon = Image.new("RGBA", (s, s), (255, 255, 255, 0))
    inner = Image.new("RGB", (s, s), "white"); n = round(s * 0.9)
    inner.paste(src.resize((n, n), Image.LANCZOS), ((s - n) // 2, (s - n) // 2))
    round_icon.paste(inner, (0, 0), mask.resize((s, s), Image.LANCZOS))
    put(round_icon, f"mipmap-{dpi}", "ic_launcher_round.png")
    f = round(108 * k); n = round(72 * k)
    fg = Image.new("RGB", (f, f), "white")
    fg.paste(src.resize((n, n), Image.LANCZOS), ((f - n) // 2, (f - n) // 2))
    put(fg, f"mipmap-{dpi}", "ic_launcher_foreground.png")
side = splash.width
for dpi, (w, h) in {"mdpi": (320, 480), "hdpi": (480, 800), "xhdpi": (720, 1280), "xxhdpi": (960, 1600), "xxxhdpi": (1280, 1920)}.items():
    for orient, (cw, ch) in {"port": (w, h), "land": (h, w)}.items():
        k = max(cw, ch) / side
        scaled = splash.resize((round(side * k), round(side * k)), Image.LANCZOS)
        x = (scaled.width - cw) // 2; y = (scaled.height - ch) // 2
        put(scaled.crop((x, y, x + cw, y + ch)), f"drawable-{orient}-{dpi}", "splash.png")
put(splash.resize((480, 480), Image.LANCZOS), "drawable", "splash.png")
(res / "values").mkdir(exist_ok=True)
(res / "values/ic_launcher_background.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n')
(res / "values/colors.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="colorPrimary">#362d84</color>\n    <color name="colorPrimaryDark">#362d84</color>\n    <color name="colorAccent">#b32a30</color>\n</resources>\n')
