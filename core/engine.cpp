#include "engine.h"
#include <cmath>

namespace ae {
namespace {

constexpr float kBaseHz = 55.f;  // A1 = step note 0
constexpr double kPi = 3.14159265358979323846;
constexpr int kControlRate = 16;  // samples between filter coefficient updates

// PolyBLEP correction for a discontinuity at phase 0 (t in [0,1), dt = hz/sr).
inline float polyblep(double t, double dt) {
    if (t < dt) { t /= dt; return float(t + t - t * t - 1.0); }
    if (t > 1.0 - dt) { t = (t - 1.0) / dt; return float(t * t + t + t + 1.0); }
    return 0.f;
}
// Per-sample coefficient for a one-pole approach with time constant tau.
inline float poleFor(float tau, float sr) { return std::exp(-1.f / (tau * sr)); }
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

}  // namespace

void Engine::init(float sampleRate) {
    *this = Engine{};
    sr_ = sampleRate;
    for (int i = 0; i < kParamCount; ++i) setParam(i, kParams[i].def);
    fc_ = envBase_ = envPeak_ = p_[kFilterCutoff];
    ampCoef_ = poleFor(.012f, sr_);
    updateFilter();
}

void Engine::setParam(int index, float value) {
    if (index < 0 || index >= kParamCount) return;
    const ParamInfo& d = kParams[index];
    p_[index] = clampf(value, d.min, d.max);
    if (index == kAmpDrive) {
        driveK_ = 1.f + p_[index] * 24.f;
        driveNorm_ = 1.f / std::tanh(driveK_);
    } else if (index == kFilterCutoff) {
        envBase_ = p_[index];  // the envelope settles on the new cutoff
    }
}

void Engine::setStep(int index, Step step) {
    if (index < 0 || index >= kSteps) return;
    step.note = step.note < 0 ? 0 : (step.note > 24 ? 24 : step.note);
    pattern_[index] = step;
}

float Engine::hzForSemis(float semis) const {
    return kBaseHz * std::pow(2.f, (semis + p_[kOscTune]) / 12.f);
}

void Engine::trigger(float hz, float accent, float glideSeconds) {
    if (glideSeconds > 0.f) {  // legato: only the pitch moves
        glideFrom_ = hz_;
        glideTo_ = hz;
        glideLen_ = glideLeft_ = int(glideSeconds * sr_) > 0 ? int(glideSeconds * sr_) : 1;
        return;
    }
    hz_ = hz;
    glideLeft_ = 0;
    ampTarget_ = (.55f + .45f * accent) * p_[kOscLevel];
    ampCoef_ = poleFor(.002f, sr_);
    envBase_ = p_[kFilterCutoff];
    envPeak_ = std::fmin(16000.f, envBase_ * std::pow(2.f, p_[kFilterEnv] * 5.f + accent * 1.6f));
    envTau_ = std::fmax(.02f, p_[kFilterDecay] * (accent > 0.f ? .6f : 1.f)) / 3.f;
    envT_ = 0.f;
    ctrl_ = 0;  // recompute the filter now
}

void Engine::release() {
    ampTarget_ = 0.f;
    ampCoef_ = poleFor(.012f, sr_);
}

void Engine::noteOn(int midi) {
    const bool legato = heldN_ > 0;
    int k = 0;  // drop a repeat of the same key, then push it last
    for (int i = 0; i < heldN_; ++i) if (held_[i] != midi) held_[k++] = held_[i];
    heldN_ = k;
    if (heldN_ < kMaxHeld) held_[heldN_++] = midi;
    trigger(hzForSemis(float(midi - 33)), 0.f, legato ? .06f : 0.f);
}

void Engine::noteOff(int midi) {
    int k = 0;
    for (int i = 0; i < heldN_; ++i) if (held_[i] != midi) held_[k++] = held_[i];
    heldN_ = k;
    if (heldN_ > 0) trigger(hzForSemis(float(held_[heldN_ - 1] - 33)), 0.f, .06f);
    else if (!playing_) release();
}

void Engine::play() {
    if (playing_) return;
    playing_ = true;
    prevSlide_ = false;
    step_ = 0;
    gateOff_ = -1.0;
    samplesPerStep_ = sr_ * 60.0 / p_[kSeqTempo] / 4.0;
    stepPos_ = samplesPerStep_;  // the first sample starts step 0
}

void Engine::stop() {
    if (!playing_) return;
    playing_ = false;
    gateOff_ = -1.0;
    release();
}

void Engine::startStep() {
    samplesPerStep_ = sr_ * 60.0 / p_[kSeqTempo] / 4.0;
    const Step& s = pattern_[step_];
    lastStep_ = step_;
    ++stepCount_;
    if (!s.gate) {
        release();
        prevSlide_ = false;
        lastAccent_ = false;
        gateOff_ = -1.0;
    } else {
        const float accent = s.accent ? p_[kAmpAccent] : 0.f;
        const float glide = prevSlide_ ? float(samplesPerStep_ * .55 / sr_) : 0.f;
        trigger(hzForSemis(float(s.note)), accent, glide);
        lastAccent_ = s.accent;
        gateOff_ = s.slide ? -1.0 : samplesPerStep_ * .62;
        prevSlide_ = s.slide;
    }
    step_ = (step_ + 1) % kSteps;
}

void Engine::updateFilter() {
    fc_ = envBase_ + (envPeak_ - envBase_) * std::exp(-envT_ / envTau_);
    const float fc = clampf(fc_, 20.f, sr_ * .45f);
    const double w0 = 2.0 * kPi * fc / sr_;
    const double q = std::pow(10.0, p_[kFilterRes] / 20.0);  // Web Audio lowpass Q is in dB
    const double cw = std::cos(w0), alpha = std::sin(w0) / (2.0 * q), a0 = 1.0 + alpha;
    b0_ = float((1.0 - cw) / 2.0 / a0);
    b1_ = float((1.0 - cw) / a0);
    b2_ = b0_;
    a1_ = float(-2.0 * cw / a0);
    a2_ = float((1.0 - alpha) / a0);
}

void Engine::process(float* out, int n) {
    const float gain = .5f * p_[kAmpVolume];
    const bool square = p_[kOscWave] >= .5f;
    for (int i = 0; i < n; ++i) {
        if (playing_) {
            if (gateOff_ >= 0.0 && stepPos_ >= gateOff_) { release(); gateOff_ = -1.0; }
            if (stepPos_ >= samplesPerStep_) { stepPos_ -= samplesPerStep_; startStep(); }
            stepPos_ += 1.0;
        }
        if (glideLeft_ > 0) {
            const float t = 1.f - float(glideLeft_) / float(glideLen_);
            hz_ = glideFrom_ * std::pow(glideTo_ / glideFrom_, t);
            if (--glideLeft_ == 0) hz_ = glideTo_;
        }
        if (ctrl_-- <= 0) { updateFilter(); ctrl_ = kControlRate - 1; }
        envT_ += 1.f / sr_;

        const double dt = hz_ / sr_;
        float x;
        if (square) {
            double t2 = phase_ + .5; if (t2 >= 1.0) t2 -= 1.0;
            x = (phase_ < .5 ? 1.f : -1.f) + polyblep(phase_, dt) - polyblep(t2, dt);
        } else {
            x = float(2.0 * phase_ - 1.0) - polyblep(phase_, dt);
        }
        phase_ += dt; if (phase_ >= 1.0) phase_ -= 1.0;

        const float y = b0_ * x + z1_;
        z1_ = b1_ * x - a1_ * y + z2_;
        z2_ = b2_ * x - a2_ * y;

        const float shaped = std::tanh(driveK_ * y) * driveNorm_;
        amp_ = ampTarget_ + (amp_ - ampTarget_) * ampCoef_;
        out[i] = shaped * amp_ * gain;
    }
}

}  // namespace ae
