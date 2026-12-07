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
// Phase 5a. The LFOs use only + and *, so native and WASM agree to the bit:
// libm's sin and exp2 differ in the last bit between platforms, and a pitch
// LFO adds that difference up in the oscillator's phase.
inline float sineLfo(double ph) {           // sin(2 pi ph), Bhaskara-style parabola, error < 0.1%
    const float x = float(ph < .5 ? ph : ph - .5) * 4.f - 1.f;   // -1..1 over each half
    const float y = 1.f - x * x, v = y * (.775f + .225f * y);
    return ph < .5 ? v : -v;
}
inline float exp2Lfo(float x) {             // 2^x for |x| <= 4: integer power times a cubic
    float k = 1.f;
    while (x >= .5f) { x -= 1.f; k *= 2.f; }
    while (x < -.5f) { x += 1.f; k *= .5f; }
    return k * (1.f + x * (.6931472f + x * (.2402265f + x * .0555041f)));
}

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
    // Phase 5b: the mod envelope, linear up over attack, then down exp(-t / (decay / 3)).
    menv_ = envT_ < g.menvA ? envT_ / g.menvA : std::exp(-(envT_ - g.menvA) * 3.f / g.menvD);
    float cut = g.cutoff, res = g.res, cut2 = g.cutoff2;
    ob_ = g.ob;
    pmul_ = 1.f; ampT_ = 1.f;
    // The same ranges as the LFOs at depth 1. On amp, + opens from 1 - amount, - dips and swells back.
    const float* a = g.envTo;
    if (a[0] != 0.f) cut = clampf(cut * exp2Lfo(3.f * a[0] * menv_), 20.f, 18000.f);
    if (a[1] != 0.f) res = clampf(res + 12.f * a[1] * menv_, 0.f, 24.f);
    if (a[2] != 0.f) cut2 = clampf(cut2 * exp2Lfo(3.f * a[2] * menv_), 20.f, 18000.f);
    if (a[3] != 0.f) ob_.morph = clampf(ob_.morph + .5f * a[3] * menv_, 0.f, 1.f);
    if (a[4] != 0.f) pmul_ = exp2Lfo(a[4] * menv_);  // ±12 semitones
    if (a[5] != 0.f) ampT_ = std::fmax(0.f, 1.f + a[5] * menv_ - std::fmax(0.f, a[5]));
    // Phase 9: per-note expression. Pressure moves the cutoff up to ±3 octaves, timbre Osc B's morph.
    if (xBend != 0.f) pmul_ *= std::pow(2.f, xBend / 12.f);
    if (xPress != 0.f) cut = clampf(cut * std::pow(2.f, 3.f * g.xPressAmt * xPress), 20.f, 18000.f);
    if (xTimbre != 0.f) ob_.morph = clampf(ob_.morph + g.xTimbreAmt * xTimbre, 0.f, 1.f);
    fc_ = cut + envDelta_ * e;
    f1_.set(g.type1, clampf(fc_, 20.f, g.sr * .45f), res, rate);
    if (g.type2 >= 0) {
        // Filter 2's envelope: up to 5 octaves above its cutoff, the same shape as Filter 1's.
        fc2_ = cut2 * std::pow(2.f, g.env2 * 5.f * e);
        f2_.set(g.type2, clampf(fc2_, 20.f, g.sr * .45f), g.res2, rate);
    }
    ampFor(g);
    if (ob_.level > 0.f) oscb_.control(hz_ * pmul_, g.sr, ob_);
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

    const float hz = hz_ * g.pitchMul * pmul_;
    const double dt = hz / g.sr;
    float x;
    if (g.square) {
        double t2 = phase_ + .5; if (t2 >= 1.0) t2 -= 1.0;
        x = (phase_ < .5 ? 1.f : -1.f) + polyblep(phase_, dt) - polyblep(t2, dt);
    } else {
        x = float(2.0 * phase_ - 1.0) - polyblep(phase_, dt);
    }
    phase_ += dt; if (phase_ >= 1.0) phase_ -= 1.0;
    x *= g.levelA;
    if (ob_.level > 0.f) x += ob_.level * oscb_.render(hz, g.sr, ob_);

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
    if (ampG_ != ampT_) { ampG_ = ampT_ + (ampG_ - ampT_) * .995f; outv *= ampG_; }  // mod env on amp, glided (~4 ms)
    else if (ampG_ != 1.f) outv *= ampG_;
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
    cutS_ = jump ? cut : cut + (cutS_ - cut) * c;
    resS_ = jump ? res : res + (resS_ - res) * c;
    const float k0 = g_.driveK;
    g_.driveK = k + (g_.driveK - k) * c;
    if (jump || g_.driveK != k0) g_.driveNorm = 1.f / std::tanh(g_.driveK);
    g_.square = p_[kOscWave] >= .5f;
    g_.type1 = choiceOf(p_[kFilterModel]);
    g_.type2 = choiceOf(p_[kFilter2Type]) - 1;
    cut2S_ = p_[kFilter2Cutoff] + (cut2S_ - p_[kFilter2Cutoff]) * c;
    g_.res2 = p_[kFilter2Res] + (g_.res2 - p_[kFilter2Res]) * c;
    g_.env2 = p_[kFilter2Env];
    g_.routing = choiceOf(p_[kFilter2Routing]);
    g_.morph = p_[kFilter2Morph] + (g_.morph - p_[kFilter2Morph]) * c;
    g_.os = 1 << choiceOf(p_[kFilterOversample]);
    g_.attack = p_[kAmpAttack];
    g_.decay = p_[kAmpDecay];
    g_.sustain = p_[kAmpSustain];
    g_.release = p_[kAmpRelease];
    g_.menvA = p_[kMenvAttack];
    g_.menvD = p_[kMenvDecay];
    g_.xPressAmt = p_[kMpePressure];
    g_.xTimbreAmt = p_[kMpeTimbre];
    for (float& a : g_.envTo) a = 0.f;
    g_.envTo[choiceOf(p_[kMenvDest])] += p_[kMenvAmount];
    // Osc levels and the engine knobs glide like the filter, so they never click.
    const float la = p_[kOscLevel] / .8f;
    g_.levelA = la + (g_.levelA - la) * c;
    OscbShared& ob = g_.ob;
    const int engine = choiceOf(p_[kOscbEngine]);
    if (engine != ob.engine) { ob.engine = engine; ob.level = 0.f; }  // a new engine fades in
    ob.table = choiceOf(p_[kOscbTable]);
    ob.source = choiceOf(p_[kOscbSource]);
    obMorphS_ = p_[kOscbMorph] + (obMorphS_ - p_[kOscbMorph]) * c;
    ob.shape = p_[kOscbShape] + (ob.shape - p_[kOscbShape]) * c;
    ob.tuneRatio = std::pow(2.f, std::round(p_[kOscbTune]) / 12.f);
    const float lb = p_[kOscbLevel];
    ob.level = lb + (ob.level - lb) * c;
    if (ob.level < 1e-4f && lb == 0.f) ob.level = 0.f;
    stepLfos();
    // phase 7: the effects, at control rate
    ins_[0].set(choiceOf(p_[kIns1Type]), p_[kIns1A], p_[kIns1B], p_[kIns1Mix], g_.sr);
    ins_[1].set(choiceOf(p_[kIns2Type]), p_[kIns2A], p_[kIns2B], p_[kIns2Mix], g_.sr);
    send_.set(choiceOf(p_[kSendType]), p_[kSendA], p_[kSendB], p_[kSendTone], p_[kSeqTempo], g_.sr);
    sendLevel_ = p_[kSendLevel];
}

