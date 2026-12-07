#!/usr/bin/env python3
"""Write the factory presets (docs/presets/*.json) and their index with tags.

Each preset is a whole patch: parameters that differ from the defaults, a
16-step pattern and tags for the browser. Patterns use a short notation, one
token per step:

    .        rest
    0 12 24  a note, semitones over A1 (0..24; Tune shifts the whole line)
    A        accent       S   slide into the next step
    ?60      chance 60 %  x3  three ratchet hits   m.7  mod value 0.7

Run: python3 tools/make_presets.py   (then node tools/check_presets.mjs)
"""
import json, os, re

OUT = os.path.join(os.path.dirname(__file__), "..", "docs", "presets")


def pat(s):
    toks = s.split()
    assert len(toks) == 16, (s, len(toks))
    out = []
    for t in toks:
        if t == ".":
            out.append({"n": 0, "g": 0, "a": 0, "s": 0})
            continue
        m = re.match(r"^(-?\d+)", t)
        n = int(m.group(1))
        rest = t[m.end():]
        st = {"n": n, "g": 1, "a": int("A" in rest), "s": int("S" in rest)}
        if (c := re.search(r"\?(\d+)", rest)): st["p"] = int(c.group(1))
        if (r := re.search(r"x(\d)", rest)): st["r"] = int(r.group(1))
        if (v := re.search(r"m(\.\d+|1)", rest)): st["m"] = float(v.group(1))
        out.append(st)
    return out


def route(i, src, dest, amt):
    return {f"mx.{i}.src": src, f"mx.{i}.dest": dest, f"mx.{i}.amount": amt}


PRESETS = []


def P(name, tags, about, params, pattern):
    PRESETS.append({"name": name, "tags": tags, "about": about, "params": params, "pattern": pat(pattern)})


# Patterns used more than once.
ACID1 = "0A 0 12S 0 3 . 15A 10S 12 7 . 0A 5S 3 12A 10"
ACID2 = "0 0A . 0 12S 10 0 . 0A 3 . 5S 7 0 12A ."
ROOT8 = "0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 ."
HOLD = "0S 0S 0S 0S 0S 0S 0S 0 . . . . . . . ."
CHORD = "0 . . . . . . . 5 . . . . . . ."
OFFB = ". . 0 . . . 0A . . . 0 . . . 0 ."

# ---------------------------------------------------------------- acid
P("Squelch", ["acid", "bass", "seq"], "The first sound: a 2-pole line with accents and slides.",
  {"filter.cutoff": 420, "filter.res": 16, "filter.env": .6, "filter.decay": .28, "seq.tempo": 128}, ACID1)
P("Deep Dub", ["acid", "bass", "seq", "dark"], "Square wave, low and slow.",
  {"osc.wave": "square", "filter.cutoff": 180, "filter.res": 10, "filter.env": .35, "filter.decay": .6,
   "amp.accent": .5, "amp.drive": .15, "seq.tempo": 96},
  "0A . 0 . 0 7S 10 . 0A . 3 . 5S 3 0 .")
P("Screamer", ["acid", "lead", "seq", "loud"], "Resonance near the top and a hot drive.",
  {"osc.wave": "saw", "filter.cutoff": 900, "filter.res": 22, "filter.env": .85, "filter.decay": .18,
   "amp.accent": .9, "amp.drive": .8, "seq.tempo": 138},
  "0A 12 0S 15A 0 12AS 10 0 3A . 15S 12 0A 24 12S 7")
P("Rubber Line", ["acid", "bass", "seq"], "Ladder with a short, round envelope.",
  {"filter.model": "ladder", "filter.cutoff": 260, "filter.res": 14, "filter.env": .7, "filter.decay": .16,
   "amp.drive": .4, "seq.tempo": 124}, ACID2)
