// =====================================================================
//  app.js — telas da recepção no celular: entrada, senha, cadastro, visitantes e chat.
//  Todo texto vindo de fora entra com textContent (nada de innerHTML com dados).
// =====================================================================

import * as api from './api.js';

const $ = (id) => document.getElementById(id);
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'texto') e.textContent = v;
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

const ler = (k, p = '') => { try { return localStorage.getItem(k) ?? p; } catch { return p; } };
const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

function hojeISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function rotuloData(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  if (!a) return '';
  const dm = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  return iso === hojeISO() ? `Hoje, ${dm}` : `${DIAS[new Date(a, m - 1, d).getDay()]}, ${dm}`;
}
const minutos = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + (b || 0); };
function cultoAutomatico(cultos, agora = new Date()) {
  const hoje = (cultos || []).filter((c) => Number(c.dia) === agora.getDay());
  if (!hoje.length) return null;
  const m = agora.getHours() * 60 + agora.getMinutes();
  return hoje.reduce((a, b) => (Math.abs(minutos(b.hora) - m) < Math.abs(minutos(a.hora) - m) ? b : a));
}
const mesma = (a, b) => Boolean(a && b) && a.tipo === b.tipo && a.culto === b.culto && a.data === b.data;

// ----------------------------- estado do app -----------------------------

const E = {
  info: null,          // /api/estado
  lista: null,         // {tipo, culto, data}
  itens: [],           // visitantes da lista (PC + nuvem + fila)
  finalizadaEm: null,
  aba: 'cadastro',
  conexao: 'conectando', // ok | sem
  chat: [], chatUltimo: 0,
  crianca: false,
};

let aparelho = ler('rec-aparelho');
if (!/^[A-Za-z0-9_-]{6,40}$/.test(aparelho)) { aparelho = api.novoId().replace(/-/g, '').slice(0, 16); gravar('rec-aparelho', aparelho); }
const nomeAparelho = () => ler('rec-aparelho-nome', '') || 'Celular da recepção';
// Quem está usando o celular agora: pedido a CADA vez que o site abre (fica só nesta aba do navegador)
const identificado = () => { try { return sessionStorage.getItem('rec-identificado') === '1'; } catch { return false; } };
const marcarIdentificado = () => { try { sessionStorage.setItem('rec-identificado', '1'); } catch { /* sem armazenamento */ } };

function mostrarTela(qual) {
  for (const v of ['entrada', 'senha', 'app']) $(`v-${v}`).hidden = v !== qual;
  window.scrollTo(0, 0);
}

// ----------------------------- aviso rápido e confirmação -----------------------------

let timerAviso;
function avisar(texto, { tipo = 'ok', acao, aoClicar, tempo = 3500 } = {}) {
  clearTimeout(timerAviso);
  $('aviso').dataset.tipo = tipo;
  $('aviso-texto').textContent = texto;
  const b = $('aviso-acao');
  b.hidden = !acao;
  b.textContent = acao || '';
  b.onclick = () => { $('aviso').hidden = true; aoClicar?.(); };
  $('aviso').hidden = false;
  timerAviso = setTimeout(() => { $('aviso').hidden = true; }, tempo);
}

function confirmar(titulo, texto, botao = 'Confirmar') {
  return new Promise((ok) => {
    $('f-conf-titulo').textContent = titulo;
    $('f-conf-texto').textContent = texto;
    $('f-conf-sim').textContent = botao;
    $('f-confirmar').hidden = false;
    $('f-conf-sim').focus();
    const fim = (v) => { $('f-confirmar').hidden = true; $('f-conf-sim').onclick = null; $('f-conf-nao').onclick = null; ok(v); };
    $('f-conf-sim').onclick = () => fim(true);
    $('f-conf-nao').onclick = () => fim(false);
  });
}

// ----------------------------- conexão -----------------------------

function pilula(alvo) {
  const fila = api.fila().length;
  let cor = 'verde', texto = 'Online';
  if (E.conexao === 'sem') { cor = 'ambar'; texto = fila ? `Sem conexão · ${fila} na fila` : 'Sem conexão'; }
  else if (api.LOCAL) texto = 'Rede da igreja';
  else if (E.info && !E.info.pcOnline) { cor = 'azul'; texto = 'Online · PC desligado'; }
  if (E.conexao !== 'sem' && fila) texto += ` · ${fila} na fila`;
  alvo.dataset.cor = cor;
  alvo.textContent = texto;
}

function marcarConexao(ok) {
  const antes = E.conexao;
  E.conexao = ok ? 'ok' : 'sem';
  pilula($('a-pilula'));
  if (ok && antes === 'sem') sincronizarFila();
}

async function sincronizarFila() {
  if (!api.fila().length) return;
  const n = await api.esvaziarFila();
  if (n) { avisar(`${n} cadastro(s) da fila enviado(s)`); await carregarLista(); }
  pilula($('a-pilula'));
}

// ----------------------------- entrada (link da internet) -----------------------------

async function carregarInfo() {
  try {
    E.info = await api.estado();
    marcarConexao(true);
  } catch (e) {
    marcarConexao(false);
    if (!E.info) E.info = { titulo: 'Boas-Vindas', cultos: JSON.parse(ler('rec-cultos', '[]') || '[]'), pcOnline: false, sessao: api.temToken() };
  }
  if (E.info.cultos?.length) gravar('rec-cultos', JSON.stringify(E.info.cultos));
  return E.info;
}

function renderizarEntrada() {
  const i = E.info || {};
  pilula($('e-pilula'));
  const aviso = $('e-aviso');
  if (E.conexao === 'sem') {
    aviso.dataset.cor = 'ambar';
    $('e-aviso-titulo').textContent = 'Sem internet agora';
    $('e-aviso-texto').textContent = 'Pode entrar e cadastrar: o celular guarda os nomes e envia quando a internet voltar.';
  } else if (i.pcOnline) {
    aviso.dataset.cor = 'verde';
    $('e-aviso-titulo').textContent = 'Computador da projeção ligado';
    $('e-aviso-texto').textContent = `Visto há ${Math.max(1, i.pcVistoHa || 1)} s · os nomes chegam em segundos.`;
  } else {
    aviso.dataset.cor = 'ambar';
    $('e-aviso-titulo').textContent = i.pcConfigurado === false ? 'Computador da projeção ainda não ligado à nuvem' : 'Computador da projeção desligado';
    $('e-aviso-texto').textContent = 'Pode cadastrar: os nomes ficam guardados na nuvem e entram sozinhos quando ele ligar.';
  }
  const rede = $('e-rede');
  rede.textContent = i.pcOnline ? 'Disponível' : 'Desligado';
  rede.className = `selo ${i.pcOnline ? 'selo--verde' : 'selo--cinza'}`;
}

