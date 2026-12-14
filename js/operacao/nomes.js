// =====================================================================
//  nomes.js — SLIDES (lista à esquerda) e NOMES do slide (aba Nomes).
//  Cada nome é um item: editar, excluir, ocultar, colorir, arrastar,
//  selecionar vários, modo texto (um por linha), recepção e listas salvas.
// =====================================================================

import {
  E, ao, alterar, api, clonar, emitir, estiloDoSlide, novoId, salvarAgora, slideAtual, PRE_PADRAO,
} from './estado.js';
import { $, h, arrastavel, botaoIcone, mover, plural, arrumarNome } from './dom.js';
import { aplicarIcones } from './icones.js';
import { GRUPOS_ESTILO, GRUPOS_TITULO, mostrarSecaoAparencia } from './aparencia.js';
import { confirmar, toast } from '../utils.js';

let comando = async () => {};      // definido pelo main.js (projetar, etc.)
const selecionados = new Set();
let editando = null;                // { id, valor }
let modoTexto = false;
let preAberto = false;               // opções do pré-slide abertas ("Ajustar")

// ============================ Nomes da recepção entram sozinhos ============================
// Liga o slide à recepção (modo automático). Se o slide já tem nomes, pergunta: acrescentar ou excluir os atuais.
// Com o slide NO AR, os nomes que a recepção mandar ficam esperando: entram na próxima projeção dele.

/** Nomes da recepção que chegaram depois que este slide foi projetado (esperando a próxima projeção). */
function nomesAguardando(s) {
  const viva = E.aovivo?.conteudo;
  if (!s || !viva || viva.slideId !== s.id) return new Set();
  const base = new Set(E.aovivo.nomesBase || []);
  return new Set(s.nomes.filter((n) => n.origem && !base.has(n.id)).map((n) => n.id));
}

function renderizarAuto() {
  const s = slideAtual();
  const caixa = $('auto-recepcao');
  if (!caixa) return;
  caixa.hidden = !s || s.tipo === 'abertura';
  if (!s) return;
  const ligado = Boolean(s.recepcao);
  $('auto-rec').checked = ligado;
  caixa.classList.toggle('ligado', ligado);
  const esperando = nomesAguardando(s);
  const info = $('auto-rec-info');
  info.classList.toggle('esperando', esperando.size > 0);
  info.textContent = !ligado ? ''
    : esperando.size
      ? `⏳ ${plural(esperando.size, 'nome novo entra', 'nomes novos entram')} na próxima projeção deste slide`
      : (s.recepcao.modo === 'auto' ? 'Cada cadastro da recepção de hoje entra sozinho na lista.' : `Recepção: ${s.recepcao.culto}`);
  // Na lista, marca os nomes que estão esperando a próxima projeção (entram) e os que saem nela
  const saem = new Set(s.removerNaProxima || []);
  $('lista-nomes').querySelectorAll('.op-nome').forEach((li) => {
    li.classList.toggle('aguardando', esperando.has(li.dataset.id));
    li.classList.toggle('sai', saem.has(li.dataset.id));
  });
  if (saem.size && !esperando.size) info.textContent = `${plural(saem.size, 'nome antigo sai', 'nomes antigos saem')} na próxima projeção deste slide`;
}

function perguntarAuto(qtd) {
  return new Promise((resolver) => {
    const m = $('modal-auto');
    $('auto-texto').textContent = `Este slide já tem ${plural(qtd, 'nome', 'nomes')}. Ao ligar, os cadastros da recepção entram sozinhos. O que fazer com os que já estão aqui?`;
    m.hidden = false;
    const fim = (r) => {
      m.hidden = true;
      ['auto-acrescentar', 'auto-substituir', 'auto-cancelar'].forEach((id) => { $(id).onclick = null; });
      document.removeEventListener('keydown', esc, true);
      resolver(r);
    };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fim(null); } };
    document.addEventListener('keydown', esc, true);
    $('auto-acrescentar').onclick = () => fim('acrescentar');
    $('auto-substituir').onclick = () => fim('substituir');
    $('auto-cancelar').onclick = () => fim(null);
    $('auto-acrescentar').focus();
  });
}

async function alternarAuto(ligar) {
  const s = slideAtual();
  if (!s) return;
  if (!ligar) {
    alterar(() => { s.recepcao = null; }, { rotulo: 'recepção automática' });
    toast('Recepção automática desligada. Os nomes que já estão no slide continuam.');
    return;
  }
  let escolha = 'acrescentar';
  if (s.nomes.length) {
    escolha = await perguntarAuto(s.nomes.length);
    if (!escolha) { $('auto-rec').checked = false; return; }
  }
  const noAr = E.aovivo?.conteudo?.slideId === s.id;
  alterar(() => {
    if (escolha === 'substituir') {
      // No ar: os nomes atuais continuam na projeção e só saem na próxima projeção deste slide
      if (noAr) s.removerNaProxima = s.nomes.filter((n) => !n.origem).map((n) => n.id); // os da recepção continuam
      else s.nomes = [];
    }
    s.recepcao = { modo: 'auto' };
    s.ignorados = [];
  }, { rotulo: 'recepção automática' });
  await salvarAgora(); // o servidor já traz os nomes da recepção de hoje
  const vivo = E.aovivo?.conteudo?.slideId === s.id;
  toast(vivo
    ? '✓ Ligado. Este slide está no ar: os nomes novos entram na próxima projeção dele.'
    : '✓ Ligado: os nomes da recepção entram sozinhos neste slide.');
}

