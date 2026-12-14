// =====================================================================
//  recepcao.js — situação da recepção (celulares) no topo da operação.
//    verde    = recepção finalizada (a equipe terminou de marcar os nomes)
//    amarelo  = recepção servindo (celular com a recepção aberta), pulsando
//    vermelho = recepção desconectada (nenhum celular com a recepção aberta)
// =====================================================================

import { E, ao, api, slideAtual } from './estado.js';
import { $, h, plural } from './dom.js';
import { aplicarIcones, icone } from './icones.js';
import { confirmar, toast } from '../utils.js';

const TEXTOS = {
  finalizada: 'Recepção finalizada',
  servindo: 'Recepção servindo',
  desconectada: 'Recepção inativa',
};

function rotuloLista(l) {
  if (!l) return 'sem lista hoje';
  const [a, m, d] = String(l.data).split('-');
  return `${l.culto} · ${d}/${m}${a !== String(new Date().getFullYear()) ? `/${a}` : ''}`;
}

let estadoAnterior = null;

/** Diz no Studio se já dá para pegar os nomes da recepção. */
function renderizarProntidao(r, estado) {
  const s = slideAtual();
  const ligado = Boolean(s?.recepcao);
  const msg = {
    finalizada: ligado
      ? `Recepção finalizada: os ${plural(r.total, 'nome', 'nomes')} já estão neste slide.`
      : `Recepção finalizada: ${plural(r.total, 'nome pronto', 'nomes prontos')}. Pode pegar os nomes.`,
    servindo: `Recepção servindo: ainda cadastrando (${plural(r.total, 'nome', 'nomes')}). Espere finalizar.`,
    desconectada: r.total
      ? `Recepção inativa: nenhum celular aberto (${plural(r.total, 'nome', 'nomes')} hoje).`
      : 'Recepção inativa: nenhum celular aberto.',
  }[estado];
  const barra = $('rec-pronta');
  if (barra) {
    barra.hidden = !s || s.tipo === 'abertura';
    barra.dataset.estado = estado;
    $('rec-pronta-texto').textContent = msg;
    const pegar = $('rec-pegar');
    pegar.hidden = !r.total || (estado === 'finalizada' && ligado);
    pegar.classList.toggle('botao--sucesso', estado === 'finalizada');
  }
  const modal = $('rec-situacao-modal');
  if (modal) {
    modal.dataset.estado = estado;
    modal.querySelector('span').textContent = msg;
  }
  const ferr = $('btn-importar-recepcao');
  if (ferr) ferr.dataset.rec = estado;
}

