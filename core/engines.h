// ACID ENGINEER core, phase 3: the Osc B engines.
// Each voice has an Osc B next to the saw/square of Osc A. Osc B runs one of
// five synthesis techniques, picked with oscb.engine:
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
//              The source (oscb.source) is the built-in voice (two seconds of a
//              voice-like tone moving through five vowels, made at start-up) or
//              a loaded file.
//   modal      a bank of resonators (two-pole filters, one per vibration mode)
//              struck by a short noise burst at every note. Morph moves the
//              material from string to bar to membrane, Shape is the decay.
//   sample     plays the source from a start point (Morph), at the note's pitch
//              relative to the source's root. Shape loops a window from the
//              start, from two seconds down to 10 ms (a short loop is a tone).
//
// Phase 3b, a loaded file (Sound): the shell decodes it to mono at 44.1 kHz and
// calls buildSound() on any thread but the audio thread. buildSound finds the
// pitch, cuts eight single cycles from the file for the "file" wavetable and
// band-limits them; the shell then hands the Sound to Engine::setSound().
//
// No allocation: the built-in sources live in static arrays, built once; a
// Sound is owned by the shell.
#pragma once
#include <cstdint>

namespace ae {

enum OscbEngine : int { kEngWavetable, kEngHarmonic, kEngGranular, kEngModal, kEngSample };
enum OscbSource : int { kSrcVoice, kSrcFile };

constexpr int kWtSize = 1024;     // samples per cycle
constexpr int kWtLevels = 10;     // 512, 256, ... 1 harmonics
constexpr int kWtFrames = 8;
constexpr int kWtTables = 4;      // acid, vowel, fold, sync (the 5th choice, "file", is the Sound's)
constexpr int kWtFileTable = 4;
constexpr int kGrainRate = 24000; // granular source sample rate
constexpr int kGrainLen = 2 * kGrainRate;
constexpr float kGrainRootHz = 110.f;  // the source's pitch (A2)

// A loaded sound: mono, 44.1 kHz, at most 6 s, and what buildSound found in it.
constexpr int kSoundRate = 44100;
constexpr int kSoundMax = 6 * kSoundRate;
constexpr float kDefaultRootHz = 130.8128f;  // C3, when no pitch is found

enum SoundCut : int {
    kCutNone,         // empty
    kCutSingle,       // the whole file is one cycle (short files, up to 4096 samples)
    kCutFrames,       // a wavetable file: frames of 2048 samples, one after another
    kCutPitch,        // a sound: cycles one period long, cut at the detected pitch
    kCutGuess,        // no clear pitch: cycles one C3 period long
};

struct Sound {
    int len = 0;                    // samples in data; 0 = empty
    float detectedHz = 0.f;         // 0 when no clear pitch was found
    float rootHz = kDefaultRootHz;  // detectedHz, or C3
    int cut = kCutNone, cycles = 0; // how the wavetable frames were cut, from how many cycles
    float data[kSoundMax + 1] = {}; // fill data[0..len) before buildSound
    float wt[kWtFrames][kWtLevels][kWtSize] = {};
    double scratch[5][kWtSize] = {}; // FFT work space, so builds need no globals
};

void buildSources();  // makes the tables and the granular source (once)
struct Sound;
// Phase 8: one frame of a table at full bandwidth (kWtSize samples), for drawing.
// table 0..3 built-in, kWtFileTable the loaded sound's (nullptr when there is none).
const float* wtFrame(int table, int frame, const Sound* sound);
// Analyse s.data[0..len): normalise, detect the pitch, cut and band-limit the
// "file" wavetable. Not for the audio thread (about 90 FFTs of 1024 points).
void buildSound(Sound& s, int len);
float detectPitch(const float* x, int len, float rate);  // YIN; 0 when unclear
int wtLevelFor(float hz, float sr);
using WtFrames = float[kWtFrames][kWtLevels][kWtSize];
float wtRead(const WtFrames& w, float frame, int level, float phase);
float wtSample(int table, int frame, int level, int i);  // for tests and the UI
float sine01(uint32_t phase);  // sin(2 pi phase / 2^32) from a table

// Osc B settings shared by every voice, updated at control rate.
struct OscbShared {
    int engine = kEngWavetable, table = 0, source = kSrcVoice;
    const Sound* sound = nullptr;  // the loaded file, or none
    float morph = .5f, shape = 0.f, tuneRatio = 1.f, level = 0.f;
};

class OscB {
public:
    static constexpr int kPartials = 48, kGrains = 16, kModes = 16;
    struct Src { const float* d; int len; float rate, root; };
    static Src sourceFor(const OscbShared& s);  // the loaded file, or the built-in voice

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
    // sample
    double sstart_ = 0.0, soff_ = 0.0;  // the note's start point, samples played from it
    bool sOn_ = false;
};

}  // namespace ae
