// =====================================================================
//  Camada de Projeção (Electron) — Studio de Projeção NT
//
//  Responsável SÓ pelo que o navegador não consegue fazer:
//    • janela realmente TRANSPARENTE, sem bordas, que não aparece na
//      barra de tarefas e deixa os cliques passarem para trás;
//    • SEMPRE POR CIMA de outros programas de projeção (Holyrics,
//      PowerPoint, OBS, vídeos…), no MONITOR escolhido na Operação;
//    • lista dos monitores com o nome real (para a tela de Operação);
//    • "Identificar telas" (número grande em cada monitor);
//    • atalhos globais (opcional) e impede a tela de apagar.
//
//  É iniciada e encerrada pelo servidor (servidor.py), escondida.
//  Todo o conteúdo vem de http://127.0.0.1:PORTA/projecao.html.
// =====================================================================

const { app, BrowserWindow, screen, ipcMain, globalShortcut, powerSaveBlocker, protocol } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');

const argPorta = process.argv.find((a) => a.startsWith('--porta='));
const PORTA = Number(argPorta ? argPorta.split('=')[1] : 8080) || 8080;
const BASE = `http://127.0.0.1:${PORTA}`;
const ICONE = path.join(__dirname, '..', 'assets', 'icons', 'projecao-256.png');

// Vídeos/imagens da biblioteca entram por ntmidia:// (lidos direto do disco, sem passar pela rede).
// Assim programas que "vigiam" a internet do PC (ex.: o painel "Baixar este vídeo" do IDM) não veem
// o vídeo e não aparecem por cima da projeção.
const argMidia = process.argv.find((a) => a.startsWith('--midia='));
const PASTA_MIDIA = argMidia ? argMidia.slice('--midia='.length) : path.join(__dirname, '..', 'biblioteca', 'midia');
protocol.registerSchemesAsPrivileged([{
  scheme: 'ntmidia',
  privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true },
}]);

if (process.argv.includes('--sem-gpu')) app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;
let janela = { aberta: true, monitor: null, modoJanela: false, marcacao: false, identificar: 0, rev: -1, atalhosGlobais: false, atalhos: {} };
let identificarVisto = null;
let temConteudo = false;
let displayAtual = null;
let ultimoContato = Date.now();
let telaInformada = '';
let atalhosRegistrados = '';
let bloqueioDeTela = null;

// ----------------------------- Comunicação com o servidor -----------------------------

