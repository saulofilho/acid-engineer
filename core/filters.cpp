#include "filters.h"
#include <cmath>

namespace ae {
namespace {

constexpr double kPi = 3.14159265358979323846;
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }
// Cheap tanh for the ladder's feedback path (exact enough, monotonic, ±1 beyond ±3).
inline float softClip(float x) {
    if (x > 3.f) return 1.f;
    if (x < -3.f) return -1.f;
    const float x2 = x * x;
    return x * (27.f + x2) / (27.f + 9.f * x2);
}

float gHb[Halfband::kTaps];
bool gHbBuilt = false;

double besselI0(double x) {  // the Kaiser window's I0, by its series
    double sum = 1.0, term = 1.0;
    for (int k = 1; k < 30; ++k) { term *= (x / (2.0 * k)) * (x / (2.0 * k)); sum += term; }
    return sum;
}

}  // namespace

// a, e, i, o, u: first three formants (Hz), averaged adult values.
const float kFormants[5][3] = {{730, 1090, 2440}, {530, 1840, 2480}, {270, 2290, 3010}, {570, 840, 2410}, {300, 870, 2240}};

float formantPos(float fc) {
    // 60 Hz .. 3 kHz (Filter 1's cutoff range) spans the five vowels.
    const float t = std::log(clampf(fc, 60.f, 3000.f) / 60.f) / std::log(50.f);
    return 4.f * t;
}

/* ---------------- Filter ---------------- */

void Filter::reset() {
    z1_ = z2_ = 0.f;
    for (float& s : s_) s = 0.f;
    for (Svf& v : sv_) v.ic1 = v.ic2 = 0.f;
    for (float& b : buf_) b = 0.f;
    w_ = 0;
}

void Filter::Svf::set(float g, float kk) {
    k = kk;
    a1 = 1.f / (1.f + g * (g + k));
    a2 = g * a1;
    a3 = g * a2;
}

void Filter::Svf::tick(float x, float& bp, float& lp) {
    const float v3 = x - ic2;
    const float v1 = a1 * ic1 + a2 * v3;
    const float v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2.f * v1 - ic1;
    ic2 = 2.f * v2 - ic2;
    bp = v1; lp = v2;
}

void Filter::set(int type, float fcIn, float resDb, float rate) {
    if (type != type_) { reset(); type_ = type; }
    const float fc = clampf(fcIn, 20.f, rate * .45f);
    switch (type) {
        case kFtLadder: {
            const float wc = std::tan(float(kPi) * fc / rate);
            G_ = wc / (1.f + wc);
            beta_ = 1.f / (1.f + wc);
            k_ = 3.88f * resDb / 24.f;  // 0..24 dB -> feedback 0..3.88 (rings near the top)
            break;
        }
        case kFtLowpass: case kFtHighpass: case kFtBandpass: case kFtNotch: {
            // Q = 0.707 (flat) at 0 dB, about 11 at 24 dB.
            const float q = .70710678f * std::pow(10.f, resDb / 20.f);
            sv_[0].set(std::tan(float(kPi) * fc / rate), 1.f / q);
            break;
        }
        case kFtComb: {
            // One period of the cutoff, and feedback from Res; the gain keeps
            // a broadband signal at about the same loudness as the feedback grows.
            delay_ = clampf(rate / fc, 2.f, float(kCombMax - 2));
            fb_ = .985f * resDb / 24.f;
            cgain_ = std::sqrt(1.f - fb_ * fb_);
            break;
        }
        case kFtFormant: {
            const float p = formantPos(fcIn);
            const int a = p >= 4.f ? 3 : int(p);
            const float t = p - float(a);
            const float q = 2.f * std::pow(10.f, resDb / 40.f);  // 2 .. 8
            static const float kGain[3] = {1.f, .6f, .35f};
            for (int i = 0; i < 3; ++i) {
                const float f = clampf(kFormants[a][i] + (kFormants[a + 1][i] - kFormants[a][i]) * t, 50.f, rate * .45f);
                sv_[i].set(std::tan(float(kPi) * f / rate), 1.f / q);
                fgain_[i] = kGain[i] * 1.6f;
            }
            break;
        }
        default: {  // 2-pole RBJ lowpass; Q in dB as Web Audio's lowpass
            const double w0 = 2.0 * kPi * fc / rate;
            const double q = std::pow(10.0, resDb / 20.0);
            const double cw = std::cos(w0), alpha = std::sin(w0) / (2.0 * q), a0 = 1.0 + alpha;
            b0_ = float((1.0 - cw) / 2.0 / a0);
            b1_ = float((1.0 - cw) / a0);
            b2_ = b0_;
            a1_ = float(-2.0 * cw / a0);
            a2_ = float((1.0 - alpha) / a0);
        }
    }
}