/** Tela de entrada: "Seu nome" sempre; a senha só quando ainda não tem sessão guardada. */
function pedirEntrada({ soNome = false, erro = '' } = {}) {
  mostrarTela('senha');
  E.soNome = soNome;
  $('s-campo-senha').hidden = soNome;
  $('s-titulo').textContent = soNome ? 'Quem está usando?' : 'Entrar na recepção';
  $('s-sub').textContent = soNome ? 'Escreva o seu nome para continuar (fica registrado no histórico).'
    : 'Diga quem é você e digite a senha (peça ao responsável pela multimídia).';
  $('s-entrar').textContent = soNome ? 'Continuar' : 'Entrar';
  $('s-erro').textContent = erro;
  $('s-nome').value = '';
  const ultimo = ler('rec-aparelho-nome', '');
  $('s-sugestao').hidden = !ultimo;
  $('s-sugestao').textContent = ultimo ? `Sou ${ultimo}` : '';
  $('s-modo').textContent = api.LOCAL ? 'Conectado pela rede da igreja' : 'Online · os nomes vão pela nuvem';
  setTimeout(() => $('s-nome').focus(), 50);
}
$('s-sugestao').addEventListener('click', () => { $('s-nome').value = ler('rec-aparelho-nome', ''); (E.soNome ? $('s-entrar') : $('s-senha')).focus(); });

$('e-entrar').addEventListener('click', () => {
  if (api.temToken() && identificado()) return abrirApp();
  pedirEntrada({ soNome: api.temToken() });
});

$('e-compartilhar').addEventListener('click', async () => {
  const url = `${location.origin}/`;
  const dados = { title: 'Recepção de visitantes', text: 'Link para cadastrar os visitantes:', url };
  try {
    if (navigator.share) { await navigator.share(dados); return; }
  } catch { return; }
  try { await navigator.clipboard.writeText(url); avisar('Link copiado'); } catch { avisar(url, { tempo: 8000 }); }
});

// ----------------------------- senha -----------------------------

$('s-voltar').addEventListener('click', () => (api.LOCAL ? null : (mostrarTela('entrada'), renderizarEntrada())));
$('s-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const nome = $('s-nome').value.replace(/\s+/g, ' ').trim();
  const senha = $('s-senha').value;
  if (nome.length < 2) { $('s-erro').textContent = 'Escreva o seu nome.'; $('s-nome').focus(); return; }
  const semSenha = E.soNome || (api.LOCAL && E.info && !E.info.senhaDefinida);
  if (!semSenha && !senha) { $('s-erro').textContent = 'Digite a senha.'; $('s-senha').focus(); return; }
  $('s-entrar').disabled = true;
  const rotulo = $('s-entrar').textContent;
  $('s-entrar').textContent = 'Conferindo…';
  $('s-erro').textContent = '';
  try {
    if (E.soNome) {
      if (api.LOCAL && !api.temToken()) await api.entrar('', E.info || {}, aparelho, nome); // rede da igreja sem senha
      await api.identificar(nome).catch((e) => { if (e.status !== 0) throw e; }); // sem internet: entra assim mesmo
    } else {
      if (!api.LOCAL) await carregarInfo();
      await api.entrar(senha, E.info || {}, aparelho, nome);
    }
    gravar('rec-aparelho-nome', nome);
    marcarIdentificado();
    $('s-senha').value = '';
    await abrirApp();
  } catch (e) {
    if (E.soNome && e.status === 401) pedirEntrada({ erro: 'A sessão acabou: digite a senha de novo.' });
    else $('s-erro').textContent = e.status === 0 ? 'Sem conexão. Confira a internet e tente de novo.' : e.message;
  } finally {
    $('s-entrar').disabled = false;
    $('s-entrar').textContent = rotulo;
  }
});

let reentrando = null;
api.quandoSessaoExpirar(async () => {
  // Este celular trocou a senha da recepção e o PC acabou de receber: entra de novo sozinho.
  // Vários pedidos podem cair juntos (lista, chat, presença): todos esperam a mesma tentativa.
  if (!reentrando) {
    const nova = typeof valendo === 'function' ? valendo(AJ.novaRec) : null;
    AJ.novaRec = null;
    reentrando = (async () => {
      if (!nova) return false;
      try {
        await carregarInfo();
        await api.entrar(nova, E.info || {}, aparelho, nomeAparelho());
        avisar('A senha nova da recepção já vale no PC · os outros celulares entram com ela');
        return true;
      } catch { return false; }
    })();
    reentrando.finally(() => setTimeout(() => { reentrando = null; }, 2000));
  }
  if (await reentrando) return;
  pedirEntrada();
  $('s-erro').textContent = 'Sessão expirada (a senha pode ter mudado). Entre novamente.';
});

// ----------------------------- lista (culto + data) -----------------------------

function listaGuardada() {
  try {
    const l = JSON.parse(ler('rec-lista', 'null'));
    return l && l.data === hojeISO() ? l : null;
  } catch { return null; }
}

function definirLista(l) {
  E.lista = l;
  if (typeof VER !== 'undefined') { VER.lista = null; VER.itens = []; }
  gravar('rec-lista', JSON.stringify(l));
  E.itens = [];
  E.finalizadaEm = null;
  renderizarLista();
  carregarLista();
  enviarPresenca();
}

function renderizarLista() {
  const l = E.lista;
  $('c-travada').hidden = !l;
  $('c-escolher').hidden = Boolean(l);
  $('c-form').hidden = !l;
  if (l) {
    $('c-lista-nome').textContent = l.tipo === 'evento' ? `Evento: ${l.culto}` : l.culto;
    $('c-lista-det').textContent = `${rotuloData(l.data)} · ${E.finalizadaEm ? 'recepção finalizada' : 'recepção servindo'}`;
    $('v-lista').textContent = `${l.tipo === 'evento' ? 'Evento: ' : ''}${l.culto} · ${rotuloData(l.data)}`;
  }
}

