# ACID ENGINEER

A study synthesizer, built to understand how modern multi-engine synths work.
It will run in two formats from one C++ core:

- **Plugin:** VST3 / AU / standalone (JUCE), for use in a DAW.
- **Web:** the same core compiled to WebAssembly, running in an AudioWorklet in the browser.

![The ACID ENGINEER site: a patchwork of neon patterns around a drawn synth with a smiling face](.github/images/screenshot.webp)

Identity (v0.4, "Fest patchwork"): a psychedelic festival poster that plays. A patchwork of pattern tiles where every pattern is a signal (saw, square, sine, resonance, noise), flat loud colour in thick ink lines, a stacked-box wordmark in Archivo 900, and at the centre our own cartoon synth whose screen shows a lime face; the face's mouth is the real lowpass filter curve.

## Status

**Phase 9, presets and release: every phase of the plan is built.** The site and the full interface are built (phase 0), `/play/`
sounds through the C++ core compiled to WebAssembly (phase 1a), and the same core now runs as a
JUCE plugin (VST3, AU and standalone) whose window is the same `/play/` page in a WebView (phase 1b).
Phase 2 gives the core 16 voices (mono or poly), an ADSR amplifier and a second filter, a 4-pole
ladder, with smoothed knobs. Phase 3a adds Osc B to every voice with four engines: wavetable (built-in
tables with FFT mipmaps), harmonic (additive), granular (on a source the core makes) and modal (struck
resonators). Phase 3b adds a sample engine and loading your own sound file (WAV, AIFF, FLAC, MP3, OGG;
mono, 44.1 kHz, up to 6 s): the core finds its pitch (YIN) and cuts eight single cycles from it for a
"file" wavetable, granular and sample can read it as their source, and presets (and the plugin's
state) carry it as 16-bit PCM. Phase 4 gives every voice two filters (Filter 1 and Filter 2) with eight
types each: 2-pole, ladder, a state-variable filter's four outputs (lp, hp, bp, notch), comb and formant
(vowels a e i o u); Filter 2 runs in series, parallel or morph with its own cutoff, res and envelope
amount, and the filters plus drive can run at 2x or 4x oversampling through halfband FIR stages. Phase 5a adds two LFOs (sine, triangle, saw, square,
random; 0.05–20 Hz) that each modulate one of cutoff, res, Filter 2's cutoff, Osc B's morph, pitch or
amp. Phase 5b adds a per-voice mod envelope (attack, decay, amount −1..1, one destination) and pink
rings on the knobs that show where modulation has taken them. Phase 5c adds a third LFO, four macros
(host-automatable) and an eight-route matrix: drag a source (LFO 1–3, Env, Macro 1–4) onto a knob,
or press the source and then the knob, and set each route's amount. Phase 6 adds swing, a chance
and a ratchet (1–4 hits) on every step, a per-step mod value that the matrix can route, and an
arpeggiator (up, down, up-down, random, as played; 1/8 to 1/32; 1–3 octaves). Phase 7 makes the
output stereo and adds two inserts (drive, chorus, EQ, compressor, crush) and a send (an 8-line FDN
reverb or a tempo-synced ping-pong delay). Phase 8 draws what the core holds: Osc B's wavetable as
a stack of its eight frames with the one you hear in pink, a spectrum (1024-point FFT, Hann window) next
to the scope, a colour per modulation source on the chips and the knob rings, and a plugin window
that resizes and keeps its size. Phase 9 adds 52 factory presets with tags in a browser (search,
tag filters, favourites, ◀ ▶ to step through), MPE (per-note bend, pressure and slide, in the plugin
and through Web MIDI on the site), and a CPU readout and profile (`make profile`: the heaviest patch,
16 voices of granular through a 4x ladder and the effects, takes about 17% of one core natively). The site has a Style picker (11 looks, each with its own face).
The phase 0 Web Audio stand-in is still there: open `/play/?engine=standin`. The learning layer
grows with the phases: a guided tour inside `/play/` (also in the plugin) with a chapter per phase,
and a How it works page. What is left is listed under "Not yet" in each phase of [PLAN.md](PLAN.md).

- [`core/`](core/): the C++ core (`engine.h/.cpp`, the Osc B engines in `engines.h/.cpp`), its WASM C API (`wasm_api.cpp`) and the
  parameter table generated from `params.json` (`params.gen.h`, by `tools/gen_params.py`).
- [`plugin/`](plugin/): the JUCE processor and the WebView editor; [`CMakeLists.txt`](CMakeLists.txt) fetches JUCE 8.
- [`tests/`](tests/): native tests and the WASM-vs-native equivalence test.
- [`docs/js/worklet.js`](docs/js/worklet.js) and [`docs/js/engine-wasm.js`](docs/js/engine-wasm.js):
  the AudioWorklet and the engine-interface wrapper for the core.

- [`docs/index.html`](docs/index.html): the landing page (key art, what it is).
- [`docs/play/`](docs/play/index.html): the synth. Six modules (Osc A, Filter with the face screen,
  Amp with a scope, and Osc B, Mod, FX marked with the phase that makes them real), a 16-step
  sequencer, an on-screen and computer keyboard, and JSON presets (load, save, drag and drop,
  autosave in the browser). The Guided tour button walks through the acid voice one control at
  a time and waits for each task ([`docs/js/tour.js`](docs/js/tour.js)); `/play/?tour=<step>`
  opens it at a step.
