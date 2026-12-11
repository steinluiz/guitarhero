// Detecta se o navegador está desenhando com a GPU (aceleração de hardware)
// ou caiu para renderização por software. Não há API oficial para isso, então
// combinamos duas pistas do WebGL.

const SOFTWARE_RENDERERS = /swiftshader|llvmpipe|softpipe|basic render|software|mesa offscreen/i;

export function detectGpu() {
  const ctxOpts = { failIfMajorPerformanceCaveat: true };
  let gl = null;
  try {
    gl = document.createElement('canvas').getContext('webgl', ctxOpts);
  } catch {
    gl = null;
  }

  // Com a flag acima, o navegador recusa o contexto quando só teria software.
  if (!gl) {
    let anyGl = null;
    try {
      anyGl = document.createElement('canvas').getContext('webgl');
    } catch {
      anyGl = null;
    }
    return {
      accelerated: false,
      reason: anyGl ? 'software' : 'no-webgl',
      renderer: anyGl ? rendererName(anyGl) : null,
    };
  }

  const renderer = rendererName(gl);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (renderer && SOFTWARE_RENDERERS.test(renderer)) {
    return { accelerated: false, reason: 'software', renderer };
  }
  return { accelerated: true, reason: null, renderer };
}

function rendererName(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch {
    return null;
  }
}

const DISMISS_KEY = 'palco.gpuWarningDismissed';

// Mostra um aviso no topo da tela quando não há aceleração.
export function warnIfNoGpu() {
  const info = detectGpu();
  if (info.accelerated) return info;
  console.warn('[gpu] Sem aceleração de hardware:', info);

  try {
    if (localStorage.getItem(DISMISS_KEY) === '1') return info;
  } catch {
    /* storage bloqueado: mostra mesmo assim */
  }

  const banner = document.createElement('div');
  banner.className = 'gpu-warning';
  banner.setAttribute('role', 'alert');
  banner.innerHTML = `
    <span>
      <b>Aceleração de hardware desligada.</b>
      O jogo pode travar ou perder o sincronismo. Ative em
      <em>Configurações → Sistema → “Usar aceleração gráfica quando disponível”</em>
      e reinicie o navegador.
    </span>
    <button type="button" class="ghost" aria-label="Fechar aviso">×</button>
  `;
  banner.querySelector('button').addEventListener('click', () => {
    banner.remove();
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignora */
    }
  });
  document.body.prepend(banner);
  return info;
}
