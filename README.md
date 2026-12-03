# ACID ENGINEER

A study synthesizer, built to understand how modern multi-engine synths work.
It will run in two formats from one C++ core:

- **Plugin:** VST3 / AU / standalone (JUCE), for use in a DAW.
- **Web:** the same core compiled to WebAssembly, running in an AudioWorklet in the browser.

Identity (v0.4, "Fest patchwork"): a psychedelic festival poster that plays. A patchwork of pattern tiles where every pattern is a signal (saw, square, sine, resonance, noise), flat loud colour in thick ink lines, a stacked-box wordmark in Archivo 900, and at the centre our own cartoon synth whose screen shows a yellow face; the face's mouth is the real lowpass filter curve.

## Status

Planning. Nothing is built yet.

- [`PLAN.md`](PLAN.md): architecture and phases 0–9 (site and UI first, then the C++ core).
- [`docs/proposal-fest/`](docs/proposal-fest/index.html): the chosen direction, v0.4 (playable key art, pattern library, palette, type, face, spot objects, plugin/poster/mobile/sticker mock-ups).
- [`docs/moodboard/`](docs/moodboard/index.html): the earlier acid-chrome mood board, v0.3, kept for reference.

To see the pages locally:

```bash
python3 -m http.server 8891 --directory docs
```

Then open <http://localhost:8891/proposal-fest/> (or `/moodboard/` for v0.3).

## Rules

All artwork is original. The project uses no classic smiley artwork, no Roland/TB-303 names or panels, and nothing from Arturia's look.
