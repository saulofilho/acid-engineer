#include "PluginEditor.h"
#include "BinaryData.h"

namespace {
juce::String mimeFor(const juce::String& name) {
    if (name.endsWith(".html")) return "text/html";
    if (name.endsWith(".css")) return "text/css";
    if (name.endsWith(".js")) return "text/javascript";
    if (name.endsWith(".json")) return "application/json";
    return "application/octet-stream";
}
std::vector<std::byte> toBytes(const void* data, size_t size) {
    const auto* p = static_cast<const std::byte*>(data);
    return {p, p + size};
}
}  // namespace

juce::WebBrowserComponent::Options AcidEditor::makeOptions() {
    return juce::WebBrowserComponent::Options{}
        .withBackend(juce::WebBrowserComponent::Options::Backend::webview2)
        .withWinWebView2Options(juce::WebBrowserComponent::Options::WinWebView2{}
                                    .withUserDataFolder(juce::File::getSpecialLocation(juce::File::tempDirectory)))
        .withNativeIntegrationEnabled()
        .withResourceProvider([this](const juce::String& url) { return getResource(url); })
        .withEventListener("ae", [this](const juce::var& message) {
            const auto type = message["type"].toString();
            if (type == "hello") sendState();
            else if (type == "sound") web_.emitEventIfBrowserIsVisible("soundInfo", proc_.loadSoundFromUi(message));
            else if (type == "table") web_.emitEventIfBrowserIsVisible("table", proc_.tableForUi(int(message["t"])));
            else proc_.handleUiMessage(message);
        });
}

AcidEditor::AcidEditor(AcidProcessor& p)
    : AudioProcessorEditor(p), proc_(p), web_(makeOptions()) {
    addAndMakeVisible(web_);
    web_.goToURL(juce::WebBrowserComponent::getResourceProviderRoot() + "play/index.html");
    setResizable(true, true);
    setResizeLimits(640, 480, 2560, 1800);
    setSize(p.editorW, p.editorH);
    startTimerHz(30);
}

AcidEditor::~AcidEditor() { stopTimer(); }

void AcidEditor::resized() {
    web_.setBounds(getLocalBounds());
    proc_.editorW = getWidth(); proc_.editorH = getHeight();  // phase 8: reopen at this size
}

void AcidEditor::sendState() { web_.emitEventIfBrowserIsVisible("state", proc_.stateForUi()); }

void AcidEditor::timerCallback() {
    web_.emitEventIfBrowserIsVisible("tele", proc_.telemetryForUi());
    proc_.freeOldSounds();
}

// Serve the UI. Debug builds read docs/ from disk so the page can be edited live;
// release builds use the copies compiled into the plugin.
std::optional<juce::WebBrowserComponent::Resource> AcidEditor::getResource(const juce::String& url) {
    const auto path = url.upToFirstOccurrenceOf("?", false, false).fromFirstOccurrenceOf("/", false, false);
    const auto name = path.fromLastOccurrenceOf("/", false, false);
    if (name.isEmpty()) return std::nullopt;
#if JUCE_DEBUG
    const juce::File onDisk = juce::File(ACID_DOCS_DIR).getChildFile(path);
    if (onDisk.existsAsFile()) {
        juce::MemoryBlock mb;
        onDisk.loadFileAsData(mb);
        return juce::WebBrowserComponent::Resource{toBytes(mb.getData(), mb.getSize()), mimeFor(name)};
    }
#endif
    for (int i = 0; i < BinaryData::namedResourceListSize; ++i) {
        if (name == BinaryData::originalFilenames[i]) {
            int size = 0;
            if (const char* data = BinaryData::getNamedResource(BinaryData::namedResourceList[i], size))
                return juce::WebBrowserComponent::Resource{toBytes(data, size_t(size)), mimeFor(name)};
        }
    }
    return std::nullopt;
}
