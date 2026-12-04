// C API of the core for the web shell. The AudioWorklet calls these
// functions on a standalone .wasm module (no Emscripten JS runtime).
#include "engine.h"

namespace {
ae::Engine g_engine;
float g_buffer[1024];
}

extern "C" {
void ae_init(float sampleRate) { g_engine.init(sampleRate); }
int ae_param_count() { return ae::kParamCount; }
void ae_set_param(int index, float value) { g_engine.setParam(index, value); }
void ae_set_step(int index, int note, int gate, int accent, int slide) {
    g_engine.setStep(index, ae::Step{note, gate != 0, accent != 0, slide != 0});
}
void ae_note_on(int midi) { g_engine.noteOn(midi); }
void ae_note_off(int midi) { g_engine.noteOff(midi); }
void ae_play() { g_engine.play(); }
void ae_stop() { g_engine.stop(); }
float* ae_buffer() { return g_buffer; }
void ae_process(int n) { g_engine.process(g_buffer, n > 1024 ? 1024 : n); }
float ae_cutoff() { return g_engine.cutoffNow(); }
unsigned ae_step_count() { return g_engine.stepCount(); }
int ae_last_step() { return g_engine.lastStep(); }
int ae_last_accent() { return g_engine.lastAccent() ? 1 : 0; }
int ae_voices() { return g_engine.activeVoices(); }
void ae_all_notes_off() { g_engine.allNotesOff(); }
}