function pedir(metodo, caminho, corpo) {
  return new Promise((resolve, reject) => {
    const dados = corpo ? Buffer.from(JSON.stringify(corpo)) : null;
    const req = http.request(`${BASE}${caminho}`, {
      method: metodo,
      headers: dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {},
      timeout: 4000,
    }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => {
        ultimoContato = Date.now();
        try { resolve(JSON.parse(texto || '{}')); } catch { resolve({}); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });
}

function ouvirEventos() {
  const req = http.get(`${BASE}/api/projecao/eventos`, (res) => {
    let resto = '';
    res.setEncoding('utf8');
    res.on('data', (pedaco) => {
      ultimoContato = Date.now();
      resto += pedaco;
      let i;
      while ((i = resto.indexOf('\n\n')) >= 0) {
        const bloco = resto.slice(0, i);
        resto = resto.slice(i + 2);
        const linha = bloco.split('\n').find((l) => l.startsWith('data: '));
        if (!linha) continue;
        try { tratarEvento(JSON.parse(linha.slice(6))); } catch { /* ignora */ }
      }
    });
    res.on('end', () => setTimeout(ouvirEventos, 1500));
  });
  req.on('error', () => setTimeout(ouvirEventos, 1500));
}

function tratarEvento(ev) {
  if (ev.tipo === 'janela') aplicarJanela(ev.janela);
  else if (ev.tipo === 'encerrar') sair();
  else if (ev.tipo === 'conectado') pedir('GET', '/api/projecao/janela').then(aplicarJanela).catch(() => {});
}

// ----------------------------- Monitores -----------------------------

/** Retângulo em pixels reais (o Windows aplica a "escala" de cada monitor). */
function fisico(d) {
  if (process.platform === 'win32' && screen.dipToScreenRect) {
    try { return screen.dipToScreenRect(null, d.bounds); } catch { /* segue */ }
  }
  return d.bounds;
}

function listarTelas() {
  const principal = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d) => {
    const r = fisico(d);
    return {
      id: d.id, rotulo: d.label || (d.internal ? 'Tela do notebook' : ''), principal: d.id === principal.id,
      x: Math.round(r.x), y: Math.round(r.y), largura: Math.round(r.width), altura: Math.round(r.height),
      escala: d.scaleFactor,
    };
  });
}

async function informarTelas() {
  try { await pedir('POST', '/api/projecao/telas', { telas: listarTelas() }); } catch { /* servidor fora */ }
}

/** Monitor escolhido na Operação. Nunca presume que o 2º é a projeção: procura pela posição/tamanho salvos. */
function escolherDisplay(pref) {
  const todos = screen.getAllDisplays();
  const principal = screen.getPrimaryDisplay();
  const comFisico = todos.map((d) => ({ d, r: fisico(d) }));
  if (pref) {
    const exato = comFisico.find(({ r }) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}` === pref.chave);
    if (exato) return exato.d;
    const parecido = comFisico.find(({ d, r }) => Math.round(r.width) === pref.largura && Math.round(r.height) === pref.altura
      && (d.id === principal.id) === Boolean(pref.principal));
    if (parecido) return parecido.d;
    const ordenados = comFisico.sort((a, b) => a.r.x - b.r.x || a.r.y - b.r.y);
    if (pref.indice && ordenados[pref.indice - 1]) return ordenados[pref.indice - 1].d;
  }
  return todos.find((d) => d.id !== principal.id) || principal;
}

// ----------------------------- Janela de projeção -----------------------------

function criarJanela() {
  win = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    title: 'Studio de Projeção NT',
    icon: ICONE,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setMenu(null);
  win.setBackgroundColor('#00000000');
  carregarPagina();

  win.webContents.on('did-fail-load', () => setTimeout(carregarPagina, 2000));
  win.webContents.on('render-process-gone', () => setTimeout(carregarPagina, 800));
  win.on('closed', () => { win = null; });
  posicionar();
}

function carregarPagina() {
  if (win && !win.isDestroyed()) win.loadURL(`${BASE}/projecao.html?modo=camada`).catch(() => {});
}

function posicionar() {
  if (!win || win.isDestroyed()) return;
  const d = escolherDisplay(janela.monitor);
  displayAtual = d;
  let alvo;
  if (janela.modoJanela) {
    const area = d.workArea;
    const largura = Math.round(area.width * 0.55);
    const altura = Math.round(largura * d.bounds.height / d.bounds.width);
    alvo = { x: Math.round(area.x + (area.width - largura) / 2), y: Math.round(area.y + (area.height - altura) / 2), width: largura, height: altura };
    // Só dá para arrastar a janela de teste com a "marcação da janela" ligada;
    // sem ela, a janela fica invisível e os cliques passam para trás.
    win.setIgnoreMouseEvents(!janela.marcacao);
    win.setFocusable(Boolean(janela.marcacao));
    win.setMovable(Boolean(janela.marcacao));
  } else {
    alvo = { ...d.bounds };
    win.setIgnoreMouseEvents(true);
    win.setFocusable(false);
    win.setMovable(false);
  }
  win.setBounds(alvo);
  // Entre monitores com escalas diferentes o Windows às vezes ajusta errado na 1ª vez
  setTimeout(() => { if (win && !win.isDestroyed()) win.setBounds(alvo); }, 120);
  win.webContents.send('janela', { modoJanela: janela.modoJanela, marcacao: janela.marcacao });
  atualizarVisibilidade();
  informarPing(true);
}

/**
 * Mostra a janela sem o "pisca branco" do Windows: aparece invisível (opacidade 0),
 * espera o primeiro quadro ser desenhado e só então fica visível.
 */
let timerOpacidade = null;
function mostrarSemPiscar() {
  if (!win || win.isDestroyed()) return;
  clearTimeout(timerOpacidade);
  try { win.setOpacity(0); } catch { /* sistema sem opacidade: mostra direto */ }
  win.showInactive();
  win.webContents.invalidate?.();
  timerOpacidade = setTimeout(() => {
    if (win && !win.isDestroyed() && win.isVisible()) { try { win.setOpacity(1); } catch { /* nada */ } }
  }, 140);
}

function atualizarVisibilidade() {
  if (!win || win.isDestroyed()) return;
  const mostrar = janela.aberta && (temConteudo || (janela.modoJanela && janela.marcacao));
  if (mostrar) {
    if (!win.isVisible()) mostrarSemPiscar();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  } else if (win.isVisible()) {
    win.hide();
  }
}

function aplicarJanela(nova) {
  if (!nova || typeof nova !== 'object') return;
  const mudouLugar = JSON.stringify(nova.monitor) !== JSON.stringify(janela.monitor) || nova.modoJanela !== janela.modoJanela
    || Boolean(nova.marcacao) !== Boolean(janela.marcacao);
  const primeira = identificarVisto === null;
  janela = { ...janela, ...nova };
  if (!janela.aberta) { sair(); return; }
  if (mudouLugar) posicionar();
  if (primeira) identificarVisto = janela.identificar;
  else if (janela.identificar !== identificarVisto) {
    identificarVisto = janela.identificar;
    identificarTelas();
  }
  registrarAtalhos();
  atualizarVisibilidade();
}

// ----------------------------- Identificar telas -----------------------------

function identificarTelas() {
  const principal = screen.getPrimaryDisplay();
  const ordenados = screen.getAllDisplays().map((d) => ({ d, r: fisico(d) })).sort((a, b) => a.r.x - b.r.x || a.r.y - b.r.y);
  ordenados.forEach(({ d, r }, i) => {
    const w = 520;
    const h = 330;
    const aviso = new BrowserWindow({
      x: Math.round(d.bounds.x + (d.bounds.width - w) / 2), y: Math.round(d.bounds.y + (d.bounds.height - h) / 2),
      width: w, height: h, frame: false, transparent: true, skipTaskbar: true, focusable: false,
      alwaysOnTop: true, resizable: false, show: false, hasShadow: false,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    aviso.setAlwaysOnTop(true, 'screen-saver');
    aviso.setIgnoreMouseEvents(true);
    const eh = d.id === displayAtual?.id ? 'PROJEÇÃO DOS VISITANTES' : (d.id === principal.id ? 'PRINCIPAL' : '');
    const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;font-family:'Segoe UI',system-ui,sans-serif;background:transparent">
      <div style="height:${h - 8}px;margin:4px;border-radius:26px;background:#0e1526ee;border:4px solid ${eh.startsWith('PROJ') ? '#22c55e' : '#2563eb'};
      color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;box-sizing:border-box">
      <div style="font-size:150px;font-weight:800;line-height:1">${i + 1}</div>
      <div style="font-size:20px;font-weight:700;color:#bfdbfe">${(d.label || 'Monitor').replace(/[<>&]/g, '')} · ${Math.round(r.width)}×${Math.round(r.height)}</div>
      <div style="font-size:17px;font-weight:800;color:${eh.startsWith('PROJ') ? '#86efac' : '#93c5fd'};margin-top:6px">${eh}</div></div></body>`;
    aviso.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    aviso.once('ready-to-show', () => aviso.showInactive());
    setTimeout(() => { if (!aviso.isDestroyed()) aviso.close(); }, 3800);
  });
}

