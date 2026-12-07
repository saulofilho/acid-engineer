# ACID ENGINEER: plan

A study synthesizer in two formats. **Name: ACID ENGINEER** (no synth with this
name was found on 2026-12-02). **Visual identity (v0.4, chosen): "Fest patchwork"**:
a psychedelic festival poster that plays. A patchwork of pattern tiles where every
pattern is a signal (saw = zigzag, square = castle line, sine = waves, resonance =
rings, speaker = hypnotic disc, noise = confetti), flat loud colour in thick ink
lines, Archivo 900 condensed in stacked boxes, and at the centre our own cartoon
synth (pink cabinet, patch cables, keyboard) whose screen shows the lime face;
the face's mouth is the real lowpass curve. The playable proposal is
`docs/proposal-fest/index.html`; the earlier direction (acid chrome, v0.3) stays
in `docs/moodboard/index.html`. The starting DSP lives in `../sintese-cpp`.

A Pigments-style synth (several engines, two filters, visual modulation,
sequencer and effects) with its own look, which runs:

- **as a plugin** (VST3/AU + standalone) inside Ableton;
- **in the browser** (WebAssembly + Web Audio), published on GitHub Pages.

The goal is to learn. Every phase ends with something playable, tested and
explained in a study README. **The whole project is in English:** code, comments,
docs, UI and site.

## Order: site first, logic later

The site and the interface come first, because they are cheap to build, visible
right away, and they fix the shape of everything else. The UI is written once,
in plain HTML/JS, against a small **engine interface** (the bridge below). At
first a stand-in engine made of Web Audio nodes sits behind that interface. Later
the C++ core, compiled to WASM, replaces the stand-in without touching the UI,
and the same UI is loaded into the JUCE plugin's WebView.

## Architecture: one core, two shells

```
            ┌──────────────── C++ core (no dependencies) ───────────────────┐
            │  dsp/      engines, filters, modulation, effects (started)    │
            │  engine/   voices, parameters, matrix, presets (JSON), MIDI   │
            └──────────────┬──────────────────────────────┬─────────────────┘
                           │                              │
              PLUGIN shell (JUCE 8)              WEB shell (Emscripten)
              AudioProcessor ↔ engine          AudioWorklet ↔ engine.wasm
              host MIDI and tempo              Web MIDI + on-screen keys
              files: FileChooser               files: drag and drop
                           │                              │
                           └──── ONE UI in HTML/JS ───────┘
                     (in the plugin through JUCE 8's WebView; on the web, the page itself)
```

### Decisions that let both formats share one project

1. **The core knows neither JUCE nor the browser.** It takes audio blocks, MIDI
   events and parameter changes, and returns audio and data for the UI. The same
   code compiles natively and to WASM.
2. **Parameters are defined once** (a table with id, range, default, unit and
   curve). It starts as a JSON file used by the site; later the C++ table is
   generated from it (or checked against it). JUCE's automatable parameters, the
   preset format and the web UI all come from that table.
3. **One UI, in HTML/Canvas/WebGL.** In the plugin it runs inside JUCE 8's
   WebView. On the web it is the page itself. There are never two UIs to maintain.
4. **One bridge with the same protocol on both sides:**
   - UI to engine: `setParam(id, value)`, `noteOn/Off`, `loadWavetable(bytes)`;
   - engine to UI, at ~60 Hz: modulation values, scope, spectrum, sequencer step.
   In the plugin this goes through the WebView's native functions. On the web it
   goes through the AudioWorklet's `MessagePort` (or straight to the stand-in
   engine in phase 0).
5. **Presets are identical JSON,** so a patch made in the browser opens in the plugin and back.
6. **Equivalence tests:** the same MIDI is rendered natively and in WASM, and the
   two outputs are compared with a tolerance. Bit-identical output is not
   guaranteed, but audible differences must be zero.

### What differs between the formats

| Topic | Plugin | Web |
|---|---|---|
| Tempo / sync | Host tempo and position | Internal clock or MIDI clock via Web MIDI |
| CPU | Native SIMD, 16+ voices | WASM SIMD, target of 8 voices, adjustable quality |
| Files | Disk, paths saved in the preset | Drag and drop; data embedded in the preset |
| Latency | Host buffer | AudioWorklet's 128-sample buffer + `latencyHint` |
| Audio data in the UI | JUCE message thread | `postMessage` (no SharedArrayBuffer, because GitHub Pages does not send the COOP/COEP headers) |
| Distribution | `.vst3` / `.component` / app | GitHub Pages |

## Phases