P("Night Bus", ["acid", "bass", "seq", "delay"], "Slow squelch with echoes in eighths.",
  {"filter.cutoff": 300, "filter.res": 18, "filter.env": .55, "filter.decay": .45, "seq.tempo": 112,
   "send.type": "delay", "send.level": .3, "send.a": .6, "send.b": .45, "send.tone": .4},
  "0A . . 0 12S 0 . 3 . 0A . 7S 5 . 3 .")
P("Acid Rain", ["acid", "seq", "reverb", "swing"], "Swung line in a big room.",
  {"filter.cutoff": 520, "filter.res": 19, "filter.env": .65, "filter.decay": .22, "seq.swing": .18,
   "send.type": "reverb", "send.level": .35, "send.a": .8, "send.b": .6, "seq.tempo": 122}, ACID1)
P("Corroded", ["acid", "seq", "drive", "loud"], "Insert drive after the filter, then a crush.",
  {"filter.cutoff": 380, "filter.res": 20, "filter.env": .7, "filter.decay": .25, "amp.volume": .5,
   "ins1.type": "drive", "ins1.a": .6, "ins1.b": .5, "ins2.type": "crush", "ins2.a": .55, "ins2.b": .25, "ins2.mix": .5,
   "seq.tempo": 132}, ACID2)
P("Slow Burn", ["acid", "seq", "lfo"], "LFO 1 sweeps the cutoff over four bars.",
  {"filter.cutoff": 340, "filter.res": 19, "filter.env": .45, "filter.decay": .3,
   "mod.rate": .12, "mod.depth": .45, "mod.shape": "triangle", "mod.dest": "cutoff", "seq.tempo": 126}, ACID1)
P("Tin Can", ["acid", "seq", "hp"], "Through a highpass: thin, all resonance.",
  {"filter.model": "hp", "filter.cutoff": 700, "filter.res": 14, "filter.env": .5, "filter.decay": .2,
   "amp.drive": .5, "seq.tempo": 130}, ACID2)
P("Late Shift", ["acid", "seq", "chance"], "Chance on every other step, so it never plays the same bar twice.",
  {"filter.cutoff": 450, "filter.res": 17, "filter.env": .6, "filter.decay": .25, "seq.tempo": 128},
  "0A 0?50 12S 0?50 3 7?40 15A 10S?60 12 7?50 0 0A?70 5S 3?50 12A 10?60")
P("Hollow Point", ["acid", "seq", "notch"], "Notch filter: the cutoff carves a gap.",
  {"filter.model": "notch", "filter.cutoff": 600, "filter.res": 6, "filter.env": .55, "filter.decay": .3,
   "amp.drive": .35, "seq.tempo": 120}, ACID1)
P("Talking Acid", ["acid", "seq", "formant"], "Formant filter: the envelope says the vowels.",
  {"filter.model": "formant", "filter.cutoff": 700, "filter.res": 12, "filter.env": .6, "filter.decay": .35,
   "amp.drive": .45, "seq.tempo": 124}, ACID2)

# ---------------------------------------------------------------- bass
P("Sub Floor", ["bass", "dark"], "Square into a closed ladder: weight, no squelch.",
  {"osc.wave": "square", "osc.tune": -12, "filter.model": "ladder", "filter.cutoff": 140, "filter.res": 4,
   "filter.env": .2, "filter.decay": .2, "amp.drive": .2, "seq.tempo": 120}, ROOT8)
P("Comb Pipe", ["bass", "comb", "seq"], "A comb filter rings at the cutoff.",
  {"filter.model": "comb", "filter.cutoff": 110, "filter.res": 20, "filter.env": .35, "filter.decay": .3,
   "amp.volume": .55, "seq.tempo": 116}, "0A . 0 . 7 . 0 . 0A . 10 . 7 . 5 .")
