# ACID ENGINEER build (phase 1a: core, native tests, WebAssembly).
# The plugin shell (JUCE, CMake) arrives in phase 1b.
#
#   make          params + test + wasm + equivalence
#   make test     native tests, writes out/squelch.wav
#   make wasm     docs/wasm/acid-engineer.wasm for the site
#   make equiv    WASM render vs native render (needs node)
#   make profile  CPU per kind of patch (phase 9)
#   make presets  write the factory presets and render each through the WASM core

CXX  ?= clang++
EMCC ?= emcc
CXXFLAGS := -std=c++17 -O2 -Wall -Wextra -Wpedantic -Icore

# macOS Command Line Tools ship incomplete libc++ headers; use the SDK's.
ifeq ($(shell uname),Darwin)
  SDK := $(shell xcrun --show-sdk-path 2>/dev/null)
  ifneq ($(SDK),)
    CXXFLAGS += -stdlib++-isystem $(SDK)/usr/include/c++/v1
    # JUCE runs nested CMake builds (juceaide, the VST3 helper); they read the environment.
    PLUGIN_ENV := CXXFLAGS="-stdlib++-isystem $(SDK)/usr/include/c++/v1" OBJCXXFLAGS="-stdlib++-isystem $(SDK)/usr/include/c++/v1"
  endif
endif

# The tests keep several Engines (about 0.6 MB each) on main's stack.
ifeq ($(shell uname),Darwin)
  TEST_LDFLAGS := -Wl,-stack_size,0x4000000
endif
CORE := core/engine.cpp core/engines.cpp core/filters.cpp core/fx.cpp
HDRS := core/engine.h core/engines.h core/filters.h core/fx.h core/params.gen.h
WASM := docs/wasm/acid-engineer.wasm
EXPORTS := ae_init,ae_param_count,ae_set_param,ae_set_step,ae_note_on,ae_note_off,ae_play,ae_stop,ae_buffer,ae_process,ae_cutoff,ae_step_count,ae_last_step,ae_last_accent,ae_voices,ae_all_notes_off,ae_cutoff2,ae_mod,ae_set_step_x,ae_buffer_r,ae_table_frame,ae_note_expr,ae_sound_data,ae_sound_max,ae_sound_build,ae_sound_hz,ae_sound_root,ae_sound_cut,ae_sound_cycles

.PHONY: all test wasm equiv params clean plugin profile presets
all: params test wasm equiv

params: core/params.gen.h
core/params.gen.h: docs/js/params.json tools/gen_params.py
	python3 tools/gen_params.py

build/native_test: tests/native_test.cpp $(CORE) $(HDRS)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ tests/native_test.cpp $(CORE) $(TEST_LDFLAGS)

test: build/native_test
	@mkdir -p out
	./build/native_test

wasm: $(WASM)
$(WASM): $(CORE) core/wasm_api.cpp $(HDRS)
	@mkdir -p docs/wasm
	$(EMCC) -std=c++17 -O3 -Icore -fno-exceptions -fno-rtti \
	  -sSTANDALONE_WASM --no-entry -sINITIAL_MEMORY=16MB -sSTACK_SIZE=256KB \
	  -sEXPORTED_FUNCTIONS=$(shell echo $(EXPORTS) | sed 's/[^,]*/_&/g') \
	  -o $@ $(CORE) core/wasm_api.cpp

equiv: $(WASM) test
	node tests/wasm_equivalence.mjs

# Phase 9: CPU per kind of patch (native), and every factory preset rendered through the WASM core.
profile: $(CORE) $(HDRS) tools/profile.cpp
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -O3 -o build/profile tools/profile.cpp $(CORE)
	./build/profile

presets: $(WASM)
	python3 tools/make_presets.py
	node tools/check_presets.mjs

# JUCE plugin (VST3 / AU / standalone). The first run downloads JUCE.
plugin: params
	$(PLUGIN_ENV) cmake -B build-plugin -G Ninja -DCMAKE_BUILD_TYPE=Release
	$(PLUGIN_ENV) cmake --build build-plugin

# The paper (docs/paper), built with paper-kit (github.com/saulofilho/paper-kit), cloned next to this repo.
KIT ?= ../paper-kit
CHROME ?= /Applications/Google Chrome.app/Contents/MacOS/Google Chrome

# Measure the core: filter responses, aliasing, CPU (native and WASM), the face's curves; keep the test logs.
paper-measure: build/native_test $(WASM)
	@mkdir -p build/paper out
	$(CXX) $(CXXFLAGS) -o build/paper/measure tools/paper_measure.cpp $(CORE) $(TEST_LDFLAGS)
	./build/paper/measure > build/paper/measure.json
	node tools/paper_mouth.mjs build/paper/measure.json > build/paper/mouth.json
	node tools/paper_bench.mjs > build/paper/bench-wasm.json
	./build/native_test > build/paper/checks.log
	node tests/wasm_equivalence.mjs > build/paper/equiv.log
	$(CXX) $(CXXFLAGS) -O3 -o build/profile tools/profile.cpp $(CORE)
	./build/profile > build/paper/profile.log
	node tools/check_presets.mjs > build/paper/presets.log
	node tools/paper_visuals.mjs > build/paper/visuals.json

# Figure 1: the top row of /play/ captured headless (serve docs/ on port 8891 first).
paper-shot:
	node $(KIT)/tools/shot.mjs http://localhost:8891/play/ docs/paper/fig/play.png \
	  --selector '.rack > :nth-child(-n+3)' --pad 4 --scale 2

# Built, printed, then checked: every decimal has a source, no page leaves a blank column foot.
paper:
	python3 docs/paper/figures.py
	node $(KIT)/tools/build.mjs docs/paper/paper.src.html
	node $(KIT)/tools/paper-pdf.mjs docs/paper/index.html docs/paper/acid-engineer-paper.pdf
	node $(KIT)/tools/check-numbers.mjs docs/paper/index.html --source build/paper/checks.log
	swift $(KIT)/tools/pdf-pages.swift docs/paper/acid-engineer-paper.pdf --gaps

.PHONY: paper paper-measure paper-shot

clean:
	rm -rf build out build-plugin
