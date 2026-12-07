// Guided tour of /play/: one control at a time, a task, and the tour waits until it is done.
// Chapters grow with the phases. Steps are data: target, words, and a check on the live state.
//
// The page hands in an api:
//   api.get(id)      current value of a parameter
//   api.playing()    is the sequencer running
//   api.pattern()    the 16 steps [{n,g,a,s}]
//   api.notes()      how many notes were played on the keys so far
//   api.held()       how many keys are held down right now

const KEY = "acid-engineer/tour";
const save = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };

const P = id => `[data-param="${id}"]`;
// A step that is playing but does not have `k` (accent / slide) yet, so the task asks for a change.
function freeStep(a, k){
  const p = a.pattern(), order = [4,7,12,2,10,0,6,14,1,3,5,8,9,11,13,15];
  return order.find(i => p[i].g && !p[i][k]) ?? order.find(i => !p[i][k]) ?? 4;
}
const val = (x, b) => typeof x === "function" ? x(b) : x;
// Done once the knob has gone above `hi` and then come back below `lo` during this step.
function upDown(a, s, id, hi, lo){ if (a.get(id) > hi) s.up = true; return !!s.up && a.get(id) < lo; }

/** Chapter 1: the acid voice (phases 0–1). `done` gets the api and the state when the step began. */
export const CHAPTERS = [{
  id: "voice", title: "The acid voice", steps: [
    { id:"play", at:"#play", title:"Start the loop",
      text:"The sequencer plays 16 steps over and over. Everything you change from here on, you hear right away.",
      task:"Press Play (or the space bar).", done:a=>a.playing() },
    { id:"face", at:".screen", title:"The filter has a face",
      text:"The mouth is drawn from the real lowpass filter: its shape is how loud each frequency comes through. Watch it while you turn the next knobs." },
    { id:"cutoff-down", at:P("filter.cutoff"), title:"Cutoff: how bright",
      text:"A lowpass filter lets the low frequencies through and cuts the high ones. Cutoff is where the cutting starts.",
      task:"Turn Cutoff below 250 Hz: dark and muffled.", done:a=>a.get("filter.cutoff")<250 },
    { id:"cutoff-up", at:P("filter.cutoff"), title:"Open it up",
      text:"Higher cutoff lets more harmonics through, so the saw sounds buzzy and bright again.",
      task:"Turn Cutoff above 1.2 kHz.", done:a=>a.get("filter.cutoff")>1200 },
    { id:"res", at:P("filter.res"), title:"Resonance: the squelch",
      text:"Resonance feeds the filter back on itself, so frequencies right at the cutoff ring louder. In the mouth it is the peak at the corner.",
      task:"Turn Res above 20 dB.", done:a=>a.get("filter.res")>20 },
    { id:"env", at:P("filter.env"), title:"Env mod: the sweep",
      text:"On every note an envelope pushes the cutoff up and lets it fall back. Env mod is how far it pushes.",
      task:"Turn Env mod above 0.85.", done:a=>a.get("filter.env")>.85 },
    { id:"decay", at:P("filter.decay"), title:"Env decay: how fast it falls",
      text:"Env decay is how long the sweep takes to fall back. Short is a pluck, long is a wah.",
      task:"Make Env decay shorter than 0.15 s.", done:a=>a.get("filter.decay")<.15 },
    { id:"wave", at:P("osc.wave"), title:"Saw or square",
      text:"The oscillator makes the raw tone. A saw has every harmonic; a square has only the odd ones, so it sounds hollower.",
      task:"Switch the wave to square.", done:a=>a.get("osc.wave")==="square" },
    { id:"accent", pick:a=>freeStep(a,"a"), at:b=>`[aria-label="Step ${b.k+1} accent"]`, title:"Accent",
      text:"An accented step is louder and opens the filter further, so it pokes out of the line. The face gets star eyes.",
      task:b=>`Turn on Acc for step ${b.k+1}.`, done:(a,b)=>!!a.pattern()[b.k].a },
    { id:"slide", pick:a=>freeStep(a,"s"), at:b=>`[aria-label="Step ${b.k+1} slide"]`, title:"Slide",
      text:"With slide, a step does not restart the note: the pitch glides into the next step instead.",
      task:b=>`Turn on Sld for step ${b.k+1}.`, done:(a,b)=>!!a.pattern()[b.k].s },
    { id:"drive", at:P("amp.drive"), title:"Drive: heat",
      text:"Drive pushes the signal into soft clipping, which adds harmonics and grit. The face gets hot.",
      task:"Push Drive above 0.7.", done:a=>a.get("amp.drive")>.7 },
    { id:"keys", at:"#kbd", title:"Play it yourself",
      text:"The same voice plays from the keys. Notes glide into each other when you hold one key and press the next.",
      task:"Play a note on the keys, or press A on your computer keyboard.", done:(a,s)=>a.notes()>s.notes },
    { id:"end", at:"#rack", title:"That is the whole acid voice",
      text:"Oscillator, filter, envelope, accent, slide and drive: everything a classic acid line is made of. Next chapter: shaping notes and playing chords." },
  ]}, {
  id:"shape", title:"Shape and voices", steps: [
    { id:"model", at:P("filter.model"), title:"A second filter: the ladder",
      text:"The 2-pole filter cuts 12 dB per octave. The ladder chains four poles, 24 dB per octave, with its feedback squeezed by a soft clipper: rounder, darker, and it sings at high resonance. The mouth changes shape too.",
      task:"Switch Model to ladder.", done:a=>a.get("filter.model")==="ladder" },
    { id:"ladder-res", at:P("filter.res"), title:"Make it sing",
      text:"Near the top of Res the ladder rings at the cutoff by itself. Keep the loop playing and listen to the whistle on each note.",
      task:"Turn Res above 22 dB.", done:a=>a.get("filter.res")>22 },
    { id:"attack", at:P("amp.attack"), title:"Attack: how a note starts",
      text:"The amplifier now has an ADSR envelope: Attack, Decay, Sustain, Release. Attack is the time from silence to full level. Short is a click of a start, long is a swell.",
      task:"Turn Attack above 0.08 s.", done:a=>a.get("amp.attack")>.08 },
    { id:"sustain", at:P("amp.sustain"), title:"Decay and Sustain",
      text:"After the attack the level falls (Decay) to the level it holds while the key is down (Sustain). At 1 there is no fall at all, which is the classic acid setting.",
      task:"Turn Sustain below 0.3.", done:a=>a.get("amp.sustain")<.3 },
    { id:"release", at:P("amp.release"), title:"Release: the tail",
      text:"Release is how long a note takes to fade once the key or the step lets go. Long releases let notes overlap into a wash.",
      task:"Turn Release above 0.4 s.", done:a=>a.get("amp.release")>.4 },
    { id:"poly", at:P("voice.mode"), title:"Mono or poly",
      text:"Mono plays one note at a time and glides between held keys, like a bass synth. Poly gives each key its own voice, up to 15 on the keys; the sequencer keeps its own.",
      task:"Switch Voices to poly.", done:a=>a.get("voice.mode")==="poly" },
    { id:"chord", at:"#kbd", title:"Play a chord",
      text:"Each voice has its own oscillator, filter envelope and amplifier. When you ask for more voices than there are, the oldest one fades out in 2 ms and is reused.",
      task:"Hold three keys at once (A, D and G on your computer keyboard make a chord).", done:a=>a.held()>=3 },
    { id:"shape-end", at:"#rack", title:"That is phase 2",
      text:"Two filters, an ADSR on every voice, mono or poly. Set Attack, Sustain and Release back (double-click a knob for its default) to return to the acid sound. Next chapter: Osc B and its five engines." },
  ]}, {
  id:"engines", title:"Five engines", steps: [
    { id:"oscb", at:'section.mod[aria-label="Osc B"]', title:"A second oscillator",
      text:"Osc B sits next to the saw and goes through the same filter, drive and amplifier. It does not make its sound one way: it has five engines, five different ideas of what an oscillator is. Keep the loop playing.",
      task:"Turn Osc B's Level above 0.5.", done:a=>a.get("oscb.level")>.5 },
    { id:"solo", at:P("osc.level"), title:"Hear it alone",
      text:"Turn the saw of Osc A down for a while, so all you hear is Osc B.",
      task:"Turn Osc A's Level below 0.1.", done:a=>a.get("osc.level")<.1 },
    { id:"wavetable", at:P("oscb.morph"), title:"Wavetable: a flip-book of waves",
      text:"A wavetable is a stack of single cycles, one per frame. Morph moves through the stack, so the tone changes shape as you turn. Each frame is stored ten times with fewer and fewer harmonics; high notes read a copy with nothing above the Nyquist limit, so they do not alias.",
      task:"With the engine on wavetable, turn Morph by a third of its range.", done:(a,s)=>a.get("oscb.engine")==="wavetable" && Math.abs(a.get("oscb.morph")-s.morph)>.33 },
    { id:"table", at:P("oscb.table"), title:"Four tables, and yours",
      text:"acid goes from saw to square to a thin pulse; vowel walks through a, e, i, o, u; fold drives a sine into a folder; sync is a saw restarted by a slower cycle. file is made from a sound you load, at the end of this chapter. Try them with Morph.",
      task:"Pick the vowel table.", done:a=>a.get("oscb.table")==="vowel" },
    { id:"fold", at:P("oscb.shape"), title:"Fold",
      text:"Shape folds the wave back on itself when it gets too big, which adds bright, glassy harmonics on top of the table.",
      task:"Turn Fold above 0.5, listen, then back to 0.", done:(a,s)=>upDown(a,s,"oscb.shape",.5,.05) },
    { id:"harmonic", at:P("oscb.engine"), title:"Harmonic: build it from sines",
      text:"Additive synthesis adds up sine waves, one per harmonic, up to 48. Bright tilts their loudness from dark to bright, and Stretch pulls them apart from whole multiples, the way a stiff string or a bell does.",
      task:"Switch the engine to harmonic.", done:a=>a.get("oscb.engine")==="harmonic" },
    { id:"stretch", at:P("oscb.shape"), title:"Stretch it into a bell",
      text:"With the partials no longer at whole multiples, the tone stops sounding like one pitch and starts to ring like metal.",
      task:"Turn Stretch above 0.6, listen, then back to 0.", done:(a,s)=>upDown(a,s,"oscb.shape",.6,.05) },
    { id:"granular", at:P("oscb.engine"), title:"Granular: a cloud of grains",
      text:"Granular plays many tiny slices of a recorded sound at once, each faded in and out. The source here is two seconds of a voice singing a, e, i, o, u, made by the core; the grains are tuned to your note.",
      task:"Switch the engine to granular.", done:a=>a.get("oscb.engine")==="granular" },
    { id:"position", at:P("oscb.morph"), title:"Move through the source",
      text:"Position is where in the source the grains come from, so turning it walks through the vowels. Grain sets how long each grain is: short grains buzz, long ones blur.",
      task:"Turn Position by a third of its range.", done:(a,s)=>Math.abs(a.get("oscb.morph")-s.morph)>.33 },
    { id:"modal", at:P("oscb.engine"), title:"Modal: strike something",
      text:"Modal synthesis models an object that vibrates: one resonator per vibration mode, struck by a short burst of noise on every note. Accents strike harder and brighter.",
      task:"Switch the engine to modal.", done:a=>a.get("oscb.engine")==="modal" },
    { id:"decay", at:P("oscb.shape"), title:"Let it ring",
      text:"Decay is how long the object rings after each strike. High modes die sooner than low ones, as they do in wood and metal.",
      task:"Turn Decay above 0.7.", done:a=>a.get("oscb.shape")>.7 },
    { id:"material", at:P("oscb.morph"), title:"Change the material",
      text:"Material moves the modes: whole multiples at the left (a string), spread apart in the middle (a bar), crowded at the right (a drum skin).",
      task:"Turn Material up to the drum skin (above 0.85), then down to the string (below 0.15).", done:(a,s)=>upDown(a,s,"oscb.morph",.85,.15) },
    { id:"sample", at:P("oscb.engine"), title:"Sample: play a recording",
      text:"The sample engine plays a recording from a start point, faster for higher notes and slower for lower ones, like a tape. The recording plays at its own speed on its root note. Start is where in the recording each note begins.",
      task:"Switch the engine to sample.", done:a=>a.get("oscb.engine")==="sample" },
    { id:"loop", at:P("oscb.shape"), title:"Loop it into a tone",
      text:"Loop repeats a window from Start instead of playing to the end. A long loop repeats a phrase; as it gets shorter it turns into a buzz and then a pitch of its own, which is how early samplers made a short recording last.",
      task:"Turn Loop above 0.8, listen, then back to 0.", done:(a,s)=>upDown(a,s,"oscb.shape",.8,.02) },
    { id:"your-sound", at:".sound", title:"Load your own sound",
      text:"Load a sound file here or drop it anywhere on the page, and Source: file uses it in sample and granular. The core also looks for its pitch, so your notes stay in tune, and cuts eight single cycles from it for the file wavetable. A preset you save keeps the sound inside it." },
    { id:"engines-end", at:P("osc.level"), title:"Mix them",
      text:"Bring the saw back: Osc A and Osc B go into the same filter, so the face still shows the sweep on top of the new sound. Tune on Osc B moves it in semitones, for fifths and octaves. Next chapter: two filters.",
      task:"Turn Osc A's Level above 0.5.", done:a=>a.get("osc.level")>.5 },
  ]}, {
  id:"filters", title:"Two filters", steps: [
    { id:"filter2", at:'section.mod[aria-label="Filter 2"]', title:"A second filter",
      text:"Filter 2 sits after the acid filter. It is off until you pick a type. The face now draws both filters together, so watch its mouth as you go.",
      task:"Set Filter 2's Type to hp (highpass).", done:a=>a.get("filter2.type")==="hp" },
    { id:"f2cut", at:P("filter2.cutoff"), title:"Thin it out",
      text:"A highpass is the mirror of a lowpass: it removes everything below its cutoff. After the acid filter it takes the weight out of the bass line, like a small radio speaker.",
      task:"Turn Filter 2's Cutoff above 2 kHz, listen, then below 100 Hz.", done:(a,s)=>upDown(a,s,"filter2.cutoff",2000,100) },
    { id:"svf", at:P("filter.model"), title:"One filter, four outputs",
      text:"lp, hp, bp and notch are one circuit, a state-variable filter, read at four points: below the cutoff, above it, around it, everything but it. A bandpass keeps only a band around the cutoff, so the envelope sweep turns into a wah.",
      task:"Set Filter 1's Model to bp.", done:a=>a.get("filter.model")==="bp" },
    { id:"notch", at:P("filter.model"), title:"The notch",
      text:"A notch removes a thin band and keeps the rest. Swept by the envelope it sounds like a phaser passing over the line.",
      task:"Set Filter 1's Model to notch.", done:a=>a.get("filter.model")==="notch" },
    { id:"comb", at:P("filter.model"), title:"A comb rings at a pitch",
      text:"A comb adds the sound to itself one period of the cutoff later and feeds it back, so it rings at the cutoff and all its multiples, like a plucked string. Here the cutoff is a pitch, and the envelope bends it.",
      task:"Set Filter 1's Model to comb and turn Res above 20 dB.", done:a=>a.get("filter.model")==="comb" && a.get("filter.res")>20 },
    { id:"formant", at:P("filter.model"), title:"Make it talk",
      text:"The formant filter has three bands placed where a voice puts them for a vowel. Cutoff picks the vowel: low is a, then e, i, o, u. The envelope sweeps through them on every note.",
      task:"Set Filter 1's Model to formant.", done:a=>a.get("filter.model")==="formant" },
    { id:"parallel", at:P("filter2.routing"), title:"Side by side",
      text:"In parallel both filters hear the same input and their outputs are averaged: two different colours of the same note at once.",
      task:"Set Routing to parallel.", done:a=>a.get("filter2.routing")==="parallel" },
    { id:"morph", at:P("filter2.routing"), title:"Morph between them",
      text:"Morph crossfades from Filter 1 (left) to Filter 2 (right), so one knob blends one filter into the other.",
      task:"Set Routing to morph, then turn Morph above 0.9 and back below 0.1.", done:(a,s)=>a.get("filter2.routing")==="morph" && upDown(a,s,"filter2.morph",.9,.1) },
    { id:"oversample", at:P("filter.oversample"), title:"Oversampling",
      text:"Drive bends the wave and makes new harmonics, some higher than the sample rate can hold. Those fold back as tones that are not in the note (aliasing). At 2x and 4x the filters and the drive run at a higher rate, then a steep filter removes what is too high before coming back down.",
      task:"Turn Drive above 0.8 and set Oversample to 4x.", done:a=>a.get("amp.drive")>.8 && a.get("filter.oversample")==="4x" },
    { id:"filters-end", at:"#rack", title:"That is phase 4",
      text:"Two filters, eight types, three routings, and oversampling. For the classic acid sound again: Filter 1 on 2-pole or ladder, Filter 2 off, Drive back near 0.3. Next chapter: modulation, knobs that move by themselves." },
  ]}, {
  id:"modulation", title:"Modulation", steps: [
    { id:"lfo", at:P("mod.depth"), title:"An LFO",
      text:"An LFO is an oscillator too slow to hear as a note: a few cycles a second. Instead of sound it gives a movement, here sent to the cutoff. The pink ring around the Cutoff knob shows where the LFO has taken it right now.",
      task:"Press Play, then turn Depth above 0.4.", done:a=>a.get("mod.depth")>.4 && a.get("mod.dest")==="cutoff" },
    { id:"lfo-rate", at:P("mod.rate"), title:"Slow and fast",
      text:"Slow, it is a filter sweep over bars. Fast, it becomes a wobble, then a buzz in the tone. Rate is in cycles per second (Hz).",
      task:"Turn LFO rate above 8 Hz, listen, then below 0.3 Hz.", done:(a,s)=>upDown(a,s,"mod.rate",8,.3) },
    { id:"lfo-shape", at:P("mod.shape"), title:"The shape of the movement",
      text:"Sine and triangle glide. Saw jumps up and falls. Square flips between two places. Random picks a new place every cycle, the old sample-and-hold sound.",
      task:"Set Shape to random.", done:a=>a.get("mod.shape")==="random" },
    { id:"vibrato", at:P("mod2.dest"), title:"Vibrato",
      text:"LFO 2 is set up for pitch. A small depth at about 5 Hz is a singer's vibrato; a large one is a siren.",
      task:"Set LFO 2 to pitch and turn Depth 2 between 0.02 and 0.15.", done:a=>a.get("mod2.dest")==="pitch" && a.get("mod2.depth")>=.02 && a.get("mod2.depth")<=.15 },
    { id:"tremolo", at:P("mod2.dest"), title:"Tremolo",
      text:"On amp the LFO moves the loudness instead. A square makes it chop on and off; the gain glides for a few milliseconds so it never clicks.",
      task:"Set LFO 2 to amp with the square shape.", done:a=>a.get("mod2.dest")==="amp" && a.get("mod2.shape")==="square" },
    { id:"menv", at:P("menv.amount"), title:"A mod envelope",
      text:"An LFO runs on its own. An envelope starts with every note: up over Env attack, down over Env decay. Each voice has its own, so in a chord every note moves from its own start.",
      task:"Set Env to cutoff and turn Env amount above 0.6.", done:a=>a.get("menv.dest")==="cutoff" && a.get("menv.amount")>.6 },
    { id:"menv-neg", at:P("menv.amount"), title:"Upside down",
      text:"A negative amount moves the other way. On amp, Env amount at -1 makes each note start silent and swell in, like a bowed string or a tape played backwards.",
      task:"Set Env to amp and Env amount below -0.8.", done:a=>a.get("menv.dest")==="amp" && a.get("menv.amount")<-.8 },
    { id:"route", at:P("mx"), title:"Routes",
      text:"Each LFO and the envelope has one destination of its own. Routes add more: any source onto any knob with a pink dot, up to eight at once. LFO 3 has no destination of its own; it only works through routes.",
      task:"Drag LFO 3 onto Cutoff (or press LFO 3, then Cutoff).", done:a=>[1,2,3,4,5,6,7,8].some(i=>a.get(`mx.${i}.src`)==="lfo3" && a.get(`mx.${i}.dest`)==="cutoff") },
    { id:"macro", at:P("macro.1"), title:"Macros",
      text:"A macro is a knob that turns other knobs. Route Macro 1 to two places and one hand moves both: on a stage, or as a single automation lane in the DAW.",
      task:"Route Macro 1 to Res, then turn Macro 1 above 0.8.", done:a=>[1,2,3,4,5,6,7,8].some(i=>a.get(`mx.${i}.src`)==="macro1" && a.get(`mx.${i}.dest`)==="res") && a.get("macro.1")>.8 },
    { id:"mod-end", at:"#rack", title:"That is phase 5",
      text:"Three LFOs, a mod envelope on every voice, four macros and eight routes, with rings that show every move. Set the Depths and Env amount to 0 and remove the routes (×) for the plain sound. Next chapter: the sequencer grows." },
  ]}, {
  id:"sequencer", title:"A living sequencer", steps: [
    { id:"swing", at:P("seq.swing"), title:"Swing",
      text:"Swing makes every second 16th a little late and the one before it a little long, so the bar keeps its length but the line starts to bounce.",
      task:"Press Play and turn Swing above 0.2.", done:a=>a.get("seq.swing")>.2 },
    { id:"chance", at:"#steps", title:"Chance",
      text:"Press a step's note to select it; its Chance, Ratchet and Step mod appear under the grid. At 50 % the step plays about every other time, so a fixed pattern keeps changing. A dashed note has a chance below 100 %.",
      task:"Give any step a Chance between 20 % and 80 %.", done:a=>a.pattern().some(s=>s.g && s.p>=20 && s.p<=80) },
    { id:"ratchet", at:".stepx", title:"Ratchets",
      text:"A ratchet plays the step's note two, three or four times inside the step: the drum-roll of acid lines.",
      task:"Set any playing step's Ratchet to 3 or 4.", done:a=>a.pattern().some(s=>s.g && s.r>=3) },
    { id:"stepmod", at:".stepx", title:"A value for every step",
      text:"Step mod is a number per step, 0 to 1. On its own it does nothing; route the source Step to a knob and each step moves it to its own place, like a second row of notes for the filter.",
      task:"Set two steps' Step mod above 0.5, then drag Step onto Cutoff.", done:a=>a.pattern().filter(s=>s.m>.5).length>=2 && [1,2,3,4,5,6,7,8].some(i=>a.get(`mx.${i}.src`)==="step" && a.get(`mx.${i}.dest`)==="cutoff") },
    { id:"arp", at:P("arp.mode"), title:"The arpeggiator",
      text:"With the arp on, a held chord is played one note at a time, in time with Tempo: up, down, up and down, at random, or in the order you pressed the keys. Octaves repeats the run higher.",
      task:"Set Arp to up and hold two or more keys.", done:a=>a.get("arp.mode")==="up" && a.held()>=2 },
    { id:"seq-end", at:"#transport", title:"That is phase 6",
      text:"Swing, chance, ratchets, a mod value per step and an arpeggiator. Set Arp back to off to play chords again. Next chapter: effects." },
  ]}, {
  id:"effects", title:"Effects", steps: [
    { id:"insert", at:P("ins1.type"), title:"An insert",
      text:"An insert is in the signal's path: everything goes through it. Two inserts run one after the other, then the send. Drive here squares the wave off after the filter, rougher than the Amp's drive because it comes after the volume.",
      task:"Press Play and set Insert 1 to drive with Drive above 0.6.", done:a=>a.get("ins1.type")==="drive" && a.get("ins1.a")>.6 },
    { id:"chorus", at:P("ins2.type"), title:"Chorus: one line, wide",
      text:"A chorus mixes the sound with copies delayed by a few milliseconds that slowly move. Left and right move a quarter cycle apart, so a mono line spreads across the speakers. Listen on headphones.",
      task:"Set Insert 2 to chorus.", done:a=>a.get("ins2.type")==="chorus" },
    { id:"comp", at:P("ins1.type"), title:"Squeeze it",
      text:"A compressor turns loud parts down: above the threshold, every dB in gives 1/ratio dB out. Accents and quiet steps end up close in level, and the line sounds denser.",
      task:"Set Insert 1 to comp with Threshold above 0.6.", done:a=>a.get("ins1.type")==="comp" && a.get("ins1.a")>.6 },
    { id:"reverb", at:P("send.level"), title:"A room",
      text:"The send copies part of the signal into a reverb and adds what comes back. The reverb is eight delay lines feeding each other, losing a little high end each time round, like the walls of a room.",
      task:"Turn Send above 0.4 with the type on reverb.", done:a=>a.get("send.type")==="reverb" && a.get("send.level")>.4 },
    { id:"delay", at:P("send.type"), title:"Echoes in time",
      text:"The delay repeats the line at a note value of the tempo, bouncing between left and right. Feedback sets how many repeats; Tone darkens each one.",
      task:"Set the send to delay with Feedback above 0.5.", done:a=>a.get("send.type")==="delay" && a.get("send.b")>.5 },
    { id:"fx-end", at:"#rack", title:"That is phase 7",
      text:"Two inserts and a send. For the dry acid line: both inserts off and Send at 0. Next chapter: seeing the sound." },
  ]}, {
  id:"visuals", title:"Seeing the sound", steps: [
    { id:"wt3d", at:P("oscb.table"), title:"The table in 3D",
      text:"Under Osc B, the wavetable is drawn as a stack of its frames, one behind the other. The pink line is the frame you hear now: Morph moves it through the stack, and the sound changes with the shape.",
      task:"Turn Osc B Level above 0.5 and move Morph past 0.8.", done:a=>a.get("oscb.engine")==="wavetable" && a.get("oscb.level")>.5 && a.get("oscb.morph")>.8 },
    { id:"spectrum", at:".viewseg", title:"The spectrum",
      text:"The screen can show the wave in time (scope) or its frequencies (spectrum). Each peak is one harmonic. Close the filter and watch the right side of the picture fall away.",
      task:"Switch the screen to spectrum and press Play.", done:a=>a.playing() && document.querySelector('.viewseg [data-view="spectrum"]')?.getAttribute("aria-pressed")==="true" },
    { id:"colours", at:P("mod.depth"), title:"Colours for sources",
      text:"Every modulation source has a colour: LFO 1 pink, LFO 2 sky, LFO 3 green, the mod envelope orange, macros yellow, the step value violet. The ring around a moving knob takes the colour of whatever moves it most.",
      task:"Turn LFO 1 Depth above 0.3.", done:a=>a.get("mod.depth")>.3 },
    { id:"vis-end", at:"#rack", title:"That is phase 8",
      text:"A table you can see, a spectrum, and colours that tell you who moves what. In the plugin the window can now be resized from its corner, and it keeps its size. Next chapter: presets and expression." },
  ]}, {
  id:"presets", title:"Presets and expression", steps: [
    { id:"browse", at:"#browse", title:"The preset browser",
      text:"Fifty-odd factory patches, each with tags. The browser stays open while you click through them, so you can hear one after another.",
      task:"Open the browser with the Presets button.", done:()=>!document.getElementById("browser").hidden },
    { id:"tags", at:".brtags", title:"Filter by tags",
      text:"Tags narrow the list; with two chosen, a preset must have both. The search box looks in names, tags and descriptions.",
      task:"Press the pad tag.", done:()=>document.querySelector('.brtags [data-tag="pad"]')?.getAttribute("aria-pressed")==="true" },
    { id:"audition", at:"#nextPreset", title:"Step through",
      text:"◀ and ▶ load the previous and next preset in what the filter shows. Pads are for the keys: hold a chord on the keyboard (A W S E D …).",
      task:"Load a pad and hold two keys.", done:a=>a.get("voice.mode")==="poly" && a.held()>=2 },
    { id:"mpe", at:P("mpe.mode"), title:"One hand per note",
      text:"With an MPE controller, each note gets its own channel: bend, pressure and slide act on that note alone. Bend sets the range in semitones; Pressure and Slide how far they move the cutoff and Osc B's morph. In the browser, Connect MIDI asks for your MIDI inputs.",
      task:"Set MIDI to mpe.", done:a=>a.get("mpe.mode")==="mpe" },
    { id:"presets-end", at:"#rack", title:"That is phase 9",
      text:"Presets, MPE and a CPU readout at the bottom of the page. Save your own patches with Save; they load back with Load or by dropping the file on the page. That is the whole synth." },
  ]}];

