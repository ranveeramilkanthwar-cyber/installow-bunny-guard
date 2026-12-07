import ctypes
import math
import random
import threading
import time
import tkinter as tk

TRANSPARENT_KEY = "#010203"
GWL_EXSTYLE = -20
WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_NOACTIVATE = 0x08000000


def _apply_overlay_styles(root: tk.Tk) -> None:
    try:
        hwnd = ctypes.windll.user32.GetParent(root.winfo_id())
        if not hwnd:
            hwnd = root.winfo_id()
        style = ctypes.windll.user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        style |= WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        ctypes.windll.user32.SetWindowLongW(hwnd, GWL_EXSTYLE, style)
    except Exception:
        pass


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _ease_out_back(t: float) -> float:
    c1 = 1.70158
    c3 = c1 + 1.0
    return 1.0 + c3 * ((t - 1.0) ** 3) + c1 * ((t - 1.0) ** 2)


def _ease_out_cubic(t: float) -> float:
    return 1.0 - (1.0 - t) ** 3


def _ease_in_out_sine(t: float) -> float:
    return 0.5 - 0.5 * math.cos(math.pi * t)


def _draw_count_pill(canvas: tk.Canvas, cx: float, pill_y: float, count: int) -> None:
    num_str = str(count)
    pill_w = max(36, 18 + len(num_str) * 10)
    pill_x1 = cx + 44
    pill_y1 = pill_y - 11
    pill_x2 = pill_x1 + pill_w
    pill_y2 = pill_y1 + 28
    r = 14
    canvas.create_oval(pill_x1, pill_y1, pill_x1 + r * 2, pill_y2, fill="#FFFFFF", outline="#FF7AA8", width=2)
    canvas.create_oval(pill_x2 - r * 2, pill_y1, pill_x2, pill_y2, fill="#FFFFFF", outline="#FF7AA8", width=2)
    canvas.create_rectangle(pill_x1 + r, pill_y1, pill_x2 - r, pill_y2, fill="#FFFFFF", outline="")
    canvas.create_line(pill_x1 + r, pill_y1, pill_x2 - r, pill_y1, fill="#FF7AA8", width=2)
    canvas.create_line(pill_x1 + r, pill_y2, pill_x2 - r, pill_y2, fill="#FF7AA8", width=2)
    canvas.create_text(
        (pill_x1 + pill_x2) / 2.0,
        (pill_y1 + pill_y2) / 2.0,
        text=num_str,
        fill="#D6336C",
        font=("Segoe UI", 12, "bold"),
    )


