// ACID ENGINEER core: the engine behind both shells (web and plugin).
// No dependencies, no allocation, no exceptions: the same code compiles
// natively and to WebAssembly.
//
// Phase 2 voice: up to 16 voices. Each has PolyBLEP saw/square, an
// exponential filter envelope, a filter (the 2-pole RBJ lowpass the face
// draws, or a 4-pole ladder), a tanh drive and an ADSR amplifier.
// The sequencer always plays voice 0, mono, with accent and slide. The keys
// share voice 0 in mono mode (legato glide, as before) or get voices 1..15 in
// poly mode, where the oldest voice is stolen with a short fade.
// Knob moves are smoothed so they never click.
//
// Phase 3: each voice also has an Osc B (engines.h): wavetable, harmonic,
// granular, modal or sample, mixed with Osc A before the filter. A loaded
// file (Sound) feeds the "file" wavetable and the granular and sample source.
//
// Phase 4: two filters per voice (filters.h). Filter 1 is the acid filter the
// face draws; Filter 2 (off by default) sits after it (series), beside it
// (parallel) or is crossfaded with it (morph). The filters and the drive can
// run 2x or 4x oversampled.
#pragma once
#include <cstdint>
#include "params.gen.h"
#include "engines.h"
#include "filters.h"
#include "fx.h"

namespace ae {

constexpr int kSteps = 16;
constexpr int kMaxHeld = 16;
constexpr int kVoices = 16;

struct Step {
    int note = 0;         // semitones over A1 (55 Hz), 0..24
    bool gate = false;
    bool accent = false;
    bool slide = false;
    int prob = 100;       // phase 6: chance the gate plays, 0..100 %
    int ratchet = 1;      // phase 6: hits in the step, 1..4
    float mod = 0.f;      // phase 6: the step's value for the matrix source "step", 0..1
};

// Values every voice reads, smoothed at control rate.
struct Shared {
    float sr = 48000.f;
    float cutoff = 420.f, res = 16.f, driveK = 1.f, driveNorm = 1.f;
    bool square = false;
    int type1 = kFt2Pole, type2 = -1;            // -1: Filter 2 off
    float cutoff2 = 1200.f, res2 = 6.f, env2 = 0.f, morph = .5f;
    int routing = kRouteSeries, os = 1;          // oversampling factor 1, 2 or 4
    float attack = .003f, decay = .3f, sustain = 1.f, release = .036f;
    float levelA = 1.f;   // Osc A into the filter (osc.level / 0.8, so the default is 1)
    float pitchMul = 1.f; // LFO on pitch: a frequency ratio
    // Phase 5b: the mod envelope (per voice): attack, decay (s), amount -1..1, destination
    float menvA = .01f, menvD = .4f;
    float xPressAmt = .5f, xTimbreAmt = .5f;   // phase 9: what pressure and timbre move (cutoff, Osc B morph)
    float envTo[6] = {};  // phase 5c: the envelope's amount per destination (its own route plus matrix routes)
    OscbShared ob;        // Osc B
};

class Voice {
public:
    enum Stage : uint8_t { kIdle, kAttack, kDecay, kRelease };

    void start(float hz, float peak, float accent, float envMod, float envDecay, const Shared& g);
    void glide(float hz, int samples);       // legato: only the pitch moves
    void release(const Shared& g);
    void steal(float hz, float peak, float accent, float envMod, float envDecay, int midi, uint32_t order, const Shared& g);
    void updateFilter(const Shared& g);
    float render(const Shared& g);           // one sample
    bool active() const { return stage_ != kIdle || fade_ > 0; }
    bool releasing() const { return stage_ == kRelease; }
    float cutoffNow() const { return fc_; }
    float cutoff2Now() const { return fc2_; }
    float modEnvNow() const { return menv_; }

    int midi = -1;          // key that owns it (poly), -1 for none
    // Phase 9: per-note expression (MPE): bend in semitones, pressure 0..1, timbre offset -0.5..0.5.
    // All zero for a note without expression, so the sound is unchanged.
    float xBend = 0.f, xPress = 0.f, xTimbre = 0.f;
    uint32_t order = 0;     // start order, for stealing the oldest

private:
    void ampFor(const Shared& g);
    float section(float x, const Shared& g);  // the filters and the drive, at the oversampled rate

    OscB oscb_;
    float accent_ = 0.f;

    // oscillator and glide
    double phase_ = 0.0;
    float hz_ = 55.f, glideFrom_ = 55.f, glideTo_ = 55.f;
    int glideLeft_ = 0, glideLen_ = 0;

    // ADSR amplifier
    Stage stage_ = kIdle;
    float amp_ = 0.f, peak_ = 0.f, attackInc_ = 0.f, decayCoef_ = 0.f, releaseCoef_ = 0.f;

    // steal: fade out, then start the pending note
    int fade_ = 0, fadeLen_ = 1;
    float pHz_ = 0.f, pPeak_ = 0.f, pAccent_ = 0.f, pEnv_ = 0.f, pDecay_ = 0.f;

    // filter envelope: fc = cutoff + delta * exp(-t / tau); Filter 2 follows exp(-t / tau) too
    float envDelta_ = 0.f, envTau_ = .1f, envT_ = 1e9f, fc_ = 420.f, fc2_ = 1200.f;
    Filter f1_, f2_;
    Halfband up_[2], down_[2];  // 2x stages: [0] base <-> 2x, [1] 2x <-> 4x
    int os_ = 1;

