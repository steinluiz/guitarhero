# Arquitetura

O monorepo usa Bun para executar TypeScript, instalar dependências, rodar testes, compilar o servidor e servir a aplicação. O Vite 8 compila a aplicação React 19 com React Compiler. O TypeScript roda em modo estrito, e o Biome verifica formatação, lint e restrições de importação.

## Um engine para navegador e servidor

`@gh/engine` contém o modelo de chart, o julgamento, os combos, as sustentações, o poder e o formato de replay. Um `Chart` reúne notas, batidas, frases de poder, mapa de tempo e seções. Cada nota tem `t`, `lane` (de 0 a 4) e `len`, em milissegundos para os campos de tempo.

`Engine.queue(input)` recebe eventos `down`, `up` e `power` no tempo da música. `Engine.update(t)` avança o estado e emite eventos de acerto, erro, pressão sem nota, mudança de frase ou mudança de poder. A janela de acerto inclui os limites de ±120 ms. `Engine.processUpTo(t, inputs)` reinicia a simulação, reproduz o log até `t` e deixa os eventos futuros na fila. O replay guarda as versões do formato e do engine, o ID do chart, os parâmetros e os comandos.

A renderização lê `engine.liveStats`, uma visão somente leitura reutilizada pelo engine. `engine.stats` devolve uma captura independente que pode ser guardada em resultados, replays de teste e snapshots do React. O engine 3.0.0 sobe o multiplicador a cada 15 notas de combo em vez de 10 (2x em 15, 3x em 30, 4x em 45). Uma pressão sem nota também falha a frase de estrela em andamento (ou uma cuja primeira nota já está na janela de acerto), e uma frase cuja primeira nota chega com o poder ativo vira notas normais que não carregam nada. O engine 2.0.0 quebra o combo em pressões sem nota (sem contar erro na precisão), limita a fração pública de poder a [0, 1] e atribui as frases em uma passagem pelos intervalos e pelas notas.

## Navegador

`GameSession` coordena o loop de animação, o `SongClock`, o áudio, os controles, o engine e a pista. O `SongClock` interpola as amostras do áudio em relação ao relógio monotônico e mantém separados os offsets de chart, áudio, entrada e apresentação. A extrapolação para depois de 500 ms sem mudança de posição e o julgamento aguarda a próxima amostra. O julgamento usa o mesmo tempo calibrado dos comandos, inclusive na restauração e na contagem regressiva. O teclado usa `event.timeStamp`. O gamepad usa o timestamp do dispositivo quando disponível e o instante da consulta nos demais casos. A gravação usa esses mesmos timestamps.

`AudioSource` isola a origem do áudio. A interface do jogo usa `YouTubeSource` com um player incorporado e visível. Falhas do YouTube incluem o ID do vídeo quando disponível. A sessão tenta iniciar o áudio novamente depois da contagem regressiva e permite a mesma tentativa por clique. O runtime também oferece `WebAudioSource` para buffers locais. O modo `?dev` carrega sob demanda um diagnóstico que registra o relógio monotônico, a posição, o estado e a velocidade do player do YouTube.

`GameSession` encaminha a pressão física à pista sem esperar pelo julgamento. Se o último quadro atrasou pelo menos 500 ms e o relógio está desatualizado, uma nova amostra de áudio pode destravá-lo antes de converter o timestamp. Uma posição realmente congelada não libera novos acertos. A fila só é ordenada se chegarem tempos fora de ordem. `requestAnimationFrame` para no menu, na pausa e no fim; redimensionar solicita um quadro, e iniciar ou retomar reativa o loop.

`@gh/highway` desenha a pista, as notas, os efeitos e o HUD em PixiJS. Em hardware acelerado tenta WebGL, WebGPU e Canvas 2D, nessa ordem. Sem aceleração detectada, tenta Canvas primeiro, com DPR máximo 1 e sem partículas. No Canvas, o fundo da pista ocupa uma camada separada, atualizada apenas ao redimensionar ou mudar o estado do poder. O orçamento adaptativo reduz resolução e efeitos se pelo menos 24 de 60 intervalos válidos de jogo passarem de 25 ms. A redução dura até desmontar o renderer. Não altera o julgamento.

