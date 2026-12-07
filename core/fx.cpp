#include "fx.h"
#include <cmath>

namespace ae {
namespace {

constexpr double kPi = 3.14159265358979323846;
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }
inline float onePole(float hz, float sr) { return 1.f - std::exp(-2.f * float(kPi) * hz / sr); }  // y += c (x - y)

// RBJ shelves, slope 1. gainDb > 0 lifts.
void shelf(float* c, bool high, float fc, float gainDb, float sr) {
    const double A = std::pow(10.0, gainDb / 40.0), w0 = 2.0 * kPi * fc / sr;
    const double cw = std::cos(w0), sw = std::sin(w0), al = sw / 2.0 * std::sqrt(2.0), sa = 2.0 * std::sqrt(A) * al;
    double b0, b1, b2, a0, a1, a2;
    if (!high) {
        b0 = A * ((A + 1) - (A - 1) * cw + sa); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - sa);
        a0 = (A + 1) + (A - 1) * cw + sa;       a1 = -2 * ((A - 1) + (A + 1) * cw);    a2 = (A + 1) + (A - 1) * cw - sa;
    } else {
        b0 = A * ((A + 1) + (A - 1) * cw + sa); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - sa);
        a0 = (A + 1) - (A - 1) * cw + sa;       a1 = 2 * ((A - 1) - (A + 1) * cw);      a2 = (A + 1) - (A - 1) * cw - sa;
    }
    c[0] = float(b0 / a0); c[1] = float(b1 / a0); c[2] = float(b2 / a0); c[3] = float(a1 / a0); c[4] = float(a2 / a0);
}

// Reverb line lengths at Size 1 (ms): no two share a factor, so the echoes do not line up.
const float kLineMs[8] = {31.3f, 37.1f, 41.9f, 43.7f, 47.3f, 53.9f, 59.3f, 67.1f};

}  // namespace

/* ---------------- inserts ---------------- */

void Insert::reset() {
    tl_ = tr_ = 0.f;
    for (float& v : cl_) v = 0.f;
    for (float& v : cr_) v = 0.f;
    cw_ = 0; cph_ = 0.0;
    for (Bq& b : ls_) b.z1 = b.z2 = 0.f;
    for (Bq& b : hs_) b.z1 = b.z2 = 0.f;
    env_ = 0.f; hl_ = hr_ = 0.f; cnt_ = 0;
}

void Insert::set(int type, float a, float b, float mix, float sr) {
    if (type != type_) { reset(); type_ = type; }
    sr_ = sr;
    mix_ = mix;
    switch (type) {
        case kInsDrive:
            pre_ = 1.f + 39.f * a * a;                 // A: drive, 1 .. 40 times into tanh
            post_ = 1.f / std::sqrt(pre_);             // keeps the level about even
            toneC_ = onePole(800.f * std::exp2(4.5f * b), sr);  // B: tone, 800 Hz .. 18 kHz
            break;
        case kInsChorus:
            cinc_ = (.1 + 4.9 * double(a) * a) / sr;   // A: rate, 0.1 .. 5 Hz
            cbase_ = .012f * sr;                       // 12 ms
            cdepth_ = (.0005f + .0055f * b) * sr;      // B: depth, ±0.5 .. 6 ms
            break;
        case kInsEq: {
            float c[5];
            shelf(c, false, 120.f, (a - .5f) * 24.f, sr);  // A: low, -12 .. +12 dB (0.5 flat)
            for (Bq& q : ls_) { q.b0 = c[0]; q.b1 = c[1]; q.b2 = c[2]; q.a1 = c[3]; q.a2 = c[4]; }
            shelf(c, true, 6000.f, (b - .5f) * 24.f, sr);  // B: high
            for (Bq& q : hs_) { q.b0 = c[0]; q.b1 = c[1]; q.b2 = c[2]; q.a1 = c[3]; q.a2 = c[4]; }
            break;
        }
        case kInsComp: {
            thr_ = -40.f * a;                          // A: threshold, 0 .. -40 dB
            const float ratio = 1.f + 19.f * b;        // B: ratio, 1 .. 20
            slope_ = 1.f - 1.f / ratio;
            atk_ = onePole(1.f / .005f / (2.f * float(kPi)), sr);  // about 5 ms
            rel_ = onePole(1.f / .12f / (2.f * float(kPi)), sr);   // about 120 ms
            makeup_ = std::pow(10.f, -thr_ * slope_ * .5f / 20.f);  // half the gain lost at 0 dB in
            break;
        }
        case kInsCrush:
            levels_ = std::exp2(15.f - 13.f * a);      // A: 16 bits .. 3 bits
            hold_ = 1 + int(b * 31.f + .5f);           // B: rate divided by 1 .. 32
            break;
        default: break;
    }
}

