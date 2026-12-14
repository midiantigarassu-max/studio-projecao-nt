// =====================================================================
//  dom.js — pequenos ajudantes para montar a interface.
// =====================================================================

import { icone } from './icones.js';

export const $ = (id) => document.getElementById(id);

/** h('button', { class: 'x', onclick: fn, title: 'y' }, 'texto', filho) */
export function h(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'ico') e.insertAdjacentHTML('afterbegin', icone(v));
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const f of filhos.flat()) {
    if (f === null || f === undefined || f === false) continue;
    e.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return e;
}

/** Botão só com ícone */
export function botaoIcone(ico, titulo, aoClicar, classe = '') {
  return h('button', { type: 'button', class: `op-icone ${classe}`.trim(), title: titulo, 'aria-label': titulo, ico, onclick: aoClicar });
}

/** Segmentos (radiogroup) já existentes no HTML: marca o valor e chama aoEscolher. */
export function ligarSegmento(el, aoEscolher) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('.segmento__opcao');
    if (b && !b.disabled) aoEscolher(b.dataset.valor);
  });
}
export function marcarSegmento(el, valor) {
  el.querySelectorAll('.segmento__opcao').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.valor === valor)));
}

export function formatarTamanho(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function plural(n, um, varios) {
  return `${n} ${n === 1 ? um : varios}`;
}

/** Mesmo jeito de escrever nomes da recepção: "joão  PEDRO" -> "João Pedro" (só se veio tudo igual). */
export function arrumarNome(texto) {
  return String(texto || '').replace(/\s+/g, ' ').trim();
}

/**
 * Arrastar para reordenar (lista vertical). aoSoltar(de, para) com índices.
 * O elemento com draggable="true" pode ser o item inteiro ou só a alça dele.
 */
export function arrastavel(lista, seletorItem, aoSoltar) {
  let origem = null;
  lista.addEventListener('dragstart', (e) => {
    const item = e.target.closest?.(seletorItem);
    if (!item) return;
    origem = item;
    item.classList.add('arrastando');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.dataset.indice);
    try { e.dataTransfer.setDragImage(item, 24, 18); } catch { /* opcional */ }
  });
  lista.addEventListener('dragover', (e) => {
    if (!origem) return;
    const alvo = e.target.closest(seletorItem);
    if (!alvo || alvo === origem) return;
    e.preventDefault();
    const r = alvo.getBoundingClientRect();
    const cima = e.clientY < r.top + r.height / 2;
    lista.querySelectorAll('.alvo-cima, .alvo-baixo').forEach((x) => x.classList.remove('alvo-cima', 'alvo-baixo'));
    alvo.classList.add(cima ? 'alvo-cima' : 'alvo-baixo');
  });
  lista.addEventListener('drop', (e) => {
    if (!origem) return;
    e.preventDefault();
    const alvo = e.target.closest(seletorItem);
    const de = Number(origem.dataset.indice);
    if (alvo && alvo !== origem) {
      const r = alvo.getBoundingClientRect();
      let para = Number(alvo.dataset.indice) + (e.clientY < r.top + r.height / 2 ? 0 : 1);
      if (para > de) para -= 1;
      if (para !== de) aoSoltar(de, para);
    }
  });
  lista.addEventListener('dragend', () => {
    origem?.classList.remove('arrastando');
    origem = null;
    lista.querySelectorAll('.alvo-cima, .alvo-baixo').forEach((x) => x.classList.remove('alvo-cima', 'alvo-baixo'));
  });
}

export function mover(lista, de, para) {
  const [item] = lista.splice(de, 1);
  lista.splice(para, 0, item);
}

export function escaparHtml(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