def _draw_fluffy_rabbit(
    canvas: tk.Canvas,
    cx: float,
    cy: float,
    dir_sign: int,
    sx: float,
    sy: float,
    pitch: float,
    ear_lag: float,
    ear_perk: float,
    walk_phase: float,
    hind_kick: float,
    groom_phase: float,
    head_offset_x: float,
    head_offset_y: float,
    head_tilt: float,
    expr: str,
    nose_twitch: float,
    breath: float = 0.0,
    tail_wag: float = 0.0,
    tongue_out: bool = False,
    yawn_open: float = 0.0,
    shy_paws: float = 0.0,
    thump_lift: float = 0.0,
    arm_reach: float = 0.0,
    click_press: float = 0.0,
    arm_wave: float = 0.0,
    close_target_x: float = 0.0,
    close_target_y: float = 0.0,
    colors=None,
    ear_style: str = "upright",
    ear_len: float = 1.0,
    accessory: str = "",
) -> None:
    """Render an articulated, fluffy rabbit with customizable color palette, body proportions, and ear style."""
    pal = colors or {}
    fur = pal.get("fur", "#FFFAFC")
    fur_cream = pal.get("belly", "#FFF3F8")
    fur_shadow = pal.get("shadow", "#FFE9F2")
    outline = pal.get("outline", "#E686A9")
    pink_inner = pal.get("inner_ear", "#FFB4CF")
    cheek = pal.get("cheek_hot", "#FF8FB8") if expr in ("love", "shy", "happy") else pal.get("cheek", "#FF9EC2")
    eye_dark = "#38212E"
    nose_pink = pal.get("nose", "#FF6397")

    cos_p = math.cos(pitch)
    sin_p = math.sin(pitch)

    def tx(dx: float, dy: float):
        rx = dx * dir_sign * sx
        ry = dy * sy
        px = rx * cos_p - ry * sin_p
        py = rx * sin_p + ry * cos_p
        return cx + px, cy + py

    def tx_head(dx: float, dy: float):
        # Rotate head slightly around neck pivot (0, -6) for expressive head tilts!
        ct = math.cos(head_tilt)
        st = math.sin(head_tilt)
        hx0 = dx * ct - (dy + 6.0) * st
        hy0 = dx * st + (dy + 6.0) * ct - 6.0
        return tx(hx0 + head_offset_x, hy0 + head_offset_y)

    def oval_scaled(dx1: float, dy1: float, dx2: float, dy2: float, head_space: bool = False, **kw):
        fn = tx_head if head_space else tx
        x1, y1 = fn(dx1, dy1)
        x2, y2 = fn(dx2, dy2)
        canvas.create_oval(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2), **kw)

    # Soft ground shadow
    sh_scale = max(0.48, 1.0 - abs(hind_kick) * 0.28)
    oval_scaled(-33 * sh_scale, 44, 33 * sh_scale, 55, fill="#E8C8D4", outline="")

    # Multi-puff fluffy cotton tail with wag
    tail_bob = hind_kick * 4.5 + math.sin(walk_phase * 2.0) * 1.5
    tail_x_wag = tail_wag * 3.8
    for tdx, tdy, tr in ((-43, 18, 10), (-36, 13, 9), (-37, 24, 9), (-30, 19, 8)):
        oval_scaled(
            tdx + tail_x_wag - tr, tdy + tail_bob - tr,
            tdx + tail_x_wag + tr, tdy + tail_bob + tr,
            fill=fur, outline=outline, width=1.8
        )
    oval_scaled(-42 + tail_x_wag, 11 + tail_bob, -26 + tail_x_wag, 26 + tail_bob, fill=fur, outline="")

    # Articulated Hind Legs (haunch + ankle + big fluffy rabbit foot + pink sole pad when leaping)
    # Diagonal gait: left hind pairs with right front; right hind pairs with left front
    l_hy = 31 - walk_phase * 5.2 + hind_kick * 13.0
    r_hy = 31 + walk_phase * 5.2 + hind_kick * 13.0 - thump_lift * 16.0
    l_hx = -21 - hind_kick * 6.5 - walk_phase * 2.5
    r_hx = 19 - hind_kick * 4.5 + walk_phase * 2.5

    # Back hind leg (left)
    oval_scaled(l_hx - 12, l_hy - 13, l_hx + 11, l_hy + 11, fill=fur_shadow, outline=outline, width=2)
    oval_scaled(l_hx - 15, l_hy + 5, l_hx + 12, l_hy + 19, fill=fur, outline=outline, width=2)
    if hind_kick > 0.35:
        oval_scaled(l_hx - 9, l_hy + 8, l_hx - 1, l_hy + 15, fill=pink_inner, outline="")

    # Front hind leg (right — also raises to thump!)
    oval_scaled(r_hx - 12, r_hy - 13, r_hx + 11, r_hy + 11, fill=fur_shadow, outline=outline, width=2)
    oval_scaled(r_hx - 11, r_hy + 5, r_hx + 16, r_hy + 19, fill=fur, outline=outline, width=2)
    if hind_kick > 0.35 or thump_lift > 0.3:
        oval_scaled(r_hx + 1, r_hy + 8, r_hx + 9, r_hy + 15, fill=pink_inner, outline="")

    # Articulated 2-segment floppy ears (upright, lop, tall, or short dwarf!)
    for side_idx, (ex_base, lag_mul) in enumerate(((-15, 1.15), (15, 0.88))):
        groom_drop = groom_phase * 14.0 if side_idx == 1 else 0.0
        if ear_style == "lop":
            # Cute drooping lop ears hanging outward and gently flopping!
            side_dir = -1.0 if side_idx == 0 else 1.0
            flop = ear_lag * 0.9 - ear_perk * 6.0 + groom_drop * 0.6
            ex_out = side_dir * (27.0 + ear_perk * 3.0)
            oval_scaled(ex_base - 8, -42, ex_base + 8, -18, head_space=True, fill=fur, outline=outline, width=2)
            oval_scaled(ex_out - 9, -28 + flop, ex_out + 9, 14 + flop, head_space=True, fill=fur, outline=outline, width=2)
            oval_scaled(ex_out - 4.5, -18 + flop, ex_out + 4.5, 6 + flop, head_space=True, fill=pink_inner, outline="")
        else:
            perk_asym = (ear_perk * 6.5) if (expr == "curious" and side_idx == 1) else (ear_perk * 4.0)
            span_base = 36.0 * ear_len
            span_tip = 71.0 * ear_len
            base_top = -20.0 - span_base - perk_asym + ear_lag * 0.45 * lag_mul + groom_drop * 0.4
            tip_top = -20.0 - span_tip - perk_asym * 1.4 + ear_lag * 1.48 * lag_mul + groom_drop
            tip_x_shift = -ear_lag * 0.55 - groom_phase * (7.0 if side_idx == 1 else 0.0)

            oval_scaled(ex_base - 10, base_top, ex_base + 10, -20, head_space=True, fill=fur, outline=outline, width=2)
            oval_scaled(ex_base - 9 + tip_x_shift, tip_top, ex_base + 9 + tip_x_shift, base_top + 18, head_space=True, fill=fur, outline=outline, width=2)
            oval_scaled(ex_base - 4.8 + tip_x_shift * 0.65, tip_top + 10, ex_base + 4.8 + tip_x_shift * 0.65, -28, head_space=True, fill=pink_inner, outline="")

    # Optional cute head accessory (flower / star / bow)
    if accessory == "flower":
        ax, ay = tx_head(18, -41)
        canvas.create_oval(ax - 5, ay - 5, ax + 5, ay + 5, fill="#FFD166", outline="#F08C00", width=1.4)
        canvas.create_oval(ax - 2, ay - 2, ax + 2, ay + 2, fill="#FF6B9D", outline="")
    elif accessory == "bow":
        ax, ay = tx_head(-18, -42)
        canvas.create_polygon(ax - 7, ay - 4, ax, ay, ax - 7, ay + 4, fill="#FF85B3", outline="#D6336C", width=1.2)
        canvas.create_polygon(ax + 7, ay - 4, ax, ay, ax + 7, ay + 4, fill="#FF85B3", outline="#D6336C", width=1.2)
        canvas.create_oval(ax - 2, ay - 2, ax + 2, ay + 2, fill="#FFFFFF", outline="#D6336C", width=1)

    # Fluffy torso with subtle breathing expansion & chest ruff
    b_w = breath * 1.6
    b_h = breath * 1.2
    oval_scaled(-30 - b_w, -5 - b_h, 30 + b_w, 44, fill=fur, outline=outline, width=2)
    oval_scaled(-19, 3, 19, 39, fill=fur_cream, outline="")
    oval_scaled(-14, -4, -2, 10, fill=fur, outline="")
    oval_scaled(2, -4, 14, 10, fill=fur, outline="")

    # Back front paw (steps diagonally OR comes up in shy/wave pose!)
    if shy_paws > 0.05:
        sx_p = -18 + shy_paws * 9.0
        sy_p = 12 - shy_paws * 16.0
        oval_scaled(sx_p - 7, sy_p - 8, sx_p + 7, sy_p + 9, fill=fur, outline=outline, width=2)
    else:
        l_py = 14 - walk_phase * 5.8 + hind_kick * 3.0
        l_px = -26 - walk_phase * 3.5 - hind_kick * 2.0
        oval_scaled(l_px - 8, l_py - 8, l_px + 8, l_py + 12, fill=fur, outline=outline, width=2)

    # Fluffy head with cheek tufts & top curl
    oval_scaled(-29, -45, 29, 5, head_space=True, fill=fur, outline=outline, width=2)
    oval_scaled(-32, -24, -16, -4, head_space=True, fill=fur, outline="")
    oval_scaled(16, -24, 32, -4, head_space=True, fill=fur, outline="")
    oval_scaled(-6, -50, 6, -39, head_space=True, fill=fur, outline=outline, width=1.6)
    oval_scaled(-8, -44, 8, -35, head_space=True, fill=fur, outline="")

    # Rosy cheeks (larger & warmer during love/shy/happy!)
    blush_r = 1.6 if expr in ("love", "shy", "happy") else 0.0
    oval_scaled(-22 - blush_r, -17 - blush_r * 0.5, -10 + blush_r, -9 + blush_r * 0.5, head_space=True, fill=cheek, outline="")
    oval_scaled(10 - blush_r, -17 - blush_r * 0.5, 22 + blush_r, -9 + blush_r * 0.5, head_space=True, fill=cheek, outline="")

    # Rich Facial Expressions!
    if expr == "happy":
        for ex in (-11, 12):
            x1, y1 = tx_head(ex - 5.5, -25)
            x2, y2 = tx_head(ex + 5.5, -17)
            canvas.create_arc(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2), start=20, extent=140, style=tk.ARC, outline=eye_dark, width=2.6)
    elif expr == "love":
        for ex in (-11, 12):
            hx_c, hy_c = tx_head(ex, -22)
            canvas.create_text(hx_c, hy_c, text="♥", fill="#FF4D8D", font=("Segoe UI", 12, "bold"))
    elif expr == "wink":
        # Left eye winking ^, right eye bright & sparkling!
        x1, y1 = tx_head(-16.5, -25)
        x2, y2 = tx_head(-5.5, -17)
        canvas.create_arc(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2), start=20, extent=140, style=tk.ARC, outline=eye_dark, width=2.6)
        oval_scaled(7.2, -27.8, 16.8, -18.2, head_space=True, fill=eye_dark, outline="")
        oval_scaled(9.6, -25.8, 12.6, -22.8, head_space=True, fill="#FFFFFF", outline="")
        oval_scaled(13.0, -21.2, 14.5, -19.7, head_space=True, fill="#FFFFFF", outline="")
    elif expr in ("blink", "sleep", "shy"):
        for ex in (-11, 12):
            x1, y1 = tx_head(ex - 5, -21)
            x2, y2 = tx_head(ex + 5, -21)
            if expr in ("sleep", "shy"):
                canvas.create_arc(min(x1, x2), min(y1, y2) - 4, max(x1, x2), max(y1, y2) + 4, start=200, extent=140, style=tk.ARC, outline=eye_dark, width=2.4)
            else:
                canvas.create_line(x1, y1, x2, y2, fill=eye_dark, width=2.5, capstyle=tk.ROUND)
    else:
        eye_r = 5.6 if expr in ("curious", "surprised") else 4.8
        for ex in (-11, 12):
            oval_scaled(ex - eye_r, -23 - eye_r, ex + eye_r, -23 + eye_r, head_space=True, fill=eye_dark, outline="")
            oval_scaled(ex - 2.3, -26.0, ex + 0.7, -23.0, head_space=True, fill="#FFFFFF", outline="")
            oval_scaled(ex + 1.0, -21.2, ex + 2.5, -19.7, head_space=True, fill="#FFFFFF", outline="")
            if expr in ("curious", "surprised"):
                bx1, by1 = tx_head(ex - 4.5, -31)
                bx2, by2 = tx_head(ex + 4.5, -33)
                canvas.create_line(bx1, by1, bx2, by2, fill="#C57B96", width=1.8, capstyle=tk.ROUND)

    # Delicate whiskers
    for side in (-1, 1):
        for wy in (-15, -12):
            wx1, wy1 = tx_head(side * 14, wy)
            wx2, wy2 = tx_head(side * 28, wy + (1.2 if wy == -12 else -2.0))
            canvas.create_line(wx1, wy1, wx2, wy2, fill="#D890AB", width=1.4, capstyle=tk.ROUND)

    # Twitching pink nose
    ny = -15 + nose_twitch
    oval_scaled(-3.8, ny - 2.3, 4.2, ny + 2.7, head_space=True, fill=nose_pink, outline="")

    # Mouth: yawn oval, surprised 'o', cheeky tongue blep, or cozy 'w' smile
    if yawn_open > 0.15:
        yr = 3.5 * yawn_open
        oval_scaled(-3.5, -10 - yr, 4.0, -9 + yr, head_space=True, fill="#FF8FB8", outline="#B56582", width=1.6)
    elif expr == "surprised":
        oval_scaled(-3.0, -11, 3.5, -5, head_space=True, fill="#FF99BE", outline="#B56582", width=1.6)
    else:
        for m_start, m_end in ((-6.5, 1.0), (-0.5, 7.0)):
            mx1, my1 = tx_head(m_start, -14)
            mx2, my2 = tx_head(m_end, -7)
            canvas.create_arc(min(mx1, mx2), min(my1, my2), max(mx1, mx2), max(my1, my2), start=200, extent=140, style=tk.ARC, outline="#B56582", width=2)
        if tongue_out or expr == "wink":
            oval_scaled(-2.2, -9.5, 2.8, -4.5, head_space=True, fill="#FF79A8", outline="#C86387", width=1.2)

    # Right front arm / paw (reaching, waving, grooming, shy chin pose, or walking!)
    if arm_reach > 0.08:
        rest_x, rest_y = tx(23, 14 + walk_phase * 5.8 + hind_kick * 3.0)
        paw_tip_x = rest_x + (close_target_x - rest_x) * arm_reach + arm_wave * 11.0
        paw_tip_y = rest_y + (close_target_y - rest_y) * arm_reach + click_press * 4.5
        arm_base_x, arm_base_y = tx(20, 12)
        canvas.create_line(arm_base_x, arm_base_y, paw_tip_x, paw_tip_y, fill=outline, width=16, capstyle=tk.ROUND)
        canvas.create_line(arm_base_x, arm_base_y, paw_tip_x, paw_tip_y, fill=fur, width=12, capstyle=tk.ROUND)
        canvas.create_oval(paw_tip_x - 9.5, paw_tip_y - 9.5, paw_tip_x + 9.5, paw_tip_y + 9.5, fill=fur, outline=outline, width=2)
        canvas.create_oval(paw_tip_x - 4.5, paw_tip_y - 3.5, paw_tip_x + 4.5, paw_tip_y + 4.5, fill=pink_inner, outline="")
        for bdx, bdy in ((-4, -5), (0, -6), (4, -5)):
            canvas.create_oval(paw_tip_x + bdx - 1.8, paw_tip_y + bdy - 1.8, paw_tip_x + bdx + 1.8, paw_tip_y + bdy + 1.8, fill=pink_inner, outline="")
    elif groom_phase > 0.05:
        gx = 18 - groom_phase * 4.5
        gy = 14 - groom_phase * 41.0
        oval_scaled(gx - 7.5, gy - 9.5, gx + 8.5, gy + 9.5, fill=fur, outline=outline, width=2)
    elif shy_paws > 0.05:
        rx_p = 18 - shy_paws * 8.0
        ry_p = 12 - shy_paws * 16.0
        oval_scaled(rx_p - 7, ry_p - 8, rx_p + 7, ry_p + 9, fill=fur, outline=outline, width=2)
    else:
        r_py = 14 + walk_phase * 5.8 + hind_kick * 3.0
        r_px = 26 + walk_phase * 3.5 + hind_kick * 2.0
        oval_scaled(r_px - 8, r_py - 8, r_px + 8, r_py + 12, fill=fur, outline=outline, width=2)


