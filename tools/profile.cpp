// CPU profile of the core (phase 9): how much of one core each kind of patch
// takes, as render time / audio time at 48 kHz, 128-sample blocks.
// The worst cases are what matter for a plugin: 16 voices, every Osc B engine,
// oversampling and the effects. Run: make profile
#include "engine.h"
#include "params.gen.h"
#include <chrono>
#include <cstdio>
#include <functional>
#include <vector>

using ae::Engine;

static const float kSr = 48000.f;

// Seconds of audio: long enough to settle the timing, short enough for make.
static double measure(const std::function<void(Engine&)>& setup, int voices, bool seq, double seconds = 4.0) {
    static Engine e;  // about 0.6 MB: not on the stack
    e.init(kSr);
    setup(e);
    if (voices > 1) e.setParam(ae::kVoiceMode, 1.f);
    for (int v = 0; v < voices; ++v) e.noteOn(33 + 3 * v);
    if (seq) e.play();
    std::vector<float> L(128), R(128);
    for (int i = 0; i < 40; ++i) e.process(L.data(), R.data(), 128);  // warm up
    const int blocks = int(seconds * kSr / 128);
    const auto t0 = std::chrono::steady_clock::now();
    for (int i = 0; i < blocks; ++i) e.process(L.data(), R.data(), 128);
    const double wall = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    return wall / (blocks * 128 / kSr);
}

int main() {
    struct Row { const char* name; std::function<void(Engine&)> setup; int voices; bool seq; };
    const auto none = [](Engine&) {};
    auto oscb = [](int engine) { return [engine](Engine& e) { e.setParam(ae::kOscbEngine, float(engine)); e.setParam(ae::kOscbLevel, .7f); }; };
    const Row rows[] = {
        {"sequencer, 1 voice (Squelch)", none, 0, true},
        {"1 voice, ladder", [](Engine& e) { e.setParam(ae::kFilterModel, 1.f); }, 1, false},
        {"16 voices, 2-pole", none, 16, false},
        {"16 voices, ladder", [](Engine& e) { e.setParam(ae::kFilterModel, 1.f); }, 16, false},
        {"16 voices + wavetable", oscb(0), 16, false},
        {"16 voices + harmonic", oscb(1), 16, false},
        {"16 voices + granular", oscb(2), 16, false},
        {"16 voices + modal", oscb(3), 16, false},
        {"16 voices, Filter 2 formant", [](Engine& e) { e.setParam(ae::kFilter2Type, 8.f); }, 16, false},
        {"16 voices, ladder at 4x", [](Engine& e) { e.setParam(ae::kFilterModel, 1.f); e.setParam(ae::kFilterOversample, 2.f); }, 16, false},
        {"16 voices, LFOs + 8 routes", [](Engine& e) {
            e.setParam(ae::kModDepth, .5f); e.setParam(ae::kMod2Depth, .3f);
            for (int r = 0; r < 8; ++r) { e.setParam(ae::kMx1Src + 3 * r, float(1 + r % 4)); e.setParam(ae::kMx1Amount + 3 * r, .3f); }
        }, 16, false},
        {"1 voice, chorus + comp + reverb", [](Engine& e) {
            e.setParam(ae::kIns1Type, 2.f); e.setParam(ae::kIns2Type, 4.f); e.setParam(ae::kSendLevel, .5f);
        }, 1, false},
        {"worst: 16 v, granular, ladder 4x, fx", [](Engine& e) {
            e.setParam(ae::kOscbEngine, 2.f); e.setParam(ae::kOscbLevel, .7f); e.setParam(ae::kFilterModel, 1.f);
            e.setParam(ae::kFilter2Type, 8.f); e.setParam(ae::kFilterOversample, 2.f);
            e.setParam(ae::kIns1Type, 2.f); e.setParam(ae::kIns2Type, 4.f); e.setParam(ae::kSendLevel, .5f);
        }, 16, false},
    };
    std::printf("%-40s %8s\n", "patch", "% of one core");
    for (const Row& r : rows) std::printf("%-40s %7.2f%%\n", r.name, 100.0 * measure(r.setup, r.voices, r.seq));
    return 0;
}