// LFO k's shape at phase ph (0..1), -1..1.
static float lfoShape(int shape, double ph, float held) {
    switch (shape) {
        case 1: return float(ph < .5 ? 4.0 * ph - 1.0 : 3.0 - 4.0 * ph);  // triangle
        case 2: return float(1.0 - 2.0 * ph);                              // saw (falls)
        case 3: return ph < .5 ? 1.f : -1.f;                               // square
        case 4: return held;                                               // random: a new value every cycle
        default: return sineLfo(ph);                                       // sine
    }
}

void Engine::stepLfos() {
    // Each destination's offset at depth 1: cutoff and cutoff2 ±3 octaves,
    // res ±12 dB, morph ±0.5, pitch ±12 semitones, amp down to silence.
    float cutOct = 0.f, cut2Oct = 0.f, resAdd = 0.f, morphAdd = 0.f, semis = 0.f, ampMul = 1.f;
    static const Param kRate[2] = {kModRate, kMod2Rate}, kDepth[2] = {kModDepth, kMod2Depth},
                         kShape[2] = {kModShape, kMod2Shape}, kDest[2] = {kModDest, kMod2Dest};
    for (int k = 0; k < 2; ++k) {
        Lfo& l = lfo_[k];
        l.phase += double(p_[kRate[k]]) * kControlRate / g_.sr;
        if (l.phase >= 1.0) {
            l.phase -= std::floor(l.phase);
            rnd_ = rnd_ * 1664525u + 1013904223u;
            l.held = float(rnd_ >> 8) / float(1u << 24) * 2.f - 1.f;
        }
        l.value = lfoShape(choiceOf(p_[kShape[k]]), l.phase, l.held);
        const float d = p_[kDepth[k]], m = l.value * d;
        if (d <= 0.f) continue;
        switch (choiceOf(p_[kDest[k]])) {
            case 0: cutOct += 3.f * m; break;
            case 1: resAdd += 12.f * m; break;
            case 2: cut2Oct += 3.f * m; break;
            case 3: morphAdd += .5f * m; break;
            case 4: semis += 12.f * m; break;
            default: ampMul *= 1.f - d * (.5f - .5f * l.value); break;  // 1 at the top, 1 - depth at the bottom
        }
    }
    // LFO 3 has no route of its own: it moves things only through the matrix.
    {
        Lfo& l = lfo_[2];
        l.phase += double(p_[kMod3Rate]) * kControlRate / g_.sr;
        if (l.phase >= 1.0) {
            l.phase -= std::floor(l.phase);
            rnd_ = rnd_ * 1664525u + 1013904223u;
            l.held = float(rnd_ >> 8) / float(1u << 24) * 2.f - 1.f;
        }
        l.value = lfoShape(choiceOf(p_[kMod3Shape]), l.phase, l.held);
    }
    // Phase 5c: the matrix. Eight routes, source x amount onto a destination.
    // LFOs are bipolar (-1..1), macros unipolar (0..1); the envelope is per voice,
    // so its routes are handed to the voices through g_.envTo (see smooth()).
    static const Param kMx[8][3] = {{kMx1Src, kMx1Dest, kMx1Amount}, {kMx2Src, kMx2Dest, kMx2Amount},
        {kMx3Src, kMx3Dest, kMx3Amount}, {kMx4Src, kMx4Dest, kMx4Amount}, {kMx5Src, kMx5Dest, kMx5Amount},
        {kMx6Src, kMx6Dest, kMx6Amount}, {kMx7Src, kMx7Dest, kMx7Amount}, {kMx8Src, kMx8Dest, kMx8Amount}};
    static const Param kMacro[4] = {kMacro1, kMacro2, kMacro3, kMacro4};
    for (const auto& r : kMx) {
        const int src = choiceOf(p_[r[0]]);
        const float amt = p_[r[2]];
        if (src == 0 || amt == 0.f) continue;
        const int dest = choiceOf(p_[r[1]]);
        if (src == 4) { g_.envTo[dest] += amt; continue; }
        // LFOs are bipolar; macros and the step value (phase 6) count 0..1.
        const float uni = src == 9 ? stepMod_ : src >= 5 ? p_[kMacro[src - 5]] : 0.f;
        const float x = src <= 3 ? lfo_[src - 1].value : uni * 2.f - 1.f;  // as bipolar
        const float u = src <= 3 ? .5f + .5f * x : uni;                    // as 0..1
        const float m = src <= 3 ? amt * x : amt * u;
        switch (dest) {
            case 0: cutOct += 3.f * m; break;
            case 1: resAdd += 12.f * m; break;
            case 2: cut2Oct += 3.f * m; break;
            case 3: morphAdd += .5f * m; break;
            case 4: semis += 12.f * m; break;
            default: ampMul *= amt > 0.f ? 1.f - amt * (1.f - u) : 1.f + amt * u; break;
        }
    }
    g_.cutoff = clampf(cutS_ * exp2Lfo(cutOct), 20.f, 18000.f);
    g_.res = clampf(resS_ + resAdd, 0.f, 24.f);
    g_.cutoff2 = clampf(cut2S_ * exp2Lfo(cut2Oct), 20.f, 18000.f);
    g_.ob.morph = clampf(obMorphS_ + morphAdd, 0.f, 1.f);
    g_.pitchMul = exp2Lfo(semis / 12.f);
    ampTarget_ = ampMul;
}