- [`docs/paper/`](docs/paper/index.html): the technical paper, *ACID ENGINEER: One Synthesizer Core,
  Two Shells, and a Filter With a Face* ([PDF](docs/paper/acid-engineer-paper.pdf), 7 pages, SIGGRAPH
  style), updated for all ten phases: the voice, modulation, sequencer and effects, the wavetable and
  spectrum views drawn from the core, the presets checked through WASM, MPE, the two shells, the
  equivalence test (16 renders), CPU cost, and the face measured against the core (it is true within 0.14 dB for every type but the ladder at full scale, which is off by
  11.5 dB). Built with [paper-kit](https://github.com/saulofilho/paper-kit); see "The paper" below.
- [`docs/how/`](docs/how/index.html): How it works. Oscillator, filter, envelope, drive, accent
  and slide, sequencer, ladder, ADSR, voices; each with a live demo drawn from the core's formulas and played by the
  core ([`docs/js/how.js`](docs/js/how.js)), and a link into the matching tour step.
- [`docs/js/params.json`](docs/js/params.json): the single parameter table (id, range, default,
  unit, curve, and the phase in which the core makes each parameter real).
- [`docs/js/engine.js`](docs/js/engine.js): the stand-in engine and the engine interface the UI uses.
- [`docs/js/art.js`](docs/js/art.js): the shared art (signal patterns, face, synth, patchwork).
- [`docs/presets/`](docs/presets/): Squelch, Deep Dub, Screamer, Init.
- [`PLAN.md`](PLAN.md): architecture and phases 0–9 (site and UI first, then the C++ core).
- [`docs/proposal-fest/`](docs/proposal-fest/index.html): the chosen direction, v0.4 (playable key art, pattern library, palette, type, face, spot objects, plugin/poster/mobile/sticker mock-ups).
- [`docs/moodboard/`](docs/moodboard/index.html): the earlier acid-chrome mood board, v0.3, kept for reference.

To build and test the core (needs clang++, Emscripten and Node):

```bash
make
```

This regenerates the parameter header, runs the native tests (writing `out/squelch.wav`), builds
`docs/wasm/acid-engineer.wasm` and checks that the WASM render matches the native one.

```bash
make presets
```

writes the factory presets from `tools/make_presets.py` and renders each one through the WASM core
to check its level, and

```bash
make profile
```

prints how much of one CPU core each kind of patch takes.

To build the plugin (needs CMake and Ninja; the first run downloads JUCE):

```bash
make plugin
```

The VST3, AU and standalone app land in `build-plugin/AcidEngineer_artefacts/Release/`.
To load them in a DAW, copy them to the user plug-in folders (create the folders first: if
`VST3` does not exist, `cp -R` turns the bundle itself into a folder named `VST3`):

```bash
mkdir -p ~/Library/Audio/Plug-Ins/VST3 ~/Library/Audio/Plug-Ins/Components
cp -R "build-plugin/AcidEngineer_artefacts/Release/VST3/ACID ENGINEER.vst3" ~/Library/Audio/Plug-Ins/VST3/
cp -R "build-plugin/AcidEngineer_artefacts/Release/AU/ACID ENGINEER.component" ~/Library/Audio/Plug-Ins/Components/
```
 Both pass [pluginval](https://github.com/Tracktion/pluginval) 1.0.4 at strictness 10 (last run for phase 2; phases 3–4 not re-run yet), and the AU passes `auval -v aumu Acen Aceg`. Debug builds read the UI from `docs/` on disk, so page edits show up on reopen.

## Install it

ACID ENGINEER is an app: install it from the browser menu ("Install", or "Add to Home Screen" on a phone) and it opens in its own window, also without internet. `sw.js` lists the files it keeps; it is generated, and needs a rebuild when a file is added, renamed or removed.

## The paper

The paper's figures and numbers come from the core itself. With [paper-kit](https://github.com/saulofilho/paper-kit)
cloned next to this repository (or `KIT=/path/to/paper-kit`):

```bash
make paper-measure
```

That measures the filter responses, the aliasing and the CPU cost (native and WASM), compares the
face's curves with the core, and saves the test logs in `build/paper/`. Then:

```bash
make paper
```

That draws `docs/paper/fig/*.svg` (every number in `fig/numbers.json`), builds `docs/paper/index.html`
from `paper.src.html` and prints `docs/paper/acid-engineer-paper.pdf`. Figure 1 is a screenshot of
`/play/`, captured by `make paper-shot` while the pages are served on port 8891. CPU numbers depend on
the machine.

To see the pages locally:

```bash
python3 -m http.server 8891 --directory docs
```

Then open <http://localhost:8891/> and <http://localhost:8891/play/>.

To publish on GitHub Pages: Settings → Pages → Deploy from a branch → `main`, folder `/docs`.

## Rules

All artwork is original. The project uses no classic smiley artwork, no Roland/TB-303 names or panels, and nothing from Arturia's look.