// ----------------------------- Atalhos globais (opcional) -----------------------------

function registrarAtalhos() {
  const chave = janela.atalhosGlobais ? JSON.stringify(janela.atalhos || {}) : '';
  if (chave === atalhosRegistrados) return;
  atalhosRegistrados = chave;
  globalShortcut.unregisterAll();
  if (!janela.atalhosGlobais) return;
  // A mesma tecla pode ter várias ações: cada toque faz a próxima (ex.: ocultar ↔ mostrar texto).
  const porTecla = {};
  for (const [acao, tecla] of Object.entries(janela.atalhos || {})) {
    if (tecla) (porTecla[tecla] = porTecla[tecla] || []).push(acao);
  }
  for (const [tecla, acoes] of Object.entries(porTecla)) {
    try {
      globalShortcut.register(tecla, () => {
        const corpo = acoes.length === 1 ? { acao: acoes[0] } : { acao: 'tecla', tecla, acoes };
        pedir('POST', '/api/projecao/comando', corpo).catch(() => {});
      });
    } catch { /* tecla inválida ou usada por outro programa */ }
  }
}

// ----------------------------- Rotinas -----------------------------

async function informarPing(mudou = false) {
  const d = displayAtual;
  const tela = d ? (() => {
    const r = fisico(d);
    return { rotulo: d.label || '', largura: Math.round(r.width), altura: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y), escala: d.scaleFactor, visivel: Boolean(win && win.isVisible()), modoJanela: janela.modoJanela };
  })() : null;
  const t = JSON.stringify(tela);
  try {
    const r = await pedir('POST', '/api/projecao/camada/ping', { pid: process.pid, versao: process.versions.electron, tela, mudou: mudou || t !== telaInformada });
    telaInformada = t;
    if (r && r.janela && r.janela.rev !== janela.rev) aplicarJanela(r.janela);
  } catch { /* servidor fora */ }
}