P("Fold Bass", ["bass", "wavetable", "seq"], "Osc B folds the fold table; Osc A off.",
  {"osc.level": 0, "oscb.engine": "wavetable", "oscb.table": "fold", "oscb.morph": .3, "oscb.shape": .5,
   "oscb.level": .8, "filter.cutoff": 600, "filter.res": 8, "filter.env": .4, "filter.decay": .25, "seq.tempo": 124},
  "0A . 0 0 . 0 12S 0 0A . 0 0 . 3 5S 0")
P("Growl", ["bass", "formant", "lfo"], "Formant on Filter 2, an LFO moving it.",
  {"filter.cutoff": 900, "filter.res": 6, "filter.env": .3, "filter2.type": "formant", "filter2.cutoff": 700,
   "filter2.res": 10, "mod.rate": 3, "mod.depth": .5, "mod.dest": "cutoff2", "mod.shape": "triangle",
   "amp.drive": .5, "seq.tempo": 140}, "0A . . 0 . . 0A . . 0 . 0 . . 3S 0")
P("Pluck Bass", ["bass", "pluck"], "Short amp decay, no sustain.",
  {"filter.model": "ladder", "filter.cutoff": 200, "filter.res": 8, "filter.env": .6, "filter.decay": .12,
   "amp.decay": .25, "amp.sustain": 0, "amp.release": .08, "seq.tempo": 118}, OFFB)

# ---------------------------------------------------------------- leads
P("Vowel Lead", ["lead", "wavetable", "lfo"], "Vowel table, LFO 1 on its morph.",
  {"osc.level": .3, "oscb.engine": "wavetable", "oscb.table": "vowel", "oscb.level": .8, "oscb.tune": 12,
   "filter.cutoff": 2200, "filter.res": 4, "filter.env": .2, "mod.rate": .8, "mod.depth": .6, "mod.dest": "morph",
   "amp.release": .2, "send.level": .2, "seq.tempo": 110}, "12 . 15S 17 . 12 . . 19S 17 15 . 12 . . .")
P("Sync Scream", ["lead", "wavetable", "loud"], "The sync table swept by the mod envelope.",
  {"osc.level": 0, "oscb.engine": "wavetable", "oscb.table": "sync", "oscb.level": .8, "filter.cutoff": 2500,
   "filter.res": 6, "filter.env": .2, "menv.amount": .8, "menv.decay": .5, "menv.dest": "morph",
   "amp.drive": .6, "amp.volume": .55, "seq.tempo": 132}, "12A . 12 15 . 12 19S 17 . 12A . 15 . 22S 19 .")
P("Chorus Lead", ["lead", "chorus"], "A plain saw made wide.",
  {"filter.cutoff": 1800, "filter.res": 5, "filter.env": .3, "filter.decay": .4, "amp.release": .25,
   "ins1.type": "chorus", "ins1.a": .35, "ins1.b": .6, "send.level": .2, "seq.tempo": 112},
  "12S 14 15 . 12 . 10S 12 . . 7 . 10S 12 . .")
P("Bent Lead", ["lead", "mpe", "poly"], "For MPE controllers: bend each note, pressure opens it.",
  {"voice.mode": "poly", "mpe.mode": "mpe", "mpe.bend": 48, "mpe.pressure": .7, "mpe.timbre": .5,
   "osc.level": .5, "oscb.engine": "wavetable", "oscb.table": "acid", "oscb.level": .6,
   "filter.cutoff": 500, "filter.res": 10, "filter.env": .2, "amp.attack": .02, "amp.release": .4, "amp.volume": .55,
   "send.level": .25, "seq.tempo": 100}, CHORD)
P("Crushed Lead", ["lead", "crush", "seq"], "Bit crusher after a square.",
  {"osc.wave": "square", "filter.cutoff": 1500, "filter.res": 8, "filter.env": .3,
   "ins1.type": "crush", "ins1.a": .45, "ins1.b": .35, "amp.volume": .55, "seq.tempo": 140},
  "12A 12 . 15 . 12 19 . 17A . 15 . 12 . 10S 12")