function tempo(seg) {
  if (seg < 60) return `${seg} s`;
  const m = Math.floor(seg / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Botão "Conectado": mostra a quais aparelhos este computador está ligado. */
function renderizarConexao() {
  const st = $('status');
  if (!st) return;
  const r = E.recepcao;
  const n = r?.celulares?.length || 0;
  if (st.dataset.estado === 'online') {
    st.querySelector('.status__texto').textContent = n ? `Conectado · ${plural(n, 'celular', 'celulares')}` : 'Conectado';
    st.title = n ? `Celulares ligados: ${r.celulares.map((c) => c.nome).join(', ')}` : 'Nenhum celular ligado agora';
  }
  const pop = $('pop-conexao');
  if (pop.hidden) return;
  const pc = r?.computador;
  const cam = E.camada;
  pop.replaceChildren(
    h('div', { class: 'op-pop2__cab' }, h('b', {}, 'Conexões'),
      h('button', { type: 'button', class: 'op-icone op-icone--p', title: 'Fechar', ico: 'x', onclick: () => { pop.hidden = true; } })),
    h('div', { class: 'op-conexao__grupo' },
      h('span', { class: 'op-conexao__rotulo' }, 'Este computador'),
      h('div', { class: 'op-conexao__item ok' }, h('i', { 'data-ico': 'monitor' }),
        h('span', {}, h('b', {}, pc?.nome || 'Computador da projeção'), h('small', {}, pc ? `${pc.ip}:${pc.porta}` : '')))),
    h('div', { class: 'op-conexao__grupo' },
      h('span', { class: 'op-conexao__rotulo' }, 'Tela de projeção'),
      h('div', { class: `op-conexao__item ${cam?.conectada ? 'ok' : 'off'}` }, h('i', { 'data-ico': 'projetar' }),
        h('span', {}, h('b', {}, cam?.conectada ? (cam.tela?.rotulo || 'Camada de projeção') : 'Não conectada'),
          h('small', {}, cam?.conectada && cam.tela ? `${cam.tela.largura}×${cam.tela.altura}${cam.modo === 'navegador' ? ' · navegador' : ''}` : 'Abra pelo botão Reabrir tela')))),
    h('div', { class: 'op-conexao__grupo' },
      h('span', { class: 'op-conexao__rotulo' }, `Celulares da recepção (${n})`),
      n ? r.celulares.map((c) => h('div', { class: 'op-conexao__item ok' }, h('i', { 'data-ico': 'celular' }),
        h('span', {}, h('b', {}, c.nome), h('small', {}, `${c.ip} · ligado há ${tempo(c.conectadoHa)}`))))
        : h('div', { class: 'op-conexao__item off' }, h('i', { 'data-ico': 'celular' }),
          h('span', {}, h('b', {}, 'Nenhum celular ligado'), h('small', {}, 'Abra o link/QR Code do painel no celular')))),
  );
  aplicarIcones(pop);
}

function renderizar() {
  const caixa = $('recepcao-situacao');
  if (!caixa) return;
  const r = E.recepcao;
  caixa.hidden = !r;
  if (!r) return;
  const estado = r.estado in TEXTOS ? r.estado : 'desconectada';
  caixa.dataset.estado = estado;
  $('recepcao-texto').textContent = TEXTOS[estado];
  const det = estado === 'servindo'
    ? `${plural(r.aparelhos, 'celular', 'celulares')} · ${plural(r.total, 'nome', 'nomes')}`
    : (r.lista ? plural(r.total, 'nome', 'nomes') : '');
  $('recepcao-det').textContent = det;
  const hora = r.finalizadaEm ? new Date(r.finalizadaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  caixa.title = {
    finalizada: `A equipe da recepção terminou (${hora}). Lista: ${rotuloLista(r.lista)}.`,
    servindo: `Celular(es) com a recepção aberta, cadastrando visitantes. Lista: ${rotuloLista(r.lista)}.`,
    desconectada: 'Recepção inativa: nenhum celular com a recepção aberta agora.',
  }[estado];
  document.body.dataset.recepcao = estado;
  renderizarProntidao(r, estado);
  renderizarConexao();
  if (estadoAnterior && estadoAnterior !== estado && estado === 'finalizada') {
    toast(`✓ Recepção finalizada: ${plural(r.total, 'nome pronto', 'nomes prontos')} para pegar`);
  }
  estadoAnterior = estado;

  // O Studio só mostra se a recepção finalizou; quem marca é a equipe, no celular.
}

export function iniciarSituacaoRecepcao() {
  $('rec-pegar')?.addEventListener('click', () => $('btn-importar-recepcao').click());
  $('status').addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = $('pop-conexao');
    pop.hidden = !pop.hidden;
    $('pop-zoom').hidden = true;
    renderizarConexao();
  });
  document.addEventListener('click', (e) => {
    const pop = $('pop-conexao');
    if (!pop.hidden && !pop.contains(e.target)) pop.hidden = true;
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('pop-conexao').hidden = true; });
  ao('recepcao', renderizar);
  ao('conexao', renderizarConexao);
  ao('camada', renderizarConexao);
  ao('projeto', () => { if (E.recepcao) renderizarProntidao(E.recepcao, E.recepcao.estado in TEXTOS ? E.recepcao.estado : 'desconectada'); });
  // Sem eventos (ex.: o servidor antigo), consulta de tempos em tempos
  setInterval(async () => {
    if (document.hidden) return;
    try { E.recepcao = await api('/api/recepcao/situacao'); renderizar(); } catch { /* sem conexão */ }
  }, 30000);
}
