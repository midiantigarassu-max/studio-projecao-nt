// =====================================================================
//  tela.js — TELA DE PROJEÇÃO: camada nativa (instalar, abrir, fechar),
//  monitores conectados (mapa + lista), identificar telas, modo da
//  janela e proporção da pré-visualização.
// =====================================================================

import { E, ao, alterar, api, emitir } from './estado.js';
import { $, h, ligarSegmento, marcarSegmento } from './dom.js';
import { icone } from './icones.js';
import { toast } from '../utils.js';

let telas = [];
let escolhida = null;
let comando = async () => {};

export function telasConhecidas() { return { telas, escolhida }; }

export function iniciarTela(opcoes) {
  comando = opcoes.comando;
  $('tela-abrir').addEventListener('click', () => comando(E.camada.conectada || E.camada.modo ? 'reabrir' : 'abrir'));
  $('tela-fechar').addEventListener('click', () => comando('fechar'));
  $('tela-identificar').addEventListener('click', async () => {
    const r = await comando('identificar');
    if (r) toast('Olhe para os monitores: cada um mostra o seu número');
  });
  $('telas-atualizar').addEventListener('click', () => carregarTelas(true));
  $('camada-instalar-btn').addEventListener('click', async () => {
    try {
      const r = await api('/api/projecao/camada/instalar', {});
      toast(r.mensagem, r.ok ? 'ok' : 'erro');
    } catch (e) { toast(e.message, 'erro'); }
  });

  ligarSegmento($('modo-janela'), (v) => escolherTela(undefined, v === 'janela'));
  ligarSegmento($('proporcao'), (v) => alterar((p) => { p.prefs.proporcao = v; }, { rotulo: 'proporção' }));

  iniciarLink();
  ao('tudo', () => { renderizarCamada(); carregarTelas(); renderizarPrefs(); renderizarLink(); });
  ao('link', async () => {
    try { E.links = (await api('/api/projecao/estado')).links; renderizarLink(); } catch { /* */ }
  });
  ao('projeto', () => { renderizarPrefs(); renderizarComandosUrl(); });
  ao('camada', () => { renderizarCamada(); carregarTelas(); });
  ao('telas', () => { carregarTelas(); renderizarComandosUrl(); requestAnimationFrame(mostrarFimDasUrls); });
}

function renderizarPrefs() {
  if (!E.projeto) return;
  marcarSegmento($('modo-janela'), E.projeto.prefs.modoJanela ? 'janela' : 'cheia');
  marcarSegmento($('proporcao'), E.projeto.prefs.proporcao);
}

export async function carregarTelas() {
  try {
    const d = await api('/api/projecao/telas');
    telas = d.telas;
    escolhida = d.escolhida;
    renderizarTelas();
    emitir('telasCarregadas', d);
  } catch { /* sem conexão: tenta depois */ }
}

async function escolherTela(chave, modoJanela) {
  const corpo = {};
  corpo.chave = chave === undefined ? (E.projeto.prefs.monitor ? E.projeto.prefs.monitor.chave : 'auto') : chave;
  if (modoJanela !== undefined) corpo.modoJanela = modoJanela;
  try {
    await api('/api/projecao/telas/escolher', corpo);
    if (chave !== undefined) toast('✓ Monitor da projeção escolhido');
  } catch (e) {
    toast(e.message, 'erro');
  }
}