P("Echo Lead", ["lead", "delay"], "Ping-pong delay in eighths.",
  {"filter.cutoff": 1400, "filter.res": 10, "filter.env": .4, "filter.decay": .3, "amp.release": .15,
   "send.type": "delay", "send.level": .45, "send.a": .6, "send.b": .55, "seq.tempo": 104},
  "12A . . . 15 . . . 19 . 17 . . . . .")
P("Vibrato Saw", ["lead", "lfo"], "LFO 2 on pitch for a vibrato, LFO 1 on the cutoff.",
  {"filter.cutoff": 1600, "filter.res": 6, "filter.env": .2, "mod.rate": .3, "mod.depth": .3,
   "mod2.rate": 5.5, "mod2.depth": .03, "mod2.dest": "pitch", "amp.attack": .03, "amp.release": .3,
   "seq.tempo": 96}, "12S 12S 12 . 15S 15 . . 14S 14S 14 . 10S 10 . .")
P("Harmonic Whistle", ["lead", "harmonic"], "Additive, dark tilt, stretched partials.",
  {"osc.level": 0, "oscb.engine": "harmonic", "oscb.level": .8, "oscb.morph": .2, "oscb.shape": .15,
   "oscb.tune": 24, "filter.cutoff": 3000, "filter.res": 0, "filter.env": 0, "amp.attack": .05,
   "amp.release": .3, "send.level": .3, "seq.tempo": 100}, "0S 2 3 . 7 . 5 . 3S 2 0 . . . . .")

# ---------------------------------------------------------------- pads (poly: play the keys)
PAD = {"voice.mode": "poly", "amp.attack": .8, "amp.decay": 1, "amp.sustain": .8, "amp.release": 1.5,
       "filter.env": 0, "filter.res": 4, "amp.drive": .1, "send.type": "reverb", "send.level": .35,
       "send.a": .85, "send.b": .7, "seq.tempo": 80, "amp.volume": .55}
P("Glass Pad", ["pad", "poly", "wavetable", "reverb"], "Acid table, slow morph by LFO 3.",
  {**PAD, "osc.level": .2, "oscb.engine": "wavetable", "oscb.table": "acid", "oscb.level": .7,
   "filter.cutoff": 2400, **route(1, "lfo3", "morph", .8), "mod3.rate": .1}, HOLD)
P("Grain Cloud", ["pad", "poly", "granular", "reverb"], "Granular on the built-in vowel source.",
  {**PAD, "osc.level": 0, "oscb.engine": "granular", "oscb.level": .9, "oscb.morph": .4, "oscb.shape": .6,
   "filter.cutoff": 2600, **route(1, "lfo3", "morph", .5), "mod3.rate": .07}, HOLD)
P("Vowel Choir", ["pad", "poly", "wavetable", "chorus"], "Vowel table through a chorus.",
  {**PAD, "osc.level": 0, "oscb.engine": "wavetable", "oscb.table": "vowel", "oscb.level": .8, "oscb.morph": .3,
   "filter.cutoff": 2000, "ins1.type": "chorus", "ins1.a": .25, "ins1.b": .7, **route(1, "lfo3", "morph", .6),
   "mod3.rate": .15}, HOLD)
P("Stretched Strings", ["pad", "poly", "harmonic"], "Additive with stretched partials, a slow swell.",
  {**PAD, "osc.level": .25, "oscb.engine": "harmonic", "oscb.level": .7, "oscb.morph": .55, "oscb.shape": .3,
   "filter.cutoff": 1800, "ins1.type": "chorus", "ins1.a": .2, "ins1.b": .5}, HOLD)
P("Warm Room", ["pad", "poly", "reverb"], "Two saws' worth of plain warmth in a room.",
  {**PAD, "filter.model": "ladder", "filter.cutoff": 700, "filter.res": 6, "mod.rate": .2, "mod.depth": .15,
   "mod.dest": "cutoff"}, HOLD)