def run_bunny_overlay(
    tab_x: int,
    tab_y: int,
    win_left: int = 0,
    win_top: int = 0,
    win_width: int = 1280,
    win_height: int = 800,
    count: int = 0,
    uia_rect=None,
    uia_resolver=None,
    on_paw_touch=None,
) -> None:
    """Slow, lifelike 60-FPS fluffy rabbit that walks & jumps to the Instagram tab and clicks Close."""
    root = tk.Tk()
    root.overrideredirect(True)
    root.attributes("-topmost", True)
    root.attributes("-transparentcolor", TRANSPARENT_KEY)
    root.configure(bg=TRANSPARENT_KEY)

    screen_w = root.winfo_screenwidth()
    screen_h = root.winfo_screenheight()
    root.geometry(f"{screen_w}x{screen_h}+0+0")

    canvas = tk.Canvas(
        root,
        width=screen_w,
        height=screen_h,
        bg=TRANSPARENT_KEY,
        highlightthickness=0,
        bd=0,
    )
    canvas.pack(fill=tk.BOTH, expand=True)
    root.update_idletasks()
    _apply_overlay_styles(root)

    def resolve_close_point(rect_dict):
        if isinstance(rect_dict, dict) and rect_dict.get("uiaW") and rect_dict.get("uiaH"):
            try:
                sx = screen_w / float(rect_dict["uiaW"])
                sy = screen_h / float(rect_dict["uiaH"])
                if rect_dict.get("closeX") is not None:
                    rx = float(rect_dict["closeX"]) * sx
                    ry = float(rect_dict["closeY"]) * sy
                else:
                    rx = (float(rect_dict["left"]) + max(18.0, float(rect_dict["width"]) - 15.0)) * sx
                    ry = (float(rect_dict["top"]) + float(rect_dict["height"]) * 0.5) * sy
                return _clamp(rx, 80, screen_w - 80), _clamp(ry, 8, screen_h - 180)
            except Exception:
                pass
        return _clamp(float(tab_x), 80, screen_w - 80), _clamp(float(tab_y), 8, screen_h - 180)

    init_cx, init_cy = resolve_close_point(uia_rect)
    target_state = {
        "close_x": init_cx,
        "close_y": init_cy,
        "desired_close_x": init_cx,
        "desired_close_y": init_cy,
    }

    if uia_resolver is not None and uia_rect is None:
        def _bg_uia():
            try:
                found = uia_resolver()
                if found:
                    nx, ny = resolve_close_point(found)
                    target_state["desired_close_x"] = nx
                    target_state["desired_close_y"] = ny
            except Exception:
                pass

        threading.Thread(target=_bg_uia, daemon=True).start()

    start_x = _clamp(win_left + win_width * 0.45, 120, screen_w - 140)
    start_y = float(screen_h + 95)
    entry_y = float(screen_h - 92)

    t_peek = 0.90
    t_travel = 2.95
    t_aim = 0.80
    t_click = 0.48
    t_bye = 0.85

    num_cycles = 4
    puffs = []
    sparkles = []

    prev_y = start_y
    prev_cycle_landed = -1
    pill_y_lag = start_y
    ear_lag_spring = 0.0
    paw_notified = False
    sparkles_spawned = False
    t0 = time.perf_counter()
    last_frame_t = t0

    def spawn_puffs(px: float, py: float, count_n: int = 3) -> None:
        for _ in range(count_n):
            puffs.append([
                px + random.uniform(-18, 18),
                py + random.uniform(-3, 6),
                random.uniform(4.5, 8.0),
                0.0,
                random.uniform(0.45, 0.70),
            ])

    def spawn_tap_sparkles(sx: float, sy: float) -> None:
        palette = ["#FF5F9E", "#FF9CC0", "#FFD166", "#FF85B3", "#FFFFFF"]
        for i in range(12):
            ang = (2.0 * math.pi * i) / 12.0 + random.uniform(-0.14, 0.14)
            spd = random.uniform(38.0, 92.0)
            sparkles.append([
                sx,
                sy,
                math.cos(ang) * spd,
                math.sin(ang) * spd,
                0.0,
                random.uniform(0.42, 0.65),
                random.choice(palette),
            ])

    def tick() -> None:
        nonlocal prev_y, prev_cycle_landed, pill_y_lag, ear_lag_spring, paw_notified, sparkles_spawned, last_frame_t
        now = time.perf_counter()
        dt = min(0.05, max(0.001, now - last_frame_t))
        last_frame_t = now
        elapsed = now - t0

        target_state["close_x"] += (target_state["desired_close_x"] - target_state["close_x"]) * min(1.0, dt * 8.0)
        target_state["close_y"] += (target_state["desired_close_y"] - target_state["close_y"]) * min(1.0, dt * 8.0)
        close_x = target_state["close_x"]
        close_y = target_state["close_y"]

        sit_x = _clamp(close_x - 24.0, 95.0, screen_w - 130.0)
        sit_y = _clamp(close_y + 74.0, 78.0, screen_h - 150.0)

        for p in puffs:
            p[3] += dt
        puffs[:] = [p for p in puffs if p[3] < p[4]]

        for sp in sparkles:
            sp[0] += sp[2] * dt
            sp[1] += sp[3] * dt
            sp[3] += 160.0 * dt
            sp[4] += dt
        sparkles[:] = [sp for sp in sparkles if sp[4] < sp[5]]

        cur_x = start_x
        cur_y = entry_y
        sx, sy = 1.0, 1.0
        pitch = 0.0
        ear_perk = 0.0
        walk_phase = 0.0
        hind_kick = 0.0
        look_offset = 0.0
        head_tilt = 0.0
        arm_reach = 0.0
        click_press = 0.0
        arm_wave = 0.0
        expr = "normal"
        tap_ring_p = 0.0

        if elapsed <= t_peek:
            u = elapsed / t_peek
            if u < 0.55:
                sub = u / 0.55
                cur_x = start_x
                cur_y = start_y + (entry_y - start_y) * _ease_out_back(sub)
                sx = 0.94 + 0.06 * sub
                sy = 1.06 - 0.06 * sub
            else:
                sub = (u - 0.55) / 0.45
                cur_x = start_x
                cur_y = entry_y
                look_offset = math.sin(sub * math.pi * 2.0) * 4.5
                head_tilt = math.sin(sub * math.pi * 2.0) * 0.14
                ear_perk = math.sin(sub * math.pi) * 1.0
                expr = "curious"

        elif elapsed <= t_peek + t_travel:
            u = (elapsed - t_peek) / t_travel
            cycle_f = u * num_cycles
            c_idx = int(cycle_f)
            c_u = cycle_f - c_idx
            walk_share = 0.38
            if c_u < walk_share:
                local_w = c_u / walk_share
                progress = (c_idx + 0.22 * _ease_in_out_sine(local_w)) / num_cycles
                walk_phase = math.sin(local_w * math.pi * 3.0)
                if local_w > 0.72:
                    crouch = (local_w - 0.72) / 0.28
                    sx = 1.0 + 0.13 * crouch
                    sy = 1.0 - 0.12 * crouch
                    pitch = 0.05 * crouch
                jump_lift = 0.0
            else:
                local_j = (c_u - walk_share) / (1.0 - walk_share)
                progress = (c_idx + 0.22 + 0.78 * _ease_in_out_sine(local_j)) / num_cycles
                arc = 4.0 * local_j * (1.0 - local_j)
                jump_lift = 36.0 * arc
                hind_kick = arc * 0.95
                pitch = (0.5 - local_j) * -0.24
                if local_j > 0.85:
                    land = (local_j - 0.85) / 0.15
                    sx = 1.0 + 0.14 * land
                    sy = 1.0 - 0.12 * land
                    if c_idx != prev_cycle_landed:
                        prev_cycle_landed = c_idx
                        spawn_puffs(cur_x, entry_y + (sit_y - entry_y) * progress + 44, 3)
                else:
                    sx = 1.0 - 0.08 * arc
                    sy = 1.0 + 0.10 * arc

            cur_x = start_x + (sit_x - start_x) * progress
            base_y = entry_y + (sit_y - entry_y) * progress
            cur_y = base_y - jump_lift
            if 0.48 < u < 0.54:
                expr = "blink"

        elif elapsed <= t_peek + t_travel + t_aim:
            u = (elapsed - t_peek - t_travel) / t_aim
            cur_x = sit_x
            cur_y = sit_y
            ear_perk = 1.0
            look_offset = 2.0 * min(1.0, u * 1.6)
            head_tilt = 0.10 * math.sin(u * math.pi)
            arm_reach = _ease_in_out_sine(u)
            expr = "curious"

        elif elapsed <= t_peek + t_travel + t_aim + t_click:
            u = (elapsed - t_peek - t_travel - t_aim) / t_click
            cur_x = sit_x
            cur_y = sit_y
            ear_perk = 0.8
            look_offset = 2.0
            arm_reach = 1.0
            click_press = math.sin(min(1.0, u * 1.4) * math.pi)
            tap_ring_p = u
            expr = "happy"

            if u >= 0.25 and not paw_notified:
                paw_notified = True
                if on_paw_touch is not None:
                    try:
                        on_paw_touch()
                    except Exception:
                        pass

            if u >= 0.25 and not sparkles_spawned:
                sparkles_spawned = True
                spawn_tap_sparkles(close_x, close_y)

        elif elapsed <= t_peek + t_travel + t_aim + t_click + t_bye:
            u = (elapsed - t_peek - t_travel - t_aim - t_click) / t_bye
            cur_x = sit_x
            cur_y = sit_y + _ease_out_cubic(u) * 180.0
            arm_reach = max(0.0, 0.55 * (1.0 - u))
            arm_wave = math.sin(u * math.pi * 4.0) * (1.0 - u)
            expr = "wink" if u < 0.55 else "happy"

        else:
            root.destroy()
            return

        vy = (cur_y - prev_y) / dt
        prev_y = cur_y
        target_ear_lag = _clamp(vy * 0.014, -7.0, 7.0)
        ear_lag_spring += (target_ear_lag - ear_lag_spring) * min(1.0, dt * 16.0)
        pill_y_lag += (cur_y - pill_y_lag) * min(1.0, dt * 12.0)

        canvas.delete("all")
        for p in puffs:
            px, py, pr, age, max_age = p
            if age < max_age:
                r = pr * (0.6 + 0.75 * (age / max_age))
                canvas.create_oval(px - r, py - r, px + r, py + r, fill="#FFE8F1", outline="")

        _draw_fluffy_rabbit(
            canvas=canvas,
            cx=cur_x,
            cy=cur_y,
            dir_sign=1,
            sx=sx,
            sy=sy,
            pitch=pitch,
            ear_lag=ear_lag_spring,
            ear_perk=ear_perk,
            walk_phase=walk_phase,
            hind_kick=hind_kick,
            groom_phase=0.0,
            head_offset_x=look_offset,
            head_offset_y=0.0,
            head_tilt=head_tilt,
            expr=expr,
            nose_twitch=math.sin(elapsed * 12.0) * 0.6,
            breath=math.sin(elapsed * 2.8),
            tail_wag=math.sin(elapsed * 7.0) * 0.4,
            arm_reach=arm_reach,
            click_press=click_press,
            arm_wave=arm_wave,
            close_target_x=close_x,
            close_target_y=close_y,
        )

        if 0.0 < tap_ring_p < 1.0:
            ring_r = 6.0 + tap_ring_p * 26.0
            canvas.create_oval(close_x - ring_r, close_y - ring_r, close_x + ring_r, close_y + ring_r, outline="#FF5F9E", width=3)

        for sp in sparkles:
            spx, spy, _, _, sage, smax, scolor = sp
            if sage < smax:
                sr = max(1.5, 4.2 * (1.0 - sage / smax))
                canvas.create_oval(spx - sr, spy - sr, spx + sr, spy + sr, fill=scolor, outline="")

        _draw_count_pill(canvas, cur_x, pill_y_lag, count)
        root.after(16, tick)

    root.after(8, tick)
    root.mainloop()


