// The plugin's editor is a WebView showing the same UI as docs/play/.
// The page finds window.__JUCE__ and switches to its plugin engine (js/engine-plugin.js).
#pragma once
#include <juce_gui_extra/juce_gui_extra.h>
#include <optional>
#include "PluginProcessor.h"

class AcidEditor : public juce::AudioProcessorEditor, private juce::Timer {
public:
    explicit AcidEditor(AcidProcessor&);
    ~AcidEditor() override;
    void resized() override;
    void sendState();   // push the whole state to the page (after load or a host preset)

private:
    void timerCallback() override;
    std::optional<juce::WebBrowserComponent::Resource> getResource(const juce::String& url);
    juce::WebBrowserComponent::Options makeOptions();

    AcidProcessor& proc_;
    juce::WebBrowserComponent web_;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AcidEditor)
};