let escolha = null;
function abrirEscolha() {
  const cultos = E.info?.cultos || [];
  const hoje = new Date().getDay();
  const ordem = [...cultos].sort((a, b) => (Number(a.dia) === hoje ? -1 : 0) - (Number(b.dia) === hoje ? -1 : 0));
  escolha = E.lista ? { ...E.lista } : (() => { const c = cultoAutomatico(cultos); return c ? { tipo: 'culto', culto: c.nome, data: hojeISO() } : { tipo: 'culto', culto: '', data: hojeISO() }; })();
  const caixa = $('c-cultos');
  const desenhar = () => {
    caixa.replaceChildren(
      ...ordem.map((c) => el('button', {
        type: 'button', class: 'chip', 'aria-pressed': String(escolha.tipo === 'culto' && escolha.culto === c.nome),
        onclick: () => { escolha = { ...escolha, tipo: 'culto', culto: c.nome }; desenhar(); },
      }, `${c.nome} · ${c.hora}`)),
      el('button', {
        type: 'button', class: 'chip', 'aria-pressed': String(escolha.tipo === 'evento'),
        onclick: () => { escolha = { ...escolha, tipo: 'evento', culto: '' }; desenhar(); setTimeout(() => $('c-evento').focus(), 30); },
      }, 'Evento'),
    );
    $('c-evento-campo').hidden = escolha.tipo !== 'evento';
  };
  $('c-data').value = escolha.data;
  $('c-evento').value = escolha.tipo === 'evento' ? escolha.culto : '';
  $('c-escolher-erro').textContent = '';
  desenhar();
  $('c-travada').hidden = true;
  $('c-escolher').hidden = false;
  $('c-form').hidden = true;
}

$('c-trocar').addEventListener('click', abrirEscolha);
$('c-confirmar').addEventListener('click', () => {
  const l = { ...escolha, data: $('c-data').value || hojeISO() };
  if (l.tipo === 'evento') l.culto = $('c-evento').value.replace(/\s+/g, ' ').trim();
  if (!l.culto) { $('c-escolher-erro').textContent = l.tipo === 'evento' ? 'Escreva o nome do evento.' : 'Escolha o culto.'; return; }
  definirLista(l);
  setTimeout(() => $('c-nome').focus(), 50);
});

// ----------------------------- cadastro -----------------------------

function classificar(crianca) {
  E.crianca = crianca;
  $('c-adulto').setAttribute('aria-pressed', String(!crianca));
  $('c-crianca').setAttribute('aria-pressed', String(crianca));
}
$('c-adulto').addEventListener('click', () => classificar(false));
$('c-crianca').addEventListener('click', () => classificar(true));
$('c-mais').addEventListener('click', () => {
  const abrir = $('c-detalhes').hidden;
  $('c-detalhes').hidden = !abrir;
  $('c-mais').setAttribute('aria-expanded', String(abrir));
  $('c-mais').textContent = abrir ? 'Menos' : '+ Detalhes';
});
$('c-telefone').addEventListener('input', (e) => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 11);
  e.target.value = d.length > 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length > 6 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
      : d.length > 2 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d;
});

$('c-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!E.lista) return abrirEscolha();
  const anonimo = $('c-anonimo').checked;
  const nome = $('c-nome').value.replace(/\s+/g, ' ').trim();
  const idadeTxt = $('c-idade').value.trim();
  const idade = idadeTxt === '' ? null : Number(idadeTxt);
  $('c-erro').textContent = '';
  if (!anonimo && nome.length < 2) { $('c-erro').textContent = 'Escreva o nome do visitante (ou marque Anônimo em + Detalhes).'; $('c-nome').focus(); return; }
  if (idade !== null && !(Number.isInteger(idade) && idade >= 0 && idade <= 130)) { $('c-erro').textContent = 'Idade inválida.'; return; }
  const v = {
    id: api.novoId(), nome_completo: anonimo ? null : nome, idade, anonimo: anonimo ? 1 : 0,
    classificacao: E.crianca ? 'crianca' : (idade !== null ? null : 'adulto'),
    telefone: $('c-telefone').value.trim() || null,
  };
  $('c-cadastrar').disabled = true;
  try {
    const r = await api.cadastrar(E.lista, v);
    E.itens = [{ ...v, criado: Date.now(), onde: r.onde }, ...E.itens.filter((x) => x.id !== v.id)];
    $('c-nome').value = '';
    $('c-idade').value = '';
    $('c-telefone').value = '';
    $('c-anonimo').checked = false;
    $('c-detalhes').hidden = true;
    $('c-mais').setAttribute('aria-expanded', 'false');
    $('c-mais').textContent = '+ Detalhes';
    classificar(false);
    renderizarItens();
    if (r.onde === 'fila') marcarConexao(false);
    avisar(`${anonimo ? 'Visitante anônimo' : nome} cadastrado${r.onde === 'fila' ? ' · na fila' : ''}`, {
      acao: 'Desfazer', tempo: 5000,
      aoClicar: () => apagarItem(v.id, false),
    });
    $('c-nome').focus();
  } catch (e) {
    $('c-erro').textContent = e.message;
  } finally {
    $('c-cadastrar').disabled = false;
  }
});

// ----------------------------- lista de visitantes -----------------------------

// Ver outra lista (só olhar): os cadastros novos continuam indo para a lista atual (E.lista)
const VER = { lista: null, itens: [], outras: [] };
const chaveLista = (l) => (l ? `${l.tipo}|${l.culto}|${l.data}` : '');
const rotuloCurto = (l) => `${l.tipo === 'evento' ? 'Evento: ' : ''}${l.culto} · ${rotuloData(l.data)}`;