| # | Phase | Delivers | You learn |
|---|---|---|---|
| 0 | **Site and UI shell** (built 2026-12-03) | GitHub Pages site in the Fest identity: a landing page and a `/play/` page with the full synth layout (every module, knobs, sequencer, face screen) in plain HTML/JS, no build step. The parameter table as JSON. A stand-in engine in Web Audio nodes behind the engine interface, so the page plays (saw/square, lowpass, envelope, drive, 16-step sequencer). JSON presets save and load. Works with mouse, keyboard and touch | UI architecture, parameter tables, Web Audio basics, accessible custom controls |
| 1a | **Core in the browser** (built 2026-12-03) | C++ core (`core/`) with the phase 0 voice and sequencer; C++ parameter table generated from `params.json`; standalone WASM (21 KB, no imports) in an AudioWorklet behind the same engine interface; native tests and a WASM-vs-native equivalence test; `make` builds and tests everything | Emscripten, AudioWorklet, standalone WASM, telemetry from the audio thread |
| 1b | **Plugin shell** (built 2026-12-03) | CMake + JUCE 8.0.17: VST3 / AU / standalone that opens the same `/play/` UI in its WebView (`docs/js/engine-plugin.js` talks to the processor through JUCE events); phase 0–1 parameters exposed to the host, pattern and preset name saved with the host state; MIDI in. `make plugin` builds it. pluginval 1.0.4 passes at strictness 10 (VST3 and AU) and `auval` passes (2026-12-03). Still to check: loading in Ableton | Plugin lifecycle, audio threads, WebView bridge |
| 2 | **Voice and bridge** (built 2026-12-04) | VA + ladder + ADSR, 16 voices, stealing with fades, smoothing; all of phase 0's controls now drive the core. Built: 16 voices (the sequencer keeps voice 0, mono; keys share it in mono mode or get voices 1–15 in poly mode, oldest stolen with a 2 ms fade, released voices first); per-voice filter envelope, 2-pole RBJ or 4-pole ZDF ladder with a soft-clipped feedback (`filter.model`), tanh drive and ADSR amp (`amp.attack/decay/sustain/release`, defaults keep the phase 1 sound); cutoff, res and drive smoothed at control rate, volume per sample. 21 native checks, WASM matches native (SNR 100 dB); plugin exposes the new parameters; pluginval (strictness 10, VST3 and AU) and `auval` pass | Voice management, smoothing, UI ↔ audio bridge |
| 3 | **Engines** (built 2026-12-04) | Two slots + utility: wavetable (loading `.wav` with FFT mipmaps), sample, harmonic, granular, modal. **3a built:** Osc B on every voice (`oscb.engine`), mixed with Osc A before the filter: wavetable (4 built-in tables × 8 frames, 10 FFT mipmap levels, Morph scans, Shape folds), harmonic (48 partials, Bright tilt, Stretch inharmonicity), granular (35 grains/s on a 2 s vowel source made at start-up; Position, Grain), modal (16 resonators, string → bar → membrane, Decay; struck per note, harder on accents); Tune ±24 st; engine switches fade in. 30 native checks, WASM matches native for every engine. **3b built:** a loaded sound (`Sound`, mono 44.1 kHz, ≤ 6 s) built off the audio thread by `buildSound()`: DC removed, peak 0.9, pitch by YIN (40 Hz–1 kHz, else root C3), eight cycles cut for the `file` table (2048-sample frames for wavetable files, the whole file when ≤ 4096 samples, else one period at upward zero crossings), FFT mipmaps; `oscb.source` (voice / file) for granular and the new sample engine (Start, Loop from 2 s to 10 ms with a crossfade). The page decodes files with `decodeAudioData`; presets and the plugin's state carry the sound as base64 16-bit PCM. Plugin: the message thread builds each Sound, the audio thread takes it through an atomic pointer, old ones are freed on the message thread. Tour ch.3 + sample, loop, your sound; `/how/` 14. 52 native checks pass; WASM matches native for every engine and for a loaded file. Not yet: more than one sound per patch, files longer than 6 s, picking the root by hand | Each synthesis technique; loading files off the audio thread |
| 4 | **Filters** (built 2026-12-04) | Two filters in series/parallel/morph; ladder, SVF, comb, formant and more; oversampling for the non-linear ones. **Built:** `core/filters.h/.cpp`, every voice runs Filter 1 and Filter 2 then the tanh drive. Eight types for each (`filter.model`, `filter2.type` with off): 2-pole RBJ, ZDF ladder, TPT state-variable lp / hp / bp / notch (Q = 0.707 × 10^(res/20); bp and notch unity at the centre), feedback comb (delay one period of the cutoff, fb = 0.985 × res/24, gain √(1−fb²), 4096-sample line), formant (three SVF bandpasses on the formants of a e i o u, the cutoff picks the vowel). Filter 2: Cutoff, Res, Env mod (same envelope as Filter 1), Routing series / parallel / morph (Morph knob); off leaves Filter 1 alone. `filter.oversample` 1x / 2x / 4x runs filters and drive between 31-tap Kaiser halfband stages (aliasing of a driven note −24.8 → −41.8 dB); changing it resets the filters. 16 voices at 4x take about 22% of one core in WASM. Engine reset by placement new (the comb lines made it too big for the stack). Tour ch.4 "Two filters" (10 steps), `/how/` 15–17. Native checks pass; WASM matches native (SNR 104 dB); plugin exposes the new parameters, `auval` passes. Not yet: per-filter drive, keytracking, pluginval re-run | ZDF/TPT, saturation, oversampling |
| 5 | **Modulation** (built 2026-12-07) | Three envelopes, three LFOs, drawable functions, random, combinators, four macros; drag and drop; animated rings on knobs. **5a built:** two global, free-running LFOs in the core (`mod.*`, `mod2.*`: rate 0.05–20 Hz, depth, shape sine / triangle / saw / square / random, one destination each: cutoff and Filter 2 cutoff ±3 octaves, res ±12 dB, Osc B morph ±0.5, pitch ±12 st, amp down to silence), stepped at control rate (16 samples); the smoothed knob values stay apart from the modulated ones; the amp gain glides per sample so a square never clicks; the LFO maths uses only + and × (parabolic sine, polynomial 2^x) so native and WASM agree. 5 native checks; WASM case at 85 dB (a pitch LFO adds fused-multiply-add rounding into the phase). Plugin exposes them, `auval` passes. **5b built:** a mod envelope on every voice (`menv.attack/decay/amount/dest`: linear attack, then exp(−3t/decay), amount −1..1 over the LFOs' ranges; on amp a positive amount opens from 1−amount, a negative one dips and swells back, glided ~4 ms); Osc B gets a per-voice copy of its settings so the envelope can move morph. Telemetry `mod` (LFO 1, LFO 2, the last voice's envelope) in WASM (`ae_mod`), worklet and plugin; `/play/` draws a pink ring outside each modulated knob (cutoff, res, Filter 2 cutoff, Osc B morph, tune, volume). Tour ch.5 "Modulation" (8 steps), `/how/` 18 (LFOs) and 19 (mod envelope, per voice vs global). 3 more native checks; the WASM lfo case includes the envelope. **5c built:** LFO 3 (`mod3.rate/shape`, routes only), four macros (`macro.1–4`, a Macros module, host-automatable), an eight-route matrix (`mx.N.src/dest/amount`; sources off, LFO 1–3, env, macro 1–4; the same six destinations). LFOs count −1..1, macros 0..1; env routes join the envelope's own in `Shared::envTo` so they act per voice (a matrix env route is bit-identical to the own route). `/play/`: source chips in Mod, drag onto a knob with a pink dot, or press chip then knob (keyboard: Enter, Escape cancels); a route list with amount sliders and remove; rings include every route. Tour ch.5 + routes, macros (10 steps); `/how/` 20. 4 more native checks, WASM `matrix` case 96 dB. Not done: drawable functions, combinators, more destinations (any knob), the 3D view of modulation | Control rate vs audio rate, per-voice vs global modulation, telemetry to the UI |
| 6 | **Sequencer** (built 2026-12-07) | Generative sequencer (probability, ratchet, per-step modulation) and arpeggiator **Built:** `seq.swing` (even steps × (1+swing), odd × (1−swing)); every step has a chance (0–100 %, a fixed-seed LCG from Play, so it repeats from the start), a ratchet (1–4 equal hits, 60 % gate, no slide out) and a mod value 0..1 (matrix source `step`); `ae_set_step_x` carries them, presets and the plugin state store `p`, `r`, `m`. Arpeggiator (`arp.mode` off / up / down / updown / random / played, `arp.rate` 1/8–1/32, `arp.octaves` 1–3, `arp.gate`) on voice 1 at the sequencer's tempo; switching it off releases its note. `/play/`: a step editor under the grid (select a note), dashed notes for chance, ×n for ratchets, a pink bar for the mod value. Tour ch.6 (6 steps), `/how/` 21. 6 native checks, WASM `seq` case 99.6 dB. Not yet: host sync in the plugin (it uses its own clock), per-step modulation of anything but the matrix | Host sync / own clock, MIDI events |
| 7 | **Effects** (built 2026-12-07) | Two inserts + one send; reverb (FDN), delay, chorus, distortion, EQ, compressor. **Built:** `core/fx.h/.cpp`; the engine's output is stereo (`process(L, R, n)`, WASM `ae_buffer_r`, the plugin's two channels). Two inserts in series (`ins1/2.type` off / drive / chorus / eq / comp / crush, A and B named per type, Mix) then a send (`send.type` reverb / delay, Send level, A, B, Tone): drive = tanh 1–40× then a tone lowpass; chorus = two 12 ms lines swept ±0.5–6 ms, left and right a quarter cycle apart; EQ = RBJ shelves at 120 Hz and 6 kHz ±12 dB; comp = peak detector 5/120 ms, threshold 0 to −40 dB, ratio 1–20, half makeup; crush = 16 to 3 bits, rate ÷1–32. Reverb = 8-line FDN (31–67 ms × Size, fast Walsh-Hadamard, damping in the loop, RT60 0.3–12 s); delay = ping-pong at 1/16 … 1/2 of the tempo, feedback ≤ 0.95 through a lowpass, the time glides. All off and Send 0 by default: the dry sound is bit-identical. Tour ch.7 (6 steps), `/how/` 22. 8 native checks, WASM matches native on both channels (fx, reverb ≈ 98–100 dB). Not yet: oversampled drive, a second send, modulating effect knobs from the matrix | Reverb, modulated delays, dynamics |
| 8 | **Visuals** (built 2026-12-07) | 3D wavetable view (WebGL), scope and spectrum from the core, colours per modulation source, resizable window. **Built:** `wtFrame()` / `Engine::tableFrame()` hand the UI a table's frames at full bandwidth (WASM `ae_table_frame`, the worklet's `table` message, the plugin's `table` event; the file table reads the loaded Sound). `/play/` draws them under Osc B as a stack of eight frames in 2D canvas (an oblique projection, no WebGL needed for 8 × 128 points), the frame being heard in pink and moving with Morph and its modulation. The screen switches between scope and a spectrum (1024-point radix-2 FFT of the engine's last block, Hann window, log axis 30 Hz–16 kHz, 90 dB). Sources have colours (LFO 1 pink, LFO 2 sky, LFO 3 green, env orange, macros yellow, step violet) on their chips, and every knob ring takes the colour of the source moving it most. The plugin window resizes and stores its size in the state (1100 × 820 by default). Tour ch.8 (4 steps), `/how/` 23 (FFT, leakage, windows, block size). 1 native check. Not yet: WebGL, a spectrum computed in the core, colours on the Osc B frames per source | WebGL, a reactive UI that never blocks audio |
| 9 | **Presets and release** (built 2026-12-07) | Preset browser with tags, ~50 presets, MPE, CPU profile; the site's `/play/` runs the full WASM synth. **Built:** 52 factory presets written by `tools/make_presets.py` (acid, bass, lead, pad, keys, pluck, fx, seq; each with tags and a line about it; every value checked against `params.json`) and rendered through the WASM core by `tools/check_presets.mjs` (`make presets`: finite, audible, below 0 dBFS; pads and arps as a held chord). `/play/`: a browser under the transport (search in names, tags and descriptions; tag filters that must all match; favourites in localStorage; clicking loads and keeps it open; ◀ ▶ step through the filtered list); the plugin bundles every preset. MPE: `Engine::noteExpression(note, kind, value)` keeps a bend, pressure and timbre per voice (pitch × 2^(st/12), cutoff × 2^(3 · amount · pressure), Osc B morph ± amount); all zero is bit-identical. An Expression module (`mpe.mode` normal / mpe, `mpe.bend` 1–48 st, `mpe.pressure`, `mpe.timbre`); the plugin turns pitch wheel, channel pressure, poly aftertouch and CC 74 into it (normal: any channel acts on every note, ±2 st; mpe: channel 1 is the master, ±2 st on every note, channels 2–16 act on their own notes), and the site does the same through Web MIDI (Connect MIDI). CPU: the worklet and the plugin time each block (render time / audio time, shown in the footer); `make profile` measures 13 kinds of patch natively (sequencer 0.6%, 16 voices 1–5%, 16 voices with the ladder at 4x 15%, the worst patch 17%). Tour ch.9 (5 steps), `/how/` 24 (MPE). 1 native check. Not yet: MPE checked with a real controller, user preset folders, pluginval re-run, a signed and notarized build | Serialization, optimization, publishing |

