#include "PluginProcessor.h"
#include "PluginEditor.h"

namespace {
// Only parameters the core already plays are exposed to the host.
constexpr int kCurrentPhase = 3;
bool exposed(int i) { return ae::kParams[i].phase <= kCurrentPhase; }

juce::NormalisableRange<float> rangeFor(const ae::ParamInfo& p) {
    if (!p.log) return {p.min, p.max};
    const float lo = p.min, hi = p.max;
    return {lo, hi,
            [](float a, float b, float n) { return a * std::pow(b / a, n); },
            [](float a, float b, float v) { return std::log(v / a) / std::log(b / a); }};
}
}  // namespace

juce::AudioProcessorValueTreeState::ParameterLayout AcidProcessor::makeLayout() {
    juce::AudioProcessorValueTreeState::ParameterLayout layout;
    for (int i = 0; i < ae::kParamCount; ++i) {
        if (!exposed(i)) continue;
        const auto& p = ae::kParams[i];
        const juce::ParameterID id{p.id, 1};
        if (p.choices[0] != '\0') {
            layout.add(std::make_unique<juce::AudioParameterChoice>(
                id, p.label, juce::StringArray::fromTokens(p.choices, "|", ""), int(p.def)));
        } else {
            layout.add(std::make_unique<juce::AudioParameterFloat>(id, p.label, rangeFor(p), p.def));
        }
    }
    return layout;
}

AcidProcessor::AcidProcessor()
    : AudioProcessor(BusesProperties().withOutput("Output", juce::AudioChannelSet::stereo(), true)),
      apvts(*this, nullptr, "ACID", makeLayout()) {
    for (int i = 0; i < ae::kParamCount; ++i) {
        raw_[size_t(i)] = exposed(i) ? apvts.getRawParameterValue(ae::kParams[i].id) : nullptr;
        shownInUi_[size_t(i)] = ae::kParams[i].def;
    }
    // Squelch, so a fresh instance plays something.
    const int sq[16][4] = {{0,1,1,0},{0,1,0,0},{12,1,0,1},{0,1,0,0},{3,1,0,0},{0,0,0,0},{15,1,1,0},{10,1,0,1},
                           {12,1,0,0},{7,1,0,0},{0,0,0,0},{0,1,1,0},{5,1,0,1},{3,1,0,0},{12,1,1,0},{10,1,0,0}};
    for (int i = 0; i < 16; ++i) pattern_[size_t(i)] = ae::Step{sq[i][0], sq[i][1] != 0, sq[i][2] != 0, sq[i][3] != 0};
    presetName_ = "Squelch";
}

bool AcidProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const {
    const auto out = layouts.getMainOutputChannelSet();
    return out == juce::AudioChannelSet::mono() || out == juce::AudioChannelSet::stereo();
}

void AcidProcessor::prepareToPlay(double sampleRate, int) {
    engine_.init(float(sampleRate));
    for (int i = 0; i < ae::kParamCount; ++i) {
        applied_[size_t(i)] = raw_[size_t(i)] ? raw_[size_t(i)]->load() : ae::kParams[i].def;
        engine_.setParam(i, applied_[size_t(i)]);
    }
    for (int i = 0; i < ae::kSteps; ++i) engine_.setStep(i, pattern_[size_t(i)]);
    if (playing_) engine_.play();
    lastStepCount_ = engine_.stepCount();
}

void AcidProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi) {
    juce::ScopedNoDenormals noDenormals;

    // 1. Commands from the UI.
    cmdFifo_.read(cmdFifo_.getNumReady()).forEach([this](int idx) {
        const Command& c = cmds_[size_t(idx)];
        switch (c.type) {
            case kStep: engine_.setStep(c.a, ae::Step{c.b, c.c != 0, c.d != 0, c.e != 0}); break;
            case kNoteOn: engine_.noteOn(c.a); break;
            case kNoteOff: engine_.noteOff(c.a); break;
            case kPlay: engine_.play(); break;
            case kStop: engine_.stop(); break;
        }
    });

    // 2. Parameters (host automation and UI both land in the APVTS).
    for (int i = 0; i < ae::kParamCount; ++i) {
        if (!raw_[size_t(i)]) continue;
        const float v = raw_[size_t(i)]->load();
        if (v != applied_[size_t(i)]) { applied_[size_t(i)] = v; engine_.setParam(i, v); }
    }

    // 3. Render, splitting the block at MIDI events.
    float* out = buffer.getWritePointer(0);
    const int n = buffer.getNumSamples();
    int pos = 0;
    for (const auto meta : midi) {
        const int at = juce::jlimit(0, n, meta.samplePosition);
        if (at > pos) { engine_.process(out + pos, at - pos); pos = at; }
        const auto m = meta.getMessage();
        if (m.isNoteOn()) engine_.noteOn(m.getNoteNumber());
        else if (m.isNoteOff()) engine_.noteOff(m.getNoteNumber());
        else if (m.isAllNotesOff() || m.isAllSoundOff()) { engine_.stop(); engine_.allNotesOff(); }
    }
    if (pos < n) engine_.process(out + pos, n - pos);
    for (int ch = 1; ch < buffer.getNumChannels(); ++ch) buffer.copyFrom(ch, 0, buffer, 0, 0, n);

    // 4. Telemetry.
    cutoff_.store(engine_.cutoffNow());
    voices_.store(engine_.activeVoices());
    if (engine_.stepCount() != lastStepCount_) {
        lastStepCount_ = engine_.stepCount();
        stepFifo_.write(1).forEach([this](int idx) {
            stepEvents_[size_t(idx)] = engine_.lastStep() + (engine_.lastAccent() ? 100 : 0);
        });
    }
    const int room = juce::jmin(n, scopeFifo_.getFreeSpace());
    const int start = n - room;
    int k = 0;
    scopeFifo_.write(room).forEach([this, out, start, &k](int idx) { scopeData_[size_t(idx)] = out[start + k++]; });
}

void AcidProcessor::push(Command c) {
    cmdFifo_.write(1).forEach([this, c](int idx) { cmds_[size_t(idx)] = c; });
}
void AcidProcessor::pushPattern() {
    for (int i = 0; i < ae::kSteps; ++i) {
        const auto& s = pattern_[size_t(i)];
        push({kStep, i, s.note, s.gate, s.accent, s.slide});
    }
}

void AcidProcessor::handleUiMessage(const juce::var& m) {
    const juce::String type = m["type"].toString();
    if (type == "param") {
        const juce::String id = m["id"].toString();
        if (auto* p = apvts.getParameter(id)) {
            const float v = float(double(m["v"]));
            p->setValueNotifyingHost(p->convertTo0to1(v));
            for (int i = 0; i < ae::kParamCount; ++i) if (id == ae::kParams[i].id) shownInUi_[size_t(i)] = v;
        }
    } else if (type == "step") {
        const int i = int(m["i"]);
        if (i >= 0 && i < ae::kSteps) {
            pattern_[size_t(i)] = ae::Step{int(m["n"]), bool(m["g"]), bool(m["a"]), bool(m["s"])};
            const auto& s = pattern_[size_t(i)];
            push({kStep, i, s.note, s.gate, s.accent, s.slide});
        }
    } else if (type == "note") {
        push({bool(m["on"]) ? kNoteOn : kNoteOff, int(m["m"]), 0, 0, 0, 0});
    } else if (type == "play") {
        playing_ = true; push({kPlay, 0, 0, 0, 0, 0});
    } else if (type == "stop") {
        playing_ = false; push({kStop, 0, 0, 0, 0, 0});
    } else if (type == "name") {
        presetName_ = m["name"].toString().substring(0, 40);
    }
}

juce::var AcidProcessor::stateForUi() const {
    auto* root = new juce::DynamicObject();
    auto* params = new juce::DynamicObject();
    for (int i = 0; i < ae::kParamCount; ++i)
        if (raw_[size_t(i)]) params->setProperty(ae::kParams[i].id, raw_[size_t(i)]->load());
    juce::Array<juce::var> pattern;
    for (const auto& s : pattern_) {
        auto* o = new juce::DynamicObject();
        o->setProperty("n", s.note); o->setProperty("g", s.gate ? 1 : 0);
        o->setProperty("a", s.accent ? 1 : 0); o->setProperty("s", s.slide ? 1 : 0);
        pattern.add(juce::var(o));
    }
    root->setProperty("format", "acid-engineer-preset");
    root->setProperty("version", 1);
    root->setProperty("name", presetName_);
    root->setProperty("params", juce::var(params));
    root->setProperty("pattern", pattern);
    root->setProperty("playing", playing_);
    return juce::var(root);
}