O React monta menus, sala, sobreposições e resultados. A interface lê snapshots da sessão via `useSyncExternalStore`: as fases mudam sem esperar pela amostragem de estatísticas a 4 Hz. A pista lê os dados do engine diretamente. A camada de armazenamento usa chaves versionadas no `localStorage` e migra configurações e gravações existentes.

## Charts e arquivos públicos

`@gh/charts` converte MIDI, Moonscraper e JSON em charts normalizados, agrupados por dificuldade. As frases de poder devem chegar em ordem, com intervalos disjuntos. O parser Moonscraper verifica o limite de 16 MiB e lê as seções em uma passagem. O ID de um chart é o SHA-256 de seu JSON canônico, calculado em TypeScript quando Web Crypto está indisponível. A importação e a exportação JSON mantêm compatibilidade com os tempos em segundos usados nas gravações originais. O catálogo compartilhado fica em `apps/song-catalog.ts`, com as capas, os MIDI e a licença da Inter em `apps/web/public`.

## Multiplayer e distribuição

`Bun.serve` atende `/ws`. O protocolo `@gh/protocol` versão 2 valida as mensagens JSON com Zod em cada direção. A conexão também verifica a versão do engine e pede para recarregar a página em caso de incompatibilidade. O servidor mantém salas e sessões em memória. O `RoomActor` decide as transições, e a camada de transporte executa efeitos como temporizadores e envio de mensagens. Cada sala tem um tópico de publicação do Bun.

O dono escolhe música e dificuldade. O servidor espera os jogadores carregarem o chart e anuncia uma hora de início no relógio monotônico. O cliente sincroniza os relógios com ping/pong e envia um lote numerado por vez. O servidor confirma o lote ou informa se o cliente deve reenviá-lo. Uma recusa definitiva encerra a participação no último comando aceito. O relógio do servidor limita o adiantamento dos comandos e avança o limite de histórico de cada jogador, com tolerância de 30 s. A reconexão abre uma janela de 5 s para reenviar o sufixo desde a desconexão, com a mesma tolerância de histórico. Os comandos confirmados voltam em quadros de até 2.048 eventos, com até 131.072 eventos no replay. O cliente também guarda comandos e solturas durante a contagem regressiva ao sair da página.

O placar projeta sustentações e erros no relógio do servidor sem avançar o estado usado para julgar comandos atrasados. A chegada ao fim do chart e o instante informado ao sair da partida são conferidos nesse relógio antes de finalizar a pontuação. O prazo final termina 85 s após a margem de encerramento do chart e encerra jogadores pendentes no último comando aceito. Os resultados oficiais usam `@gh/engine`, e entradas de jogador inválidas são descartadas individualmente na leitura do quadro.

O servidor limita os recursos em memória e interrompe a leitura de um socket enquanto prepara um chart. As mensagens já recebidas entram em uma fila limitada antes da decodificação.

| Variável de ambiente | Padrão |
| --- | --- |
| `GH_MAX_SESSIONS` | 256 sessões |
| `GH_MAX_ROOMS` | 64 salas |
| `GH_MAX_CUSTOM_CHART_BYTES` | 64 MiB de JSON de charts retidos |
| `GH_MAX_SOCKET_QUEUE_MESSAGES` | 32 mensagens por socket, incluindo a mensagem em processamento |
| `GH_MAX_SOCKET_QUEUE_BYTES` | 10 MiB por socket, incluindo a mensagem em processamento |

Em desenvolvimento o Vite serve a interface e encaminha `/ws` ao Bun, que carrega os charts de `apps/web/public`. Em produção, `apps/server/dist/main.js` serve `apps/web/dist`, usa os charts do build e atende `/healthz` e `/ws` na mesma porta. A imagem Docker contém os dois diretórios de build.

[Como contribuir e rodar os testes](../CONTRIBUTING.md) · [Pesquisa e medições da migração](research/stack-and-architecture.md)
