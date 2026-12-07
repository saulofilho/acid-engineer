#!/usr/bin/env python3
"""Figures of the ACID ENGINEER paper (docs/paper/fig/*.svg and fig/numbers.json).

Run `make paper-measure` first: it writes build/paper/ with
  measure.json     filter responses, aliasing and native CPU cost (tools/paper_measure.cpp)
  mouth.json       the face's drawn curves on the same frequencies (tools/paper_mouth.mjs)
  bench-wasm.json  CPU cost of the WASM core in Node (tools/paper_bench.mjs)
  checks.log       the native tests' output, equiv.log the WASM-vs-native test's output
  visuals.json     wavetable frames and two spectra from the WASM core (tools/paper_visuals.mjs)
  presets.log      every factory preset rendered through the WASM core (tools/check_presets.mjs)
  profile.log      CPU per kind of patch, native (tools/profile.cpp)
The rest is read from the repository (params.json, tour.js, the How it works page, the .wasm).
Uses paper-kit's figures.py (KIT env, default ../paper-kit). Standard library only.
"""
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
KIT = os.environ.get("KIT", os.path.join(ROOT, "..", "paper-kit"))
sys.path.insert(0, os.path.join(KIT, "tools"))
from figures import Fig, nice_axis, save_numbers, INK, GREY, LIGHT, fmt  # noqa: E402

B = os.path.join(ROOT, "build", "paper")
OUT = os.path.join(ROOT, "docs", "paper", "fig")
ACC = "#7A00D6"     # the project's violet-text
PINK = "#F71B9C"
BLUE = "#00A6D6"
ORANGE = "#FF5400"
NUM = {}


def load(name):
    with open(os.path.join(B, name)) as f:
        return json.load(f)


def read(path):
    with open(os.path.join(ROOT, path)) as f:
        return f.read()


M, MOUTH, W = load("measure.json"), load("mouth.json"), load("bench-wasm.json")
CHECKS, EQUIV = read("build/paper/checks.log"), read("build/paper/equiv.log")
VIS, PRESETS, PROFILE = load("visuals.json"), read("build/paper/presets.log"), read("build/paper/profile.log")


# ------------------------------------------------------------------ helpers
def box(f, x, y, w, h, title, sub="", fill="#fff", stroke=INK, tcol=INK, size=9.5):
    f.rect(x, y, w, h, fill, stroke, 1.0, 3)
    f.text(x + w / 2, y + h / 2 + (-2 if sub else 3.5), title, size, "middle", "bold", tcol)
    if sub:
        f.text(x + w / 2, y + h / 2 + 10, sub, 7.5, "middle", fill=GREY)


def logx(f0, f1, x0, x1):
    return lambda v: x0 + (x1 - x0) * math.log(v / f0) / math.log(f1 / f0)


def panel(f, x0, y0, w, h, title, lo, hi, xs, sx, ticks, xlab):
    """A plot frame: y from lo to hi dB (grid every 12 dB), x ticks given."""
    sy = lambda v: y0 + h - h * (max(lo, min(hi, v)) - lo) / (hi - lo)
    f.text(x0, y0 - 6, title, 8.5, "start", "bold")
    v = lo
    while v <= hi + 1e-9:
        f.line(x0, sy(v), x0 + w, sy(v), INK if v == 0 else LIGHT, .7 if v == 0 else .5)
        f.text(x0 - 3, sy(v) + 3, fmt(v), 7, "end", fill=GREY)
        v += 12
    for t in ticks:
        f.line(sx(t), y0 + h, sx(t), y0 + h + 2.5, INK, .5)
        f.text(sx(t), y0 + h + 10, (f"{t/1000:g}k" if t >= 1000 else f"{t:g}"), 7, "middle", fill=GREY)
    f.line(x0, y0 + h, x0 + w, y0 + h, INK, .6)
    f.text(x0 + w, y0 + h + 19, xlab, 7, "end", fill=GREY)
    return sy


