// =====================================================================
//  projection.js — aba PROJEÇÃO: nomes da lista do culto/evento em tempo real.
//
//  Automático: mostra a lista que recebeu cadastro mais recentemente hoje
//  (assim acompanha a recepção, inclusive em eventos); se ainda não houver
//  cadastro hoje, usa o culto do dia pelo horário deste computador.
// =====================================================================

import { hojeISO, listaAutomatica, rotuloLista } from './culto.js';
import { infoSistema, listarListas, listarNomesProjecao, zerarLista } from './database.js';
import { escutarTabela } from './realtime.js';
import { criarSeletor } from './seletor-lista.js';
import { confirmar, copiarTexto, debounce, mensagemErro, plural, toast } from './utils.js';

const $ = (id) => document.getElementById(id);

let nomes = [];          // [{ id, nome, criado_em, expira_em }]
let listas = [];         // listas com cadastros (mais recente primeiro)
let idsVistos = new Set();
let primeiraCarga = true;
let seletor = null;
let pedidoAtual = 0;
let grupoEscolhido = 'todos'; // 'todos' | 'atual' | data/hora do fim de uma recepção finalizada

/** Separa a recepção atual das recepções já finalizadas (zeradas para a próxima). */
function grupos() {
  const atuais = nomes.filter((n) => !n.finalizadoEm);
  const fechados = {};
  nomes.filter((n) => n.finalizadoEm).forEach((n) => { (fechados[n.finalizadoEm] = fechados[n.finalizadoEm] || []).push(n); });
  const antigos = Object.keys(fechados).sort().reverse().map((quando) => ({ quando, nomes: fechados[quando] }));
  return { atuais, antigos };
}

/** O que está escolhido em "Qual recepção mostrar". */
function gruposVisiveis() {
  const g = grupos();
  if (grupoEscolhido === 'atual') return { atuais: g.atuais, antigos: [] };
  if (grupoEscolhido !== 'todos') return { atuais: [], antigos: g.antigos.filter((x) => x.quando === grupoEscolhido) };
  return g;
}

function montarEscolhaGrupo() {
  const { atuais, antigos } = grupos();
  const campo = $('p-campo-grupo');
  campo.hidden = antigos.length === 0;
  if (campo.hidden) { grupoEscolhido = 'todos'; return; }
  const opcoes = [['todos', `Todas (${plural(nomes.length, 'nome', 'nomes')})`]];
  if (atuais.length) opcoes.push(['atual', `Recepção atual · ${plural(atuais.length, 'nome', 'nomes')}`]);
  antigos.forEach((g) => opcoes.push([g.quando, `✓ Finalizada às ${hora(g.quando)} · ${plural(g.nomes.length, 'nome', 'nomes')}`]));
  if (!opcoes.some(([v]) => v === grupoEscolhido)) grupoEscolhido = 'todos';
  const sel = $('p-grupo');
  sel.replaceChildren(...opcoes.map(([v, t]) => new Option(t, v, false, v === grupoEscolhido)));
  sel.value = grupoEscolhido;
}

function hora(iso) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** Copia a recepção atual; se ela ainda estiver vazia, a última finalizada. */
function textoParaCopiar() {
  const { atuais, antigos } = gruposVisiveis();
  const lista = atuais.length ? atuais : (antigos[0]?.nomes || []);
  return lista.map((n) => n.nome).join('\n');
}

function renderizar() {
  const agora = Date.now();
  nomes = nomes.filter((n) => new Date(n.expira_em).getTime() > agora);

  const caixa = $('lista-projecao');
  const frag = document.createDocumentFragment();
  montarEscolhaGrupo();
  const { atuais, antigos } = gruposVisiveis();
  const linha = (n) => {
    const el = document.createElement('div');
    el.textContent = n.nome;
    if (!primeiraCarga && !idsVistos.has(n.id)) el.className = 'novo';
    return el;
  };
  if (antigos.length && (atuais.length || grupoEscolhido === 'atual')) {
    const cab = document.createElement('p');
    cab.className = 'nomes__grupo nomes__grupo--atual';
    cab.textContent = `Recepção atual · ${plural(atuais.length, 'nome', 'nomes')}`;
    frag.append(cab);
  }
  atuais.forEach((n) => frag.append(linha(n)));
  antigos.forEach((g) => {
    const cab = document.createElement('p');
    cab.className = 'nomes__grupo nomes__grupo--fim';
    cab.textContent = `✓ Recepção finalizada às ${hora(g.quando)} · ${plural(g.nomes.length, 'nome', 'nomes')}`;
    frag.append(cab);
    const bloco = document.createElement('div');
    bloco.className = 'nomes__finalizados';
    g.nomes.forEach((n) => bloco.append(linha(n)));
    frag.append(bloco);
  });
  caixa.replaceChildren(frag);

  idsVistos = new Set(nomes.map((n) => n.id));
  primeiraCarga = false;

  const lista = seletor?.lista();
  const total = lista ? listas.find((l) => l.tipo === lista.tipo && l.culto === lista.culto && l.data === lista.data)?.total || 0 : 0;
  $('vazio-projecao').hidden = nomes.length > 0;
  $('vazio-projecao').textContent = lista ? 'Aguardando cadastros da recepção…' : 'Escolha a lista (culto ou evento) acima.';
  const vis = gruposVisiveis();
  const qtd = vis.atuais.length + vis.antigos.reduce((t, g) => t + g.nomes.length, 0);
  $('contador-projecao').textContent = qtd ? plural(qtd, 'nome', 'nomes') : '';
  $('copiar').disabled = nomes.length === 0;
  $('p-zerar-fin').hidden = !grupos().antigos.length;
  // Zerar: só no computador da projeção (os anônimos também contam)
  $('p-zerar').hidden = !infoSistema().esteComputador || total === 0;
}

