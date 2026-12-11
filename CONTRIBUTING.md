# Como contribuir

Use Bun 1.4.5 e instale as dependências com `bun install --frozen-lockfile`.

## Estrutura do monorepo

| Workspace | Responsabilidade e dependências |
| --- | --- |
| `packages/engine` (`@gh/engine`) | Modelo de chart, julgamento, pontuação e replays em TypeScript puro, sem dependências. |
| `packages/charts` (`@gh/charts`) | Parsers MIDI, Moonscraper e JSON, normalização e IDs de chart. Usa apenas tipos do engine. |
| `packages/protocol` (`@gh/protocol`) | Tipos e esquemas Zod das mensagens WebSocket. Usa Zod e tipos do engine. |
| `packages/highway` (`@gh/highway`) | Renderização da pista e do HUD. Usa PixiJS e tipos do engine. O demo pode usar os parsers. |
| `apps/server` (`@gh/server`) | Servidor Bun, salas e pontuação oficial. Usa engine, charts e protocolo, sem dependências de React ou da pista. |
| `apps/web` (`@gh/web`) | Interface React, sessão de jogo, relógio, áudio, entrada e cliente multiplayer. Integra os quatro pacotes. |

Use os pontos de entrada `@gh/*` ao importar de outro workspace. Os dados compartilhados por web e servidor, como o catálogo, ficam em `apps/`. O Biome e `scripts/check-boundaries.ts` verificam as fronteiras dos pacotes.

## Determinismo

- Use milissegundos de música como números de precisão dupla. O chamador fornece o tempo, inclusive durante a contagem regressiva.
- Enfileire os comandos em ordem temporal. Empates mantêm a ordem de inserção. Grave o comando efetivo devolvido por `Engine.queue` para preservar o timestamp ajustado pelo engine.
- Mantenha DOM, APIs de runtime, relógio do sistema, `Date`, `Math.random` e iteração com ordem instável fora do engine. Use aritmética exata onde possível e evite as funções que o ECMAScript permite aproximar, como `Math.sin`, `Math.exp` e `Math.pow`.
- Preserve a independência da cadência de frames. O engine integra sustentações e poder em tempo de música e ancora a pontuação nas transições das regras.
- Faça efeitos visuais reagirem aos eventos do engine. Use `engine.liveStats` para leituras imediatas na renderização e `engine.stats` para guardar resultados e capturas para o React.

## Verificações

```sh
bun test
bun test tests/charts.test.ts tests/golden-replays.test.ts
bun run typecheck
bun run lint
bun run build
bun --bun playwright install chromium firefox webkit
bun run test:determinism
bun run test:e2e
```

No Linux, use `bun --bun playwright install-deps chromium firefox webkit` se faltarem bibliotecas de sistema para os navegadores. As fixtures em `tests/fixtures/legacy/` são a referência congelada dos parsers e replays originais. A suíte documenta em código duas diferenças intencionais de timing. O teste de determinismo compara IDs de chart, estatísticas, frases e eventos entre Bun, Chromium, Firefox e WebKit. O teste E2E inicia Vite e Bun e usa áudio simulado no Chromium para cobrir o jogo Solo, a gravação, a importação, a exportação e a reconexão em Multiplayer.

## Commits e PRs

Use Conventional Commits, por exemplo `fix(charts): preserve sustain lengths` ou `docs: document calibration`. Nunca redesenhe a interface em um PR de refatoração. Preserve o comportamento, a aparência e os textos em pt-BR durante a refatoração.

[Arquitetura](docs/architecture.md)