def curve(f, xs, ys, sx, sy, col, sw=1.2, dash=""):
    pts = [(sx(x), sy(y)) for x, y in zip(xs, ys)]
    d = " ".join(("M" if i == 0 else "L") + f"{a:.1f},{b:.1f}" for i, (a, b) in enumerate(pts))
    extra = f" stroke-dasharray='{dash}'" if dash else ""
    f.add(f"<path d='{d}' stroke='{col}' stroke-width='{sw}' fill='none' stroke-linejoin='round'{extra}/>")


def legend_row(f, xr, y, items):
    """Legend in one row ending at xr (the panel's title row), so it never covers a curve."""
    widths = [22 + 4.2 * len(n) for n, _, _ in items]
    x = xr - sum(widths)
    for (name, col, dash), w in zip(items, widths):
        f.add(f"<line x1='{x:.1f}' y1='{y}' x2='{x+12:.1f}' y2='{y}' stroke='{col}' stroke-width='1.6'"
              + (f" stroke-dasharray='{dash}'" if dash else "") + "/>")
        f.text(x + 15, y + 2.5, name, 6.8)
        x += w


def legend(f, x, y, items):
    for i, (name, col, dash) in enumerate(items):
        yy = y + 10 * i
        f.add(f"<line x1='{x}' y1='{yy}' x2='{x+14}' y2='{yy}' stroke='{col}' stroke-width='1.6'"
              + (f" stroke-dasharray='{dash}'" if dash else "") + "/>")
        f.text(x + 18, yy + 3, name, 7)


# ------------------------------------------------------------------ figure 2: one core, two shells
def fig_arch():
    f = Fig(680, 236)
    wasm_kb = os.path.getsize(os.path.join(ROOT, "docs/wasm/acid-engineer.wasm")) / 1024
    NUM["wasm_kb"] = round(wasm_kb, 1)
    box(f, 250, 8, 180, 46, "C++ core", "core/: voices, Osc B, filters", "#f3edfb", ACC)
    box(f, 470, 8, 190, 46, "params.json", "one table: id, range, unit, phase")
    f.arrow(470, 31, 432, 31, GREY)
    f.text(451, 25, "gen", 7, "middle", fill=GREY)
    # web shell
    box(f, 20, 92, 210, 40, f"clang/emcc → .wasm ({wasm_kb:.0f} KB)", "standalone, no imports")
    box(f, 20, 146, 210, 40, "AudioWorklet", "128-sample blocks, telemetry ≈47/s")
    # plugin shell
    box(f, 450, 92, 210, 40, "JUCE 8 AudioProcessor", "VST3 / AU / standalone")
    box(f, 450, 146, 210, 40, "WebView editor", "JUCE events, telemetry 30/s")
    # UI
    box(f, 230, 196, 220, 34, "one UI: /play/ (HTML, JS, SVG)", "", "#fffbd1")
    f.arrow(300, 56, 150, 90, INK)
    f.arrow(380, 56, 540, 90, INK)
    f.arrow(125, 133, 125, 144, INK)
    f.arrow(555, 133, 555, 144, INK)
    f.arrow(125, 188, 236, 210, INK)
    f.arrow(555, 188, 444, 210, INK)
    f.text(125, 84, "WEB SHELL", 8, "middle", "bold", ACC)
    f.text(555, 84, "PLUGIN SHELL", 8, "middle", "bold", ACC)
    f.text(340, 78, "native tests + WASM-vs-native renders", 7.5, "middle", fill=GREY)
    f.text(340, 88, "check that both builds play the same", 7.5, "middle", fill=GREY)
    f.save(os.path.join(OUT, "arch.svg"))