// ============================ "Editar": nomes ou uma opção da aparência ============================
// O painel Nomes mostra a lista de nomes OU uma opção de aparência escolhida na lista "Editar".
function ligarVista() {
  const sel = $('vista-nomes');
  sel.replaceChildren(
    h('option', { value: 'nomes' }, 'Nomes (lista)'),
    h('optgroup', { label: 'Aparência dos nomes' },
      ...GRUPOS_ESTILO.map((g, i) => h('option', { value: `n:${i}` }, g.titulo)),
      h('option', { value: 'n:todas' }, 'Todas as opções dos nomes')),
    h('optgroup', { label: 'Aparência do título' },
      ...GRUPOS_TITULO.map((g, i) => h('option', { value: `t:${i}` }, `Título · ${g.titulo}`))),
  );
  const mostrar = (v) => {
    sel.value = v;
    const nomes = v === 'nomes';
    $('vista-lista').hidden = !nomes;
    $('vista-aparencia').hidden = nomes;
    $('vista-voltar').hidden = nomes;
    sel.closest('.op-vista').classList.toggle('editando', !nomes);
    if (!nomes) {
      const [alvo, secao] = v.split(':');
      mostrarSecaoAparencia(alvo === 't' ? 'titulo' : 'nomes', secao === 'todas' ? 'todas' : Number(secao));
    }
  };
  sel.addEventListener('change', () => mostrar(sel.value));
  $('vista-voltar').addEventListener('click', () => mostrar('nomes'));
  mostrar('nomes');

  // Lista de nomes: barra que abre e fecha
  const barra = $('nomes-recolher');
  barra.addEventListener('click', () => {
    const abrir = barra.getAttribute('aria-expanded') !== 'true';
    barra.setAttribute('aria-expanded', String(abrir));
    $('lista-nomes').classList.toggle('recolhida', !abrir);
  });
}

export function iniciarNomes(opcoes) {
  comando = opcoes.comando;
  ligarVista();
  $('auto-rec').addEventListener('change', (e) => alternarAuto(e.target.checked));
  ligarSlides();
  ligarNomes();
  ligarRecepcao();
  ligarListas();
  ao('tudo', renderizarTudo);
  ao('projeto', renderizarTudo);
  ao('aovivo', () => { renderizarSlides(); renderizarAuto(); });
}

function renderizarTudo() {
  renderizarSlides();
  renderizarNomes();
}

// ============================ SLIDES ============================

let renomeando = null; // id do slide com o nome sendo editado na lista

function renderizarSlides() {
  const p = E.projeto;
  if (!p) return;
  if (renomeando) return; // não desfaz o que está sendo digitado
  const vivo = E.aovivo?.conteudo?.slideId;
  const lista = $('lista-slides');
  // Quem usa cada abertura (para mostrar a ligação abertura → slide)
  const usam = {};
  p.slides.forEach((s) => { if (s.tipo !== 'abertura' && s.pre?.ativo && s.pre.slideId) (usam[s.pre.slideId] = usam[s.pre.slideId] || []).push(s); });
  lista.replaceChildren(...p.slides.map((s, i) => {
    const visiveis = s.nomes.filter((n) => !n.oculto).length;
    const ocultos = s.nomes.length - visiveis;
    const ehAbertura = s.tipo === 'abertura';
    const proximo = p.slides[i + 1];
    const anterior = p.slides[i - 1];
    // Abertura logo acima do slide que a usa: desenha a "ligação" entre as duas
    const ligada = ehAbertura && proximo && proximo.tipo !== 'abertura' && proximo.pre?.ativo && proximo.pre.slideId === s.id;
    const comAbertura = !ehAbertura && s.pre?.ativo && s.pre.slideId && anterior?.id === s.pre.slideId;
    const abertura = !ehAbertura && s.pre?.ativo ? p.slides.find((x) => x.id === s.pre.slideId) : null;
    const quem = usam[s.id] || [];
    const classes = ['op-slide'];
    if (ehAbertura) classes.push('abertura');
    if (ligada) classes.push('ligada');
    if (comAbertura) classes.push('com-abertura');
    if (s.id === vivo) classes.push('ao-vivo', ...(E.aovivo.visivel ? [] : ['oculto']));
    const li = h('li', {
      class: classes.join(' '),
      'aria-selected': String(s.id === p.slideAtual), draggable: 'true', tabindex: '0',
      dataset: { id: s.id, indice: String(i) },
      title: ehAbertura
        ? `Abertura (pré-slide)${quem.length ? ` de: ${quem.map((x) => x.nome).join(', ')}` : ' — nenhum slide usa ainda'}. Clique para editar.`
        : 'Clique para editar · duplo clique para projetar',
    },
    h('span', { class: 'op-slide__num' }, ehAbertura ? '★' : String(i + 1)),
    h('span', { class: 'op-slide__nome' }, s.nome),
    ehAbertura
      ? h('span', { class: 'op-slide__det' },
        h('span', { class: 'op-slide__liga' }, h('i', { 'data-ico': 'link' }),
          quem.length === 0 ? 'sem slide' : (quem.length === 1 ? `abre "${quem[0].nome}"` : `abre ${quem.length} slides`)),
        s.fundoProprio ? h('span', {}, '· fundo próprio') : null)
      : h('span', { class: 'op-slide__det' },
        plural(visiveis, 'nome', 'nomes'),
        ocultos ? h('span', {}, `· ${ocultos} oculto${ocultos > 1 ? 's' : ''}`) : null,
        s.recepcao ? h('span', { class: 'op-selo op-selo--rec', title: 'Recebe os nomes da recepção sozinho' }, 'recepção') : null,
        s.estiloProprio ? h('span', { class: 'op-selo', title: 'Este slide tem aparência própria' }, 'estilo próprio') : null,
        s.fundoProprio ? h('span', { class: 'op-selo', title: 'Este slide tem fundo próprio' }, 'fundo próprio') : null,
        abertura ? h('span', { class: 'op-selo op-selo--pre', title: `"${abertura.nome}" por ${s.pre.duracao} s antes deste slide` }, `★ ${s.pre.duracao} s`) : null));
    return li;
  }));
  aplicarIcones(lista);
  $('contador-slides').textContent = String(p.slides.length);
  const i = p.slides.findIndex((s) => s.id === p.slideAtual);
  $('slide-subir').disabled = i <= 0;
  $('slide-descer').disabled = i >= p.slides.length - 1;
}

