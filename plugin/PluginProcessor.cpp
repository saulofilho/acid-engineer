#include "PluginProcessor.h"
#include "PluginEditor.h"

namespace {
// Only parameters the core already plays are exposed to the host.
constexpr int kCurrentPhase = 9;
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
    noteCh_.fill(-1); chBend_.fill(0.f); chPress_.fill(0.f); chSlide_.fill(0.f);
    engine_.init(float(sampleRate));
    for (int i = 0; i < ae::kParamCount; ++i) {
        applied_[size_t(i)] = raw_[size_t(i)] ? raw_[size_t(i)]->load() : ae::kParams[i].def;
        engine_.setParam(i, applied_[size_t(i)]);
    }
    for (int i = 0; i < ae::kSteps; ++i) engine_.setStep(i, pattern_[size_t(i)]);
    if (playing_) engine_.play();
    lastStepCount_ = engine_.stepCount();
}

void AcidProcessor::sendExpression(int note, int ch) {
    const bool mpe = applied_[size_t(ae::kMpeMode)] >= .5f;
    const bool member = mpe && ch > 0;
    float bend = (member ? applied_[size_t(ae::kMpeBend)] : 2.f) * chBend_[size_t(ch)];
    if (member) bend += 2.f * chBend_[0];  // the master channel bends every note
    engine_.noteExpression(note, 0, bend);
    engine_.noteExpression(note, 1, chPress_[size_t(ch)]);
    engine_.noteExpression(note, 2, chSlide_[size_t(ch)] > 0.f ? chSlide_[size_t(ch)] : .5f);
}

void AcidProcessor::expressChannel(int ch) {
    const bool mpe = applied_[size_t(ae::kMpeMode)] >= .5f;
    for (int note = 0; note < 128; ++note) {
        const int nc = noteCh_[size_t(note)];
        if (nc < 0) continue;
        if (!mpe || nc == ch || ch == 0) sendExpression(note, mpe ? nc : ch);
    }
}

void AcidProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi) {
    juce::ScopedNoDenormals noDenormals;
    const double t0 = juce::Time::getMillisecondCounterHiRes();

    // 0. A newly loaded sound.
    if (ae::Sound* s = pendingSound_.exchange(nullptr)) {
        engine_.setSound(s->len > 0 ? s : nullptr);
        liveSound_.store(s);
    }

    // 1. Commands from the UI.
    cmdFifo_.read(cmdFifo_.getNumReady()).forEach([this](int idx) {
        const Command& c = cmds_[size_t(idx)];
        switch (c.type) {
            case kStep: { ae::Step st{c.b, c.c != 0, c.d != 0, c.e != 0}; st.prob = c.f; st.ratchet = c.g; st.mod = float(c.h) / 1000.f;
                          engine_.setStep(c.a, st); break; }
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
    float* outR = buffer.getNumChannels() > 1 ? buffer.getWritePointer(1) : nullptr;  // phase 7: stereo effects
    const int n = buffer.getNumSamples();
    int pos = 0;
    for (const auto meta : midi) {
        const int at = juce::jlimit(0, n, meta.samplePosition);
        if (at > pos) { engine_.process(out + pos, outR ? outR + pos : nullptr, at - pos); pos = at; }
        const auto m = meta.getMessage();
        if (m.isNoteOn()) {
            const int note = m.getNoteNumber(), ch = m.getChannel() - 1;
            engine_.noteOn(note);
            noteCh_[note] = ch;
            sendExpression(note, ch);  // the channel's bend, pressure and slide from before the note
        }
        else if (m.isNoteOff()) { engine_.noteOff(m.getNoteNumber()); noteCh_[m.getNoteNumber()] = -1; }
        else if (m.isPitchWheel()) { chBend_[m.getChannel() - 1] = (m.getPitchWheelValue() - 8192) / 8192.f; expressChannel(m.getChannel() - 1); }
        else if (m.isChannelPressure()) { chPress_[m.getChannel() - 1] = m.getChannelPressureValue() / 127.f; expressChannel(m.getChannel() - 1); }
        else if (m.isAftertouch()) engine_.noteExpression(m.getNoteNumber(), 1, m.getAfterTouchValue() / 127.f);
        else if (m.isController() && m.getControllerNumber() == 74) { chSlide_[m.getChannel() - 1] = m.getControllerValue() / 127.f; expressChannel(m.getChannel() - 1); }
        else if (m.isAllNotesOff() || m.isAllSoundOff()) { engine_.stop(); engine_.allNotesOff(); }
    }
    if (pos < n) engine_.process(out + pos, outR ? outR + pos : nullptr, n - pos);
    const double used = juce::Time::getMillisecondCounterHiRes() - t0;
    cpu_.store(float(used / (1000.0 * n / getSampleRate())));  // phase 9: share of the block's time spent rendering
    for (int ch = 2; ch < buffer.getNumChannels(); ++ch) buffer.copyFrom(ch, 0, buffer, 0, 0, n);

    // 4. Telemetry.
    cutoff_.store(engine_.cutoffNow());
    cutoff2_.store(engine_.cutoff2Now());
    for (int i = 0; i < 4; ++i) mod_[i].store(engine_.modNow(i));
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
        push({kStep, i, s.note, s.gate, s.accent, s.slide, s.prob, s.ratchet, int(std::lround(s.mod * 1000.f))});
    }
}
// Phase 6: a step from the page or the saved state, with its chance, ratchet and mod value.
static ae::Step stepFrom(const juce::var& m) {
    ae::Step s{juce::jlimit(0, 24, int(m["n"])), bool(m["g"]), bool(m["a"]), bool(m["s"])};
    s.prob = m.hasProperty("p") ? juce::jlimit(0, 100, int(m["p"])) : 100;
    s.ratchet = m.hasProperty("r") ? juce::jlimit(1, 4, int(m["r"])) : 1;
    s.mod = m.hasProperty("m") ? juce::jlimit(0.f, 1.f, float(double(m["m"]))) : 0.f;
    return s;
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
            pattern_[size_t(i)] = stepFrom(m);
            const auto& s = pattern_[size_t(i)];
            push({kStep, i, s.note, s.gate, s.accent, s.slide, s.prob, s.ratchet, int(std::lround(s.mod * 1000.f))});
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

// ---- loaded sounds ----

void AcidProcessor::installSound(const juce::String& name, const juce::String& b64) {
    juce::MemoryOutputStream bytes;
    if (b64.isNotEmpty() && !juce::Base64::convertFromBase64(bytes, b64)) return;
    auto s = std::make_unique<ae::Sound>();
    const auto* p = static_cast<const uint8_t*>(bytes.getData());
    const int n = juce::jmin(int(bytes.getDataSize() / 2), ae::kSoundMax);
    for (int i = 0; i < n; ++i) s->data[i] = float(int16_t(uint16_t(p[2 * i] | (p[2 * i + 1] << 8)))) / 32767.f;
    ae::buildSound(*s, n);  // here, on the message thread: about 90 FFTs
    const juce::ScopedLock sl(soundLock_);  // hosts may restore state off the message thread
    soundName_ = n > 0 ? name.substring(0, 40) : juce::String();
    soundB64_ = n > 0 ? b64 : juce::String();
    ae::Sound* raw = s.get();
    sounds_.push_back(std::move(s));
    pendingSound_.store(raw);  // one the audio thread never took is older than the next: freed later
    freeOldSounds();
}

void AcidProcessor::freeOldSounds() {
    const juce::ScopedLock sl(soundLock_);
    const ae::Sound* live = liveSound_.load();
    for (size_t i = 0; i < sounds_.size(); ++i)
        if (sounds_[i].get() == live) { sounds_.erase(sounds_.begin(), sounds_.begin() + long(i)); return; }
}

juce::var AcidProcessor::soundInfo() const {
    const juce::ScopedLock sl(soundLock_);
    auto* o = new juce::DynamicObject();
    const ae::Sound* s = sounds_.empty() ? nullptr : sounds_.back().get();
    o->setProperty("hz", s ? s->detectedHz : 0.f);
    o->setProperty("root", s ? s->rootHz : ae::kDefaultRootHz);
    o->setProperty("cut", s ? s->cut : 0);
    o->setProperty("cycles", s ? s->cycles : 0);
    return juce::var(o);
}

juce::var AcidProcessor::loadSoundFromUi(const juce::var& m) {
    installSound(m["name"].toString(), m["data"].toString());
    return soundInfo();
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
        o->setProperty("p", s.prob); o->setProperty("r", s.ratchet); o->setProperty("m", s.mod);
        pattern.add(juce::var(o));
    }
    root->setProperty("format", "acid-engineer-preset");
    root->setProperty("version", 1);
    root->setProperty("name", presetName_);
    root->setProperty("params", juce::var(params));
    root->setProperty("pattern", pattern);
    root->setProperty("playing", playing_);
    const juce::ScopedLock sl(soundLock_);
    if (soundB64_.isNotEmpty()) {
        auto* snd = new juce::DynamicObject();
        snd->setProperty("name", soundName_);
        snd->setProperty("rate", ae::kSoundRate);
        snd->setProperty("data", soundB64_);
        snd->setProperty("info", soundInfo());
        root->setProperty("sound", juce::var(snd));
    }
    return juce::var(root);
}

juce::var AcidProcessor::tableForUi(int table) {
    // Built-in tables never change after start-up; the file table belongs to the live sound,
    // which stays alive while it is in sounds_ (freed here, on the message thread, only).
    auto* root = new juce::DynamicObject();
    root->setProperty("t", table);
    const ae::Sound* snd = liveSound_.load();
    juce::Array<juce::var> data;
    for (int f = 0; f < ae::kWtFrames; ++f) {
        const float* fr = ae::wtFrame(table, f, snd);
        if (!fr) { data.clear(); break; }
        for (int i = 0; i < 128; ++i) data.add(fr[i * 8]);
    }
    root->setProperty("data", data.isEmpty() ? juce::var() : juce::var(data));
    return juce::var(root);
}

juce::var AcidProcessor::telemetryForUi() {
    auto* root = new juce::DynamicObject();
    root->setProperty("fc", cutoff_.load());
    root->setProperty("fc2", cutoff2_.load());
    juce::Array<juce::var> mod;
    for (auto& m : mod_) mod.add(m.load());
    root->setProperty("mod", mod);  // LFO 1, LFO 2, mod envelope, LFO 3
    root->setProperty("voices", voices_.load());
    root->setProperty("cpu", cpu_.load());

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
        st.setProperty("p", s.prob, nullptr); st.setProperty("r", s.ratchet, nullptr); st.setProperty("m", s.mod, nullptr);
        pattern.appendChild(st, nullptr);
    }
    state.removeChild(state.getChildWithName("PATTERN"), nullptr);
    state.appendChild(pattern, nullptr);
    state.setProperty("presetName", presetName_, nullptr);
    state.setProperty("editorW", editorW, nullptr);
    state.setProperty("editorH", editorH, nullptr);
    state.removeChild(state.getChildWithName("SOUND"), nullptr);
    {
        const juce::ScopedLock sl(soundLock_);
        if (soundB64_.isNotEmpty()) {
            juce::ValueTree snd("SOUND");
            snd.setProperty("name", soundName_, nullptr);
            snd.setProperty("data", soundB64_, nullptr);  // 16-bit mono PCM at 44.1 kHz, base64
            state.appendChild(snd, nullptr);
        }
    }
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
        ae::Step s{juce::jlimit(0, 24, int(st["n"])), bool(st["g"]), bool(st["a"]), bool(st["s"])};
        s.prob = st.hasProperty("p") ? juce::jlimit(0, 100, int(st["p"])) : 100;
        s.ratchet = st.hasProperty("r") ? juce::jlimit(1, 4, int(st["r"])) : 1;
        s.mod = st.hasProperty("m") ? juce::jlimit(0.f, 1.f, float(st["m"])) : 0.f;
        pattern_[size_t(i)] = s;
    }
    presetName_ = state.getProperty("presetName", "Untitled").toString();
    editorW = juce::jlimit(640, 2560, int(state.getProperty("editorW", 1100)));
    editorH = juce::jlimit(480, 1800, int(state.getProperty("editorH", 820)));
    state.removeChild(pattern, nullptr);
    const auto snd = state.getChildWithName("SOUND");
    installSound(snd["name"].toString(), snd["data"].toString());  // none in the state clears it
    state.removeChild(snd, nullptr);
    apvts.replaceState(state);
    pushPattern();
    if (auto* ed = dynamic_cast<AcidEditor*>(getActiveEditor())) ed->sendState();
}

juce::AudioProcessorEditor* AcidProcessor::createEditor() { return new AcidEditor(*this); }

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new AcidProcessor(); }