# ------------------------------------------------------------------ figure 3: the voice
def fig_voice():
    f = Fig(340, 250)
    box(f, 8, 10, 98, 34, "Osc A", "PolyBLEP saw / square")
    box(f, 8, 54, 98, 34, "Osc B", "5 engines")
    f.text(57, 102, "wavetable · harmonic", 7, "middle", fill=GREY)
    f.text(57, 111, "granular · modal · sample", 7, "middle", fill=GREY)
    f.add("<circle cx='130' cy='49' r='8' fill='#fff' stroke='#111'/>")
    f.text(130, 52.5, "+", 10, "middle", "bold")
    f.arrow(106, 27, 123, 44, INK)
    f.arrow(106, 71, 123, 54, INK)
    # oversampled section
    f.add("<rect x='148' y='6' width='186' height='150' rx='4' fill='#f3edfb' stroke='#7A00D6' stroke-dasharray='4 3'/>")
    f.text(241, 18, "at 1x, 2x or 4x the sample rate", 7.5, "middle", fill=ACC)
    f.arrow(138, 49, 158, 49, INK)
    box(f, 158, 34, 34, 30, "↑2", "", "#fff", INK, GREY, 8)
    box(f, 202, 26, 80, 22, "Filter 1", "", size=8.5)
    box(f, 202, 56, 80, 22, "Filter 2", "", size=8.5)
    f.text(242, 92, "series · parallel · morph", 7, "middle", fill=GREY)
    f.text(242, 101, "8 types each", 7, "middle", fill=GREY)
    f.arrow(192, 49, 200, 38, INK)
    f.arrow(192, 49, 200, 66, INK)
    box(f, 200, 110, 84, 26, "tanh drive", "", size=8.5)
    f.line(282, 37, 296, 37, INK, .8); f.line(282, 67, 296, 67, INK, .8)
    f.line(296, 37, 296, 123, INK, .8); f.arrow(296, 123, 286, 123, INK)
    box(f, 158, 110, 34, 30, "↓2", "", "#fff", INK, GREY, 8)
    f.arrow(200, 123, 194, 123, INK)
    f.arrow(175, 142, 175, 176, INK)
    box(f, 128, 178, 94, 30, "ADSR amp", "")
    box(f, 240, 178, 92, 30, "Σ 16 voices", "")
    f.arrow(222, 193, 238, 193, INK)
    f.text(8, 196, "filter envelope:", 7.5, fill=GREY)
    f.text(8, 206, "fc = cutoff + Δ·e^(−t/τ)", 7.5, fill=GREY)
    f.text(8, 226, "control rate: every 16 samples (filters, smoothing)", 7.5, fill=GREY)
    f.text(8, 238, "audio rate: oscillators, filters, drive, amp", 7.5, fill=GREY)
    f.save(os.path.join(OUT, "voice.svg"))


