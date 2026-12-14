// =====================================================================
//  database.js — conversa com o servidor local (servidor.py).
//  É o único arquivo que acessa os dados.
// =====================================================================

import { consultaLista } from './culto.js';

export class ErroConfiguracao extends Error {}

const CHAVE_TOKEN = 'mbv-token';
const CHAVE_TOKEN_ADM = 'mbv-token-adm';
let senhaObrigatoria = true;
let info = { titulo: 'Boas-Vindas', cultos: [], idadeCrianca: 18, diasExpirar: 7, adminConfigurado: false, esteComputador: false };
let tokenAdm = lerToken(CHAVE_TOKEN_ADM);
let token = lerToken();
const ouvintesSessao = new Set();

function lerToken(chave = CHAVE_TOKEN) {
  try { return localStorage.getItem(chave) || ''; } catch { return ''; }
}
function guardar(chave, valor) {
  try {
    if (valor) localStorage.setItem(chave, valor);
    else localStorage.removeItem(chave);
  } catch { /* navegador sem armazenamento: fica só nesta aba */ }
}
function gravarToken(valor) {
  token = valor || '';
  guardar(CHAVE_TOKEN, token);
}

class ErroApi extends Error {
  constructor(mensagem, status) {
    super(mensagem);
    this.status = status;
  }
}

