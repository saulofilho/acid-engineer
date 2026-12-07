// ACID ENGINEER plugin shell: wraps the core (core/engine.h) in a JUCE AudioProcessor.
// Threads: the WebView talks to this class on the message thread; the core runs on
// the audio thread. Commands go audio-ward through a lock-free FIFO; parameters go
// through the APVTS atomics; telemetry comes back through atomics and FIFOs.
#pragma once
#include <juce_audio_utils/juce_audio_utils.h>
#include <array>
#include <atomic>
#include <memory>
#include <vector>
#include "engine.h"

class AcidProcessor : public juce::AudioProcessor {
public:
    AcidProcessor();

    void prepareToPlay(double sampleRate, int blockSize) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported(const BusesLayout& layouts) const override;
    void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }
    const juce::String getName() const override { return "ACID ENGINEER"; }
    bool acceptsMidi() const override { return true; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0.1; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram(int) override {}
    const juce::String getProgramName(int) override { return {}; }
    void changeProgramName(int, const juce::String&) override {}
    void getStateInformation(juce::MemoryBlock&) override;
    void setStateInformation(const void*, int) override;

    // ---- message thread, called by the editor ----
    void handleUiMessage(const juce::var& message);
    juce::var stateForUi() const;        // {name, params:{id:value}, pattern:[...], playing}
    juce::var telemetryForUi();          // {fc, fc2, steps:[{i,acc}], scope:[...], params:{changed}, cpu}
    juce::var tableForUi(int table);       // phase 8: {t, data:[8 x 128]} or data null
    int editorW = 1100, editorH = 820;     // phase 8: the window's size, kept with the state
    juce::var loadSoundFromUi(const juce::var& message);  // {name, data: base64 16-bit PCM} -> the analysis
    void freeOldSounds();

    juce::AudioProcessorValueTreeState apvts;

private:
    struct Command { int type, a, b, c, d, e, f = 100, g = 1, h = 0; };  // kStep: f chance %, g ratchet, h mod x 1000
    enum : int { kStep, kNoteOn, kNoteOff, kPlay, kStop };
    void push(Command c);
    void pushPattern();

    static juce::AudioProcessorValueTreeState::ParameterLayout makeLayout();

    // Loaded sounds (phase 3b). The message thread builds each Sound in its own
    // heap block and offers it in pendingSound_; the audio thread takes it at the
    // start of a block and reports it in liveSound_. Sounds older than the live
    // one are freed on the message thread, so the audio thread never frees.
    void installSound(const juce::String& name, const juce::String& b64);
    juce::var soundInfo() const;
    std::atomic<ae::Sound*> pendingSound_{nullptr};
    std::atomic<const ae::Sound*> liveSound_{nullptr};
    std::vector<std::unique_ptr<ae::Sound>> sounds_;   // message thread, oldest first
    juce::CriticalSection soundLock_;                   // name and data, read when the host saves
    juce::String soundName_, soundB64_;

    ae::Engine engine_;
    std::array<std::atomic<float>*, ae::kParamCount> raw_{};   // null = not exposed to the host yet
    std::array<float, ae::kParamCount> applied_{};             // audio thread: last value sent to the core
    std::array<float, ae::kParamCount> shownInUi_{};           // message thread: last value the UI saw

    juce::AbstractFifo cmdFifo_{256};
    std::array<Command, 256> cmds_{};

    juce::AbstractFifo stepFifo_{64};
    std::array<int, 64> stepEvents_{};   // step index, +100 when accented
    juce::AbstractFifo scopeFifo_{8192};
    std::array<float, 8192> scopeData_{};
    std::array<float, 2048> scopeView_{};  // message thread: most recent samples
    std::atomic<float> cutoff_{420.f}, cutoff2_{1200.f};
    std::atomic<float> mod_[4] = {};
    std::atomic<int> voices_{0};
    std::atomic<float> cpu_{0.f};          // phase 9: render time / block time

    // Phase 9: MPE. Each channel's last bend (-1..1), pressure and slide (CC 74), and
    // the channel each sounding note came on. In "normal" mode every channel acts on
    // every note with a ±2 st bend; in "mpe" mode channel 1 is the master (±2 st on
    // every note) and channels 2–16 act on their own notes with mpe.bend semitones.
    std::array<float, 16> chBend_{}, chPress_{}, chSlide_{};
    std::array<int, 128> noteCh_{};
    void sendExpression(int note, int ch);
    void expressChannel(int ch);
    uint32_t lastStepCount_ = 0;

    std::array<ae::Step, ae::kSteps> pattern_{};  // message thread copy, saved with the state
    juce::String presetName_{"Untitled"};
    bool playing_ = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AcidProcessor)
};
