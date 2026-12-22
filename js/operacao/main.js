// =====================================================================
//  main.js — TELA DE OPERAÇÃO da Studio de Projeção NT.
//  Liga tudo: estado, tempo real, pré-visualizações, controles da
//  projeção (PROJETAR, OCULTAR, LIMPAR…), atalhos e avisos.
// =====================================================================

import {
  E, alterar, ao, api, carregarEstado, fundoDoSlide, desfazer, emitir, montarConteudo, podeDesfazer, recarregarBiblioteca,
  recarregarProjeto, salvarAgora, slideAtual,
} from './estado.js';
import { $, plural } from './dom.js';
import { iniciarZoom } from './zoom.js';
import { iniciarAjuste } from './ajuste.js';
import { criarChat } from '../chat.js';
import { iniciarAtualizacao, aoEventoAtualizacao } from '../atualizacao.js';
import { iniciarNuvemStudio, aoEventoNuvem } from '../nuvem-studio.js';
import { aplicarIcones, icone } from './icones.js';
import { criarPalco } from '../tela/render.js';
import { iniciarNomes, definirMostrarAba } from './nomes.js';
import { iniciarAparencia } from './aparencia.js';
import { iniciarFundo } from './fundo.js';
import { iniciarTela, telasConhecidas } from './tela.js';
import { iniciarHolyrics, atualizarHolyrics } from './holyrics.js';
import { iniciarAjustes, estaGravandoAtalho } from './ajustes.js';
import { iniciarSituacaoRecepcao } from './recepcao.js';
import { estaDigitando, funcionaDigitando, teclaDoEvento } from './atalhos.js';
import { confirmar, toast } from '../utils.js';

aplicarIcones();

