// Measurements for the paper (docs/paper): runs the native core and prints JSON.
//   make paper-measure   ->  build/paper/measure.json
// - responses: the gain of each filter type at log-spaced frequencies (a sine in, the
//   steady-state power out), the same method as the native tests' gainDb;
// - aliasing: a hard-driven E5 at 1x, 2x and 4x oversampling, the native tests' method;
// - cpu: seconds of audio rendered per second of wall time, for 1..16 poly voices,
//   each Osc B engine, and each oversampling factor (single thread, this machine).
#include "engine.h"
#include <chrono>
#include <cmath>
#include <cstdio>
#include <vector>

using ae::Engine;
static const double kTau = 6.283185307179586;
static const float kSr = 48000.f;

static double gainDb(int type, float fc, float res, float f, float amp = 1.f) {
    static ae::Filter flt;  // big (comb line): not on the stack
    flt = ae::Filter{};
    flt.set(type, fc, res, kSr);
    double in = 0, out = 0;
    const int n = int(kSr) / 2, skip = n / 2;
    for (int i = 0; i < n; ++i) {
        const float x = amp * float(std::sin(kTau * f * i / kSr)), y = flt.process(x);
        if (i >= skip) { in += double(x) * x; out += double(y) * y; }
    }
    return 10.0 * std::log10(out / in + 1e-30);
}

static std::vector<float> render(Engine& e, size_t n) {
    std::vector<float> x(n);
    for (size_t p = 0; p < n; p += 128) e.process(x.data() + p, int(std::min<size_t>(128, n - p)));
    return x;
}

static double aliasDb(float os) {
    static Engine o;
    o.init(kSr);
    o.setParam(ae::kFilterCutoff, 3000.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
    o.setParam(ae::kAmpDrive, 1.f); o.setParam(ae::kAmpSustain, 1.f); o.setParam(ae::kFilterOversample, os);
    render(o, 64);
    o.noteOn(33 + 36 + 7);
    auto x = render(o, 9600);
    const int N = 4096, a0 = 4800;
    const double f0 = 55.0 * std::pow(2.0, 43.0 / 12.0);
    double tot = 0, alias = 0;
    for (int k = 1; k < N / 2; ++k) {
        double re = 0, im = 0;
        const double f = double(k) * kSr / N;
        for (int i = 0; i < N; ++i) {
            const double w = .5 - .5 * std::cos(kTau * i / N), v = x[size_t(a0 + i)] * w;
            re += v * std::cos(kTau * k * i / N); im -= v * std::sin(kTau * k * i / N);
        }
        const double pw = re * re + im * im, h = f / f0, dist = std::fabs(h - std::round(h)) * f0;
        tot += pw; if (dist > 60.0) alias += pw;
    }
    return 10.0 * std::log10(alias / tot);
}

// Real-time factor: seconds of audio per second of wall time (higher is cheaper).
static double speed(int voices, int engine, float os) {
    static Engine e;
    e.init(kSr);
    e.setParam(ae::kVoiceMode, 1.f);
    e.setParam(ae::kAmpSustain, 1.f);
    e.setParam(ae::kFilterOversample, os);
    if (engine >= 0) { e.setParam(ae::kOscbEngine, float(engine)); e.setParam(ae::kOscbLevel, .5f); }
    for (int v = 0; v < voices; ++v) e.noteOn(40 + 3 * v);
    render(e, 4800);
    const size_t n = size_t(kSr) * 4;  // 4 s of audio
    std::vector<float> buf(128);
    const auto t0 = std::chrono::steady_clock::now();
    for (size_t p = 0; p < n; p += 128) e.process(buf.data(), 128);
    const double wall = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    volatile float sink = buf[7]; (void)sink;
    return (double(n) / kSr) / wall;
}

int main() {
    std::vector<double> freqs;
    for (int i = 0; i <= 120; ++i) freqs.push_back(30.0 * std::pow(16000.0 / 30.0, i / 120.0));
    struct R { const char* name; int type; float fc, res; };
    const R rs[] = {{"2-pole", ae::kFt2Pole, 1000, 12}, {"ladder", ae::kFtLadder, 1000, 12},
                    {"svf lp", ae::kFtLowpass, 1000, 12}, {"svf hp", ae::kFtHighpass, 1000, 12},
                    {"svf bp", ae::kFtBandpass, 1000, 12}, {"svf notch", ae::kFtNotch, 1000, 12},
                    {"comb", ae::kFtComb, 200, 20}, {"formant a", ae::kFtFormant, 60, 12},
                    {"formant i", ae::kFtFormant, 60.f * std::pow(50.f, .5f), 12}};
    std::printf("{\n \"sample_rate\": %g,\n \"freqs\": [", double(kSr));
    for (size_t i = 0; i < freqs.size(); ++i) std::printf("%s%.2f", i ? ", " : "", freqs[i]);
    std::printf("],\n \"responses\": {\n");
    for (size_t r = 0; r < sizeof rs / sizeof rs[0]; ++r) {
        std::printf("  \"%s\": {\"fc\": %.1f, \"res\": %g, \"db\": [", rs[r].name, double(rs[r].fc), double(rs[r].res));
        for (size_t i = 0; i < freqs.size(); ++i) std::printf("%s%.2f", i ? ", " : "", gainDb(rs[r].type, rs[r].fc, rs[r].res, float(freqs[i])));
        std::printf("]}%s\n", r + 1 < sizeof rs / sizeof rs[0] ? "," : "");
    }
    // the ladder's feedback is soft-clipped: a quiet input (-40 dBFS) shows its small-signal response
    std::printf(" },\n \"ladder_quiet\": {\"fc\": 1000, \"res\": 12, \"amp\": 0.01, \"db\": [");
    for (size_t i = 0; i < freqs.size(); ++i) std::printf("%s%.2f", i ? ", " : "", gainDb(ae::kFtLadder, 1000, 12, float(freqs[i]), .01f));
    std::printf("]},\n \"comb_linear\": {\"fc\": 200, \"res\": 20, \"freqs\": [");
    for (int i = 0; i <= 240; ++i) std::printf("%s%d", i ? ", " : "", 20 + 5 * i);
    std::printf("], \"db\": [");
    for (int i = 0; i <= 240; ++i) std::printf("%s%.2f", i ? ", " : "", gainDb(ae::kFtComb, 200, 20, float(20 + 5 * i)));
    std::printf("]},\n \"aliasing_db\": {\"1x\": %.1f, \"2x\": %.1f, \"4x\": %.1f},\n", aliasDb(0), aliasDb(1), aliasDb(2));
    const int counts[] = {1, 2, 4, 8, 16};
    std::printf(" \"cpu_native\": {\n");
    const char* osn[] = {"1x", "2x", "4x"};
    for (int o = 0; o < 3; ++o) {
        std::printf("  \"%s\": [", osn[o]);
        for (int c = 0; c < 5; ++c) std::printf("%s%.2f", c ? ", " : "", speed(counts[c], -1, float(o)));
        std::printf("]%s\n", o < 2 ? "," : "");
    }
    std::printf(" },\n \"cpu_native_engines_16v_1x\": {");
    const char* en[] = {"none", "wavetable", "harmonic", "granular", "modal", "sample"};
    for (int k = -1; k < 5; ++k) std::printf("%s\"%s\": %.2f", k > -1 ? ", " : "", en[k + 1], speed(16, k, 0));
    std::printf("},\n \"voices\": [1, 2, 4, 8, 16]\n}\n");
    return 0;
}