void Engine::trigger0(float hz, float accent, float glideSeconds) {
    Voice& v = v_[0];
    lastVoice_ = 0;
    if (glideSeconds > 0.f) { v.glide(hz, int(glideSeconds * g_.sr)); return; }
    v.start(hz, peakFor(accent), accent, p_[kFilterEnv], p_[kFilterDecay], g_);
}

void Engine::noteOn(int midi) {
    if (arpMode() != 0) {  // the arpeggiator plays the held keys in time instead
        for (int i = 0; i < arpN_; ++i) if (arpHeld_[i] == midi) return;
        if (arpN_ == kMaxHeld) return;
        if (arpN_ == 0) { arpIdx_ = 0; arpPos_ = arpLen_ = 1.0; }  // the first key starts it at once
        arpHeld_[arpN_++] = midi;
        return;
    }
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
    v_[pick].xBend = v_[pick].xPress = v_[pick].xTimbre = 0.f;  // the shell sends the channel's state after noteOn
    v_[pick].steal(hz, peakFor(0.f), 0.f, p_[kFilterEnv], p_[kFilterDecay], midi, ++order_, g_);
    lastVoice_ = pick;
}

void Engine::noteExpression(int midi, int kind, float value) {
    auto set = [&](Voice& v) {
        if (kind == 0) v.xBend = clampf(value, -96.f, 96.f);
        else if (kind == 1) v.xPress = clampf(value, 0.f, 1.f);
        else if (kind == 2) v.xTimbre = clampf(value, 0.f, 1.f) - .5f;
    };
    if (!poly()) {  // mono: the key that sounds owns voice 0
        if (heldN_ > 0 && held_[heldN_ - 1] == midi) set(v_[0]);
        return;
    }
    for (int i = 1; i < kVoices; ++i) if (v_[i].midi == midi) set(v_[i]);
}

