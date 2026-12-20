// =====================================================================
//  API da nuvem — Cloudflare Pages Functions + D1
//  Site: https://cadastrar-recepcao.pages.dev  (os arquivos do app estão em /recepcao)
//
//  Celulares  → /api/estado, /api/login, /api/visitantes, /api/chat …  (sessão com senha da recepção)
//  Ajustes    → /api/admin/…  (celular + senha de ADMINISTRADOR; as mudanças esperam o PC receber)
//  PC (Studio) → /api/pc/sincronizar  (chave secreta CHAVE_PC, só no Cloudflare e no PC)
//
//  Ligações no Cloudflare (Pages › Settings):
//    D1 binding:  DB  → banco "recepcao-nt"
//    Secret:      CHAVE_PC → a chave gerada no Painel do PC ("Celulares pela internet")
//
//  A nuvem é uma caixa de passagem: guarda o que os celulares mandam até o PC buscar e confirmar,
//  e uma cópia das listas de hoje/ontem que o PC manda (para os celulares verem quem já chegou lá).
//  Tudo some sozinho em 7 dias.
// =====================================================================

const DIA = 86400000;
const GUARDAR_MS = 7 * DIA;
const SESSAO_MS = 60 * DIA;
const PC_ONLINE_MS = 20000;
const TENTATIVAS_MAX = 8;          // senhas erradas por IP a cada 15 min
const JANELA_MS = 15 * 60000;

const TABELAS = [
  `create table if not exists config (chave text primary key, valor text not null)`,
  `create table if not exists sessoes (hash text primary key, aparelho text, versao text not null, criado integer not null, expira integer not null)`,
  `create table if not exists pendentes (id text primary key, lista text not null, tipo text not null, culto text not null, data text not null,
     nome_completo text, idade integer, classificacao text, telefone text, anonimo integer not null default 0, aparelho text, criado integer not null)`,
  `create index if not exists pendentes_lista on pendentes (lista)`,
  `create table if not exists comandos (id integer primary key autoincrement, tipo text not null, lista text, dados text not null, criado integer not null)`,
  `create table if not exists chat (id integer primary key autoincrement, origem text not null, aparelho text not null, autor text not null,
     texto text not null, criado integer not null, local_id integer unique, da_nuvem integer not null default 0, entregue_pc integer not null default 0)`,
  `create table if not exists presenca (aparelho text primary key, nome text, lista text, visto integer not null, desde integer not null)`,
  `create table if not exists tentativas (ip text not null, janela integer not null, n integer not null, primary key (ip, janela))`,
  // PCs ligados à nuvem (cada um com o seu token) e pedidos de vínculo
  `create table if not exists pcs (id text primary key, nome text, token_hash text, aprovado integer not null default 0,
     codigo text, pedido_em integer, criado integer not null, visto integer, ip text, versao text)`,
  // Ajustes feitos pelo celular (administrador): ficam pendentes até o PC receber e confirmar
  `create table if not exists ajustes (id integer primary key autoincrement, tipo text not null, dados text not null,
     resumo text not null, estado text not null default 'pendente', mensagem text, aparelho text, criado integer not null, aplicado integer)`,
  `create table if not exists sessoes_admin (hash text primary key, versao text not null, aparelho text, criado integer not null, expira integer not null)`,
  // Aparelhos que entraram (nome que a pessoa digitou + tipo do aparelho + cidade aproximada), histórico de 24 h
  // e contadores de mudança (para avisar celulares e PC na hora, sem ficar perguntando)
  `create table if not exists aparelhos (aparelho text primary key, nome text, tipo text, cidade text, operadora text,
     primeiro integer not null, ultimo integer not null)`,
  `create table if not exists historico (id integer primary key autoincrement, criado integer not null, tipo text not null,
     aparelho text, nome text, detalhe text)`,
  `create index if not exists historico_criado on historico (criado)`,
  `create table if not exists revs (chave text primary key, n integer not null)`,
  // Tentativas do PC que falharam (para diagnóstico remoto)
  `create table if not exists pc_falhas (id integer primary key autoincrement, criado integer not null, ip text, pc_id text,
     nome text, versao text, motivo text, chave_sha text)`,
];
let tabelasProntas = false;

// ----------------------------- utilidades -----------------------------

class Erro extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

const json = (dados, status = 200) => new Response(JSON.stringify(dados), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  },
});

async function lerJson(request, limite = 64 * 1024) {
  const texto = await request.text();
  if (texto.length > limite) throw new Erro(413, 'Dados grandes demais.');
  try { return texto ? JSON.parse(texto) : {}; } catch { throw new Erro(400, 'Dados inválidos.'); }
}

async function sha256hex(texto) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compara sem vazar tempo: compara os SHA-256 dos dois textos, byte a byte. */
async function iguais(a, b) {
  const [x, y] = await Promise.all([sha256hex(String(a)), sha256hex(String(b))]);
  let dif = 0;
  for (let i = 0; i < x.length; i += 1) dif |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return dif === 0;
}

function tokenAleatorio() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const limpar = (t, max) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function lerLista(l) {
  const tipo = l?.tipo || 'culto';
  const culto = limpar(l?.culto, 60);
  const data = String(l?.data || '');
  if (!['culto', 'evento'].includes(tipo)) throw new Erro(400, 'Tipo de lista inválido.');
  if (!culto) throw new Erro(400, tipo === 'evento' ? 'Escreva o nome do evento.' : 'Escolha o culto.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Erro(400, 'Data inválida.');
  return { tipo, culto, data, chave: `${tipo}|${culto}|${data}` };
}

const aparelhoValido = (a) => (/^[A-Za-z0-9_-]{6,40}$/.test(String(a || '')) ? String(a) : 'desconhecido');

async function lerConfig(db, chave, padrao) {
  const l = await db.prepare('select valor from config where chave = ?').bind(chave).first();
  if (!l) return padrao;
  try { return JSON.parse(l.valor); } catch { return padrao; }
}

const gravarConfig = (db, chave, valor) => db.prepare(
  'insert into config (chave, valor) values (?, ?) on conflict(chave) do update set valor = excluded.valor',
).bind(chave, JSON.stringify(valor));

async function garantirTabelas(db) {
  if (tabelasProntas) return;
  await db.batch(TABELAS.map((t) => db.prepare(t)));
  tabelasProntas = true;
}

const versaoSenha = (pc) => (pc?.senha?.verif ? pc.senha.verif.slice(0, 16) : '');

async function sessao(request, db, pc) {
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(request.headers.get('Authorization') || '');
  if (!m) return null;
  const hash = await sha256hex(m[1]);
  const s = await db.prepare('select * from sessoes where hash = ? and expira > ?').bind(hash, Date.now()).first();
  if (!s || !versaoSenha(pc) || s.versao !== versaoSenha(pc)) return null; // senha trocada no PC: todos saem
  return { ...s, hash };
}

async function exigirSessao(request, db, pc) {
  const s = await sessao(request, db, pc);
  if (!s) throw new Erro(401, 'Sessão expirada. Entre novamente.');
  return s;
}

function idsValidos(lista, re) {
  return (Array.isArray(lista) ? lista : []).map(String).filter((x) => re.test(x)).slice(0, 300);
}

const marcas = (n) => Array(n).fill('?').join(',');
const isoDe = (ms) => new Date(ms).toISOString();

// ----------------------------- ao vivo, aparelhos e histórico -----------------------------

const HISTORICO_MS = DIA;            // histórico: últimas 24 h
const APARELHO_GUARDAR_MS = 30 * DIA;
const SSE_VOLTAS = 25;              // cada ligação ao vivo dura ~25 s (limite de consultas por chamada) e reconecta
const ONLINE_MS = 30000;

/** Avisa quem está ouvindo (/api/eventos e /api/pc/eventos) que algo mudou. */
const marcar = (db, ...chaves) => chaves.map((c) => db.prepare(
  'insert into revs (chave, n) values (?, 1) on conflict(chave) do update set n = n + 1').bind(c));

const historico = (db, tipo, aparelho, nome, detalhe) => db.prepare(
  'insert into historico (criado, tipo, aparelho, nome, detalhe) values (?, ?, ?, ?, ?)')
  .bind(Date.now(), tipo, aparelho || null, limpar(nome, 40) || null, limpar(detalhe, 160) || null);

const nomeValido = (n) => {
  const nome = limpar(n, 40);
  if (nome.length < 2) throw new Erro(400, 'Escreva o seu nome.');
  return nome;
};

/** "Android 14 · Galaxy A15 · Chrome" — do que o navegador informa (o nome da pessoa ele NÃO informa). */
function tipoAparelho(request, info) {
  const ua = request.headers.get('User-Agent') || '';
  const i = info && typeof info === 'object' ? info : {};
  let so = '';
  let m;
  if ((m = /iPhone OS (\d+)/.exec(ua))) so = `iPhone · iOS ${m[1]}`;
  else if ((m = /iPad.*OS (\d+)/.exec(ua))) so = `iPad · iPadOS ${m[1]}`;
  else if ((m = /Android (\d+)/.exec(ua))) so = `Android ${m[1]}`;
  else if (/Windows/.test(ua)) so = 'Windows';
  else if (/Mac OS X/.test(ua)) so = 'Mac';
  else if (/Linux/.test(ua)) so = 'Linux';
  const modelo = limpar(i.modelo, 40) || ((m = /Android [\d.]+; ([^;)]+)\)/.exec(ua)) && m[1] !== 'K' ? limpar(m[1], 40) : '');
  const nav = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [so, modelo, nav].filter(Boolean).join(' · ') || 'Aparelho desconhecido';
}

