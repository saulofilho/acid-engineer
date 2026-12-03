# ACID ENGINEER: plano

Sintetizador de estudo em dois formatos. **Nome: ACID ENGINEER** (em inglês; nenhum
synth com esse nome encontrado em 2026-12-02). **Identidade visual (v0.4, escolhida):**
"Fest patchwork": pôster de festival psicodélico, com mosaico de blocos de padrões
onde cada padrão é um sinal (saw = zigue-zague, square = ameia, sine = ondas,
ressonância = anéis, alto-falante = disco hipnótico, ruído = confete), cores chapadas
fortes em contorno de tinta grosso, Archivo 900 condensada em caixas empilhadas, e no
centro o nosso synth em cartum (gabinete rosa, cabos de patch, teclado) com a tela do
rosto amarelo, cuja boca = curva real do lowpass. Proposta jogável em
`docs/proposal-fest/index.html`; a direção anterior (acid chrome, v0.3) fica no mood board
em `docs/moodboard/index.html`. O DSP de partida está em `../sintese-cpp`.

Um sintetizador no estilo do Pigments (vários motores, dois filtros, modulação
visual, sequenciador e efeitos), com visual próprio, que roda:

- **como plugin** (VST3/AU + standalone) dentro do Ableton;
- **no navegador** (WebAssembly + Web Audio), publicável no GitHub Pages.

O objetivo é aprender. Cada fase termina com algo tocável nos dois formatos,
testado e explicado num README de estudo.

## Arquitetura: um núcleo, duas cascas

```
            ┌──────────────── núcleo C++ (sem dependências) ────────────────┐
            │  dsp/      motores, filtros, modulação, efeitos (já começou)  │
            │  engine/   vozes, parâmetros, matriz, presets (JSON), MIDI    │
            └──────────────┬──────────────────────────────┬─────────────────┘
                           │                              │
              casca PLUGIN (JUCE 8)            casca WEB (Emscripten)
              AudioProcessor ↔ engine          AudioWorklet ↔ engine.wasm
              MIDI e tempo do host             Web MIDI + teclado na tela
              arquivos: FileChooser            arquivos: arrastar e soltar
                           │                              │
                           └──── UI ÚNICA em HTML/JS ─────┘
                     (no plugin via WebView do JUCE 8; na web, a própria página)
```

### Decisões que fazem os dois formatos caberem num projeto só

1. **O núcleo não conhece JUCE nem o navegador.** Ele recebe blocos de áudio,
   eventos MIDI e mudanças de parâmetro, e devolve áudio e dados para a interface.
   Esse mesmo código compila nativo e para WASM.
2. **Os parâmetros são definidos uma vez** (uma tabela em C++ com id, faixa,
   padrão, unidade e curva). Dela saem os parâmetros automatizáveis do JUCE, o
   formato dos presets e a interface web.
3. **Uma interface só, em HTML/Canvas/WebGL.** No plugin, ela roda dentro da
   WebView do JUCE 8. Na web, é a própria página. Não há duas interfaces para manter.
4. **Uma ponte com o mesmo protocolo nos dois lados:**
   - da interface para o núcleo: `setParam(id, valor)`, `noteOn/Off`, `loadWavetable(bytes)`;
   - do núcleo para a interface, a ~60 Hz: valores de modulação, osciloscópio, espectro, passo do sequenciador.
   No plugin, isso passa pelas funções nativas da WebView. Na web, passa pela
   `MessagePort` do AudioWorklet.
5. **Os presets são JSON idênticos,** então um patch feito no navegador abre no plugin e vice-versa.
6. **Há testes de equivalência:** o mesmo MIDI é renderizado nativo e em WASM, e as
   duas saídas são comparadas com tolerância. Resultados bit a bit iguais não são
   garantidos, mas diferenças audíveis devem ser zero.

### O que muda entre os formatos