// ============================ Configurações (janela) ============================
let abaConfig = 'tela';
function abrirConfig(aba = abaConfig) {
  abaConfig = aba;
  $('modal-config').hidden = false;
  document.querySelectorAll('[data-config]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.config === aba)));
  document.querySelectorAll('[data-config-painel]').forEach((p) => { p.hidden = p.dataset.configPainel !== aba; });
  if (aba === 'tela' || aba === 'link') emitir('telas');
  if (aba === 'link') atualizarHolyrics();
}
function fecharConfig() { $('modal-config').hidden = true; }
$('btn-config').addEventListener('click', () => abrirConfig());
$('config-fechar').addEventListener('click', fecharConfig);
$('modal-config').addEventListener('click', (e) => { if (e.target.id === 'modal-config') fecharConfig(); });
document.querySelector('.op3-config__abas').addEventListener('click', (e) => {
  const b = e.target.closest('[data-config]');
  if (b) abrirConfig(b.dataset.config);
});
$('chip-tela').addEventListener('click', () => abrirConfig('tela'));
// Compatibilidade: outros módulos pedem "mostrar aba"
function mostrarAba(nome) {
  if (nome === 'tela') return abrirConfig('tela');
  if (nome === 'ajustes') return abrirConfig('geral');
  const painel = document.querySelector(`.op3-painel[data-painel="${nome}"]`);
  painel?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  return undefined;
}
definirMostrarAba(mostrarAba);

// ============================ Painéis: mover, redimensionar, trancar ============================
const PAINEIS_PADRAO = ['telas', 'controles', 'slides', 'nomes', 'fundo'];
const areaPaineis = $('paineis');

function lerLayout() { return E.projeto?.prefs.layout || {}; }
function gravarLayout(mudar) {
  alterar((p) => {
    const l = { ...(p.prefs.layout || {}) };
    mudar(l);
    p.prefs.layout = l;
  }, { historico: false });
}

let layoutAplicado = '';
function aplicarLayout() {
  const l = lerLayout();
  // Só mexe nos painéis quando o layout mudou (editar a aparência não reorganiza a tela)
  const chave = JSON.stringify([l.ordem, l.tamanhos, Boolean(E.projeto?.prefs.paineisTrancados)]);
  if (chave === layoutAplicado) return;
  layoutAplicado = chave;
  const ordem = (Array.isArray(l.ordem) ? l.ordem : []).filter((n) => PAINEIS_PADRAO.includes(n));
  // Painel novo (ex.: Telas e Controles numa ordem salva antiga) entra no lugar padrão dele
  PAINEIS_PADRAO.forEach((n, i) => { if (!ordem.includes(n)) ordem.splice(Math.min(i, ordem.length), 0, n); });
  ordem.forEach((n) => {
    const el = areaPaineis.querySelector(`[data-painel="${n}"]`);
    if (el) areaPaineis.append(el);
  });
  areaPaineis.querySelectorAll('.op3-painel').forEach((el) => {
    const t = (l.tamanhos || {})[el.dataset.painel];
    el.style.width = '';
    el.style.height = '';
    if (t && t.w && t.h) definirTamanho(el, t.w, t.h);
    else {
      ['--w', '--g', '--h'].forEach((v) => el.style.removeProperty(v));
      delete el.dataset.fixo;
    }
  });
  document.body.classList.toggle('paineis-trancados', Boolean(E.projeto?.prefs.paineisTrancados));
  areaPaineis.querySelectorAll('.op3-painel__cab').forEach((c) => { c.draggable = !E.projeto?.prefs.paineisTrancados; });
  requestAnimationFrame(alturaAutomatica);
}

// Tamanho mínimo de cada painel (nada fica pequeno demais)
const MINIMO = { telas: [320, 140], controles: [260, 56], slides: [190, 220], nomes: [300, 260], fundo: [280, 220] };

/** Largura (proporcional: os vizinhos dividem o que sobra na linha) e altura do painel. */
function definirTamanho(el, w, h) {
  const [mw, mh] = MINIMO[el.dataset.painel] || [240, 200];
  const lw = Math.max(mw, Math.round(w));
  const lh = Math.max(mh, Math.round(h));
  el.style.setProperty('--w', `${lw}px`);
  el.style.setProperty('--g', String((lw / 100).toFixed(2)));
  el.style.setProperty('--h', `${lh}px`);
  el.dataset.fixo = '1';
  return [lw, lh];
}

/** Sem tamanho escolhido: os painéis de baixo vão até o fim da tela (sem sobra embaixo). */
function alturaAutomatica() {
  const primeiro = [...areaPaineis.querySelectorAll('.op3-painel')]
    .find((x) => !['telas', 'controles'].includes(x.dataset.painel));
  if (!primeiro) return;
  const topo = primeiro.getBoundingClientRect().top + window.scrollY;
  const h = window.innerHeight - topo - 12;
  areaPaineis.style.setProperty('--h-auto', `${Math.round(h >= 300 ? h : 560)}px`);
}
window.addEventListener('resize', () => requestAnimationFrame(alturaAutomatica));
new ResizeObserver(() => requestAnimationFrame(alturaAutomatica)).observe(document.querySelector('.op3-painel--telas'));

// Tamanho: alça no canto de cada painel. Arrastando, mostra a seleção e a medida; os vizinhos se ajustam.
areaPaineis.querySelectorAll('.op3-painel').forEach((el) => {
  const alca = document.createElement('span');
  alca.className = 'op3-painel__tam';
  alca.title = 'Arraste para mudar o tamanho';
  const medida = document.createElement('span');
  medida.className = 'op3-painel__medida';
  el.append(alca, medida);
  alca.addEventListener('pointerdown', (e) => {
    if (E.projeto?.prefs.paineisTrancados || e.button !== 0) return;
    e.preventDefault();
    alca.setPointerCapture(e.pointerId);
    const ini = { x: e.clientX, y: e.clientY, w: el.offsetWidth, h: el.offsetHeight };
    const zoom = parseFloat(getComputedStyle(el).zoom) || 1;
    let final = [ini.w, ini.h];
    el.classList.add('redimensionando');
    const mover = (ev) => {
      final = definirTamanho(el, ini.w + (ev.clientX - ini.x) / zoom, ini.h + (ev.clientY - ini.y) / zoom);
      medida.textContent = `${final[0]} × ${final[1]}`;
    };
    const soltar = () => {
      alca.removeEventListener('pointermove', mover);
      alca.removeEventListener('pointerup', soltar);
      alca.removeEventListener('pointercancel', soltar);
      el.classList.remove('redimensionando');
      if (Math.abs(final[0] - ini.w) < 3 && Math.abs(final[1] - ini.h) < 3) return;
      gravarLayout((l) => { l.tamanhos = { ...(l.tamanhos || {}), [el.dataset.painel]: { w: final[0], h: final[1] } }; });
    };
    mover(e);
    alca.addEventListener('pointermove', mover);
    alca.addEventListener('pointerup', soltar);
    alca.addEventListener('pointercancel', soltar);
  });
  // Duplo clique na alça: volta ao tamanho automático
  alca.addEventListener('dblclick', () => gravarLayout((l) => {
    const t = { ...(l.tamanhos || {}) };
    delete t[el.dataset.painel];
    l.tamanhos = t;
  }));
});

// Lugar: arrastar pelo título
let painelArrastado = null;
areaPaineis.addEventListener('dragstart', (e) => {
  const cab = e.target.closest?.('.op3-painel__cab');
  if (!cab || E.projeto?.prefs.paineisTrancados) return;
  painelArrastado = cab.closest('.op3-painel');
  painelArrastado.classList.add('arrastando');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', painelArrastado.dataset.painel);
});
areaPaineis.addEventListener('dragover', (e) => {
  if (!painelArrastado) return;
  const alvo = e.target.closest('.op3-painel');
  if (!alvo || alvo === painelArrastado) return;
  e.preventDefault();
  const r = alvo.getBoundingClientRect();
  const antes = e.clientX < r.left + r.width / 2;
  areaPaineis.querySelectorAll('.alvo-antes, .alvo-depois').forEach((x) => x.classList.remove('alvo-antes', 'alvo-depois'));
  alvo.classList.add(antes ? 'alvo-antes' : 'alvo-depois');
});
areaPaineis.addEventListener('drop', (e) => {
  if (!painelArrastado) return;
  e.preventDefault();
  const alvo = e.target.closest('.op3-painel');
  if (alvo && alvo !== painelArrastado) {
    const r = alvo.getBoundingClientRect();
    alvo[e.clientX < r.left + r.width / 2 ? 'before' : 'after'](painelArrastado);
    gravarLayout((l) => { l.ordem = [...areaPaineis.querySelectorAll('.op3-painel')].map((x) => x.dataset.painel); });
  }
});
areaPaineis.addEventListener('dragend', () => {
  painelArrastado?.classList.remove('arrastando');
  painelArrastado = null;
  areaPaineis.querySelectorAll('.alvo-antes, .alvo-depois').forEach((x) => x.classList.remove('alvo-antes', 'alvo-depois'));
});

$('pref-trancar').addEventListener('change', (e) => {
  alterar((p) => { p.prefs.paineisTrancados = e.target.checked; }, { rotulo: 'trancar' });
  toast(e.target.checked ? '🔒 Painéis trancados' : 'Painéis destrancados: arraste pelo título e puxe o canto');
});
$('layout-padrao').addEventListener('click', () => {
  gravarLayout((l) => { delete l.ordem; delete l.tamanhos; });
  toast('✓ Layout padrão');
});

// ============================ Comandos da projeção ============================
async function comando(acao, extra = {}) {
  try {
    if (acao === 'limpar' && E.projeto?.prefs.confirmarLimpar && E.aovivo?.conteudo) {
      const ok = await confirmar({ titulo: 'Limpar a projeção?', texto: 'Os nomes e o fundo saem da tela de projeção.', botao: 'Limpar' });
      if (!ok) return null;
    }
    // Nada fica para trás: o que acabou de ser digitado vai junto
    if (['projetar', 'enviar', 'alternar', 'mostrar', 'proximo', 'anterior'].includes(acao)) await salvarAgora();
    const corpo = { acao, ...extra };
    if (acao === 'projetar' && !corpo.slideId) corpo.slideId = E.projeto.slideAtual;
    const r = await api('/api/projecao/comando', corpo);
    if (r.slideId && E.projeto) {
      E.projeto.slideAtual = r.slideId;
      emitir('projeto', { local: true });
    }
    if (r.aviso) avisar(r.aviso, 'alerta');
    if (['abrir', 'reabrir'].includes(acao) && r.modo === 'camada') toast('✓ Tela de projeção aberta');
    if (acao === 'abrirFecharTela') {
      toast(r.tela === 'fechada' ? 'Tela de projeção fechada' : '✓ Tela de projeção aberta');
      if (E.camada) { E.camada.telaAberta = r.tela !== 'fechada'; atualizarBotaoTela(); }
    }
    return r;
  } catch (e) {
    toast(e.message, 'erro');
    return null;
  }
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-acao]');
  if (b && !b.disabled) comando(b.dataset.acao);
});
// PROJETAR vira SAIR DA PROJEÇÃO enquanto algo está no ar
$('ctrl-projetar').addEventListener('click', () => comando(E.aovivo?.conteudo ? 'limpar' : 'projetar'));
// Som e volume (valem na hora)
$('ctrl-som').addEventListener('click', () => comando('mudo'));
let timerVolume;
$('ctrl-volume').addEventListener('input', (e) => {
  clearTimeout(timerVolume);
  timerVolume = setTimeout(() => comando('volume', { valor: Number(e.target.value) }), 120);
});
$('ctrl-marcacao').addEventListener('click', () => {
  alterar((p) => { p.prefs.marcacaoJanela = !p.prefs.marcacaoJanela; }, { rotulo: 'marcação' });
});

