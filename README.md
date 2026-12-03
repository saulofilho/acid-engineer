# ACID ENGINEER

A study synthesizer, built to understand how modern multi-engine synths work.
It will run in two formats from one C++ core:

- **Plugin:** VST3 / AU / standalone (JUCE), for use in a DAW.
- **Web:** the same core compiled to WebAssembly, running in an AudioWorklet in the browser.

Identity (v0.4, "Fest patchwork"): a psychedelic festival poster that plays. A patchwork of pattern tiles where every pattern is a signal (saw, square, sine, resonance, noise), flat loud colour in thick ink lines, a stacked-box wordmark in Archivo 900, and at the centre our own cartoon synth whose screen shows a yellow face; the face's mouth is the real lowpass filter curve.

## Status

**Phase 0, site and UI shell.** The site and the full interface are built; the sound comes
from a small Web Audio stand-in engine until the C++ core replaces it in phase 1.

- [`docs/index.html`](docs/index.html): the landing page (key art, what it is, roadmap).
- [`docs/play/`](docs/play/index.html): the synth. Six modules (Osc A, Filter with the face screen,
  Amp with a scope, and Osc B, Mod, FX marked with the phase that makes them real), a 16-step
  sequencer, an on-screen and computer keyboard, and JSON presets (load, save, drag and drop,
  autosave in the browser).
- [`docs/js/params.json`](docs/js/params.json): the single parameter table (id, range, default,
  unit, curve, and the phase in which the core makes each parameter real).
- [`docs/js/engine.js`](docs/js/engine.js): the stand-in engine and the engine interface the UI uses.
- [`docs/js/art.js`](docs/js/art.js): the shared art (signal patterns, face, synth, patchwork).
- [`docs/presets/`](docs/presets/): Squelch, Deep Dub, Screamer, Init.
- [`PLAN.md`](PLAN.md): architecture and phases 0–9 (site and UI first, then the C++ core).
- [`docs/proposal-fest/`](docs/proposal-fest/index.html): the chosen direction, v0.4 (playable key art, pattern library, palette, type, face, spot objects, plugin/poster/mobile/sticker mock-ups).
- [`docs/moodboard/`](docs/moodboard/index.html): the earlier acid-chrome mood board, v0.3, kept for reference.

To see the pages locally:

```bash
python3 -m http.server 8891 --directory docs
```

Then open <http://localhost:8891/> and <http://localhost:8891/play/>.

To publish on GitHub Pages: Settings → Pages → Deploy from a branch → `main`, folder `/docs`.

## Rules

All artwork is original. The project uses no classic smiley artwork, no Roland/TB-303 names or panels, and nothing from Arturia's look.
