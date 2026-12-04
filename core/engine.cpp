#include "engine.h"
#include <cmath>
#include <new>

namespace ae {
namespace {

constexpr float kBaseHz = 55.f;  // A1 = step note 0
constexpr int kControlRate = 16;  // samples between filter / smoothing updates
constexpr float kStealFade = .002f;  // seconds a stolen voice takes to fade out
constexpr float kSmoothTime = .02f;  // knob smoothing time constant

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

/* ---------------- voice ---------------- */

void Voice::start(float hz, float peak, float accent, float envMod, float envDecay, const Shared& g) {
    hz_ = hz;
    glideLeft_ = 0;
    fade_ = 0;
    peak_ = peak;
    stage_ = kAttack;          // from the current level, so a retrigger never clicks
    const float base = g.cutoff;
    envDelta_ = std::fmin(16000.f, base * std::pow(2.f, envMod * 5.f + accent * 1.6f)) - base;
    envTau_ = std::fmax(.02f, envDecay * (accent > 0.f ? .6f : 1.f)) / 3.f;
    envT_ = 0.f;
    accent_ = accent;
    oscb_.start(hz, accent, g.sr, g.ob);  // cheap; a modal strike must not wait for the level
    updateFilter(g);
}

void Voice::glide(float hz, int samples) {
    glideFrom_ = hz_;
    glideTo_ = hz;
    glideLen_ = glideLeft_ = samples > 0 ? samples : 1;
}

void Voice::release(const Shared& g) {
    if (stage_ == kIdle) return;
    stage_ = kRelease;
    releaseCoef_ = poleFor(std::fmax(.001f, g.release / 3.f), g.sr);
}

void Voice::steal(float hz, float peak, float accent, float envMod, float envDecay, int key, uint32_t ord, const Shared& g) {
    midi = key;
    order = ord;
    if (!active() || amp_ < 1e-4f) { start(hz, peak, accent, envMod, envDecay, g); return; }
    pHz_ = hz; pPeak_ = peak; pAccent_ = accent; pEnv_ = envMod; pDecay_ = envDecay;
    fadeLen_ = fade_ = int(kStealFade * g.sr) > 0 ? int(kStealFade * g.sr) : 1;
}

void Voice::updateFilter(const Shared& g) {
    if (g.os != os_) {  // a new rate: clear the filters and the halfband stages
        os_ = g.os;
        f1_.reset(); f2_.reset();
        for (Halfband& h : up_) h.reset();
        for (Halfband& h : down_) h.reset();
    }
    const float rate = g.sr * float(os_);
    const float e = std::exp(-envT_ / envTau_);
    fc_ = g.cutoff + envDelta_ * e;
    f1_.set(g.type1, clampf(fc_, 20.f, g.sr * .45f), g.res, rate);
    if (g.type2 >= 0) {
        // Filter 2's envelope: up to 5 octaves above its cutoff, the same shape as Filter 1's.
        fc2_ = g.cutoff2 * std::pow(2.f, g.env2 * 5.f * e);
        f2_.set(g.type2, clampf(fc2_, 20.f, g.sr * .45f), g.res2, rate);
    }
    ampFor(g);
    if (g.ob.level > 0.f) oscb_.control(hz_, g.sr, g.ob);
}

float Voice::section(float x, const Shared& g) {
    float y = f1_.process(x);
    if (g.type2 >= 0) {
        if (g.routing == kRouteSeries) y = f2_.process(y);
        else {
            const float y2 = f2_.process(x);
            y = g.routing == kRouteParallel ? .5f * (y + y2) : y + (y2 - y) * g.morph;
        }
    }
    return std::tanh(g.driveK * y) * g.driveNorm;
}

// ADSR coefficients follow the knobs while a note sounds.
void Voice::ampFor(const Shared& g) {
    attackInc_ = peak_ / std::fmax(1.f, g.attack * g.sr);
    decayCoef_ = poleFor(std::fmax(.001f, g.decay / 3.f), g.sr);
    if (stage_ == kRelease) releaseCoef_ = poleFor(std::fmax(.001f, g.release / 3.f), g.sr);
}

float Voice::render(const Shared& g) {
    envT_ += 1.f / g.sr;
    if (!active()) return 0.f;
    if (glideLeft_ > 0) {
        const float t = 1.f - float(glideLeft_) / float(glideLen_);
        hz_ = glideFrom_ * std::pow(glideTo_ / glideFrom_, t);
        if (--glideLeft_ == 0) hz_ = glideTo_;
    }

    const double dt = hz_ / g.sr;
    float x;
    if (g.square) {
        double t2 = phase_ + .5; if (t2 >= 1.0) t2 -= 1.0;
        x = (phase_ < .5 ? 1.f : -1.f) + polyblep(phase_, dt) - polyblep(t2, dt);
    } else {
        x = float(2.0 * phase_ - 1.0) - polyblep(phase_, dt);
    }
    phase_ += dt; if (phase_ >= 1.0) phase_ -= 1.0;
    x *= g.levelA;
    if (g.ob.level > 0.f) x += g.ob.level * oscb_.render(hz_, g.sr, g.ob);

    float shaped;
    if (os_ == 1) shaped = section(x, g);
    else {
        // Up to 2x (and 4x), run the section at the high rate, back down.
        float a0, a1;
        up_[0].up(x, a0, a1);
        if (os_ == 2) shaped = down_[0].down(section(a0, g), section(a1, g));
        else {
            float b0, b1, c0, c1;
            up_[1].up(a0, b0, b1);
            up_[1].up(a1, c0, c1);
            shaped = down_[0].down(down_[1].down(section(b0, g), section(b1, g)),
                                   down_[1].down(section(c0, g), section(c1, g)));
        }
    }

    switch (stage_) {
        case kAttack:
            amp_ += attackInc_;
            if (amp_ >= peak_) { amp_ = peak_; stage_ = kDecay; }
            break;
        case kDecay: {
            const float s = g.sustain * peak_;
            amp_ = s + (amp_ - s) * decayCoef_;
            break;
        }
        case kRelease:
            amp_ *= releaseCoef_;
            if (amp_ < 1e-5f) { amp_ = 0.f; stage_ = kIdle; }
            break;
        case kIdle: break;
    }
    float outv = shaped * amp_;
    if (fade_ > 0) {
        outv *= float(fade_) / float(fadeLen_);
        if (--fade_ == 0) { amp_ = 0.f; start(pHz_, pPeak_, pAccent_, pEnv_, pDecay_, g); }
    }
    return outv;
}

/* ---------------- engine ---------------- */

void Engine::init(float sampleRate) {
    buildSources();
    buildHalfband();
    const Sound* sound = g_.ob.sound;
    // Back to the defaults in place: an Engine is too big (comb delay lines) for a temporary on the stack.
    this->~Engine();
    new (this) Engine();
    g_.ob.sound = sound;
    g_.sr = sampleRate;
    for (int i = 0; i < kParamCount; ++i) setParam(i, kParams[i].def);
    smoothCoef_ = std::exp(-float(kControlRate) / (kSmoothTime * sampleRate));
    volCoef_ = poleFor(.01f, sampleRate);
    smooth(true);
    volume_ = .5f * p_[kAmpVolume];
    for (Voice& v : v_) v.updateFilter(g_);
}

void Engine::setParam(int index, float value) {
    if (index < 0 || index >= kParamCount) return;
    const ParamInfo& d = kParams[index];
    const float before = p_[index];
    p_[index] = clampf(value, d.min, d.max);
    if (index == kVoiceMode && (before >= .5f) != (p_[index] >= .5f)) {
        // Switching mono <-> poly lets go of every key.
        heldN_ = 0;
        for (int i = 1; i < kVoices; ++i) { v_[i].release(g_); v_[i].midi = -1; }
        if (!playing_) v_[0].release(g_);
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

namespace {
inline int choiceOf(float v) { return int(v + .5f); }
}

void Engine::smooth(bool jump) {
    const float c = jump ? 0.f : smoothCoef_;
    const float cut = p_[kFilterCutoff], res = p_[kFilterRes], k = 1.f + p_[kAmpDrive] * 24.f;
    g_.cutoff = cut + (g_.cutoff - cut) * c;
    g_.res = res + (g_.res - res) * c;
    const float k0 = g_.driveK;
    g_.driveK = k + (g_.driveK - k) * c;
    if (jump || g_.driveK != k0) g_.driveNorm = 1.f / std::tanh(g_.driveK);
    g_.square = p_[kOscWave] >= .5f;
    g_.type1 = choiceOf(p_[kFilterModel]);
    g_.type2 = choiceOf(p_[kFilter2Type]) - 1;
    g_.cutoff2 = p_[kFilter2Cutoff] + (g_.cutoff2 - p_[kFilter2Cutoff]) * c;
    g_.res2 = p_[kFilter2Res] + (g_.res2 - p_[kFilter2Res]) * c;
    g_.env2 = p_[kFilter2Env];
    g_.routing = choiceOf(p_[kFilter2Routing]);
    g_.morph = p_[kFilter2Morph] + (g_.morph - p_[kFilter2Morph]) * c;
    g_.os = 1 << choiceOf(p_[kFilterOversample]);
    g_.attack = p_[kAmpAttack];
    g_.decay = p_[kAmpDecay];
    g_.sustain = p_[kAmpSustain];
    g_.release = p_[kAmpRelease];
    // Osc levels and the engine knobs glide like the filter, so they never click.
    const float la = p_[kOscLevel] / .8f;
    g_.levelA = la + (g_.levelA - la) * c;
    OscbShared& ob = g_.ob;
    const int engine = choiceOf(p_[kOscbEngine]);
    if (engine != ob.engine) { ob.engine = engine; ob.level = 0.f; }  // a new engine fades in
    ob.table = choiceOf(p_[kOscbTable]);
    ob.source = choiceOf(p_[kOscbSource]);
    ob.morph = p_[kOscbMorph] + (ob.morph - p_[kOscbMorph]) * c;
    ob.shape = p_[kOscbShape] + (ob.shape - p_[kOscbShape]) * c;
    ob.tuneRatio = std::pow(2.f, std::round(p_[kOscbTune]) / 12.f);
    const float lb = p_[kOscbLevel];
    ob.level = lb + (ob.level - lb) * c;
    if (ob.level < 1e-4f && lb == 0.f) ob.level = 0.f;
}

void Engine::trigger0(float hz, float accent, float glideSeconds) {
    Voice& v = v_[0];
    lastVoice_ = 0;
    if (glideSeconds > 0.f) { v.glide(hz, int(glideSeconds * g_.sr)); return; }
    v.start(hz, peakFor(accent), accent, p_[kFilterEnv], p_[kFilterDecay], g_);
}

void Engine::noteOn(int midi) {
    const float hz = hzForSemis(float(midi - 33));
    if (!poly()) {
        const bool legato = heldN_ > 0;
        int k = 0;  // drop a repeat of the same key, then push it last
        for (int i = 0; i < heldN_; ++i) if (held_[i] != midi) held_[k++] = held_[i];
        heldN_ = k;
        if (heldN_ < kMaxHeld) held_[heldN_++] = midi;
        trigger0(hz, 0.f, legato ? .06f : 0.f);
        return;
    }
    // Poly: the same key again, else a free voice, else the oldest (released ones first).
    int pick = -1;
    for (int i = 1; i < kVoices && pick < 0; ++i) if (v_[i].midi == midi && v_[i].active()) pick = i;
    for (int i = 1; i < kVoices && pick < 0; ++i) if (!v_[i].active()) pick = i;
    if (pick < 0) {
        for (int pass = 0; pass < 2 && pick < 0; ++pass)
            for (int i = 1; i < kVoices; ++i) {
                if (pass == 0 && !v_[i].releasing()) continue;
                if (pick < 0 || v_[i].order < v_[pick].order) pick = i;
            }
    }
    v_[pick].steal(hz, peakFor(0.f), 0.f, p_[kFilterEnv], p_[kFilterDecay], midi, ++order_, g_);
    lastVoice_ = pick;
}

void Engine::noteOff(int midi) {
    if (!poly()) {
        int k = 0;
        for (int i = 0; i < heldN_; ++i) if (held_[i] != midi) held_[k++] = held_[i];
        heldN_ = k;
        if (heldN_ > 0) trigger0(hzForSemis(float(held_[heldN_ - 1] - 33)), 0.f, .06f);
        else if (!playing_) v_[0].release(g_);
        return;
    }
    for (int i = 1; i < kVoices; ++i)
        if (v_[i].midi == midi) { v_[i].release(g_); v_[i].midi = -1; }
}

void Engine::allNotesOff() {
    heldN_ = 0;
    for (int i = 1; i < kVoices; ++i) { v_[i].release(g_); v_[i].midi = -1; }
    if (!playing_) v_[0].release(g_);
}

int Engine::activeVoices() const {
    int n = 0;
    for (const Voice& v : v_) n += v.active() ? 1 : 0;
    return n;
}

void Engine::play() {
    if (playing_) return;
    playing_ = true;
    prevSlide_ = false;
    step_ = 0;
    gateOff_ = -1.0;
    samplesPerStep_ = g_.sr * 60.0 / p_[kSeqTempo] / 4.0;
    stepPos_ = samplesPerStep_;  // the first sample starts step 0
}

void Engine::stop() {
    if (!playing_) return;
    playing_ = false;
    gateOff_ = -1.0;
    v_[0].release(g_);
}

void Engine::startStep() {
    samplesPerStep_ = g_.sr * 60.0 / p_[kSeqTempo] / 4.0;
    const Step& s = pattern_[step_];
    lastStep_ = step_;
    ++stepCount_;
    if (!s.gate) {
        v_[0].release(g_);
        prevSlide_ = false;
        lastAccent_ = false;
        gateOff_ = -1.0;
    } else {
        const float accent = s.accent ? p_[kAmpAccent] : 0.f;
        const float glide = prevSlide_ ? float(samplesPerStep_ * .55 / g_.sr) : 0.f;
        trigger0(hzForSemis(float(s.note)), accent, glide);
        lastAccent_ = s.accent;
        gateOff_ = s.slide ? -1.0 : samplesPerStep_ * .62;
        prevSlide_ = s.slide;
    }
    step_ = (step_ + 1) % kSteps;
}

void Engine::process(float* out, int n) {
    const float volTarget = .5f * p_[kAmpVolume];
    for (int i = 0; i < n; ++i) {
        if (playing_) {
            if (gateOff_ >= 0.0 && stepPos_ >= gateOff_) { v_[0].release(g_); gateOff_ = -1.0; }
            if (stepPos_ >= samplesPerStep_) { stepPos_ -= samplesPerStep_; startStep(); }
            stepPos_ += 1.0;
        }
        if (ctrl_-- <= 0) {
            smooth(false);
            for (Voice& v : v_) if (v.active()) v.updateFilter(g_);
            if (!v_[lastVoice_].active()) v_[lastVoice_].updateFilter(g_);  // keeps the face's cutoff live
            ctrl_ = kControlRate - 1;
        }
        volume_ = volTarget + (volume_ - volTarget) * volCoef_;
        float sum = 0.f;
        for (Voice& v : v_) sum += v.render(g_);
        out[i] = sum * volume_;
    }
}

}  // namespace ae
