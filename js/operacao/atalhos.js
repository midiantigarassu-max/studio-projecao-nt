// =====================================================================
//  atalhos.js — teclas de atalho configuráveis.
//  O formato ("Ctrl+Shift+F5", "PageDown", "Space") é o mesmo aceito
//  pela camada de projeção para os atalhos globais.
// =====================================================================

export const ACOES = {
  projetar: 'Projetar',
  limpar: 'Sair da projeção',
  alternar: 'Ocultar / mostrar texto',
  ocultar: 'Ocultar texto',
  mostrar: 'Mostrar texto',
  proximo: 'Próximo slide',
  anterior: 'Slide anterior',
  pausarVideo: 'Pausar / continuar vídeo',
  pausar: 'Pausar vídeo',
  retomar: 'Continuar vídeo',
  mudo: 'Som liga / desliga',
  telaCheia: 'Tela cheia / janela',
  abrirFecharTela: 'Abrir / fechar a tela de projeção',
  enviar: 'Enviar alterações',
};

const ESPECIAIS = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Tab: 'Tab', Backspace: 'Backspace',
  Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
};

/** KeyboardEvent → "Ctrl+Alt+Shift+Tecla" (ou null se for só um modificador). */
export function teclaDoEvento(e) {
  const c = e.code || '';
  let tecla = null;
  if (/^F([1-9]|1\d|2[0-4])$/.test(c)) tecla = c;
  else if (/^Key[A-Z]$/.test(c)) tecla = c.slice(3);
  else if (/^Digit\d$/.test(c)) tecla = c.slice(5);
  else if (/^Numpad\d$/.test(c)) tecla = `num${c.slice(6)}`;
  else if (ESPECIAIS[c]) tecla = ESPECIAIS[c];
  if (!tecla) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  return [...mods, tecla].join('+');
}

/** Mostra a tecla de um jeito amigável: "PageDown" → "Page Down", "Up" → "↑" */
export function rotuloTecla(t) {
  if (!t) return '';
  return t.replace('PageDown', 'PgDn').replace('PageUp', 'PgUp').replace(/\bUp\b/, '↑').replace(/\bDown\b/, '↓')
    .replace(/\bLeft\b/, '←').replace(/\bRight\b/, '→').replace('Space', 'Espaço');
}

/** Teclas simples (sem Ctrl/Alt e que não sejam F1–F24) não disparam enquanto se digita. */
export function funcionaDigitando(t) {
  return /(^|\+)F\d+$/.test(t) || /Ctrl\+|Alt\+/.test(t);
}

export function estaDigitando(alvo) {
  if (!alvo) return false;
  const tag = alvo.tagName;
  if (alvo.isContentEditable) return true;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !['checkbox', 'radio', 'range', 'button', 'color'].includes(alvo.type);
  return false;
}