export function selecionarSlide(id) {
  if (!E.projeto || E.projeto.slideAtual === id) return;
  selecionados.clear();
  editando = null;
  alterar((p) => { p.slideAtual = id; }, { historico: false });
}

/** Renomear o slide direto na lista (o nome não fica mais no painel Nomes). */
export function renomearSlide(id = E.projeto?.slideAtual) {
  const li = $('lista-slides').querySelector(`.op-slide[data-id="${id}"]`);
  const s = E.projeto?.slides.find((x) => x.id === id);
  if (!li || !s) return;
  renomeando = id;
  const span = li.querySelector('.op-slide__nome');
  const campo = h('input', { type: 'text', class: 'op-slide__renomear', value: s.nome, maxlength: '80', 'aria-label': 'Nome do slide' });
  span.replaceWith(campo);
  li.draggable = false;
  campo.focus();
  campo.select();
  let feito = false;
  const terminar = (salvar) => {
    if (feito) return;
    feito = true;
    renomeando = null;
    const novo = campo.value.trim().slice(0, 80);
    if (salvar && novo && novo !== s.nome) alterar(() => { s.nome = novo; }, { rotulo: 'renomear slide' });
    else renderizarSlides();
  };
  campo.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); terminar(true); }
    if (e.key === 'Escape') { e.preventDefault(); terminar(false); }
  });
  campo.addEventListener('blur', () => terminar(true));
  campo.addEventListener('click', (e) => e.stopPropagation());
  campo.addEventListener('dblclick', (e) => e.stopPropagation());
}

function ligarSlides() {
  const lista = $('lista-slides');
  lista.addEventListener('click', (e) => {
    const li = e.target.closest('.op-slide');
    if (!li || renomeando) return;
    // Clicar no nome do slide que já está selecionado: renomeia ali mesmo
    if (e.target.closest('.op-slide__nome') && li.dataset.id === E.projeto?.slideAtual) { renomearSlide(li.dataset.id); return; }
    selecionarSlide(li.dataset.id);
  });
  $('slide-renomear')?.addEventListener('click', () => renomearSlide());
  lista.addEventListener('dblclick', (e) => {
    if (renomeando) return;
    const li = e.target.closest('.op-slide');
    if (li) comando('projetar', { slideId: li.dataset.id });
  });
  lista.addEventListener('keydown', (e) => {
    const li = e.target.closest('.op-slide');
    if (!li) return;
    if (e.key === 'Enter') comando('projetar', { slideId: li.dataset.id });
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const irmao = e.key === 'ArrowDown' ? li.nextElementSibling : li.previousElementSibling;
      if (irmao) {
        selecionarSlide(irmao.dataset.id);
        requestAnimationFrame(() => lista.querySelector(`[data-id="${irmao.dataset.id}"]`)?.focus());
      }
    }
  });
  arrastavel(lista, '.op-slide', (de, para) => alterar((p) => mover(p.slides, de, para), { rotulo: 'mover slide' }));

  $('slide-novo').addEventListener('click', () => {
    const id = novoId('s');
    alterar((p) => {
      const i = p.slides.findIndex((s) => s.id === p.slideAtual);
      p.slides.splice(i + 1, 0, novoSlide({ id, nome: `Slide ${p.slides.length + 1}` }));
      p.slideAtual = id;
    }, { rotulo: 'novo slide' });
    mostrarAba('nomes');
    $('novo-nome').focus();
  });
  $('slide-duplicar').addEventListener('click', () => {
    const s = slideAtual();
    if (!s) return;
    const copia = clonar(s);
    copia.id = novoId('s');
    copia.nome = `${s.nome} (cópia)`;
    copia.nomes.forEach((n) => { n.id = novoId('n'); });
    copia.recepcao = null;
    copia.ignorados = [];
    copia.nomes.forEach((n) => { n.origem = null; });
    alterar((p) => {
      const i = p.slides.findIndex((x) => x.id === s.id);
      p.slides.splice(i + 1, 0, copia);
      p.slideAtual = copia.id;
    }, { rotulo: 'duplicar slide' });
    toast('✓ Slide duplicado');
  });
  const moverAtual = (delta) => alterar((p) => {
    const i = p.slides.findIndex((s) => s.id === p.slideAtual);
    const j = i + delta;
    if (i >= 0 && j >= 0 && j < p.slides.length) mover(p.slides, i, j);
  }, { rotulo: 'mover slide' });
  $('slide-subir').addEventListener('click', () => moverAtual(-1));
  $('slide-descer').addEventListener('click', () => moverAtual(1));
  $('slide-excluir').addEventListener('click', async () => {
    const s = slideAtual();
    if (!s) return;
    const noAr = E.aovivo?.conteudo?.slideId === s.id;
    if (s.nomes.length || noAr) {
      const ok = await confirmar({
        titulo: `Excluir o slide "${s.nome}"?`,
        texto: `${plural(s.nomes.length, 'nome', 'nomes')} serão removidos.${noAr ? ' Ele está na projeção agora: a projeção continua com o conteúdo atual até você projetar outro.' : ''} Você pode desfazer com Ctrl+Z.`,
        botao: 'Excluir slide',
      });
      if (!ok) return;
    }
    alterar((p) => {
      const i = p.slides.findIndex((x) => x.id === s.id);
      p.slides.splice(i, 1);
      p.slides.forEach((x) => { if (x.pre && x.pre.slideId === s.id) { x.pre.slideId = null; x.pre.ativo = false; } });
      if (!p.slides.length) {
        p.slides.push(novoSlide({ nome: 'Visitantes' }));
      }
      p.slideAtual = p.slides[Math.min(i, p.slides.length - 1)].id;
    }, { rotulo: 'excluir slide' });
    toast('Slide excluído · Ctrl+Z desfaz');
  });
}