float Filter::process(float x) {
    switch (type_) {
        case kFtLadder: {
            // y4 = G^4 u + S, with S from the stage states; solve for u, then saturate it.
            const float G = G_, b = beta_;
            const float S = G * G * G * b * s_[0] + G * G * b * s_[1] + G * b * s_[2] + b * s_[3];
            const float G4 = G * G * G * G;
            float u = softClip(((1.f + .5f * k_) * x - k_ * S) / (1.f + k_ * G4));
            for (float& s : s_) { const float v = (u - s) * G; u = v + s; s = u + v; }
            return u;
        }
        case kFtLowpass: { float bp, lp; sv_[0].tick(x, bp, lp); return lp; }
        case kFtHighpass: { float bp, lp; sv_[0].tick(x, bp, lp); return x - sv_[0].k * bp - lp; }
        case kFtBandpass: { float bp, lp; sv_[0].tick(x, bp, lp); return sv_[0].k * bp; }
        case kFtNotch: { float bp, lp; sv_[0].tick(x, bp, lp); return x - sv_[0].k * bp; }
        case kFtComb: {
            float r = float(w_) - delay_;
            if (r < 0.f) r += float(kCombMax);
            const int i0 = int(r), i1 = i0 + 1 < kCombMax ? i0 + 1 : 0;
            const float d = buf_[i0] + (buf_[i1] - buf_[i0]) * (r - float(i0));
            const float y = x + fb_ * d;
            buf_[w_] = y;
            if (++w_ >= kCombMax) w_ = 0;
            return y * cgain_;
        }
        case kFtFormant: {
            float out = 0.f;
            for (int i = 0; i < 3; ++i) { float bp, lp; sv_[i].tick(x, bp, lp); out += fgain_[i] * sv_[i].k * bp; }
            return out;
        }
        default: {
            const float y = b0_ * x + z1_;
            z1_ = b1_ * x - a1_ * y + z2_;
            z2_ = b2_ * x - a2_ * y;
            return y;
        }
    }
}

/* ---------------- halfband 2x stage ---------------- */

void buildHalfband() {
    if (gHbBuilt) return;
    // Lowpass at a quarter of the high rate (the old Nyquist): 0.5 sinc(n/2), Kaiser beta 6.
    const int c = Halfband::kTaps / 2;
    const double beta = 6.0, i0b = besselI0(beta);
    double sum = 0.0;
    for (int j = 0; j < Halfband::kTaps; ++j) {
        const int n = j - c;
        const double sinc = n == 0 ? 1.0 : std::sin(kPi * n / 2.0) / (kPi * n / 2.0);
        const double r = double(n) / c;
        const double w = besselI0(beta * std::sqrt(1.0 - r * r)) / i0b;
        gHb[j] = float(.5 * sinc * w);
        sum += gHb[j];
    }
    for (float& h : gHb) h = float(h / sum);  // unity at DC
    gHbBuilt = true;
}

void Halfband::reset() {
    for (float& v : hu_) v = 0.f;
    for (float& v : hd_) v = 0.f;
    pu_ = pd_ = 0;
}

// Zero-stuff and filter, without multiplying the zeros: the even output uses
// the even taps, the odd output the odd ones (x2 for the stuffed zeros).
void Halfband::up(float x, float& y0, float& y1) {
    constexpr int N = kTaps / 2 + 1;
    pu_ = pu_ == 0 ? N - 1 : pu_ - 1;
    hu_[pu_] = x;
    float e = 0.f, o = 0.f;
    for (int i = 0; i < N; ++i) {
        const float xi = hu_[(pu_ + i) % N];  // x[n - i]
        e += gHb[2 * i] * xi;
        if (2 * i + 1 < kTaps) o += gHb[2 * i + 1] * xi;
    }
    y0 = 2.f * e;
    y1 = 2.f * o;
}

float Halfband::down(float x0, float x1) {
    pd_ = pd_ == 0 ? kTaps - 1 : pd_ - 1; hd_[pd_] = x0;
    pd_ = pd_ == 0 ? kTaps - 1 : pd_ - 1; hd_[pd_] = x1;
    float y = 0.f;
    for (int j = 0; j < kTaps; ++j) y += gHb[j] * hd_[(pd_ + j) % kTaps];
    return y;
}

}  // namespace ae