| Tema | Plugin | Web |
|---|---|---|
| Tempo / sync | Tempo e posição do host | Relógio interno ou MIDI clock via Web MIDI |
| CPU | SIMD nativo, 16+ vozes | WASM SIMD, alvo de 8 vozes, qualidade ajustável |
| Arquivos | Disco, caminhos salvos no preset | Arrastar e soltar; dados embutidos no preset |
| Latência | Buffer do host | Buffer de 128 amostras do AudioWorklet + `latencyHint` |
| Áudio na interface | Thread de mensagem do JUCE | `postMessage` (sem SharedArrayBuffer, porque o GitHub Pages não define os headers COOP/COEP) |
| Distribuição | `.vst3` / `.component` / app | GitHub Pages |

## Fases

Cada fase entrega **as duas cascas funcionando**. Primeiro o DSP é escrito e
testado no núcleo; depois ele é ligado às cascas.

| # | Fase | Entrega | Você aprende |
|---|---|---|---|
| 0 | **Esqueleto** | Monorepo com CMake. Plugin JUCE que abre no Ableton e passa no pluginval; página web com AudioWorklet + WASM. Os dois tocam uma senoide por MIDI. Build e testes num comando | Ciclo de vida de plugin, threads de áudio, Emscripten, AudioWorklet |
| 1 | **Voz e ponte** | VA + ladder + ADSR, 16 vozes, roubo com fade, suavização. Tabela única de parâmetros. Interface HTML mínima nos dois formatos | Gerenciamento de vozes, smoothing, ponte interface ↔ áudio |
| 2 | **Motores** | Dois slots + utility: wavetable (carregando `.wav` com mipmaps via FFT), sample, harmonic, granular, modal | Cada técnica de síntese; carregar arquivos fora da thread de áudio |
| 3 | **Filtros** | Dois filtros em série/paralelo/morph; ladder, SVF, comb, formant e outros; oversampling nos não lineares | ZDF/TPT, saturação, oversampling |
| 4 | **Modulação** | Três envelopes, três LFOs, functions desenháveis, random, combinadores, quatro macros; arrastar e soltar; anéis animados nos knobs | Taxa de controle vs. áudio, modulação por voz vs. global, telemetria para a interface |
| 5 | **Sequenciador** | Sequenciador generativo (probabilidade, ratchet, modulação por passo) e arpejador | Sync com o host / relógio próprio, eventos MIDI |
| 6 | **Efeitos** | Dois inserts + um send; reverb (FDN), delay, chorus, distorção, EQ, compressor | Reverb, delays modulados, dinâmica |
| 7 | **Interface visual** | Wavetable em 3D (WebGL), osciloscópio e espectro, cores por fonte de modulação, redimensionável | WebGL, interface reativa sem travar o áudio |
| 8 | **Presets e lançamento** | Navegador de presets com tags, ~50 presets, MPE, perfil de CPU, site no Pages com o synth tocável | Serialização, otimização, publicação |

Da fase 2 em diante a ordem é flexível. A fase 4 (modulação) pode vir logo depois da 1.

## Riscos conhecidos

- **WebView no plugin:** animação a 60 Hz dentro da WebView pode pesar. Plano B:
  mandar menos dados ou desenhar os visualizadores pesados em JUCE nativo.
- **CPU no navegador:** granular e aditiva são caros. Os parâmetros de qualidade
  (número de grãos, parciais, oversampling) ficam expostos desde o começo.
- **Licença do JUCE:** a licença gratuita cobre uso pessoal e estudo. Distribuir o
  plugin publicamente exige revisar os termos da versão escolhida.

## Leitura de apoio

- Vadim Zavalishin, *The Art of VA Filter Design* (gratuito): filtros.
- Will Pirkle, *Designing Software Synthesizer Plug-Ins in C++*: arquitetura.
- Documentação do JUCE 8 (WebView UI) e da Web Audio API (AudioWorklet).
