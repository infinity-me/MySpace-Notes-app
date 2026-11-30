import os
from collections import deque
from PIL import Image, ImageDraw, ImageFont

SRC_LOGO = r"C:\Users\maury\.gemini\antigravity\brain\a27d6776-41c2-45a6-8501-42f9a5b9d916\.user_uploaded\media_1796023811897_64fa544e.jpg"
ASSETS_DIR = r"c:\Users\maury\OneDrive\Desktop\NotesApp\assets"
WIDGET_DRAWABLES_DIR = r"c:\Users\maury\OneDrive\Desktop\NotesApp\assets\widget_previews"

os.makedirs(ASSETS_DIR, exist_ok=True)
os.makedirs(WIDGET_DRAWABLES_DIR, exist_ok=True)

def remove_outer_white_background(im: Image.Image) -> Image.Image:
    """Flood-fill from image edges to remove pure white outer background while preserving cream notebook interior."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    visited = bytearray(w * h)
    q = deque()

    def is_bg_pixel(r: int, g: int, b: int) -> bool:
        # Outer background is bright neutral white/near-white shadow halo
        return r >= 232 and g >= 232 and b >= 232 and max(r, g, b) - min(r, g, b) <= 14

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_bg_pixel(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_bg_pixel(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    r, g, b, _ = px[nx, ny]
                    if is_bg_pixel(r, g, b):
                        visited[idx] = 1
                        q.append((nx, ny))

    # Soft anti-aliased feathering only on pixels directly bordering transparent pixels
    to_feather = []
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            has_trans_neighbor = any(
                px[nx, ny][3] == 0
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))
            )
            if has_trans_neighbor:
                lum = (r + g + b) / 3.0
                if lum > 215 and max(r, g, b) - min(r, g, b) < 18:
                    # Map brightness 215..245 to smooth edge alpha 220..30
                    new_a = int(max(0, min(255, (246 - lum) * 7.5)))
                    to_feather.append((x, y, r, g, b, new_a))

    for x, y, r, g, b, na in to_feather:
        px[x, y] = (r, g, b, na)

    return rgba

def crop_to_content(rgba: Image.Image) -> Image.Image:
    bbox = rgba.getbbox()
    if not bbox:
        return rgba
    return rgba.crop(bbox)

def place_centered(content: Image.Image, canvas_size: int, target_fraction: float) -> Image.Image:
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    max_dim = int(canvas_size * target_fraction)
    cw, ch = content.size
    scale = min(max_dim / cw, max_dim / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = content.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (canvas_size - nw) // 2
    oy = (canvas_size - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas

def build_monochrome_stencil(size: int = 1024, target_fraction: float = 0.51) -> Image.Image:
    """Draws a sharp cutout-line monochrome stencil (no solid blob) inside Android safe zone."""
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = int(size * target_fraction)
    x0 = (size - w) // 2
    y0 = (size - w) // 2
    x1 = x0 + w
    y1 = y0 + w
    r = int(w * 0.18)

    # Outer notebook frame (stroke only, transparent inside!)
    d.rounded_rectangle([x0, y0, x1, y1], radius=r, outline=(255, 255, 255, 255), width=max(18, int(w * 0.06)))
    # Top notebook header band
    hdr_h = int(w * 0.24)
    d.rounded_rectangle([x0, y0, x1, y0 + hdr_h], radius=r, fill=(255, 255, 255, 255))
    d.rectangle([x0, y0 + r, x1, y0 + hdr_h], fill=(255, 255, 255, 255))
    # Cut out stitch perforations along top band bottom edge
    stitch_y = y0 + hdr_h - int(w * 0.055)
    for sx in range(x0 + int(w * 0.08), x1 - int(w * 0.08), int(w * 0.09)):
        d.rounded_rectangle([sx, stitch_y, sx + int(w * 0.05), stitch_y + int(w * 0.025)], radius=4, fill=(0, 0, 0, 0))

    # Ruled paper lines
    for i in range(4):
        ly = y0 + hdr_h + int(w * 0.16) + i * int(w * 0.145)
        if ly < y1 - int(w * 0.1):
            d.line([x0 + int(w * 0.12), ly, x1 - int(w * 0.12), ly], fill=(255, 255, 255, 255), width=max(10, int(w * 0.03)))

    # Clear diagonal cutout halo for pencil + solid white pencil with sharp tip
    cx, cy = (x0 + x1) * 0.46, (y0 + y1) * 0.56
    angle = -0.95  # tilted upper-right like artwork
    import math
    cos_a, sin_a = math.cos(angle), math.sin(angle)

    def rot(px, py):
        return (cx + px * cos_a - py * sin_a, cy + px * sin_a + py * cos_a)

    plen = w * 0.52
    pw = w * 0.14
    halo_pad = w * 0.045
    halo_pts = [
        rot(-plen * 0.48 - halo_pad, -pw * 0.5 - halo_pad),
        rot(plen * 0.22 + halo_pad, -pw * 0.5 - halo_pad),
        rot(plen * 0.52 + halo_pad * 1.4, 0),
        rot(plen * 0.22 + halo_pad, pw * 0.5 + halo_pad),
        rot(-plen * 0.48 - halo_pad, pw * 0.5 + halo_pad),
    ]
    d.polygon(halo_pts, fill=(0, 0, 0, 0))

    body_pts = [
        rot(-plen * 0.45, -pw * 0.5),
        rot(plen * 0.20, -pw * 0.5),
        rot(plen * 0.20, pw * 0.5),
        rot(-plen * 0.45, pw * 0.5),
    ]
    d.polygon(body_pts, fill=(255, 255, 255, 255))
    tip_pts = [
        rot(plen * 0.23, -pw * 0.48),
        rot(plen * 0.50, 0),
        rot(plen * 0.23, pw * 0.48),
    ]
    d.polygon(tip_pts, fill=(255, 255, 255, 255))
    return im


def generate_brand_icons():
    raw = Image.open(SRC_LOGO)
    transparent = remove_outer_white_background(raw)
    # Trim very faint shadow halo so tight crop reflects true notebook silhouette
    px = transparent.load()
    w, h = transparent.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 75 and (r + g + b) / 3.0 > 180:
                px[x, y] = (r, g, b, 0)
    tight = crop_to_content(transparent)

    # Main icon (transparent RGBA, zoomed out 30% for generous breathing room)
    icon_1024 = place_centered(tight, 1024, 0.55)
    icon_1024.save(os.path.join(ASSETS_DIR, "icon.png"), "PNG")

    # Android adaptive foreground: 0.37 canvas (zoomed out 30% inside adaptive safe zone)
    fg_1024 = place_centered(tight, 1024, 0.37)
    fg_1024.save(os.path.join(ASSETS_DIR, "android-icon-foreground.png"), "PNG")

    # Android adaptive background (warm cream matching Light Skeuomorphic theme)
    bg_1024 = Image.new("RGBA", (1024, 1024), (253, 249, 241, 255))
    bg_1024.save(os.path.join(ASSETS_DIR, "android-icon-background.png"), "PNG")

    # Line-art cutout monochrome icon (matching 0.37 zoom-out inside adaptive safe zone)
    mono_1024 = build_monochrome_stencil(1024, 0.37)
    mono_1024.save(os.path.join(ASSETS_DIR, "android-icon-monochrome.png"), "PNG")

    # Splash icon (transparent centered notebook & pencil)
    splash_1024 = place_centered(tight, 1024, 0.48)
    splash_1024.save(os.path.join(ASSETS_DIR, "splash-icon.png"), "PNG")

    # Export clean DPI splash bitmaps so Android splash never uses default geometric keylines
    project_root = os.path.dirname(ASSETS_DIR)
    android_res = os.path.join(project_root, "android", "app", "src", "main", "res")
    splash_sizes = {
        "drawable-mdpi": 180,
        "drawable-hdpi": 270,
        "drawable-xhdpi": 360,
        "drawable-xxhdpi": 540,
        "drawable-xxxhdpi": 720,
    }
    for folder, sz in splash_sizes.items():
        dpath = os.path.join(android_res, folder)
        os.makedirs(dpath, exist_ok=True)
        resized_splash = place_centered(tight, sz, 0.52)
        resized_splash.save(os.path.join(dpath, "splashscreen_logo.png"), "PNG")

    # Export density mipmaps (.webp) cleanly matching Expo adaptive & legacy launcher scales
    legacy_composited = Image.alpha_composite(bg_1024, icon_1024)
    round_mask = Image.new("L", (1024, 1024), 0)
    ImageDraw.Draw(round_mask).ellipse([0, 0, 1024, 1024], fill=255)
    round_composited = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    round_composited.paste(legacy_composited, (0, 0), round_mask)

    mipmap_specs = {
        "mipmap-mdpi": (48, 108),
        "mipmap-hdpi": (72, 162),
        "mipmap-xhdpi": (96, 216),
        "mipmap-xxhdpi": (144, 324),
        "mipmap-xxxhdpi": (192, 432),
    }
    for mfolder, (leg_sz, adapt_sz) in mipmap_specs.items():
        mpath = os.path.join(android_res, mfolder)
        os.makedirs(mpath, exist_ok=True)
        legacy_composited.resize((leg_sz, leg_sz), Image.Resampling.LANCZOS).save(os.path.join(mpath, "ic_launcher.webp"), "WEBP", lossless=True)
        round_composited.resize((leg_sz, leg_sz), Image.Resampling.LANCZOS).save(os.path.join(mpath, "ic_launcher_round.webp"), "WEBP", lossless=True)
        fg_1024.resize((adapt_sz, adapt_sz), Image.Resampling.LANCZOS).save(os.path.join(mpath, "ic_launcher_foreground.webp"), "WEBP", lossless=True)
        bg_1024.resize((adapt_sz, adapt_sz), Image.Resampling.LANCZOS).save(os.path.join(mpath, "ic_launcher_background.webp"), "WEBP", lossless=True)
        mono_1024.resize((adapt_sz, adapt_sz), Image.Resampling.LANCZOS).save(os.path.join(mpath, "ic_launcher_monochrome.webp"), "WEBP", lossless=True)

    # Web favicon
    fav_192 = icon_1024.resize((192, 192), Image.Resampling.LANCZOS)
    fav_192.save(os.path.join(ASSETS_DIR, "favicon.png"), "PNG")
    print("Brand assets generated cleanly.")

def load_font(size: int, bold: bool = False):
    candidates = [
        r"C:\Windows\Fonts\segoeui.ttf" if not bold else r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arial.ttf" if not bold else r"C:\Windows\Fonts\arialbd.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()

def draw_paper_card(w: int, h: int, bg=(255, 253, 248, 255), border=(222, 212, 194, 255)):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Soft drop shadow
    d.rounded_rectangle([8, 10, w - 6, h - 4], radius=28, fill=(40, 32, 20, 28))
    # Paper card
    d.rounded_rectangle([4, 4, w - 8, h - 10], radius=26, fill=bg, outline=border, width=2)
    return im, d

def render_widget_previews():
    f_kicker = load_font(16, True)
    f_title = load_font(22, True)
    f_body = load_font(18, False)
    f_small = load_font(15, False)
    amber = (196, 119, 27, 255)
    ink = (36, 31, 25, 255)
    muted = (118, 107, 94, 255)
    soft = (244, 238, 226, 255)

    # 1. Quick Add (medium 420x230)
    im, d = draw_paper_card(420, 230)
    d.text((24, 20), "MYSPACE · QUICK CAPTURE", fill=amber, font=f_kicker)
    btns = [("Note", 24, 62), ("Journal", 216, 62), ("Memory", 24, 138), ("Checklist", 216, 138)]
    for lbl, bx, by in btns:
        d.rounded_rectangle([bx, by, bx + 174, by + 60], radius=16, fill=soft, outline=(224, 214, 196, 255), width=2)
        d.ellipse([bx + 14, by + 18, bx + 38, by + 42], fill=amber)
        d.text((bx + 50, by + 18), lbl, fill=ink, font=f_body)
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_quick_add.png"))

    # 2. Pinned Note (420x230)
    im, d = draw_paper_card(420, 230)
    d.rounded_rectangle([24, 20, 390, 26], radius=3, fill=amber)
    d.text((24, 38), "PINNED NOTE", fill=amber, font=f_kicker)
    d.text((24, 68), "Morning Architecture Notes", fill=ink, font=f_title)
    for y in (110, 144, 178):
        d.line([24, y + 22, 388, y + 22], fill=(224, 232, 242, 255), width=2)
    d.text((24, 106), "Focus on calm spacing and clear hierarchy.", fill=muted, font=f_body)
    d.text((24, 140), "Keep attachments linked transactionally.", fill=muted, font=f_body)
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_pinned_note.png"))

    # 3. Sticky Note (260x260)
    im, d = draw_paper_card(260, 260, bg=(255, 243, 176, 255), border=(232, 215, 130, 255))
    d.rounded_rectangle([96, 14, 160, 24], radius=5, fill=(214, 178, 72, 255))
    d.text((22, 36), "Quick Reminder", fill=ink, font=f_title)
    d.text((22, 78), "• Buy sourdough loaf", fill=ink, font=f_body)
    d.text((22, 110), "• Pack camera lens", fill=ink, font=f_body)
    d.text((22, 142), "• Call Alex at 5 PM", fill=ink, font=f_body)
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_sticky_notes.png"))

    # 4. Checklist (420x240)
    im, d = draw_paper_card(420, 240)
    d.text((24, 20), "CHECKLIST · 2/4 DONE", fill=(62, 132, 115, 255), font=f_kicker)
    d.text((24, 48), "Weekend Market", fill=ink, font=f_title)
    rows = [("Sourdough loaf", True), ("Fresh berries", True), ("Oat milk", False), ("Coffee beans", False)]
    for i, (txt, done) in enumerate(rows):
        ry = 90 + i * 33
        if done:
            d.rounded_rectangle([24, ry + 3, 44, ry + 23], radius=6, fill=(62, 132, 115, 255))
        else:
            d.rounded_rectangle([24, ry + 3, 44, ry + 23], radius=6, outline=muted, width=2)
        d.text((56, ry), txt, fill=muted if done else ink, font=f_body)
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_checklist.png"))

    # 5. Daily Journal (420x220)
    im, d = draw_paper_card(420, 220, bg=(250, 245, 234, 255))
    d.text((24, 20), "DAILY JOURNAL", fill=(90, 125, 91, 255), font=f_kicker)
    d.text((24, 50), "Evening Reflection", fill=ink, font=f_title)
    d.rounded_rectangle([24, 88, 386, 152], radius=14, fill=(255, 253, 248, 255), outline=(222, 212, 194, 255), width=2)
    d.text((38, 102), "What felt quietly meaningful today?", fill=muted, font=f_body)
    d.rounded_rectangle([24, 164, 134, 194], radius=12, fill=(230, 240, 230, 255))
    d.text((38, 169), "Calm · Gratitude", fill=(60, 95, 62, 255), font=f_small)
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_daily_journal.png"))

    # 6. Calendar Grid (420x280)
    im, d = draw_paper_card(420, 280)
    d.text((24, 20), "MYSPACE CALENDAR", fill=amber, font=f_kicker)
    d.text((24, 46), "November 2026", fill=ink, font=f_title)
    days = ["M", "T", "W", "T", "F", "S", "S"]
    for c, wd in enumerate(days):
        d.text((32 + c * 52, 84), wd, fill=muted, font=f_small)
    for row in range(4):
        for col in range(7):
            num = row * 7 + col + 1
            cx = 24 + col * 52
            cy = 110 + row * 38
            if num == 18:
                d.rounded_rectangle([cx, cy, cx + 36, cy + 32], radius=10, fill=amber)
                d.text((cx + 9, cy + 5), str(num), fill=(255, 255, 255, 255), font=f_small)
            else:
                d.text((cx + 9, cy + 5), str(num), fill=ink, font=f_small)
            if num in (4, 11, 18, 24):
                d.ellipse([cx + 15, cy + 27, cx + 21, cy + 33], fill=(62, 132, 115, 255))
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_calendar.png"))

    # 7. Upcoming Events (420x250)
    im, d = draw_paper_card(420, 250)
    d.text((24, 20), "UPCOMING EVENTS", fill=(74, 123, 157, 255), font=f_kicker)
    evs = [("Today · 09:00", "Morning Planning", amber), ("Tomorrow · 17:30", "Coffee & Catchup", (62, 132, 115, 255)), ("Fri · 20:00", "Reading Hour", (168, 92, 111, 255))]
    for i, (dt, ttl, col) in enumerate(evs):
        ey = 56 + i * 56
        d.rounded_rectangle([24, ey, 388, ey + 46], radius=12, fill=soft)
        d.rounded_rectangle([24, ey + 8, 30, ey + 38], radius=3, fill=col)
        d.text((42, ey + 5), ttl, fill=ink, font=f_body)
        d.text((42, ey + 26), dt, fill=muted, font=f_small)
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_calendar_events.png"))

    # 8. Quick Memory (260x260)
    im, d = draw_paper_card(260, 260, bg=(252, 242, 244, 255), border=(234, 210, 216, 255))
    d.text((22, 24), "MEMORY SPARK", fill=(168, 92, 111, 255), font=f_kicker)
    d.text((22, 58), "Preserve a Moment", fill=ink, font=f_title)
    d.rounded_rectangle([22, 108, 232, 186], radius=16, fill=(255, 252, 252, 255), outline=(234, 210, 216, 255), width=2)
    d.text((36, 134), "Photo · Place · Story", fill=muted, font=f_body)
    d.rounded_rectangle([22, 200, 148, 236], radius=12, fill=(168, 92, 111, 255))
    d.text((40, 207), "Capture Now", fill=(255, 255, 255, 255), font=f_small)
    im.save(os.path.join(WIDGET_DRAWABLES_DIR, "widget_preview_quick_memory.png"))
    print("Widget previews generated cleanly.")

if __name__ == "__main__":
    generate_brand_icons()
    render_widget_previews()