// ============================ NOMES ============================

function quebrarEmNomes(texto) {
  return String(texto || '').split(/[\r\n;]+/).map(arrumarNome).filter(Boolean).map((t) => t.slice(0, 120));
}

export function adicionarNomes(textos, opcoes = {}) {
  const s = slideAtual();
  if (!s || !textos.length) return 0;
  const existentes = new Set(s.nomes.map((n) => n.texto.toLocaleLowerCase('pt-BR')));
  const novos = [];
  const repetidos = [];
  for (const t of textos) {
    const k = t.toLocaleLowerCase('pt-BR');
    if (existentes.has(k) && !opcoes.permitirRepetidos) { repetidos.push(t); continue; }
    existentes.add(k);
    novos.push({ id: novoId('n'), texto: t, oculto: false, cor: null, origem: opcoes.origens?.[t] || null });
  }
  if (novos.length) {
    alterar(() => { s.nomes.push(...novos); }, { rotulo: 'adicionar nomes' });
  }
  if (repetidos.length) {
    toast(`${repetidos.length === 1 ? `"${repetidos[0]}" já estava` : `${repetidos.length} nomes já estavam`} na lista`, 'erro');
  }
  return novos.length;
}

function renderizarNomes() {
  const s = slideAtual();
  if (!s) return;
  // Campos do cabeçalho (não mexe no que está sendo digitado)
  const definir = (id, valor) => { const c = $(id); if (document.activeElement !== c && c.value !== valor) c.value = valor; };
  // Título: a caixa mostra o texto; vazia = sem título (não há mais liga/desliga)
  definir('slide-titulo', s.mostrarTitulo ? s.titulo : '');

  renderizarPre(s);

  // Ligação com a recepção (a chave "Nomes da recepção entram sozinhos" mostra o modo automático)
  const lig = $('ligacao-recepcao');
  lig.hidden = !s.recepcao || s.recepcao.modo === 'auto';
  if (s.recepcao) {
    $('ligacao-texto').textContent = s.recepcao.modo === 'auto'
      ? 'Ligado à recepção: cadastros de hoje entram sozinhos.'
      : `Ligado à recepção: ${s.recepcao.culto} · ${s.recepcao.data.split('-').reverse().join('/')}`;
  }

  // Seleção: remove ids que não existem mais
  const ids = new Set(s.nomes.map((n) => n.id));
  [...selecionados].forEach((id) => { if (!ids.has(id)) selecionados.delete(id); });

  if (modoTexto) {
    const area = $('texto-nomes');
    if (document.activeElement !== area) area.value = s.nomes.map((n) => n.texto).join('\n');
  }

  const lista = $('lista-nomes');
  lista.hidden = modoTexto;
  // Enquanto um nome está sendo editado, a lista não é refeita (o texto digitado não se perde).
  // Só refaz quando os nomes (ou a seleção) mudaram: mexer na aparência não reconstrói a lista.
  const chaveLista = JSON.stringify([s.id, s.nomes, [...selecionados], estiloDoSlide(s).cor]);
  if ((!editando || !lista.querySelector('.op-nome__editor')) && (lista.dataset.chave !== chaveLista || editando)) {
    const rolagem = lista.parentElement.scrollTop;
    lista.replaceChildren(...s.nomes.map((n, i) => itemNome(n, i)));
    lista.dataset.chave = editando ? '' : chaveLista;
    lista.parentElement.scrollTop = rolagem;
  }
  $('nomes-vazio').hidden = s.nomes.length > 0 || modoTexto;
  $('nomes-recolher').hidden = modoTexto || !s.nomes.length;
  $('nomes-recolher-texto').textContent = `Lista de nomes (${s.nomes.length})`;
  renderizarAuto();

  const visiveis = s.nomes.filter((n) => !n.oculto).length;
  $('contagem-nomes').textContent = s.nomes.length
    ? `${plural(s.nomes.length, 'nome', 'nomes')}${visiveis !== s.nomes.length ? ` · ${visiveis} na projeção` : ''}`
    : '0 nomes';
  $('selecionar-todos').checked = s.nomes.length > 0 && selecionados.size === s.nomes.length;
  $('selecionar-todos').indeterminate = selecionados.size > 0 && selecionados.size < s.nomes.length;
  $('acoes-selecao').hidden = selecionados.size === 0;
  $('btn-modo-texto').classList.toggle('ativo', modoTexto);
  $('btn-modo-texto').querySelector('span').textContent = modoTexto ? 'Lista' : 'Texto';

  if (editando && !lista.querySelector('.op-nome__editor')) {
    const li = lista.querySelector(`[data-id="${editando.id}"]`);
    if (li) abrirEditor(li, editando.valor);
    else editando = null;
  }
}

// ============================ PRÉ-SLIDE ============================
// O pré-slide é outro slide (de "abertura"): pode ter texto ou ficar em branco,
// ter vídeo de fundo em loop, aparência própria… tudo como um slide normal.

function novoSlide(dados = {}) {
  return {
    id: novoId('s'), nome: 'Slide', titulo: 'Sejam bem-vindos!', mostrarTitulo: true, nomes: [],
    estiloProprio: false, estilo: null, recepcao: null, ignorados: [], pre: clonar(PRE_PADRAO),
    tipo: 'normal', fundoProprio: false, fundo: null, ...dados,
  };
}