function sair() {
  globalShortcut.unregisterAll();
  if (bloqueioDeTela !== null) powerSaveBlocker.stop(bloqueioDeTela);
  app.exit(0);
}

ipcMain.on('conteudo', (_e, tem) => {
  temConteudo = Boolean(tem);
  atualizarVisibilidade();
});
ipcMain.on('pronto', () => win && win.webContents.send('janela', { modoJanela: janela.modoJanela, marcacao: janela.marcacao }));

app.on('second-instance', () => posicionar());
app.on('window-all-closed', () => { /* continua: a janela é recriada se precisar */ });

const TIPOS_MIDIA = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp' };

/** Lê um arquivo da biblioteca direto do disco, com suporte a Range (o vídeo repete e avança sem travar). */
function respostaMidia(url, faixa) {
  const nome = decodeURIComponent(new URL(url).pathname.replace(/^\/+/, ''));
  if (!nome || /[\\/]/.test(nome) || nome.startsWith('.')) return new Response('', { status: 404 });
  const base = path.resolve(PASTA_MIDIA);
  const real = path.join(base, nome);
  if (path.dirname(real) !== base || !fs.existsSync(real) || !fs.statSync(real).isFile()) return new Response('', { status: 404 });
  const tamanho = fs.statSync(real).size;
  let inicio = 0;
  let fim = tamanho - 1;
  let parcial = false;
  const m = /^bytes=(\d*)-(\d*)$/.exec((faixa || '').trim());
  if (m && (m[1] || m[2])) {
    if (!m[1]) inicio = Math.max(0, tamanho - Number(m[2]));
    else { inicio = Number(m[1]); if (m[2]) fim = Math.min(Number(m[2]), tamanho - 1); }
    if (inicio >= tamanho || inicio > fim) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${tamanho}` } });
    parcial = true;
  }
  const cab = {
    'Content-Type': TIPOS_MIDIA[path.extname(nome).toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(fim - inicio + 1),
    'Access-Control-Allow-Origin': '*',
  };
  if (parcial) cab['Content-Range'] = `bytes ${inicio}-${fim}/${tamanho}`;
  const corpo = tamanho === 0 ? null : Readable.toWeb(fs.createReadStream(real, { start: inicio, end: fim }));
  return new Response(corpo, { status: parcial ? 206 : 200, headers: cab });
}

function servirMidia() {
  protocol.handle('ntmidia', (req) => {
    try { return respostaMidia(req.url, req.headers.get('range')); } catch { return new Response('', { status: 500 }); }
  });
}

app.whenReady().then(async () => {
  servirMidia();
  bloqueioDeTela = powerSaveBlocker.start('prevent-display-sleep');
  try { aplicarJanela(await pedir('GET', '/api/projecao/janela')); } catch { /* tenta pelo ping */ }
  criarJanela();
  informarTelas();
  ouvirEventos();

  let espera = null;
  const mudouTela = () => {
    clearTimeout(espera);
    espera = setTimeout(() => { informarTelas(); posicionar(); }, 600); // Windows + P, monitor ligado/desligado
  };
  screen.on('display-added', mudouTela);
  screen.on('display-removed', mudouTela);
  screen.on('display-metrics-changed', mudouTela);

  setInterval(() => informarPing(), 3000);
  setInterval(() => {
    // Outros programas (PowerPoint, Holyrics…) às vezes "sobem" a janela deles: retoma o topo
    if (win && !win.isDestroyed() && win.isVisible()) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop();
    }
    if (!win || win.isDestroyed()) criarJanela();
    // Servidor desligado há muito tempo: a camada se encerra junto
    if (Date.now() - ultimoContato > 25000) sair();
  }, 2000);
});