P("Ice Field", ["pad", "poly", "notch", "lfo"], "Notch swept slowly through a bright pad.",
  {**PAD, "filter.model": "notch", "filter.cutoff": 900, "filter.res": 8, "mod.rate": .09, "mod.depth": .7,
   "mod.shape": "triangle", "oscb.engine": "wavetable", "oscb.table": "sync", "oscb.level": .4, "oscb.morph": .2}, HOLD)
P("Pressure Pad", ["pad", "poly", "mpe"], "MPE: pressure opens each note, slide moves the table.",
  {**PAD, "mpe.mode": "mpe", "mpe.pressure": .9, "mpe.timbre": .8, "osc.level": .3, "oscb.engine": "wavetable",
   "oscb.table": "vowel", "oscb.level": .7, "filter.cutoff": 400, "filter.res": 8}, HOLD)
P("Dark Matter", ["pad", "poly", "dark", "comb"], "Filter 2 comb in parallel: a ringing undertone.",
  {**PAD, "filter.cutoff": 500, "filter2.type": "comb", "filter2.cutoff": 110, "filter2.res": 18,
   "filter2.routing": "parallel", "amp.volume": .55}, HOLD)

# ---------------------------------------------------------------- keys and plucks
PLUCK = {"voice.mode": "poly", "amp.decay": .6, "amp.sustain": 0, "amp.release": .4, "filter.env": .4,
         "filter.decay": .3, "filter.res": 4, "amp.drive": .1}
P("Marimba", ["keys", "modal", "poly", "pluck"], "Modal bars, struck harder on accents.",
  {**PLUCK, "osc.level": 0, "oscb.engine": "modal", "oscb.level": .9, "oscb.morph": .5, "oscb.shape": .35,
   "filter.cutoff": 3000, "filter.env": 0, "seq.tempo": 110}, "12A . 15 . 19 . 15 . 12A . 17 . 22 . 19 .")
P("Steel Drum", ["keys", "modal", "poly"], "Modal membrane, a long ring.",
  {**PLUCK, "osc.level": 0, "oscb.engine": "modal", "oscb.level": .9, "oscb.morph": .9, "oscb.shape": .6,
   "filter.cutoff": 3000, "filter.env": 0, "amp.decay": 1.2, "send.level": .2, "seq.tempo": 116},
  "12A . 12 19 . 17 . 15 . 12A . 19 . 15 17 .")
P("Bell Bar", ["keys", "modal", "reverb"], "String-to-bar material, long decay, a room.",
  {**PLUCK, "osc.level": 0, "oscb.engine": "modal", "oscb.level": .85, "oscb.morph": .65, "oscb.shape": .8,
   "oscb.tune": 12, "filter.cutoff": 3000, "filter.env": 0, "amp.decay": 2, "send.level": .3, "send.a": .7,
   "seq.tempo": 90}, "12A . . . 19 . . . 17 . . . 24 . . .")
P("Comb Pluck", ["pluck", "comb", "poly"], "Karplus-ish: a comb rings after a short burst.",
  {**PLUCK, "filter.model": "comb", "filter.cutoff": 220, "filter.res": 22, "amp.decay": .5, "amp.volume": .55,
   "seq.tempo": 120}, "0A . 7 . 12 . 7 . 3A . 10 . 15 . 10 .")
P("Harmonic Keys", ["keys", "harmonic", "poly"], "Additive keys: bright on the attack via the env.",
  {**PLUCK, "osc.level": .3, "oscb.engine": "harmonic", "oscb.level": .7, "oscb.morph": .3, "menv.amount": .6,
   "menv.decay": .4, "menv.dest": "morph", "filter.cutoff": 2000, "seq.tempo": 100},
  "12 . 15 . 19 . 12 . 14 . 17 . 21 . 19 .")
