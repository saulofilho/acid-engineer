// ACID ENGINEER core, phase 4: the filters.
// Every voice runs two of these (Filter 1 and Filter 2), followed by the drive.
// Types, picked with filter.model / filter2.type:
//
//   2-pole   the phase 0 lowpass: an RBJ biquad (12 dB/oct), Q from the Res knob
//   ladder   4-pole zero-delay-feedback ladder (24 dB/oct) with a soft-clipped
//            feedback path: the non-linear one
//   lp hp bp notch
//            a state-variable filter (TPT form, Zavalishin / Simper): one
//            structure, four outputs. bp and notch are normalised to unity at
//            the centre, so Res narrows them without making them louder
//   comb     a feedback comb: the signal plus itself one period of the cutoff
//            later, fed back. Peaks at the cutoff and all its multiples, so it
//            rings like a plucked string tuned to the cutoff
//   formant  three bandpasses at the formants of a vowel. The cutoff picks the
//            vowel (low a, e, i, o, u high), so the envelope makes it talk
//
// Oversampling (filter.oversample 1x / 2x / 4x): the whole filter-and-drive
// section can run at 2 or 4 times the sample rate, between halfband FIR
// stages, so the ladder's feedback and the drive alias less.
//
// No allocation: the comb's delay line is a fixed array.
#pragma once
#include <cstdint>

namespace ae {

enum FilterType : int { kFt2Pole, kFtLadder, kFtLowpass, kFtHighpass, kFtBandpass, kFtNotch, kFtComb, kFtFormant, kFtCount };
enum Routing : int { kRouteSeries, kRouteParallel, kRouteMorph };

// The five vowels' first three formants (Hz), as the formant filter uses them.
extern const float kFormants[5][3];
// Where the formant filter is between the vowels (0 = a .. 4 = u) for a cutoff.
float formantPos(float fc);

class Filter {
public:
    static constexpr int kCombMax = 4096;  // samples: 47 Hz at 4 x 48 kHz

    // Control rate: type, cutoff (Hz), resonance (dB, 0..24) at the rate the filter runs at.
    void set(int type, float fc, float resDb, float rate);
    float process(float x);
    void reset();

private:
    struct Svf {  // TPT state-variable filter: one step gives lp (v2) and bp (v1)
        float a1 = 0.f, a2 = 0.f, a3 = 0.f, k = 2.f, ic1 = 0.f, ic2 = 0.f;
        void set(float g, float k);
        void tick(float x, float& bp, float& lp);
    };

    int type_ = -1;
    // 2-pole RBJ lowpass (transposed direct form II)
    float b0_ = 0.f, b1_ = 0.f, b2_ = 0.f, a1_ = 0.f, a2_ = 0.f, z1_ = 0.f, z2_ = 0.f;
    // ladder: one-pole TPT stages
    float G_ = 0.f, beta_ = 1.f, k_ = 0.f, s_[4] = {};
    // state-variable (one for lp/hp/bp/notch, three for formant)
    Svf sv_[3];
    float fgain_[3] = {};
    // comb
    float buf_[kCombMax] = {};
    int w_ = 0;
    float delay_ = 100.f, fb_ = 0.f, cgain_ = 1.f;
};

// One 2x stage of a halfband FIR (31 taps, windowed sinc, about 60 dB down).
// up(): one sample in, two out. down(): two in, one out.
class Halfband {
public:
    static constexpr int kTaps = 31;
    void up(float x, float& y0, float& y1);
    float down(float x0, float x1);
    void reset();
private:
    float hu_[kTaps / 2 + 1] = {};  // low-rate history for up()
    float hd_[kTaps] = {};          // high-rate history for down()
    int pu_ = 0, pd_ = 0;
};
void buildHalfband();  // the taps, once (called by buildSources' caller, Engine::init)

}  // namespace ae
