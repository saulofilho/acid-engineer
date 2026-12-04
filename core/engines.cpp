#include "engines.h"
#include <cmath>

namespace ae {
namespace {

constexpr double kPiD = 3.14159265358979323846;
constexpr float kPiF = 3.14159265f;
constexpr int kSineSize = 4096;

float gSine[kSineSize + 1];
float gWt[kWtTables][kWtFrames][kWtLevels][kWtSize];
float gGrain[kGrainLen];
bool gBuilt = false;
double gRe[kWtSize], gIm[kWtSize], gTr[kWtSize], gTi[kWtSize], gCycle[kWtSize];

inline float lerpf(float a, float b, float t) { return a + (b - a) * t; }
inline float frac01(double x) { return float(x - std::floor(x)); }

// In-place radix-2 FFT (n a power of two). inverse = true also divides by n.
void fft(double* re, double* im, int n, bool inverse) {
    for (int i = 1, j = 0; i < n; ++i) {
        int bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { double t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (int len = 2; len <= n; len <<= 1) {
        const double ang = 2.0 * kPiD / len * (inverse ? 1.0 : -1.0), wr = std::cos(ang), wi = std::sin(ang);
        for (int i = 0; i < n; i += len) {
            double cr = 1.0, ci = 0.0;
            for (int k = 0; k < len / 2; ++k) {
                double* ar = re + i + k; double* ai = im + i + k;
                double* br = ar + len / 2; double* bi = ai + len / 2;
                const double vr = *br * cr - *bi * ci, vi = *br * ci + *bi * cr;
                *br = *ar - vr; *bi = *ai - vi; *ar += vr; *ai += vi;
                const double ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
            }
        }
    }
    if (inverse) for (int i = 0; i < n; ++i) { re[i] /= n; im[i] /= n; }
}

// One cycle (gCycle) -> 10 band-limited copies. Level L keeps harmonics 1..512>>L
// (DC goes too). All levels share the gain that puts level 0's peak at 1, so the
// loudness does not jump when a note moves between levels.
void mipmap(int table, int frame) {
    for (int i = 0; i < kWtSize; ++i) { gRe[i] = gCycle[i]; gIm[i] = 0.0; }
    fft(gRe, gIm, kWtSize, false);
    double gain = 1.0;
    for (int L = 0; L < kWtLevels; ++L) {
        const int maxH = (kWtSize / 2) >> L;
        for (int k = 0; k < kWtSize; ++k) {
            const int h = k <= kWtSize / 2 ? k : kWtSize - k;  // harmonic number of bin k
            const bool keep = h >= 1 && h <= maxH;
            gTr[k] = keep ? gRe[k] : 0.0;
            gTi[k] = keep ? gIm[k] : 0.0;
        }
        fft(gTr, gTi, kWtSize, true);
        if (L == 0) {
            double peak = 1e-9;
            for (int i = 0; i < kWtSize; ++i) peak = std::fmax(peak, std::fabs(gTr[i]));
            gain = 1.0 / peak;
        }
        for (int i = 0; i < kWtSize; ++i) gWt[table][frame][L][i] = float(gTr[i] * gain);
    }
}

// Five vowels as formant pairs (Hz): a, e, i, o, u.
const float kVowels[5][2] = {{730, 1090}, {530, 1840}, {270, 2290}, {570, 840}, {300, 870}};
void vowelAt(float p, float& f1, float& f2) {  // p in [0, 4]
    const int a = p >= 4.f ? 3 : int(p);
    const float t = p - float(a);
    f1 = lerpf(kVowels[a][0], kVowels[a + 1][0], t);
    f2 = lerpf(kVowels[a][1], kVowels[a + 1][1], t);
}
// Harmonic n's weight for a voice at fundamental f0 through formants f1, f2.
float formantGain(int n, float f0, float f1, float f2) {
    const float f = float(n) * f0;
    const float d1 = (f - f1) / (.35f * f1 + 60.f), d2 = (f - f2) / (.18f * f2 + 80.f);
    return (std::exp(-d1 * d1) + .7f * std::exp(-d2 * d2) + .04f) / std::sqrt(float(n));
}

void buildTables() {
    const int N = kWtSize;
    for (int f = 0; f < kWtFrames; ++f) {
        const double t = double(f) / (kWtFrames - 1);
        // 0 acid: saw -> square -> narrow pulse
        for (int i = 0; i < N; ++i) {
            const double x = double(i) / N, saw = 1.0 - 2.0 * x;
            if (t < .5) gCycle[i] = saw + (((x < .5) ? 1.0 : -1.0) - saw) * (2.0 * t);
            else gCycle[i] = x < .5 - (t - .5) * .8 ? 1.0 : -1.0;
        }
        mipmap(0, f);
        // 1 vowel: a sum of harmonics shaped by two formants, a -> e -> i -> o -> u
        float f1, f2;
        vowelAt(float(t) * 4.f, f1, f2);
        for (int i = 0; i < N; ++i) gCycle[i] = 0.0;
        for (int n = 1; n <= 120; ++n) {
            const double a = formantGain(n, 110.f, f1, f2);
            for (int i = 0; i < N; ++i) gCycle[i] += a * gSine[(uint32_t(n) * uint32_t(i) * uint32_t(kSineSize / N)) & (kSineSize - 1)];
        }
        mipmap(1, f);
        // 2 fold: a sine driven harder and harder into a sine-shaped folder
        for (int i = 0; i < N; ++i) gCycle[i] = std::sin(kPiD / 2.0 * std::sin(2.0 * kPiD * i / N) * (1.0 + 7.0 * t));
        mipmap(2, f);
        // 3 sync: a saw restarted by a master cycle; the slave runs 1..7 times as fast
        for (int i = 0; i < N; ++i) { const double s = double(i) / N * (1.0 + 6.0 * t); gCycle[i] = 1.0 - 2.0 * (s - std::floor(s)); }
        mipmap(3, f);
    }
}

// Two seconds of a voice-like tone at 110 Hz that walks through the five vowels,
// with a little vibrato and breath: the granular engine's source.
void buildGrainSource() {
    constexpr int kH = 100, kBlock = 64;
    float amp[kH + 1];
    double ph = 0.0;
    uint32_t r = 22222u;
    float peak = 1e-6f;
    for (int i0 = 0; i0 < kGrainLen; i0 += kBlock) {
        float f1, f2;
        vowelAt(4.f * float(i0) / float(kGrainLen), f1, f2);
        for (int n = 1; n <= kH; ++n) amp[n] = formantGain(n, kGrainRootHz, f1, f2);
        for (int i = i0; i < i0 + kBlock && i < kGrainLen; ++i) {
            const double t = double(i) / kGrainRate;
            ph += kGrainRootHz * (1.0 + .003 * std::sin(2.0 * kPiD * 5.0 * t)) / kGrainRate;
            ph -= std::floor(ph);
            float s = 0.f;
            for (int n = 1; n <= kH; ++n) s += amp[n] * sine01(uint32_t(frac01(ph * n) * 4294967295.0));
            r ^= r << 13; r ^= r >> 17; r ^= r << 5;
            s += .02f * (float(r >> 8) * (2.f / 16777216.f) - 1.f);
            gGrain[i] = s;
            peak = std::fmax(peak, std::fabs(s));
        }
    }
    for (float& s : gGrain) s *= .9f / peak;
}

// String, free bar and circular membrane: the mode frequency ratios.
float modeRatio(int i, float morph) {
    static const float kMembrane[OscB::kModes] = {1.000f, 1.594f, 2.136f, 2.296f, 2.653f, 2.918f, 3.156f, 3.501f,
                                                  3.600f, 3.652f, 4.060f, 4.154f, 4.601f, 4.832f, 4.903f, 5.131f};
    const float string = float(i + 1);
    const float b = i == 0 ? 4.73f : (float(i + 1) + .5f) * kPiF, bar = (b / 4.73f) * (b / 4.73f);
    const float membrane = kMembrane[i];
    // interpolate in log frequency: 0 string, .5 bar, 1 membrane
    if (morph < .5f) return std::exp(lerpf(std::log(string), std::log(bar), morph * 2.f));
    return std::exp(lerpf(std::log(bar), std::log(membrane), (morph - .5f) * 2.f));
}

constexpr float kGrainDensity = 35.f;  // grains per second
constexpr float kModalGain = 2.2f;     // brings a struck note near a saw's loudness
constexpr float kGrainGain = 3.4f;     // windowed, overlapping grains: back up to a saw's loudness

}  // namespace

float sine01(uint32_t p) {
    const uint32_t i = p >> 20;
    const float t = float(p & 0xFFFFFu) * (1.f / 1048576.f);
    return gSine[i] + (gSine[i + 1] - gSine[i]) * t;
}

void buildSources() {
    if (gBuilt) return;
    for (int i = 0; i <= kSineSize; ++i) gSine[i] = float(std::sin(2.0 * kPiD * i / kSineSize));
    buildTables();
    buildGrainSource();
    gBuilt = true;
}

int wtLevelFor(float hz, float sr) {
    int level = 0;
    while (level < kWtLevels - 1 && float((kWtSize / 2) >> level) * hz >= .5f * sr) ++level;
    return level;
}

float wtSample(int table, int frame, int level, int i) { return gWt[table][frame][level][i & (kWtSize - 1)]; }

float wtRead(int table, float frame, int level, float phase) {
    const int f0 = int(frame), f1 = f0 + 1 < kWtFrames ? f0 + 1 : f0;
    const float ft = frame - float(f0);
    const float idx = phase * kWtSize;
    const int i0 = int(idx) & (kWtSize - 1), i1 = (i0 + 1) & (kWtSize - 1);
    const float it = idx - std::floor(idx);
    const float* a = gWt[table][f0][level];
    const float* b = gWt[table][f1][level];
    return lerpf(lerpf(a[i0], a[i1], it), lerpf(b[i0], b[i1], it), ft);
}

/* ---------------- Osc B ---------------- */

void OscB::start(float hz, float accent, float sr, const OscbShared& s) {
    control(hz, sr, s);
    if (s.engine == kEngGranular) countdown_ = 0;
    if (s.engine == kEngModal) {
        // The strike: soft (long, dark burst) to hard (short click), harder on accents.
        const float hard = .45f + .5f * accent, vel = .7f + .3f * accent;
        burst_ = int(lerpf(6.f, .4f, hard) * .001f * sr);
        if (burst_ < 1) burst_ = 1;
        bdecay_ = std::pow(.001f, 1.f / float(burst_));
        benv_ = vel;
        bcoef_ = 1.f - std::exp(-2.f * kPiF * lerpf(500.f, 14000.f, hard * hard) / sr);
    }
}

void OscB::control(float hz, float sr, const OscbShared& s) {
    const float f0 = hz * s.tuneRatio;
    const bool changed = f0 != cHz_ || s.morph != cMorph_ || s.shape != cShape_ || s.engine != cEngine_;
    cHz_ = f0; cMorph_ = s.morph; cShape_ = s.shape; cEngine_ = s.engine;
    if (s.engine == kEngWavetable) { level_ = wtLevelFor(f0, sr); return; }
    if (!changed) return;
    if (s.engine == kEngHarmonic) {
        // Tilt -18..0 dB per octave; stretch B 0..0.004; partials past Nyquist are left out.
        const float tilt = -18.f + 18.f * s.morph, B = .004f * s.shape * s.shape;
        float sumSq = 0.f;
        hn_ = 0;
        for (int n = 1; n <= kPartials; ++n) {
            const float f = f0 * float(n) * std::sqrt(1.f + B * float(n * n));
            if (f >= .45f * sr) break;
            const float a = std::pow(float(n), tilt / 6.0206f);
            hamp_[hn_] = a;
            hinc_[hn_] = uint32_t(double(f) / sr * 4294967296.0);
            sumSq += a * a;
            ++hn_;
        }
        const float norm = sumSq > 0.f ? .816f / std::sqrt(sumSq) : 0.f;  // the RMS of a saw
        for (int i = 0; i < hn_; ++i) hamp_[i] *= norm;
    } else if (s.engine == kEngModal) {
        const float t60 = .12f * std::pow(30.f, s.shape);  // 0.12 .. 3.6 s
        float sumSq = 0.f;
        mn_ = 0;
        for (int i = 0; i < kModes; ++i) {
            const float r = modeRatio(i, s.morph), f = f0 * r;
            if (f >= .45f * sr) break;
            const float w = 2.f * kPiF * f / sr;
            const float rad = std::pow(.001f, 1.f / (t60 / (1.f + .45f * (r - 1.f)) * sr));  // high modes die sooner
            ma1_[mn_] = 2.f * rad * std::cos(w);
            ma2_[mn_] = rad * rad;
            mb_[mn_] = std::sin(w);
            const float g = std::pow(float(i + 1), -.7f) * std::fabs(std::sin(kPiF * float(i + 1) * .3f));
            mg_[mn_] = g;
            sumSq += g * g;
            ++mn_;
        }
        const float norm = sumSq > 0.f ? kModalGain / std::sqrt(sumSq) : 0.f;
        for (int i = 0; i < mn_; ++i) mg_[i] *= norm;
    }
}

void OscB::spawnGrain(float hz, float sr, const OscbShared& s) {
    Grain* g = nullptr;
    for (Grain& c : gr_) if (!c.on) { g = &c; break; }
    if (!g) return;
    const float lenSec = .025f + .2f * s.shape;
    g->len = int(lenSec * sr);
    g->age = 0;
    g->rate = hz * s.tuneRatio / kGrainRootHz * float(kGrainRate) / sr;
    g->pos = (double(s.morph) * .97 + .015 * double(white())) * kGrainLen;
    g->gain = kGrainGain / std::sqrt(std::fmax(1.f, kGrainDensity * lenSec));
    g->on = true;
}

float OscB::render(float hz, float sr, const OscbShared& s) {
    switch (s.engine) {
        case kEngWavetable: {
            float x = wtRead(s.table, s.morph * float(kWtFrames - 1), level_, float(ph_));
            ph_ += double(hz * s.tuneRatio) / sr;
            ph_ -= std::floor(ph_);
            if (s.shape > .001f) {
                // sine folder: sin(pi/2 * x * (1 + 6 shape)), faded in over the first quarter
                const double th = double(x) * (1.0 + 6.0 * s.shape) * .25;
                const float folded = sine01(uint32_t(int64_t(th * 4294967296.0)));
                x = lerpf(x, folded, s.shape * 4.f < 1.f ? s.shape * 4.f : 1.f);
            }
            return x;
        }
        case kEngHarmonic: {
            float out = 0.f;
            for (int i = 0; i < hn_; ++i) { out += hamp_[i] * sine01(hph_[i]); hph_[i] += hinc_[i]; }
            return out;
        }
        case kEngGranular: {
            if (--countdown_ <= 0) {
                spawnGrain(hz, sr, s);
                const int every = int(sr / kGrainDensity * (1.f + .25f * white()));
                countdown_ = every > 1 ? every : 1;
            }
            float out = 0.f;
            for (Grain& g : gr_) {
                if (!g.on) continue;
                const float t = float(g.age) / float(g.len);
                const float w = sine01(uint32_t(t * 2147483647.f));  // sin(pi t): half a sine
                double p = std::fmod(g.pos, double(kGrainLen));
                if (p < 0.0) p += kGrainLen;
                const int i0 = int(p), i1 = i0 + 1 < kGrainLen ? i0 + 1 : 0;
                out += lerpf(gGrain[i0], gGrain[i1], float(p - i0)) * w * w * g.gain;
                g.pos += g.rate;
                if (++g.age >= g.len) g.on = false;
            }
            return out;
        }
        case kEngModal: {
            float x = 0.f;
            if (burst_ > 0) { --burst_; blp_ += bcoef_ * (white() * benv_ - blp_); benv_ *= bdecay_; x = blp_; }
            float out = 0.f;
            for (int i = 0; i < mn_; ++i) {
                const float y = mb_[i] * x + ma1_[i] * my1_[i] - ma2_[i] * my2_[i];
                my2_[i] = my1_[i]; my1_[i] = y;
                out += y * mg_[i];
            }
            return out;
        }
    }
    return 0.f;
}

}  // namespace ae