P("Ratchet Pluck", ["pluck", "seq", "ratchet"], "Ratchets on the off-beats.",
  {**PLUCK, "voice.mode": "mono", "filter.cutoff": 700, "filter.res": 12, "filter.decay": .12, "seq.tempo": 124,
   "send.type": "delay", "send.level": .2}, "0A . 12x3 . 7 . 12x2 . 3A . 15x4 . 10 . 12x2 .")
P("Clavinet Funk", ["keys", "bp", "swing"], "Bandpass pluck with swing.",
  {"filter.model": "bp", "filter.cutoff": 1100, "filter.env": .5, "filter.decay": .15,
   "amp.decay": .35, "amp.sustain": 0, "amp.release": .05, "amp.volume": .9, "filter.res": 12, "seq.swing": .22, "amp.drive": .4, "seq.tempo": 104},
  "12A . 12 15 . 12 . 17 12A . 15 . 10 . 12 .")

# ---------------------------------------------------------------- textures and fx
P("Granular Wind", ["fx", "granular", "lfo"], "Grains with a random LFO on position.",
  {"osc.level": 0, "oscb.engine": "granular", "oscb.level": .9, "oscb.shape": .9, "filter.model": "bp",
   "filter.cutoff": 1200, "filter.res": 8, "filter.env": 0, "mod.rate": 4, "mod.depth": .6, "mod.shape": "random",
   "mod.dest": "morph", "amp.attack": .6, "amp.release": 2, "send.level": .4, "send.a": .9, "send.b": .8,
   "seq.tempo": 70}, HOLD)
P("Drone", ["fx", "dark", "wavetable"], "One long note, three LFOs moving it.",
  {"osc.tune": -12, "osc.level": .5, "oscb.engine": "wavetable", "oscb.table": "fold", "oscb.level": .5,
   "filter.model": "ladder", "filter.cutoff": 300, "filter.res": 14, "filter.env": 0, "mod.rate": .07,
   "mod.depth": .4, "mod2.rate": .13, "mod2.depth": .3, "mod2.dest": "morph", **route(1, "lfo3", "res", .3),
   "mod3.rate": .05, "amp.attack": 1.5, "amp.release": 3, "send.level": .3, "seq.tempo": 60}, HOLD)
P("Space Echo", ["fx", "delay", "seq"], "High feedback, the tone darkening every repeat.",
  {"filter.cutoff": 800, "filter.res": 15, "filter.env": .5, "filter.decay": .2, "send.type": "delay",
   "send.level": .6, "send.a": .7, "send.b": .8, "send.tone": .3, "seq.tempo": 96},
  "0A . . . . . . . 7 . . . . . . .")
P("Ring Out", ["fx", "modal", "reverb"], "Modal strikes in a huge room.",
  {"osc.level": 0, "oscb.engine": "modal", "oscb.level": .9, "oscb.morph": .8, "oscb.shape": 1,
   "filter.cutoff": 3000, "filter.env": 0, "filter.res": 0, "amp.sustain": 0, "amp.decay": 2,
   "send.level": .55, "send.a": 1, "send.b": .9, "seq.tempo": 72}, "0A . . . . . . . . . . . 7 . . .")
P("Bitstorm", ["fx", "crush", "lfo"], "Crusher rate swept by a square LFO on the cutoff.",
  {"filter.cutoff": 1200, "filter.res": 14, "filter.env": .5, "mod.rate": 8, "mod.depth": .5,
   "mod.shape": "square", "ins1.type": "crush", "ins1.a": .7, "ins1.b": .6, "amp.volume": .5, "seq.tempo": 150},
  "0x4 . 0 . 12x2 . 0 . 0x3 . 15 . 12x4 . 0 .")

# ---------------------------------------------------------------- sequences
P("Chance Walk", ["seq", "chance", "reverb"], "Every step can fall out: a walk that changes.",
  {"filter.cutoff": 600, "filter.res": 14, "filter.env": .5, "filter.decay": .25, "send.level": .2,
   "seq.tempo": 118}, "0?80 3?60 5?60 7?80 10?60 12?80 10?50 7?60 5?80 3?60 0?60 -2?50 0?90 3?50 7?60 5?50")
