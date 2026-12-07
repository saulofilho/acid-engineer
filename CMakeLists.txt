# ACID ENGINEER plugin shell (phase 1b): VST3 / AU / standalone with JUCE 8.
# The UI is the same HTML/JS as docs/play/, shown in JUCE's WebView.
#
#   cmake -B build-plugin -G Ninja -DCMAKE_BUILD_TYPE=Release
#   cmake --build build-plugin
cmake_minimum_required(VERSION 3.22)
project(AcidEngineer VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "")
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

include(FetchContent)
FetchContent_Declare(JUCE
  GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
  GIT_TAG 8.0.17-security
  GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(JUCE)

# The core: the same sources the WASM build uses.
add_library(acid_core STATIC core/engine.cpp core/engines.cpp core/filters.cpp core/fx.cpp)
target_include_directories(acid_core PUBLIC core)

juce_add_plugin(AcidEngineer
  COMPANY_NAME "ACID ENGINEER"
  BUNDLE_ID "io.github.saulofilho.acidengineer"
  PLUGIN_MANUFACTURER_CODE Aceg
  PLUGIN_CODE Acen
  FORMATS VST3 AU Standalone
  PRODUCT_NAME "ACID ENGINEER"
  IS_SYNTH TRUE
  NEEDS_MIDI_INPUT TRUE
  NEEDS_MIDI_OUTPUT FALSE
  NEEDS_WEB_BROWSER TRUE
  COPY_PLUGIN_AFTER_BUILD FALSE)

# The UI files the WebView loads (basenames must be unique). Phase 9: every factory
# preset (re-run cmake after `make presets` adds one).
file(GLOB ACID_PRESETS CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/docs/presets/*.json")
juce_add_binary_data(AcidUI SOURCES
  ${ACID_PRESETS}
  docs/play/index.html
  docs/css/site.css
  docs/js/art.js
  docs/js/play.js
  docs/js/engine.js
  docs/js/engine-wasm.js
  docs/js/engine-plugin.js
  docs/js/tour.js
  docs/js/sound.js
  docs/js/themes.js
  docs/js/params.json)

target_sources(AcidEngineer PRIVATE
  plugin/PluginProcessor.cpp
  plugin/PluginEditor.cpp)

target_compile_definitions(AcidEngineer PUBLIC
  JUCE_WEB_BROWSER=1
  JUCE_USE_CURL=0
  JUCE_VST3_CAN_REPLACE_VST2=0
  JUCE_DISPLAY_SPLASH_SCREEN=0
  ACID_DOCS_DIR="${CMAKE_SOURCE_DIR}/docs")

target_link_libraries(AcidEngineer
  PRIVATE
    AcidUI
    acid_core
    juce::juce_audio_utils
    juce::juce_gui_extra
  PUBLIC
    juce::juce_recommended_config_flags
    juce::juce_recommended_lto_flags
    juce::juce_recommended_warning_flags)