const ALL = CHAPTERS.flatMap(c => c.steps.map(s => ({...s, chapter:c})));

export function tourIndex(id){ const i = ALL.findIndex(s=>s.id===id); return i<0 ? 0 : i; }
export function savedStep(){ const s = load(); return s && s.i>0 && s.i<ALL.length ? s.i : 0; }

let ui = null;

/** Start (or resume) the tour at step index `i`. */
export function startTour(api, i = 0){
  stopTour();
  const ring = document.createElement("div"); ring.className = "tour-ring"; ring.setAttribute("aria-hidden","true");
  const card = document.createElement("div"); card.className = "tour-card"; card.setAttribute("role","dialog"); card.setAttribute("aria-label","Guided tour");
  card.innerHTML = `<p class="tour-n mono"></p><h2></h2><p class="tour-t"></p><p class="tour-task mono" aria-live="polite"></p>
    <div class="tour-b"><button type="button" class="btn wh" data-a="back">Back</button><button type="button" class="btn wh" data-a="close">Close</button><button type="button" class="btn" data-a="next">Next</button></div>`;
  document.body.append(ring, card);
  ui = {api, ring, card, i:-1, began:null, doneAt:0, raf:0};
  card.addEventListener("click", e => { const a = e.target.closest("button")?.dataset.a; if (a==="next") go(ui.i+1); else if (a==="back") go(ui.i-1); else if (a==="close") stopTour(); });
  addEventListener("keydown", onKey);
  go(i);
  const tick = () => { if (!ui) return; place(); check(); ui.raf = requestAnimationFrame(tick); };
  ui.raf = requestAnimationFrame(tick);
}
export function stopTour(){
  if (!ui) return;
  cancelAnimationFrame(ui.raf); removeEventListener("keydown", onKey);
  ui.ring.remove(); ui.card.remove(); ui = null;
  dispatchEvent(new Event("tourclosed"));
}
function onKey(e){ if (e.key==="Escape" && ui){ e.preventDefault(); stopTour(); } }

