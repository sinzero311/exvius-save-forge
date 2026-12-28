#!/usr/bin/env python3
"""Generate all Web favicons, PWA icons, and Android mipmap launcher icons from a 1024x1024 master PNG."""
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/workspace/vcs-icon-staging/Exvius_Forge_Icon_1024_Black.png")

if not SRC.exists():
    raise SystemExit(f"Source icon not found: {SRC}")

img = Image.open(SRC).convert("RGBA")

def save_resized(path: Path, size: int, maskable: bool = False):
    path.parent.mkdir(parents=True, exist_ok=True)
    if maskable:
        # 12% safe-zone padding on pure black background for adaptive maskable icons
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 255))
        inner = int(size * 0.80)
        resized = img.resize((inner, inner), Image.Resampling.LANCZOS)
        off = (size - inner) // 2
        canvas.paste(resized, (off, off), resized)
        canvas.save(path, "PNG", optimize=True)
    else:
        img.resize((size, size), Image.Resampling.LANCZOS).save(path, "PNG", optimize=True)

# Web & Save Forge static icons
web_dir = ROOT / "exvius_editor" / "web"
web_src = ROOT / "web-src"
forge_pub = ROOT / "forge-ui" / "public"
forge_pub.mkdir(parents=True, exist_ok=True)

for target_dir in (web_dir, forge_pub):
    save_resized(target_dir / "favicon-16.png", 16)
    save_resized(target_dir / "favicon-32.png", 32)
    save_resized(target_dir / "apple-touch-icon-180.png", 180)
    save_resized(target_dir / "icon-192.png", 192)
    save_resized(target_dir / "icon-512.png", 512)
    save_resized(target_dir / "icon-maskable-512.png", 512, maskable=True)
    save_resized(target_dir / "crystal-64.png", 64)
    save_resized(target_dir / "crystal-128.png", 128)
    save_resized(target_dir / "crystal-256.png", 256)
    save_resized(target_dir / "crystal-300.png", 300)
    # Multi-size favicon.ico
    ico_sizes = [img.resize((s, s), Image.Resampling.LANCZOS) for s in (16, 32, 48)]
    ico_sizes[0].save(target_dir / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])

save_resized(web_src / "icon-192.png", 192)
save_resized(web_src / "icon-512.png", 512)

# Android launcher mipmaps
android_res = ROOT / "android" / "res"
for density, px in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
    save_resized(android_res / f"mipmap-{density}" / "ic_launcher.png", px)

print(f"Generated all web + PWA + Android icons from {SRC}")