/** Automático da projeção: acompanha a lista com o cadastro mais recente de hoje. */
function listaAutoProjecao() {
  const hoje = hojeISO();
  const recente = listas.find((l) => l.data === hoje);
  if (recente) return { tipo: recente.tipo, culto: recente.culto, data: recente.data };
  return listaAutomatica(infoSistema().cultos);
}

async function recarregar() {
  const pedido = ++pedidoAtual;
  try {
    listas = await listarListas();
    seletor.atualizarEventos(listas.filter((l) => l.tipo === 'evento').map((l) => l.culto));
    seletor.reaplicarAuto(); // pode trocar a lista (e chamar recarregarNomes)
    await recarregarNomes(pedido);
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
}
const recarregarEmBreve = debounce(recarregar, 200);

async function recarregarNomes(pedido = ++pedidoAtual) {
  const lista = seletor.lista();
  try {
    const dados = lista ? await listarNomesProjecao(lista) : [];
    if (pedido !== pedidoAtual) return;
    nomes = dados;
    renderizar();
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
}

let timerCopiado;
async function copiarTodos() {
  const texto = textoParaCopiar();
  if (!texto) {
    toast('Ainda não há nomes para copiar', 'erro');
    return;
  }
  const ok = await copiarTexto(texto);
  const botao = $('copiar');
  if (ok) {
    botao.classList.add('copiado');
    $('copiar-texto').textContent = `${plural(nomes.length, 'nome copiado', 'nomes copiados')}!`;
    toast('✓ Nomes copiados para a área de transferência');
    clearTimeout(timerCopiado);
    timerCopiado = setTimeout(() => {
      botao.classList.remove('copiado');
      $('copiar-texto').textContent = 'Copiar todos os nomes';
    }, 2200);
  } else {
    toast('Não foi possível copiar. Selecione os nomes e copie manualmente.', 'erro');
  }
}

async function pedirZerar() {
  const lista = seletor.lista();
  if (!lista) return;
  const total = listas.find((l) => l.tipo === lista.tipo && l.culto === lista.culto && l.data === lista.data)?.total || 0;
  const sim = await confirmar({
    titulo: 'Zerar esta lista?',
    texto: `Os ${total} cadastro(s) de "${rotuloLista(lista)}" serão apagados da projeção e da recepção. As outras listas continuam. Não dá para desfazer.`,
    botao: 'Zerar lista',
  });
  if (!sim) return;
  try {
    const r = await zerarLista(lista, 'tudo');
    toast(`✓ Lista zerada (${r.apagados} cadastro(s) apagado(s))`);
    recarregar();
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
}

async function pedirZerarFinalizados() {
  const lista = seletor.lista();
  const { antigos } = grupos();
  if (!lista || !antigos.length) return;
  const n = antigos.reduce((t, g) => t + g.nomes.length, 0);
  const sim = await confirmar({
    titulo: 'Apagar os nomes das recepções finalizadas?',
    texto: `${plural(n, 'nome', 'nomes')} de recepções já finalizadas em "${rotuloLista(lista)}" serão apagados. A recepção atual continua. Não dá para desfazer.`,
    botao: 'Apagar finalizados',
  });
  if (!sim) return;
  try {
    const r = await zerarLista(lista, 'finalizados');
    toast(`✓ ${plural(r.apagados, 'cadastro apagado', 'cadastros apagados')}`);
    recarregar();
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
}

export function iniciarProjecao() {
  $('copiar').addEventListener('click', copiarTodos);
  $('p-zerar-fin').addEventListener('click', pedirZerarFinalizados);
  $('p-grupo').addEventListener('change', (e) => { grupoEscolhido = e.target.value; renderizar(); });
  $('p-zerar').addEventListener('click', pedirZerar);
  seletor = criarSeletor({
    prefixo: 'p',
    resolverAuto: listaAutoProjecao,
    aoMudar: () => {
      primeiraCarga = true;
      recarregarNomes();
    },
  });
  seletor.atualizarCultos(infoSistema().cultos);
  // Só cadastros e situação da recepção mudam esta aba (o chat não)
  escutarTabela('projecao', (tipo) => { if (['mudou', 'conectado', 'config', 'recepcao'].includes(tipo)) recarregarEmBreve(); });
  recarregar();
  setInterval(recarregar, 60_000); // retira quem passou do prazo mesmo sem outros eventos
}

/** Os cultos mudaram nos Ajustes. */
export function atualizarCultosProjecao() {
  seletor?.atualizarCultos(infoSistema().cultos);
}

export function recarregarProjecao() {
  recarregarEmBreve();
}

// Exportado para testes
export { textoParaCopiar };
