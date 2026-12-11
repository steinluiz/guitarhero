# Arquitetura

O monorepo usa Bun para executar TypeScript, instalar dependências, rodar testes, compilar o servidor e servir a aplicação. O Vite 8 compila a aplicação React 19 com React Compiler. O TypeScript roda em modo estrito, e o Biome verifica formatação, lint e restrições de importação.

## Um engine para navegador e servidor

`@gh/engine` contém o modelo de chart, o julgamento, os combos, as sustentações, o poder e o formato de replay. Um `Chart` reúne notas, batidas, frases de poder, mapa de tempo e seções. Cada nota tem `t`, `lane` (de 0 a 4) e `len`, em milissegundos para os campos de tempo.

`Engine.queue(input)` recebe eventos `down`, `up` e `power` no tempo da música. `Engine.update(t)` avança o estado e emite eventos de acerto, erro, pressão sem nota, mudança de frase ou mudança de poder. A janela de acerto inclui os limites de ±120 ms. `Engine.processUpTo(t, inputs)` reinicia a simulação, reproduz o log até `t` e deixa os eventos futuros na fila. O replay guarda as versões do formato e do engine, o ID do chart, os parâmetros e os comandos.

A renderização lê `engine.liveStats`, uma visão somente leitura reutilizada pelo engine. `engine.stats` devolve uma captura independente que pode ser guardada em resultados, replays de teste e snapshots do React. O ganho de desempenho preserva as regras de pontuação e a ordem dos eventos.

## Navegador

`GameSession` coordena o loop de animação, o `SongClock`, o áudio, os controles, o engine e a pista. O `SongClock` interpola as amostras do áudio em relação ao relógio monotônico e mantém separados os offsets de chart, áudio, entrada e apresentação. O teclado usa `event.timeStamp`. O gamepad usa o timestamp do dispositivo quando disponível e o instante da consulta nos demais casos. A gravação usa esses mesmos timestamps.

`AudioSource` isola a origem do áudio. A interface do jogo usa `YouTubeSource` com um player incorporado e visível. O runtime também oferece `WebAudioSource` para buffers locais. O modo `?dev` carrega sob demanda um diagnóstico que registra o relógio monotônico, a posição, o estado e a velocidade do player do YouTube.

`@gh/highway` desenha a pista, as notas, os efeitos e o HUD em PixiJS. Tenta WebGL, WebGPU e Canvas 2D nessa ordem. O React monta menus, sala, sobreposições e resultados. A interface lê snapshots da sessão via `useSyncExternalStore` a até 4 Hz, enquanto o loop de animação atualiza a pista diretamente. A camada de armazenamento usa chaves versionadas no `localStorage` e migra configurações e gravações existentes.

## Charts e arquivos públicos

`@gh/charts` converte MIDI, Moonscraper e JSON em charts normalizados, agrupados por dificuldade. O ID de um chart é o SHA-256 de seu JSON canônico. A importação e a exportação JSON mantêm compatibilidade com os tempos em segundos usados nas gravações originais. O catálogo compartilhado fica em `apps/song-catalog.ts`, com as capas, os MIDI e a licença da Inter em `apps/web/public`.

## Multiplayer e distribuição

`Bun.serve` atende `/ws`. O protocolo `@gh/protocol` valida as mensagens JSON com Zod em cada direção e inclui a versão do protocolo. As mensagens de conexão também verificam a versão do engine. O servidor mantém salas e sessões em memória. O `RoomActor` decide as transições, e a camada de transporte executa efeitos como temporizadores e envio de mensagens. Cada sala tem um tópico de publicação do Bun.

O dono escolhe música e dificuldade. O servidor espera os jogadores carregarem o chart e anuncia uma hora de início no relógio monotônico. O cliente sincroniza os relógios com ping/pong e envia comandos em lotes numerados. Quando há reconexão, o servidor devolve o estado da partida e os comandos confirmados, e o cliente reenvia o restante. O servidor valida o chart e calcula os resultados oficiais com `@gh/engine`.

Em desenvolvimento o Vite serve a interface e encaminha `/ws` ao Bun, que carrega os charts de `apps/web/public`. Em produção, `apps/server/dist/main.js` serve `apps/web/dist`, usa os charts do build e atende `/healthz` e `/ws` na mesma porta. A imagem Docker contém os dois diretórios de build.

[Como contribuir e rodar os testes](../CONTRIBUTING.md) · [Pesquisa e medições da migração](research/stack-and-architecture.md)