### Learning layer (grows with the phases)

Two parts of the site and the plugin teach as well as play. Both use the same UI and the real engine, and each phase adds its chapters as its modules land.

- **Guided tour** of `/play/`: short steps that point at one control at a time (a highlight and a callout), ask the player to do something ("turn Cutoff down", "switch step 5 to Accent") and wait until they have, so the ear learns what each knob does. Skippable, resumable, works with keyboard and touch, and opens in the plugin too. First chapters cover phase 0–1 (oscillator, filter, envelope, accent and slide, sequencer); later phases add theirs.
- **How it works**: a page about how a subtractive synth works, from sound wave to speaker: oscillator and harmonics, filter and resonance, envelopes, VCA and drive, then accent and slide, sequencer, and later wavetables, modulation and effects. Every section has a small live demo (scope, spectrum, the face's mouth as the filter curve) driven by the same engine, plus a "try it in /play/" link that starts the matching tour step.

Plan: the first tour chapters and the How it works page after phase 1b (they need only what already exists); each later phase adds a tour chapter and a How it works section as part of its "done".

Status (2026-12-07): **chapters 1–9 built.** Chapter 9, "Presets and expression": the browser, tags, stepping through, MPE mode; `/how/` 24 draws three notes bending alone (MPE) or together (one wheel). Chapter 8, "Seeing the sound": the wavetable stack, the spectrum, source colours; `/how/` 23 computes the FFT of a saw with and without a window at three block sizes. Chapter 7, "Effects": drive insert, chorus, compressor, reverb send, ping-pong delay; `/how/` 22 draws the FDN's arrivals and the RT60 slope. Chapter 6, "A living sequencer": swing, chance, ratchets, step mod, the arp; `/how/` 21 draws two bars with swing, chance (the core's own rolls) and ratchets. Chapter 5, "Modulation" (with phase 5): LFO depth, rate, shape, vibrato, tremolo, the mod envelope and its negative amount, routes, macros. `/how/` 18–20 (20: routes and macros, one knob moving two): an LFO moving the cutoff over two seconds per shape, three voices' envelopes from their own starts. Chapter 4, "Two filters" (with phase 4): 10 steps (Filter 2 type and cutoff, SVF bp and notch, comb, formant, parallel, morph, oversampling). `/how/` sections 15–17: one SVF with four outputs (all four responses drawn), comb and formant (the comb's teeth, the vowel the cutoff picks), two filters and oversampling (the combined response and what folds back above Nyquist at 1x vs 4x). Chapter 3, "Five engines" (with phase 3): 16 steps through Osc B (level, solo, wavetable morph and tables, fold, harmonic and stretch, granular position, modal decay and material, sample and loop, loading your own sound, mixing). `/how/` sections 10–13: wavetable (frames and mipmaps), harmonic (partials and their sum), granular (source and grains), modal (modes and ring-out), 14 sample (YIN pitch detection and the cut cycles, playing a loaded sound). Chapter 2, "Shape and voices" (with phase 2): ladder, its resonance, attack, sustain, release, mono/poly, a held chord. `/how/` sections 07–09: ladder (both responses drawn), ADSR (the core's envelope curve), voices (mono vs poly allocation). Chapter 1: The tour's chapter "The acid voice" has 13 steps (play, face, cutoff, resonance, env mod, decay, wave, accent, slide, drive, keys), checks each task on the live state, moves on by itself once a task is done, remembers the step, and runs in the plugin. `/how/` has six sections (oscillator, filter, envelope, amp and drive, accent and slide, sequencer); each demo draws from the core's own formulas and plays through the core, with "Try it in Play" opening the matching tour step. Not in the plugin window: the plugin shows only `/play/`.

From phase 3 on the order is flexible. Phase 5 (modulation) can come right after phase 2.

## Known risks

- **WebView in the plugin:** 60 Hz animation inside the WebView may be heavy. Plan B:
  send less data, or draw the heavy visualizers in native JUCE.
- **Browser CPU:** granular and additive are expensive. Quality parameters
  (grain count, partials, oversampling) are exposed from the start.
- **Stand-in drift:** the phase 0 engine must not grow into a second synth. It
  only covers what the UI needs to be playable; real features go into the core.
- **JUCE licence:** the free licence covers personal use and study. Distributing
  the plugin publicly needs a review of the terms of the chosen version.

## Further reading

- Vadim Zavalishin, *The Art of VA Filter Design* (free): filters.
- Will Pirkle, *Designing Software Synthesizer Plug-Ins in C++*: architecture.
- JUCE 8 documentation (WebView UI) and the Web Audio API (AudioWorklet).
