// Wrapper mínimo da YouTube IFrame Player API.
// O player precisa ficar visível (>= 200x200) e sem nada por cima — regra da API.

let apiPromise = null;

function loadApi() {
  apiPromise ??= new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return apiPromise;
}

export function parseVideoId(input) {
  const s = (input ?? '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1, 12) || null;
    const v = u.searchParams.get('v');
    if (v) return v;
    const m = u.pathname.match(/\/(?:embed|shorts|live)\/([\w-]{11})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export const STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

export async function createPlayer(elementId, videoId, { onError } = {}) {
  const YT = await loadApi();
  return new Promise((resolve) => {
    const player = new YT.Player(elementId, {
      videoId,
      // Sem barra de controles, sem atalhos de teclado, sem anotações/legendas,
      // sem botão de tela cheia. O jogo controla play/pause.
      playerVars: {
        controls: 0,
        disablekb: 1,
        fs: 0,
        rel: 0,
        iv_load_policy: 3,
        cc_load_policy: 0,
        playsinline: 1,
      },
      events: {
        onReady: () => resolve(player),
        onError: (e) => onError?.(e.data),
      },
    });
  });
}