function renderizarPre(s) {
  const ehAbertura = s.tipo === 'abertura';
  $('aviso-abertura').hidden = !ehAbertura;
  $('pre-slide').hidden = ehAbertura;
  if (ehAbertura) return;
  const pre = s.pre || PRE_PADRAO;
  const abertura = E.projeto.slides.find((x) => x.id === pre.slideId);
  $('pre-ativo').checked = Boolean(pre.ativo);
  $('pre-slide').classList.toggle('ligado', Boolean(pre.ativo));
  $('pre-corpo').hidden = !(pre.ativo && preAberto);
  $('pre-ajustar').hidden = !pre.ativo;
  $('pre-ajustar').setAttribute('aria-expanded', String(preAberto));
  $('pre-testar').disabled = !pre.ativo || !abertura;
  $('pre-editar').disabled = !abertura;
  $('pre-todos').disabled = !abertura;
  $('pre-resumo').textContent = pre.ativo
    ? (abertura ? `"${abertura.nome}" por ${pre.duracao} s, depois este slide (com transição)` : 'Escolha ou crie a abertura')
    : 'Uma abertura antes deste slide (opcional)';
  const sel = $('pre-escolha');
  const opcoes = E.projeto.slides.filter((x) => x.id !== s.id);
  const chave = opcoes.map((x) => `${x.id}:${x.nome}:${x.tipo}`).join('|') + `#${pre.slideId}`;
  if (sel.dataset.chave !== chave) {
    sel.dataset.chave = chave;
    sel.replaceChildren(
      h('option', { value: '' }, '— escolha um slide —'),
      ...opcoes.map((x) => h('option', { value: x.id, selected: x.id === pre.slideId }, `${x.tipo === 'abertura' ? '★ ' : ''}${x.nome}`)),
    );
    sel.value = pre.slideId || '';
  }
  const d = $('pre-duracao');
  if (document.activeElement !== d) d.value = String(pre.duracao || 5);
}

function ligarPre() {
  const mudar = (fn, rotulo) => {
    const s = slideAtual();
    if (!s) return;
    alterar(() => { s.pre = { ...clonar(PRE_PADRAO), ...(s.pre || {}) }; fn(s.pre, s); }, { rotulo });
  };
  $('pre-ajustar').addEventListener('click', () => {
    preAberto = !preAberto;
    const s = slideAtual();
    if (s) renderizarPre(s);
  });
  $('pre-ativo').addEventListener('change', (e) => {
    if (e.target.checked) preAberto = true;
    const s = slideAtual();
    const temAbertura = E.projeto.slides.some((x) => x.tipo === 'abertura' && x.id !== s.id);
    mudar((p) => {
      p.ativo = e.target.checked;
      if (p.ativo && !p.slideId) {
        const ab = E.projeto.slides.find((x) => x.tipo === 'abertura' && x.id !== s.id);
        if (ab) p.slideId = ab.id;
      }
    }, 'pré ativo');
    if (e.target.checked && !temAbertura) criarAbertura();
  });
  $('pre-escolha').addEventListener('change', (e) => mudar((p) => { p.slideId = e.target.value || null; }, 'pré escolha'));
  $('pre-duracao').addEventListener('change', (e) => mudar((p) => { p.duracao = Math.max(1, Math.min(120, Number(e.target.value) || 5)); }, 'pré duração'));
  $('pre-criar').addEventListener('click', criarAbertura);
  $('pre-editar').addEventListener('click', () => {
    const id = slideAtual()?.pre?.slideId;
    if (id) { selecionarSlide(id); toast('Editando a abertura: mude o texto, a aparência e o fundo como num slide'); }
  });
  $('pre-testar').addEventListener('click', () => emitir('testarPre'));
  $('pre-todos').addEventListener('click', () => {
    const s = slideAtual();
    alterar((p) => {
      p.slides.forEach((x) => { if (x.tipo !== 'abertura' && x.id !== s.pre.slideId) x.pre = clonar(s.pre); });
    }, { rotulo: 'pré em todos' });
    toast('✓ Esta abertura vale para todos os slides');
  });
}

/** Cria um slide de abertura (antes do slide atual) e liga como pré-slide dele. */
function criarAbertura() {
  const s = slideAtual();
  if (!s) return;
  const ab = novoSlide({ nome: 'Abertura', titulo: 'Sejam bem-vindos!', tipo: 'abertura' });
  alterar((p) => {
    p.slides.splice(p.slides.findIndex((x) => x.id === s.id), 0, ab);
    s.pre = { ...clonar(PRE_PADRAO), ...(s.pre || {}), ativo: true, slideId: ab.id };
  }, { rotulo: 'nova abertura' });
  toast('✓ Abertura criada. Use "Editar abertura" para mudar texto, fundo (vídeo) e aparência');
}

function itemNome(n, i) {
  const s = slideAtual();
  const cor = h('label', { class: 'op-cor' + (n.cor ? ' definida' : ''), title: n.cor ? 'Cor própria deste nome (clique para trocar)' : 'Cor própria deste nome', style: n.cor ? { '--cor': n.cor } : undefined },
    h('input', {
      type: 'color', value: n.cor || estiloDoSlide(s).cor || '#ffffff', 'aria-label': `Cor de ${n.texto}`,
      onchange: (e) => alterar(() => { n.cor = e.target.value; }, { rotulo: `cor ${n.id}` }),
    }));
  return h('li', {
    class: 'op-nome' + (n.oculto ? ' oculto' : '') + (selecionados.has(n.id) ? ' selecionado' : ''),
    dataset: { id: n.id, indice: String(i) },
  },
  h('span', { class: 'op-nome__alca', draggable: 'true', title: 'Arraste para mudar a ordem', ico: 'alca' }),
  h('input', {
    type: 'checkbox', class: 'op-nome__sel', checked: selecionados.has(n.id), 'aria-label': `Selecionar ${n.texto}`,
    onchange: (e) => { if (e.target.checked) selecionados.add(n.id); else selecionados.delete(n.id); renderizarNomes(); },
  }),
  h('span', { class: 'op-nome__num' }, String(i + 1)),
  h('span', { class: 'op-nome__texto', title: 'Duplo clique para editar', ondblclick: (e) => abrirEditor(e.target.closest('li')) },
    n.texto, n.origem ? h('small', {}, 'recepção') : null),
  h('span', { class: 'op-nome__acoes' },
    n.cor ? h('button', { type: 'button', class: 'link op-cor__limpar', title: 'Voltar à cor geral', onclick: () => alterar(() => { n.cor = null; }, { rotulo: 'cor' }) }, '×') : null,
    cor,
    botaoIcone(n.oculto ? 'ocultar' : 'olho', n.oculto ? 'Oculto na projeção (clique para mostrar)' : 'Na projeção (clique para ocultar)', () => alterar(() => { n.oculto = !n.oculto; }, { rotulo: 'ocultar nome' }), n.oculto ? 'ativo' : ''),
    botaoIcone('editar', 'Editar nome', (e) => abrirEditor(e.target.closest('li'))),
    botaoIcone('lixeira', 'Excluir nome', () => excluirNomes([n.id]), 'op-icone--perigo')));
}

