<img src="apps/web/src/ui/icon.svg" width="64" height="64" alt="">

# Rock Hero

Jogo de ritmo de guitarra para navegador. Acerte as notas nas cinco pistas ao som do YouTube, jogue sozinho ou crie uma sala com amigos. O catálogo inclui Mr. Brightside, Scar Tissue e Toxicity.

## Desenvolvimento

A única ferramenta de desenvolvimento necessária é o [Bun](https://bun.sh/) 1.4.5.

```sh
bun install
bun run dev
```

Abra http://localhost:5173. O comando inicia o Vite e o servidor Bun. O Vite encaminha as conexões de multiplayer ao servidor.

## Produção

```sh
bun install --frozen-lockfile
bun run build
bun apps/server/dist/main.js
```

Abra http://localhost:8080. O servidor entrega o site, atende o WebSocket em `/ws` e responde a `GET /healthz`. Use a variável `PORT` para mudar a porta.

### Docker

```sh
docker build -t guitarhero .
docker run --rm -p 8080:8080 guitarhero
```

## Controles

| Tecla | Ação |
| --- | --- |
| `↑` / `↓`, `←` / `→`, `Enter` | No setlist, escolha a música, escolha a dificuldade e toque. |
| `A S J K L` ou `1 2 3 4 5` | Toque as cinco pistas da esquerda para a direita. Segure a tecla nas notas longas. |
| Espaço | Ative o poder quando a luz ciano atingir a marca central nas bordas da pista. Cada frase de estrelas completa vale 25%. |
| `Esc` | Pause ou retome com contagem no Solo. No Multiplayer, confirme a saída. |
| `M` | Silencie ou restaure o volume. |
| `↑` / `↓` | Aumente ou diminua o offset em 10 ms quando ele estiver editável. |
| `PgUp` / `PgDn` | Aumente ou diminua o offset em 250 ms quando ele estiver editável. |

Se a música ficar carregando, clique na pista para tentar iniciar o vídeo novamente.

## Charts

Em **Opções da música**, ajuste a velocidade da pista e escolha o chart oficial, um chart importado ou uma gravação sua. Em **Outra música**, cole um link do YouTube e use essas opções para importar um arquivo `.mid`, `.midi` (pista de guitarra), `.chart` (Moonscraper/Clone Hero) ou `.json` exportado pelo jogo. Com **Gravar chart**, toque junto com o vídeo para criar as notas. A gravação fica salva no navegador e pode ser exportada como JSON.

O offset do chart alinha as notas ao vídeo. Quando estiver editável, aumente o valor se as notas chegarem antes do som e diminua se chegarem depois.

## Multiplayer

Em **Multiplayer**, escolha um nome, crie uma sala de até oito pessoas e compartilhe o link de convite ou o código de quatro letras. O dono escolhe a música e a dificuldade. Depois que todos estiverem prontos, o dono inicia a partida. O servidor calcula a pontuação oficial com os comandos de cada jogador e reserva a vaga por até 60 segundos após uma desconexão.

## Calibração e diagnóstico

Em **Calibrar**, use Espaço ou o botão de toque para acompanhar a linha ou a batida da música. A calibração com a linha estima o atraso de entrada, e a calibração com música estima o offset de áudio. Regule o offset visual para alinhar a pista ao que você ouve e salve os ajustes no navegador.

Abra o jogo com `?dev` para liberar o ajuste de offset dos charts do catálogo no Solo e carregar o diagnóstico do relógio do YouTube. Selecione uma música e, no console do navegador, use `ytClock.start()` para coletar amostras e `ytClock.stop()` para encerrar. Veja o resumo em `ytClock.result.summary` ou exporte o JSON com `ytClock.download()`.

### Fluidez e resposta

No Vite, abra `/?perf`, jogue e consulte `window.palcoPerf.summary()` no console. Recarregue para zerar a coleta. `frameMs` mede o intervalo entre callbacks; `renderMs`, a duração da chamada de desenho. `dispatchMs`, `judgmentMs` e `submitMs` medem do timestamp do toque até o recebimento, o julgamento (acerto ou pressão vazia) e o fim do desenho, respectivamente. O envio ao navegador não mede quando a imagem apareceu no monitor.

Com o Chromium do Playwright instalado, rode `bun run bench:play` ou `bun run bench:play --headed`. O teste toca 16 segundos de Mr. Brightside no Expert com relógio simulado e teclas sintéticas, a 1280 × 720, em DPR 1 e 2. Compare p50, p95 e p99 em várias execuções e confira o renderer informado. Para isolar um caminho no Vite, acrescente `&graphics=software` ou `&graphics=gpu` a `/?perf`. O segundo prioriza WebGL, mas não garante aceleração física.

`bun run test:e2e --screenshots` atualiza as [capturas da interface](docs/research/ui-screenshots) com o jogo local e áudio simulado.

[Design](DESIGN.md) · [Arquitetura](docs/architecture.md) · [Como contribuir](CONTRIBUTING.md)