function localDe(request) {
  const cf = request.cf || {};
  return {
    cidade: [cf.city, cf.regionCode || cf.region].filter(Boolean).join(' - ') || null,
    operadora: limpar(cf.asOrganization, 60) || null,
  };
}

const guardarAparelho = (db, request, aparelho, nome, info) => {
  const agora = Date.now();
  const l = localDe(request);
  return db.prepare(`insert into aparelhos (aparelho, nome, tipo, cidade, operadora, primeiro, ultimo) values (?, ?, ?, ?, ?, ?, ?)
    on conflict(aparelho) do update set nome = coalesce(excluded.nome, aparelhos.nome), tipo = excluded.tipo,
    cidade = coalesce(excluded.cidade, aparelhos.cidade), operadora = coalesce(excluded.operadora, aparelhos.operadora), ultimo = excluded.ultimo`)
    .bind(aparelho, nome || null, tipoAparelho(request, info), l.cidade, l.operadora, agora, agora);
};

/** Fluxo ao vivo (Server-Sent Events): manda os contadores quando mudam e se o PC está ligado. */
function aoVivo(db, verificar = null) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const enc = new TextEncoder();
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    let antes = '';
    try {
      await w.write(enc.encode('retry: 1000\n\n'));
      for (let i = 0; i < SSE_VOLTAS; i += 1) {
        const linhas = (await db.prepare(
          "select chave, n, null as valor from revs union all select 'ativo', 0, valor from config where chave = 'ativo'").all()).results;
        const revs = {};
        let ativo = null;
        for (const l of linhas) {
          if (l.chave === 'ativo' && l.valor) { try { ativo = JSON.parse(l.valor); } catch { ativo = null; } } else revs[l.chave] = l.n;
        }
        // De vez em quando confere se a sessão deste celular continua valendo (desconectado pelo administrador)
        if (verificar && i % 3 === 2 && !(await verificar())) { await w.write(enc.encode('data: {"sair":true}\n\n')); break; }
        const msg = { revs, pcOnline: Boolean(ativo && Date.now() - ativo.visto < PC_ONLINE_MS) };
        const txt = JSON.stringify(msg);
        if (txt !== antes) { await w.write(enc.encode(`data: ${txt}\n\n`)); antes = txt; } else if (i % 10 === 9) await w.write(enc.encode(': ping\n\n'));
        await dormir(1000);
      }
    } catch { /* o celular fechou a conexão */ } finally {
      try { await w.close(); } catch { /* já fechado */ }
    }
  })();
  return new Response(readable, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

// ----------------------------- rotas dos celulares -----------------------------

async function estado({ request, db, pc }) {
  const s = await sessao(request, db, pc);
  const online = Boolean(pc?.visto && Date.now() - pc.visto < PC_ONLINE_MS);
  return json({
    titulo: pc?.config?.titulo || 'Boas-Vindas',
    cultos: pc?.config?.cultos || [],
    idadeCrianca: pc?.config?.idadeCrianca || 18,
    pcOnline: online,
    pcVistoHa: pc?.visto ? Math.round((Date.now() - pc.visto) / 1000) : null,
    pcConfigurado: Boolean(pc?.visto),
    senhaDefinida: Boolean(pc?.senha?.verif),
    sal: pc?.senha?.sal || null,
    senhaNumerica: pc?.senha ? pc.senha.numerica !== false : true,
    iteracoes: pc?.senha?.iteracoes || 200000,
    sessao: Boolean(s),
    // IP/nome do PC só para quem já entrou com a senha
    pc: s && pc?.pc ? { nome: pc.pc.nome, ip: pc.pc.ip, porta: pc.pc.porta } : null,
  });
}

async function login({ request, db, pc }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'desconhecido';
  const janela = Math.floor(Date.now() / JANELA_MS);
  const t = await db.prepare(
    'insert into tentativas (ip, janela, n) values (?, ?, 1) on conflict(ip, janela) do update set n = n + 1 returning n',
  ).bind(ip, janela).first();
  if (t && t.n > TENTATIVAS_MAX) throw new Erro(429, 'Muitas tentativas. Espere 15 minutos.');
  if (!pc?.senha?.verif) throw new Erro(409, 'A senha da recepção ainda não chegou na nuvem: abra o programa no PC da projeção.');
  const dados = await lerJson(request, 4096);
  const nome = nomeValido(dados.nome);
  const aparelho = aparelhoValido(dados.aparelho);
  const h = String(dados.h || '');
  if (!/^[0-9a-f]{64}$/.test(h) || !(await iguais(await sha256hex(h), pc.senha.verif))) {
    const l = localDe(request);
    await db.batch([historico(db, 'senha_errada', aparelho, nome, [tipoAparelho(request, dados.info), l.cidade].filter(Boolean).join(' · ')),
      ...marcar(db, 'aparelhos')]);
    await new Promise((r) => setTimeout(r, 600));
    throw new Erro(401, 'Senha incorreta.');
  }
  const token = tokenAleatorio();
  await db.batch([
    db.prepare('insert into sessoes (hash, aparelho, versao, criado, expira) values (?, ?, ?, ?, ?)')
      .bind(await sha256hex(token), aparelho, versaoSenha(pc), Date.now(), Date.now() + SESSAO_MS),
    guardarAparelho(db, request, aparelho, nome, dados.info),
    historico(db, 'entrou', aparelho, nome, [tipoAparelho(request, dados.info), localDe(request).cidade].filter(Boolean).join(' · ')),
    ...marcar(db, 'aparelhos'),
  ]);
  return json({ token });
}

async function sair({ request, db, pc }) {
  const s = await sessao(request, db, pc);
  if (s) {
    const a = await db.prepare('select nome from aparelhos where aparelho = ?').bind(s.aparelho).first();
    await db.batch([db.prepare('delete from sessoes where hash = ?').bind(s.hash),
      db.prepare('delete from presenca where aparelho = ?').bind(s.aparelho),
      historico(db, 'saiu', s.aparelho, a?.nome, null), ...marcar(db, 'aparelhos')]);
  }
  return json({ ok: true });
}

/** Já tinha entrado antes (sessão guardada): a cada vez que abre o site, diz quem está usando agora. */
async function identificar({ request, db, pc }) {
  const s = await exigirSessao(request, db, pc);
  const d = await lerJson(request, 4096);
  const nome = nomeValido(d.nome);
  await db.batch([guardarAparelho(db, request, s.aparelho, nome, d.info),
    historico(db, 'entrou', s.aparelho, nome, [tipoAparelho(request, d.info), localDe(request).cidade, 'já conectado'].filter(Boolean).join(' · ')),
    ...marcar(db, 'aparelhos')]);
  return json({ ok: true });
}

async function presenca({ request, db, pc }) {
  const s = await exigirSessao(request, db, pc);
  const d = await lerJson(request, 4096);
  const aparelho = s.aparelho && s.aparelho !== 'desconhecido' ? s.aparelho : aparelhoValido(d.aparelho);
  let lista = null;
  try { lista = d.lista ? lerLista(d.lista) : null; } catch { lista = null; }
  const nome = limpar(d.nome, 40) || 'Celular';
  const listaTxt = lista ? JSON.stringify(lista) : null;
  const antes = await db.prepare('select nome, lista, visto from presenca where aparelho = ?').bind(aparelho).first();
  const mudou = !antes || Date.now() - antes.visto > ONLINE_MS || antes.nome !== nome || antes.lista !== listaTxt;
  await db.batch([
    db.prepare(`insert into presenca (aparelho, nome, lista, visto, desde) values (?, ?, ?, ?, ?)
      on conflict(aparelho) do update set nome = excluded.nome, lista = excluded.lista, visto = excluded.visto,
      desde = case when presenca.visto < ? then excluded.desde else presenca.desde end`)
      .bind(aparelho, nome, listaTxt, Date.now(), Date.now(), Date.now() - ONLINE_MS),
    db.prepare('update aparelhos set ultimo = ? where aparelho = ?').bind(Date.now(), aparelho),
    ...(mudou ? marcar(db, 'aparelhos') : []),
  ]);
  return json({ ok: true, pcOnline: Boolean(pc?.visto && Date.now() - pc.visto < PC_ONLINE_MS) });
}

const nomeDoAparelho = async (db, aparelho) => (await db.prepare('select nome from aparelhos where aparelho = ?').bind(aparelho).first())?.nome || null;

/** Lista do celular: o que já está no PC (cópia) + o que está na nuvem esperando o PC. */
async function listarVisitantes({ request, db, pc, url }) {
  await exigirSessao(request, db, pc);
  const lista = lerLista(Object.fromEntries(url.searchParams));
  const listas = await lerConfig(db, 'listas', {});
  const copia = listas[lista.chave] || { corte: 0, itens: [] };
  const cmds = (await db.prepare('select id, tipo, dados, criado from comandos where lista = ? order by id').bind(lista.chave).all()).results;
  let corte = copia.corte || 0;
  let finalizadaEm = pc?.finalizadas?.[lista.chave] || null;
  const apagando = new Set();
  for (const c of cmds) {
    const d = JSON.parse(c.dados);
    if (c.tipo === 'nova') { corte = Math.max(corte, c.criado); finalizadaEm = null; }
    if (c.tipo === 'apagar') apagando.add(d.id);
    if (c.tipo === 'finalizar') finalizadaEm = d.finalizada === false ? null : isoDe(c.criado);
  }
  const noPc = copia.itens.filter((v) => v.criado > corte && !apagando.has(v.id)).map((v) => ({ ...v, onde: 'pc' }));
  const ids = new Set(noPc.map((v) => v.id));
  const naNuvem = (await db.prepare('select * from pendentes where lista = ? and criado > ? order by criado').bind(lista.chave, corte).all())
    .results.filter((v) => !ids.has(v.id)).map((v) => ({
      id: v.id, nome_completo: v.nome_completo, idade: v.idade, classificacao: v.classificacao,
      telefone: v.telefone, anonimo: v.anonimo, criado: v.criado, onde: 'nuvem',
    }));
  const itens = [...noPc, ...naNuvem].sort((a, b) => b.criado - a.criado);
  return json({ itens, finalizadaEm, pcOnline: Boolean(pc?.visto && Date.now() - pc.visto < PC_ONLINE_MS) });
}

/** Listas de hoje/ontem que têm visitantes (o PC manda a cópia + o que espera na nuvem), para ver as outras listas. */
async function resumoListas({ request, db, pc }) {
  await exigirSessao(request, db, pc);
  const listas = await lerConfig(db, 'listas', {});
  const pend = (await db.prepare('select lista, count(*) as n from pendentes group by lista').all()).results;
  const total = new Map();
  for (const [chave, l] of Object.entries(listas)) total.set(chave, (l.itens || []).filter((v) => v.criado > (l.corte || 0)).length);
  for (const p of pend) total.set(p.lista, (total.get(p.lista) || 0) + p.n);
  const saida = [];
  for (const [chave, n] of total) {
    const [tipo, culto, data] = chave.split('|');
    if (n > 0 && culto && /^\d{4}-\d{2}-\d{2}$/.test(data || '')) saida.push({ tipo, culto, data, total: n });
  }
  saida.sort((a, b) => b.data.localeCompare(a.data) || a.culto.localeCompare(b.culto));
  return json(saida);
}

async function cadastrar({ request, db, pc }) {
  const s = await exigirSessao(request, db, pc);
  const d = await lerJson(request, 8192);
  const lista = lerLista(d);
  const id = String(d.id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new Erro(400, 'Cadastro inválido.');
  const anonimo = d.anonimo ? 1 : 0;
  const nome = anonimo ? null : limpar(d.nome_completo, 120);
  if (!anonimo && (!nome || nome.length < 2)) throw new Erro(400, 'Informe o nome completo ou marque Visitante anônimo.');
  let idade = d.idade === '' || d.idade == null ? null : Number.parseInt(d.idade, 10);
  if (idade !== null && !(idade >= 0 && idade <= 130)) throw new Erro(400, 'Idade inválida.');
  let classificacao = d.classificacao || null;
  if (![null, 'adulto', 'crianca'].includes(classificacao)) throw new Erro(400, 'Classificação inválida.');
  if (!classificacao && idade !== null) classificacao = idade < (pc?.config?.idadeCrianca || 18) ? 'crianca' : 'adulto';
  const telefone = limpar(d.telefone, 20) || null;
  const total = await db.prepare('select count(*) as n from pendentes').first();
  if (total.n > 5000) throw new Erro(503, 'A nuvem está cheia de cadastros esperando o PC. Ligue o programa no PC da projeção.');
  const criado = Date.now();
  const r = await db.prepare(`insert or ignore into pendentes (id, lista, tipo, culto, data, nome_completo, idade, classificacao, telefone, anonimo, aparelho, criado)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, lista.chave, lista.tipo, lista.culto, lista.data, nome, idade, classificacao, telefone, anonimo, s.aparelho, criado).run();
  if (r.meta?.changes) {
    await db.batch([historico(db, 'cadastrou', s.aparelho, await nomeDoAparelho(db, s.aparelho), `${anonimo ? 'Visitante anônimo' : nome} · ${lista.culto}`),
      ...marcar(db, 'lista', 'pc', 'aparelhos')]);
  }
  return json({ id, nome_completo: nome, idade, classificacao, telefone, anonimo, criado, onde: 'nuvem' }, 201);
}

async function apagar({ request, db, pc, id }) {
  const s = await exigirSessao(request, db, pc);
  const p = await db.prepare('select lista, nome_completo, anonimo from pendentes where id = ?').bind(id).first();
  let quem = p ? (p.anonimo ? 'Visitante anônimo' : p.nome_completo) : null;
  const lote = [];
  if (p) {
    lote.push(db.prepare('delete from pendentes where id = ?').bind(id)); // ainda não tinha ido para o PC
  } else {
    const listas = await lerConfig(db, 'listas', {});
    const chave = Object.keys(listas).find((k) => listas[k].itens.some((v) => v.id === id)) || null;
    const v = chave ? listas[chave].itens.find((x) => x.id === id) : null;
    quem = v ? (v.anonimo ? 'Visitante anônimo' : v.nome_completo) : null;
    lote.push(db.prepare('insert into comandos (tipo, lista, dados, criado) values (?, ?, ?, ?)')
      .bind('apagar', chave, JSON.stringify({ id }), Date.now()));
  }
  lote.push(historico(db, 'apagou', s.aparelho, await nomeDoAparelho(db, s.aparelho), quem || 'cadastro'), ...marcar(db, 'lista', 'pc', 'aparelhos'));
  await db.batch(lote);
  return json({ ok: true });
}

async function comandoLista({ request, db, pc }, tipo) {
  await exigirSessao(request, db, pc);
  const d = await lerJson(request, 4096);
  const lista = lerLista(d.lista || d);
  const dados = { lista: { tipo: lista.tipo, culto: lista.culto, data: lista.data } };
  if (tipo === 'finalizar') dados.finalizada = d.finalizada !== false;
  const s = await sessao(request, db, pc);
  const acao = tipo === 'nova' ? 'lista_nova' : (dados.finalizada ? 'finalizou' : 'reabriu');
  await db.batch([
    db.prepare('insert into comandos (tipo, lista, dados, criado) values (?, ?, ?, ?)').bind(tipo, lista.chave, JSON.stringify(dados), Date.now()),
    historico(db, acao, s?.aparelho, s ? await nomeDoAparelho(db, s.aparelho) : null, lista.culto),
    ...marcar(db, 'lista', 'pc', 'aparelhos'),
  ]);
  return json({ ok: true });
}

async function lerChat({ request, db, pc, url }) {
  await exigirSessao(request, db, pc);
  const depois = Number.parseInt(url.searchParams.get('depois') || '0', 10) || 0;
  const linhas = (await db.prepare('select * from chat where id > ? and criado > ? order by id limit 500')
    .bind(depois, Date.now() - GUARDAR_MS).all()).results;
  return json({
    dias: 7,
    mensagens: linhas.map((m) => ({ id: m.id, origem: m.origem, aparelho: m.aparelho, autor: m.autor, texto: m.texto, criado_em: isoDe(m.criado) })),
  });
}

async function enviarChat({ request, db, pc }) {
  const s = await exigirSessao(request, db, pc);
  const d = await lerJson(request, 8192);
  const texto = String(d.texto || '').replace(/\r\n/g, '\n').trim();
  if (!texto) throw new Erro(400, 'Escreva a mensagem.');
  if (texto.length > 1000) throw new Erro(400, 'Mensagem grande demais (máximo 1000 letras).');
  const m = { origem: 'recepcao', aparelho: aparelhoValido(d.aparelho || s.aparelho), autor: limpar(d.autor, 40) || 'Recepção', texto, criado: Date.now() };
  const [r] = await db.batch([
    db.prepare('insert into chat (origem, aparelho, autor, texto, criado, da_nuvem) values (?, ?, ?, ?, ?, 1) returning id')
      .bind(m.origem, m.aparelho, m.autor, m.texto, m.criado),
    ...marcar(db, 'chat', 'pc'),
  ]);
  return json({ id: r.results[0]?.id, ...m, criado_em: isoDe(m.criado) }, 201);
}

// ----------------------------- ajustes pelo celular (administrador) -----------------------------
//
// O celular entra com a senha de ADMINISTRADOR (PBKDF2 calculado no aparelho, igual ao login da recepção;
// a nuvem só compara com o verificador que o PC mandou). Cada mudança vira um "ajuste pendente": o PC
// recebe na próxima sincronização, valida de novo, aplica e devolve "aplicado" ou o motivo da recusa.
// Senhas novas chegam aqui JÁ como hash PBKDF2 (sal novo, gerado no celular) e o hash é apagado da
// nuvem assim que o PC confirma.

const ADMIN_SESSAO_MS = 30 * 60000;   // sessão de administrador no celular: 30 min
const ADMIN_TENTATIVAS_IP = 5;        // senhas de administrador erradas por IP a cada 15 min
const ADMIN_TENTATIVAS_TOTAL = 20;    // e no total (contra tentativa espalhada em muitos IPs)
const AJUSTES_TIPOS = ['config', 'cultos', 'senha_recepcao', 'senha_admin'];
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const versaoAdmin = (admin) => (admin?.verif ? admin.verif.slice(0, 16) : '');

async function sessaoAdmin(request, db) {
  const m = /^([A-Za-z0-9_-]{20,100})$/.exec(request.headers.get('X-Admin') || '');
  if (!m) return null;
  const admin = await lerAdmin(db);
  const hash = await sha256hex(m[1]);
  const s = await db.prepare('select * from sessoes_admin where hash = ? and expira > ?').bind(hash, Date.now()).first();
  if (!s || !versaoAdmin(admin) || s.versao !== versaoAdmin(admin)) return null; // senha de adm trocada: sai
  return { ...s, hash };
}

async function exigirAdmin(request, db, pc) {
  await exigirSessao(request, db, pc); // também precisa estar entrado na recepção
  const s = await sessaoAdmin(request, db);
  if (!s) throw Object.assign(new Erro(401, 'Entre de novo com a senha de administrador.'), { admin: true });
  return s;
}

async function adminEstado({ request, db, pc }) {
  await exigirSessao(request, db, pc);
  const admin = await lerAdmin(db);
  return json({ possivel: Boolean(admin?.verif), sal: admin?.sal || null, iteracoes: admin?.iteracoes || 200000,
    sessao: Boolean(await sessaoAdmin(request, db)) });
}

async function adminLogin({ request, db, pc }) {
  await exigirSessao(request, db, pc);
  const ip = request.headers.get('CF-Connecting-IP') || 'desconhecido';
  const janela = Math.floor(Date.now() / JANELA_MS);
  const t = await db.prepare('insert into tentativas (ip, janela, n) values (?, ?, 1) on conflict(ip, janela) do update set n = n + 1 returning n')
    .bind(`admin:${ip}`, janela).first();
  const total = await db.prepare("select coalesce(sum(n), 0) as n from tentativas where ip like 'admin:%' and janela = ?").bind(janela).first();
  if ((t && t.n > ADMIN_TENTATIVAS_IP) || total.n > ADMIN_TENTATIVAS_TOTAL) throw new Erro(429, 'Muitas tentativas. Espere 15 minutos.');
  const admin = await lerAdmin(db);
  if (!admin?.verif) throw new Erro(409, 'Crie a senha de administrador no PC da projeção primeiro.');
  const d = await lerJson(request, 4096);
  const h = String(d.h || '');
  const rec = await sessao(request, db, pc);
  const quem = rec ? await nomeDoAparelho(db, rec.aparelho) : null;
  if (!/^[0-9a-f]{64}$/.test(h) || !(await iguais(await sha256hex(h), admin.verif))) {
    await db.batch([historico(db, 'admin_errou', rec?.aparelho, quem, localDe(request).cidade), ...marcar(db, 'aparelhos')]);
    await new Promise((r) => setTimeout(r, 700));
    throw new Erro(401, 'Senha de administrador incorreta.');
  }
  const token = tokenAleatorio();
  await db.batch([
    db.prepare('delete from tentativas where ip = ? and janela = ?').bind(`admin:${ip}`, janela),
    db.prepare('insert into sessoes_admin (hash, versao, aparelho, criado, expira) values (?, ?, ?, ?, ?)')
      .bind(await sha256hex(token), versaoAdmin(admin), rec?.aparelho || aparelhoValido(d.aparelho), Date.now(), Date.now() + ADMIN_SESSAO_MS),
    historico(db, 'admin_entrou', rec?.aparelho, quem, null), ...marcar(db, 'aparelhos'),
  ]);
  return json({ token, expiraEm: Date.now() + ADMIN_SESSAO_MS });
}

async function adminSair({ request, db }) {
  const s = await sessaoAdmin(request, db);
  if (s) await db.prepare('delete from sessoes_admin where hash = ?').bind(s.hash).run();
  return json({ ok: true });
}

function validarAjuste(tipo, d) {
  if (!AJUSTES_TIPOS.includes(tipo)) throw new Erro(400, 'Ajuste desconhecido.');
  if (tipo === 'config') {
    const titulo = limpar(d.titulo, 41);
    const dias = Number(d.diasExpirar);
    const idade = Number(d.idadeCrianca);
    if (titulo.length < 1 || titulo.length > 40) throw new Erro(400, 'O título precisa ter de 1 a 40 caracteres.');
    if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw new Erro(400, 'O prazo precisa ser de 1 a 365 dias.');
    if (!Number.isInteger(idade) || idade < 1 || idade > 21) throw new Erro(400, 'A idade de adulto precisa ser de 1 a 21.');
    return { dados: { titulo, diasExpirar: dias, idadeCrianca: idade }, resumo: `Título "${titulo}" · prazo ${dias} dias · adulto a partir de ${idade} anos` };
  }
  if (tipo === 'cultos') {
    if (!Array.isArray(d.cultos) || d.cultos.length > 30) throw new Erro(400, 'Lista de cultos inválida.');
    const vistos = new Set();
    const cultos = d.cultos.map((c, i) => {
      const nome = limpar(c?.nome, 61);
      const dia = Number(c?.dia);
      const hora = String(c?.hora || '');
      if (nome.length < 1 || nome.length > 60) throw new Erro(400, `Culto ${i + 1}: escreva o nome (até 60 letras).`);
      if (nome.toLowerCase() === 'evento') throw new Erro(400, `Culto ${i + 1}: "Evento" já existe como opção fixa.`);
      if (!Number.isInteger(dia) || dia < 0 || dia > 6) throw new Erro(400, `Culto ${i + 1}: escolha o dia da semana.`);
      if (!RE_HORA.test(hora)) throw new Erro(400, `Culto ${i + 1}: horário inválido.`);
      const k = `${nome.toLowerCase()}|${dia}`;
      if (vistos.has(k)) throw new Erro(400, `"${nome}" aparece duas vezes no mesmo dia. Use nomes diferentes.`);
      vistos.add(k);
      return { nome, dia, hora };
    }).sort((a, b) => a.dia - b.dia || a.hora.localeCompare(b.hora));
    return { dados: { cultos }, resumo: `Cultos: ${cultos.length ? cultos.map((c) => `${c.nome} ${c.hora}`).join(', ') : 'nenhum'}` };
  }
  // Senhas: só o hash PBKDF2 (sal novo do celular) — a senha não sai do aparelho
  if (!/^[0-9a-f]{32}$/.test(String(d.sal || '')) || !/^[0-9a-f]{64}$/.test(String(d.hash || ''))) throw new Erro(400, 'Senha inválida.');
  return { dados: { sal: d.sal, hash: d.hash }, resumo: tipo === 'senha_recepcao' ? 'Senha da recepção trocada' : 'Senha de administrador trocada' };
}

async function adminListar({ request, db, pc }) {
  await exigirAdmin(request, db, pc);
  const linhas = (await db.prepare('select id, tipo, dados, resumo, estado, mensagem, criado, aplicado from ajustes order by id desc limit 30').all()).results;
  const pendentes = {};
  for (const l of linhas) {
    if (l.estado === 'pendente' && !pendentes[l.tipo] && !l.tipo.startsWith('senha')) pendentes[l.tipo] = JSON.parse(l.dados);
  }
  return json({
    pcOnline: Boolean(pc?.visto && Date.now() - pc.visto < PC_ONLINE_MS),
    pcVistoHa: pc?.visto ? Math.round((Date.now() - pc.visto) / 1000) : null,
    atual: {
      titulo: pc?.config?.titulo || 'Boas-Vindas', cultos: pc?.config?.cultos || [],
      idadeCrianca: pc?.config?.idadeCrianca || 18, diasExpirar: pc?.config?.diasExpirar || null,
    },
    pendentes,
    historico: linhas.map((l) => ({ id: l.id, tipo: l.tipo, resumo: l.resumo, estado: l.estado, mensagem: l.mensagem,
      criado: l.criado, aplicado: l.aplicado })),
  });
}

async function adminAjustar({ request, db, pc }) {
  const s = await exigirAdmin(request, db, pc);
  const d = await lerJson(request, 16 * 1024);
  const tipo = String(d.tipo || '');
  const { dados, resumo } = validarAjuste(tipo, d.dados || {});
  const n = await db.prepare("select count(*) as n from ajustes where estado = 'pendente'").first();
  if (n.n >= 50) throw new Erro(503, 'Muitos ajustes esperando o PC. Ligue o programa no PC da projeção.');
  const agora = Date.now();
  // Um ajuste novo do mesmo tipo substitui o que ainda não chegou ao PC (o PC aplica só o último)
  const [, r] = await db.batch([
    db.prepare("update ajustes set estado = 'substituido', dados = '{}', aplicado = ? where tipo = ? and estado = 'pendente'").bind(agora, tipo),
    db.prepare('insert into ajustes (tipo, dados, resumo, aparelho, criado) values (?, ?, ?, ?, ?) returning id')
      .bind(tipo, JSON.stringify(dados), resumo, s.aparelho || '', agora),
    historico(db, 'ajuste', s.aparelho, await nomeDoAparelho(db, s.aparelho), resumo),
    ...marcar(db, 'ajustes', 'pc', 'aparelhos'),
  ]);
  return json({ ok: true, id: r.results[0]?.id, estado: 'pendente', pcOnline: Boolean(pc?.visto && agora - pc.visto < PC_ONLINE_MS) }, 201);
}

const TEXTO_HIST = {
  entrou: 'entrou', saiu: 'saiu', senha_errada: 'errou a senha da recepção', cadastrou: 'cadastrou', apagou: 'apagou',
  finalizou: 'finalizou a recepção', reabriu: 'reabriu a recepção', lista_nova: 'começou uma lista nova',
  admin_entrou: 'entrou nos ajustes', admin_errou: 'errou a senha de administrador', ajuste: 'mudou um ajuste',
  ajuste_aplicado: 'aplicou um ajuste', ajuste_recusado: 'recusou um ajuste', desconectado: 'foi desconectado',
  pc_ligou: 'ligou', chegaram_pc: 'recebeu',
};
const DO_PC = new Set(['ajuste_aplicado', 'ajuste_recusado', 'pc_ligou', 'chegaram_pc']);

/** Ajustes › Aparelhos: quem está online agora, todos os aparelhos que entraram e o histórico de 24 h. */
async function adminAparelhos({ request, db, pc }) {
  await exigirAdmin(request, db, pc);
  const agora = Date.now();
  const [aps, pres, sess, hist] = await db.batch([
    db.prepare('select * from aparelhos where ultimo > ? order by ultimo desc limit 100').bind(agora - APARELHO_GUARDAR_MS),
    db.prepare('select * from presenca where visto > ?').bind(agora - ONLINE_MS),
    db.prepare('select aparelho, count(*) as n from sessoes where expira > ? group by aparelho').bind(agora),
    db.prepare('select * from historico where criado > ? order by id desc limit 300').bind(agora - HISTORICO_MS),
  ]);
  const online = new Map(pres.results.map((p) => [p.aparelho, p]));
  const conectado = new Set(sess.results.map((x) => x.aparelho));
  const listaDe = (t) => { try { const l = JSON.parse(t); return l ? `${l.tipo === 'evento' ? 'Evento: ' : ''}${l.culto}` : null; } catch { return null; } };
  const locais = (pc?.presencaLocal || []).filter(() => pc?.visto && agora - pc.visto < PC_ONLINE_MS);
  return json({
    agora,
    pcOnline: Boolean(pc?.visto && agora - pc.visto < PC_ONLINE_MS),
    online: [
      ...pres.results.map((p) => {
        const a = aps.results.find((x) => x.aparelho === p.aparelho);
        return { aparelho: p.aparelho, nome: a?.nome || p.nome, tipo: a?.tipo || null, cidade: a?.cidade || null,
          lista: listaDe(p.lista), desde: p.desde, via: 'internet' };
      }),
      ...locais.map((p) => ({ aparelho: `rede:${p.aparelho}`, nome: p.nome, tipo: p.tipo || null, cidade: 'Rede da igreja',
        lista: p.lista || null, desde: agora - (p.haS || 0) * 1000, via: 'rede' })),
    ],
    aparelhos: aps.results.map((a) => ({ aparelho: a.aparelho, nome: a.nome, tipo: a.tipo, cidade: a.cidade, operadora: a.operadora,
      primeiro: a.primeiro, ultimo: a.ultimo, online: online.has(a.aparelho), conectado: conectado.has(a.aparelho) })),
    historico: hist.results.map((h) => ({ id: h.id, criado: h.criado, tipo: h.tipo, texto: TEXTO_HIST[h.tipo] || h.tipo,
      nome: DO_PC.has(h.tipo) ? `PC ${h.nome || ''}`.trim() : h.nome, aparelho: h.aparelho, detalhe: h.detalhe })),
  });
}

/** Tira um aparelho da recepção (e dos ajustes): ele precisa da senha de novo. */
async function adminDesconectar({ request, db, pc }) {
  const s = await exigirAdmin(request, db, pc);
  const d = await lerJson(request, 4096);
  const alvo = aparelhoValido(d.aparelho);
  if (alvo === 'desconhecido') throw new Erro(400, 'Aparelho inválido.');
  if (alvo === s.aparelho) throw new Erro(400, 'Este é o seu aparelho: use "Sair deste celular" no menu.');
  const nome = await nomeDoAparelho(db, alvo);
  await db.batch([
    db.prepare('delete from sessoes where aparelho = ?').bind(alvo),
    db.prepare('delete from sessoes_admin where aparelho = ?').bind(alvo),
    db.prepare('delete from presenca where aparelho = ?').bind(alvo),
    historico(db, 'desconectado', alvo, nome, `pelo administrador ${(await nomeDoAparelho(db, s.aparelho)) || ''}`.trim()),
    ...marcar(db, 'aparelhos'),
  ]);
  return json({ ok: true });
}

async function eventosCelular({ request, db, pc }) {
  const s = await exigirSessao(request, db, pc);
  return aoVivo(db, async () => Boolean(await db.prepare('select 1 as ok from sessoes where hash = ? and expira > ?').bind(s.hash, Date.now()).first()));
}

// ----------------------------- PCs: vínculo, autenticação e PC principal -----------------------------

const PRINCIPAL_MS = 30000;     // o PC principal "segura" a vez por 30 s depois do último contato
const PEDIDO_MS = 24 * 3600000; // código de vínculo vale 24 h
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O e 1/I

function codigoNovo() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return [...b].map((x) => LETRAS[x % LETRAS.length]).join('');
}

const pcIdValido = (x) => (/^[A-Za-z0-9-]{16,64}$/.test(String(x || '')) ? String(x) : null);

async function registrarFalhaPc(db, request, pcId, motivo, chave) {
  const ua = request.headers.get('User-Agent') || '';
  await db.batch([
    db.prepare('insert into pc_falhas (criado, ip, pc_id, nome, versao, motivo, chave_sha) values (?, ?, ?, ?, ?, ?, ?)')
      .bind(Date.now(), request.headers.get('CF-Connecting-IP') || '', pcId || '', limpar(request.headers.get('X-PC-Nome'), 40),
        limpar(ua, 60), motivo, chave ? (await sha256hex(chave)).slice(0, 10) : ''),
    db.prepare('delete from pc_falhas where id not in (select id from pc_falhas order by id desc limit 100)'),
  ]);
}

/** Quem é o PC: token próprio (vinculado) ou a chave mestra CHAVE_PC (instalações antigas). */
async function autenticarPc(request, db, env) {
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '');
  const chave = m ? m[1].trim() : '';
  const pcId = pcIdValido(request.headers.get('X-PC-Id'));
  if (chave && pcId) {
    const row = await db.prepare('select * from pcs where id = ? and aprovado = 1 and token_hash is not null').bind(pcId).first();
    if (row && (await iguais(await sha256hex(chave), row.token_hash))) return { pcId, nome: row.nome };
  }
  const mestra = String(env.CHAVE_PC || '').trim();
  if (chave && mestra.length >= 32 && (await iguais(chave, mestra))) return { pcId: pcId || 'legado', nome: null, mestra: true };
  await registrarFalhaPc(db, request, pcId, chave ? 'chave' : 'sem-chave', chave);
  await new Promise((r) => setTimeout(r, 400));
  const e = new Erro(401, 'Este PC não está ligado à nuvem (chave diferente). Ligue de novo pelo Painel › Celulares pela internet.');
  e.vincular = true;
  throw e;
}

async function lerAdmin(db) { return lerConfig(db, 'admin', null); }

/** O PC pede para se ligar. Sem senha: recebe um código para um PC já ligado aprovar.
 *  Com a senha de administrador (h = PBKDF2 calculado no PC com o sal da nuvem): liga na hora. */
async function vincularPc({ request, db }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'desconhecido';
  const d = await lerJson(request, 4096);
  const pcId = pcIdValido(d.pcId);
  if (!pcId) throw new Erro(400, 'PC inválido.');
  const nome = limpar(d.nome, 40) || 'PC';
  const agora = Date.now();
  const admin = await lerAdmin(db);
  let row = await db.prepare('select * from pcs where id = ?').bind(pcId).first();

  const entregarToken = async () => {
    const token = tokenAleatorio();
    await db.prepare(`insert into pcs (id, nome, token_hash, aprovado, criado, visto, ip, versao) values (?, ?, ?, 1, ?, ?, ?, ?)
      on conflict(id) do update set nome = excluded.nome, token_hash = excluded.token_hash, aprovado = 1, codigo = null,
      pedido_em = null, visto = excluded.visto, ip = excluded.ip, versao = excluded.versao`)
      .bind(pcId, nome, await sha256hex(token), agora, agora, ip, limpar(d.versao, 20)).run();
    return json({ token, nome });
  };

  if (d.h) {
    const janela = Math.floor(agora / JANELA_MS);
    const t = await db.prepare('insert into tentativas (ip, janela, n) values (?, ?, 1) on conflict(ip, janela) do update set n = n + 1 returning n')
      .bind(`vinculo:${ip}`, janela).first();
    const total = await db.prepare("select coalesce(sum(n), 0) as n from tentativas where ip like 'vinculo:%' and janela >= ?").bind(janela - 3).first();
    if ((t && t.n > 6) || total.n > 30) throw new Erro(429, 'Muitas tentativas. Espere 15 minutos.');
    if (!admin?.verif) throw new Erro(409, 'Ainda não há senha de administrador na nuvem. Use o código de vínculo.');
    if (!/^[0-9a-f]{64}$/.test(String(d.h)) || !(await iguais(await sha256hex(String(d.h)), admin.verif))) {
      await new Promise((r) => setTimeout(r, 600));
      throw new Erro(401, 'Senha de administrador incorreta (use a do PC principal).');
    }
    return entregarToken();
  }

  // Já aprovado por outro PC e esperando o token? Confere o código e entrega.
  if (row && row.aprovado === 1 && !row.token_hash) {
    // O PC reiniciou depois de aprovado e esqueceu o código: devolve o mesmo código para ele buscar o token
    if (String(d.codigo || '') !== String(row.codigo || '')) {
      return json({ pendente: true, codigo: row.codigo, adminSal: admin?.sal || null, iteracoes: admin?.iteracoes || 200000 });
    }
    return entregarToken();
  }
  // Pedido novo (ou renovado): o PC mostra o código; um PC já ligado aprova. Um PC que perdeu o token
  // e pede de novo precisa ser aprovado de novo (o token antigo deixa de valer).
  const vale = row && row.aprovado === 0 && row.codigo && agora - (row.pedido_em || 0) < PEDIDO_MS;
  const codigo = vale ? row.codigo : codigoNovo();
  await db.prepare(`insert into pcs (id, nome, aprovado, codigo, pedido_em, criado, ip, versao) values (?, ?, 0, ?, ?, ?, ?, ?)
    on conflict(id) do update set nome = excluded.nome, codigo = excluded.codigo, pedido_em = excluded.pedido_em,
    ip = excluded.ip, versao = excluded.versao, aprovado = 0, token_hash = null`)
    .bind(pcId, nome, codigo, vale ? row.pedido_em : agora, agora, ip, limpar(d.versao, 20)).run();
  row = { codigo };
  return json({ pendente: true, codigo: row.codigo, adminSal: admin?.sal || null, iteracoes: admin?.iteracoes || 200000 });
}

/** Um PC já ligado aprova, recusa ou desliga outro PC. */
async function gerenciarPc({ request, db, env }, acao) {
  const quem = await autenticarPc(request, db, env);
  const d = await lerJson(request, 4096);
  const alvo = pcIdValido(d.pcId);
  if (!alvo) throw new Erro(400, 'PC inválido.');
  if (acao === 'aprovar') {
    const r = await db.prepare('update pcs set aprovado = 1, token_hash = null where id = ? and codigo = ? and aprovado = 0')
      .bind(alvo, String(d.codigo || '')).run();
    if (!r.meta?.changes) throw new Erro(404, 'Pedido não encontrado (o código mudou?).');
  } else {
    if (alvo === quem.pcId) throw new Erro(400, 'Não dá para desligar o próprio PC por aqui.');
    await db.prepare('delete from pcs where id = ?').bind(alvo).run();
  }
  return json({ ok: true });
}

// ----------------------------- rota do PC -----------------------------

async function sincronizarPc({ request, db, env, pc }) {
  const quem = await autenticarPc(request, db, env);
  const d = await lerJson(request, 3 * 1024 * 1024);
  const agora = Date.now();
  const lote = [];
  const nomePc = limpar(d.pc?.nome, 40) || quem.nome || 'PC';
  if (quem.pcId !== 'legado') {
    lote.push(db.prepare('update pcs set visto = ?, ip = ?, versao = ?, nome = ? where id = ?')
      .bind(agora, request.headers.get('CF-Connecting-IP') || '', limpar(d.pc?.versaoApp, 20), nomePc, quem.pcId));
  }

  // Só um PC por vez recebe os cadastros: o que estiver ligado (o outro espera e assume sozinho depois)
  const ativo = await lerConfig(db, 'ativo', null);
  if (ativo && ativo.pcId !== quem.pcId && agora - ativo.visto < PRINCIPAL_MS && !d.assumir) {
    if (lote.length) await db.batch(lote);
    return json({ ok: true, espera: true, ativo: { nome: ativo.nome, vistoHa: Math.round((agora - ativo.visto) / 1000) } });
  }
  if (!ativo || agora - ativo.visto > PC_ONLINE_MS) lote.push(historico(db, 'pc_ligou', null, nomePc, limpar(d.pc?.versaoApp, 20)), ...marcar(db, 'aparelhos'));
  lote.push(gravarConfig(db, 'ativo', { pcId: quem.pcId, nome: nomePc, visto: agora }));
  if (d.admin && /^[0-9a-f]{64}$/.test(d.admin.verif || '') && /^[0-9a-f]{8,64}$/.test(d.admin.sal || '')) {
    lote.push(gravarConfig(db, 'admin', { sal: d.admin.sal, verif: d.admin.verif, iteracoes: Number(d.admin.iteracoes) || 200000 }));
  }

  // 1) O que o PC confirmou ter gravado na vez anterior sai da nuvem
  const confVis = idsValidos(d.confirmar?.visitantes, /^[0-9a-f-]{36}$/);
  const confCmd = idsValidos(d.confirmar?.comandos, /^\d+$/).map(Number);
  const confChat = idsValidos(d.confirmar?.chat, /^\d+$/).map(Number);
  if (confVis.length) {
    lote.push(db.prepare(`delete from pendentes where id in (${marcas(confVis.length)})`).bind(...confVis));
    lote.push(historico(db, 'chegaram_pc', null, nomePc, `${confVis.length} cadastro(s) da nuvem`), ...marcar(db, 'lista', 'aparelhos'));
  }
  if (confCmd.length) lote.push(...marcar(db, 'lista'));
  if (confCmd.length) lote.push(db.prepare(`delete from comandos where id in (${marcas(confCmd.length)})`).bind(...confCmd));
  if (confChat.length) lote.push(db.prepare(`update chat set entregue_pc = 1 where id in (${marcas(confChat.length)})`).bind(...confChat));
  // Ajustes que o PC aplicou (ou recusou). O hash das senhas sai da nuvem aqui.
  for (const r of (Array.isArray(d.ajustesResultado) ? d.ajustesResultado : []).slice(0, 50)) {
    const id = Number(r?.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    // histórico antes do update (o update tira o "pendente" que o select procura)
    lote.push(db.prepare(`insert into historico (criado, tipo, aparelho, nome, detalhe)
      select ?, ?, null, ?, resumo || case when ? is null then '' else ' · ' || ? end from ajustes where id = ? and estado = 'pendente'`)
      .bind(agora, r.ok ? 'ajuste_aplicado' : 'ajuste_recusado', nomePc, r.ok ? null : limpar(r.erro, 120), r.ok ? null : limpar(r.erro, 120), id));
    lote.push(db.prepare(`update ajustes set estado = ?, mensagem = ?, aplicado = ?,
      dados = case when tipo like 'senha%' then '{}' else dados end where id = ? and estado = 'pendente'`)
      .bind(r.ok ? 'aplicado' : 'recusado', r.ok ? null : limpar(r.erro, 200), agora, id));
    lote.push(...marcar(db, 'ajustes', 'aparelhos'));
  }

  // 2) Situação do PC (e a senha da recepção como verificador)
  const novoPc = {
    visto: agora,
    pc: { nome: limpar(d.pc?.nome, 40), ip: limpar(d.pc?.ip, 45), porta: Number(d.pc?.porta) || 8080, versaoApp: limpar(d.pc?.versaoApp, 20) },
    config: {
      titulo: limpar(d.config?.titulo, 60) || 'Boas-Vindas',
      cultos: (Array.isArray(d.config?.cultos) ? d.config.cultos : []).slice(0, 30)
        .map((c) => ({ nome: limpar(c.nome, 60), dia: Number(c.dia), hora: limpar(c.hora, 5) })),
      idadeCrianca: Number(d.config?.idadeCrianca) || 18,
      diasExpirar: Number(d.config?.diasExpirar) || null,
    },
    senha: d.senha && /^[0-9a-f]{64}$/.test(d.senha.verif || '') && /^[0-9a-f]{8,64}$/.test(d.senha.sal || '')
      ? { sal: d.senha.sal, verif: d.senha.verif, iteracoes: Number(d.senha.iteracoes) || 200000, numerica: d.senha.numerica !== false } : null,
    finalizadas: d.finalizadas && typeof d.finalizadas === 'object' ? d.finalizadas : {},
    // Celulares ligados pela rede da igreja (o PC conta): aparecem em Ajustes › Online agora
    presencaLocal: (Array.isArray(d.presencaLocal) ? d.presencaLocal : []).slice(0, 30).map((p) => ({
      aparelho: aparelhoValido(p?.aparelho), nome: limpar(p?.nome, 40) || 'Celular', lista: limpar(p?.lista, 70) || null,
      tipo: limpar(p?.tipo, 60) || null, haS: Math.max(0, Number(p?.haS) || 0) })),
  };
  const locaisAntes = JSON.stringify((pc?.presencaLocal || []).map((p) => [p.aparelho, p.nome, p.lista]));
  if (locaisAntes !== JSON.stringify(novoPc.presencaLocal.map((p) => [p.aparelho, p.nome, p.lista]))) lote.push(...marcar(db, 'aparelhos'));
  lote.push(gravarConfig(db, 'pc', novoPc));
  if (d.listas && typeof d.listas === 'object') lote.push(gravarConfig(db, 'listas', d.listas), ...marcar(db, 'lista'));

  // 3) Mensagens feitas no PC (Studio e celulares da rede local) vão para os celulares da nuvem
  let chatAte = 0;
  for (const c of (Array.isArray(d.chat) ? d.chat : []).slice(0, 200)) {
    const localId = Number(c.localId) || 0;
    if (!localId) continue;
    chatAte = Math.max(chatAte, localId);
    lote.push(db.prepare(`insert or ignore into chat (origem, aparelho, autor, texto, criado, local_id, entregue_pc)
      values (?, ?, ?, ?, ?, ?, 1)`).bind(c.origem === 'studio' ? 'studio' : 'recepcao', aparelhoValido(c.aparelho),
      limpar(c.autor, 40) || 'Studio', String(c.texto || '').slice(0, 1000), Number(c.criado) || agora, localId));
  }
  if (chatAte) lote.push(...marcar(db, 'chat'));

  // 4) Limpeza (tudo some em 7 dias)
  lote.push(db.prepare('delete from pendentes where criado < ?').bind(agora - GUARDAR_MS));
  lote.push(db.prepare('delete from comandos where criado < ?').bind(agora - GUARDAR_MS));
  lote.push(db.prepare('delete from chat where criado < ?').bind(agora - GUARDAR_MS));
  lote.push(db.prepare('delete from sessoes where expira < ?').bind(agora));
  lote.push(db.prepare('delete from sessoes_admin where expira < ?').bind(agora));
  lote.push(db.prepare("update ajustes set estado = 'expirado', dados = '{}' where estado = 'pendente' and criado < ?").bind(agora - GUARDAR_MS));
  lote.push(db.prepare('delete from ajustes where criado < ?').bind(agora - 30 * DIA));
  lote.push(db.prepare('delete from historico where criado < ?').bind(agora - HISTORICO_MS));
  lote.push(db.prepare('delete from aparelhos where ultimo < ?').bind(agora - APARELHO_GUARDAR_MS));
  lote.push(db.prepare('delete from presenca where visto < ?').bind(agora - 3600000));
  lote.push(db.prepare('delete from tentativas where janela < ?').bind(Math.floor(agora / JANELA_MS) - 4));
  await db.batch(lote);

  // 5) O que o PC precisa gravar
  const [vis, cmds, chat, pres, pedidos, ligados, ajs] = await db.batch([
    db.prepare('select * from pendentes order by criado limit 200'),
    db.prepare('select * from comandos order by id limit 200'),
    db.prepare('select * from chat where da_nuvem = 1 and entregue_pc = 0 order by id limit 200'),
    db.prepare('select * from presenca where visto > ?').bind(agora - 30000),
    db.prepare('select id, nome, codigo, pedido_em from pcs where aprovado = 0 and pedido_em > ? order by pedido_em').bind(agora - PEDIDO_MS),
    db.prepare('select id, nome, visto, versao from pcs where aprovado = 1 order by visto desc limit 20'),
    db.prepare("select id, tipo, dados, criado from ajustes where estado = 'pendente' order by id limit 20"),
  ]);
  return json({
    ok: true,
    agora,
    chatRecebidoAte: chatAte,
    visitantes: vis.results.map((v) => ({
      id: v.id, tipo: v.tipo, culto: v.culto, data: v.data, nome_completo: v.nome_completo, idade: v.idade,
      classificacao: v.classificacao, telefone: v.telefone, anonimo: v.anonimo, aparelho: v.aparelho, criado: v.criado,
    })),
    comandos: cmds.results.map((c) => ({ id: c.id, tipo: c.tipo, dados: JSON.parse(c.dados), criado: c.criado })),
    chat: chat.results.map((m) => ({ id: m.id, aparelho: m.aparelho, autor: m.autor, texto: m.texto, criado: m.criado })),
    presenca: pres.results.map((p) => ({ aparelho: p.aparelho, nome: p.nome, lista: p.lista ? JSON.parse(p.lista) : null, vistoHa: Math.round((agora - p.visto) / 1000) })),
    pedidos: pedidos.results.map((x) => ({ pcId: x.id, nome: x.nome, codigo: x.codigo, pedidoHa: Math.round((agora - x.pedido_em) / 1000) })),
    pcs: ligados.results.map((x) => ({ pcId: x.id, nome: x.nome, versao: x.versao, vistoHa: x.visto ? Math.round((agora - x.visto) / 1000) : null, este: x.id === quem.pcId })),
    ajustes: ajs.results.map((a) => ({ id: a.id, tipo: a.tipo, dados: JSON.parse(a.dados), criado: a.criado })),
    principal: true,
  });
}

// ----------------------------- roteador -----------------------------

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const caminho = url.pathname.replace(/\/+$/, '');
  const metodo = request.method;
  try {
    if (!env.DB) throw new Erro(503, 'Falta ligar o banco D1 (binding "DB") no Cloudflare (wrangler.toml).');
    // Só as páginas deste site usam a API pelo navegador (o PC não manda Origin)
    const origem = request.headers.get('Origin');
    if (origem && origem !== url.origin) throw new Erro(403, 'Origem não permitida.');
    const db = env.DB;
    await garantirTabelas(db);
    const pc = await lerConfig(db, 'pc', null);
    const c = { request, env, db, pc, url };

    if (caminho === '/api/pc/sincronizar' && metodo === 'POST') return await sincronizarPc(c);
    if (caminho === '/api/pc/vincular' && metodo === 'POST') return await vincularPc(c);
    if (caminho === '/api/pc/aprovar' && metodo === 'POST') return await gerenciarPc(c, 'aprovar');
    if (caminho === '/api/pc/remover' && metodo === 'POST') return await gerenciarPc(c, 'remover');
    if (caminho === '/api/estado' && metodo === 'GET') return await estado(c);
    if (caminho === '/api/login' && metodo === 'POST') return await login(c);
    if (caminho === '/api/sair' && metodo === 'POST') return await sair(c);
    if (caminho === '/api/presenca' && metodo === 'POST') return await presenca(c);
    if (caminho === '/api/visitantes' && metodo === 'GET') return await listarVisitantes(c);
    if (caminho === '/api/visitantes' && metodo === 'POST') return await cadastrar(c);
    const mId = /^\/api\/visitantes\/([0-9a-f-]{36})$/.exec(caminho);
    if (mId && metodo === 'DELETE') return await apagar({ ...c, id: mId[1] });
    if (caminho === '/api/finalizar' && metodo === 'POST') return await comandoLista(c, 'finalizar');
    if (caminho === '/api/nova' && metodo === 'POST') return await comandoLista(c, 'nova');
    if (caminho === '/api/chat' && metodo === 'GET') return await lerChat(c);
    if (caminho === '/api/chat' && metodo === 'POST') return await enviarChat(c);
    if (caminho === '/api/admin/estado' && metodo === 'GET') return await adminEstado(c);
    if (caminho === '/api/admin/login' && metodo === 'POST') return await adminLogin(c);
    if (caminho === '/api/admin/sair' && metodo === 'POST') return await adminSair(c);
    if (caminho === '/api/admin/ajustes' && metodo === 'GET') return await adminListar(c);
    if (caminho === '/api/admin/ajustes' && metodo === 'POST') return await adminAjustar(c);
    if (caminho === '/api/admin/aparelhos' && metodo === 'GET') return await adminAparelhos(c);
    if (caminho === '/api/admin/desconectar' && metodo === 'POST') return await adminDesconectar(c);
    if (caminho === '/api/identificar' && metodo === 'POST') return await identificar(c);
    if (caminho === '/api/listas' && metodo === 'GET') return await resumoListas(c);
    if (caminho === '/api/eventos' && metodo === 'GET') return await eventosCelular(c);
    if (caminho === '/api/pc/eventos' && metodo === 'GET') { await autenticarPc(request, db, env); return aoVivo(db); }
    throw new Erro(404, 'Não encontrado.');
  } catch (e) {
    if (e instanceof Erro) return json({ erro: e.message, ...(e.vincular ? { vincular: true } : {}), ...(e.admin ? { admin: true } : {}) }, e.status);
    console.error(e);
    return json({ erro: 'Erro na nuvem. Tente de novo.' }, 500);
  }
}