# ------------------------------------------------------------------ figure 4: the filters, measured
def fig_responses():
    f = Fig(680, 312)
    F = M["freqs"]
    R, C = M["responses"], MOUTH["curves"]
    sx1 = logx(30, 16000, 40, 320)
    ticks = [100, 1000, 10000]
    # (a) lowpasses: 2-pole and ladder, loud and quiet; the face's curves dashed
    sy = panel(f, 40, 18, 280, 100, "(a) Filter 1 lowpasses, cutoff 1 kHz, res 12 dB", -48, 12, F, sx1, ticks, "Hz")
    curve(f, F, R["2-pole"]["db"], sx1, sy, ACC)
    curve(f, F, M["ladder_quiet"]["db"], sx1, sy, PINK)
    curve(f, F, R["ladder"]["db"], sx1, sy, ORANGE)
    curve(f, F, C["2-pole"], sx1, sy, INK, .8, "2 2")
    curve(f, F, C["ladder"], sx1, sy, INK, .8, "2 2")
    legend_row(f, 320, 152, [("2-pole", ACC, ""), ("ladder −40 dBFS", PINK, ""),
                             ("ladder 0 dBFS", ORANGE, ""), ("face", INK, "2 2")])
    # (b) SVF outputs
    sx2 = logx(30, 16000, 380, 660)
    sy = panel(f, 380, 18, 280, 100, "(b) one state-variable filter, four outputs", -48, 12, F, sx2, ticks, "Hz")
    for name, col in (("svf lp", ACC), ("svf hp", BLUE), ("svf bp", PINK), ("svf notch", ORANGE)):
        curve(f, F, R[name]["db"], sx2, sy, col)
    legend_row(f, 660, 152, [("lp", ACC, ""), ("hp", BLUE, ""), ("bp", PINK, ""), ("notch", ORANGE, "")])
    # (c) comb, linear frequency
    cl = M["comb_linear"]
    sx3 = lambda v: 40 + 280 * (v - 20) / (1220 - 20)
    sy = panel(f, 40, 180, 280, 96, "(c) comb, cutoff 200 Hz, res 20 dB", -24, 12, cl["freqs"], sx3,
               [200, 400, 600, 800, 1000, 1200], "Hz (linear)")
    curve(f, cl["freqs"], cl["db"], sx3, sy, ACC, 1.0)
    # (d) formant
    sy = panel(f, 380, 180, 280, 96, "(d) formant: the cutoff picks the vowel", -36, 12, F, sx2, ticks, "Hz")
    curve(f, F, R["formant a"]["db"], sx2, sy, ACC)
    curve(f, F, R["formant i"]["db"], sx2, sy, PINK)
    legend_row(f, 660, 302, [("vowel a", ACC, ""), ("vowel i", PINK, "")])
    f.save(os.path.join(OUT, "responses.svg"))

    # how far the face's curve is from the core's measured gain, where the mouth draws it (−34..24 dB)
    def dev(core, drawn):
        d = [(abs(a - b), fr) for a, b, fr in zip(core, drawn, F) if -34 <= b <= 24]
        return max(d)
    dq, fq = dev(M["ladder_quiet"]["db"], C["ladder"])
    dl, fl = dev(R["ladder"]["db"], C["ladder"])
    i = F.index(fl)
    others = max(dev(R[k]["db"], C[k])[0] for k in R if k != "ladder")
    NUM.update({"mouth_dev_max_other_db": round(others, 2), "mouth_dev_ladder_quiet_db": round(dq, 2),
                "mouth_dev_ladder_loud_db": round(dl, 2), "mouth_dev_ladder_loud_hz": round(fl),
                "ladder_loud_core_db": R["ladder"]["db"][i], "ladder_loud_mouth_db": C["ladder"][i],
                "mouth_dev_comb_linear_db": round(max(abs(a - b) for a, b in zip(cl["db"], MOUTH["comb_linear"])), 2)})


# ------------------------------------------------------------------ figure 5: aliasing
def fig_alias():
    a = M["aliasing_db"]
    f = Fig(340, 150)
    names, vals = ["1x", "2x", "4x"], [-a["1x"], -a["2x"], -a["4x"]]
    top, step = nice_axis(max(vals), 5)
    x0, x1, y0, y1 = 44, 330, 122, 18
    sy = lambda v: y0 - (y0 - y1) * v / top
    v = 0
    while v <= top + 1e-9:
        f.line(x0, sy(v), x1, sy(v), INK if v == 0 else LIGHT, .8 if v == 0 else .5)
        f.text(x0 - 4, sy(v) + 3, fmt(v), 8, "end", fill=GREY)
        v += step
    f.text(x0 - 4, y1 - 8, "aliased energy, dB below the whole signal", 7.5, "start", fill=GREY)
    slot = (x1 - x0) / 3
    for k, (n, val) in enumerate(zip(names, vals)):
        x = x0 + slot * k + slot * .22
        f.rect(x, sy(val), slot * .56, y0 - sy(val), [GREY, PINK, ACC][k])
        f.text(x + slot * .28, sy(val) - 3, f"{val:.1f}", 8, "middle", "bold")
        f.text(x + slot * .28, y0 + 12, n, 8.5, "middle")
    f.text((x0 + x1) / 2, 146, "oversampling of the filter-and-drive section", 7.5, "middle", fill=GREY)
    f.save(os.path.join(OUT, "alias.svg"))
    NUM.update({f"alias_{k}_db": v for k, v in a.items()})
    NUM["e5_hz"] = round(55.0 * 2 ** (43 / 12), 1)  # the aliasing test's note: A1 (55 Hz) + 43 semitones