void Engine::noteOff(int midi) {
    if (arpN_ > 0) {
        int k = 0;
        for (int i = 0; i < arpN_; ++i) if (arpHeld_[i] != midi) arpHeld_[k++] = arpHeld_[i];
        if (k != arpN_) { arpN_ = k; if (arpN_ == 0) { v_[1].release(g_); arpGateOff_ = -1.0; } return; }
    }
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
    arpN_ = 0;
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
    // Phase 6: swing makes even steps longer and odd steps shorter by the same
    // amount, so the off-beat 16ths land late and the bar keeps its length.
    const double base = g_.sr * 60.0 / p_[kSeqTempo] / 4.0;
    const double sw = p_[kSeqSwing];
    samplesPerStep_ = sw > 0.0 ? base * (step_ % 2 == 0 ? 1.0 + sw : 1.0 - sw) : base;
    const Step& s = pattern_[step_];
    lastStep_ = step_;
    ++stepCount_;
    stepMod_ = s.mod;
    ratchetLeft_ = 0;
    bool on = s.gate;
    if (on && s.prob < 100) {  // a fixed-seed roll, so a pattern plays the same way from Play
        seqRnd_ = seqRnd_ * 1664525u + 1013904223u;
        on = int((seqRnd_ >> 8) % 100u) < s.prob;
    }
    if (!on) {
        v_[0].release(g_);
        prevSlide_ = false;
        lastAccent_ = false;
        gateOff_ = -1.0;
    } else {
        const float accent = s.accent ? p_[kAmpAccent] : 0.f;
        const float glide = prevSlide_ ? float(base * .55 / g_.sr) : 0.f;
        trigger0(hzForSemis(float(s.note)), accent, glide);
        lastAccent_ = s.accent;
        gateOff_ = s.slide ? -1.0 : base * .62;
        prevSlide_ = s.slide;
        if (s.ratchet > 1) {  // the step split in equal hits, each with a short gate; no slide out of it
            ratchetLen_ = samplesPerStep_ / s.ratchet;
            ratchetLeft_ = s.ratchet - 1;
            ratchetPos_ = ratchetLen_;
            ratchetHz_ = hzForSemis(float(s.note));
            ratchetAcc_ = accent;
            gateOff_ = ratchetLen_ * .6;
            prevSlide_ = false;
        }
    }
    step_ = (step_ + 1) % kSteps;
}

/* ---------------- phase 6: the arpeggiator ---------------- */

int Engine::arpMode() const { return choiceOf(p_[kArpMode]); }