async function carregarOutras() {
  if (!api.temToken()) return;
  try {
    const ontem = new Date(Date.now() - 864e5);
    const desde = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, '0')}-${String(ontem.getDate()).padStart(2, '0')}`;
    const todas = (await api.resumoListas()) || [];
    VER.outras = todas.filter((l) => l.total > 0 && l.data >= desde && chaveLista(l) !== chaveLista(E.lista));
  } catch { VER.outras = []; }
  renderizarOutras();
}

function renderizarOutras() {
  const vendo = Boolean(VER.lista);
  $('v-vendo').hidden = !vendo;
  if (vendo) $('v-vendo-texto').textContent = `Vendo ${rotuloCurto(VER.lista)} (só para consultar; os cadastros novos vão para ${E.lista ? rotuloCurto(E.lista) : 'a lista atual'}).`;
  const outras = VER.outras.filter((l) => chaveLista(l) !== chaveLista(VER.lista));
  $('v-outras').hidden = !outras.length;
  $('v-outras-chips').replaceChildren(...outras.map((l) => el('button', {
    type: 'button', class: 'chip', onclick: () => verLista(l),
  }, `${rotuloCurto(l)} (${l.total})`)));
}

async function verLista(l) {
  VER.lista = l && chaveLista(l) !== chaveLista(E.lista) ? { tipo: l.tipo, culto: l.culto, data: l.data } : null;
  VER.itens = [];
  if (VER.lista) {
    try { VER.itens = (await api.listar(VER.lista)).itens || []; } catch (e) { avisar(e.message, { tipo: 'erro' }); VER.lista = null; }
  }
  renderizarItens();
  renderizarOutras();
}
$('v-voltar').addEventListener('click', () => verLista(null));

async function carregarLista() {
  if (VER.lista && api.temToken()) {
    try { VER.itens = (await api.listar(VER.lista)).itens || []; } catch { /* mantém */ }
  }
  carregarOutras();
  if (!E.lista || !api.temToken()) return;
  const pedida = E.lista;
  try {
    const r = await api.listar(pedida);
    if (!mesma(pedida, E.lista)) return;
    if (E.info) E.info.pcOnline = r.pcOnline;
    E.itens = r.itens;
    E.finalizadaEm = r.finalizadaEm;
    marcarConexao(true);
  } catch (e) {
    if (e.status === 0 || e.status >= 500) marcarConexao(false);
  }
  renderizarItens();
}

function itensComFila() {
  const daFila = api.fila().filter((f) => mesma(f.lista, E.lista)).map((f) => ({ ...f.v, onde: 'fila' }));
  const ids = new Set(E.itens.map((v) => v.id));
  return [...daFila.filter((v) => !ids.has(v.id)), ...E.itens].sort((a, b) => (b.criado || 0) - (a.criado || 0));
}

// "Pendente" = ainda não chegou no PC (esperando na nuvem, ou guardado neste celular sem internet)
const ONDE = { pc: '✓ No PC', nuvem: 'Pendente · nuvem', fila: 'Pendente · celular' };
const ONDE_DICA = { pc: 'Já está no PC da projeção', nuvem: 'Na nuvem, esperando o PC ligar', fila: 'Guardado neste celular, esperando a internet' };
function detalhe(v) {
  const p = [];
  if (v.anonimo) p.push('anônimo');
  p.push(v.classificacao === 'crianca' ? 'criança' : 'adulto');
  if (v.idade !== null && v.idade !== undefined) p.push(`${v.idade} anos`);
  if (v.telefone) p.push(v.telefone);
  return p.join(' · ');
}
const nomeDe = (v) => (v.anonimo ? 'Visitante anônimo' : v.nome_completo);

function linha(v, n, comApagar) {
  return el('li', {},
    n ? el('span', { class: 'n', texto: String(n) }) : null,
    el('div', { class: 'quem' }, el('b', { texto: nomeDe(v) }), el('span', { texto: detalhe(v) })),
    el('span', { class: 'onde', 'data-onde': v.onde, texto: ONDE[v.onde] || '', title: ONDE_DICA[v.onde] || '' }),
    comApagar ? el('button', {
      type: 'button', class: 'icone-btn', style: 'border:0;background:transparent', 'aria-label': `Apagar ${nomeDe(v)}`,
      onclick: () => apagarItem(v.id, true),
    }, iconeLixo()) : null,
  );
}

function iconeLixo() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14');
  s.append(p);
  return s;
}

function renderizarItens() {
  const todos = itensComFila();
  const vazio = (t) => el('li', {}, el('p', { class: 'vazio', texto: t }));
  $('c-recentes').replaceChildren(...(todos.length ? todos.slice(0, 4).map((v) => linha(v, 0, false)) : [vazio('Ninguém cadastrado ainda nesta lista.')]));
  $('n-visitantes').hidden = !todos.length;
  $('n-visitantes').textContent = String(todos.length);
  if (VER.lista) {
    // Só olhando outra lista: sem apagar e sem finalizar por aqui
    const vistos = [...VER.itens].sort((a, b) => (b.criado || 0) - (a.criado || 0));
    $('v-itens').replaceChildren(...(vistos.length ? vistos.map((v, i) => linha(v, vistos.length - i, false)) : [vazio('Nenhum visitante nesta lista.')]));
    $('v-total').textContent = String(vistos.length);
    $('v-criancas').textContent = String(vistos.filter((v) => v.classificacao === 'crianca').length);
    $('v-anonimos').textContent = String(vistos.filter((v) => v.anonimo).length);
    $('v-pendentes').hidden = true;
    $('v-finalizar').hidden = true;
    $('v-finalizada').hidden = true;
    renderizarLista();
    $('v-lista').textContent = rotuloCurto(VER.lista);
    pilula($('a-pilula'));
    return;
  }
  $('v-itens').replaceChildren(...(todos.length ? todos.map((v, i) => linha(v, todos.length - i, true)) : [vazio('Nenhum visitante nesta lista.')]));
  $('v-total').textContent = String(todos.length);
  const pend = todos.filter((v) => v.onde !== 'pc');
  const naFila = pend.filter((v) => v.onde === 'fila').length;
  $('v-pendentes').hidden = !pend.length;
  $('v-pendentes').textContent = pend.length
    ? `${pend.length} pendente${pend.length > 1 ? 's' : ''}: ${naFila ? `${naFila} ainda neste celular (sem internet)` : ''}${naFila && pend.length - naFila ? ' e ' : ''}${pend.length - naFila ? `${pend.length - naFila} na nuvem esperando o PC` : ''}. Entram sozinhos.`
    : '';
  $('v-criancas').textContent = String(todos.filter((v) => v.classificacao === 'crianca').length);
  $('v-anonimos').textContent = String(todos.filter((v) => v.anonimo).length);
  const fin = Boolean(E.finalizadaEm);
  $('v-situacao').dataset.cor = fin ? 'verde' : 'ambar';
  $('v-situacao').textContent = fin ? 'Finalizada' : 'Servindo';
  $('v-finalizar').hidden = fin;
  $('v-finalizada').hidden = !fin;
  $('v-finalizada-titulo').textContent = `Recepção finalizada · ${todos.length} ${todos.length === 1 ? 'nome' : 'nomes'}`;
  renderizarLista();
  pilula($('a-pilula'));
}

async function apagarItem(id, perguntar) {
  const v = itensComFila().find((x) => x.id === id);
  if (!v) return;
  if (perguntar && !(await confirmar('Apagar cadastro?', `${nomeDe(v)} sai da lista${v.onde === 'pc' ? ' e da projeção' : ''}.`, 'Apagar'))) return;
  E.itens = E.itens.filter((x) => x.id !== id);
  if (v.onde === 'fila') api.tirarDaFila(id);
  renderizarItens();
  if (v.onde !== 'fila') {
    try { await api.apagar(id); } catch (e) { avisar(`Não apagou: ${e.message}`, { tipo: 'erro' }); }
    carregarLista();
  }
}

$('c-ver-todos').addEventListener('click', () => irPara('visitantes'));

// Copiar/relatório usam a lista que está na tela (a atual ou a outra que está sendo vista)
const itensNaTela = () => (VER.lista ? [...VER.itens].sort((a, b) => (b.criado || 0) - (a.criado || 0)) : itensComFila());
$('v-copiar').addEventListener('click', async () => {
  const nomes = itensNaTela().filter((v) => !v.anonimo).reverse().map((v) => v.nome_completo);
  if (!nomes.length) return avisar('Ainda não há nomes para copiar.', { tipo: 'erro' });
  try { await navigator.clipboard.writeText(nomes.join('\n')); avisar(`${nomes.length} nome(s) copiado(s)`); } catch { avisar('Não foi possível copiar.', { tipo: 'erro' }); }
});

function relatorio() {
  const todos = itensNaTela().reverse();
  const l = VER.lista || E.lista;
  const linhas = [`*Visitantes — ${l.tipo === 'evento' ? 'Evento: ' : ''}${l.culto}*`, rotuloData(l.data), ''];
  todos.forEach((v, i) => linhas.push(`${i + 1}. ${nomeDe(v)}${detalhe(v) ? ` (${detalhe(v)})` : ''}`));
  const c = todos.filter((v) => v.classificacao === 'crianca').length;
  linhas.push('', `Total: ${todos.length} · adultos: ${todos.length - c} · crianças: ${c}`);
  return linhas.join('\n');
}
$('v-relatorio').addEventListener('click', async () => {
  if (!E.lista) return;
  const texto = relatorio();
  try {
    if (navigator.share) { await navigator.share({ title: 'Relatório de visitantes', text: texto }); return; }
  } catch { return; }
  try { await navigator.clipboard.writeText(texto); avisar('Relatório copiado'); } catch { avisar('Não foi possível copiar.', { tipo: 'erro' }); }
});

$('v-finalizar').addEventListener('click', async () => {
  if (!E.lista) return;
  if (!(await confirmar('Marcar como finalizado?', 'O Studio vai ver que a recepção terminou de cadastrar.', 'Finalizar'))) return;
  try {
    await api.finalizar(E.lista, true);
    E.finalizadaEm = new Date().toISOString();
    renderizarItens();
  } catch (e) { avisar(e.status === 0 ? 'Sem conexão: tente de novo.' : e.message, { tipo: 'erro' }); }
});
$('v-reabrir').addEventListener('click', async () => {
  try { await api.finalizar(E.lista, false); E.finalizadaEm = null; renderizarItens(); } catch (e) { avisar(e.message, { tipo: 'erro' }); }
});
$('v-nova').addEventListener('click', async () => {
  if (!(await confirmar('Começar uma lista nova?', 'Os nomes de agora continuam no PC (como finalizados). Este celular começa a lista do zero.', 'Lista nova'))) return;
  try {
    await api.listaNova(E.lista);
    E.itens = [];
    E.finalizadaEm = null;
    renderizarItens();
    irPara('cadastro');
  } catch (e) { avisar(e.status === 0 ? 'Sem conexão: tente de novo.' : e.message, { tipo: 'erro' }); }
});

// ----------------------------- chat -----------------------------

const lidoAte = () => Number(ler('rec-chat-lido', '0')) || 0;

async function carregarChat() {
  try {
    const r = await api.lerChat(E.chatUltimo);
    if (r.mensagens?.length) {
      E.chat = [...E.chat, ...r.mensagens].slice(-300);
      E.chatUltimo = Math.max(E.chatUltimo, ...r.mensagens.map((m) => m.id));
      renderizarChat();
    }
  } catch { /* tenta de novo depois */ }
}

function renderizarChat() {
  const caixa = $('ch-lista');
  const ordenadas = [...E.chat].sort((a, b) => Date.parse(a.criado_em) - Date.parse(b.criado_em));
  caixa.replaceChildren(...(ordenadas.length ? ordenadas.map((m) => {
    const minha = m.aparelho === aparelho;
    const hora = new Date(m.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return el('div', { class: `msg${minha ? ' msg--minha' : ''}${m.origem === 'studio' ? ' msg--studio' : ''}` },
      el('small', { texto: `${minha ? 'Você' : m.autor}${m.origem === 'studio' ? ' · Studio' : ''} · ${hora}` }),
      el('p', { texto: m.texto }));
  }) : [el('p', { class: 'vazio', texto: 'Nenhuma mensagem ainda.' })]));
  if (E.aba === 'chat') {
    gravar('rec-chat-lido', String(E.chatUltimo));
    window.scrollTo(0, document.body.scrollHeight);
  }
  const novas = E.chat.filter((m) => m.id > lidoAte() && m.aparelho !== aparelho).length;
  $('n-chat').hidden = !novas;
  $('n-chat').textContent = String(novas);
}

$('ch-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const texto = $('ch-texto').value.trim();
  if (!texto) return;
  try {
    await api.enviarChat(aparelho, nomeAparelho(), texto);
    $('ch-texto').value = '';
    await carregarChat();
  } catch (e) { avisar(e.status === 0 ? 'Sem conexão: a mensagem não foi.' : e.message, { tipo: 'erro' }); }
});

// ----------------------------- ajustes (administrador, pela nuvem) -----------------------------

// novaRec/novaAdm: a senha que ESTE celular acabou de trocar fica só na memória (15 min), para ele entrar
// de novo sozinho quando o PC receber a troca (as sessões antigas caem nessa hora).
const AJ = { dados: null, editando: false, novaRec: null, novaAdm: null };
const valendo = (x) => (x && x.ate > Date.now() ? x.senha : null);
const ESTADO_AJ = { pendente: 'Pendente', aplicado: 'Aplicado no PC', recusado: 'Recusado pelo PC', substituido: 'Substituído', expirado: 'Expirou' };

function abrirAjustes() {
  const logado = api.temAdmin();
  $('aj-login').hidden = logado;
  $('aj-painel').hidden = !logado;
  if (logado) { carregarAjustes(true); carregarAparelhos(); }
  else { $('aj-pc').dataset.cor = 'azul'; $('aj-pc').textContent = 'Administrador'; setTimeout(() => $('aj-senha').focus(), 50); }
}

$('aj-login').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const senha = $('aj-senha').value;
  $('aj-login-erro').textContent = '';
  if (!senha) { $('aj-login-erro').textContent = 'Digite a senha de administrador.'; return; }
  $('aj-entrar').disabled = true;
  $('aj-entrar').textContent = 'Conferindo…';
  try {
    await api.adminEntrar(senha, aparelho);
    $('aj-senha').value = '';
    abrirAjustes();
  } catch (e) {
    $('aj-login-erro').textContent = e.status === 0 ? 'Sem conexão. Tente de novo.' : e.message;
  } finally {
    $('aj-entrar').disabled = false;
    $('aj-entrar').textContent = 'Entrar nos ajustes';
  }
});

$('aj-sair').addEventListener('click', async () => { await api.adminSair(); abrirAjustes(); });

// --- Online agora, aparelhos e histórico de 24 h ---
let secaoAj = 'aparelhos';
document.querySelectorAll('.aj-secoes button').forEach((b) => b.addEventListener('click', () => {
  secaoAj = b.dataset.sec;
  document.querySelectorAll('.aj-secoes button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  for (const k of ['aparelhos', 'historico', 'config']) $(`aj-sec-${k}`).hidden = k !== secaoAj;
  if (secaoAj !== 'config') carregarAparelhos();
}));

const haQuanto = (ms) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} dia(s)`;
};
const horaDe = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const ALERTA = new Set(['senha_errada', 'admin_errou', 'desconectado', 'ajuste_recusado']);

