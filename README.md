# ACID ENGINEER

A study synthesizer, built to understand how modern multi-engine synths work.
It will run in two formats from one C++ core:

- **Plugin:** VST3 / AU / standalone (JUCE), for use in a DAW.
- **Web:** the same core compiled to WebAssembly, running in an AudioWorklet in the browser.

Identity: acid liquid chrome (gold, silver, copper on a violet-black haze with grain), a 1970s soft serif poured in metal, glitch on every accent, and our own hand-drawn acid smiley in yellow marker (generated from seeds, melting with drive), whose mouth is the real lowpass filter curve.

## Status

Planning. Nothing is built yet.

- [`PLAN.md`](PLAN.md): architecture and phases 0–8 (in Portuguese).
- [`docs/moodboard/`](docs/moodboard/index.html): the playable mood board (Web Audio sketch, palette, type, logo routes, smiley, textures).

To see the mood board locally:

```bash
python3 -m http.server 8891 --directory docs
```

Then open <http://localhost:8891/moodboard/>.

## Rules

All artwork is original. The project uses no classic smiley artwork, no Roland/TB-303 names or panels, and nothing from Arturia's look.