// ============================ Pré-visualizações ============================
const previa = criarPalco($('previa'), { previa: true });
const vivo = criarPalco($('vivo'), { previa: true });

// ============================ Editar o texto direto na prévia ============================
// Duplo clique no título ou num nome da PRÉVIA: dá para digitar ali.
// Enter (ou clicar fora) grava; Esc desfaz.
let editandoNaPrevia = null;
$('previa').addEventListener('dblclick', (e) => {
  const alvo = e.target.closest('.palco__titulo, .palco__nome');
  if (!alvo || editandoNaPrevia) return;
  const s = slideAtual();
  if (!s) return;
  const ehTitulo = alvo.classList.contains('palco__titulo');
  if (!ehTitulo && !s.nomes.some((n) => n.id === alvo.dataset.id)) return; // pré-slide: edite na própria abertura
  const original = alvo.textContent;
  selecionarNaPrevia(null);
  editandoNaPrevia = { alvo, ehTitulo, id: alvo.dataset.id };
  try { alvo.contentEditable = 'plaintext-only'; } catch { alvo.contentEditable = 'true'; }
  if (alvo.contentEditable !== 'plaintext-only') alvo.contentEditable = 'true';
  alvo.classList.add('palco__editando');
  alvo.spellcheck = false;
  alvo.focus();
  const sel = window.getSelection();
  const faixa = document.createRange();
  faixa.selectNodeContents(alvo);
  sel.removeAllRanges();
  sel.addRange(faixa);
  let feito = false;
  const terminar = (salvar) => {
    if (feito) return;
    feito = true;
    const texto = alvo.textContent.replace(/\s+/g, ' ').trim();
    alvo.contentEditable = 'false';
    alvo.classList.remove('palco__editando');
    editandoNaPrevia = null;
    alvo.removeEventListener('keydown', teclas);
    alvo.removeEventListener('blur', aoSair);
    if (salvar && texto !== original.trim()) {
      if (ehTitulo) {
        alterar(() => { s.titulo = texto.slice(0, 160); s.mostrarTitulo = Boolean(texto); }, { rotulo: 'título na prévia' });
      } else {
        const n = s.nomes.find((x) => x.id === editandoNaPrevia?.id || x.id === alvo.dataset.id);
        if (n && texto) alterar(() => { n.texto = texto.slice(0, 120); }, { rotulo: 'nome na prévia' });
        else if (n && !texto) alterar(() => { s.nomes = s.nomes.filter((x) => x !== n); }, { rotulo: 'nome apagado na prévia' });
      }
    } else {
      atualizarPrevia();
    }
  };
  const teclas = (ev) => {
    ev.stopPropagation(); // os atalhos (F5, PgDn…) não disparam enquanto digita
    if (ev.key === 'Enter') { ev.preventDefault(); terminar(true); }
    if (ev.key === 'Escape') { ev.preventDefault(); alvo.textContent = original; terminar(false); }
  };
  const aoSair = () => terminar(true);
  alvo.addEventListener('keydown', teclas);
  alvo.addEventListener('blur', aoSair);
});

// ============================ Seleção na prévia: mover e mudar o tamanho com o mouse ============================
// Um clique no título ou nos nomes mostra a caixa de seleção com alças:
//  • arrastar a caixa move o bloco de texto; • arrastar uma alça aumenta/diminui proporcionalmente.
const caixaSel = document.createElement('div');
caixaSel.className = 'op-sel';
caixaSel.hidden = true;
caixaSel.innerHTML = '<span class="op-sel__rotulo"></span><i data-p="nw"></i><i data-p="ne"></i><i data-p="sw"></i><i data-p="se"></i>';
$('previa').append(caixaSel);
let selecao = null; // 'titulo' | 'nomes'