function renderizarAparelhos(r) {
  const vazio = (t) => el('li', {}, el('p', { class: 'vazio', texto: t }));
  $('aj-online').replaceChildren(...(r.online.length ? r.online.map((o) => el('li', {},
    el('i', { class: 'ponto-on', 'aria-hidden': 'true' }),
    el('div', { class: 'quem' }, el('b', { texto: `${o.nome || 'Sem nome'}${o.aparelho === aparelho ? ' (você)' : ''}` }),
      el('span', { texto: [o.tipo, o.via === 'rede' ? 'rede da igreja' : o.cidade, o.lista, `desde ${horaDe(o.desde)}`].filter(Boolean).join(' · ') })),
  )) : [vazio('Ninguém com a recepção aberta agora.')]));
  $('aj-n-online').hidden = !r.online.length;
  $('aj-n-online').textContent = String(r.online.length);
  $('aj-aparelhos').replaceChildren(...(r.aparelhos.length ? r.aparelhos.map((a) => el('li', {},
    el('i', { class: a.online ? 'ponto-on' : 'ponto-off', 'aria-hidden': 'true' }),
    el('div', { class: 'quem' }, el('b', { texto: `${a.nome || 'Sem nome'}${a.aparelho === aparelho ? ' (você)' : ''}` }),
      el('span', { texto: [a.tipo, [a.cidade, a.operadora].filter(Boolean).join(' · '), a.online ? 'online' : `visto ${haQuanto(a.ultimo)}`,
        a.conectado ? null : 'saiu'].filter(Boolean).join(' · ') })),
    a.conectado && a.aparelho !== aparelho ? el('button', {
      type: 'button', class: 'aj-mini', 'aria-label': `Desconectar ${a.nome || 'aparelho'}`,
      onclick: async () => {
        if (!(await confirmar('Desconectar este aparelho?', `${a.nome || 'Este aparelho'} sai da recepção e precisa da senha para entrar de novo.`, 'Desconectar'))) return;
        try { await api.adminDesconectar(a.aparelho); avisar('Aparelho desconectado'); carregarAparelhos(); } catch (e) { avisar(e.message, { tipo: 'erro' }); }
      },
    }, 'Desconectar') : null,
  )) : [vazio('Nenhum aparelho ainda.')]));
  $('aj-hist24').replaceChildren(...(r.historico.length ? r.historico.map((h) => el('li', {},
    el('span', { class: 'hist-hora', texto: horaDe(h.criado) }),
    el('div', { class: 'quem' },
      el('b', { class: 'hist-tipo', 'data-alerta': ALERTA.has(h.tipo) || null, texto: `${h.nome || 'Alguém'} ${h.texto}` }),
      h.detalhe ? el('span', { texto: h.detalhe }) : null),
  )) : [vazio('Nada nas últimas 24 horas.')]));
}

