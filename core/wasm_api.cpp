// C API of the core for the web shell. The AudioWorklet calls these
// functions on a standalone .wasm module (no Emscripten JS runtime).
#include "engine.h"

namespace {
ae::Engine g_engine;
float g_buffer[1024];
float g_bufferR[1024];  // phase 7: the right channel
ae::Sound g_sound;  // the loaded file: one is enough, the worklet never builds while it renders
}

extern "C" {
void ae_init(float sampleRate) { g_engine.init(sampleRate); }
int ae_param_count() { return ae::kParamCount; }
void ae_set_param(int index, float value) { g_engine.setParam(index, value); }
void ae_set_step(int index, int note, int gate, int accent, int slide) {
    g_engine.setStep(index, ae::Step{note, gate != 0, accent != 0, slide != 0});
}
// Phase 6: the rest of a step (after ae_set_step): probability %, ratchet hits, mod value 0..1.
void ae_set_step_x(int index, int prob, int ratchet, float mod) {
    ae::Step s = g_engine.step(index);
    s.prob = prob < 0 ? 0 : (prob > 100 ? 100 : prob);
    s.ratchet = ratchet < 1 ? 1 : (ratchet > 4 ? 4 : ratchet);
    s.mod = mod < 0.f ? 0.f : (mod > 1.f ? 1.f : mod);
    g_engine.setStep(index, s);
}
void ae_note_on(int midi) { g_engine.noteOn(midi); }
void ae_note_off(int midi) { g_engine.noteOff(midi); }
void ae_play() { g_engine.play(); }
void ae_stop() { g_engine.stop(); }
float* ae_buffer() { return g_buffer; }
float* ae_buffer_r() { return g_bufferR; }
void ae_process(int n) { g_engine.process(g_buffer, g_bufferR, n > 1024 ? 1024 : n); }
float ae_cutoff() { return g_engine.cutoffNow(); }
float ae_cutoff2() { return g_engine.cutoff2Now(); }
float ae_mod(int i) { return g_engine.modNow(i); }  // phase 5b: LFO 1, LFO 2, mod envelope, LFO 3
const float* ae_table_frame(int table, int frame) { return g_engine.tableFrame(table, frame); }  // phase 8: 1024 samples, or 0
void ae_note_expr(int midi, int kind, float value) { g_engine.noteExpression(midi, kind, value); }  // phase 9: MPE
unsigned ae_step_count() { return g_engine.stepCount(); }
int ae_last_step() { return g_engine.lastStep(); }
int ae_last_accent() { return g_engine.lastAccent() ? 1 : 0; }
int ae_voices() { return g_engine.activeVoices(); }
void ae_all_notes_off() { g_engine.allNotesOff(); }
// Loading a file: write up to ae_sound_max() samples (mono, 44.1 kHz) at ae_sound_data(),
// then ae_sound_build(n); n = 0 clears it. The analysis comes back through the getters.
float* ae_sound_data() { return g_sound.data; }
int ae_sound_max() { return ae::kSoundMax; }
void ae_sound_build(int n) {
    ae::buildSound(g_sound, n);
    g_engine.setSound(g_sound.len > 0 ? &g_sound : nullptr);
}
float ae_sound_hz() { return g_sound.detectedHz; }
float ae_sound_root() { return g_sound.rootHz; }
int ae_sound_cut() { return g_sound.cut; }
int ae_sound_cycles() { return g_sound.cycles; }
}