P("Ratchet Run", ["seq", "ratchet", "acid"], "Rolls into the downbeats.",
  {"filter.cutoff": 480, "filter.res": 18, "filter.env": .6, "filter.decay": .2, "seq.tempo": 130},
  "0A . 0 . 0 . 0 12x4 0A . 0 . 3 . 5 7x3")
P("Swing Funk", ["seq", "swing", "bass"], "Heavy swing on a ladder bass.",
  {"filter.model": "ladder", "filter.cutoff": 320, "filter.res": 12, "filter.env": .55, "filter.decay": .18,
   "seq.swing": .3, "amp.drive": .45, "seq.tempo": 100}, "0A . 0 12 . 0 10 . 0A . 7 . 5S 7 3 .")
P("Step Talk", ["seq", "formant", "step"], "The step value moves a formant filter: a vowel per step.",
  {"filter.cutoff": 1200, "filter.res": 6, "filter.env": .3, "filter2.type": "formant", "filter2.cutoff": 500,
   "filter2.res": 12, **route(1, "step", "cutoff2", 1), "amp.drive": .4, "seq.tempo": 116},
  "0Am.1 0m.4 12m.8 0m.2 3m.6 . 15Am1 10m.3 12m.7 7m.1 . 0Am.5 5m.9 3m.2 12m.6 10m.4")
P("Arp Rise", ["seq", "arp", "poly"], "Hold a chord: the arp climbs three octaves.",
  {"arp.mode": "up", "arp.rate": "1/16", "arp.octaves": 3, "arp.gate": .4, "filter.cutoff": 900,
   "filter.res": 12, "filter.env": .4, "filter.decay": .15, "send.type": "delay", "send.level": .25,
   "seq.tempo": 124}, ". . . . . . . . . . . . . . . .")
P("Macro Morph", ["seq", "macro", "wavetable"], "Macro 1 opens the filter and moves the table together.",
  {"osc.level": .4, "oscb.engine": "wavetable", "oscb.table": "acid", "oscb.level": .6, "filter.cutoff": 300,
   "filter.res": 16, "filter.env": .5, "macro.1": .3, **route(1, "macro1", "cutoff", .7),
   **route(2, "macro1", "morph", 1), "seq.tempo": 126}, ACID1)
P("Init", ["init"], "Every knob at its default.", {}, "0 . . . 0 . . . 0 . . . 0 . . .")


def main():
    params = {p["id"]: p for p in json.load(open(os.path.join(OUT, "..", "js", "params.json")))["params"]}
    for f in os.listdir(OUT):
        if f.endswith(".json"):
            os.remove(os.path.join(OUT, f))
    index, seen = [], set()
    for pr in PRESETS:
        for k, v in pr["params"].items():  # every value must be a real parameter value
            p = params[k]
            if "choices" in p: assert v in p["choices"], (pr["name"], k, v)
            else: assert p["min"] <= v <= p["max"], (pr["name"], k, v)
        file = re.sub(r"[^a-z0-9]+", "-", pr["name"].lower()).strip("-") + ".json"
        assert file not in seen, file
        seen.add(file)
        doc = {"format": "acid-engineer-preset", "version": 1, "name": pr["name"], "tags": pr["tags"],
               "about": pr["about"], "params": pr["params"], "pattern": pr["pattern"]}
        with open(os.path.join(OUT, file), "w") as fh:
            json.dump(doc, fh, indent=1)
            fh.write("\n")
        index.append({"file": file, "name": pr["name"], "tags": pr["tags"], "about": pr["about"]})
    with open(os.path.join(OUT, "index.json"), "w") as fh:
        json.dump(index, fh, indent=1)
        fh.write("\n")
    print(f"{len(index)} presets written")


if __name__ == "__main__":
    main()