# ------------------------------------------------------------------ figure 6: CPU
def fig_cpu():
    V = M["voices"]
    nat, was = M["cpu_native"], W["cpu_wasm"]
    pct = lambda rtf: 100.0 / rtf
    f = Fig(340, 200)
    hi = max(pct(r) for r in was["4x"])
    top, step = nice_axis(hi, 4)
    x0, x1, y0, y1 = 36, 248, 172, 16
    sx = lambda v: x0 + (x1 - x0) * (v - 1) / 15
    sy = lambda v: y0 - (y0 - y1) * v / top
    v = 0
    while v <= top + 1e-9:
        f.line(x0, sy(v), x1, sy(v), INK if v == 0 else LIGHT, .8 if v == 0 else .5)
        f.text(x0 - 4, sy(v) + 3, fmt(v), 8, "end", fill=GREY)
        v += step
    f.text(x0 - 4, y1 - 7, "% of one core", 7.5, "start", fill=GREY)
    for t in V:
        f.line(sx(t), y0, sx(t), y0 + 3, INK, .5)
        f.text(sx(t), y0 + 12, str(t), 8, "middle", fill=GREY)
    f.text((x0 + x1) / 2, y0 + 24, "voices held", 7.5, "middle", fill=GREY)
    cols = {"1x": GREY, "2x": PINK, "4x": ACC}
    for os_, col in cols.items():
        curve(f, V, [pct(r) for r in was[os_]], sx, sy, col, 1.5)
        curve(f, V, [pct(r) for r in nat[os_]], sx, sy, col, 1.1, "3 2")
        f.text(x1 + 4, sy(pct(was[os_][-1])) + 3, f"{os_} {pct(was[os_][-1]):.1f}%", 7.5, "start", fill=col)
    legend(f, 46, 24, [("WASM in V8 (Node)", INK, ""), ("native, clang -O2", INK, "3 2")])
    f.save(os.path.join(OUT, "cpu.svg"))
    for os_ in ("1x", "2x", "4x"):
        NUM[f"cpu_wasm_16v_{os_}_pct"] = round(pct(was[os_][-1]), 1)
        NUM[f"cpu_native_16v_{os_}_pct"] = round(pct(nat[os_][-1]), 1)
        NUM[f"cpu_wasm_1v_{os_}_pct"] = round(pct(was[os_][0]), 2)
    NUM["cpu_engines_native_pct"] = {k: round(pct(v), 1) for k, v in M["cpu_native_engines_16v_1x"].items()}
    NUM["cpu_engines_wasm_pct"] = {k: round(pct(v), 1) for k, v in W["cpu_wasm_engines_16v_1x"].items()}
    NUM["node"] = W["node"]


# ------------------------------------------------------------------ figure 7: WASM vs native
def fig_equiv():
    rows = re.findall(r"ok:\s+(.+?): WASM vs native, max error ([\d.e+-]+), SNR ([\d.]+) dB", EQUIV)
    f = Fig(340, 220)
    names = [r[0] for r in rows]
    vals = [float(r[2]) for r in rows]
    x0, x1, y0, y1 = 82, 300, 12, 198
    top = 120
    sx = lambda v: x0 + (x1 - x0) * v / top
    bh = (y1 - y0) / len(rows)
    for v in range(0, top + 1, 30):
        f.line(sx(v), y0, sx(v), y1, INK if v == 0 else LIGHT, .5)
        f.text(sx(v), y1 + 10, str(v), 7.5, "middle", fill=GREY)
    f.line(sx(90), y0 - 2, sx(90), y1, PINK, .8, "3 2")
    for k, (n, v) in enumerate(zip(names, vals)):
        y = y0 + bh * k + bh * .18
        f.rect(x0, y, sx(v) - x0, bh * .64, ACC if v >= 90 else ORANGE)
        f.text(x0 - 4, y + bh * .5, n, 7.5, "end")
        f.text(sx(v) + 3, y + bh * .5, f"{v:.1f}", 7, "start")
    f.text((x0 + x1) / 2, y1 + 19, "SNR of the WASM render against the native one, dB", 7.5, "middle", fill=GREY)
    f.save(os.path.join(OUT, "equiv.svg"))
    NUM["equiv"] = {n.replace(" ", "_"): {"snr_db": float(s), "max_err": float(e)} for n, e, s in rows}
    NUM["equiv_min_snr_db"] = min(float(r[2]) for r in rows)
    NUM["equiv_over90"] = sum(1 for r in rows if float(r[2]) >= 90)
    NUM["equiv_renders"] = len(rows)


