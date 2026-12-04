// Native tests for the core. Renders the Squelch pattern and checks the
// output, the sequencer timing and the filter, then the phase 2 voice:
// poly and stealing, ADSR, the ladder, smoothing. Writes out/squelch.wav.
#include <cmath>
#include <cstdio>
#include <cstring>
#include <vector>
#include "engine.h"

using ae::Engine;

static int failures = 0;
#define CHECK(cond, ...) do { if (!(cond)) { ++failures; std::printf("FAIL: " __VA_ARGS__); std::printf("\n"); } \
                              else { std::printf("ok:   " __VA_ARGS__); std::printf("\n"); } } while (0)

// Squelch, as in docs/presets/squelch.json: note, gate, accent, slide.
static const int kSquelch[16][4] = {
    {0,1,1,0},{0,1,0,0},{12,1,0,1},{0,1,0,0},{3,1,0,0},{0,0,0,0},{15,1,1,0},{10,1,0,1},
    {12,1,0,0},{7,1,0,0},{0,0,0,0},{0,1,1,0},{5,1,0,1},{3,1,0,0},{12,1,1,0},{10,1,0,0}};

static void loadSquelch(Engine& e) {
    for (int i = 0; i < 16; ++i)
        e.setStep(i, ae::Step{kSquelch[i][0], kSquelch[i][1] != 0, kSquelch[i][2] != 0, kSquelch[i][3] != 0});
}

static void writeWav(const char* path, const std::vector<float>& x, int sr) {
    FILE* f = std::fopen(path, "wb");
    if (!f) { std::printf("note: could not write %s\n", path); return; }
    const uint32_t n = uint32_t(x.size()), bytes = n * 2;
    auto u32 = [&](uint32_t v) { std::fwrite(&v, 4, 1, f); };
    auto u16 = [&](uint16_t v) { std::fwrite(&v, 2, 1, f); };
    std::fwrite("RIFF", 1, 4, f); u32(36 + bytes); std::fwrite("WAVEfmt ", 1, 8, f);
    u32(16); u16(1); u16(1); u32(uint32_t(sr)); u32(uint32_t(sr) * 2); u16(2); u16(16);
    std::fwrite("data", 1, 4, f); u32(bytes);
    for (float s : x) { const int16_t v = int16_t(std::lround(std::fmax(-1.f, std::fmin(1.f, s)) * 32767.f)); std::fwrite(&v, 2, 1, f); }
    std::fclose(f);
}