function go(i){
  if (!ui) return;
  if (i>=ALL.length){ save({i:0}); stopTour(); return; }
  i = Math.max(0, i);
  const s = ALL[i]; ui.i = i; ui.doneAt = 0;
  ui.began = {notes: ui.api.notes(), morph: ui.api.get("oscb.morph")};
  if (s.pick) ui.began.k = s.pick(ui.api);
  save({i});
  const c = ui.card;
  c.querySelector(".tour-n").textContent = `${s.chapter.title} · ${i+1} / ${ALL.length}`;
  c.querySelector("h2").textContent = s.title;
  c.querySelector(".tour-t").textContent = s.text;
  c.querySelector(".tour-task").textContent = val(s.task, ui.began) || "";
  c.querySelector("[data-a=back]").disabled = i===0;
  c.querySelector("[data-a=next]").textContent = i===ALL.length-1 ? "Finish" : "Next";
  const t = document.querySelector(val(s.at, ui.began));
  if (t){ t.scrollIntoView({block:"center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}); }
  // Focus the control so keys work at once; otherwise the card.
  const f = t && (t.tabIndex>=0 ? t : t.querySelector("button,[tabindex='0']"));
  (f || c.querySelector("[data-a=next]")).focus({preventScroll:true});
  check(true);
}
function check(first){
  const s = ALL[ui.i], task = ui.card.querySelector(".tour-task"), next = ui.card.querySelector("[data-a=next]");
  if (!s.done){ next.disabled = false; return; }
  const ok = !!s.done(ui.api, ui.began);
  next.disabled = !ok;
  ui.card.classList.toggle("ok", ok);
  if (!ok && ui.doneAt){ ui.doneAt = 0; task.textContent = val(s.task, ui.began); }   // undone: ask again
  if (ok && !ui.doneAt){
    ui.doneAt = performance.now();
    task.textContent = "✓ " + val(s.task, ui.began);
    if (!first) setTimeout(() => { if (ui && ALL[ui.i]===s) go(ui.i+1); }, 900);   // hear it, then move on
  }
}
function place(){
  const s = ALL[ui.i], t = document.querySelector(val(s.at, ui.began)), r = t?.getBoundingClientRect(), {ring, card} = ui;
  if (!r || !r.width){ ring.style.display = "none"; card.style.left = "50%"; card.style.top = "50%"; card.style.transform = "translate(-50%,-50%)"; return; }
  const pad = 8;
  Object.assign(ring.style, {display:"block", left:(r.left-pad)+"px", top:(r.top-pad)+"px", width:(r.width+2*pad)+"px", height:(r.height+2*pad)+"px"});
  const cw = card.offsetWidth, ch = card.offsetHeight, vw = innerWidth, vh = innerHeight, gap = 16;
  let top = r.bottom + pad + gap;
  if (top + ch > vh - 8) top = r.top - pad - gap - ch;          // no room below: go above
  if (top < 8) top = Math.min(vh - ch - 8, Math.max(8, r.top));  // tall target: overlap its edge
  const left = Math.min(vw - cw - 8, Math.max(8, r.left + r.width/2 - cw/2));
  Object.assign(card.style, {left:left+"px", top:top+"px", transform:"none"});
}
