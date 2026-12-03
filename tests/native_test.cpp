// Native tests for the core. Renders the Squelch pattern and checks the
// output, the sequencer timing and the filter, then writes out/squelch.wav.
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

    writeWav("out/squelch.wav", out, sr);
    std::printf(failures ? "\n%d check(s) failed\n" : "\nall checks passed, wrote out/squelch.wav\n", failures);
    return failures ? 1 : 0;
}