let carregandoAparelhos = false;
async function carregarAparelhos() {
  if (carregandoAparelhos || !api.temAdmin()) return;
  carregandoAparelhos = true;
  try { renderizarAparelhos(await api.adminAparelhos()); } catch (e) { if (!api.temAdmin()) adminCaiu(); } finally { carregandoAparelhos = false; }
}

function linhaCulto(c = { nome: '', dia: new Date().getDay(), hora: '19:00' }) {
  const dia = el('select', { class: 'entrada entrada--p', 'aria-label': 'Dia da semana' },
    ...DIAS.map((d, i) => el('option', { value: String(i), texto: d, selected: Number(c.dia) === i })));
  const linhaEl = el('div', { class: 'aj-culto' },
    el('input', { class: 'entrada entrada--p', maxlength: '60', value: c.nome || '', placeholder: 'Nome do culto', 'aria-label': 'Nome do culto' }),
    dia,
    el('input', { class: 'entrada entrada--p', type: 'time', value: c.hora || '19:00', 'aria-label': 'Horário' }),
    el('button', { type: 'button', class: 'icone-btn', 'aria-label': `Tirar ${c.nome || 'culto'}`, onclick: () => linhaEl.remove() }, iconeLixo()));
  return linhaEl;
}
$('aj-culto-mais').addEventListener('click', () => { $('aj-cultos').append(linhaCulto()); $('aj-cultos').lastChild.querySelector('input').focus(); });

function preencherAjustes(r) {
  const geral = r.pendentes?.config || r.atual;
  const cultos = r.pendentes?.cultos?.cultos || r.atual.cultos || [];
  if (!AJ.editando) {
    $('aj-titulo').value = geral.titulo || '';
    $('aj-dias').value = geral.diasExpirar ?? '';
    $('aj-idade').value = geral.idadeCrianca ?? '';
    $('aj-cultos').replaceChildren(...cultos.map((c) => linhaCulto(c)));
  }
  $('aj-geral-tag').hidden = !r.pendentes?.config;
  $('aj-cultos-tag').hidden = !r.pendentes?.cultos;
}