def _apply_widget_styles(win: tk.Toplevel) -> None:
    try:
        hwnd = ctypes.windll.user32.GetParent(win.winfo_id())
        if not hwnd:
            hwnd = win.winfo_id()
        style = ctypes.windll.user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        style |= WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        ctypes.windll.user32.SetWindowLongW(hwnd, GWL_EXSTYLE, style)
    except Exception:
        pass


def run_bunny_break_overlay(
    duration_seconds: int = 120,
    count: int = 0,
    win_left: int = 0,
    win_top: int = 0,
    win_width: int = 1280,
    win_height: int = 800,
    stop_event=None,
    on_break_started=None,
    on_break_finished=None,
    on_break_cancelled=None,
) -> None:
    """Whole-screen joyful 4-bunny playground break with distinct colors/shapes & right-side 3s cancel."""
    root = tk.Tk()
    root.overrideredirect(True)
    root.attributes("-topmost", True)
    root.attributes("-transparentcolor", TRANSPARENT_KEY)
    root.configure(bg=TRANSPARENT_KEY)

    screen_w = root.winfo_screenwidth()
    screen_h = root.winfo_screenheight()
    root.geometry(f"{screen_w}x{screen_h}+0+0")

    canvas = tk.Canvas(
        root,
        width=screen_w,
        height=screen_h,
        bg=TRANSPARENT_KEY,
        highlightthickness=0,
        bd=0,
    )
    canvas.pack(fill=tk.BOTH, expand=True)
    root.update_idletasks()
    _apply_overlay_styles(root)

    # --- Right-Side Center 3-Second Hold 'X' Break-Cancel Widget (only right-side, softly translucent) ---
    cancel_state = {"holding": False, "hold_t0": 0.0, "cancelled": False}
    close_win = tk.Toplevel(root)
    close_win.overrideredirect(True)
    close_win.attributes("-topmost", True)
    close_win.attributes("-transparentcolor", TRANSPARENT_KEY)
    try:
        close_win.attributes("-alpha", 0.90)
    except Exception:
        pass
    close_win.configure(bg=TRANSPARENT_KEY)
    cw_w, cw_h = 68, 84
    cw_x = max(0, screen_w - cw_w - 10)
    cw_y = max(0, screen_h // 2 - cw_h // 2)
    close_win.geometry(f"{cw_w}x{cw_h}+{cw_x}+{cw_y}")

    cw_canvas = tk.Canvas(close_win, width=cw_w, height=cw_h, bg=TRANSPARENT_KEY, highlightthickness=0, bd=0, cursor="hand2")
    cw_canvas.pack(fill=tk.BOTH, expand=True)
    close_win.update_idletasks()
    _apply_widget_styles(close_win)

    def draw_cancel_widget(progress: float, secs_text: str) -> None:
        cw_canvas.delete("all")
        cx_b, cy_b = 34, 28
        cw_canvas.create_oval(cx_b - 23, cy_b - 23, cx_b + 23, cy_b + 23, fill="#FFF8FB", outline="#FFC1D7", width=2)
        cw_canvas.create_oval(cx_b - 20, cy_b - 20, cx_b + 20, cy_b + 20, fill="#FFFFFF", outline="#FFE0EC", width=3)
        if progress > 0.01:
            extent_deg = -359.5 * min(1.0, progress)
            cw_canvas.create_arc(
                cx_b - 20, cy_b - 20, cx_b + 20, cy_b + 20,
                start=90, extent=extent_deg, style=tk.ARC, outline="#FF4D8D", width=3.5
            )
        cw_canvas.create_text(cx_b, cy_b, text="✕", fill="#D6336C", font=("Segoe UI", 13, "bold"))
        cw_canvas.create_oval(10, 56, 22, 74, fill="#FFF8FB", outline="#FFC6DA", width=1.5)
        cw_canvas.create_oval(46, 56, 58, 74, fill="#FFF8FB", outline="#FFC6DA", width=1.5)
        cw_canvas.create_rectangle(16, 56, 52, 74, fill="#FFF8FB", outline="")
        cw_canvas.create_line(16, 56, 52, 56, fill="#FFC6DA", width=1.5)
        cw_canvas.create_line(16, 74, 52, 74, fill="#FFC6DA", width=1.5)
        cw_canvas.create_text(34, 65, text=secs_text, fill="#B51D54", font=("Segoe UI", 8, "bold"))

    def on_hold_press(_event=None) -> None:
        if cancel_state["cancelled"]:
            return
        cancel_state["holding"] = True
        cancel_state["hold_t0"] = time.perf_counter()

    def on_hold_release(_event=None) -> None:
        if cancel_state["cancelled"]:
            return
        cancel_state["holding"] = False
        draw_cancel_widget(0.0, "Hold 3s")

    cw_canvas.bind("<ButtonPress-1>", on_hold_press)
    cw_canvas.bind("<ButtonRelease-1>", on_hold_release)
    cw_canvas.bind("<Leave>", on_hold_release)
    draw_cancel_widget(0.0, "Hold 3s")

    if on_break_started is not None:
        try:
            on_break_started()
        except Exception:
            pass

    PALETTES = [
        {"main": "#FF8FB8", "light": "#FFE6F0", "accent": "#FF5F9E", "wood": "#F8BBD0"},
        {"main": "#B197FC", "light": "#F3F0FF", "accent": "#845EF7", "wood": "#D0BFFF"},
        {"main": "#63E6BE", "light": "#E6FCF5", "accent": "#20C997", "wood": "#96F2D7"},
        {"main": "#FFA94D", "light": "#FFF4E6", "accent": "#FF922B", "wood": "#FFD8A8"},
        {"main": "#74C0FC", "light": "#E7F5FF", "accent": "#339AF0", "wood": "#A5D8FF"},
    ]
    theme = random.choice(PALETTES)

    # 4 Distinct Bunny Characters (different colors, body proportions, ear shapes, accessories)
    BUNNY_SPECS = [
        {
            "name": "Mochi",
            "colors": {"fur": "#FFFAFC", "belly": "#FFF3F8", "shadow": "#FFE9F2", "outline": "#E686A9", "inner_ear": "#FFB4CF", "cheek": "#FF9EC2", "cheek_hot": "#FF79A8", "nose": "#FF6397"},
            "shape_sx": 1.0, "shape_sy": 1.0, "ear_style": "upright", "ear_len": 1.0, "accessory": "", "speed_mul": 1.0,
        },
        {
            "name": "Sky",
            "colors": {"fur": "#EBF6FF", "belly": "#D0EBFF", "shadow": "#C5E2FA", "outline": "#5C9CE6", "inner_ear": "#FFD1DC", "cheek": "#FFA8C5", "cheek_hot": "#FF7CA8", "nose": "#FF7AA8"},
            "shape_sx": 1.14, "shape_sy": 0.94, "ear_style": "lop", "ear_len": 1.0, "accessory": "", "speed_mul": 0.92,
        },
        {
            "name": "Sunny",
            "colors": {"fur": "#FFF5E1", "belly": "#FFE3B8", "shadow": "#FFD89E", "outline": "#E59454", "inner_ear": "#FFB8B8", "cheek": "#FFA39E", "cheek_hot": "#FF7B72", "nose": "#FF756B"},
            "shape_sx": 0.88, "shape_sy": 1.12, "ear_style": "tall", "ear_len": 1.24, "accessory": "flower", "speed_mul": 1.14,
        },
        {
            "name": "Berry",
            "colors": {"fur": "#F6EDFF", "belly": "#EAD9FF", "shadow": "#DFC4FF", "outline": "#A374DB", "inner_ear": "#FFB5E8", "cheek": "#FF9CE3", "cheek_hot": "#FF6ED4", "nose": "#E667C5"},
            "shape_sx": 0.78, "shape_sy": 0.80, "ear_style": "dwarf", "ear_len": 0.66, "accessory": "bow", "speed_mul": 1.05,
        },
    ]

    bunnies = []
    base_cx = _clamp(win_left + win_width * 0.5, 200.0, screen_w - 200.0)
    for idx, spec in enumerate(BUNNY_SPECS):
        start_bx = _clamp(base_cx + (idx - 1.5) * 95.0, 90.0, screen_w - 110.0)
        bunnies.append({
            **spec,
            "idx": idx,
            "bx": start_bx,
            "by": float(screen_h + 90 + idx * 18),
            "tx": start_bx,
            "ty": float(screen_h - 110 - (idx % 2) * 35),
            "facing": 1 if idx % 2 == 0 else -1,
            "sx": 1.0, "sy": 1.0, "pitch": 0.0,
            "ear_lag": 0.0, "ear_perk": 0.0,
            "walk_phase": 0.0, "hind_kick": 0.0,
            "groom_phase": 0.0, "head_ox": 0.0, "head_oy": 0.0, "head_tilt": 0.0,
            "expr": "happy", "nose_twitch": 0.0, "tail_wag": 0.0,
            "tongue_out": False, "yawn_open": 0.0, "shy_paws": 0.0, "thump_lift": 0.0,
            "arm_reach": 0.0, "arm_wave": 0.0,
            "prev_y": float(screen_h + 90),
            "pill_y_lag": float(screen_h + 90),
            "petting_until": 0.0,
            "next_heart_pet_t": 0.0,
            "next_blink_t": 1.5 + idx * 0.9,
            "boop_cooldown": 0.0,
            "solo_action": "wander",
        })

    state = "enter"
    state_t0 = 0.0
    state_until = 1.0
    prev_mx, prev_my = root.winfo_pointerxy()
    cursor_active_until = 0.0
    bye_start_t = None

    ACTIVITY_POOL = [
        "seesaw", "slide", "trampoline", "swing", "ball_chase",
        "bubbles", "balloon_pop", "flower_garden", "butterfly", "tag_chase",
        "ring_dance", "cloud_cuddle", "carrot_picnic", "peek_edge", "free_play",
    ]
    deck = ACTIVITY_POOL[:]
    random.shuffle(deck)
    deck_idx = 0

    prop = {}
    puffs = []
    hearts = []
    # Gentle joyful pastel confetti floating softly
    confetti = [
        [random.uniform(40, max(100, screen_w - 40)), random.uniform(20, max(100, screen_h - 40)),
         random.uniform(14, 28), random.uniform(0, 6.28), random.choice(["✦", "✿", "·", "♥"]),
         random.choice(["#FFB4CF", "#B197FC", "#74C0FC", "#FFD166", "#63E6BE"])]
        for _ in range(14)
    ]

    t0 = time.perf_counter()
    last_t = t0

    def spawn_puffs(px: float, py: float, n: int = 3) -> None:
        for _ in range(n):
            puffs.append([
                px + random.uniform(-16, 16),
                py + random.uniform(-4, 6),
                random.uniform(4.0, 7.5),
                0.0,
                random.uniform(0.42, 0.65),
            ])

    def spawn_heart(hx: float, hy: float, sym: str = "♥", col: str = "#FF6B9D") -> None:
        hearts.append([
            hx + random.uniform(-14, 14),
            hy,
            random.uniform(-36.0, -54.0),
            0.0,
            random.uniform(0.95, 1.4),
            sym,
            col,
        ])

    def pick_next_action(now_rel: float) -> None:
        nonlocal state, state_t0, state_until, deck, deck_idx, prop, theme
        state_t0 = now_rel

        if now_rel < cursor_active_until:
            state = "follow"
            state_until = now_rel + random.uniform(3.0, 4.2)
            prop = {"pal": theme}
            return

        if deck_idx >= len(deck):
            random.shuffle(deck)
            deck_idx = 0
            theme = random.choice(PALETTES)

        choice = deck[deck_idx]
        deck_idx += 1
        state = choice
        prop = {"pal": theme}

        rx = random.uniform(210.0, max(240.0, screen_w - 250.0))
        ry = random.uniform(220.0, max(240.0, screen_h - 140.0))

        if choice == "seesaw":
            prop.update({"x": rx, "y": _clamp(ry, 260.0, screen_h - 115.0), "ang": 0.0})
            state_until = now_rel + 6.8
        elif choice == "slide":
            prop.update({"x": rx, "y": _clamp(ry, 260.0, screen_h - 110.0), "landed": set()})
            state_until = now_rel + 7.5
        elif choice == "trampoline":
            prop.update({"x": rx, "y": _clamp(ry, 280.0, screen_h - 100.0), "dip": 0.0, "jumper": random.randint(0, 3)})
            state_until = now_rel + 6.4
        elif choice == "swing":
            prop.update({"x": rx, "y": _clamp(ry, 250.0, screen_h - 140.0), "ang": 0.0, "swinger": random.randint(0, 3)})
            state_until = now_rel + 6.4
        elif choice == "ball_chase":
            prop.update({
                "bx": random.uniform(120.0, screen_w - 140.0),
                "by": random.uniform(120.0, screen_h - 140.0),
                "vx": random.choice([-1, 1]) * random.uniform(190.0, 255.0),
                "vy": random.choice([-1, 1]) * random.uniform(135.0, 200.0),
            })
            state_until = now_rel + 7.4
        elif choice == "bubbles":
            prop["bubbles"] = [
                [random.uniform(100.0, screen_w - 120.0), random.uniform(screen_h * 0.4, screen_h - 80.0),
                 random.uniform(16.0, 26.0), random.uniform(34.0, 58.0), True]
                for _ in range(10)
            ]
            state_until = now_rel + 6.8
        elif choice == "balloon_pop":
            b_cols = ["#FF8FB8", "#74C0FC", "#FFD166", "#B197FC", "#63E6BE", "#FFA94D"]
            prop["balloons"] = [
                [random.uniform(110.0, screen_w - 130.0), random.uniform(screen_h * 0.5, screen_h - 70.0),
                 random.uniform(28.0, 48.0), random.choice(b_cols), True]
                for _ in range(6)
            ]
            state_until = now_rel + 6.8
        elif choice == "flower_garden":
            fls = [
                [random.uniform(120.0, screen_w - 140.0), random.uniform(screen_h * 0.45, screen_h - 100.0),
                 random.choice(["#FF8FB8", "#FFD166", "#B197FC", "#63E6BE"])]
                for _ in range(5)
            ]
            prop["flowers"] = fls
            state_until = now_rel + 6.0
        elif choice == "butterfly":
            prop.update({"cx": random.uniform(220.0, max(260.0, screen_w - 260.0)), "cy": random.uniform(180.0, max(220.0, screen_h - 200.0))})
            state_until = now_rel + 6.5
        elif choice == "tag_chase":
            leader = random.randint(0, 3)
            prop.update({"leader": leader, "lx": random.uniform(120.0, screen_w - 140.0), "ly": random.uniform(120.0, screen_h - 120.0)})
            state_until = now_rel + 6.5
        elif choice == "ring_dance":
            prop.update({"cx": rx, "cy": _clamp(ry, 200.0, screen_h - 150.0)})
            state_until = now_rel + 5.6
        elif choice == "cloud_cuddle":
            start_left = random.choice([True, False])
            prop.update({"x": 160.0 if start_left else screen_w - 180.0, "y": random.uniform(140.0, screen_h * 0.48), "dir": 1 if start_left else -1})
            state_until = now_rel + 6.2
        elif choice == "carrot_picnic":
            prop.update({"x": rx, "y": ry, "bites": 0})
            state_until = now_rel + 5.6
        elif choice == "peek_edge":
            edge = random.choice(["left", "right", "bottom"])
            prop["edge"] = edge
            for b in bunnies:
                if edge == "left":
                    b["tx"], b["ty"] = 48.0, _clamp(150.0 + b["idx"] * 120.0, 130.0, screen_h - 130.0)
                elif edge == "right":
                    b["tx"], b["ty"] = screen_w - 64.0, _clamp(150.0 + b["idx"] * 120.0, 130.0, screen_h - 130.0)
                else:
                    b["tx"], b["ty"] = _clamp(180.0 + b["idx"] * ((screen_w - 360.0) / 3.0), 120.0, screen_w - 120.0), screen_h - 32.0
            state_until = now_rel + 4.8
        else:
            # free_play: each bunny picks its own solo expression/action across the screen!
            solos = ["wander", "binky", "groom", "stand_sniff", "wiggle_dance", "thump_peek", "shy_wave"]
            for b in bunnies:
                b["solo_action"] = random.choice(solos)
                b["tx"] = random.uniform(100.0, max(120.0, screen_w - 120.0))
                b["ty"] = random.uniform(110.0, max(140.0, screen_h - 100.0))
            state_until = now_rel + 4.8

    def move_bunny(b, gx: float, gy: float, speed: float, dt: float, elapsed: float) -> bool:
        dx = gx - b["bx"]
        dy = gy - b["by"]
        dist = math.hypot(dx, dy)
        if dist <= 7.0:
            return True
        b["facing"] = 1 if dx >= 0 else -1
        step_d = min(dist, speed * b["speed_mul"] * dt)
        b["bx"] += (dx / dist) * step_d
        b["by"] += (dy / dist) * step_d
        hop_cycle = ((elapsed + b["idx"] * 0.23) * 2.0) % 1.0
        if hop_cycle < 0.35:
            b["walk_phase"] = math.sin((hop_cycle / 0.35) * math.pi * 2.0)
            b["hind_kick"] = 0.0
            b["pitch"] = 0.0
            b["sx"], b["sy"] = 1.0, 1.0
        else:
            lj = (hop_cycle - 0.35) / 0.65
            arc = 4.0 * lj * (1.0 - lj)
            b["walk_phase"] = 0.0
            b["hind_kick"] = arc * 0.9
            b["pitch"] = -0.15 * (0.5 - lj) * b["facing"]
            b["sx"] = 1.0 - 0.08 * arc
            b["sy"] = 1.0 + 0.10 * arc
            if lj > 0.88 and random.random() < 0.25:
                spawn_puffs(b["bx"], b["by"] + 42, 1)
        return False

    def draw_playground_props(local_t: float) -> None:
        pal = prop.get("pal", theme)
        main_c, light_c, acc_c, wood_c = pal["main"], pal["light"], pal["accent"], pal["wood"]

        if state == "slide":
            sx0, sy0 = prop["x"], prop["y"]
            canvas.create_line(sx0 - 70, sy0 + 44, sx0 - 52, sy0 - 74, fill=acc_c, width=5, capstyle=tk.ROUND)
            for step_i in range(4):
                ly = sy0 + 30 - step_i * 25
                lx = sx0 - 67 + step_i * 4.5
                canvas.create_line(lx - 10, ly, lx + 12, ly, fill=main_c, width=4, capstyle=tk.ROUND)
            canvas.create_rectangle(sx0 - 56, sy0 - 76, sx0 - 20, sy0 - 66, fill=light_c, outline=acc_c, width=2)
            canvas.create_line(sx0 - 22, sy0 - 70, sx0 + 25, sy0 - 22, sx0 + 82, sy0 + 42, sx0 + 106, sy0 + 44, smooth=True, fill=acc_c, width=14, capstyle=tk.ROUND)
            canvas.create_line(sx0 - 22, sy0 - 70, sx0 + 25, sy0 - 22, sx0 + 82, sy0 + 42, sx0 + 106, sy0 + 44, smooth=True, fill=light_c, width=8, capstyle=tk.ROUND)

        elif state == "seesaw":
            px, py = prop["x"], prop["y"]
            ang = prop.get("ang", 0.0)
            canvas.create_polygon(px - 20, py + 44, px + 20, py + 44, px, py + 12, fill=main_c, outline=acc_c, width=2)
            arm = 96.0
            x1, y1 = px - math.cos(ang) * arm, py + 12 - math.sin(ang) * arm
            x2, y2 = px + math.cos(ang) * arm, py + 12 + math.sin(ang) * arm
            canvas.create_line(x1, y1, x2, y2, fill=wood_c, width=10, capstyle=tk.ROUND)
            canvas.create_line(x1, y1, x2, y2, fill=acc_c, width=2, capstyle=tk.ROUND)

        elif state == "trampoline":
            tx0, ty0 = prop["x"], prop["y"]
            dip = prop.get("dip", 0.0)
            canvas.create_line(tx0 - 48, ty0 + 30, tx0 - 54, ty0 + 52, fill=acc_c, width=4, capstyle=tk.ROUND)
            canvas.create_line(tx0 + 48, ty0 + 30, tx0 + 54, ty0 + 52, fill=acc_c, width=4, capstyle=tk.ROUND)
            canvas.create_oval(tx0 - 62, ty0 + 18 + dip * 0.4, tx0 + 62, ty0 + 38 + dip, fill=light_c, outline=acc_c, width=3)

        elif state == "swing":
            sw_x, sw_y = prop["x"], prop["y"]
            ang = prop.get("ang", 0.0)
            seat_x = sw_x + math.sin(ang) * 90.0
            seat_y = sw_y - (1.0 - math.cos(ang)) * 40.0
            canvas.create_line(sw_x - 24, 0, seat_x - 22, seat_y + 38, fill=main_c, width=3)
            canvas.create_line(sw_x + 24, 0, seat_x + 22, seat_y + 38, fill=main_c, width=3)
            canvas.create_rectangle(seat_x - 30, seat_y + 36, seat_x + 30, seat_y + 44, fill=wood_c, outline=acc_c, width=2)

        elif state == "ball_chase":
            bl_x, bl_y = prop["bx"], prop["by"]
            canvas.create_oval(bl_x - 18, bl_y - 18, bl_x + 18, bl_y + 18, fill=main_c, outline=acc_c, width=2)
            canvas.create_arc(bl_x - 16, bl_y - 16, bl_x + 16, bl_y + 16, start=30, extent=130, fill=light_c, outline="")
            canvas.create_oval(bl_x - 9, bl_y - 10, bl_x - 3, bl_y - 4, fill="#FFFFFF", outline="")

        elif state == "bubbles":
            for b_item in prop.get("bubbles", []):
                bx_i, by_i, br, _, alive = b_item
                if alive:
                    canvas.create_oval(bx_i - br, by_i - br, bx_i + br, by_i + br, fill="", outline=main_c, width=2)
                    canvas.create_oval(bx_i - br * 0.55, by_i - br * 0.55, bx_i - br * 0.25, by_i - br * 0.25, fill="#FFFFFF", outline="")

        elif state == "balloon_pop":
            for bl in prop.get("balloons", []):
                bl_x, bl_y, _, bl_c, alive = bl
                if alive:
                    canvas.create_line(bl_x, bl_y + 18, bl_x + math.sin(local_t * 4.0 + bl_x) * 6.0, bl_y + 44, fill="#D890AB", width=1.8)
                    canvas.create_oval(bl_x - 15, bl_y - 19, bl_x + 15, bl_y + 19, fill=bl_c, outline="#FFFFFF", width=2)
                    canvas.create_oval(bl_x - 7, bl_y - 12, bl_x - 2, bl_y - 6, fill="#FFFFFF", outline="")

        elif state == "flower_garden":
            for fl_x, fl_y, fl_c in prop.get("flowers", []):
                canvas.create_line(fl_x, fl_y + 8, fl_x, fl_y + 38, fill="#51CF66", width=3, capstyle=tk.ROUND)
                for ang_i in range(5):
                    a = ang_i * (2.0 * math.pi / 5.0) + math.sin(local_t * 2.0) * 0.1
                    px_f = fl_x + math.cos(a) * 9.0
                    py_f = fl_y + math.sin(a) * 9.0
                    canvas.create_oval(px_f - 6, py_f - 6, px_f + 6, py_f + 6, fill=fl_c, outline="#FFFFFF", width=1)
                canvas.create_oval(fl_x - 5, fl_y - 5, fl_x + 5, fl_y + 5, fill="#FFD43B", outline="")

        elif state == "butterfly":
            fx, fy = prop.get("fx", bunnies[0]["bx"]), prop.get("fy", bunnies[0]["by"])
            flap = math.sin(local_t * 18.0) * 6.0
            canvas.create_oval(fx - 13, fy - 10 + flap * 0.4, fx - 1, fy + 4 - flap * 0.2, fill=main_c, outline=acc_c, width=1.5)
            canvas.create_oval(fx + 1, fy - 10 + flap * 0.4, fx + 13, fy + 4 - flap * 0.2, fill=main_c, outline=acc_c, width=1.5)
            canvas.create_line(fx, fy - 6, fx, fy + 8, fill="#5B3B4C", width=2.5, capstyle=tk.ROUND)

        elif state == "carrot_picnic":
            cx0, cy0 = prop["x"], prop["y"]
            bites = prop.get("bites", 0)
            scale_c = max(0.18, 1.0 - bites * 0.2)
            if bites < 4:
                cw = 32 * scale_c
                canvas.create_line(cx0 + cw, cy0 + 26, cx0 + cw + 14, cy0 + 16, fill="#51CF66", width=3, capstyle=tk.ROUND)
                canvas.create_line(cx0 + cw, cy0 + 26, cx0 + cw + 16, cy0 + 28, fill="#40C057", width=3, capstyle=tk.ROUND)
                canvas.create_polygon(cx0 - 8, cy0 + 30, cx0 + cw, cy0 + 20, cx0 + cw, cy0 + 38, fill="#FF922B", outline="#E8590C", width=2)

        elif state == "cloud_cuddle":
            cl_x, cl_y = prop["x"], prop["y"]
            for ox, oy, cr in ((-65, 36, 26), (-25, 24, 34), (20, 24, 34), (65, 36, 26), (0, 42, 32)):
                canvas.create_oval(cl_x + ox - cr, cl_y + oy - cr, cl_x + ox + cr, cl_y + oy + cr, fill="#FFFFFF", outline=main_c, width=1.8)
            canvas.create_rectangle(cl_x - 68, cl_y + 24, cl_x + 68, cl_y + 56, fill="#FFFFFF", outline="")

    bye_duration = 0.80

    def tick() -> None:
        nonlocal state, state_t0, state_until, prev_mx, prev_my, cursor_active_until, bye_start_t, last_t, prop

        now = time.perf_counter()
        dt = min(0.05, max(0.001, now - last_t))
        last_t = now
        elapsed = now - t0

        # Update Right-Side Center 3-Second Hold Cancel Button
        if cancel_state["holding"] and not cancel_state["cancelled"]:
            hold_elapsed = now - cancel_state["hold_t0"]
            prog = min(1.0, hold_elapsed / 3.0)
            secs_rem = max(1, math.ceil(3.0 - hold_elapsed))
            draw_cancel_widget(prog, f"{secs_rem}s..." if prog < 1.0 else "Bye!")
            if prog >= 1.0:
                cancel_state["cancelled"] = True
                cancel_state["holding"] = False
                if on_break_cancelled is not None:
                    try:
                        on_break_cancelled()
                    except Exception:
                        pass

        try:
            mx, my = root.winfo_pointerxy()
            mouse_moved = math.hypot(mx - prev_mx, my - prev_my)
            prev_mx, prev_my = mx, my

            for b in bunnies:
                if math.hypot(mx - b["bx"], my - b["by"]) < 54.0 and mouse_moved > 3.0 and state not in ("enter", "bye"):
                    b["petting_until"] = elapsed + 1.15
                    if elapsed >= b["next_heart_pet_t"]:
                        b["next_heart_pet_t"] = elapsed + 0.36
                        spawn_heart(b["bx"], b["by"] - 56, "♥", "#FF4D8D")

            if mouse_moved > 26.0 and state not in ("enter", "bye", "seesaw", "slide", "swing"):
                cursor_active_until = elapsed + 3.4
                if state != "follow":
                    state = "follow"
                    state_t0 = elapsed
                    state_until = elapsed + 3.4
                    prop = {"pal": theme}
                    spawn_heart(bunnies[0]["bx"], bunnies[0]["by"] - 56, "!", "#FF5F9E")

            if state == "follow":
                offsets = [(-86, 16), (86, 16), (-62, -62), (62, 74)]
                for i, b in enumerate(bunnies):
                    ox, oy = offsets[i]
                    b["tx"] = _clamp(mx + ox, 85.0, screen_w - 105.0)
                    b["ty"] = _clamp(my + oy, 85.0, screen_h - 85.0)
        except Exception:
            pass

        # Update joyful confetti, puffs & hearts
        for c_item in confetti:
            c_item[1] += c_item[2] * dt
            c_item[0] += math.sin(elapsed * 1.6 + c_item[3]) * 14.0 * dt
            if c_item[1] > screen_h - 30:
                c_item[1] = 20.0
                c_item[0] = random.uniform(40, max(100, screen_w - 40))

        for p in puffs:
            p[3] += dt
        puffs[:] = [p for p in puffs if p[3] < p[4]]
        for h in hearts:
            h[1] += h[2] * dt
            h[3] += dt
        hearts[:] = [h for h in hearts if h[3] < h[4]]

        early_stop = (stop_event is not None and stop_event.is_set()) or cancel_state["cancelled"]
        if (elapsed >= duration_seconds or early_stop) and state != "bye":
            state = "bye"
            bye_start_t = elapsed
            for b in bunnies:
                spawn_heart(b["bx"], b["by"] - 55, "♥", "#FF5F9E")

        # Reset per-frame defaults for all 4 bunnies
        for b in bunnies:
            b["sx"], b["sy"], b["pitch"] = 1.0, 1.0, 0.0
            b["ear_perk"], b["walk_phase"], b["hind_kick"] = 0.0, 0.0, 0.0
            b["groom_phase"], b["head_ox"], b["head_oy"], b["head_tilt"] = 0.0, 0.0, 0.0, 0.0
            b["nose_twitch"] = math.sin(elapsed * 8.0 + b["idx"]) * 0.5
            b["tail_wag"] = math.sin(elapsed * 6.0 + b["idx"]) * 0.3
            b["tongue_out"] = False
            b["yawn_open"] = 0.0
            b["shy_paws"] = 0.0
            b["thump_lift"] = 0.0
            b["arm_reach"], b["arm_wave"] = 0.0, 0.0
            b["expr"] = "normal"

        local_t = elapsed - state_t0

        if state == "enter":
            u = min(1.0, elapsed / 0.95)
            for b in bunnies:
                dest_y = float(screen_h - 110 - (b["idx"] % 2) * 36)
                start_y_b = float(screen_h + 90 + b["idx"] * 18)
                b["by"] = start_y_b + (dest_y - start_y_b) * _ease_out_back(u)
                b["expr"] = "surprised" if u < 0.45 else "happy"
            if elapsed >= state_until:
                pick_next_action(elapsed)

        elif state == "bye":
            u = min(1.0, (elapsed - (bye_start_t or elapsed)) / bye_duration)
            all_gone = True
            for b in bunnies:
                b["by"] += dt * (225.0 + b["idx"] * 18.0)
                b["arm_reach"] = max(0.0, 0.55 * (1.0 - u))
                b["arm_wave"] = math.sin(u * math.pi * 5.0 + b["idx"]) * (1.0 - u)
                b["expr"] = "wink" if u < 0.45 else "happy"
                if b["by"] <= screen_h + 115:
                    all_gone = False
            if u >= 1.0 or all_gone:
                if not early_stop and on_break_finished is not None:
                    try:
                        on_break_finished()
                    except Exception:
                        pass
                try:
                    close_win.destroy()
                except Exception:
                    pass
                root.destroy()
                return

        else:
            if elapsed >= state_until:
                pick_next_action(elapsed)
                local_t = 0.0

            if state == "seesaw":
                px, py = prop["x"], prop["y"]
                if local_t < 1.9:
                    move_bunny(bunnies[0], px - 72, py - 24, 195.0, dt, elapsed)
                    move_bunny(bunnies[1], px + 72, py - 24, 195.0, dt, elapsed)
                    move_bunny(bunnies[2], px - 145, py + 24, 185.0, dt, elapsed)
                    move_bunny(bunnies[3], px + 145, py + 24, 185.0, dt, elapsed)
                else:
                    u = local_t - 1.9
                    ang = math.sin(u * 2.8) * 0.28
                    prop["ang"] = ang
                    # Mochi & Sky actually seesaw together!
                    bunnies[0]["bx"] = px - math.cos(ang) * 72.0
                    bunnies[0]["by"] = (py - 28.0) - math.sin(ang) * 72.0
                    bunnies[0]["facing"] = 1
                    bunnies[0]["pitch"] = ang * 0.45
                    bunnies[0]["expr"] = "happy" if math.sin(u * 2.8) > 0 else "curious"

                    bunnies[1]["bx"] = px + math.cos(ang) * 72.0
                    bunnies[1]["by"] = (py - 28.0) + math.sin(ang) * 72.0
                    bunnies[1]["facing"] = -1
                    bunnies[1]["pitch"] = ang * 0.45
                    bunnies[1]["expr"] = "happy" if math.sin(u * 2.8) < 0 else "wink"

                    # Sunny & Berry cheer alongside
                    for idx_c in (2, 3):
                        cb = bunnies[idx_c]
                        cb["facing"] = 1 if idx_c == 2 else -1
                        cb["arm_reach"] = 0.35
                        cb["arm_wave"] = math.sin(elapsed * 7.0 + idx_c)
                        cb["expr"] = "happy"

            elif state == "slide":
                sx0, sy0 = prop["x"], prop["y"]
                for idx_s, b in enumerate(bunnies):
                    lt = local_t - idx_s * 0.65
                    if lt < 0:
                        move_bunny(b, sx0 - 95 - idx_s * 24, sy0 + 28, 185.0, dt, elapsed)
                    elif lt < 1.8:
                        move_bunny(b, sx0 - 65, sy0 + 25, 200.0, dt, elapsed)
                    elif lt < 2.9:
                        u = (lt - 1.8) / 1.1
                        b["bx"] = (sx0 - 65) + 32 * u
                        b["by"] = (sy0 + 25) - 102 * u
                        b["facing"] = 1
                        b["walk_phase"] = math.sin(u * math.pi * 8.0)
                        b["expr"] = "happy"
                    elif lt < 4.1:
                        u = (lt - 2.9) / 1.2
                        e = u * u
                        b["bx"] = (sx0 - 30) + 128 * e
                        b["by"] = (sy0 - 78) + 106 * e
                        b["facing"] = 1
                        b["pitch"] = 0.25 * (1.0 - u)
                        b["expr"] = "happy"
                        b["tongue_out"] = True
                        if u > 0.90 and idx_s not in prop["landed"]:
                            prop["landed"].add(idx_s)
                            spawn_puffs(b["bx"], b["by"] + 30, 3)
                            spawn_heart(b["bx"], b["by"] - 55, "★", "#FFD166")
                    else:
                        move_bunny(b, sx0 + 135 + idx_s * 32, sy0 + 28, 165.0, dt, elapsed)
                        b["expr"] = "happy"

            elif state == "trampoline":
                tx0, ty0 = prop["x"], prop["y"]
                jumper_idx = prop.get("jumper", 0)
                for idx_t, b in enumerate(bunnies):
                    if idx_t == jumper_idx:
                        if local_t < 1.6:
                            move_bunny(b, tx0, ty0 - 10, 205.0, dt, elapsed)
                        else:
                            u = ((local_t - 1.6) * 1.35) % 1.0
                            if u < 0.22:
                                dip = math.sin((u / 0.22) * math.pi) * 14.0
                                prop["dip"] = dip
                                b["bx"], b["by"] = tx0, ty0 - 10 + dip * 0.8
                                b["sx"], b["sy"] = 1.14, 0.86
                            else:
                                prop["dip"] = 0.0
                                ju = (u - 0.22) / 0.78
                                arc = 4.0 * ju * (1.0 - ju)
                                b["bx"] = tx0
                                b["by"] = ty0 - 10 - 125.0 * arc
                                b["hind_kick"] = arc * 1.1
                                b["pitch"] = ju * 2.0 * math.pi * b["facing"] * 0.25 if arc > 0.5 else 0.0
                                b["expr"] = "love" if arc > 0.65 else "happy"
                    else:
                        ox = (-125 if idx_t < 2 else 125) + (idx_t % 2) * 35
                        arr = move_bunny(b, _clamp(tx0 + ox, 85, screen_w - 85), ty0 + 26, 175.0, dt, elapsed)
                        if arr:
                            b["facing"] = 1 if b["bx"] < tx0 else -1
                            b["hind_kick"] = abs(math.sin(elapsed * 4.5 + idx_t)) * 0.45
                            b["expr"] = "happy"

            elif state == "swing":
                sw_x, sw_y = prop["x"], prop["y"]
                sw_idx = prop.get("swinger", 0)
                for idx_w, b in enumerate(bunnies):
                    if idx_w == sw_idx:
                        if local_t < 1.7:
                            move_bunny(b, sw_x, sw_y - 4, 195.0, dt, elapsed)
                        else:
                            u = local_t - 1.7
                            ang = math.sin(u * 2.4) * 0.44
                            prop["ang"] = ang
                            b["bx"] = sw_x + math.sin(ang) * 90.0
                            b["by"] = sw_y - 4.0 - (1.0 - math.cos(ang)) * 40.0
                            b["facing"] = 1 if math.cos(u * 2.4) >= 0 else -1
                            b["pitch"] = -ang * 0.35
                            b["expr"] = "happy"
                    else:
                        ox = (-115 if idx_w == 1 else (115 if idx_w == 2 else 0))
                        oy = 46 if idx_w == 3 else 24
                        arr = move_bunny(b, _clamp(sw_x + ox, 85, screen_w - 85), _clamp(sw_y + oy, 110, screen_h - 90), 175.0, dt, elapsed)
                        if arr:
                            b["expr"] = "curious"

            elif state == "ball_chase":
                prop["bx"] += prop["vx"] * dt
                prop["by"] += prop["vy"] * dt
                if prop["bx"] < 65 or prop["bx"] > screen_w - 65:
                    prop["vx"] *= -1
                    prop["bx"] = _clamp(prop["bx"], 65, screen_w - 65)
                if prop["by"] < 75 or prop["by"] > screen_h - 75:
                    prop["vy"] *= -1
                    prop["by"] = _clamp(prop["by"], 75, screen_h - 75)
                for b in bunnies:
                    move_bunny(b, prop["bx"] + (b["idx"] - 1.5) * 26, prop["by"] + (b["idx"] % 2) * 20, 210.0, dt, elapsed)
                    b["expr"] = "curious"
                    if math.hypot(prop["bx"] - b["bx"], prop["by"] - b["by"]) < 42.0:
                        prop["vx"] = (1 if prop["bx"] >= b["bx"] else -1) * random.uniform(200.0, 270.0)
                        prop["vy"] = random.choice([-1, 1]) * random.uniform(140.0, 220.0)
                        spawn_heart(prop["bx"], prop["by"] - 20, "✦", "#FFD166")
                        b["expr"] = "happy"

            elif state == "bubbles":
                bubs = prop.get("bubbles", [])
                for b_item in bubs:
                    if b_item[4]:
                        b_item[1] -= b_item[3] * dt
                        b_item[0] += math.sin(elapsed * 2.0 + b_item[2]) * 18.0 * dt
                        if b_item[1] < 60:
                            b_item[1] = screen_h - 90
                alive_bubs = [bi for bi in bubs if bi[4]]
                for i, b in enumerate(bunnies):
                    if alive_bubs:
                        tb = alive_bubs[i % len(alive_bubs)]
                        move_bunny(b, tb[0], tb[1], 210.0, dt, elapsed)
                        b["expr"] = "curious"
                        if math.hypot(tb[0] - b["bx"], tb[1] - b["by"]) < 44.0:
                            tb[4] = False
                            spawn_puffs(tb[0], tb[1], 4)
                            spawn_heart(tb[0], tb[1] - 12, "✿", "#FF85B3")
                            b["expr"] = "happy"

            elif state == "balloon_pop":
                bals = prop.get("balloons", [])
                for bl in bals:
                    if bl[4]:
                        bl[1] -= bl[2] * dt
                        bl[0] += math.sin(elapsed * 2.2 + bl[1] * 0.02) * 16.0 * dt
                        if bl[1] < 70:
                            bl[1] = screen_h - 85
                alive_bals = [bl for bl in bals if bl[4]]
                for i, b in enumerate(bunnies):
                    if alive_bals:
                        tb = alive_bals[i % len(alive_bals)]
                        move_bunny(b, tb[0], tb[1] + 8.0, 215.0, dt, elapsed)
                        b["expr"] = "curious"
                        if math.hypot(tb[0] - b["bx"], tb[1] - b["by"]) < 44.0:
                            tb[4] = False
                            spawn_puffs(tb[0], tb[1], 5)
                            spawn_heart(tb[0], tb[1] - 14, "★", "#FFD166")
                            b["expr"] = "love"

            elif state == "flower_garden":
                fls = prop.get("flowers", [])
                for i, b in enumerate(bunnies):
                    if fls:
                        fx, fy, _ = fls[(i + int(local_t / 2.2)) % len(fls)]
                        arr = move_bunny(b, fx - 24, fy, 175.0, dt, elapsed)
                        if arr:
                            b["facing"] = 1
                            b["nose_twitch"] = math.sin(elapsed * 22.0) * 1.6
                            b["expr"] = "happy" if i % 2 == 0 else "curious"
                            if random.random() < 0.02:
                                spawn_heart(fx, fy - 12, "✿", "#FF85B3")

            elif state == "butterfly":
                fx = prop["cx"] + math.sin(elapsed * 1.45) * min(300.0, screen_w * 0.30)
                fy = prop["cy"] + math.sin(elapsed * 2.9) * min(160.0, screen_h * 0.22)
                prop["fx"], prop["fy"] = fx, fy
                for i, b in enumerate(bunnies):
                    move_bunny(b, fx + (i - 1.5) * 42.0, fy + 30.0 + (i % 2) * 28.0, 195.0, dt, elapsed)
                    b["expr"] = "curious"
                    b["ear_perk"] = 0.9

            elif state == "tag_chase":
                lead_idx = prop["leader"]
                lb = bunnies[lead_idx]
                arr = move_bunny(lb, prop["lx"], prop["ly"], 235.0, dt, elapsed)
                if arr:
                    prop["lx"] = random.uniform(100.0, screen_w - 120.0)
                    prop["ly"] = random.uniform(110.0, screen_h - 110.0)
                lb["expr"] = "wink"
                lb["tongue_out"] = True
                prev_b = lb
                for offset_i in range(1, 4):
                    chaser = bunnies[(lead_idx + offset_i) % 4]
                    move_bunny(chaser, prev_b["bx"] - prev_b["facing"] * 68.0, prev_b["by"], 210.0, dt, elapsed)
                    chaser["expr"] = "happy"
                    prev_b = chaser

            elif state == "ring_dance":
                rcx, rcy = prop["cx"], prop["cy"]
                for i, b in enumerate(bunnies):
                    ang = elapsed * 1.4 + i * (math.pi * 0.5)
                    gx = _clamp(rcx + math.cos(ang) * 95.0, 85, screen_w - 85)
                    gy = _clamp(rcy + math.sin(ang) * 65.0, 95, screen_h - 95)
                    arr = move_bunny(b, gx, gy, 210.0, dt, elapsed)
                    b["pitch"] = math.sin(elapsed * 8.0 + i) * 0.14
                    b["hind_kick"] = abs(math.sin(elapsed * 5.0 + i)) * 0.55
                    b["expr"] = "happy"
                    b["tongue_out"] = (i % 2 == 0)

            elif state == "cloud_cuddle":
                prop["x"] += prop["dir"] * 62.0 * dt
                prop["x"] = _clamp(prop["x"], 110.0, screen_w - 130.0)
                slots = [(-52, -4), (-16, -12), (20, -10), (54, -2)]
                for i, b in enumerate(bunnies):
                    gx = prop["x"] + slots[i][0]
                    gy = prop["y"] + slots[i][1]
                    arr = move_bunny(b, gx, gy, 225.0, dt, elapsed)
                    if arr or math.hypot(gx - b["bx"], gy - b["by"]) < 36.0:
                        b["bx"], b["by"] = gx, gy
                        br_s = math.sin(elapsed * 2.6 + i) * 0.03
                        b["sx"], b["sy"] = 1.14 + br_s, 0.86 - br_s
                        b["head_oy"] = 4.0
                        b["expr"] = "sleep"
                        if random.random() < 0.012:
                            spawn_heart(b["bx"], b["by"] - 44, random.choice(["z", "♥"]), "#B197FC")

            elif state == "carrot_picnic":
                cx0, cy0 = prop["x"], prop["y"]
                seats = [(-44, 0), (54, 0), (-36, 46), (48, 46)]
                all_there = True
                for i, b in enumerate(bunnies):
                    arr = move_bunny(b, _clamp(cx0 + seats[i][0], 85, screen_w - 85), _clamp(cy0 + seats[i][1], 95, screen_h - 90), 195.0, dt, elapsed)
                    if arr:
                        b["facing"] = 1 if b["bx"] < cx0 else -1
                        b["head_oy"] = math.sin(elapsed * 14.0 + i) * 3.0
                        b["expr"] = "happy"
                        b["tongue_out"] = (int(elapsed * 5 + i) % 2 == 0)
                    else:
                        all_there = False
                if all_there and local_t > 1.8:
                    bites = min(4, int((local_t - 1.8) / 0.85))
                    if bites > prop.get("bites", 0):
                        spawn_puffs(cx0 + 4, cy0 + 24, 3)
                        spawn_heart(cx0, cy0 - 30, "♥", "#FF6B9D")
                    prop["bites"] = bites

            elif state == "peek_edge":
                edge = prop.get("edge", "bottom")
                for b in bunnies:
                    arr = move_bunny(b, b["tx"], b["ty"], 235.0, dt, elapsed)
                    if arr:
                        b["facing"] = 1 if edge == "left" else (-1 if edge == "right" else 1)
                        b["head_tilt"] = 0.16 if edge != "bottom" else 0.0
                        b["expr"] = "wink" if b["idx"] % 2 == 0 else "curious"
                        b["ear_perk"] = 1.0

            elif state == "follow":
                for b in bunnies:
                    arr = move_bunny(b, b["tx"], b["ty"], 205.0, dt, elapsed)
                    b["expr"] = "happy" if arr else "curious"
                    b["ear_perk"] = 0.85

            else:
                # free_play: every bunny expresses its own playful personality!
                for b in bunnies:
                    act = b.get("solo_action", "wander")
                    if act == "wander":
                        arr = move_bunny(b, b["tx"], b["ty"], 145.0, dt, elapsed)
                        if arr:
                            b["expr"] = "happy"
                    elif act == "binky":
                        u = ((elapsed + b["idx"] * 0.4) % 1.4) / 1.4
                        arc = 4.0 * u * (1.0 - u)
                        b["hind_kick"] = arc * 1.2
                        b["pitch"] = math.sin(u * math.pi * 2.0) * 0.24 * b["facing"]
                        b["expr"] = "love" if 0.3 < u < 0.7 else "happy"
                        b["tongue_out"] = True
                    elif act == "groom":
                        gp = 0.5 + 0.5 * math.sin(elapsed * 6.5 + b["idx"])
                        b["groom_phase"] = gp
                        b["head_ox"], b["head_oy"] = -2.0 * gp, 2.0 * gp
                        b["head_tilt"] = -0.14 * gp
                        b["expr"] = "sleep"
                    elif act == "stand_sniff":
                        b["sx"], b["sy"] = 0.90, 1.15
                        b["head_oy"] = -6.0
                        b["head_tilt"] = math.sin(elapsed * 4.0 + b["idx"]) * 0.15
                        b["nose_twitch"] = math.sin(elapsed * 24.0) * 1.8
                        b["ear_perk"] = 1.0
                        b["expr"] = "curious"
                    elif act == "wiggle_dance":
                        b["pitch"] = math.sin(elapsed * 9.0 + b["idx"]) * 0.15
                        b["walk_phase"] = math.sin(elapsed * 9.0 + b["idx"]) * 0.7
                        b["tail_wag"] = math.sin(elapsed * 14.0) * 1.1
                        b["expr"] = "happy"
                        b["tongue_out"] = True
                    elif act == "thump_peek":
                        u = ((elapsed + b["idx"] * 0.3) % 1.5) / 1.5
                        if u < 0.45:
                            b["thump_lift"] = math.sin((u / 0.45) * math.pi * 0.5)
                            b["expr"] = "curious"
                        else:
                            b["expr"] = "wink"
                    elif act == "shy_wave":
                        b["shy_paws"] = 0.5 + 0.5 * math.sin(elapsed * 4.0 + b["idx"])
                        b["expr"] = "shy"

            # Pairwise friendly nose-boops when any 2 bunnies cross paths!
            for i in range(4):
                for j in range(i + 1, 4):
                    bi, bj = bunnies[i], bunnies[j]
                    if elapsed > bi["boop_cooldown"] and elapsed > bj["boop_cooldown"]:
                        if math.hypot(bi["bx"] - bj["bx"], bi["by"] - bj["by"]) < 46.0:
                            bi["boop_cooldown"] = elapsed + 3.2
                            bj["boop_cooldown"] = elapsed + 3.2
                            spawn_heart((bi["bx"] + bj["bx"]) * 0.5, min(bi["by"], bj["by"]) - 52, random.choice(["♥", "★", "✿"]), "#FF5F9E")

            # Petting override & natural blinks
            for b in bunnies:
                if elapsed < b["petting_until"]:
                    b["expr"] = "love"
                    b["head_tilt"] = math.sin(elapsed * 5.5) * 0.16
                    b["tail_wag"] = math.sin(elapsed * 20.0) * 1.3
                    b["shy_paws"] = 0.65
                elif b["expr"] == "normal" and elapsed >= b["next_blink_t"]:
                    b["expr"] = "blink"
                    if elapsed >= b["next_blink_t"] + 0.14:
                        b["next_blink_t"] = elapsed + random.uniform(2.5, 5.0)

        # Render frame
        canvas.delete("all")

        # Gentle joyful floating pastel sparkles/petals
        for c_item in confetti:
            cx_c, cy_c, _, _, c_sym, c_col = c_item
            canvas.create_text(cx_c, cy_c, text=c_sym, fill=c_col, font=("Segoe UI", 11, "bold"))

        draw_playground_props(local_t)

        for p in puffs:
            px, py, pr, age, max_age = p
            if age < max_age:
                r = pr * (0.6 + 0.7 * (age / max_age))
                canvas.create_oval(px - r, py - r, px + r, py + r, fill="#FFE8F1", outline="")

        # Draw bunnies sorted top-to-bottom for clean depth overlap
        for b in sorted(bunnies, key=lambda item: item["by"]):
            draw_y = b["by"] - b["hind_kick"] * 28.0
            vy = (draw_y - b["prev_y"]) / dt
            b["prev_y"] = draw_y
            target_ear_lag = _clamp(vy * 0.013, -7.0, 7.0)
            b["ear_lag"] += (target_ear_lag - b["ear_lag"]) * min(1.0, dt * 16.0)
            b["pill_y_lag"] += (draw_y - b["pill_y_lag"]) * min(1.0, dt * 12.0)

            _draw_fluffy_rabbit(
                canvas=canvas,
                cx=b["bx"],
                cy=draw_y,
                dir_sign=b["facing"],
                sx=b["sx"] * b["shape_sx"],
                sy=b["sy"] * b["shape_sy"],
                pitch=b["pitch"],
                ear_lag=b["ear_lag"],
                ear_perk=b["ear_perk"],
                walk_phase=b["walk_phase"],
                hind_kick=b["hind_kick"],
                groom_phase=b["groom_phase"],
                head_offset_x=b["head_ox"],
                head_offset_y=b["head_oy"],
                head_tilt=b["head_tilt"],
                expr=b["expr"],
                nose_twitch=b["nose_twitch"],
                breath=math.sin(elapsed * 2.8 + b["idx"]),
                tail_wag=b["tail_wag"],
                tongue_out=b["tongue_out"],
                yawn_open=b["yawn_open"],
                shy_paws=b["shy_paws"],
                thump_lift=b["thump_lift"],
                arm_reach=b["arm_reach"],
                arm_wave=b["arm_wave"],
                colors=b["colors"],
                ear_style=b["ear_style"],
                ear_len=b["ear_len"],
                accessory=b["accessory"],
            )

            if b["idx"] == 0:
                _draw_count_pill(canvas, b["bx"], b["pill_y_lag"], count)

        for h in hearts:
            hx_p, hy_p, _, h_age, h_max, h_sym, h_col = h
            if h_age < h_max:
                canvas.create_text(hx_p, hy_p, text=h_sym, fill=h_col, font=("Segoe UI", 14, "bold"))

        root.after(16, tick)

    root.after(10, tick)
    root.mainloop()
