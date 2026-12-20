// =====================================================================
//  api.js — fala com a NUVEM (cadastrar-recepcao.pages.dev) ou com o PC (rede da igreja).
//  Os dois lados têm a mesma "cara" para o app. Sem internet/sem PC, os cadastros
//  ficam numa fila neste celular e são enviados sozinhos quando a conexão voltar.
// =====================================================================

/** Aberto pelo PC (http://IP:porta/recepcao/) = rede local; senão = nuvem. */
export const LOCAL = location.pathname.startsWith('/recepcao/');

const ler = (k, p = '') => { try { return localStorage.getItem(k) ?? p; } catch { return p; } };
const gravar = (k, v) => { try { if (v === null || v === undefined || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

const CHAVE_TOKEN = LOCAL ? 'mbv-token' : 'rec-token-nuvem';
let token = ler(CHAVE_TOKEN);
export const temToken = () => Boolean(token);

export class ErroApi extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

let aoSair = () => {};
export function quandoSessaoExpirar(fn) { aoSair = fn; }

const CHAVE_ADMIN = 'rec-admin-nuvem';
let tokenAdmin = (() => { try { return sessionStorage.getItem(CHAVE_ADMIN) || ''; } catch { return ''; } })();
function gravarAdmin(t) {
  tokenAdmin = t || '';
  try { if (tokenAdmin) sessionStorage.setItem(CHAVE_ADMIN, tokenAdmin); else sessionStorage.removeItem(CHAVE_ADMIN); } catch { /* sem armazenamento */ }
}
export const temAdmin = () => Boolean(tokenAdmin);

async function pedir(caminho, { metodo = 'GET', corpo } = {}) {
  let r;
  try {
    r = await fetch(caminho, {
      method: metodo,
      headers: {
        ...(corpo ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(tokenAdmin && caminho.startsWith('/api/admin/') ? { 'X-Admin': tokenAdmin } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ErroApi('Sem conexão.', 0);
  }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && dados.admin) gravarAdmin(''); // só a sessão de administrador acabou
    else if (r.status === 401 && !caminho.endsWith('/login')) { token = ''; gravar(CHAVE_TOKEN, ''); aoSair(); }
    throw new ErroApi(dados.erro || `Erro ${r.status}`, r.status);
  }
  return dados;
}

const q = (l) => new URLSearchParams({ tipo: l.tipo, culto: l.culto, data: l.data }).toString();
const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : Date.now(); };

// ----------------------------- estado e login -----------------------------

export async function estado() {
  if (!LOCAL) return pedir('/api/estado');
  const s = await pedir('/api/status');
  let sessao = false;
  if (token) sessao = (await pedir('/api/sessao').catch(() => ({ valida: false }))).valida;
  return {
    titulo: s.titulo, cultos: s.cultos || [], idadeCrianca: s.idadeCrianca || 18, pcOnline: true,
    senhaDefinida: s.senhaObrigatoria, sessao: sessao || (!s.senhaObrigatoria && Boolean(token)), pc: s.computador,
  };
}

async function pbkdf2(senha, salHex, iteracoes) {
  const sal = new Uint8Array(salHex.match(/../g).map((h) => parseInt(h, 16)));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, base, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** O que o navegador conta do aparelho (tipo e modelo; o NOME da pessoa ele não conta: ela digita). */
export async function infoAparelho() {
  const i = { tela: `${screen.width}x${screen.height}`, idioma: navigator.language || '' };
  try {
    const d = navigator.userAgentData;
    if (d?.getHighEntropyValues) {
      const v = await d.getHighEntropyValues(['model', 'platformVersion']);
      i.modelo = String(v.model || '').slice(0, 40);
    }
  } catch { /* navegador sem esse recurso (iPhone) */ }
  return i;
}

/** Nuvem: o celular calcula o PBKDF2 (igual ao PC) e manda só o resultado; a senha não sai do aparelho. */
export async function entrar(senha, info, aparelho, nome) {
  let r;
  if (LOCAL) r = await pedir('/api/login', { metodo: 'POST', corpo: { senha, nome } });
  else {
    if (!info.sal) throw new ErroApi(info.pcConfigurado ? 'A senha da recepção ainda não foi criada no PC.' : 'Abra o programa no PC da projeção uma vez para ligar a nuvem.', 409);
    if (!crypto?.subtle) throw new ErroApi('Este navegador é antigo demais. Atualize o Chrome/Safari.', 0);
    r = await pedir('/api/login', { metodo: 'POST', corpo: { h: await pbkdf2(senha, info.sal, info.iteracoes || 200000), aparelho, nome, info: await infoAparelho() } });
  }
  token = r.token;
  gravar(CHAVE_TOKEN, token);
}

/** Já tinha a sessão guardada: registra quem está usando o celular agora (nuvem). */
export async function identificar(nome) {
  if (LOCAL) return { ok: true };
  return pedir('/api/identificar', { metodo: 'POST', corpo: { nome, info: await infoAparelho() } });
}

/** Ao vivo (nuvem): a nuvem avisa quando algo muda; o app busca só o que mudou. Reconecta sozinho. */
export function ouvir(aoEvento, aoMudarLigacao) {
  if (LOCAL || !window.ReadableStream || !window.TextDecoder) return () => {};
  let parar = false;
  let controle = null;
  (async () => {
    let espera = 1000;
    while (!parar) {
      if (!token || document.hidden) { aoMudarLigacao?.(false); await new Promise((r) => setTimeout(r, 1000)); continue; }
      controle = new AbortController();
      try {
        const r = await fetch('/api/eventos', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controle.signal });
        if (r.status === 401) { aoMudarLigacao?.(false); token = ''; gravar(CHAVE_TOKEN, ''); aoSair(); continue; } // volta a ouvir quando entrar de novo
        if (!r.ok || !r.body) throw new Error(String(r.status));
        aoMudarLigacao?.(true);
        espera = 1000;
        const leitor = r.body.getReader();
        const dec = new TextDecoder();
        let resto = '';
        for (;;) {
          const { value, done } = await leitor.read();
          if (done) break;
          resto += dec.decode(value, { stream: true });
          let i;
          while ((i = resto.indexOf('\n\n')) >= 0) {
            const bloco = resto.slice(0, i);
            resto = resto.slice(i + 2);
            const dados = bloco.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('');
            if (dados) {
              let ev = null;
              try { ev = JSON.parse(dados); } catch { /* evento estranho: ignora */ }
              if (ev?.sair) { token = ''; gravar(CHAVE_TOKEN, ''); controle.abort(); aoSair(); break; }
              if (ev) aoEvento(ev);
            }
          }
          if (document.hidden) { controle.abort(); break; }
        }
      } catch {
        aoMudarLigacao?.(false);
        espera = Math.min(espera * 2, 15000);
      }
      await new Promise((r) => setTimeout(r, parar ? 0 : (document.hidden ? 1000 : 300 + (espera > 1000 ? espera : 0))));
    }
  })();
  return () => { parar = true; controle?.abort(); };
}

// ----------------------------- ajustes pelo celular (administrador, só pela nuvem) -----------------------------

function hex(bytes) { return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''); }

export const adminEstado = () => pedir('/api/admin/estado');

export async function adminEntrar(senha, aparelho) {
  const e = await adminEstado();
  if (!e.possivel) throw new ErroApi('Crie a senha de administrador no PC da projeção primeiro.', 409);
  const r = await pedir('/api/admin/login', { metodo: 'POST', corpo: { h: await pbkdf2(senha, e.sal, e.iteracoes || 200000), aparelho } });
  gravarAdmin(r.token);
}

export async function adminSair() {
  await pedir('/api/admin/sair', { metodo: 'POST', corpo: {} }).catch(() => {});
  gravarAdmin('');
}

export const adminAjustes = () => pedir('/api/admin/ajustes');
export const adminAparelhos = () => pedir('/api/admin/aparelhos');
export const adminDesconectar = (aparelho) => pedir('/api/admin/desconectar', { metodo: 'POST', corpo: { aparelho } });
export const adminAjustar = (tipo, dados) => pedir('/api/admin/ajustes', { metodo: 'POST', corpo: { tipo, dados } });

/** Senha nova: o celular cria um sal novo e calcula o PBKDF2 (igual ao PC). A senha não sai do aparelho. */
export async function adminTrocarSenha(tipo, senha) {
  if (!crypto?.subtle) throw new ErroApi('Este navegador é antigo demais. Atualize o Chrome/Safari.', 0);
  const sal = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await pbkdf2(senha, sal, 200000);
  return adminAjustar(tipo === 'admin' ? 'senha_admin' : 'senha_recepcao', { sal, hash });
}

export async function sair() {
  await pedir(LOCAL ? '/api/logout' : '/api/sair', { metodo: 'POST', corpo: {} }).catch(() => {});
  token = '';
  gravar(CHAVE_TOKEN, '');
  gravarAdmin('');
}

// ----------------------------- lista -----------------------------

/** Listas que têm visitantes (nuvem: hoje/ontem; rede da igreja: todas as do PC). */
export const resumoListas = () => pedir('/api/listas');

export async function listar(lista) {
  if (!LOCAL) return pedir(`/api/visitantes?${q(lista)}`);
  const [itens, sit] = await Promise.all([
    pedir(`/api/visitantes?${q(lista)}`),
    pedir('/api/recepcao/situacao').catch(() => null),
  ]);
  const mesma = sit?.lista && sit.lista.tipo === lista.tipo && sit.lista.culto === lista.culto && sit.lista.data === lista.data;
  return {
    pcOnline: true,
    finalizadaEm: mesma ? sit.finalizadaEm : null,
    itens: itens.map((v) => ({ ...v, criado: ms(v.criado_em), onde: 'pc' })),
  };
}

const corpoCadastro = (lista, v) => ({ id: v.id, tipo: lista.tipo, culto: lista.culto, data: lista.data,
  nome_completo: v.nome_completo, idade: v.idade, classificacao: v.classificacao, telefone: v.telefone, anonimo: v.anonimo });

async function enviarCadastro(lista, v) {
  const r = await pedir('/api/visitantes', { metodo: 'POST', corpo: corpoCadastro(lista, v) });
  return { ...v, onde: LOCAL ? 'pc' : (r.onde || 'nuvem') };
}

export const apagar = (id) => pedir(`/api/visitantes/${encodeURIComponent(id)}`, { metodo: 'DELETE' });

export const finalizar = (lista, finalizada = true) => (LOCAL
  ? pedir('/api/recepcao/finalizar', { metodo: 'POST', corpo: { lista, finalizada } })
  : pedir('/api/finalizar', { metodo: 'POST', corpo: { lista, finalizada } }));

export const listaNova = (lista) => (LOCAL
  ? pedir('/api/recepcao/nova', { metodo: 'POST', corpo: lista })
  : pedir('/api/nova', { metodo: 'POST', corpo: { lista } }));

export const presenca = (aparelho, nome, lista) => (LOCAL
  ? pedir('/api/recepcao/presenca', { metodo: 'POST', corpo: { aparelho, nome, lista } })
  : pedir('/api/presenca', { metodo: 'POST', corpo: { aparelho, nome, lista } }));

// ----------------------------- chat -----------------------------

export const lerChat = (depois = 0) => pedir(`/api/chat?depois=${depois}`);
export const enviarChat = (aparelho, autor, texto) => pedir('/api/chat', { metodo: 'POST', corpo: { origem: 'recepcao', aparelho, autor, texto } });

// ----------------------------- fila (sem internet / sem PC) -----------------------------

const CHAVE_FILA = LOCAL ? 'rec-fila-local' : 'rec-fila-nuvem';

export function fila() {
  try { return JSON.parse(ler(CHAVE_FILA, '[]')) || []; } catch { return []; }
}
function gravarFila(itens) { gravar(CHAVE_FILA, itens.length ? JSON.stringify(itens) : ''); }

export function novoId() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Cadastra; sem conexão, guarda na fila e devolve { onde: 'fila' }. Erros de validação sobem. */
export async function cadastrar(lista, v) {
  try {
    return await enviarCadastro(lista, v);
  } catch (e) {
    if (e.status !== 0 && e.status < 500) throw e;
    gravarFila([...fila(), { lista, v: { ...v, criado: Date.now() } }]);
    return { ...v, criado: Date.now(), onde: 'fila' };
  }
}

export function tirarDaFila(id) { gravarFila(fila().filter((f) => f.v.id !== id)); }

let enviandoFila = false;
/** Tenta mandar o que está na fila. Devolve quantos foram. */
export async function esvaziarFila() {
  if (enviandoFila || !token) return 0;
  enviandoFila = true;
  let enviados = 0;
  try {
    for (const item of fila()) {
      try {
        await enviarCadastro(item.lista, item.v);
      } catch (e) {
        if (e.status === 0 || e.status >= 500 || e.status === 401) break; // ainda sem conexão: tenta depois
        // recusado (ex.: dado inválido): tira da fila para não travar os outros
      }
      tirarDaFila(item.v.id);
      enviados += 1;
    }
  } finally {
    enviandoFila = false;
  }
  return enviados;
}