function renderizarHistorico(r) {
  const fmt = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const itens = (r.historico || []).map((h) => el('li', {},
    el('div', { class: 'quem' }, el('b', { texto: h.resumo }),
      el('span', { texto: `${fmt(h.criado)}${h.aplicado && h.estado === 'aplicado' ? ` · chegou no PC ${fmt(h.aplicado)}` : ''}${h.mensagem ? ` · ${h.mensagem}` : ''}` })),
    el('span', { class: 'aj-estado', 'data-estado': h.estado, texto: ESTADO_AJ[h.estado] || h.estado })));
  $('aj-historico').replaceChildren(...(itens.length ? itens : [el('li', {}, el('p', { class: 'vazio', texto: 'Nenhuma mudança feita pelo celular ainda.' }))]));
  const pend = (r.historico || []).filter((h) => h.estado === 'pendente').length;
  $('n-ajustes').hidden = !pend;
  $('n-ajustes').textContent = String(pend);
}

async function carregarAjustes(forcar = false) {
  try {
    const r = await api.adminAjustes();
    AJ.dados = r;
    if (forcar) AJ.editando = false;
    $('aj-pc').dataset.cor = r.pcOnline ? 'verde' : 'ambar';
    $('aj-pc').textContent = r.pcOnline ? 'PC ligado' : 'PC desligado';
    $('aj-explica').textContent = r.pcOnline
      ? 'O PC está ligado: as mudanças chegam em segundos.'
      : 'O PC está desligado: as mudanças ficam pendentes e entram sozinhas quando o programa abrir no PC.';
    preencherAjustes(r);
    renderizarHistorico(r);
  } catch (e) {
    if (!api.temAdmin()) adminCaiu();
    else if (e.status !== 0 && e.status !== 401) avisar(e.message, { tipo: 'erro' });
  }
}

/** A sessão de administrador caiu. Se foi ESTE celular que trocou a senha de adm, entra de novo sozinho. */
let reentrandoAdm = null;
function adminCaiu() {
  if (!reentrandoAdm) {
    const nova = valendo(AJ.novaAdm);
    AJ.novaAdm = null;
    reentrandoAdm = (async () => {
      if (nova) {
        try { await api.adminEntrar(nova, aparelho); avisar('Senha de administrador nova já vale no PC'); return true; } catch { /* pede a senha */ }
      }
      return false;
    })().then((ok) => {
      setTimeout(() => { reentrandoAdm = null; }, 2000);
      if (ok) { carregarAjustes(true); carregarAparelhos(); } else abrirAjustes();
      return ok;
    });
  }
  return reentrandoAdm;
}
['aj-titulo', 'aj-dias', 'aj-idade'].forEach((id) => $(id).addEventListener('input', () => { AJ.editando = true; $('aj-geral-erro').textContent = ''; }));
$('aj-cultos').addEventListener('input', () => { AJ.editando = true; $('aj-cultos-erro').textContent = ''; });
['aj-rec-1', 'aj-rec-2'].forEach((id) => $(id).addEventListener('input', () => { $('aj-rec-erro').textContent = ''; }));
['aj-adm-1', 'aj-adm-2'].forEach((id) => $(id).addEventListener('input', () => { $('aj-adm-erro').textContent = ''; }));

async function enviarAjuste(tipo, dados, erroId, ok) {
  $(erroId).textContent = '';
  try {
    const r = await api.adminAjustar(tipo, dados);
    AJ.editando = false;
    avisar(r.pcOnline ? `${ok} · enviando ao PC…` : `${ok} · pendente até o PC ligar`);
    await carregarAjustes(true);
    return true;
  } catch (e) {
    $(erroId).textContent = e.status === 0 ? 'Sem conexão: não foi salvo. Tente de novo.' : e.message;
    return false;
  }
}

$('aj-geral').addEventListener('submit', (ev) => {
  ev.preventDefault();
  enviarAjuste('config', { titulo: $('aj-titulo').value.replace(/\s+/g, ' ').trim(), diasExpirar: Number($('aj-dias').value),
    idadeCrianca: Number($('aj-idade').value) }, 'aj-geral-erro', 'Ajustes salvos');
});

$('aj-cultos-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const cultos = [...$('aj-cultos').children].map((l) => {
    const [nome, dia, hora] = l.querySelectorAll('input, select');
    return { nome: nome.value.replace(/\s+/g, ' ').trim(), dia: Number(dia.value), hora: hora.value };
  });
  enviarAjuste('cultos', { cultos }, 'aj-cultos-erro', 'Cultos salvos');
});

function senhaNova(a, b, minimo, erroId) {
  const s1 = $(a).value, s2 = $(b).value;
  if (!/^\d+$/.test(s1)) { $(erroId).textContent = 'Use só números (0 a 9).'; return null; }
  if (s1.length < minimo || s1.length > 12) { $(erroId).textContent = `A senha precisa ter de ${minimo} a 12 números.`; return null; }
  if (s1 !== s2) { $(erroId).textContent = 'As duas senhas não são iguais.'; return null; }
  return s1;
}

async function trocarSenha(tipo, a, b, minimo, erroId, texto) {
  $(erroId).textContent = '';
  const nova = senhaNova(a, b, minimo, erroId);
  if (!nova) return;
  if (!(await confirmar(texto.titulo, texto.corpo, 'Trocar'))) return;
  try {
    const r = await api.adminTrocarSenha(tipo, nova);
    AJ[tipo === 'admin' ? 'novaAdm' : 'novaRec'] = { senha: nova, ate: Date.now() + 15 * 60000 };
    $(a).value = ''; $(b).value = '';
    avisar(r.pcOnline ? 'Senha trocada · enviando ao PC…' : 'Senha trocada · pendente até o PC ligar');
    await carregarAjustes(true);
  } catch (e) { $(erroId).textContent = e.status === 0 ? 'Sem conexão: não foi trocada. Tente de novo.' : e.message; }
}
$('aj-senha-rec').addEventListener('submit', (ev) => {
  ev.preventDefault();
  trocarSenha('recepcao', 'aj-rec-1', 'aj-rec-2', 4, 'aj-rec-erro', { titulo: 'Trocar a senha da recepção?',
    corpo: 'Quando o PC receber, todos os celulares (inclusive este) precisam entrar com a senha nova.' });
});
$('aj-senha-adm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  trocarSenha('admin', 'aj-adm-1', 'aj-adm-2', 6, 'aj-adm-erro', { titulo: 'Trocar a senha de administrador?',
    corpo: 'Quando o PC receber, a senha nova passa a valer no PC e aqui.' });
});

