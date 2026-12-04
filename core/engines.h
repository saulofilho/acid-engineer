// ACID ENGINEER core, phase 3: the Osc B engines.
// Each voice has an Osc B next to the saw/square of Osc A. Osc B runs one of
// four synthesis techniques, picked with oscb.engine:
//
//   wavetable  a stack of single cycles, one per frame; Morph scans the frames.
//              Every frame is kept in 10 band-limited copies (mipmaps, made with
//              an FFT), and the voice reads the copy whose top harmonic stays
//              under Nyquist, so high notes do not alias. Shape folds the wave.
//   harmonic   additive: a sum of up to 48 sine partials. Morph tilts the
//              spectrum (dark to bright), Shape stretches the partials apart
//              (a stiff string: f_n = n f0 sqrt(1 + B n^2)), towards a bell.
//   granular   many short windowed grains read from a source sound. Morph is
//              where in the source the grains come from, Shape their length.
//              The source is two seconds of a voice-like tone moving through
//              five vowels, made by the core at start-up (phase 3b loads files).
//   modal      a bank of resonators (two-pole filters, one per vibration mode)
//              struck by a short noise burst at every note. Morph moves the
//              material from string to bar to membrane, Shape is the decay.
//
// No allocation: the shared sources live in static arrays, built once.
#pragma once
#include <cstdint>

namespace ae {

enum OscbEngine : int { kEngWavetable, kEngHarmonic, kEngGranular, kEngModal };

constexpr int kWtSize = 1024;     // samples per cycle
constexpr int kWtLevels = 10;     // 512, 256, ... 1 harmonics
constexpr int kWtFrames = 8;
constexpr int kWtTables = 4;      // acid, vowel, fold, sync
constexpr int kGrainRate = 24000; // granular source sample rate
constexpr int kGrainLen = 2 * kGrainRate;
constexpr float kGrainRootHz = 110.f;  // the source's pitch (A2)

void buildSources();  // makes the tables and the granular source (once)
int wtLevelFor(float hz, float sr);
float wtRead(int table, float frame, int level, float phase);
float wtSample(int table, int frame, int level, int i);  // for tests and the UI
float sine01(uint32_t phase);  // sin(2 pi phase / 2^32) from a table

// Osc B settings shared by every voice, updated at control rate.
struct OscbShared {
    int engine = kEngWavetable, table = 0;
    float morph = .5f, shape = 0.f, tuneRatio = 1.f, level = 0.f;
};

class OscB {
public:
    static constexpr int kPartials = 48, kGrains = 16, kModes = 16;

    void start(float hz, float accent, float sr, const OscbShared& s);  // new note
    void control(float hz, float sr, const OscbShared& s);              // every 16 samples
    float render(float hz, float sr, const OscbShared& s);              // one sample

private:
    void spawnGrain(float hz, float sr, const OscbShared& s);
    uint32_t rand32() { rng_ ^= rng_ << 13; rng_ ^= rng_ >> 17; rng_ ^= rng_ << 5; return rng_; }
    float white() { return float(rand32() >> 8) * (2.f / 16777216.f) - 1.f; }

    // last settings the partials / modes were computed for
    float cHz_ = -1.f, cMorph_ = -1.f, cShape_ = -1.f;
    int cEngine_ = -1;

    // wavetable
    double ph_ = 0.0;
    int level_ = 0;
    // harmonic
    uint32_t hph_[kPartials] = {}, hinc_[kPartials] = {};
    float hamp_[kPartials] = {};
    int hn_ = 0;
    // granular
    struct Grain { double pos = 0.0; float rate = 0.f, gain = 0.f; int age = 0, len = 0; bool on = false; };
    Grain gr_[kGrains];
    int countdown_ = 0;
    uint32_t rng_ = 0x9E3779B9u;
    // modal: y = b x + a1 y1 - a2 y2 per mode, struck by a filtered noise burst
    float ma1_[kModes] = {}, ma2_[kModes] = {}, mb_[kModes] = {}, mg_[kModes] = {}, my1_[kModes] = {}, my2_[kModes] = {};
    int mn_ = 0, burst_ = 0;
    float benv_ = 0.f, bdecay_ = 0.f, blp_ = 0.f, bcoef_ = 0.f;
};

}  // namespace ae