async function api(caminho, { metodo = 'GET', corpo, adm = false } = {}) {
  const credencial = adm ? tokenAdm : token;
  let resposta;
  try {
    resposta = await fetch(caminho, {
      method: metodo,
      headers: {
        ...(corpo ? { 'Content-Type': 'application/json' } : {}),
        ...(credencial ? { Authorization: `Bearer ${credencial}` } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ErroApi('Failed to fetch', 0);
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const erro = new ErroApi(dados.erro || `Erro ${resposta.status}`, resposta.status);
    if (resposta.status === 401 && !adm && caminho !== '/api/login') {
      gravarToken('');
      avisarSessao();
    }
    if (resposta.status === 403 && adm) {
      if (tokenAdm === credencial) {
        tokenAdm = '';
        guardar(CHAVE_TOKEN_ADM, '');
        erro.sessaoAdmExpirada = true;
      } else {
        erro.obsoleto = true; // resposta de uma sessão antiga; já existe outra
      }
    }
    throw erro;
  }
  return dados;
}

/** Confere se a página foi aberta pelo servidor (e não com dois cliques no arquivo). */
export async function iniciarBanco() {
  if (location.protocol === 'file:') {
    throw new ErroConfiguracao(
      'Abra o sistema pelo endereço mostrado na janela do servidor (ex.: <code>http://localhost:8080</code>), e não com dois cliques no arquivo. Para ligar, dê dois cliques em <code>INICIAR.bat</code>.'
    );
  }
  try {
    await atualizarInfo();
  } catch {
    throw new ErroConfiguracao(
      'O servidor não respondeu. Confira se a janela preta do sistema está aberta no computador da projeção e se este aparelho está no mesmo Wi-Fi.'
    );
  }
}

/** Lê título, idade de criança etc. (muda quando o administrador salva os ajustes). */
export async function atualizarInfo() {
  const status = await api('/api/status');
  senhaObrigatoria = Boolean(status.senhaObrigatoria);
  info = status;
  return info;
}

export function infoSistema() {
  return info;
}

// ----------------------------- Sessão da recepção -----------------------------

function sessao() {
  return token || !senhaObrigatoria ? { ativa: true } : null;
}

function avisarSessao() {
  ouvintesSessao.forEach((fn) => fn(sessao()));
}

export function precisaSenha() {
  return senhaObrigatoria;
}

export async function entrar(senha) {
  const { token: novo } = await api('/api/login', { metodo: 'POST', corpo: { senha } });
  gravarToken(novo);
  avisarSessao();
}

export async function sair() {
  if (token) await api('/api/logout', { metodo: 'POST', corpo: {} }).catch(() => {});
  gravarToken('');
  avisarSessao();
}

/** Confere no servidor se este celular ainda está autorizado (ex.: senha trocada). */
export async function verificarSessao() {
  if (!senhaObrigatoria) return avisarSessao();
  if (!token) return avisarSessao();
  const { valida } = await api('/api/sessao').catch(() => ({ valida: true }));
  if (!valida) gravarToken('');
  avisarSessao();
}

/** Chama callback(sessão ou null) agora e sempre que a sessão mudar. */
export function aoMudarSessao(callback) {
  ouvintesSessao.add(callback);
  (async () => {
    if (senhaObrigatoria && token) {
      const { valida } = await api('/api/sessao').catch(() => ({ valida: true }));
      if (!valida) gravarToken('');
    }
    callback(sessao());
  })();
}

// ----------------------------- Visitantes (recepção) -----------------------------

export function listarVisitantes(lista) {
  return api(`/api/visitantes?${consultaLista(lista)}`);
}

export function cadastrarVisitante(lista, { anonimo = false, nome_completo, idade, classificacao, telefone }) {
  return api('/api/visitantes', {
    metodo: 'POST',
    corpo: {
      tipo: lista.tipo, culto: lista.culto, data: lista.data,
      anonimo, nome_completo, idade, classificacao, telefone: telefone || null,
    },
  });
}

export function excluirVisitante(id) {
  return api(`/api/visitantes/${encodeURIComponent(id)}`, { metodo: 'DELETE' });
}

/** Apaga todos os cadastros de uma lista (culto/evento + data). */
/** modo: 'tudo' (lista inteira), 'atual' (só a recepção atual) ou 'finalizados' (só as já finalizadas) */
export function zerarLista(lista, modo = 'tudo') {
  return api('/api/zerar', { metodo: 'POST', corpo: { tipo: lista.tipo, culto: lista.culto, data: lista.data, modo } });
}

/** Depois de finalizar: limpa o celular para a próxima recepção (os nomes continuam na Projeção). */
export function novaRecepcao(lista) {
  return api('/api/recepcao/nova', { metodo: 'POST', corpo: { tipo: lista.tipo, culto: lista.culto, data: lista.data } });
}

// ----------------------------- Listas e nomes (projeção) -----------------------------

/** Listas com cadastros (mais recente primeiro): [{ tipo, culto, data, total, comNome, ultimo }] */
// Chat Studio ↔ Recepção
export const lerChat = (depois = 0) => api(`/api/chat?depois=${depois}`);
export const enviarChat = (m) => api('/api/chat', { metodo: 'POST', corpo: m });
export const admApagarChat = (dados) => api('/api/admin/chat/apagar', { metodo: 'POST', corpo: dados, adm: true });

// Situação da recepção: o celular avisa que está com a recepção aberta; a equipe finaliza.
export const avisarPresenca = (aparelho, lista, nome) => api('/api/recepcao/presenca', { metodo: 'POST', corpo: { aparelho, lista, nome } });
export const situacaoRecepcao = () => api('/api/recepcao/situacao');
export const finalizarRecepcao = (lista, finalizada = true) => api('/api/recepcao/finalizar', { metodo: 'POST', corpo: { lista, finalizada } });

export function listarListas() {
  return api('/api/listas');
}

export function listarNomesProjecao(lista) {
  return api(`/api/nomes?${consultaLista(lista)}`);
}

// ----------------------------- Administrador (aba Ajustes) -----------------------------

export function admLogado() {
  return Boolean(tokenAdm);
}

function guardarAdm(novo) {
  tokenAdm = novo || '';
  guardar(CHAVE_TOKEN_ADM, tokenAdm);
}

export async function admCriar(senha) {
  const { token: novo } = await api('/api/admin/criar', { metodo: 'POST', corpo: { senha } });
  guardarAdm(novo);
}

export async function admEntrar(senha) {
  const { token: novo } = await api('/api/admin/login', { metodo: 'POST', corpo: { senha } });
  guardarAdm(novo);
}

export async function admSair() {
  await api('/api/admin/logout', { metodo: 'POST', corpo: {}, adm: true }).catch(() => {});
  guardarAdm('');
}

export const admLerConfig = () => api('/api/admin/config', { adm: true });
export const admSalvarConfig = (dados) => api('/api/admin/config', { metodo: 'POST', corpo: dados, adm: true });
export const admSenhaRecepcao = (nova, desconectar) =>
  api('/api/admin/senha-recepcao', { metodo: 'POST', corpo: { nova, desconectar }, adm: true });
export async function admSenhaAdmin(atual, nova) {
  const { token: novo } = await api('/api/admin/senha-admin', { metodo: 'POST', corpo: { atual, nova }, adm: true });
  guardarAdm(novo);
}
export const admSalvarCultos = (cultos) => api('/api/admin/cultos', { metodo: 'POST', corpo: { cultos }, adm: true });
export const admDesconectar = () => api('/api/admin/desconectar', { metodo: 'POST', corpo: {}, adm: true });
export const admApagarTudo = (confirmacao) =>
  api('/api/admin/apagar-tudo', { metodo: 'POST', corpo: { confirmacao }, adm: true });

/** Baixa a planilha (CSV) com os cadastros atuais. */
export async function admExportar() {
  const resposta = await fetch('/api/admin/exportar', { headers: { Authorization: `Bearer ${tokenAdm}` }, cache: 'no-store' });
  if (!resposta.ok) {
    const dados = await resposta.json().catch(() => ({}));
    if (resposta.status === 403) guardarAdm('');
    const e = new Error(dados.erro || 'Não foi possível exportar.');
    e.sessaoAdmExpirada = resposta.status === 403;
    throw e;
  }
  const nome = (resposta.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'visitantes.csv';
  const url = URL.createObjectURL(await resposta.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
