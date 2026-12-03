// ACID ENGINEER core: the engine behind both shells (web and plugin).
// No dependencies, no allocation, no exceptions: the same code compiles
// natively and to WebAssembly.
//
// Phase 1 voice: one mono acid voice. PolyBLEP saw/square, an RBJ lowpass
// (the same response the UI draws as the face's mouth), a tanh drive, an
// exponential filter envelope, accent and slide, and the 16-step sequencer.
#pragma once
#include <cstdint>
#include "params.gen.h"

namespace ae {

constexpr int kSteps = 16;
constexpr int kMaxHeld = 16;

struct Step {
    int note = 0;         // semitones over A1 (55 Hz), 0..24
    bool gate = false;
    bool accent = false;
    bool slide = false;
};

class Engine {
public:
    void init(float sampleRate);

    void setParam(int index, float value);   // value in the parameter's own unit
    float param(int index) const { return p_[index]; }
    void setStep(int index, Step step);

    void noteOn(int midi);
    void noteOff(int midi);
    void play();
    void stop();
    bool playing() const { return playing_; }

    // Render n mono samples into out.
    void process(float* out, int n);

    // Telemetry for the UI.
    float cutoffNow() const { return fc_; }
    uint32_t stepCount() const { return stepCount_; }  // grows by one per sequencer step
    int lastStep() const { return lastStep_; }
    bool lastAccent() const { return lastAccent_; }

private:
    float hzForSemis(float semisOverA1) const;
    void trigger(float hz, float accent, float glideSeconds);
    void release();
    void startStep();
    void updateFilter();

    float sr_ = 48000.f;
    float p_[kParamCount] = {};
    Step pattern_[kSteps] = {};

    // oscillator and glide
    double phase_ = 0.0;
    float hz_ = 55.f, glideFrom_ = 55.f, glideTo_ = 55.f;
    int glideLeft_ = 0, glideLen_ = 0;

    // amplifier (one-pole toward a target, like Web Audio's setTargetAtTime)
    float amp_ = 0.f, ampTarget_ = 0.f, ampCoef_ = 0.f;

    // filter envelope and biquad (transposed direct form II)
    float envBase_ = 420.f, envPeak_ = 420.f, envTau_ = .1f, envT_ = 1e9f, fc_ = 420.f;
    float b0_ = 0.f, b1_ = 0.f, b2_ = 0.f, a1_ = 0.f, a2_ = 0.f, z1_ = 0.f, z2_ = 0.f;
    int ctrl_ = 0;

    // drive
    float driveK_ = 1.f, driveNorm_ = 1.f;

    // sequencer
    bool playing_ = false, prevSlide_ = false, lastAccent_ = false;
    double samplesPerStep_ = 0.0, stepPos_ = 0.0, gateOff_ = -1.0;
    int step_ = 0, lastStep_ = -1;
    uint32_t stepCount_ = 0;

    // held keys, last one sounds (mono, legato glide)
    int held_[kMaxHeld] = {};
    int heldN_ = 0;
};

}  // namespace ae