void Insert::process(float& l, float& r) {
    const float dl = l, dr = r;
    float wl = l, wr = r;
    switch (type_) {
        case kInsDrive:
            wl = std::tanh(pre_ * l) * post_; wr = std::tanh(pre_ * r) * post_;
            tl_ += toneC_ * (wl - tl_); tr_ += toneC_ * (wr - tr_);
            wl = tl_; wr = tr_;
            break;
        case kInsChorus: {
            cl_[cw_] = l; cr_[cw_] = r;
            cph_ += cinc_; if (cph_ >= 1.0) cph_ -= 1.0;
            auto tap = [&](const float* buf, double ph) {
                const float d = cbase_ + cdepth_ * float(std::sin(2.0 * kPi * ph));
                float p = float(cw_) - d; if (p < 0.f) p += float(kChMax);
                const int i0 = int(p), i1 = i0 + 1 < kChMax ? i0 + 1 : 0;
                return buf[i0] + (buf[i1] - buf[i0]) * (p - float(i0));
            };
            wl = tap(cl_, cph_);
            wr = tap(cr_, cph_ + .25 >= 1.0 ? cph_ - .75 : cph_ + .25);
            if (++cw_ >= kChMax) cw_ = 0;
            break;
        }
        case kInsEq:
            wl = hs_[0].run(ls_[0].run(l)); wr = hs_[1].run(ls_[1].run(r));
            break;
        case kInsComp: {
            const float peak = std::fmax(std::fabs(l), std::fabs(r));
            env_ += (peak > env_ ? atk_ : rel_) * (peak - env_);
            const float lvl = 20.f * std::log10(env_ + 1e-9f);
            const float gDb = lvl > thr_ ? (thr_ - lvl) * slope_ : 0.f;
            const float g = std::pow(10.f, gDb / 20.f) * makeup_;
            wl = l * g; wr = r * g;
            break;
        }
        case kInsCrush:
            if (cnt_ <= 0) {
                hl_ = std::round(l * levels_) / levels_; hr_ = std::round(r * levels_) / levels_;
                cnt_ = hold_;
            }
            --cnt_;
            wl = hl_; wr = hr_;
            break;
        default: return;
    }
    l = dl + (wl - dl) * mix_;
    r = dr + (wr - dr) * mix_;
}

/* ---------------- send ---------------- */

void Send::reset() {
    for (auto& ln : line_) for (float& v : ln) v = 0.f;
    for (float& v : lp_) v = 0.f;
    w_ = 0;
    for (float& v : dl_) v = 0.f;
    for (float& v : dr_) v = 0.f;
    dw_ = 0; fl_ = fr_ = 0.f;
}

void Send::set(int type, float a, float b, float tone, float bpm, float sr) {
    if (type != type_) { reset(); type_ = type; dlen_ = -1.f; }
    sr_ = sr;
    if (type == kSendDelay) {
        // A picks the note value: 1/16, 1/8, dotted 1/8, 1/4, dotted 1/4, 1/2.
        static const float kBeats[6] = {.25f, .5f, .75f, 1.f, 1.5f, 2.f};
        const int k = int(a * 5.f + .5f);
        dtarget_ = clampf(kBeats[k] * 60.f / bpm * sr, 16.f, float(kDelMax - 4));
        if (dlen_ < 0.f) dlen_ = dtarget_;
        fb_ = .95f * b;                                       // B: feedback
        dtone_ = onePole(600.f * std::exp2(5.f * tone), sr);  // Tone: 600 Hz .. 19 kHz in the loop
    } else {
        const float size = .3f + .7f * a;                     // A: size
        const float rt60 = .3f * std::pow(40.f, b);           // B: decay, 0.3 .. 12 s
        for (int i = 0; i < kLines; ++i) {
            len_[i] = int(kLineMs[i] * .001f * size * sr);
            if (len_[i] > kLineMax - 1) len_[i] = kLineMax - 1;
            g_[i] = std::pow(10.f, -3.f * float(len_[i]) / (sr * rt60));
        }
        damp_ = onePole(1500.f * std::exp2(3.5f * tone), sr);  // Tone: 1.5 .. 17 kHz in the loop
    }
}

void Send::process(float in, float& l, float& r) {
    if (type_ == kSendDelay) {
        // dlen glides to a new time, so turning A bends the pitch of the repeats instead of clicking
        dlen_ += (dtarget_ - dlen_) * .0005f;
        float p = float(dw_) - dlen_; if (p < 0.f) p += float(kDelMax);
        const int i0 = int(p), i1 = i0 + 1 < kDelMax ? i0 + 1 : 0;
        const float t = p - float(i0);
        const float yl = dl_[i0] + (dl_[i1] - dl_[i0]) * t, yr = dr_[i0] + (dr_[i1] - dr_[i0]) * t;
        fl_ += dtone_ * (yl - fl_); fr_ += dtone_ * (yr - fr_);
        dl_[dw_] = in + fb_ * fr_;  // ping-pong: left feeds right and right feeds left
        dr_[dw_] = fb_ * fl_;
        if (++dw_ >= kDelMax) dw_ = 0;
        l = yl; r = yr;
        return;
    }
    // FDN: read the eight lines, damp, mix with a Hadamard matrix, write back with the input.
    float x[kLines];
    for (int i = 0; i < kLines; ++i) {
        int p = w_ - len_[i]; if (p < 0) p += kLineMax;
        lp_[i] += damp_ * (line_[i][p] - lp_[i]);
        x[i] = lp_[i];
    }
    l = .35f * (x[0] + x[2] + x[4] + x[6]);
    r = .35f * (x[1] + x[3] + x[5] + x[7]);
    for (int h = 1; h < kLines; h <<= 1)  // fast Walsh-Hadamard, then 1/sqrt(8)
        for (int i = 0; i < kLines; i += 2 * h)
            for (int j = i; j < i + h; ++j) { const float u = x[j], v = x[j + h]; x[j] = u + v; x[j + h] = u - v; }
    for (int i = 0; i < kLines; ++i) line_[i][w_] = x[i] * .35355339f * g_[i] + (i & 1 ? -in : in) * .5f;
    if (++w_ >= kLineMax) w_ = 0;
}

}  // namespace ae