function abrirEditor(li, valorInicial) {
  const s = slideAtual();
  const n = s?.nomes.find((x) => x.id === li.dataset.id);
  if (!n) return;
  const alvo = li.querySelector('.op-nome__texto');
  const input = h('input', { class: 'op-nome__editor', maxlength: '120', value: valorInicial ?? n.texto, 'aria-label': 'Editar nome' });
  alvo.replaceWith(input);
  editando = { id: n.id, valor: input.value };
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  let fechado = false;
  const fechar = (salvar) => {
    if (fechado) return;
    fechado = true;
    editando = null;
    const novo = arrumarNome(input.value);
    if (salvar && novo && novo !== n.texto) alterar(() => { n.texto = novo.slice(0, 120); }, { rotulo: 'editar nome' });
    else renderizarNomes();
  };
  input.addEventListener('input', () => { if (editando) editando.valor = input.value; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); fechar(true); }
    if (e.key === 'Escape') { e.preventDefault(); fechar(false); }
  });
  input.addEventListener('blur', () => fechar(true));
}

function excluirNomes(ids) {
  const s = slideAtual();
  if (!s || !ids.length) return;
  const conjunto = new Set(ids);
  alterar(() => {
    for (const n of s.nomes) if (conjunto.has(n.id) && n.origem && s.recepcao) s.ignorados = [...(s.ignorados || []), n.origem];
    s.nomes = s.nomes.filter((n) => !conjunto.has(n.id));
  }, { rotulo: 'excluir nomes' });
  ids.forEach((id) => selecionados.delete(id));
  toast(`${ids.length === 1 ? 'Nome excluído' : `${ids.length} nomes excluídos`} · Ctrl+Z desfaz`);
}

function ligarNomes() {
  ligarPre();
  // Cabeçalho do slide
  $('slide-titulo').addEventListener('input', (e) => {
    const s = slideAtual();
    const v = e.target.value.slice(0, 160);
    alterar(() => { s.titulo = v; s.mostrarTitulo = Boolean(v.trim()); }, { rotulo: `titulo ${s.id}` });
  });

  // Adicionar (Enter; colar vários de uma vez)
  $('form-adicionar').addEventListener('submit', (e) => {
    e.preventDefault();
    const campo = $('novo-nome');
    const n = adicionarNomes(quebrarEmNomes(campo.value));
    campo.value = '';
    campo.focus();
    if (n > 1) toast(`✓ ${n} nomes adicionados`);
  });
  $('novo-nome').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('form-adicionar').requestSubmit();
    }
  });
  $('novo-nome').addEventListener('paste', (e) => {
    const texto = e.clipboardData?.getData('text') || '';
    if (/[\r\n]/.test(texto.trim())) {
      e.preventDefault();
      const n = adicionarNomes(quebrarEmNomes(texto));
      if (n) toast(`✓ ${n} nomes colados`);
    }
  });

  // Lista: arrastar e teclas
  const lista = $('lista-nomes');
  arrastavel(lista, '.op-nome', (de, para) => alterar(() => mover(slideAtual().nomes, de, para), { rotulo: 'mover nome' }));
  lista.addEventListener('keydown', (e) => {
    const li = e.target.closest('.op-nome');
    if (!li || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || e.target.tagName === 'INPUT' && e.target.type === 'text') return;
    e.preventDefault();
    const i = Number(li.dataset.indice);
    const j = i + (e.key === 'ArrowUp' ? -1 : 1);
    const nomes = slideAtual().nomes;
    if (j < 0 || j >= nomes.length) return;
    alterar(() => mover(nomes, i, j), { rotulo: 'mover nome' });
  });

  // Seleção
  $('selecionar-todos').addEventListener('change', (e) => {
    const s = slideAtual();
    selecionados.clear();
    if (e.target.checked) s.nomes.forEach((n) => selecionados.add(n.id));
    renderizarNomes();
  });
  const aplicarSelecao = (fn, rotulo) => {
    const s = slideAtual();
    alterar(() => s.nomes.forEach((n) => fn(n, selecionados.has(n.id))), { rotulo });
  };
  $('sel-ocultar').addEventListener('click', () => aplicarSelecao((n, sel) => { if (sel) n.oculto = true; }, 'ocultar selecionados'));
  $('sel-mostrar').addEventListener('click', () => aplicarSelecao((n, sel) => { if (sel) n.oculto = false; }, 'mostrar selecionados'));
  $('sel-mostrar-so').addEventListener('click', () => {
    aplicarSelecao((n, sel) => { n.oculto = !sel; }, 'somente selecionados');
    toast('✓ Só os selecionados vão para a projeção');
  });
  $('sel-excluir').addEventListener('click', async () => {
    const ids = [...selecionados];
    if (ids.length > 3 && !(await confirmar({ titulo: `Excluir ${ids.length} nomes?`, texto: 'Você pode desfazer com Ctrl+Z.', botao: 'Excluir' }))) return;
    excluirNomes(ids);
  });

  // Ferramentas
  $('btn-ordenar').addEventListener('click', () => {
    alterar(() => slideAtual().nomes.sort((a, b) => a.texto.localeCompare(b.texto, 'pt-BR', { sensitivity: 'base' })), { rotulo: 'ordenar' });
    toast('✓ Em ordem alfabética · Ctrl+Z desfaz');
  });
  $('btn-limpar-lista').addEventListener('click', async () => {
    const s = slideAtual();
    if (!s.nomes.length) return;
    const ok = await confirmar({
      titulo: 'Limpar a lista deste slide?',
      texto: `Remove ${plural(s.nomes.length, 'nome', 'nomes')} do slide "${s.nome}". Os cadastros da recepção não são apagados. Ctrl+Z desfaz.`,
      botao: 'Limpar lista',
    });
    if (!ok) return;
    alterar(() => {
      if (s.recepcao) s.ignorados = [...new Set([...(s.ignorados || []), ...s.nomes.map((n) => n.origem).filter(Boolean)])];
      s.nomes = [];
    }, { rotulo: 'limpar lista' });
    selecionados.clear();
  });

  // Modo texto: edição livre, um nome por linha (a prévia acompanha)
  $('btn-modo-texto').addEventListener('click', () => alternarModoTexto(!modoTexto));
  $('texto-concluir').addEventListener('click', () => alternarModoTexto(false));
  $('texto-nomes').addEventListener('input', (e) => {
    const s = slideAtual();
    const linhas = e.target.value.split(/\r?\n/).map(arrumarNome).filter(Boolean).map((t) => t.slice(0, 120));
    alterar(() => {
      // Reaproveita os itens com o mesmo texto (mantém cor, oculto e origem)
      const sobra = [...s.nomes];
      s.nomes = linhas.map((t) => {
        const i = sobra.findIndex((n) => n.texto === t);
        if (i >= 0) return sobra.splice(i, 1)[0];
        return { id: novoId('n'), texto: t, oculto: false, cor: null, origem: null };
      });
      if (s.recepcao) s.ignorados = [...new Set([...(s.ignorados || []), ...sobra.map((n) => n.origem).filter(Boolean)])];
    }, { rotulo: `texto ${s.id}` });
  });
}