// Held keys -> the next note. up / down / updown use the keys sorted by pitch,
// played keeps the order they were pressed in; octaves repeat the run higher.
void Engine::arpStep() {
    int keys[kMaxHeld];
    const int n = arpN_;
    for (int i = 0; i < n; ++i) keys[i] = arpHeld_[i];
    const int mode = arpMode();
    if (mode != 5)  // insertion sort: a few keys, and the standalone WASM has no libc++
        for (int i = 1; i < n; ++i) { const int x = keys[i]; int j = i; for (; j > 0 && keys[j - 1] > x; --j) keys[j] = keys[j - 1]; keys[j] = x; }
    const int oct = int(std::lround(p_[kArpOctaves]));
    const int len = n * oct;
    int k;
    if (mode == 4) { seqRnd_ = seqRnd_ * 1664525u + 1013904223u; k = int((seqRnd_ >> 8) % uint32_t(len)); }
    else if (mode == 3 && len > 1) {  // up then down, the ends not repeated
        const int cyc = 2 * len - 2, j = arpIdx_ % cyc;
        k = j < len ? j : cyc - j;
    } else {
        k = arpIdx_ % len;
        if (mode == 2) k = len - 1 - k;
    }
    ++arpIdx_;
    const int midi = keys[k % n] + 12 * (k / n);
    Voice& v = v_[1];
    v.start(hzForSemis(float(midi - 33)), peakFor(0.f), 0.f, p_[kFilterEnv], p_[kFilterDecay], g_);
    v.midi = -2;  // the arp's voice, not a key's
    lastVoice_ = 1;
    arpGateOff_ = arpLen_ * p_[kArpGate];
}

void Engine::process(float* out, int n) { process(out, nullptr, n); }

void Engine::process(float* outL, float* outR, int n) {
    const float volTarget = .5f * p_[kAmpVolume];
    for (int i = 0; i < n; ++i) {
        if (playing_) {
            if (gateOff_ >= 0.0 && stepPos_ >= gateOff_) { v_[0].release(g_); gateOff_ = -1.0; }
            if (ratchetLeft_ > 0 && stepPos_ >= ratchetPos_) {
                trigger0(ratchetHz_, ratchetAcc_, 0.f);
                gateOff_ = ratchetPos_ + ratchetLen_ * .6;
                ratchetPos_ += ratchetLen_;
                --ratchetLeft_;
            }
            if (stepPos_ >= samplesPerStep_) { stepPos_ -= samplesPerStep_; startStep(); }
            stepPos_ += 1.0;
        }
        if (arpN_ > 0) {
            if (arpMode() == 0) { arpN_ = 0; v_[1].release(g_); }  // switched off while keys are held
            else {
                if (arpGateOff_ >= 0.0 && arpPos_ >= arpGateOff_) { v_[1].release(g_); arpGateOff_ = -1.0; }
                if (arpPos_ >= arpLen_) {
                    static const double kDiv[3] = {2.0, 4.0, 8.0};  // 1/8, 1/16, 1/32
                    arpLen_ = g_.sr * 60.0 / p_[kSeqTempo] / kDiv[choiceOf(p_[kArpRate])];
                    arpPos_ = 0.0;
                    arpStep();
                }
                arpPos_ += 1.0;
            }
        }
        if (ctrl_-- <= 0) {
            smooth(false);
            for (Voice& v : v_) if (v.active()) v.updateFilter(g_);
            if (!v_[lastVoice_].active()) v_[lastVoice_].updateFilter(g_);  // keeps the face's cutoff live
            ctrl_ = kControlRate - 1;
        }
        volume_ = volTarget + (volume_ - volTarget) * volCoef_;
        amp_ = ampTarget_ + (amp_ - ampTarget_) * volCoef_;
        float sum = 0.f;
        for (Voice& v : v_) sum += v.render(g_);
        float l = sum * volume_ * amp_, r = l;
        // phase 7: inserts in series, then the send's return added (its tail rings on after Send goes to 0)
        if (ins_[0].type() > 0) ins_[0].process(l, r);
        if (ins_[1].type() > 0) ins_[1].process(l, r);
        float sl, sr;
        send_.process(.5f * (l + r) * sendLevel_, sl, sr);
        l += sl; r += sr;
        outL[i] = l;
        if (outR) outR[i] = r;
    }
}

}  // namespace ae
