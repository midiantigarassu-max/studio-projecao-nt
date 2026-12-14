// =====================================================================
//  estado.js — dados da Operação e comunicação com o servidor local.
//
//  • E.projeto: slides, nomes, estilos, fundo e preferências (fica salvo
//    em dados/projecao.json; cada mudança é enviada sozinha em instantes)
//  • E.aovivo: o que está na tela de projeção agora
//  • Desfazer (Ctrl+Z) das últimas alterações
// =====================================================================

export const E = {
  projeto: null, rev: 0, aovivo: null, biblioteca: [], camada: {}, padroes: {},
  porta: 8080, titulo: 'Boas-Vindas', ffmpeg: false,
  cliente: 'op-' + Math.random().toString(36).slice(2, 9),
};

// ----------------------------- Eventos internos -----------------------------
const ouvintes = new Map();
export function ao(evento, fn) {
  if (!ouvintes.has(evento)) ouvintes.set(evento, new Set());
  ouvintes.get(evento).add(fn);
}
export function emitir(evento, dados) {
  ouvintes.get(evento)?.forEach((fn) => {
    try { fn(dados); } catch (e) { console.error(e); }
  });
}

// ----------------------------- Servidor -----------------------------
export async function api(caminho, corpo, metodo) {
  let r;
  try {
    r = await fetch(caminho, {
      method: metodo || (corpo !== undefined ? 'POST' : 'GET'),
      headers: corpo !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      cache: 'no-store',
    });
  } catch {
    const e = new Error('Sem conexão com o sistema local. Ele pode ter sido desligado: abra o INICIAR_SISTEMA.bat.');
    e.semConexao = true;
    throw e;
  }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(dados.erro || `Erro ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return dados;
}

export async function carregarEstado() {
  const d = await api('/api/projecao/estado');
  Object.assign(E, {
    projeto: d.projeto, rev: d.rev, aovivo: d.aovivo, biblioteca: d.biblioteca, camada: d.camada,
    padroes: d.padroes, porta: d.porta, titulo: d.titulo, ffmpeg: d.ffmpeg, links: d.links,
    recepcao: d.recepcao || null,
  });
  emitir('tudo');
  emitir('recepcao');
}

// ----------------------------- Salvamento automático -----------------------------
let timerSalvar = null;
let salvando = null;
let sujo = false;
let recarregarDepois = false;

function estadoSalvo(estado) { emitir('salvo', estado); }

export function agendarSalvar(atraso = 280) {
  sujo = true;
  estadoSalvo('salvando');
  clearTimeout(timerSalvar);
  timerSalvar = setTimeout(salvarAgora, atraso);
}

/** Envia já o que estiver pendente (usado antes de projetar: nada fica para trás). */
export async function salvarAgora() {
  clearTimeout(timerSalvar);
  if (salvando) await salvando.catch(() => {});
  if (!sujo) return;
  sujo = false;
  salvando = api('/api/projecao/projeto', { projeto: E.projeto, origem: E.cliente })
    .then((r) => {
      E.rev = r.rev;
      if (!sujo) estadoSalvo('ok');
    })
    .catch((e) => {
      sujo = true;
      estadoSalvo('erro');
      emitir('erro', e);
      clearTimeout(timerSalvar);
      timerSalvar = setTimeout(salvarAgora, 2500);
    })
    .finally(() => {
      salvando = null;
      if (recarregarDepois && !sujo) {
        recarregarDepois = false;
        recarregarProjeto();
      }
    });
  return salvando;
}

/** Outro lugar mudou o projeto (recepção, comando, outra aba): busca a versão do servidor. */
export async function recarregarProjeto() {
  if (sujo || salvando) {
    recarregarDepois = true;
    return;
  }
  try {
    const d = await api('/api/projecao/estado');
    if (sujo || salvando) { recarregarDepois = true; return; }
    E.projeto = d.projeto;
    E.rev = d.rev;
    E.biblioteca = d.biblioteca;
    emitir('projeto', { remoto: true });
  } catch (e) {
    emitir('erro', e);
  }
}

export async function recarregarBiblioteca() {
  try {
    const d = await api('/api/projecao/estado');
    E.biblioteca = d.biblioteca;
    if (!sujo && !salvando) E.projeto = d.projeto;
    emitir('biblioteca');
  } catch (e) {
    emitir('erro', e);
  }
}

// ----------------------------- Alterações e desfazer -----------------------------
const historico = [];
let ultimoRotulo = '';
let ultimoQuando = 0;

/**
 * alterar(fn, { rotulo, historico })
 * Aplica fn(projeto), atualiza a tela e agenda o salvamento.
 * Mudanças seguidas com o mesmo rótulo (ex.: arrastar um controle) viram um passo só no desfazer.
 */
export function alterar(fn, opcoes = {}) {
  if (!E.projeto) return;
  if (opcoes.historico !== false) {
    const agora = Date.now();
    if (opcoes.rotulo !== ultimoRotulo || agora - ultimoQuando > 1200) {
      historico.push(JSON.stringify(E.projeto));
      if (historico.length > 80) historico.shift();
    }
    ultimoRotulo = opcoes.rotulo || '';
    ultimoQuando = agora;
  }
  fn(E.projeto);
  emitir('projeto', { local: true, rotulo: opcoes.rotulo });
  emitir('historico', historico.length);
  agendarSalvar();
}

export function podeDesfazer() { return historico.length > 0; }

export function desfazer() {
  const anterior = historico.pop();
  if (!anterior) return false;
  E.projeto = JSON.parse(anterior);
  ultimoRotulo = '';
  emitir('projeto', { local: true, desfeito: true });
  emitir('historico', historico.length);
  agendarSalvar(0);
  return true;
}

// ----------------------------- Ajudantes -----------------------------
export function slideAtual() {
  const p = E.projeto;
  return p ? (p.slides.find((s) => s.id === p.slideAtual) || p.slides[0]) : null;
}

export function estiloDoSlide(slide) {
  return slide && slide.estiloProprio && slide.estilo ? slide.estilo : E.projeto.estilo;
}

export function midiaPorId(id) {
  return E.biblioteca.find((m) => m.id === id) || null;
}

export function fundoDoSlide(slide) {
  return slide && slide.fundoProprio && slide.fundo ? slide.fundo : E.projeto.fundo;
}

/** Mesma montagem do servidor (nucleo/projecao.py · montar_conteudo), para a prévia. */
export function montarConteudo(slide, comPre = true) {
  const f = JSON.parse(JSON.stringify(fundoDoSlide(slide)));
  f.url = null;
  f.midiaTipo = null;
  f.urlReverso = null;
  if (f.tipo === 'midia') {
    const m = midiaPorId(f.midia);
    if (m && m.estado === 'pronto') {
      f.url = m.url || `/biblioteca/${encodeURIComponent(m.arquivo)}`;
      f.midiaTipo = m.tipo;
      if (m.reverso && f.repeticao === 'vaivem') f.urlReverso = m.urlReverso || `/biblioteca/${encodeURIComponent(m.reverso)}`;
    } else {
      f.tipo = 'transparente';
    }
  }
  const conteudo = {
    slideId: slide.id, slideNome: slide.nome,
    titulo: slide.mostrarTitulo ? slide.titulo : '',
    nomes: slide.nomes.filter((n) => !n.oculto && !(slide.removerNaProxima || []).includes(n.id))
      .map((n) => ({ id: n.id, texto: n.texto, cor: n.cor })),
    estilo: JSON.parse(JSON.stringify(estiloDoSlide(slide))),
    fundo: f,
    pre: null,
  };
  const pre = slide.pre || {};
  const abertura = comPre && pre.ativo ? E.projeto.slides.find((x) => x.id === pre.slideId && x.id !== slide.id) : null;
  if (abertura) conteudo.pre = { ...montarConteudo(abertura, false), duracao: pre.duracao || 5 };
  return conteudo;
}

export const PRE_PADRAO = { ativo: false, slideId: null, duracao: 5 };

export function novoId(prefixo) {
  return prefixo + Math.random().toString(16).slice(2, 12);
}

export function clonar(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/** Pega / define um valor por caminho "a.b.c". */
export function lerCaminho(obj, caminho) {
  return caminho.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}
export function gravarCaminho(obj, caminho, valor) {
  const partes = caminho.split('.');
  let o = obj;
  for (let i = 0; i < partes.length - 1; i++) {
    if (typeof o[partes[i]] !== 'object' || o[partes[i]] === null) o[partes[i]] = {};
    o = o[partes[i]];
  }
  o[partes[partes.length - 1]] = valor;
}
