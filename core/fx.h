// ACID ENGINEER core, phase 7: the effects.
// After the voices and the volume, the signal goes through two inserts in
// series (stereo), then a send: part of it goes to a reverb or a delay whose
// output is added back.
//
//   insert types   drive    tanh waveshaper, then a tone lowpass
//                  chorus   two short delays swept by an LFO, a quarter cycle
//                           apart left and right, so a mono line gets wide
//                  eq       low shelf at 120 Hz and high shelf at 6 kHz, ±12 dB
//                  comp     feed-forward compressor, peak detector, auto makeup
//                  crush    fewer bits and a lower sample rate (sample and hold)
//   send types     reverb   8-line feedback delay network, Hadamard mixing,
//                           damping in the loop, decay set as RT60
//                  delay    ping-pong, time in note values at the tempo,
//                           feedback through a lowpass
//
// Knobs: every insert has A, B (0..1, their meaning depends on the type) and
// Mix; the send has Level, A (size or time), B (decay or feedback) and Tone.
// No allocation: every delay line is a fixed array.
#pragma once

namespace ae {

enum InsertType : int { kInsOff, kInsDrive, kInsChorus, kInsEq, kInsComp, kInsCrush };
enum SendType : int { kSendReverb, kSendDelay };

class Insert {
public:
    void set(int type, float a, float b, float mix, float sr);  // control rate
    void process(float& l, float& r);                           // one stereo sample
    void reset();
    int type() const { return type_; }

private:
    struct Bq {
        float b0 = 1.f, b1 = 0.f, b2 = 0.f, a1 = 0.f, a2 = 0.f, z1 = 0.f, z2 = 0.f;
        float run(float x) { const float y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; }
    };
    static constexpr int kChMax = 2048;  // chorus line: 21 ms at 96 kHz

    int type_ = -1;
    float mix_ = 0.f, sr_ = 48000.f;
    // drive
    float pre_ = 1.f, post_ = 1.f, toneC_ = 1.f, tl_ = 0.f, tr_ = 0.f;
    // chorus
    float cl_[kChMax] = {}, cr_[kChMax] = {};
    int cw_ = 0;
    double cph_ = 0.0, cinc_ = 0.0;
    float cbase_ = 0.f, cdepth_ = 0.f;
    // eq
    Bq ls_[2], hs_[2];
    // comp
    float env_ = 0.f, thr_ = 0.f, slope_ = 0.f, atk_ = 0.f, rel_ = 0.f, makeup_ = 1.f;
    // crush
    float levels_ = 32768.f, hl_ = 0.f, hr_ = 0.f;
    int hold_ = 1, cnt_ = 0;
};

class Send {
public:
    void set(int type, float a, float b, float tone, float bpm, float sr);  // control rate
    void process(float in, float& l, float& r);  // in: what is sent; l, r: the return, added by the caller
    void reset();

private:
    static constexpr int kLines = 8, kLineMax = 8192;  // reverb: 85 ms at 96 kHz
    static constexpr int kDelMax = 131072;             // delay: 2.7 s at 48 kHz
    int type_ = -1;
    float sr_ = 48000.f;
    // reverb
    float line_[kLines][kLineMax] = {};
    int len_[kLines] = {}, w_ = 0;
    float g_[kLines] = {}, lp_[kLines] = {}, damp_ = 0.f;
    // delay
    float dl_[kDelMax] = {}, dr_[kDelMax] = {};
    int dw_ = 0;
    float dlen_ = 1000.f, dtarget_ = 1000.f, fb_ = 0.f, dtone_ = 1.f, fl_ = 0.f, fr_ = 0.f;
};

}  // namespace ae