    // phase 5b: mod envelope (attack then decay, from the note's start) and what it moves
    float menv_ = 0.f, pmul_ = 1.f, ampG_ = 1.f, ampT_ = 1.f;
    OscbShared ob_;   // Osc B's settings with the envelope applied, refreshed at control rate
};

class Engine {
public:
    void init(float sampleRate);

    void setParam(int index, float value);   // value in the parameter's own unit
    float param(int index) const { return p_[index]; }
    void setStep(int index, Step step);
    Step step(int index) const { return pattern_[(index % kSteps + kSteps) % kSteps]; }

    // The loaded file, owned by the shell; nullptr for none. Audio thread only:
    // build the Sound elsewhere (buildSound), then hand it over. Returns the
    // previous one, which the shell may free once this returns. init() keeps it.
    const Sound* setSound(const Sound* s) { const Sound* old = g_.ob.sound; g_.ob.sound = s; return old; }
    const Sound* sound() const { return g_.ob.sound; }

    void noteOn(int midi);
    void noteOff(int midi);
    void allNotesOff();
    // Phase 9: expression for the note that holds midi: kind 0 = bend (semitones),
    // 1 = pressure (0..1), 2 = timbre (0..1, 0.5 = none). The plugin and Web MIDI
    // turn MPE messages into these.
    void noteExpression(int midi, int kind, float value);
    void play();
    void stop();
    bool playing() const { return playing_; }

    // Render n mono samples into out.
    void process(float* out, int n);                // mono: the left channel
    void process(float* outL, float* outR, int n);  // phase 7: stereo, after the effects

    // Telemetry for the UI.
    float cutoffNow() const { return v_[lastVoice_].cutoffNow(); }
    float cutoff2Now() const { return v_[lastVoice_].cutoff2Now(); }
    const float* tableFrame(int table, int frame) const { return wtFrame(table, frame, g_.ob.sound); }  // phase 8: for drawing
    int activeVoices() const;
    uint32_t stepCount() const { return stepCount_; }  // grows by one per sequencer step
    int lastStep() const { return lastStep_; }
    bool lastAccent() const { return lastAccent_; }

private:
    float hzForSemis(float semisOverA1) const;
    float peakFor(float accent) const { return (.55f + .45f * accent) * .8f; }  // osc.level now scales Osc A into the filter
    void trigger0(float hz, float accent, float glideSeconds);   // voice 0 (sequencer, mono keys)
    void startStep();
    void smooth(bool jump);
    bool poly() const { return p_[kVoiceMode] >= .5f; }
    void stepLfos();
public:
    float modNow(int i) const { return i == 2 ? v_[lastVoice_].modEnvNow() : lfo_[i == 3 ? 2 : i].value; }  // UI rings: LFO 1, LFO 2, env, LFO 3
private:   // phase 5a: advance both LFOs one control block, apply them to g_

    float p_[kParamCount] = {};
    Step pattern_[kSteps] = {};
    Shared g_;
    Voice v_[kVoices];
    int lastVoice_ = 0;
    uint32_t order_ = 0;
    float volume_ = .35f;      // smoothed per sample
    float smoothCoef_ = 0.f;   // control-rate smoothing pole
    float volCoef_ = 0.f;      // per-sample smoothing pole for the volume
    int ctrl_ = 0;

    // Phase 5a: two global LFOs. Smoothed knob values are kept here, and g_
    // gets them with the LFOs applied, so the modulation never feeds back into
    // the smoothing.
    struct Lfo { double phase = 0.0; float value = 0.f, held = 0.f; };
    Lfo lfo_[3];
    uint32_t rnd_ = 22222u;
    float cutS_ = 420.f, resS_ = 16.f, cut2S_ = 1200.f, obMorphS_ = .5f;
    float amp_ = 1.f, ampTarget_ = 1.f;   // tremolo gain, glided per sample

    // phase 7: two inserts in series, then the send (reverb or delay)
    Insert ins_[2];
    Send send_;
    float sendLevel_ = 0.f;

    // sequencer
    bool playing_ = false, prevSlide_ = false, lastAccent_ = false;
    double samplesPerStep_ = 0.0, stepPos_ = 0.0, gateOff_ = -1.0;
    int step_ = 0, lastStep_ = -1;
    uint32_t stepCount_ = 0;

    // phase 6: probability, ratchets, the step's mod value, the arpeggiator
    uint32_t seqRnd_ = 12345u;
    int ratchetLeft_ = 0;
    double ratchetLen_ = 0.0, ratchetPos_ = 0.0;
    float ratchetHz_ = 55.f, ratchetAcc_ = 0.f, stepMod_ = 0.f;
    int arpHeld_[kMaxHeld] = {};
    int arpN_ = 0, arpIdx_ = 0;
    double arpPos_ = 0.0, arpLen_ = 1.0, arpGateOff_ = -1.0;
    int arpMode() const;
    void arpStep();

    // held keys in mono mode, last one sounds (legato glide)
    int held_[kMaxHeld] = {};
    int heldN_ = 0;
};

}  // namespace ae