function alternarModoTexto(ligar) {
  modoTexto = ligar;
  $('area-texto').hidden = !ligar;
  renderizarNomes();
  if (ligar) {
    const area = $('texto-nomes');
    area.value = slideAtual().nomes.map((n) => n.texto).join('\n');
    area.focus();
  }
}

// ============================ RECEPÇÃO ============================

let listasRecepcao = [];
let nomesPrevia = [];

function ligarRecepcao() {
  $('btn-importar-recepcao').addEventListener('click', abrirRecepcao);
  $('rec-cancelar').addEventListener('click', () => { $('modal-recepcao').hidden = true; });
  $('modal-recepcao').addEventListener('click', (e) => { if (e.target.id === 'modal-recepcao') $('modal-recepcao').hidden = true; });
  $('rec-lista').addEventListener('change', carregarPreviaRecepcao);
  $('rec-confirmar').addEventListener('click', confirmarRecepcao);
  $('ligacao-desligar').addEventListener('click', () => {
    const s = slideAtual();
    alterar(() => { s.recepcao = null; s.ignorados = []; }, { rotulo: 'desligar recepção' });
    toast('Slide desligado da recepção (os nomes continuam)');
  });
}

function rotuloLista(l) {
  return `${l.tipo === 'evento' ? 'Evento: ' : ''}${l.culto} · ${l.data.split('-').reverse().join('/')} (${plural(l.comNome, 'nome', 'nomes')})`;
}

let gruposRecepcao = [];