function renderizarTelas() {
  const pref = E.projeto?.prefs.monitor;
  // Mapa proporcional, igual ao de Configurações › Tela do Windows
  const mapa = $('mapa-telas');
  mapa.replaceChildren();
  if (telas.length) {
    const minX = Math.min(...telas.map((t) => t.x));
    const minY = Math.min(...telas.map((t) => t.y));
    const maxX = Math.max(...telas.map((t) => t.x + t.largura));
    const maxY = Math.max(...telas.map((t) => t.y + t.altura));
    const W = mapa.clientWidth || 500;
    const H = 150;
    const esc = Math.min((W - 30) / (maxX - minX), (H - 24) / (maxY - minY));
    const ox = (W - (maxX - minX) * esc) / 2;
    const oy = (H - (maxY - minY) * esc) / 2;
    for (const t of telas) {
      mapa.append(h('button', {
        type: 'button', class: `op-mapa-tela${t.chave === escolhida ? ' escolhida' : ''}${t.principal ? ' principal' : ''}`,
        style: { left: `${ox + (t.x - minX) * esc + 2}px`, top: `${oy + (t.y - minY) * esc + 2}px`, width: `${t.largura * esc - 4}px`, height: `${t.altura * esc - 4}px` },
        title: `${t.rotulo} · ${t.largura}×${t.altura}${t.principal ? ' · principal' : ''}`,
        onclick: () => escolherTela(t.chave),
      }, String(t.indice), h('small', {}, `${t.largura}×${t.altura}`)));
    }
  }

  const lista = $('lista-telas');
  const auto = h('button', {
    type: 'button', class: 'op-tela-opcao', role: 'radio', 'aria-checked': String(!pref),
    onclick: () => escolherTela('auto'),
  }, h('span', { html: icone('identificar') }), h('b', {}, 'Automático'), h('small', {}, 'Primeiro monitor que não é o principal'));
  lista.replaceChildren(auto, ...telas.map((t) => h('button', {
    type: 'button', class: 'op-tela-opcao', role: 'radio', 'aria-checked': String(Boolean(pref) && t.chave === escolhida),
    onclick: () => escolherTela(t.chave),
  },
  h('span', { html: icone('monitor') }),
  h('b', {}, `Monitor ${t.indice}${t.rotulo && !/^Tela$/.test(t.rotulo) ? ` · ${t.rotulo}` : ''}`),
  h('small', {}, `${t.largura}×${t.altura}${t.escala && t.escala !== 1 ? ` · escala ${Math.round(t.escala * 100)}%` : ''}${t.principal ? ' · principal (Windows)' : ''}${t.chave === escolhida ? ' · ✓ projeção' : ''}`))));

  const alerta = $('telas-alerta');
  if (telas.length === 1 && !telas[0].origem?.startsWith('gener')) {
    alerta.hidden = false;
    alerta.textContent = 'Só um monitor ativo. Ligue o projetor e use Windows + P › Estender (ou teste com "Janela de teste").';
  } else if (telas.length && telas[0].origem === 'generico') {
    alerta.hidden = false;
    alerta.textContent = 'Não deu para ler os monitores. A projeção usará a tela principal.';
  } else {
    alerta.hidden = true;
  }
}

function renderizarCamada() {
  const c = E.camada || {};
  const cartao = $('camada-cartao');
  let estado;
  let titulo;
  let texto;
  if (c.conectada) {
    estado = 'ok';
    titulo = 'Projeção conectada';
    const t = c.tela;
    texto = t ? `${t.rotulo || 'Monitor'} · ${t.largura}×${t.altura}${t.modoJanela ? ' · janela de teste' : ''} · ${t.visivel ? 'aparecendo' : 'invisível até projetar'}` : 'Conectada.';
  } else if (c.modo === 'navegador') {
    estado = 'alerta';
    titulo = 'Projeção no navegador';
    texto = 'Fundo preto, sem transparência. Instale a camada para ficar por cima de outros programas.';
  } else if (c.instalada) {
    estado = '';
    titulo = 'Projeção fechada';
    texto = 'Clique em Abrir. Ela só aparece quando houver algo projetado.';
  } else if (c.instalando) {
    estado = 'alerta';
    titulo = 'Instalando a camada…';
    texto = 'Uma vez só. Pode levar alguns minutos.';
  } else {
    estado = 'alerta';
    titulo = 'Camada não instalada';
    texto = c.navegadorCompativel
      ? 'Sem ela, a projeção abre no Chrome/Edge, sem transparência.'
      : 'Sem ela e sem Chrome/Edge, não há como projetar.';
  }
  cartao.dataset.estado = estado;
  $('camada-titulo').textContent = titulo;
  $('camada-texto').textContent = texto;
  $('tela-abrir').querySelector('span').textContent = c.conectada || c.modo ? 'Reabrir' : 'Abrir';

  const inst = $('camada-instalar');
  inst.hidden = Boolean(c.instalada);
  if (!c.instalada) {
    const passos = c.windows === false ? [] : [];
    if (!c.node) {
      passos.push(h('li', {}, 'Instale o ', h('b', {}, 'Node.js'), ' (botão abaixo).'));
      passos.push(h('li', {}, 'Abra de novo o ', h('b', {}, 'INICIAR_SISTEMA.bat'), '.'));
    } else {
      passos.push(h('li', {}, 'Clique em ', h('b', {}, 'Instalar camada'), '.'));
    }
    passos.push(h('li', {}, 'Depois, clique em ', h('b', {}, 'Abrir'), '.'));
    $('camada-passos').replaceChildren(...passos);
    $('camada-instalar-btn').disabled = !c.node || c.instalando;
    $('camada-instalar-btn').lastChild.textContent = c.instalando ? 'Instalando…' : 'Instalar camada';
    $('camada-node-link').hidden = Boolean(c.node);
    const erro = $('camada-erro');
    erro.hidden = !c.erroInstalacao;
    erro.textContent = c.erroInstalacao || '';
  }
}