// ----------------------------- abas, menu, ciclo -----------------------------

function irPara(aba) {
  E.aba = aba;
  for (const a of ['cadastro', 'visitantes', 'chat', 'ajustes']) $(`aba-${a}`).hidden = a !== aba;
  document.querySelectorAll('.aba').forEach((b) => (b.dataset.aba === aba ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (aba === 'chat') { renderizarChat(); setTimeout(() => $('ch-texto').focus(), 50); } else window.scrollTo(0, 0);
  if (aba === 'ajustes') abrirAjustes();
}
document.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.aba)));

$('a-menu').addEventListener('click', () => {
  $('f-aparelho').textContent = nomeAparelho();
  const pc = E.info?.pc;
  $('f-menu-info').textContent = api.LOCAL
    ? `Ligado ao computador ${pc?.nome || ''} pela rede da igreja.`
    : (E.info?.pcOnline ? `Computador da projeção ligado${pc?.nome ? ` (${pc.nome})` : ''}.` : 'Computador da projeção desligado: os nomes esperam na nuvem.');
  const rede = $('f-rede');
  rede.hidden = api.LOCAL || !(pc?.ip && E.info?.pcOnline);
  if (!rede.hidden) rede.href = `http://${pc.ip}:${pc.porta || 8080}/recepcao/`;
  $('f-nuvem').hidden = !api.LOCAL;
  $('f-menu').hidden = false;
});
$('f-fechar').addEventListener('click', () => { $('f-menu').hidden = true; });
$('f-menu').addEventListener('click', (e) => { if (e.target === $('f-menu')) $('f-menu').hidden = true; });
$('f-renomear').addEventListener('click', () => {
  $('f-menu').hidden = true;
  try { sessionStorage.removeItem('rec-identificado'); } catch { /* sem armazenamento */ }
  pedirEntrada({ soNome: true });
});
$('f-sair').addEventListener('click', async () => {
  $('f-menu').hidden = true;
  if (!(await confirmar('Sair deste celular?', 'Para entrar de novo vai precisar da senha da recepção.', 'Sair'))) return;
  await api.sair();
  location.reload();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('f-menu').hidden = true; if (!$('f-confirmar').hidden) $('f-conf-nao').click(); }
});

async function enviarPresenca() {
  if (!api.temToken()) return;
  try {
    const r = await api.presenca(aparelho, nomeAparelho(), E.lista);
    if (E.info && typeof r?.pcOnline === 'boolean') E.info.pcOnline = r.pcOnline;
    marcarConexao(true);
  } catch (e) { if (e.status === 0 || e.status >= 500) marcarConexao(false); }
}

let ciclos = [];
let pararAoVivo = () => {};
const AO_VIVO = { ligado: false, revs: null };

/** A nuvem avisou que algo mudou: busca só aquilo (lista, chat, ajustes, aparelhos). */
function aoEvento(ev) {
  const antes = AO_VIVO.revs;
  AO_VIVO.revs = ev.revs || {};
  if (E.info && typeof ev.pcOnline === 'boolean' && E.info.pcOnline !== ev.pcOnline) {
    E.info.pcOnline = ev.pcOnline;
    pilula($('a-pilula'));
    if (E.aba === 'ajustes' && api.temAdmin()) carregarAjustes();
  }
  const mudou = (k) => !antes || antes[k] !== AO_VIVO.revs[k];
  if (!antes) return; // primeira notícia depois de ligar: só guarda (o app acabou de carregar tudo)
  if (mudou('lista')) carregarLista();
  if (mudou('chat')) carregarChat();
  if (E.aba === 'ajustes' && api.temAdmin()) {
    if (mudou('ajustes')) carregarAjustes();
    if (mudou('aparelhos')) carregarAparelhos();
  }
}

async function abrirApp() {
  if (!identificado()) {
    // Sessão guardada, mas a cada vez que abre o site a pessoa diz quem é
    return pedirEntrada({ soNome: api.temToken() });
  }
  mostrarTela('app');
  if (!E.lista) {
    const auto = listaGuardada() || (() => { const c = cultoAutomatico(E.info?.cultos); return c ? { tipo: 'culto', culto: c.nome, data: hojeISO() } : null; })();
    if (auto) definirLista(auto); else abrirEscolha();
  }
  renderizarItens();
  irPara(E.aba);
  sincronizarFila();
  carregarChat();
  enviarPresenca();
  ciclos.forEach(clearInterval);
  // Com o "ao vivo" ligado, as atualizações chegam na hora; a busca por tempo fica só de garantia
  const garantia = (fn, ms) => setInterval(() => { if (!document.hidden && (!AO_VIVO.ligado || Date.now() % (ms * 6) < ms)) fn(); }, ms);
  ciclos = [
    garantia(carregarLista, api.LOCAL ? 2000 : 5000),
    garantia(carregarChat, api.LOCAL ? 3000 : 6000),
    setInterval(() => { if (!document.hidden) enviarPresenca(); }, 10000),
    setInterval(() => { if (api.fila().length) sincronizarFila(); }, 10000),
    garantia(() => { if (E.aba === 'ajustes' && api.temAdmin()) { carregarAjustes(); carregarAparelhos(); } }, 5000),
  ];
  pararAoVivo();
  AO_VIVO.revs = null;
  pararAoVivo = api.ouvir(aoEvento, (ligado) => { AO_VIVO.ligado = ligado; if (!ligado) AO_VIVO.revs = null; });
  $('aba-btn-ajustes').hidden = api.LOCAL; // ajustes pelo celular: só pelo link da internet (nuvem)
}

window.addEventListener('online', sincronizarFila);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('v-app').hidden) { carregarLista(); carregarChat(); } });

// ----------------------------- início -----------------------------

(async function iniciar() {
  await carregarInfo();
  document.title = `${E.info?.titulo || 'Recepção'} · Recepção de visitantes`;
  if (api.temToken() && (E.info?.sessao || E.conexao === 'sem')) return abrirApp();
  if (api.LOCAL) {
    $('s-voltar').hidden = true;
    if (E.info && !E.info.senhaDefinida) return pedirEntrada({ soNome: true });
    return pedirEntrada();
  }
  mostrarTela('entrada');
  renderizarEntrada();
  setInterval(async () => { if (!$('v-entrada').hidden) { await carregarInfo(); renderizarEntrada(); } }, 10000);
})();