function horaDe(iso) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function diaDe(data) {
  const [a, m, d] = data.split('-').map(Number);
  const dt = new Date(a, m - 1, d);
  return `${dt.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}
/** "Culto de Domingo · dom 16/11 · finalizada às 10:32 · 09:05–10:28 · 12 nomes" */
function rotuloGrupo(g) {
  const estado = g.finalizadaEm ? `✓ finalizada às ${horaDe(g.finalizadaEm)}` : '● em andamento';
  return `${g.tipo === 'evento' ? 'Evento: ' : ''}${g.culto} · ${diaDe(g.data)} · ${estado} · ${horaDe(g.inicio)}–${horaDe(g.fim)} · ${plural(g.total, 'nome', 'nomes')}`;
}

/** Trazer nomes da recepção: escolhe a recepção (grupo) — a atual ou uma já finalizada. */
async function abrirRecepcao() {
  try {
    const [g, d] = await Promise.all([api('/api/recepcao/grupos'), api('/api/projecao/recepcao/listas')]);
    gruposRecepcao = g.grupos || [];
    listasRecepcao = d.listas;
    const sel = $('rec-lista');
    sel.replaceChildren(
      h('option', { value: 'auto' }, d.auto ? `Automático: a recepção de hoje (${d.auto.culto}) — entra sozinho` : 'Automático: a recepção de hoje (ainda sem cadastros)'),
      ...(gruposRecepcao.length ? [h('optgroup', { label: 'Recepções (as mais recentes primeiro)' },
        ...gruposRecepcao.map((x, i) => h('option', { value: `g${i}` }, rotuloGrupo(x))))] : []),
    );
    // Recepção finalizada: já sugere a última que finalizou
    const fin = E.recepcao?.estado === 'finalizada' ? gruposRecepcao.findIndex((x) => x.finalizadaEm) : -1;
    sel.value = fin >= 0 ? `g${fin}` : 'auto';
    $('modal-recepcao').hidden = false;
    sel.focus();
    await carregarPreviaRecepcao();
  } catch (e) {
    toast(e.message, 'erro');
  }
}

async function carregarPreviaRecepcao() {
  const v = $('rec-lista').value;
  nomesPrevia = [];
  const ligar = $('rec-ligar');
  if (v === 'auto') {
    const d = await api('/api/projecao/recepcao/listas');
    if (d.auto) {
      const q = new URLSearchParams({ tipo: d.auto.tipo, culto: d.auto.culto, data: d.auto.data });
      nomesPrevia = (await api(`/api/projecao/recepcao/nomes?${q}`)).nomes;
    }
    ligar.disabled = false;
    ligar.checked = true;
  } else {
    const g = gruposRecepcao[Number(v.slice(1))];
    nomesPrevia = g ? g.nomes : [];
    // Só a recepção em andamento continua mandando nomes; uma finalizada vem uma vez só
    const aoVivo = g && g.grupo === 'atual' && !g.finalizadaEm;
    ligar.disabled = !aoVivo;
    if (!aoVivo) ligar.checked = false;
  }
  $('rec-previa').textContent = nomesPrevia.map((n) => n.nome).join('\n');
  $('rec-previa').style.whiteSpace = 'pre-line';
  $('rec-confirmar').textContent = nomesPrevia.length ? `Trazer ${plural(nomesPrevia.length, 'nome', 'nomes')}` : 'Ligar à recepção';
}

function confirmarRecepcao() {
  const s = slideAtual();
  const v = $('rec-lista').value;
  const ligar = $('rec-ligar').checked && !$('rec-ligar').disabled;
  const g = v === 'auto' ? null : gruposRecepcao[Number(v.slice(1))];
  const jaTem = new Set(s.nomes.map((n) => n.origem).filter(Boolean));
  const novos = nomesPrevia.filter((n) => !jaTem.has(n.id))
    .map((n) => ({ id: novoId('n'), texto: n.nome, oculto: false, cor: null, origem: n.id }));
  alterar(() => {
    s.nomes.push(...novos);
    if (ligar) {
      s.recepcao = !g ? { modo: 'auto' } : { modo: 'lista', tipo: g.tipo, culto: g.culto, data: g.data };
      s.ignorados = [];
    } else if (g && s.recepcao) {
      // Trouxe uma recepção já finalizada: o slide não fica mais trocando os nomes sozinho
      s.recepcao = null;
    }
  }, { rotulo: 'recepção' });
  $('modal-recepcao').hidden = true;
  toast(novos.length ? `✓ ${plural(novos.length, 'nome trazido', 'nomes trazidos')} da recepção` : (ligar ? '✓ Slide ligado à recepção' : 'Nenhum nome novo'));
}

// ============================ LISTAS SALVAS ============================

function renderizarListas() {
  const ul = $('listas-salvas');
  ul.replaceChildren(...E.projeto.listasSalvas.map((l) => h('li', {},
    h('div', {}, h('b', {}, l.nome), h('small', {}, `${plural(l.nomes.length, 'nome', 'nomes')}${l.criadaEm ? ` · ${new Date(l.criadaEm).toLocaleDateString('pt-BR')}` : ''}`)),
    h('button', {
      type: 'button', class: 'botao botao--p', title: 'Adiciona estes nomes ao slide atual',
      onclick: () => { const n = adicionarNomes(l.nomes); toast(n ? `✓ ${plural(n, 'nome adicionado', 'nomes adicionados')}` : 'Todos já estavam na lista'); },
    }, 'Adicionar'),
    h('button', {
      type: 'button', class: 'botao botao--p botao--primario', title: 'Troca os nomes do slide atual por esta lista',
      onclick: () => {
        const s = slideAtual();
        alterar(() => { s.nomes = l.nomes.map((t) => ({ id: novoId('n'), texto: t, oculto: false, cor: null, origem: null })); }, { rotulo: 'carregar lista' });
        $('modal-listas').hidden = true;
        toast(`✓ Lista "${l.nome}" carregada · Ctrl+Z desfaz`);
      },
    }, 'Usar'),
    botaoIcone('lixeira', 'Excluir lista salva', async () => {
      if (!(await confirmar({ titulo: `Excluir a lista "${l.nome}"?`, texto: 'Os slides não são alterados.', botao: 'Excluir' }))) return;
      alterar((p) => { p.listasSalvas = p.listasSalvas.filter((x) => x.id !== l.id); }, { rotulo: 'excluir lista' });
      renderizarListas();
    }, 'op-icone--perigo'))));
}

function ligarListas() {
  $('btn-listas').addEventListener('click', () => {
    renderizarListas();
    $('lista-nome').value = `${slideAtual().nome} · ${new Date().toLocaleDateString('pt-BR')}`;
    $('modal-listas').hidden = false;
    $('lista-nome').select();
  });
  $('listas-fechar').addEventListener('click', () => { $('modal-listas').hidden = true; });
  $('modal-listas').addEventListener('click', (e) => { if (e.target.id === 'modal-listas') $('modal-listas').hidden = true; });
  $('form-salvar-lista').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = slideAtual();
    if (!s.nomes.length) { toast('O slide atual não tem nomes para salvar', 'erro'); return; }
    const nome = arrumarNome($('lista-nome').value) || s.nome;
    alterar((p) => {
      p.listasSalvas.unshift({ id: novoId('l'), nome: nome.slice(0, 80), nomes: s.nomes.map((n) => n.texto), criadaEm: new Date().toISOString() });
    }, { rotulo: 'salvar lista' });
    renderizarListas();
    toast(`✓ Lista "${nome}" salva`);
  });
}

// Aba ativa (definida no main.js)
let mostrarAba = () => {};
export function definirMostrarAba(fn) { mostrarAba = fn; }
