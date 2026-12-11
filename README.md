<img src="assets/icon.svg" width="64" height="64" alt="">

# guitarhero

MVP de um jogo de ritmo de guitarra no navegador. A música toca pelo player do YouTube.

## Rodar

```bash
npm install
npm run dev
```

Depois abra http://localhost:5173. O player do YouTube não funciona se você abrir o `index.html` direto pelo arquivo; precisa do servidor.

## Charts

- **Provisório**: gerado no tempo da música (148 BPM). Não segue a guitarra real.
- **Gravar chart**: toque junto com o vídeo e o que você apertar vira o chart. Fica salvo no navegador.
- **Importar**: arquivo `.chart` (Moonscraper/Clone Hero) ou `.json` exportado daqui.

Teclas: `A S J K L` (ou `1`–`5`). `Esc` pausa. `↑`/`↓` ajusta o offset em 10 ms, `PgUp`/`PgDn` em 250 ms.
