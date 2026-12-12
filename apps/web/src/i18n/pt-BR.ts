export const invalidVideo = "Cole um link válido do YouTube.";
export const embedDenied =
  "O dono deste vídeo não permite que ele seja incorporado. Tente outro link.";
export const playerError = (code: number) =>
  `Erro no player do YouTube (${code}).`;
export const connectionFailed = "Não consegui conectar no servidor.";
export const confirmQuit = "Sair da partida? Sua pontuação fica como está.";
export const nameRequired = "Escolha um nome primeiro.";
export const inviteStatus = (code: string) =>
  `Convite para a sala ${code}. Escolha seu nome e clique em Entrar.`;

export const clockUnsynchronized =
  "O relógio do servidor ainda não foi sincronizado.";
export const matchLoadFailed = (message: string) =>
  `Não deu para carregar: ${message}`;

export const ui = {
  mode: "Modo de jogo",
  setlist: "Setlist",
  trackSettings: "Opções da música",
  close: "Fechar",
  chooseSong: "Música",
  solo: "Solo",
  multiplayer: "Multiplayer",
  songs: "Músicas",
  searchSongs: "Pesquisar",
  noSongsFound: (query: string) => `Nenhuma música encontrada para “${query}”.`,
  otherSongs: "Outra música",
  custom: "Outra música",
  youtube: "Link do YouTube",
  youtubeArtist: "YouTube",
  customArtist: "Cole um link do YouTube",
  difficulty: "Dificuldade",
  chart: "Chart",
  sources: {
    official: "Oficial",
    recorded: "Gravado por mim",
    imported: "Importado",
  },
  loadingChart: "Carregando chart…",
  chartError: (message: string) =>
    `Erro ao carregar o chart oficial: ${message}`,
  customHint: "Importe um chart ou grave um tocando junto com o vídeo.",
  noChart: "Sem chart para esta dificuldade.",
  from: {
    official: (charter?: string) =>
      `Chart oficial${charter ? ` (${charter})` : ""}`,
    imported: "Chart importado",
    recorded: "Chart gravado por você",
  },
  notes: (n: number) => `${n} notas`,
  offset: "Offset",
  play: "Jogar",
  record: "Gravar chart",
  import: "Importar chart",
  export: "Exportar",
  noDifficulties: "nenhuma dificuldade de guitarra encontrada no arquivo.",
  imported: (labels: string[]) => `Importado: ${labels.join(", ")}.`,
  importError: (message: string) => `Não consegui ler o arquivo: ${message}`,
  muted: "Silenciar",
  muteTitle: "Silenciar (M)",
  volume: "Volume",
  controls: "Controles",
  keys: "teclas (ou 1–5)",
  volumeKey: "volume ·",
  muteKey: "silenciar",
  space: "Espaço",
  powerLabel: "Poder",
  power: "usar o poder (com 50% ou mais)",
  escape: "pausar ou continuar (no multiplayer: sair)",
  offsetKeys: "ajustam o offset (só em “Outra música”)",
  settings: "Ajustes",
  hitShake: "Tremida ao acertar",
  hitShakes: {
    off: "Desligada",
    weak: "Fraca",
    medium: "Média",
    strong: "Forte",
  },
  paused: "Pausado",
  pause: "Pausar",
  resume: "Continuar",
  quit: "Sair",
  menu: "Menu",
  results: "Resultado",
  fullCombo: "Combo perfeito!",
  again: "Jogar de novo",
  early: "Antes",
  late: "Depois",
  timingMixed: "Tente tocar quando a nota cruzar a linha.",
  timingLate: (ms: number) => `Atraso típico: ${ms} ms.`,
  timingEarly: (ms: number) => `Adiantamento típico: ${ms} ms.`,
  timingOk: "Seu tempo está certinho.",
  applyTiming: (ms: number) =>
    `Corrigir atraso do áudio (${ms > 0 ? "+" : ""}${ms} ms)`,
  timingApplied: "Atraso do áudio corrigido. Vale para a próxima partida.",
  recordAgain: "Gravar de novo",
  saved: "Gravação salva",
  savedAs: "Salvas como chart",
  savedSource: "“Gravado por mim”.",
  empty: "Nenhuma nota gravada.",
  accuracy: "precisão",
  maxCombo: "maior combo",
  hits: "acertos",
  misses: "erros",
  friends: "Jogar com amigos",
  inviteFriends: "Crie uma sala, mande o link e escolham juntos a música.",
  name: "Seu nome",
  namePlaceholder: "Como te chamam",
  create: "Criar sala",
  orJoin: "ou entre numa sala",
  code: "CÓDIGO",
  enter: "Entrar",
  room: "Sala",
  players: "Jogadores",
  copy: "Copiar convite",
  copied: "Link copiado!",
  promptCopy: "Copie o link do convite:",
  leave: "Sair da sala",
  song: "Música",
  you: "(você)",
  host: "dono",
  ready: "Estou pronto",
  isReady: "Pronto ✓",
  start: "Começar partida",
  noSong: "O dono da sala ainda não escolheu a música.",
  busy: "Partida em andamento…",
  choose: "Escolha a música.",
  waitChoose: "Esperando o dono escolher a música.",
  inviteOthers:
    "Mande o convite para alguém entrar (ou comece sozinho para testar).",
  waitReady: "Esperando todo mundo ficar pronto.",
  allReady: "Tudo pronto. Pode começar!",
  waitHost: "Esperando o dono começar.",
  clickReady: 'Clique em "Estou pronto" quando quiser jogar.',
  loadingSong: "Carregando a música…",
  connecting: "Conectando…",
  disconnected: "Conexão com o servidor caiu. Tente entrar de novo.",
  playing: "tocando…",
  left: "saiu",
  rankDetail: (accuracy: number, combo: number) =>
    `${Math.round(accuracy * 100)}% · combo ${combo}`,
  waitEnd: "Esperando os outros terminarem…",
  backRoom: "Voltar para a sala",
  noWebGL:
    "Não foi possível abrir a pista. Verifique se o WebGL está ativado no navegador.",
  calibrate: "Calibrar",
  calibration: "Calibração",
  inputLatency: "Offset de entrada",
  visualOffset: "Offset visual",
  audioLatency: "Offset de áudio",
  tap: "Marcar batida",
  save: "Salvar",
  cancel: "Cancelar",
  inputHelp: "Aperte Espaço ou toque no botão quando o ponto cruzar a linha.",
  visualHelp:
    "Ajuste o ponto até que ele cruze a linha junto com a batida que você ouve.",
  audioHelp:
    "Toque no ritmo da música para medir o atraso do áudio do YouTube.",
  tapAudio: "Medir com a música",
  tapVisual: "Medir com a linha",
  coarse:
    "Seu navegador arredonda os horários das teclas em cerca de 16,67 ms. A precisão da calibração é limitada.",
  spread: (n: number, spread: number) =>
    `${n} batidas · variação de ${spread} ms`,
  calibrateFirst: "Calibre o atraso do seu dispositivo antes de jogar.",
} as const;

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
export const scoreText = (value: number) => value.toLocaleString("pt-BR");
