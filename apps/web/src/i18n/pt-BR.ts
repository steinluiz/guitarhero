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