int main() {
    const int sr = 48000;
    Engine e;
    e.init(sr);
    loadSquelch(e);

    // 1. Silence before anything plays.
    std::vector<float> buf(4096);
    e.process(buf.data(), int(buf.size()));
    float peak = 0.f;
    for (float s : buf) peak = std::fmax(peak, std::fabs(s));
    CHECK(peak == 0.f, "silent before play (peak %g)", peak);

    // 2. Four bars of Squelch at 128 bpm.
    e.play();
    const int total = int(sr * 60.0 / 128.0 * 16);  // 4 bars of 16ths = 64 steps
    std::vector<float> out(size_t(total), 0.f);
    uint32_t steps0 = e.stepCount();
    for (int pos = 0; pos < total; pos += 128) e.process(out.data() + pos, std::min(128, total - pos));
    const uint32_t steps = e.stepCount() - steps0;
    bool finite = true; double sum = 0; peak = 0.f;
    for (float s : out) { finite = finite && std::isfinite(s); sum += double(s) * s; peak = std::fmax(peak, std::fabs(s)); }
    const double rms = std::sqrt(sum / out.size());
    CHECK(finite, "all samples finite");
    CHECK(peak > .05f && peak <= .5f + 1e-4f, "peak in range (%g)", peak);
    CHECK(rms > .01, "audible (rms %g)", rms);
    CHECK(steps == 64 || steps == 65, "64 steps in four bars (%u)", steps);

    // 3. Accents open the filter further than plain notes.
    Engine a; a.init(sr); Engine b; b.init(sr);
    a.setStep(0, ae::Step{0, true, true, false}); b.setStep(0, ae::Step{0, true, false, false});
    a.play(); b.play();
    std::vector<float> tmp(64);
    a.process(tmp.data(), 64); b.process(tmp.data(), 64);
    CHECK(a.cutoffNow() > b.cutoffNow() * 1.5f, "accent peak %g Hz > plain %g Hz", a.cutoffNow(), b.cutoffNow());

    // 4. The envelope settles back on the cutoff.
    std::vector<float> longBuf(static_cast<size_t>(sr));
    b.stop(); b.process(longBuf.data(), sr);
    CHECK(std::fabs(b.cutoffNow() - b.param(ae::kFilterCutoff)) < 1.f, "envelope settles on the cutoff (%g Hz)", b.cutoffNow());

    // 5. Parameters are clamped to the table.
    b.setParam(ae::kFilterCutoff, 1e9f);
    CHECK(b.param(ae::kFilterCutoff) == ae::kParams[ae::kFilterCutoff].max, "cutoff clamps to %g", b.param(ae::kFilterCutoff));

    // 6. Keys: note on sounds, note off releases.
    Engine k; k.init(sr);
    k.noteOn(45);
    std::vector<float> kb(4800); k.process(kb.data(), 4800);
    float kp = 0.f; for (float s : kb) kp = std::fmax(kp, std::fabs(s));
    k.noteOff(45);
    k.process(kb.data(), 4800);
    float tail = 0.f; for (int i = 4000; i < 4800; ++i) tail = std::fmax(tail, std::fabs(kb[size_t(i)]));
    CHECK(kp > .05f, "key sounds (peak %g)", kp);
    CHECK(tail < 1e-3f, "key releases (tail %g)", tail);


    // ---------- phase 2 ----------
    auto rmsOf = [](const std::vector<float>& x, size_t a, size_t b) {
        double s = 0; for (size_t i = a; i < b; ++i) s += double(x[i]) * x[i]; return std::sqrt(s / double(b - a)); };
    auto render = [](Engine& en, size_t n) { std::vector<float> x(n); for (size_t p = 0; p < n; p += 128) en.process(x.data() + p, int(std::min<size_t>(128, n - p))); return x; };

    // 7. Poly gives each key a voice; mono keeps one.
    Engine m; m.init(sr);
    m.noteOn(45); m.noteOn(49); m.noteOn(52); render(m, 2400);
    Engine pl; pl.init(sr); pl.setParam(ae::kVoiceMode, 1.f);
    pl.noteOn(45); pl.noteOn(49); pl.noteOn(52); render(pl, 2400);
    CHECK(m.activeVoices() == 1, "mono: three keys, one voice (%d)", m.activeVoices());
    CHECK(pl.activeVoices() == 3, "poly: three keys, three voices (%d)", pl.activeVoices());
    pl.noteOff(49); render(pl, sr / 2);
    CHECK(pl.activeVoices() == 2, "poly: a released key frees its voice (%d)", pl.activeVoices());

    // 8. Stealing: more keys than voices, never more than 15 key voices, and the steal fades.
    Engine st; st.init(sr); st.setParam(ae::kVoiceMode, 1.f);
    st.setParam(ae::kFilterCutoff, 200.f); st.setParam(ae::kFilterRes, 0.f); st.setParam(ae::kFilterEnv, 0.f);
    for (int i = 0; i < 15; ++i) st.noteOn(40 + i);
    auto before = render(st, 4800);
    float stepBefore = 0.f; for (size_t i = 2401; i < 4800; ++i) stepBefore = std::fmax(stepBefore, std::fabs(before[i] - before[i - 1]));
    st.noteOn(70);
    auto after = render(st, 480);
    float stepAfter = 0.f; for (size_t i = 1; i < 480; ++i) stepAfter = std::fmax(stepAfter, std::fabs(after[i] - after[i - 1]));
    CHECK(st.activeVoices() <= 15, "steal keeps 15 key voices (%d)", st.activeVoices());
    CHECK(stepAfter < stepBefore * 2.f + 1e-4f, "steal fades, no click (max step %g vs %g)", stepAfter, stepBefore);

    // 9. ADSR: slow attack, sustain level, long release.
    Engine ad; ad.init(sr);
    ad.setParam(ae::kAmpAttack, .5f); ad.setParam(ae::kFilterEnv, 0.f);
    ad.setParam(ae::kFilterCutoff, 1500.f); ad.setParam(ae::kFilterRes, 0.f);
    ad.noteOn(45); auto atk = render(ad, size_t(sr));
    const double early = rmsOf(atk, 2400, 4800), late = rmsOf(atk, size_t(sr * .7), size_t(sr * .8));
    CHECK(early < late * .35, "attack rises (%.3f at 50 ms, %.3f at 700 ms)", early, late);
    auto heldLevel = [&](float sustain) { Engine su; su.init(sr);
        su.setParam(ae::kAmpDecay, .05f); su.setParam(ae::kAmpSustain, sustain); su.setParam(ae::kFilterEnv, 0.f);
        su.setParam(ae::kFilterCutoff, 1500.f); su.setParam(ae::kFilterRes, 0.f);
        su.noteOn(45); auto x = render(su, size_t(sr)); return rmsOf(x, size_t(sr * .6), size_t(sr * .7)); };
    const double top = heldLevel(1.f), held = heldLevel(.3f);
    CHECK(std::fabs(held / top - .3) < .08, "decays to the sustain level (%.2f of the peak)", held / top);
    Engine rl; rl.init(sr); rl.setParam(ae::kAmpRelease, 1.f);
    rl.noteOn(45); render(rl, 4800); rl.noteOff(45); auto rel = render(rl, size_t(sr / 2));
    CHECK(rmsOf(rel, size_t(sr * .2), size_t(sr * .25)) > .01, "long release still sounds after 200 ms");

    // 10. Ladder: stable at full resonance, darker with a lower cutoff.
    Engine ld; ld.init(sr); ld.setParam(ae::kFilterModel, 1.f); ld.setParam(ae::kFilterRes, 24.f); loadSquelch(ld); ld.play();
    auto lout = render(ld, size_t(sr * 2));
    bool lfin = true; float lpk = 0.f; for (float v : lout) { lfin = lfin && std::isfinite(v); lpk = std::fmax(lpk, std::fabs(v)); }
    CHECK(lfin && lpk > .05f && lpk <= .5f + 1e-4f, "ladder at full res: finite, in range (peak %g)", lpk);
    auto ladderRms = [&](float fc) { Engine e2; e2.init(sr); e2.setParam(ae::kFilterModel, 1.f); e2.setParam(ae::kFilterRes, 0.f);
        e2.setParam(ae::kFilterEnv, 0.f); e2.setParam(ae::kAmpDrive, 0.f); e2.setParam(ae::kFilterCutoff, fc); e2.noteOn(57);
        auto x = render(e2, 9600); return rmsOf(x, 4800, 9600); };
    const double lo = ladderRms(100.f), hi = ladderRms(3000.f);
    CHECK(lo < hi * .5, "ladder cutoff darkens (%.3f at 100 Hz, %.3f at 3 kHz)", lo, hi);

    // 11. Smoothing: a cutoff jump glides instead of stepping.
    Engine sm; sm.init(sr); sm.setParam(ae::kFilterEnv, 0.f); sm.setParam(ae::kFilterCutoff, 100.f); sm.noteOn(45); render(sm, 4800);
    sm.setParam(ae::kFilterCutoff, 3000.f); render(sm, 32);
    const float mid = sm.cutoffNow(); render(sm, size_t(sr / 4));
    CHECK(mid < 1000.f && sm.cutoffNow() > 2900.f, "cutoff jump is smoothed (%g Hz after 32 samples, %g Hz after 250 ms)", mid, sm.cutoffNow());

    writeWav("out/squelch.wav", out, sr);
    std::printf(failures ? "\n%d check(s) failed\n" : "\nall checks passed, wrote out/squelch.wav\n", failures);
    return failures ? 1 : 0;
}
