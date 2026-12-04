// Native tests for the core. Renders the Squelch pattern and checks the
// output, the sequencer timing and the filter, then the phase 2 voice:
// poly and stealing, ADSR, the ladder, smoothing; then the phase 3 Osc B
// engines. Writes out/squelch.wav and out/oscb-*.wav.
#include <cmath>
#include <cstdio>
#include <cstring>
#include <vector>
#include "engine.h"
#include "engines.h"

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


    // ---------- phase 3: Osc B engines ----------
    const char* names[4] = {"wavetable", "harmonic", "granular", "modal"};
    auto zc = [](const std::vector<float>& x, size_t a, size_t b) { int n = 0; for (size_t i = a + 1; i < b; ++i) n += (x[i - 1] < 0.f) != (x[i] < 0.f); return n; };
    // An engine alone: Osc A off, filter open and flat, no drive.
    auto alone = [&](int engine, float morph, float shape, float tune, int midi, size_t n) {
        Engine o; o.init(sr);
        o.setParam(ae::kOscLevel, 0.f); o.setParam(ae::kOscbLevel, 1.f); o.setParam(ae::kOscbEngine, float(engine));
        o.setParam(ae::kOscbMorph, morph); o.setParam(ae::kOscbShape, shape); o.setParam(ae::kOscbTune, tune);
        o.setParam(ae::kFilterCutoff, 12000.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
        o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpSustain, 1.f);
        render(o, 64);  // let the level smoothing see the new settings
        o.noteOn(midi); return render(o, n); };
    Engine sawE; sawE.init(sr); sawE.setParam(ae::kFilterCutoff, 12000.f); sawE.setParam(ae::kFilterRes, 0.f);
    sawE.setParam(ae::kFilterEnv, 0.f); sawE.setParam(ae::kAmpDrive, 0.f); sawE.noteOn(45);
    auto sawOut = render(sawE, size_t(sr / 2));
    const double sawRms = rmsOf(sawOut, 4800, size_t(sr / 2));

    // 12. Every engine sounds alone, stays finite and near a saw's loudness.
    for (int en = 0; en < 4; ++en) {
        auto x = alone(en, .5f, en == ae::kEngModal ? .6f : .3f, 0.f, 45, size_t(sr / 2));
        bool fin = true; float pk = 0.f; for (float v : x) { fin = fin && std::isfinite(v); pk = std::fmax(pk, std::fabs(v)); }
        const double r = en == ae::kEngModal ? rmsOf(x, 0, 4800) : rmsOf(x, 4800, x.size());
        CHECK(fin && pk <= .5f + 1e-4f, "%s: finite, in range (peak %g)", names[en], pk);
        CHECK(r > sawRms * .3 && r < sawRms * 3.0, "%s: loudness near a saw (rms %.3f, saw %.3f)", names[en], r, sawRms);
        char path[64]; std::snprintf(path, sizeof path, "out/oscb-%s.wav", names[en]);
        writeWav(path, x, sr);
    }

    // 13. Mipmaps: the top level of the saw is a single sine; levels follow the pitch.
    double dot = 0, nn = 0;
    for (int i = 0; i < ae::kWtSize; ++i) { const double sv = std::sin(2.0 * 3.14159265358979 * i / ae::kWtSize), w = ae::wtSample(0, 0, ae::kWtLevels - 1, i); dot += sv * w; nn += w * w; }
    CHECK(std::fabs(dot) / std::sqrt(nn * (ae::kWtSize / 2.0)) > .999, "top mipmap is one sine (correlation %.4f)", std::fabs(dot) / std::sqrt(nn * (ae::kWtSize / 2.0)));
    CHECK(ae::wtLevelFor(55.f, 48000.f) == 1 && ae::wtLevelFor(5000.f, 48000.f) == 7, "mipmap level: 55 Hz -> %d (256 harmonics), 5 kHz -> %d (4)", ae::wtLevelFor(55.f, 48000.f), ae::wtLevelFor(5000.f, 48000.f));

    // 14. Tune: +12 semitones doubles the pitch (dark harmonic, the fundamental leads).
    auto t0 = alone(ae::kEngHarmonic, 0.f, 0.f, 0.f, 45, 9600), t12 = alone(ae::kEngHarmonic, 0.f, 0.f, 12.f, 45, 9600);
    const double zr = double(zc(t12, 4800, 9600)) / zc(t0, 4800, 9600);
    CHECK(std::fabs(zr - 2.0) < .1, "oscb.tune +12 doubles the pitch (zero-crossing ratio %.2f)", zr);

    // 15. Harmonic: Bright tilts the spectrum up.
    auto dark = alone(ae::kEngHarmonic, 0.f, 0.f, 0.f, 45, 9600), bright = alone(ae::kEngHarmonic, 1.f, 0.f, 0.f, 45, 9600);
    CHECK(zc(bright, 4800, 9600) > zc(dark, 4800, 9600) * 3, "harmonic: Bright adds highs (zero crossings %d vs %d)", zc(bright, 4800, 9600), zc(dark, 4800, 9600));

    // 16. Modal: a struck note rings out; Decay sets how long.
    auto shortM = alone(ae::kEngModal, .5f, 0.f, 0.f, 45, size_t(sr)), longM = alone(ae::kEngModal, .5f, 1.f, 0.f, 45, size_t(sr));
    const double s0 = rmsOf(shortM, 0, 4800), s1 = rmsOf(shortM, size_t(sr * .5), size_t(sr * .6));
    const double l1 = rmsOf(longM, size_t(sr * .5), size_t(sr * .6));
    CHECK(s1 < s0 * .01, "modal: short decay dies (%.4f at 0.5 s vs %.3f at the strike)", s1, s0);
    CHECK(l1 > s1 * 20.0, "modal: long decay still rings at 0.5 s (%.4f vs %.5f)", l1, s1);

    // 17. Granular: Position picks a different part of the source.
    auto ga = alone(ae::kEngGranular, .05f, .3f, 0.f, 45, 24000), gi = alone(ae::kEngGranular, .5f, .3f, 0.f, 45, 24000);
    CHECK(std::abs(zc(ga, 4800, 24000) - zc(gi, 4800, 24000)) > 40, "granular: position changes the sound (zero crossings %d vs %d)", zc(ga, 4800, 24000), zc(gi, 4800, 24000));

    // 18. Switching engines mid-note fades the new one in (no click).
    Engine sw; sw.init(sr); sw.setParam(ae::kOscLevel, 0.f); sw.setParam(ae::kOscbLevel, 1.f);
    sw.setParam(ae::kOscbEngine, float(ae::kEngHarmonic)); sw.setParam(ae::kFilterCutoff, 12000.f); sw.setParam(ae::kFilterEnv, 0.f);
    sw.setParam(ae::kFilterRes, 0.f); sw.setParam(ae::kAmpDrive, 0.f);
    render(sw, 64); sw.noteOn(45);
    auto pre = render(sw, 9600);
    float dPre = 0.f; for (size_t i = 4801; i < 9600; ++i) dPre = std::fmax(dPre, std::fabs(pre[i] - pre[i - 1]));
    sw.setParam(ae::kOscbEngine, float(ae::kEngWavetable));
    auto post = render(sw, 2400);
    float dPost = 0.f; for (size_t i = 1; i < 2400; ++i) dPost = std::fmax(dPost, std::fabs(post[i] - post[i - 1]));
    CHECK(dPost < dPre * 3.f + 1e-3f, "engine switch fades in (max step %g vs %g)", dPost, dPre);

    // 19. With Osc B at level 0 the phase 2 sound is unchanged (checked above by 1-11) and
    //     Osc B adds to Osc A when both play.
    Engine both; both.init(sr); both.setParam(ae::kOscbLevel, .8f); both.setParam(ae::kOscbTune, 7.f);
    both.setParam(ae::kFilterCutoff, 12000.f); both.setParam(ae::kFilterEnv, 0.f); both.setParam(ae::kAmpDrive, 0.f);
    render(both, 64); both.noteOn(45);
    auto bo = render(both, 9600);
    CHECK(rmsOf(bo, 4800, 9600) > sawRms * 1.1, "Osc A + Osc B is louder than Osc A alone (%.3f vs %.3f)", rmsOf(bo, 4800, 9600), sawRms);

    writeWav("out/squelch.wav", out, sr);
    std::printf(failures ? "\n%d check(s) failed\n" : "\nall checks passed, wrote out/squelch.wav\n", failures);
    return failures ? 1 : 0;
}