# ------------------------------------------------------------------ figure: phase 8, what the screens draw
def fig_visuals():
    f = Fig(680, 190)
    # (a) the acid table's eight frames, stacked as /play/ draws them; the frame Morph 0.5 plays in pink
    fr = VIS["tables"]["acid"]
    f.text(20, 12, "(a) the acid wavetable, eight frames from the core", 8.5, "start", "bold")
    ox, oy, x0, w, base, amp = 18, -12, 30, 180, 150, 26
    at = lambda k, i, y: (x0 + k * ox + i / 127 * w, base + k * oy - y * amp)
    pos = .5 * 7
    for k in range(7, -1, -1):
        pts = [at(k, i, y) for i, y in enumerate(fr[k])]
        d = " ".join(("M" if i == 0 else "L") + f"{a:.1f},{b:.1f}" for i, (a, b) in enumerate(pts))
        f.add(f"<path d='{d}' stroke='{GREY if k % 2 else INK}' stroke-width='.9' fill='none'/>")
    k0, t = int(pos), pos - int(pos)
    mid = [at(k0 + t, i, a * (1 - t) + b * t) for i, (a, b) in enumerate(zip(fr[k0], fr[k0 + 1]))]
    d = " ".join(("M" if i == 0 else "L") + f"{a:.1f},{b:.1f}" for i, (a, b) in enumerate(mid))
    f.add(f"<path d='{d}' stroke='{PINK}' stroke-width='2' fill='none'/>")
    f.text(x0, 182, "frame 1 (front) … frame 8 (back); pink: Morph 0.5", 7, fill=GREY)
    # (b) the spectrum view: a held A2 (110 Hz), cutoff 200 Hz and 2 kHz
    n, rate = VIS["n"], VIS["rate"]
    freqs = [(k + 1) * rate / n for k in range(n // 2 - 1)]
    keep = [i for i, fq in enumerate(freqs) if 30 <= fq <= 16000]
    F = [freqs[i] for i in keep]
    sx = logx(30, 16000, 380, 660)
    sy = panel(f, 380, 18, 280, 140, "(b) the spectrum view: A2 (110 Hz), 1024 points, Hann", -96, 0, F, sx,
               [100, 1000, 10000], "Hz")
    for cut, col in (("2000", ACC), ("200", PINK)):
        curve(f, F, [VIS["spectra"][cut][i] for i in keep], sx, sy, col, .9)
    legend_row(f, 660, 186, [("cutoff 2 kHz", ACC, ""), ("cutoff 200 Hz", PINK, "")])
    f.save(os.path.join(OUT, "visuals.svg"))

    def at_hz(cut, hz):
        k = round(hz * n / rate) - 1
        return max(VIS["spectra"][cut][max(0, k - 2):k + 3])
    NUM["spec_1100_closed_db"], NUM["spec_1100_open_db"] = round(at_hz("200", 1100), 1), round(at_hz("2000", 1100), 1)
    NUM["spec_bin_hz"] = round(rate / n, 1)


# ------------------------------------------------------------------ figure: the factory presets' levels
CATS = ["acid", "bass", "lead", "pad", "keys", "pluck", "fx", "seq", "init"]
def fig_presets():
    idx = json.loads(read("docs/presets/index.json"))
    cat = {e["name"]: next(t for t in CATS if t in e["tags"]) for e in idx}
    rows = re.findall(r"^(?:FAIL )?(.+?)\s+(seq|keys)\s+([\d.]+)\s+([-\d.]+)\s+([\d.]+)$", PRESETS, re.M)
    f = Fig(340, 200)
    x0, x1, y0, y1 = 40, 330, 170, 16
    lo, hi = -40, 0
    sy = lambda v: y0 - (y0 - y1) * (v - lo) / (hi - lo)
    for v in range(lo, hi + 1, 10):
        f.line(x0, sy(v), x1, sy(v), INK if v == hi else LIGHT, .5)
        f.text(x0 - 4, sy(v) + 3, str(v), 7.5, "end", fill=GREY)
    f.text(x0 - 4, y1 - 6, "dBFS: dot = RMS, tick = peak", 7.5, "start", fill=GREY)
    cats = [c for c in CATS if c in cat.values()]
    slot = (x1 - x0) / len(cats)
    for j, c in enumerate(cats):
        members = [r for r in rows if cat[r[0]] == c]
        for k, r in enumerate(members):
            x = x0 + slot * j + slot * (k + 1) / (len(members) + 1)
            rms, peak = float(r[3]), 20 * math.log10(float(r[2]))
            f.line(x, sy(peak), x, sy(rms), LIGHT, .6)
            f.add(f"<circle cx='{x:.1f}' cy='{sy(rms):.1f}' r='2' fill='{PINK if r[1] == 'keys' else ACC}'/>")
            f.line(x - 2, sy(peak), x + 2, sy(peak), INK, .8)
        f.text(x0 + slot * j + slot / 2, y0 + 12, c, 7.5, "middle")
    f.text((x0 + x1) / 2, y0 + 26, "52 factory presets by first tag; pink: played as a held chord", 7.5, "middle", fill=GREY)
    f.save(os.path.join(OUT, "presets.svg"))
    rms = [float(r[3]) for r in rows]
    peaks = [float(r[2]) for r in rows]
    NUM.update({"presets": len(rows), "preset_rms_min_db": min(rms), "preset_rms_max_db": max(rms),
                "preset_peak_max": max(peaks), "preset_peak_max_dbfs": round(20 * math.log10(max(peaks)), 1)})


def profile():
    rows = re.findall(r"^(.+?)\s+([\d.]+)%$", PROFILE, re.M)
    slugs = ["seq", "v1_ladder", "v16", "v16_ladder", "wavetable", "harmonic", "granular", "modal", "formant",
             "ladder4x", "mod", "fx", "worst"]
    assert len(rows) == len(slugs), rows
    NUM["profile"] = {k: float(v) for k, (_, v) in zip(slugs, rows)}


# ------------------------------------------------------------------ plain numbers for the text
def counts():
    P = json.loads(read("docs/js/params.json"))["params"]
    by = {}
    for p in P:
        by[p["phase"]] = by.get(p["phase"], 0) + 1
    NUM["params_total"] = len(P)
    NUM["params_by_phase"] = {str(k): v for k, v in sorted(by.items())}
    NUM["params_live"] = len(P)
    NUM["params_matrix"] = sum(1 for p in P if p["id"].startswith("mx."))
    tour = read("docs/js/tour.js")
    NUM["tour_steps"] = len(re.findall(r"^\s*\{ id:", tour, re.M))
    NUM["tour_chapters"] = re.findall(r'^\s*id: ?"[a-z]+", title: ?"([^"]+)"', tour, re.M)
    NUM["how_sections"] = len(re.findall(r'<h2 id="h-', read("docs/how/index.html")))
    NUM["native_checks"] = len(re.findall(r"^ok:", CHECKS, re.M))
    NUM["native_failures"] = len(re.findall(r"^FAIL", CHECKS, re.M))
    NUM["styles"] = len(re.findall(r'^\s*\{id:"[a-z0-9]+", name:', read("docs/js/themes.js"), re.M))
    for name in ("core/engine.cpp", "core/engines.cpp", "core/filters.cpp", "core/fx.cpp", "core/engine.h", "core/engines.h", "core/filters.h", "core/fx.h"):
        NUM.setdefault("core_lines", 0)
        NUM["core_lines"] += read(name).count("\n")
    m = re.search(r"oversampling: aliasing ([-\d.]+) dB at 1x", CHECKS)
    NUM["checks_alias_1x"] = float(m.group(1))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    fig_arch()
    fig_voice()
    fig_responses()
    fig_alias()
    fig_cpu()
    fig_equiv()
    fig_visuals()
    fig_presets()
    profile()
    counts()
    save_numbers(os.path.join(OUT, "numbers.json"), NUM)