// ----------------------------- Link da tela de projeção -----------------------------
let fundoLink = 'preto';

function montarLink(base) {
  if (!base) return '';
  return fundoLink === 'transparente' ? `${base}&fundo=transparente` : base;
}

const COMANDOS_URL = [
  ['projetarOuSair', 'Projetar / sair'], ['projetar', 'Projetar'], ['alternar', 'Ocultar / mostrar'], ['limpar', 'Limpar'],
  ['proximo', 'Próximo'], ['anterior', 'Anterior'], ['pausarVideo', 'Pausar vídeo'],
];

function renderizarComandosUrl() {
  const base = `http://localhost:${E.porta || 8080}/api/projecao/comando?acao=`;
  const slide = E.projeto?.slides.find((s) => s.id === E.projeto.slideAtual);
  const linhas = COMANDOS_URL.map(([acao, nome]) => [nome, base + acao]);
  if (slide) linhas.splice(2, 0, [`Projetar "${slide.nome}"`, `${base}projetar&slide=${encodeURIComponent(slide.nome)}`]);
  const lista = $('lista-comandos-url');
  // Só refaz quando muda (o slide atual ou a porta), e só se a janela de Configurações estiver aberta
  const chave = JSON.stringify(linhas);
  if (lista.dataset.chave === chave || $('modal-config')?.hidden) return;
  lista.dataset.chave = chave;
  lista.replaceChildren(...linhas.map(([nome, url], i) => h('div', { class: 'op-link__linha' },
    h('span', { class: 'op-link__rotulo', title: nome }, nome),
    h('input', { type: 'text', readonly: true, value: url, id: `cmd-url-${i}`, 'aria-label': `URL: ${nome}`, onfocus: (e) => e.target.select() }),
    h('button', { type: 'button', class: 'botao botao--p', dataset: { copiar: `cmd-url-${i}` }, html: `${icone('duplicar')}Copiar` }))));
  requestAnimationFrame(mostrarFimDasUrls);
}

/** As URLs são longas: deixa visível o final (a ação), que é o que muda. */
function mostrarFimDasUrls() {
  document.querySelectorAll('#lista-comandos-url input').forEach((i) => { i.scrollLeft = i.scrollWidth; });
}

function renderizarLink() {
  renderizarComandosUrl();
  const l = E.links || {};
  marcarSegmento($('link-fundo'), fundoLink);
  const local = montarLink(l.local);
  const rede = montarLink(l.rede);
  $('link-local').value = local;
  $('link-abrir').href = local || '#';
  $('linha-rede').hidden = !rede;
  $('link-rede').value = rede;
  const alvo = rede || local;
  $('link-html').value = alvo
    ? `<iframe src="${alvo}" width="1920" height="1080" style="border:0;background:transparent" allow="autoplay; fullscreen" allowtransparency="true"></iframe>`
    : '';
  $('link-dica').textContent = l.soLocal
    ? 'Acesso só deste computador (config.ini › acesso = local): o link de rede está desligado.'
    : 'Rede: outro PC, TV ou OBS no mesmo Wi-Fi. Só mostra, não controla.';
}

/** Copia o texto de um campo (com plano B quando a área de transferência é recusada). */
export async function copiarCampo(id) {
  const campo = $(id);
  if (!campo || !campo.value) return;
  try {
    await navigator.clipboard.writeText(campo.value);
  } catch {
    campo.focus();
    campo.select();
    try { document.execCommand('copy'); } catch { /* */ }
  }
  toast('✓ Copiado');
}

function iniciarLink() {
  try { fundoLink = localStorage.getItem('op-link-fundo') || 'preto'; } catch { /* */ }
  ligarSegmento($('link-fundo'), (v) => {
    fundoLink = v;
    try { localStorage.setItem('op-link-fundo', v); } catch { /* */ }
    renderizarLink();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copiar]');
    if (b) copiarCampo(b.dataset.copiar);
  });
  ['link-local', 'link-rede', 'link-html'].forEach((id) => $(id).addEventListener('focus', (e) => e.target.select()));
  $('link-novo').addEventListener('click', async () => {
    try {
      const r = await api('/api/projecao/link/novo', {});
      E.links = r.links;
      renderizarLink();
      toast('✓ Link novo gerado · os antigos pararam');
    } catch (e) { toast(e.message, 'erro'); }
  });
}
