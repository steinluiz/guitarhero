# Palco · direção de jogo

Palco é um jogo de ritmo de cinco pistas para tocar com o teclado ou controle, sozinho ou em sala. O objetivo é sentir a batida e conseguir ler a próxima nota mesmo depois de errar. A interface fala português brasileiro. Atualize este contrato junto com mudanças de interação, aparência ou orçamento de quadro.

## Regras de palco

- A música guia a simulação. `SongClock` separa os ajustes do chart, áudio, entrada e imagem. A janela inclusiva de ±120 ms já aceita toques adiantados. Não guardar um toque fora da janela para transformá-lo em acerto posterior. Replays e servidor recebem o mesmo tempo efetivo do cliente.
- A/S/J/K/L e 1–5 representam as mesmas cinco pistas. Pressionar dá resposta física, mesmo num toque entre dois quadros. Segurar mantém o botão aceso; soltar encerra a sustentação. Só o julgamento confirma um acerto. O alvo não sai do lugar.
- Um erro de tempo apaga a nota. Uma pressão vazia interrompe a sequência e recebe aviso local e sonoro, sem deslocar a pista inteira. O áudio da música tem prioridade; não dobrar cada nota com um clique artificial.
- Frases completas carregam 25% de poder. Com 50%, a carga aparece como trilhos cianos espelhados nas bordas da pista, com marca central e faísca no topo; indicar Espaço ao lado do trilho. Durante o poder, iluminar trilhos, centro da pista e multiplicador, passar todas as notas e caudas para o ciano do poder e fazer a eletricidade crepitar ao longo dos trilhos. Completar uma frase derruba um raio em cada pista do último acorde dela, com um clarão atrás do braço e um trovão.
- Solo pausa com Esc e retoma com contagem. Multiplayer confirma saída, não pausa o grupo. A gravação conserva os mesmos tempos de entrada. O vídeo fica visível e montado entre telas.

## Linguagem visual

- Mesa de amplificador no menu, braço de guitarra no jogo. Fundo carvão, painéis de aço fosco, marfim para texto. Reservar fogo para marca e ação principal; laranja para seleção e foco, ouro para pontuação, ciano para poder, vermelho para erro. Nada de textura sobre as letras ou notas.
- Anton nos números e títulos de impacto; Permanent Marker em anotações e gestos; Oswald nos comandos; Inter nas instruções. Espaçamento em múltiplos de 4 px. Bordas finas e cantos curtos. Seleção não depende só de cor: sublinhado, contorno ou marca lateral. Foco de teclado sempre visível.
- Escolher música → dificuldade → jogar. Capa e artista identificam a seleção. Ferramentas de chart ficam próximas, mas secundárias. Ajuda e calibração não competem com o palco. Nos resultados, mostrar pontuação, precisão, maior sequência, acertos e erros antes da revanche.
- Em jogo: primeiro notas e linha de toque, depois pontuação e sequência, depois carga de poder integrada aos trilhos, por fim vídeo, volume e atalhos. Não usar cartões flutuantes para score, combo ou poder. Em telas estreitas o vídeo fica acima da pista e os indicadores orbitam a pista sem cobrir os alvos. Avisos de sistema nunca se sobrepõem às notas.
- Pontos são uma assinatura inclinada no espaço negativo à esquerda do braço: rótulo manuscrito, número grande e traço vermelho. Combo e multiplicador vivem à direita como uma explosão de tinta; a explosão só cresce ao mudar de multiplicador, não pulsa sem motivo. Sem círculo, dez bolinhas, caixa vazia ou palavra “turbo”.
- O menu é um setlist de papel colado sobre uma fotografia de show; a seleção usa uma faixa de tinta preta, a dificuldade usa recorte claro e o botão principal é uma pincelada amarela com sombra vermelha. Os resultados usam o mesmo papel como ingresso/folha de setlist, para que as telas pertençam ao mesmo mundo.
- A faixa sob o título resume a quantidade de notas em 80 trechos do chart selecionado, não o volume do áudio. A dificuldade deve mudar o desenho junto com o total de notas.
- No alvo, o toque comprime o botão por 58 ms; um acerto ilumina por 100 ms, acende a linha de toque e dá um soco curto no braço (zoom ao redor da linha de toque, então os alvos não saem do lugar). Cada jogador escolhe a força desse soco em Ajustes: desligada, fraca, média ou forte. Âmbar sinaliza uma nota perdida e vermelho uma pressão vazia. Com movimento reduzido, manter o contraste sem compressão, soco, raios, eletricidade, explosões ou partículas.
- A partir de 20 acertos, separar adiantados, centrais (±35 ms) e atrasados no resultado. Essa faixa é só para feedback. Sugerir ajuste de áudio pela mediana apenas se o desvio arredondado chegar a 8 ms e os dois extremos não ultrapassarem simultaneamente 25% dos acertos. Nunca aplicar sem confirmação.

## Orçamento de resposta

- Uma atualização visual por quadro disponível, sem esperar por React, rede ou som. Julgar pelo timestamp original, não pela duração do quadro. Transições de fase não esperam pela amostragem de estatísticas de 250 ms.
- Meta em hardware acelerado a 60 Hz: p95 entre quadros ≤ 20 ms e resposta visual no primeiro quadro disponível. Medir também p99, atrasos de despacho, julgamento e envio ao renderer. Envio não mede apresentação física. Repetir em DPR 1/2 e separar software de hardware.
- Reutilizar sprites, texturas e contadores. Reduzir decoração e resolução antes de sacrificar leitura, precisão ou frequência da simulação. Movimento reduzido mantém os sinais estáticos. Telas paradas não precisam de um loop de desenho.
- Validar com `bun run bench:play` e uma partida em hardware real com áudio. As [capturas atuais](docs/research/ui-screenshots) são geradas pelo E2E; as comparações históricas em `highway-screenshots` não representam a interface atual.

## Créditos visuais

- A fotografia de público em `apps/web/src/ui/print/show.webp` deriva de uma fotografia pública do Unsplash, usada como textura duotônica de fundo: `https://images.unsplash.com/photo-1524368535928-5b5e00ddc76b?w=2240&q=88`. Não é usada como capa de música nem como conteúdo do vídeo.
- O wordmark, a fita, o papel, as pinceladas, os multiplicadores e os efeitos da pista são desenhados para Palco; não são assets de Guitar Hero, Guitar Flash ou Clone Hero.