function alvoDaSelecao() {
  if (!selecao) return null;
  return $('previa').querySelector(selecao === 'titulo' ? '.palco__anim--titulo' : '.palco__anim--nomes');
}
function estiloEditavel() {
  const s = slideAtual();
  if (!s || !E.projeto) return null;
  return s.estiloProprio && s.estilo ? s.estilo : E.projeto.estilo;
}
function posicionarSelecao() {
  const alvo = alvoDaSelecao();
  if (!alvo) { caixaSel.hidden = true; return; }
  const r = alvo.getBoundingClientRect();
  const base = $('previa').getBoundingClientRect();
  caixaSel.hidden = false;
  Object.assign(caixaSel.style, { left: `${r.left - base.left - 4}px`, top: `${r.top - base.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
  const est = estiloEditavel();
  caixaSel.querySelector('.op-sel__rotulo').textContent = selecao === 'titulo'
    ? `Título · ${Math.round(est?.titulo?.escala ?? 100)}%`
    : `Nomes · ${Math.round(est?.tamanho ?? 84)} px`;
}
function selecionarNaPrevia(qual) {
  selecao = qual;
  posicionarSelecao();
}
$('previa').addEventListener('click', (e) => {
  if (editandoNaPrevia || e.target.closest('.op-sel')) return;
  const alvo = e.target.closest('.palco__anim--titulo, .palco__anim--nomes');
  selecionarNaPrevia(alvo ? (alvo.classList.contains('palco__anim--titulo') ? 'titulo' : 'nomes') : null);
});
document.addEventListener('pointerdown', (e) => {
  if (selecao && !e.target.closest('#previa')) selecionarNaPrevia(null);
});
window.addEventListener('resize', () => requestAnimationFrame(posicionarSelecao));

caixaSel.addEventListener('pointerdown', (e) => {
  const alvo = alvoDaSelecao();
  const est = estiloEditavel();
  if (!alvo || !est || e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  caixaSel.setPointerCapture(e.pointerId);
  const alca = e.target.dataset?.p;
  const bloco = alvo.closest('.palco__bloco');
  const palco = alvo.closest('.palco');
  const escalaPalco = palco.getBoundingClientRect().width / palco.offsetWidth || 1;
  const r = alvo.getBoundingClientRect();
  const centro = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const dist0 = Math.hypot(e.clientX - centro.x, e.clientY - centro.y) || 1;
  const ini = { x: e.clientX, y: e.clientY };
  let fator = 1;
  let dx = 0;
  let dy = 0;
  caixaSel.classList.add('ativa');
  editandoNaPrevia = { arrastando: true };
  const mover = (ev) => {
    if (alca) {
      fator = Math.max(0.2, Math.min(5, Math.hypot(ev.clientX - centro.x, ev.clientY - centro.y) / dist0));
      alvo.style.scale = String(fator);
      const novo = selecao === 'titulo'
        ? `Título · ${Math.round((est.titulo?.escala ?? 100) * fator)}%`
        : `Nomes · ${Math.round((est.tamanho ?? 84) * fator)} px`;
      caixaSel.querySelector('.op-sel__rotulo').textContent = novo;
    } else {
      dx = (ev.clientX - ini.x) / escalaPalco;
      dy = (ev.clientY - ini.y) / escalaPalco;
      bloco.style.translate = `${(bloco._base?.[0] ?? 0) + dx}px ${(bloco._base?.[1] ?? 0) + dy}px`;
    }
    const rr = alvo.getBoundingClientRect();
    const base = $('previa').getBoundingClientRect();
    Object.assign(caixaSel.style, { left: `${rr.left - base.left - 4}px`, top: `${rr.top - base.top - 4}px`, width: `${rr.width + 8}px`, height: `${rr.height + 8}px` });
  };
  // posição atual do bloco (em px do palco), para somar o arrasto
  const atual = (bloco.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);
  bloco._base = [atual[0], atual[1] ?? 0];
  const soltar = () => {
    caixaSel.removeEventListener('pointermove', mover);
    caixaSel.removeEventListener('pointerup', soltar);
    caixaSel.removeEventListener('pointercancel', soltar);
    caixaSel.classList.remove('ativa');
    editandoNaPrevia = null;
    alvo.style.scale = '';
    const largura = palco.offsetWidth;
    if (alca && Math.abs(fator - 1) > 0.01) {
      alterar(() => {
        if (selecao === 'titulo') {
          est.titulo = est.titulo || {};
          est.titulo.escala = Math.round(Math.max(20, Math.min(300, (est.titulo.escala ?? 100) * fator)));
        } else {
          est.tamanho = Math.round(Math.max(10, Math.min(400, (est.tamanho ?? 84) * fator)));
          if (est.tamanhoAuto) est.tamanhoMax = Math.round(Math.max(est.tamanho, Math.min(600, (est.tamanhoMax ?? 160) * fator)));
        }
      }, { rotulo: 'tamanho na prévia' });
    } else if (!alca && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
      alterar(() => {
        est.deslocX = Math.round(Math.max(-50, Math.min(50, (est.deslocX ?? 0) + (dx / largura) * 100)) * 10) / 10;
        est.deslocY = Math.round(Math.max(-50, Math.min(50, (est.deslocY ?? 0) + (dy / 1080) * 100)) * 10) / 10;
      }, { rotulo: 'posição na prévia' });
    } else {
      atualizarPrevia();
    }
  };
  caixaSel.addEventListener('pointermove', mover);
  caixaSel.addEventListener('pointerup', soltar);
  caixaSel.addEventListener('pointercancel', soltar);
});
// Duplo clique dentro da caixa: edita o texto embaixo dela
caixaSel.addEventListener('dblclick', (e) => {
  caixaSel.hidden = true;
  const sob = document.elementFromPoint(e.clientX, e.clientY);
  caixaSel.hidden = false;
  const texto = sob?.closest?.('.palco__titulo, .palco__nome');
  if (texto) texto.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: e.clientX, clientY: e.clientY }));
});

function proporcaoAtual() {
  const p = E.projeto?.prefs.proporcao || 'auto';
  if (p !== 'auto') {
    const [a, b] = p.split(':').map(Number);
    return [a, b];
  }
  const t = E.camada?.tela;
  if (t?.largura && t?.altura && !t.modoJanela) return [t.largura, t.altura];
  const { telas, escolhida } = telasConhecidas();
  const tela = telas.find((x) => x.chave === escolhida);
  if (tela) return [tela.largura, tela.altura];
  return [16, 9];
}

function aplicarProporcao() {
  const [w, h] = proporcaoAtual();
  document.querySelectorAll('.op-tela').forEach((el) => {
    el.style.setProperty('--proporcao', `${w} / ${h}`);
    el.style.setProperty('--r', String(w / h));
  });
  previa.definirProporcao(w, h);
  vivo.definirProporcao(w, h);
}

let quadroPrevia = 0;
let forcarPre = false;
function reproducaoPrevia() {
  // A prévia é sempre muda, mas pausa junto com o vídeo do ao vivo
  return { ...(E.projeto?.prefs.reproducao || {}), mudo: true };
}
function atualizarPrevia() {
  if (editandoNaPrevia) return; // não refaz a prévia no meio da digitação
  cancelAnimationFrame(quadroPrevia);
  quadroPrevia = requestAnimationFrame(() => {
    const s = slideAtual();
    if (!s) return;
    previa.mostrar({ conteudo: montarConteudo(s), visivel: true, reproducao: reproducaoPrevia(), forcarPre });
    const nomes = s.nomes.filter((n) => !n.oculto).length;
    const fs = previa.tamanhoUsado();
    $('previa-info').textContent = `${s.nome} · ${plural(nomes, 'nome', 'nomes')}${s.pre?.ativo ? ' · com pré-slide' : ''}${fs ? ` · letra ${Math.round(fs)} px` : ''}`;
    atualizarTransicao();
    requestAnimationFrame(posicionarSelecao);
  });
}

/** Mostra na prévia a transição: pré-slide por X segundos e depois os nomes. */
function testarPreSlide() {
  const s = slideAtual();
  if (!s?.pre?.ativo) { toast('Ligue o pré-slide deste slide primeiro'); return; }
  forcarPre = false;
  previa.mostrar({ conteudo: montarConteudo(s), visivel: true, reproducao: reproducaoPrevia(), projecaoId: `teste-${Date.now()}` });
  toast(`Pré-slide por ${s.pre.duracao} s, depois os nomes`);
}
ao('testarPre', testarPreSlide);
ao('focoPre', (ligado) => { forcarPre = Boolean(ligado); atualizarPrevia(); });

function atualizarTransicao() {
  const a = E.aovivo || {};
  const igual = a.conteudo && a.conteudo.slideId === E.projeto?.slideAtual && !a.pendente;
  const b = $('btn-transicao');
  if (!b) return; // botão AO VIVO removido: o PROJETAR faz tudo
  b.classList.toggle('sincronizado', Boolean(igual));
  b.title = igual ? 'O ao vivo já mostra esta prévia (clique para reprojetar com transição)'
    : 'Leva o que está na prévia para o ao vivo, com transição';
}

function atualizarVivo() {
  const a = E.aovivo || {};
  vivo.mostrar(a);
  const estado = a.conteudo ? (a.visivel ? 'vivo' : 'oculto') : 'limpo';
  const c = a.conteudo;
  $('monitor-vivo').dataset.estado = estado;
  $('vivo-estado').textContent = { vivo: 'projetando', oculto: 'oculto', limpo: 'limpo' }[estado];
  $('vivo-info').textContent = c ? `${c.slideNome} · ${plural(c.nomes.length, 'nome', 'nomes')}` : 'Nada na projeção';
  $('btn-enviar').hidden = !a.pendente;
  $('vivo').classList.toggle('op-tela--pendente', Boolean(a.pendente));

  const topo = $('estado-projecao');
  topo.dataset.estado = estado;
  topo.querySelector('.op-estado__texto').textContent = { vivo: 'AO VIVO', oculto: 'OCULTO', limpo: 'LIMPO' }[estado];
  $('estado-det').textContent = c ? `${c.slideNome} · ${plural(c.nomes.length, 'nome', 'nomes')}${a.pendente ? ' · alterações não enviadas' : ''}` : 'nada na projeção';

  const ocultar = $('ctrl-ocultar');
  const mostrar = estado === 'oculto';
  ocultar.classList.toggle('mostrar', mostrar);
  ocultar.disabled = estado === 'limpo';
  ocultar.querySelector('span').textContent = mostrar ? 'MOSTRAR TEXTO' : 'OCULTAR TEXTO';
  ocultar.querySelector('svg').outerHTML = icone(mostrar ? 'olho' : 'ocultar');
  ocultar.title = estado === 'limpo' ? 'Nada na projeção' : (mostrar ? 'Mostra o texto de novo' : 'Esconde só o texto (o fundo continua)');
  ocultar.querySelector('kbd').dataset.atalho = mostrar ? 'alternar|mostrar' : 'alternar|ocultar';

  const proj = $('ctrl-projetar');
  const noAr = Boolean(c);
  proj.classList.toggle('sair', noAr);
  proj.querySelector('span').textContent = noAr ? 'SAIR DA PROJEÇÃO' : 'PROJETAR';
  proj.querySelector('svg').outerHTML = icone(noAr ? 'x' : 'projetar');
  proj.querySelector('kbd').dataset.atalho = noAr ? 'limpar' : 'projetar';
  proj.title = noAr ? 'Tira os nomes e o fundo da projeção' : 'Leva a prévia para o ao vivo';
  emitir('atalhosRotulos');
  atualizarBotoesVideo();
  atualizarTransicao();
}

function fundoTemVideo() {
  const f = E.projeto ? fundoDoSlide(slideAtual()) : null;
  const m = f && f.tipo === 'midia' ? E.biblioteca.find((x) => x.id === f.midia) : null;
  return Boolean(m && m.tipo === 'video') || E.aovivo?.conteudo?.fundo?.midiaTipo === 'video';
}

function atualizarBotoesVideo() {
  const r = E.projeto?.prefs.reproducao;
  const temVideo = fundoTemVideo();
  const b = $('ctrl-pausar');
  b.disabled = !temVideo;
  if (r) {
    b.querySelector('span').textContent = r.pausado ? 'Continuar vídeo' : 'Pausar vídeo';
    b.querySelector('svg').outerHTML = icone(r.pausado ? 'play' : 'pausa');
    b.classList.toggle('alerta', r.pausado);
    b.title = !temVideo ? 'O fundo não é um vídeo' : (r.pausado ? 'O vídeo está pausado: clique para continuar' : 'Pausa o vídeo de fundo (prévia e ao vivo)');
    const comSom = !r.mudo && r.volume > 0;
    const som = $('ctrl-som');
    som.disabled = !temVideo;
    som.classList.toggle('som-ligado', comSom);
    som.querySelector('span').textContent = comSom ? `Com som ${r.volume}%` : 'Sem som';
    som.querySelector('svg').outerHTML = icone(comSom ? 'volume' : 'mudo');
    som.title = comSom ? 'O vídeo está com som: clique para silenciar' : 'O vídeo está sem som: clique para ligar';
    const vol = $('ctrl-volume');
    vol.disabled = !temVideo;
    if (document.activeElement !== vol) vol.value = String(r.mudo ? 0 : r.volume);
  }
  const tc = $('ctrl-tela-cheia');
  if (E.projeto) {
    const janela = E.projeto.prefs.modoJanela;
    tc.querySelector('span').textContent = janela ? 'Voltar à tela cheia' : 'Janela de teste';
    tc.querySelector('svg').outerHTML = icone(janela ? 'telaCheia' : 'janela');
    tc.classList.toggle('ativo', janela);
    tc.title = janela ? 'A projeção está numa janela de teste: clique para tela cheia' : 'Muda a projeção para uma janela de teste';
    const marc = $('ctrl-marcacao');
    marc.hidden = !janela;
    marc.classList.toggle('ativo', Boolean(E.projeto.prefs.marcacaoJanela));
    marc.querySelector('span').textContent = E.projeto.prefs.marcacaoJanela ? 'Marcação ligada' : 'Marcação da janela';
  }
}

// ============================ Topo, rodapé e avisos ============================
function avisar(texto, tipo = 'alerta', acao = null, chaveDispensa = null) {
  dispensarAoFechar = chaveDispensa;
  const el = $('aviso-global');
  el.hidden = !texto;
  el.dataset.tipo = tipo;
  $('aviso-global-texto').textContent = texto || '';
  const b = $('aviso-global-acao');
  b.hidden = !acao;
  if (acao) {
    b.textContent = acao.rotulo;
    b.onclick = () => { acao.fn(); el.hidden = true; };
  }
}
let dispensarAoFechar = null;
function dispensado(chave) {
  try { return localStorage.getItem(chave) === new Date().toDateString(); } catch { return false; }
}
$('aviso-global-fechar').addEventListener('click', () => {
  $('aviso-global').hidden = true;
  // Avisos informativos fechados não voltam no mesmo dia
  if (dispensarAoFechar) try { localStorage.setItem(dispensarAoFechar, new Date().toDateString()); } catch { /* */ }
  dispensarAoFechar = null;
});

function atualizarChipTela() {
  const c = E.camada || {};
  const chip = $('chip-tela');
  let texto;
  let estado = '';
  if (c.conectada && c.tela) {
    texto = `Projeção: ${c.tela.rotulo || 'monitor'} ${c.tela.largura}×${c.tela.altura}${c.tela.modoJanela ? ' (janela de teste)' : ''}`;
    estado = 'ok';
  } else if (c.modo === 'navegador') {
    texto = 'Projeção no navegador (sem transparência)';
    estado = 'alerta';
  } else if (c.instalando) {
    texto = 'Instalando camada de projeção…';
    estado = 'alerta';
  } else if (!c.instalada) {
    texto = 'Camada de projeção não instalada';
    estado = 'alerta';
  } else {
    texto = 'Tela de projeção fechada';
  }
  chip.dataset.estado = estado;
  $('chip-tela-texto').textContent = texto;
  $('rodape-camada').textContent = c.conectada ? 'Camada conectada' : (c.modo === 'navegador' ? 'Modo navegador' : 'Camada fechada');
  if (c.aviso) avisar(c.aviso, 'alerta', { rotulo: 'Ver tela de projeção', fn: () => abrirConfig('tela') });
}

ao('salvo', (estado) => {
  const el = $('indicador-salvo');
  el.dataset.estado = estado;
  el.querySelector('span').textContent = { ok: 'Salvo', salvando: 'Salvando…', erro: 'Não salvou' }[estado];
});
ao('historico', () => { $('btn-desfazer').disabled = !podeDesfazer(); });
$('btn-desfazer').addEventListener('click', () => { if (desfazer()) toast('Desfeito'); });
ao('erro', (e) => {
  if (e?.semConexao) marcarConexao('offline');
  else toast(e?.message || 'Algo deu errado', 'erro');
});

// ============================ Atalhos de teclado ============================
document.addEventListener('keydown', (e) => {
  if (estaGravandoAtalho() || e.defaultPrevented) return;
  if (e.key === 'Escape' && !$('modal-config').hidden) { fecharConfig(); return; }
  const modalAberto = [...document.querySelectorAll('.modal')].some((m) => !m.hidden);
  if (modalAberto) return;
  // Desfazer (fora de campos de texto, onde vale o desfazer do próprio campo)
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && !estaDigitando(e.target)) {
    e.preventDefault();
    if (desfazer()) toast('Desfeito');
    return;
  }
  const tecla = teclaDoEvento(e);
  if (!tecla || !E.projeto) return;
  const atalhos = E.projeto.prefs.atalhos;
  const acoes = Object.keys(atalhos).filter((a) => atalhos[a] === tecla);
  if (!acoes.length) return;
  if (estaDigitando(e.target) && !funcionaDigitando(tecla)) return;
  e.preventDefault();
  if (e.repeat) return;
  comando(acoes.length === 1 ? acoes[0] : escolherAcaoDaTecla(tecla, acoes));
});

// A mesma tecla em várias ações: cada toque faz a próxima que muda alguma coisa
// (ex.: F6 em "Ocultar texto" e "Mostrar texto" = um toque esconde, o outro mostra).
const ultimaDaTecla = {};
function acaoFazSentido(acao) {
  const a = E.aovivo || {};
  const noAr = Boolean(a.conteudo);
  const rep = E.projeto.prefs.reproducao || {};
  switch (acao) {
    case 'projetar': return !noAr || a.conteudo.slideId !== E.projeto.slideAtual || Boolean(a.pendente);
    case 'limpar': return noAr;
    case 'ocultar': return noAr && a.visivel;
    case 'mostrar': return !(noAr && a.visivel);
    case 'pausar': return !rep.pausado;
    case 'retomar': return Boolean(rep.pausado);
    case 'enviar': return Boolean(a.pendente);
    default: return true;
  }
}
function escolherAcaoDaTecla(tecla, acoes) {
  const inicio = ((ultimaDaTecla[tecla] ?? -1) + 1) % acoes.length;
  const ordem = [...acoes.slice(inicio), ...acoes.slice(0, inicio)];
  const escolhida = ordem.find(acaoFazSentido) || ordem[0];
  ultimaDaTecla[tecla] = acoes.indexOf(escolhida);
  return escolhida;
}

// ============================ Tempo real ============================
let conexao = 'conectando';
let desconectadoDesde = 0;

function marcarConexao(estado) {
  conexao = estado;
  const el = $('status');
  el.dataset.estado = estado;
  el.querySelector('.status__texto').textContent = { online: 'Conectado', conectando: 'Conectando…', offline: 'Sem conexão' }[estado];
  if (estado === 'offline' && !desconectadoDesde) desconectadoDesde = Date.now();
  if (estado === 'online') desconectadoDesde = 0;
  emitir('conexao', estado);
}

function conectarEventos() {
  const fonte = new EventSource('/api/projecao/eventos');
  let jaConectou = false;
  fonte.onmessage = async (ev) => {
    let d;
    try { d = JSON.parse(ev.data); } catch { return; }
    if (d.tipo === 'conectado') {
      marcarConexao('online');
      if (jaConectou || document.body.dataset.recarregar) {
        await carregarEstado().catch(() => {});
        $('aviso-global').hidden = true;
      }
      jaConectou = true;
    } else if (d.tipo === 'aovivo') {
      E.aovivo = d.aovivo;
      // Pausa/som valem na hora: a prévia e os botões acompanham já
      if (d.aovivo.reproducao && E.projeto) E.projeto.prefs.reproducao = d.aovivo.reproducao;
      emitir('aovivo');
      atualizarPrevia();
      emitir('reproducao');
    } else if (d.tipo === 'projeto') {
      if (d.origem !== E.cliente) recarregarProjeto();
    } else if (d.tipo === 'midia') {
      recarregarBiblioteca();
    } else if (d.tipo === 'camada') {
      E.camada = d.camada;
      emitir('camada');
    } else if (d.tipo === 'telas') {
      emitir('telas');
    } else if (d.tipo === 'link') {
      emitir('link');
    } else if (d.tipo === 'chat') {
      emitir('chat', d.apagado ? 'apagado' : 'chat');
    } else if (d.tipo === 'recepcao') {
      E.recepcao = d.recepcao;
      emitir('recepcao');    } else if (d.tipo === 'atualizacao') {
      aoEventoAtualizacao(d.atualizacao);
    } else if (d.tipo === 'nuvem') {
      aoEventoNuvem(d);
    }
  };
  fonte.onerror = () => {
    marcarConexao(fonte.readyState === EventSource.CLOSED ? 'offline' : 'conectando');
    document.body.dataset.recarregar = '1';
  };
}

setInterval(() => {
  if (document.body.dataset.desligado) return;
  if (conexao !== 'online' && desconectadoDesde && Date.now() - desconectadoDesde > 6000) {
    avisar('Sem conexão com o sistema local. Se ele foi desligado, abra o INICIAR_SISTEMA.bat. A tela de projeção continua mostrando o último conteúdo.', 'alerta');
  }
}, 3000);
setInterval(() => { if (conexao === 'conectando') marcarConexao('offline'); }, 8000);

// Avisa o servidor que esta tela está aberta (opção "desligar ao fechar")
setInterval(() => api('/api/projecao/operador', { acao: 'ping' }).catch(() => {}), 10000);
window.addEventListener('pagehide', () => {
  navigator.sendBeacon?.('/api/projecao/operador', JSON.stringify({ acao: 'saiu' }));
});

// ============================ Ligação dos módulos ============================
ao('tudo', () => {
  document.title = 'Studio de Projeção NT · Operação';
  $('titulo-sistema').textContent = E.titulo || 'Boas-Vindas';
  $('rodape-endereco').textContent = `http://localhost:${E.porta}/operacao.html`;
  aplicarProporcao();
  atualizarPrevia();
  atualizarVivo();
  atualizarChipTela();
  $('btn-desfazer').disabled = !podeDesfazer();
  aplicarLayout();
  $('pref-trancar').checked = Boolean(E.projeto.prefs.paineisTrancados);
});
ao('projeto', () => { aplicarProporcao(); atualizarPrevia(); atualizarBotoesVideo(); aplicarLayout(); atualizarTransicao(); $('pref-trancar').checked = Boolean(E.projeto.prefs.paineisTrancados); });
ao('biblioteca', () => { atualizarPrevia(); atualizarBotoesVideo(); });
ao('aovivo', atualizarVivo);
ao('camada', () => { atualizarChipTela(); aplicarProporcao(); atualizarBotaoTela(); });
ao('tudo', () => atualizarBotaoTela());

/** Botão "Abrir tela / Fechar tela": mostra o que o clique vai fazer. */
function atualizarBotaoTela() {
  const b = $('ctrl-abrir-tela');
  if (!b) return;
  const aberta = Boolean(E.camada?.telaAberta);
  b.classList.toggle('ativo', aberta);
  b.querySelector('span').textContent = aberta ? 'Fechar tela' : 'Abrir tela';
  b.querySelector('svg').outerHTML = icone(aberta ? 'x' : 'monitor');
  b.title = aberta ? 'Fecha a janela de projeção' : 'Abre a janela de projeção no monitor escolhido';
}
ao('telasCarregadas', aplicarProporcao);

iniciarNomes({ comando });
iniciarAparencia();
iniciarFundo({ comando });
iniciarTela({ comando });
iniciarAjustes();
iniciarHolyrics();
iniciarSituacaoRecepcao();
iniciarZoom();
iniciarAjuste();

// Chat com a recepção (o mesmo botão dos celulares)
function idStudio() {
  try {
    let id = localStorage.getItem('studio-aparelho');
    if (!id) { id = `studio-${Math.random().toString(36).slice(2, 10)}`; localStorage.setItem('studio-aparelho', id); }
    return id;
  } catch { return 'studio'; }
}
criarChat({
  origem: 'studio',
  aparelho: idStudio,
  autor: () => (E.recepcao?.computador?.nome ? `Studio (${E.recepcao.computador.nome})` : 'Studio de Projeção'),
  ler: (depois) => api(`/api/chat?depois=${depois || 0}`),
  enviar: (m) => api('/api/chat', m),
  assinar: (fn) => ao('chat', fn),
});

async function iniciar() {
  try {
    await carregarEstado();
  } catch (e) {
    marcarConexao('offline');
    if (e.status === 403) {
      avisar('Esta tela só funciona no computador da projeção (abra pelo INICIAR_SISTEMA.bat).', 'alerta');
    } else {
      $('desligado').hidden = false;
    }
    return;
  }
  conectarEventos();
  iniciarAtualizacao({ cartao: document.getElementById('op-app') });
  iniciarNuvemStudio();

  const params = new URLSearchParams(location.search);
  if (params.get('aviso') === 'navegador') {
    avisar('O navegador escolhido para iniciar não foi encontrado neste computador. Abrimos no navegador padrão do Windows.', 'info',
      { rotulo: 'Escolher outro navegador', fn: () => abrirConfig('geral') });
    history.replaceState(null, '', location.pathname);
  } else if (!E.camada.instalada && !E.camada.instalando && !dispensado('aviso-camada')) {
    avisar('A camada de projeção ainda não está instalada: sem ela não há transparência sobre outros programas.', 'info',
      { rotulo: 'Ver como instalar', fn: () => abrirConfig('tela') }, 'aviso-camada');
  }
}
iniciar();


// ============================ Visual simplificado ============================
// Só o básico: a prévia (com "PROJETANDO" piscando no canto quando está no ar), o PROJETAR,
// a caixa grande de nomes, a lista de nomes (abre e fecha, com excluir), os slides e o chat.
function modoSimples() { return Boolean(E.projeto?.prefs.layout?.simples); }
function aplicarModoSimples() {
  const sim = modoSimples();
  document.body.classList.toggle('modo-simples', sim);
  const b = $('btn-simples');
  b.setAttribute('aria-pressed', String(sim));
  b.querySelector('span').textContent = sim ? 'Visual completo' : 'Visual simplificado';
  b.title = sim ? 'Voltar ao visual completo (todas as opções)' : 'Visual simplificado: só a prévia, os nomes e os slides';
  window.dispatchEvent(new Event('resize'));
}
$('btn-simples').addEventListener('click', () => {
  alterar((p) => { p.prefs.layout = { ...(p.prefs.layout || {}), simples: !modoSimples() }; }, { historico: false });
  aplicarModoSimples();
  toast(modoSimples() ? 'Visual simplificado: só o básico na tela' : 'Visual completo');
});
ao('tudo', aplicarModoSimples);
ao('projeto', () => { if (document.body.classList.contains('modo-simples') !== modoSimples()) aplicarModoSimples(); });

// "PROJETANDO" piscando no canto da prévia enquanto algo está no ar
const selo = document.createElement('span');
selo.className = 'op-projetando';
selo.hidden = true;
$('previa').append(selo);
function atualizarSeloProjetando() {
  const a = E.aovivo || {};
  const c = a.conteudo;
  selo.hidden = !c;
  if (!c) return;
  const outro = c.slideId !== E.projeto?.slideAtual;
  selo.classList.toggle('outro', outro);
  selo.textContent = `● PROJETANDO${a.visivel ? '' : ' · texto oculto'}${outro ? ` · ${c.slideNome || 'outro slide'}` : ''}`;
}
ao('aovivo', atualizarSeloProjetando);
ao('projeto', atualizarSeloProjetando);
ao('tudo', atualizarSeloProjetando);