juce::var AcidProcessor::telemetryForUi() {
    auto* root = new juce::DynamicObject();
    root->setProperty("fc", cutoff_.load());
    root->setProperty("voices", voices_.load());

    juce::Array<juce::var> steps;
    stepFifo_.read(stepFifo_.getNumReady()).forEach([this, &steps](int idx) {
        const int e = stepEvents_[size_t(idx)];
        auto* o = new juce::DynamicObject();
        o->setProperty("i", e % 100); o->setProperty("acc", e >= 100);
        steps.add(juce::var(o));
    });
    root->setProperty("steps", steps);

    // Newest scope samples into a sliding window of 2048.
    const int ready = scopeFifo_.getNumReady();
    if (ready > 0) {
        const int keep = juce::jmin(ready, int(scopeView_.size()));
        std::memmove(scopeView_.data(), scopeView_.data() + keep, (scopeView_.size() - size_t(keep)) * sizeof(float));
        int k = 0;
        scopeFifo_.read(ready).forEach([this, ready, keep, &k](int idx) {
            if (k >= ready - keep) scopeView_[scopeView_.size() - size_t(keep) + size_t(k - (ready - keep))] = scopeData_[size_t(idx)];
            ++k;
        });
    }
    juce::Array<juce::var> scope;
    scope.ensureStorageAllocated(int(scopeView_.size()));
    for (float s : scopeView_) scope.add(s);
    root->setProperty("scope", scope);

    // Parameters the host changed since the UI last saw them.
    auto* changed = new juce::DynamicObject();
    bool any = false;
    for (int i = 0; i < ae::kParamCount; ++i) {
        if (!raw_[size_t(i)]) continue;
        const float v = raw_[size_t(i)]->load();
        if (std::abs(v - shownInUi_[size_t(i)]) > 1e-6f) { shownInUi_[size_t(i)] = v; changed->setProperty(ae::kParams[i].id, v); any = true; }
    }
    if (any) root->setProperty("params", juce::var(changed));
    return juce::var(root);
}

void AcidProcessor::getStateInformation(juce::MemoryBlock& dest) {
    auto state = apvts.copyState();
    juce::ValueTree pattern("PATTERN");
    for (const auto& s : pattern_) {
        juce::ValueTree st("STEP");
        st.setProperty("n", s.note, nullptr); st.setProperty("g", s.gate, nullptr);
        st.setProperty("a", s.accent, nullptr); st.setProperty("s", s.slide, nullptr);
        pattern.appendChild(st, nullptr);
    }
    state.removeChild(state.getChildWithName("PATTERN"), nullptr);
    state.appendChild(pattern, nullptr);
    state.setProperty("presetName", presetName_, nullptr);
    if (auto xml = state.createXml()) copyXmlToBinary(*xml, dest);
}

void AcidProcessor::setStateInformation(const void* data, int size) {
    auto xml = getXmlFromBinary(data, size);
    if (!xml) return;
    auto state = juce::ValueTree::fromXml(*xml);
    if (!state.hasType(apvts.state.getType())) return;
    const auto pattern = state.getChildWithName("PATTERN");
    for (int i = 0; i < juce::jmin(ae::kSteps, pattern.getNumChildren()); ++i) {
        const auto st = pattern.getChild(i);
        pattern_[size_t(i)] = ae::Step{juce::jlimit(0, 24, int(st["n"])), bool(st["g"]), bool(st["a"]), bool(st["s"])};
    }
    presetName_ = state.getProperty("presetName", "Untitled").toString();
    state.removeChild(pattern, nullptr);
    apvts.replaceState(state);
    pushPattern();
    if (auto* ed = dynamic_cast<AcidEditor*>(getActiveEditor())) ed->sendState();
}

juce::AudioProcessorEditor* AcidProcessor::createEditor() { return new AcidEditor(*this); }

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new AcidProcessor(); }
