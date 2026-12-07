// Native tests for the core. Renders the Squelch pattern and checks the
// output, the sequencer timing and the filter, then the phase 2 voice:
// poly and stealing, ADSR, the ladder, smoothing; then the phase 3 Osc B
// engines, phase 3b's loaded sounds and phase 4's filters. Writes out/squelch.wav, out/oscb-*.wav
// and out/sound-src.f32 (the test sound, for the WASM equivalence test).
#include <cmath>
#include <cstdio>
#include <cstring>
#include <vector>
#include "engine.h"
#include "engines.h"
#include "filters.h"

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
    const char* names[5] = {"wavetable", "harmonic", "granular", "modal", "sample"};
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
    for (int en = 0; en < 5; ++en) {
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

    // ---------- phase 3b: loaded sounds ----------
    static ae::Sound snd;  // 1.4 MB: not on the stack
    const double kTau = 6.283185307179586;
    auto fill = [&](int len, auto fn) { for (int i = 0; i < len; ++i) snd.data[i] = float(fn(i)); ae::buildSound(snd, len); };
    // A plucked, buzzy tone at 98 Hz (G2): five harmonics, an attack and a slow decay.
    auto tone = [&](double hz) { return [hz, kTau](int i) { const double t = i / 44100.0;
        double v = 0; for (int h = 1; h <= 5; ++h) v += std::sin(kTau * hz * h * t) / h;
        return v * std::fmin(1.0, t / .005) * std::exp(-t * 1.2); }; };

    // 20. Pitch: YIN finds 98 Hz and 220 Hz within 0.5 %; noise has no pitch.
    fill(44100, tone(98.0));
    CHECK(snd.cut == ae::kCutPitch && std::fabs(snd.detectedHz / 98.f - 1.f) < .005f, "pitch: 98 Hz tone -> %.2f Hz, cut at the pitch (%d cycles)", snd.detectedHz, snd.cycles);
    const float p220 = ae::detectPitch(snd.data, 0, 44100.f);
    fill(44100, tone(220.0));
    CHECK(p220 == 0.f && std::fabs(snd.rootHz / 220.f - 1.f) < .005f, "pitch: 220 Hz tone -> %.2f Hz", snd.rootHz);
    { uint32_t r = 1u; fill(44100, [&](int) { r ^= r << 13; r ^= r >> 17; r ^= r << 5; return double(r >> 8) / 8388608.0 - 1.0; }); }
    CHECK(snd.detectedHz == 0.f && snd.cut == ae::kCutGuess && std::fabs(snd.rootHz - ae::kDefaultRootHz) < .01f, "pitch: noise has none (root falls back to C3, %.2f Hz)", snd.rootHz);

    // 21. Cutting: a 600-sample saw is one cycle; 16 frames of 2048 are a wavetable file.
    fill(600, [](int i) { return 1.0 - 2.0 * i / 600.0; });
    double c = 0, cn = 0;
    for (int i = 0; i < ae::kWtSize; ++i) { const double w = snd.wt[3][0][i], ref = 1.0 - 2.0 * i / ae::kWtSize; c += w * ref; cn += w * w; }
    CHECK(snd.cut == ae::kCutSingle && c / std::sqrt(cn * (ae::kWtSize / 3.0)) > .99, "single cycle: a 600-sample file becomes the table (correlation %.3f)", c / std::sqrt(cn * (ae::kWtSize / 3.0)));
    fill(2048 * 16, [kTau](int i) { const int f = i / 2048; return std::sin(kTau * (1 + f / 3) * (i % 2048) / 2048.0); });
    int zc0 = 0, zc7 = 0;
    for (int i = 1; i < ae::kWtSize; ++i) { zc0 += (snd.wt[0][0][i - 1] < 0) != (snd.wt[0][0][i] < 0); zc7 += (snd.wt[7][0][i - 1] < 0) != (snd.wt[7][0][i] < 0); }
    CHECK(snd.cut == ae::kCutFrames && snd.cycles == 16 && zc0 <= 2 && zc7 >= 10, "wavetable file: 16 frames of 2048, first and last frames kept (%d and %d crossings)", zc0, zc7);

    // 22. A cut at the pitch is one period: the "file" table of a pure 98 Hz sine is a sine.
    fill(44100, [kTau](int i) { return .7 * std::sin(kTau * 98.0 * i / 44100.0); });
    double d2 = 0, n2 = 0;
    for (int i = 0; i < ae::kWtSize; ++i) { const double w = snd.wt[4][0][i]; d2 += w * std::sin(kTau * i / ae::kWtSize); n2 += w * w; }
    CHECK(d2 / std::sqrt(n2 * (ae::kWtSize / 2.0)) > .995, "cut at the pitch: one period of a sine is a sine (correlation %.4f)", d2 / std::sqrt(n2 * (ae::kWtSize / 2.0)));

    // A file through an engine: as alone(), with the Sound and a source / table.
    auto withFile = [&](const ae::Sound* sp, int engine, float source, float table, float morph, float shape, int midi, size_t n) {
        Engine o; o.init(sr); o.setSound(sp);
        o.setParam(ae::kOscLevel, 0.f); o.setParam(ae::kOscbLevel, 1.f); o.setParam(ae::kOscbEngine, float(engine));
        o.setParam(ae::kOscbSource, source); o.setParam(ae::kOscbTable, table);
        o.setParam(ae::kOscbMorph, morph); o.setParam(ae::kOscbShape, shape);
        o.setParam(ae::kFilterCutoff, 12000.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
        o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpSustain, 1.f);
        render(o, 64); o.noteOn(midi); return render(o, n); };
    fill(44100, tone(98.0));
    { FILE* f = std::fopen("out/sound-src.f32", "wb"); if (f) { std::fwrite(snd.data, sizeof(float), size_t(snd.len), f); std::fclose(f); } }

    // 23. Sample: the root plays at its own pitch; an octave up plays twice as fast.
    // midi for 98 Hz: 33 + 12 log2(98 / 55) = 43.0 (G2)
    auto s43 = withFile(&snd, ae::kEngSample, 1.f, 0.f, 0.f, 0.f, 43, 24000), s55 = withFile(&snd, ae::kEngSample, 1.f, 0.f, 0.f, 0.f, 55, 24000);
    const double fz = double(zc(s43, 2400, 24000)) / (2.0 * (24000 - 2400) / sr);  // crossings per second / 2 ~ fundamental
    CHECK(std::fabs(fz / 98.0 - 1.0) < .1 && std::fabs(double(zc(s55, 2400, 24000)) / zc(s43, 2400, 24000) - 2.0) < .1,
          "sample: G2 plays the 98 Hz file at %.1f Hz; G3 doubles it (ratio %.2f)", fz, double(zc(s55, 2400, 24000)) / zc(s43, 2400, 24000));

    // 24. Sample: one-shot stops at the end of the file; Loop keeps it going.
    fill(int(44100 * .2), tone(98.0));
    auto one = withFile(&snd, ae::kEngSample, 1.f, 0.f, 0.f, 0.f, 43, size_t(sr * .4)), loop = withFile(&snd, ae::kEngSample, 1.f, 0.f, 0.f, .6f, 43, size_t(sr * .4));
    CHECK(rmsOf(one, size_t(sr * .3), size_t(sr * .4)) < 1e-4 && rmsOf(loop, size_t(sr * .3), size_t(sr * .4)) > .05,
          "sample: one-shot ends with the file (%.4f), a loop goes on (%.3f)", rmsOf(one, size_t(sr * .3), size_t(sr * .4)), rmsOf(loop, size_t(sr * .3), size_t(sr * .4)));
    float jump = 0.f; for (size_t i = size_t(sr * .05); i < loop.size(); ++i) jump = std::fmax(jump, std::fabs(loop[i] - loop[i - 1]));
    float jump0 = 0.f; for (size_t i = 2400; i < size_t(sr * .15); ++i) jump0 = std::fmax(jump0, std::fabs(one[i] - one[i - 1]));
    CHECK(jump < jump0 * 2.f + 1e-3f, "sample: the loop seam does not click (max step %.4f vs %.4f in the file)", jump, jump0);

    // 25. Without a file, "file" falls back: the table to acid, the source to the voice.
    auto wa = withFile(nullptr, ae::kEngWavetable, 0.f, 4.f, .5f, 0.f, 45, 4800), wb = withFile(nullptr, ae::kEngWavetable, 0.f, 0.f, .5f, 0.f, 45, 4800);
    auto ga2 = withFile(nullptr, ae::kEngSample, 1.f, 0.f, .2f, 0.f, 45, 4800), gb2 = withFile(nullptr, ae::kEngSample, 0.f, 0.f, .2f, 0.f, 45, 4800);
    CHECK(wa == wb && ga2 == gb2 && rmsOf(ga2, 0, 4800) > .01, "no file: the file table plays acid, the file source plays the voice");

    // 26. A file changes the granular sound and follows the note; init() keeps the Sound.
    fill(44100, tone(98.0));
    auto gv = withFile(&snd, ae::kEngGranular, 0.f, 0.f, .5f, .3f, 43, 24000), gf = withFile(&snd, ae::kEngGranular, 1.f, 0.f, .5f, .3f, 43, 24000);
    CHECK(gv != gf && rmsOf(gf, 4800, 24000) > sawRms * .3, "granular: the file is the source (rms %.3f)", rmsOf(gf, 4800, 24000));
    writeWav("out/oscb-granular-file.wav", gf, sr);
    auto wf = withFile(&snd, ae::kEngWavetable, 0.f, 4.f, .5f, 0.f, 43, 24000);
    writeWav("out/oscb-wavetable-file.wav", wf, sr);
    Engine keep; keep.init(sr); keep.setSound(&snd); keep.init(sr);
    CHECK(keep.sound() == &snd, "init() keeps the loaded Sound");

    // ---------- phase 4: filters ----------
    // Gain (dB) of one filter type for a sine at f, after it settles.
    auto gainDb = [&](int type, float fc, float res, float f, float rate = 48000.f) {
        static ae::Filter flt;  // big (comb line): not on the stack
        flt = ae::Filter{}; flt.set(type, fc, res, rate);
        double in = 0, outp = 0; const int n = int(rate), skip = n / 2;
        for (int i = 0; i < n; ++i) {
            const float x = float(std::sin(kTau * f * i / rate)), y = flt.process(x);
            if (i >= skip) { in += double(x) * x; outp += double(y) * y; }
        }
        return 10.0 * std::log10(outp / in + 1e-30);
    };
    // 27. The state-variable outputs: lowpass, highpass, bandpass and notch, at 1 kHz.
    {
        const double lpL = gainDb(ae::kFtLowpass, 1000, 0, 100), lpH = gainDb(ae::kFtLowpass, 1000, 0, 8000);
        const double hpL = gainDb(ae::kFtHighpass, 1000, 0, 100), hpH = gainDb(ae::kFtHighpass, 1000, 0, 8000);
        const double bpC = gainDb(ae::kFtBandpass, 1000, 12, 1000), bpO = gainDb(ae::kFtBandpass, 1000, 12, 8000);
        const double ntC = gainDb(ae::kFtNotch, 1000, 0, 1000), ntO = gainDb(ae::kFtNotch, 1000, 0, 125);
        CHECK(std::fabs(lpL) < 1 && lpH < -30, "svf lp: 100 Hz %.1f dB, 8 kHz %.1f dB", lpL, lpH);
        CHECK(std::fabs(hpH) < 1 && hpL < -30, "svf hp: 8 kHz %.1f dB, 100 Hz %.1f dB", hpH, hpL);
        CHECK(std::fabs(bpC) < .5 && bpO < -20, "svf bp: unity at the centre (%.2f dB), 3 octaves up %.1f dB", bpC, bpO);
        CHECK(ntC < -40 && std::fabs(ntO) < 1, "svf notch: %.1f dB at the centre, %.2f dB 3 octaves down", ntC, ntO);
        const double l1 = gainDb(ae::kFt2Pole, 1000, 0, 8000), l4 = gainDb(ae::kFtLadder, 1000, 0, 8000);
        CHECK(l4 < l1 - 15, "ladder falls faster than the 2-pole (8 kHz: %.1f vs %.1f dB)", l4, l1);
    }
    // 28. Comb: peaks at the cutoff's multiples, dips between them.
    {
        const double on = gainDb(ae::kFtComb, 200, 20, 600), off = gainDb(ae::kFtComb, 200, 20, 500);
        CHECK(on - off > 15, "comb at 200 Hz: 600 Hz %.1f dB, 500 Hz %.1f dB", on, off);
    }
    // 29. Formant: the cutoff picks the vowel. "a" passes its F1 (730 Hz); "i" moves energy to 2290 Hz.
    {
        const float fa = 60.f, fi = 60.f * std::pow(50.f, .5f);  // positions 0 (a) and 2 (i)
        const double a730 = gainDb(ae::kFtFormant, fa, 12, 730), a2290 = gainDb(ae::kFtFormant, fa, 12, 2290);
        const double i730 = gainDb(ae::kFtFormant, fi, 12, 730), i2290 = gainDb(ae::kFtFormant, fi, 12, 2290);
        CHECK(a730 > a2290 + 6 && i2290 > i730 + 6, "formant: a favours 730 Hz (%.1f vs %.1f dB), i favours 2290 Hz (%.1f vs %.1f dB)", a730, a2290, i2290, i730);
    }
    // 30. Halfband: a down-sampled 5 kHz sine (at 96 kHz) passes; 40 kHz, above the new Nyquist, is gone.
    {
        ae::buildHalfband();
        auto through = [&](float f) { ae::Halfband h; double in = 0, o = 0;
            for (int i = 0; i < 48000; ++i) { const float x0 = float(std::sin(kTau * f * (2 * i) / 96000.0)), x1 = float(std::sin(kTau * f * (2 * i + 1) / 96000.0));
                const float y = h.down(x0, x1); if (i > 1000) { in += x0 * x0; o += y * y; } }
            return 10.0 * std::log10(o / in); };
        const double pass = through(5000.f), stop = through(40000.f);
        CHECK(std::fabs(pass) < .1 && stop < -50, "halfband: 5 kHz %.2f dB, 40 kHz %.1f dB", pass, stop);
    }
    // 31. Oversampling: hard drive on a high note aliases less at 2x and 4x.
    auto aliasDb = [&](float os) {
        Engine o; o.init(sr);
        o.setParam(ae::kFilterCutoff, 3000.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
        o.setParam(ae::kAmpDrive, 1.f); o.setParam(ae::kAmpSustain, 1.f); o.setParam(ae::kFilterOversample, os);
        render(o, 64); o.noteOn(33 + 36 + 7);  // E5, 1318.5 Hz: few harmonics fit, many fold back
        auto x = render(o, 9600);
        // Energy away from the harmonics (aliases land between them) over the total, with a Hann window.
        const int N = 4096, a0 = 4800; const double f0 = 55.0 * std::pow(2.0, 43.0 / 12.0);
        double tot = 0, alias = 0;
        for (int k = 1; k < N / 2; ++k) {
            double re = 0, im = 0; const double f = double(k) * sr / N;
            for (int i = 0; i < N; ++i) { const double w = .5 - .5 * std::cos(kTau * i / N), v = x[size_t(a0 + i)] * w; re += v * std::cos(kTau * k * i / N); im -= v * std::sin(kTau * k * i / N); }
            const double pw = re * re + im * im, h = f / f0, dist = std::fabs(h - std::round(h)) * f0;
            tot += pw; if (dist > 60.0) alias += pw;
        }
        return 10.0 * std::log10(alias / tot);
    };
    {
        const double a1 = aliasDb(0.f), a2 = aliasDb(1.f), a4 = aliasDb(2.f);
        CHECK(a2 < a1 - 6 && a4 < a2 - 3, "oversampling: aliasing %.1f dB at 1x, %.1f at 2x, %.1f at 4x", a1, a2, a4);
    }
    // A saw through both filters, filter open, no drive; Filter 2 as given.
    auto two = [&](float type2, float cut2, float res2, float routing, float morph, float env2, size_t n) {
        Engine o; o.init(sr);
        o.setParam(ae::kFilterCutoff, 3000.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
        o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpSustain, 1.f);
        o.setParam(ae::kFilter2Type, type2); o.setParam(ae::kFilter2Cutoff, cut2); o.setParam(ae::kFilter2Res, res2);
        o.setParam(ae::kFilter2Routing, routing); o.setParam(ae::kFilter2Morph, morph); o.setParam(ae::kFilter2Env, env2);
        render(o, 9600);  // let the smoothing settle
        o.noteOn(45); return render(o, n); };
    // 32. Routing: series hp removes the lows; morph 0 is Filter 1 alone, morph 1 is Filter 2 alone.
    {
        const double off = rmsOf(two(0, 2000, 0, 0, .5f, 0, 9600), 4800, 9600);
        const double ser = rmsOf(two(1 + ae::kFtHighpass, 2000, 0, 0, .5f, 0, 9600), 4800, 9600);
        const double m0 = rmsOf(two(1 + ae::kFtBandpass, 2000, 12, 2, 0, 0, 9600), 4800, 9600);
        const double m1 = rmsOf(two(1 + ae::kFtBandpass, 2000, 12, 2, 1, 0, 9600), 4800, 9600);
        const double par = rmsOf(two(1 + ae::kFtBandpass, 2000, 12, 1, .5f, 0, 9600), 4800, 9600);
        CHECK(ser < off * .5, "series: a 2 kHz highpass after Filter 1 removes the lows (rms %.3f vs %.3f)", ser, off);
        CHECK(std::fabs(m0 / off - 1.0) < .01 && m1 < off * .5, "morph: 0 is Filter 1 (%.3f vs %.3f), 1 is the bandpass (%.3f)", m0, off, m1);
        CHECK(par < off && par > m1, "parallel: between the two (%.3f)", par);
    }
    // 33. Filter 2's envelope opens it at the note and closes with Filter 1's decay.
    {
        auto x = two(1 + ae::kFtLowpass, 150, 0, 0, .5f, 1.f, size_t(sr));
        // brightness: the slope's rms over the signal's rms (high harmonics make the slope steep)
        auto bright = [&](size_t a, size_t b) { double d = 0, v = 0; for (size_t i = a + 1; i < b; ++i) { d += double(x[i] - x[i - 1]) * (x[i] - x[i - 1]); v += double(x[i]) * x[i]; } return std::sqrt(d / v); };
        const double early = bright(200, 2400), late = bright(size_t(sr * .8), size_t(sr * .8) + 2200);
        CHECK(early > late * 2, "Filter 2 env: brighter at the note (%.3f) than later (%.3f)", early, late);
    }
    // 34. Every type in either slot, at every oversampling, stays finite and sounding.
    {
        bool ok = true; int bad = -1;
        for (int t = 0; t < ae::kFtCount && ok; ++t)
            for (int q = 0; q < 3 && ok; ++q) {
                Engine o; o.init(sr); o.setParam(ae::kFilterModel, float(t)); o.setParam(ae::kFilter2Type, float(1 + (t + 3) % ae::kFtCount));
                o.setParam(ae::kFilter2Cutoff, 900.f); o.setParam(ae::kFilterOversample, float(q)); o.setParam(ae::kFilterRes, 24.f);
                loadSquelch(o); o.play(); auto x = render(o, 24000);
                double r = rmsOf(x, 4800, 24000); for (float v : x) ok = ok && std::isfinite(v) && std::fabs(v) < 2.f;
                ok = ok && r > 1e-3; if (!ok) bad = t * 10 + q;
            }
        CHECK(ok, "all filter types x oversampling: finite, in range, sounding%s", ok ? "" : " (failed)");
        if (!ok) std::printf("      first failure: type %d, oversampling %d\n", bad / 10, bad % 10);
    }
    // For the WASM equivalence test: Squelch through a comb Filter 2 in series, 2x.
    {
        Engine o; o.init(sr); loadSquelch(o);
        o.setParam(ae::kFilter2Type, float(1 + ae::kFtComb)); o.setParam(ae::kFilter2Cutoff, 330.f); o.setParam(ae::kFilter2Res, 18.f);
        o.setParam(ae::kFilterModel, float(ae::kFtLadder)); o.setParam(ae::kFilterOversample, 1.f);
        render(o, 64); o.play(); writeWav("out/filters.wav", render(o, size_t(sr * 2)), sr);
    }

    // 35-38. Phase 5a: the LFOs.
    {
        auto lfo = [&](float dest, float shape, float rate, float depth, float cutoff) {
            Engine o; o.init(sr);
            o.setParam(ae::kFilterCutoff, cutoff); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
            o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpSustain, 1.f);
            o.setParam(ae::kModDest, dest); o.setParam(ae::kModShape, shape); o.setParam(ae::kModRate, rate); o.setParam(ae::kModDepth, depth);
            return o; };
        // Cutoff: a 2 Hz sine at depth 1 sweeps the cutoff 3 octaves each way.
        {
            Engine o = lfo(0, 0, 2.f, 1.f, 800.f);
            o.noteOn(45);
            float lo = 1e9f, hi = 0.f;
            for (int b = 0; b < 200; ++b) { render(o, 240); lo = std::fmin(lo, o.cutoffNow()); hi = std::fmax(hi, o.cutoffNow()); }
            CHECK(hi / lo > 40.f && hi / lo < 70.f, "LFO to cutoff: %.0f .. %.0f Hz (6 octaves is 64x: %.1fx)", lo, hi, hi / lo);
        }
        // Depth 0 changes nothing.
        {
            Engine a = lfo(0, 0, 2.f, 0.f, 800.f), b; b.init(sr);
            b.setParam(ae::kFilterCutoff, 800.f); b.setParam(ae::kFilterRes, 0.f); b.setParam(ae::kFilterEnv, 0.f);
            b.setParam(ae::kAmpDrive, 0.f); b.setParam(ae::kAmpSustain, 1.f);
            a.noteOn(45); b.noteOn(45);
            auto xa = render(a, 9600), xb = render(b, 9600);
            double d = 0; for (size_t i = 0; i < xa.size(); ++i) d = std::fmax(d, std::fabs(xa[i] - xb[i]));
            CHECK(d == 0.0, "LFO at depth 0: output unchanged (max diff %.2g)", d);
        }
        // Amp: a square at depth 1 gates the sound, with no click (the gain glides).
        {
            Engine o = lfo(5, 3, 4.f, 1.f, 3000.f);
            o.noteOn(45);
            auto x = render(o, size_t(sr));
            double lo = 1e9, hi = 0; for (size_t a = 2400; a + 1200 < x.size(); a += 1200) { const double r = rmsOf(x, a, a + 1200); lo = std::fmin(lo, r); hi = std::fmax(hi, r); }
            double jump = 0; for (size_t i = 1; i < x.size(); ++i) jump = std::fmax(jump, std::fabs(double(x[i] - x[i - 1])));
            CHECK(lo < hi * .05 && jump < .5, "LFO to amp: square gates (rms %.4f .. %.3f), largest step %.3f", lo, hi, jump);
        }
        // Pitch: a 5 Hz sine at small depth wobbles the period (vibrato) around the note.
        {
            Engine o = lfo(4, 0, 5.f, 1.f / 12.f, 120.f);  // ±1 semitone; a low cutoff leaves nearly a sine
            o.noteOn(57);  // 220 Hz
            auto x = render(o, size_t(sr));
            std::vector<double> per; double last = -1;
            for (size_t i = 1; i < x.size(); ++i) if (x[i - 1] < 0.f && x[i] >= 0.f) { const double t = i - 1 + x[i - 1] / double(x[i - 1] - x[i]); if (last >= 0) per.push_back(t - last); last = t; }
            double pmin = 1e9, pmax = 0; for (double q : per) if (q > 150 && q < 300) { pmin = std::fmin(pmin, q); pmax = std::fmax(pmax, q); }
            const double ratio = pmax / pmin;  // ±1 st is about 1.12
            CHECK(ratio > 1.08 && ratio < 1.16, "LFO to pitch: period ratio %.3f (±1 semitone is 1.122)", ratio);
        }
        // All shapes x destinations stay finite and in range; write the demo file.
        {
            bool ok = true;
            for (int sh = 0; sh < 5; ++sh) for (int de = 0; de < 6; ++de) {
                Engine o = lfo(float(de), float(sh), 7.f, 1.f, 600.f);
                o.setParam(ae::kMod2Depth, .5f); o.setParam(ae::kMod2Dest, float((de + 1) % 6)); o.setParam(ae::kMod2Shape, float((sh + 2) % 5));
                o.setParam(ae::kOscbLevel, .5f);
                o.noteOn(45);
                for (float v : render(o, 9600)) if (!std::isfinite(v) || std::fabs(v) > 4.f) ok = false;
            }
            CHECK(ok, "all LFO shapes x destinations: finite and in range");
            Engine o; o.init(sr);
            for (int i = 0; i < 16; ++i) o.setStep(i, ae::Step{kSquelch[i][0], kSquelch[i][1] != 0, kSquelch[i][2] != 0, kSquelch[i][3] != 0});
            o.setParam(ae::kModDest, 0.f); o.setParam(ae::kModShape, 1.f); o.setParam(ae::kModRate, .5f); o.setParam(ae::kModDepth, .6f);
            o.setParam(ae::kMod2Dest, 4.f); o.setParam(ae::kMod2Shape, 4.f); o.setParam(ae::kMod2Rate, 8.f); o.setParam(ae::kMod2Depth, .1f);
            o.setParam(ae::kMenvDest, 1.f); o.setParam(ae::kMenvAmount, .8f); o.setParam(ae::kMenvDecay, .2f);
            render(o, 64); o.play(); writeWav("out/lfo.wav", render(o, size_t(sr * 2)), sr);
        }
    }

    // 40-41. Phase 5b: the mod envelope (per voice).
    {
        auto menv = [&](float dest, float amount, float attack, float decay) {
            Engine o; o.init(sr);
            o.setParam(ae::kFilterCutoff, 400.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
            o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpSustain, 1.f);
            o.setParam(ae::kMenvDest, dest); o.setParam(ae::kMenvAmount, amount);
            o.setParam(ae::kMenvAttack, attack); o.setParam(ae::kMenvDecay, decay);
            render(o, 9600); return o; };
        {
            Engine o = menv(0, 1.f, .05f, .3f);
            o.noteOn(45);
            render(o, 32); const float start = o.cutoffNow();
            float top = 0.f; for (int b = 0; b < 30; ++b) { render(o, 160); top = std::fmax(top, o.cutoffNow()); }
            render(o, size_t(sr)); const float late = o.cutoffNow();
            CHECK(start < 700.f && top > 2800.f && late < 450.f,
                  "mod env to cutoff: %.0f Hz at the note, up to %.0f after the attack, back to %.0f", start, top, late);
        }
        {
            Engine o = menv(5, -1.f, .001f, .5f);  // amp, negative: silent at the note, swells back
            o.noteOn(45);
            auto x = render(o, size_t(sr * 1.5));
            const double early = rmsOf(x, 480, 2400), late = rmsOf(x, size_t(sr * 1.3), size_t(sr * 1.45));
            CHECK(early < late * .2, "mod env to amp, amount -1: quiet at the note (%.4f), full later (%.3f)", early, late);
        }
        {
            Engine o = menv(4, .25f, .001f, .2f);  // pitch: +3 semitones falling back (a drum-like blip)
            o.setParam(ae::kFilterCutoff, 3000.f);
            o.noteOn(45);
            float m0 = 0.f; render(o, 64); m0 = o.modNow(2);
            render(o, size_t(sr)); const float m1 = o.modNow(2);
            CHECK(m0 > .9f && m1 < .01f, "mod env shape: %.2f at the note, %.3f after a second", m0, m1);
        }
    }

    // 43-45. Phase 5c: macros, LFO 3 and the matrix.
    {
        auto base = [&]() { Engine o; o.init(sr);
            o.setParam(ae::kFilterCutoff, 400.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
            o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpSustain, 1.f); return o; };
        {   // Macro 1 -> cutoff, amount 1: the knob at 1 opens it 3 octaves (x8), at 0 leaves it.
            Engine o = base();
            o.setParam(ae::kMx1Src, 5.f); o.setParam(ae::kMx1Dest, 0.f); o.setParam(ae::kMx1Amount, 1.f);
            o.noteOn(45); render(o, 4800); const float at0 = o.cutoffNow();
            o.setParam(ae::kMacro1, 1.f); render(o, 9600); const float at1 = o.cutoffNow();
            CHECK(std::fabs(at0 - 400.f) < 1.f && std::fabs(at1 / at0 - 8.f) < .05f, "macro 1 -> cutoff: %.0f Hz at 0, %.0f at 1 (x%.2f)", at0, at1, at1 / at0);
        }
        {   // The envelope through a matrix route sounds exactly like its own route.
            Engine a = base(), b = base();
            a.setParam(ae::kMenvDest, 0.f); a.setParam(ae::kMenvAmount, .7f);
            b.setParam(ae::kMx3Src, 4.f); b.setParam(ae::kMx3Dest, 0.f); b.setParam(ae::kMx3Amount, .7f);
            a.noteOn(45); b.noteOn(45);
            auto xa = render(a, 9600), xb = render(b, 9600);
            double d = 0; for (size_t i = 0; i < xa.size(); ++i) d = std::fmax(d, std::fabs(xa[i] - xb[i]));
            CHECK(d == 0.0, "env via the matrix = env's own route (max diff %.2g)", d);
        }
        {   // LFO 3 (square, 4 Hz) -> cutoff at amount 0.5: 1.5 octaves each way, 3 octaves (x8) from bottom to top.
            Engine o = base();
            o.setParam(ae::kMod3Shape, 3.f); o.setParam(ae::kMod3Rate, 4.f);
            o.setParam(ae::kMx8Src, 3.f); o.setParam(ae::kMx8Dest, 0.f); o.setParam(ae::kMx8Amount, .5f);
            o.noteOn(45); render(o, 9600);  // the cutoff knob glides from its default first
            float lo = 1e9f, hi = 0.f;
            for (int b = 0; b < 100; ++b) { render(o, 240); lo = std::fmin(lo, o.cutoffNow()); hi = std::fmax(hi, o.cutoffNow()); }
            CHECK(std::fabs(hi / lo - 8.f) < .1f, "LFO 3 square -> cutoff at 0.5: %.0f / %.0f Hz (x%.2f, 3 octaves)", hi, lo, hi / lo);
        }
        {   // Every source x destination in all eight slots: finite, in range.
            bool ok = true;
            for (int src = 1; src <= 8; ++src) {
                Engine o = base();
                o.setParam(ae::kMacro1, .7f); o.setParam(ae::kMacro3, .3f); o.setParam(ae::kOscbLevel, .5f);
                static const ae::Param kS[8] = {ae::kMx1Src, ae::kMx2Src, ae::kMx3Src, ae::kMx4Src, ae::kMx5Src, ae::kMx6Src, ae::kMx7Src, ae::kMx8Src};
                for (int k = 0; k < 8; ++k) { o.setParam(kS[k], float(1 + (src + k) % 8)); o.setParam(ae::Param(kS[k] + 1), float(k % 6)); o.setParam(ae::Param(kS[k] + 2), k % 2 ? -.8f : .9f); }
                o.noteOn(45);
                for (float v : render(o, 9600)) if (!std::isfinite(v) || std::fabs(v) > 4.f) ok = false;
            }
            CHECK(ok, "matrix: all sources x destinations, eight routes, finite and in range");
        }
        {
            Engine o; o.init(sr);
            for (int i = 0; i < 16; ++i) o.setStep(i, ae::Step{kSquelch[i][0], kSquelch[i][1] != 0, kSquelch[i][2] != 0, kSquelch[i][3] != 0});
            o.setParam(ae::kMacro2, .6f);
            o.setParam(ae::kMx1Src, 6.f); o.setParam(ae::kMx1Dest, 1.f); o.setParam(ae::kMx1Amount, .5f);   // macro 2 -> res
            o.setParam(ae::kMod3Shape, 1.f); o.setParam(ae::kMod3Rate, 1.f);
            o.setParam(ae::kMx2Src, 3.f); o.setParam(ae::kMx2Dest, 0.f); o.setParam(ae::kMx2Amount, .4f);   // LFO 3 -> cutoff
            o.setParam(ae::kMx3Src, 4.f); o.setParam(ae::kMx3Dest, 3.f); o.setParam(ae::kMx3Amount, .6f);   // env -> morph
            o.setParam(ae::kOscbLevel, .4f);
            render(o, 64); o.play(); writeWav("out/matrix.wav", render(o, size_t(sr * 2)), sr);
        }
    }

    // 48-53. Phase 6: swing, probability, ratchets, the step mod value, the arpeggiator.
    {
        auto seq = [&](float tempo) { Engine o; o.init(sr);
            o.setParam(ae::kSeqTempo, tempo); o.setParam(ae::kFilterCutoff, 3000.f); o.setParam(ae::kFilterEnv, 0.f);
            o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpRelease, .005f);
            return o; };
        auto allSteps = [&](Engine& o, ae::Step st) { for (int i = 0; i < 16; ++i) o.setStep(i, st); };
        {   // Swing 0.3 at 120 bpm: step 1 starts 1.3 steps in, step 2 exactly 2 steps in.
            Engine o = seq(120.f); allSteps(o, ae::Step{0, true, false, false});
            o.setParam(ae::kSeqSwing, .3f);
            render(o, 64); o.play();
            const double base = sr * 60.0 / 120.0 / 4.0;
            long at1 = -1, at2 = -1; uint32_t c0 = o.stepCount();
            for (long i = 0; i < long(base * 2.5) && at2 < 0; ++i) { render(o, 1); const uint32_t c = o.stepCount() - c0;
                if (c == 2 && at1 < 0) at1 = i; if (c == 3) at2 = i; }
            CHECK(std::fabs(at1 - base * 1.3) < 2 && std::fabs(at2 - base * 2) < 2, "swing 0.3: step 1 at %.2f steps, step 2 at %.2f", at1 / base, at2 / base);
        }
        auto stepRms = [&](Engine& o, int steps, double base) { std::vector<double> r;
            for (int k = 0; k < steps; ++k) { auto x = render(o, size_t(base)); r.push_back(rmsOf(x, 0, size_t(base * .5))); } return r; };
        {   // Probability: 0 % is silent, 100 % plays every step, 50 % plays about half (a fixed seed).
            const double base = sr * 60.0 / 120.0 / 4.0;
            int heard[3] = {}; const int probs[3] = {0, 100, 50};
            for (int t = 0; t < 3; ++t) {
                Engine o = seq(120.f); ae::Step st{0, true, false, false}; st.prob = probs[t]; allSteps(o, st);
                render(o, 64); o.play();
                for (double r : stepRms(o, 64, base)) heard[t] += r > .01 ? 1 : 0;
            }
            CHECK(heard[0] == 0 && heard[1] == 64 && heard[2] > 20 && heard[2] < 44, "probability: 0%% plays %d of 64, 100%% %d, 50%% %d", heard[0], heard[1], heard[2]);
        }
        {   // Ratchet 4 at 60 bpm: four onsets in one step.
            Engine o = seq(60.f); ae::Step st{0, true, false, false}; st.ratchet = 4; allSteps(o, st);
            o.setParam(ae::kAmpAttack, .001f);
            render(o, 64); o.play();
            const size_t len = size_t(sr * .25);
            auto x = render(o, len);
            int onsets = 0; bool loud = false;
            for (size_t a = 0; a + 96 < len; a += 96) { const double r = rmsOf(x, a, a + 96); if (!loud && r > .03) { ++onsets; loud = true; } else if (loud && r < .005) loud = false; }
            CHECK(onsets == 4, "ratchet 4: %d onsets in one step", onsets);
        }
        {   // The step value as a matrix source: route step -> cutoff at 1, steps alternate 0 and 1 (x8 cutoff).
            Engine o = seq(120.f); o.setParam(ae::kFilterCutoff, 300.f);
            for (int i = 0; i < 16; ++i) { ae::Step st{0, true, false, false}; st.mod = float(i % 2); o.setStep(i, st); }
            o.setParam(ae::kMx1Src, 9.f); o.setParam(ae::kMx1Dest, 0.f); o.setParam(ae::kMx1Amount, 1.f);
            render(o, 9600); o.play();
            const double base = sr * 60.0 / 120.0 / 4.0;
            render(o, size_t(base * .5)); const float c0 = o.cutoffNow();
            render(o, size_t(base)); const float c1 = o.cutoffNow();
            CHECK(std::fabs(c1 / c0 - 8.f) < .1f, "step value -> cutoff: %.0f Hz on a 0 step, %.0f on a 1 step", c0, c1);
        }
        {   // Arp up, 2 octaves, 1/8 at 60 bpm over A2 C#3 E3: A2 C#3 E3 A3 C#4 E4, then again.
            Engine o = seq(60.f); o.setParam(ae::kFilterCutoff, 150.f);
            o.setParam(ae::kArpMode, 1.f); o.setParam(ae::kArpRate, 0.f); o.setParam(ae::kArpOctaves, 2.f); o.setParam(ae::kArpGate, .9f);
            render(o, 9600);
            o.noteOn(49); o.noteOn(45); o.noteOn(52);  // pressed out of order: up sorts them
            const size_t len = size_t(sr * .5);
            const int want[7] = {45, 49, 52, 57, 61, 64, 45};
            bool ok = true; char got[128] = {}; int pos = 0;
            for (int k = 0; k < 7; ++k) {
                auto x = render(o, len);
                int cr = 0; for (size_t i = size_t(len * .2) + 1; i < size_t(len * .8); ++i) if (x[i - 1] < 0.f && x[i] >= 0.f) ++cr;
                const double hz = cr / (len * .6 / sr), expect = 110.0 * std::pow(2.0, (want[k] - 45) / 12.0);
                if (std::fabs(hz / expect - 1.0) > .04) ok = false;
                pos += std::snprintf(got + pos, sizeof(got) - size_t(pos), "%.0f ", hz);
            }
            o.noteOff(45); o.noteOff(49); o.noteOff(52);
            auto tail = render(o, size_t(sr * .3));
            CHECK(ok && rmsOf(tail, size_t(sr * .2), size_t(sr * .3)) < 1e-3, "arp up x2 octaves: %sHz, silent after the keys", got);
        }
        {   // updown and down orders, by the arp's sequence alone (no audio): count distinct runs via pitch is above; here just finite
            bool ok = true;
            for (int mode = 1; mode <= 5; ++mode) {
                Engine o = seq(140.f); o.setParam(ae::kArpMode, float(mode)); o.setParam(ae::kArpRate, 2.f); o.setParam(ae::kArpOctaves, 3.f);
                o.noteOn(45); o.noteOn(50); o.noteOn(57);
                for (float v : render(o, size_t(sr))) if (!std::isfinite(v) || std::fabs(v) > 4.f) ok = false;
                o.setParam(ae::kArpMode, 0.f); render(o, 4800);  // switching it off with keys held must not hang a note
                for (float v : render(o, 4800)) if (std::fabs(v) > 1e-3) { ok = false; break; }
            }
            CHECK(ok, "arp: every mode x 3 octaves finite; switching it off releases its note");
        }
        {
            Engine o = seq(126.f);
            for (int i = 0; i < 16; ++i) { ae::Step st{kSquelch[i][0], kSquelch[i][1] != 0, kSquelch[i][2] != 0, kSquelch[i][3] != 0};
                st.prob = i % 3 ? 100 : 60; st.ratchet = i % 8 == 6 ? 3 : 1; st.mod = (i % 4) / 3.f; o.setStep(i, st); }
            o.setParam(ae::kSeqSwing, .2f); o.setParam(ae::kFilterCutoff, 420.f); o.setParam(ae::kFilterRes, 16.f); o.setParam(ae::kFilterEnv, .6f);
            o.setParam(ae::kMx1Src, 9.f); o.setParam(ae::kMx1Dest, 1.f); o.setParam(ae::kMx1Amount, -.5f);
            render(o, 64); o.play(); writeWav("out/seq.wav", render(o, size_t(sr * 2)), sr);
        }
    }

    // 55-62. Phase 7: inserts and the send, in stereo.
    {
        auto renderLR = [](Engine& en, size_t n, std::vector<float>& L, std::vector<float>& R) {
            L.assign(n, 0.f); R.assign(n, 0.f);
            for (size_t p = 0; p < n; p += 128) en.process(L.data() + p, R.data() + p, int(std::min<size_t>(128, n - p))); };
        auto fxEngine = [&]() { Engine o; o.init(sr);
            o.setParam(ae::kFilterCutoff, 2000.f); o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f);
            o.setParam(ae::kAmpDrive, 0.f); o.setParam(ae::kAmpSustain, 1.f); o.setParam(ae::kAmpRelease, .01f);
            render(o, 9600); return o; };
        std::vector<float> L, R;
        {   // Effects off: left and right are the same signal, and the same as the mono output.
            Engine a = fxEngine(), b = fxEngine();
            a.noteOn(45); b.noteOn(45);
            renderLR(a, 9600, L, R); auto m = render(b, 9600);
            double d = 0; for (size_t i = 0; i < L.size(); ++i) d = std::fmax(d, std::fmax(std::fabs(L[i] - R[i]), std::fabs(L[i] - m[i])));
            CHECK(d == 0.0, "effects off: L = R = mono (max diff %.2g)", d);
        }
        {   // Reverb: a short note leaves a tail, longer with more Decay, different left and right.
            double tail[2] = {}; double corr = 0;
            for (int k = 0; k < 2; ++k) {
                Engine o = fxEngine();
                o.setParam(ae::kSendType, 0.f); o.setParam(ae::kSendLevel, 1.f); o.setParam(ae::kSendB, k ? .9f : .2f);
                render(o, 64);
                o.noteOn(45); renderLR(o, size_t(sr * .1), L, R); o.noteOff(45);
                renderLR(o, size_t(sr * 1.2), L, R);
                tail[k] = rmsOf(L, size_t(sr * 1.0), size_t(sr * 1.2));
                if (k) { double lr = 0, ll = 0, rr = 0; for (size_t i = size_t(sr * .2); i < size_t(sr * .6); ++i) { lr += L[i] * R[i]; ll += L[i] * L[i]; rr += R[i] * R[i]; } corr = lr / std::sqrt(ll * rr); }
            }
            CHECK(tail[1] > tail[0] * 5 && tail[1] > 1e-3 && std::fabs(corr) < .5,
                  "reverb: tail after 1 s %.4f at long decay vs %.5f short; L/R correlation %.2f", tail[1], tail[0], corr);
        }
        {   // Delay 1/4 at 120 bpm (0.5 s), ping-pong: the first repeat on the left at 0.5 s, the second on the right at 1 s.
            Engine o = fxEngine();
            o.setParam(ae::kSeqTempo, 120.f); o.setParam(ae::kSendType, 1.f); o.setParam(ae::kSendLevel, 1.f);
            o.setParam(ae::kSendA, .6f); o.setParam(ae::kSendB, .6f); o.setParam(ae::kSendTone, 1.f);
            render(o, 9600);
            o.noteOn(57); renderLR(o, size_t(sr * .05), L, R); o.noteOff(57);
            std::vector<float> L2, R2; renderLR(o, size_t(sr * 1.2), L2, R2);
            const size_t h = size_t(sr * .45), w = size_t(sr * .1), h2 = size_t(sr * .95);
            const double l1 = rmsOf(L2, h, h + w), r1 = rmsOf(R2, h, h + w), l2 = rmsOf(L2, h2, h2 + w), r2 = rmsOf(R2, h2, h2 + w);
            CHECK(l1 > r1 * 10 && r2 > l2 * 10, "delay ping-pong: at 0.5 s L %.4f / R %.5f, at 1 s L %.5f / R %.4f", l1, r1, l2, r2);
        }
        auto withIns = [&](int type, float a, float b, float vol, int note) {
            Engine o = fxEngine();
            o.setParam(ae::kIns1Type, float(type)); o.setParam(ae::kIns1A, a); o.setParam(ae::kIns1B, b); o.setParam(ae::kIns1Mix, 1.f);
            o.setParam(ae::kAmpVolume, vol);
            render(o, 9600); o.noteOn(note); render(o, 4800);
            std::vector<float> l, r; renderLR(o, 19200, l, r); return std::make_pair(l, r); };
        {   // Drive: the peak-to-rms ratio falls as the wave squares off.
            auto clean = withIns(0, 0, 1, .7f, 45), hot = withIns(1, 1.f, 1.f, .7f, 45);
            auto crest = [&](const std::vector<float>& x) { double pk = 0; for (float v : x) pk = std::fmax(pk, std::fabs(v)); return pk / rmsOf(x, 0, x.size()); };
            CHECK(crest(hot.first) < crest(clean.first) * .8, "drive: crest factor %.2f vs %.2f clean", crest(hot.first), crest(clean.first));
        }
        {   // Compressor at -40 dB, 20:1: 12 dB more in gives much less than 12 dB more out.
            auto lo = withIns(4, 1.f, 1.f, .25f, 45), hi = withIns(4, 1.f, 1.f, 1.f, 45);
            const double dIn = 20 * std::log10(4.0), dOut = 20 * std::log10(rmsOf(hi.first, 0, hi.first.size()) / rmsOf(lo.first, 0, lo.first.size()));
            CHECK(dOut < dIn * .35, "compressor: %.1f dB louder in, %.1f dB louder out", dIn, dOut);
        }
        {   // Crush at 3 bits: only a handful of levels.
            auto c = withIns(5, 1.f, .3f, .7f, 45);
            std::vector<float> lv; for (float v : c.first) { bool seen = false; for (float u : lv) if (u == v) { seen = true; break; } if (!seen) lv.push_back(v); if (lv.size() > 64) break; }
            CHECK(lv.size() <= 17, "crush at 3 bits: %zu distinct levels", lv.size());
        }
        {   // EQ low shelf +12 dB lifts a low note; chorus makes left and right differ.
            auto flat = withIns(3, .5f, .5f, .5f, 33), low = withIns(3, 1.f, .5f, .5f, 33);
            const double g = 20 * std::log10(rmsOf(low.first, 0, low.first.size()) / rmsOf(flat.first, 0, flat.first.size()));
            auto ch = withIns(2, .5f, 1.f, .5f, 45);
            double d = 0; for (size_t i = 0; i < ch.first.size(); ++i) d = std::fmax(d, std::fabs(ch.first[i] - ch.second[i]));
            CHECK(g > 4.0 && d > .01, "eq low +12 dB: a low A %.1f dB louder; chorus L/R differ by up to %.3f", g, d);
        }
        {   // Every insert type in both slots with both sends: finite and in range.
            bool ok = true;
            for (int t1 = 0; t1 < 6; ++t1) for (int st = 0; st < 2; ++st) {
                Engine o = fxEngine();
                o.setParam(ae::kIns1Type, float(t1)); o.setParam(ae::kIns2Type, float((t1 + 2) % 6)); o.setParam(ae::kIns1A, .9f); o.setParam(ae::kIns2B, .9f);
                o.setParam(ae::kSendType, float(st)); o.setParam(ae::kSendLevel, 1.f); o.setParam(ae::kSendB, 1.f);
                o.noteOn(45); renderLR(o, 9600, L, R);
                for (size_t i = 0; i < L.size(); ++i) if (!std::isfinite(L[i]) || !std::isfinite(R[i]) || std::fabs(L[i]) > 4.f || std::fabs(R[i]) > 4.f) ok = false;
            }
            CHECK(ok, "all insert types x sends: finite and in range");
        }
        {
            Engine o; o.init(sr);
            for (int i = 0; i < 16; ++i) o.setStep(i, ae::Step{kSquelch[i][0], kSquelch[i][1] != 0, kSquelch[i][2] != 0, kSquelch[i][3] != 0});
            o.setParam(ae::kIns1Type, 1.f); o.setParam(ae::kIns1A, .5f);
            o.setParam(ae::kIns2Type, 2.f); o.setParam(ae::kIns2Mix, .5f);
            o.setParam(ae::kSendType, 1.f); o.setParam(ae::kSendLevel, .4f);
            render(o, 64); o.play(); renderLR(o, size_t(sr * 2), L, R);
            writeWav("out/fx-l.wav", L, sr); writeWav("out/fx-r.wav", R, sr);
            Engine v; v.init(sr);
            for (int i = 0; i < 16; ++i) v.setStep(i, ae::Step{kSquelch[i][0], kSquelch[i][1] != 0, kSquelch[i][2] != 0, kSquelch[i][3] != 0});
            v.setParam(ae::kSendType, 0.f); v.setParam(ae::kSendLevel, .5f); v.setParam(ae::kSendB, .6f);
            render(v, 64); v.play(); renderLR(v, size_t(sr * 2), L, R);
            writeWav("out/reverb-l.wav", L, sr); writeWav("out/reverb-r.wav", R, sr);
        }
    }

    {   // Phase 9: per-note expression (MPE). Bend +12 doubles one note's pitch and leaves the other;
        // pressure opens that note's filter; no expression is bit-identical to before.
        auto make = [&]() { Engine o; o.init(sr); o.setParam(ae::kVoiceMode, 1.f); o.setParam(ae::kFilterCutoff, 300.f);
                            o.setParam(ae::kFilterRes, 0.f); o.setParam(ae::kFilterEnv, 0.f); return o; };
        auto ups = [&](Engine& o, int n) { std::vector<float> x(static_cast<size_t>(n)); o.process(x.data(), n); int c = 0;
                                           for (int i = 1; i < n; ++i) c += x[size_t(i) - 1] < 0.f && x[size_t(i)] >= 0.f; return c; };
        Engine a = make(); a.noteOn(45); ups(a, int(sr) / 4); const int plain = ups(a, int(sr));
        Engine b = make(); b.noteOn(45); b.noteExpression(45, 0, 12.f); ups(b, int(sr) / 4); const int bent = ups(b, int(sr));
        Engine c = make(); c.noteOn(45); c.noteOn(52); c.noteExpression(52, 0, 12.f); c.noteExpression(45, 1, 1.f);
        std::vector<float> tmp(4800); c.process(tmp.data(), 4800);
        Engine d = make(); d.noteOn(45); d.noteExpression(45, 1, 0.f); d.noteExpression(45, 2, .5f);
        std::vector<float> x1(9600), x2(9600); Engine e = make(); e.noteOn(45); e.process(x1.data(), 9600); d.process(x2.data(), 9600);
        CHECK(std::abs(bent - 2 * plain) <= 2 && plain >= 108 && plain <= 112 && x1 == x2,
              "MPE: %d cycles/s plain, %d bent +12 st; neutral expression bit-identical", plain, bent);
    }
    {   // Phase 8: the frames the UI draws come straight from the engine's tables.
        Engine o; o.init(sr);
        bool ok = o.tableFrame(ae::kWtFileTable, 0) == nullptr;
        double diff = 0;
        for (int t = 0; t < ae::kWtTables; ++t) for (int f = 0; f < ae::kWtFrames; ++f) {
            const float* w = o.tableFrame(t, f);
            if (!w) { ok = false; continue; }
            float pk = 0; for (int i = 0; i < ae::kWtSize; ++i) { if (!std::isfinite(w[i])) ok = false; pk = std::max(pk, std::fabs(w[i])); }
            if (pk < .05f || pk > 2.f) ok = false;
        }
        const float* a = o.tableFrame(0, 0); const float* b = o.tableFrame(0, ae::kWtFrames - 1);
        for (int i = 0; i < ae::kWtSize; ++i) diff = std::max(diff, double(std::fabs(a[i] - b[i])));
        CHECK(ok && diff > .1 && o.tableFrame(0, 99) == b, "table frames for the UI: every built-in frame finite, first and last differ by %.2f, no file -> none", diff);
    }

    writeWav("out/squelch.wav", out, sr);
    std::printf(failures ? "\n%d check(s) failed\n" : "\nall checks passed, wrote out/squelch.wav\n", failures);
    return failures ? 1 : 0;
}
