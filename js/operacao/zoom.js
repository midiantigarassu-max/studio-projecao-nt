// =====================================================================
//  zoom.js — zoom da página inteira, dos painéis (telas, botões, abas)
//  e das letras. Fica salvo junto com o layout deste computador.
// =====================================================================

import { E, alterar, ao } from './estado.js';
import { $ } from './dom.js';

const PADRAO = { pagina: 100, paineis: 100, letras: 100 };
const LIMITES = { pagina: [50, 150], paineis: [60, 150], letras: [80, 150] };

function lerZoom() {
  const z = E.projeto?.prefs.layout?.zoom || {};
  const r = {};
  for (const k of Object.keys(PADRAO)) {
    const v = Number(z[k]);
    r[k] = Number.isFinite(v) ? Math.max(LIMITES[k][0], Math.min(LIMITES[k][1], v)) : PADRAO[k];
  }
  return r;
}

let aplicado = '';
function aplicar(z = lerZoom()) {
  const raiz = document.documentElement;
  const chave = JSON.stringify(z);
  const mudou = chave !== aplicado;
  aplicado = chave;
  raiz.style.zoom = z.pagina === 100 ? '' : String(z.pagina / 100);
  raiz.style.fontSize = z.letras === 100 ? '' : `${z.letras}%`;
  raiz.style.setProperty('--zoom-paineis', String(z.paineis / 100));
  for (const k of Object.keys(PADRAO)) {
    const ent = $(`zoom-${k}`);
    if (ent && document.activeElement !== ent) ent.value = String(z[k]);
    const out = $(`zoom-${k}-v`);
    if (out) out.textContent = `${z[k]}%`;
  }
  // As telas de prévia/ao vivo recalculam o tamanho (só quando o zoom mudou de verdade)
  if (mudou) window.dispatchEvent(new Event('resize'));
}

let timer = null;
function gravar(z) {
  aplicar(z);
  clearTimeout(timer);
  timer = setTimeout(() => {
    alterar((p) => { p.prefs.layout = { ...(p.prefs.layout || {}), zoom: z }; }, { historico: false });
  }, 250);
}

function abrir() {
  const pop = $('pop-zoom');
  pop.hidden = !pop.hidden;
  $('pop-conexao').hidden = true;
  if (!pop.hidden) { aplicar(); $('zoom-pagina').focus(); }
}

export function iniciarZoom() {
  $('btn-zoom').addEventListener('click', (e) => { e.stopPropagation(); abrir(); });
  $('abrir-zoom')?.addEventListener('click', (e) => {
    e.stopPropagation();
    $('modal-config').hidden = true;
    document.body.classList.remove('com-modal');
    $('pop-zoom').hidden = false;
    aplicar();
  });
  $('zoom-fechar').addEventListener('click', () => { $('pop-zoom').hidden = true; });
  for (const k of Object.keys(PADRAO)) {
    $(`zoom-${k}`).addEventListener('input', (e) => gravar({ ...lerZoomAtual(), [k]: Number(e.target.value) }));
  }
  const passo = (d) => {
    const z = lerZoomAtual();
    gravar({ pagina: lim('pagina', z.pagina + d), paineis: z.paineis, letras: lim('letras', z.letras + d) });
  };
  $('zoom-mais').addEventListener('click', () => passo(10));
  $('zoom-menos').addEventListener('click', () => passo(-10));
  $('zoom-padrao').addEventListener('click', () => gravar({ ...PADRAO }));
  document.addEventListener('click', (e) => {
    const pop = $('pop-zoom');
    if (!pop.hidden && !pop.contains(e.target) && e.target.id !== 'abrir-zoom') pop.hidden = true;
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('pop-zoom').hidden = true; });
  ao('tudo', () => aplicar());
  ao('projeto', () => aplicar());
}

function lim(k, v) { return Math.max(LIMITES[k][0], Math.min(LIMITES[k][1], v)); }
function lerZoomAtual() {
  const r = {};
  for (const k of Object.keys(PADRAO)) r[k] = Number($(`zoom-${k}`).value) || PADRAO[k];
  return r;
}
