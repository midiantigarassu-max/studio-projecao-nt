// =====================================================================
//  projecao.js — TELA DE PROJEÇÃO (o que o público vê).
//
//  Abre de três jeitos:
//   • camada  — janela transparente sobre os outros programas (padrão);
//   • navegador — Chrome/Edge em tela cheia, sem a camada (fundo preto);
//   • link    — pelo link copiado na Operação: outro computador, TV,
//               OBS/vMix (fonte de navegador) ou um <iframe>.
//               &fundo=transparente deixa o fundo vazado (OBS).
//  Recebe o estado "ao vivo" em tempo real e só desenha. Se a conexão
//  cair, mantém o que já está na tela (nada some do nada).
// =====================================================================

import { criarPalco } from './render.js';

const params = new URLSearchParams(location.search);
const modo = params.get('modo') || 'navegador';
const chave = params.get('chave') || '';
const transparente = modo === 'camada' || params.get('fundo') === 'transparente';
document.body.classList.add(`modo-${modo}`);
document.body.classList.toggle('fundo-preto', !transparente);

const sufixo = chave ? `chave=${encodeURIComponent(chave)}` : '';
const comChave = (url) => (url && sufixo ? `${url}${url.includes('?') ? '&' : '?'}${sufixo}` : url);

const palco = criarPalco(document.getElementById('tela'), {
  previa: false,
  // Só pede para mostrar a janela depois que o conteúdo já foi desenhado (2 quadros):
  // assim a janela nunca aparece vazia/branca antes do slide.
  aoMudarConteudo: (tem) => {
    if (!tem) { window.camada?.conteudo(false); return; }
    requestAnimationFrame(() => requestAnimationFrame(() => window.camada?.conteudo(true)));
  },
});

function ajustarProporcao() {
  palco.definirProporcao(window.innerWidth || 1920, window.innerHeight || 1080);
}
ajustarProporcao();
window.addEventListener('resize', ajustarProporcao);

let revVista = -1;
function aplicar(aovivo) {
  if (!aovivo || aovivo.rev === revVista) return;
  revVista = aovivo.rev;
  // Vídeos/imagens do fundo também precisam da chave quando abertos por link
  const f = aovivo.conteudo?.fundo;
  if (f && sufixo) {
    aovivo = JSON.parse(JSON.stringify(aovivo));
    aovivo.conteudo.fundo.url = comChave(f.url);
    aovivo.conteudo.fundo.urlReverso = comChave(f.urlReverso);
  }
  palco.mostrar(aovivo);
}

async function buscar() {
  try {
    const r = await fetch(comChave('/api/projecao/aovivo'), { cache: 'no-store' });
    if (r.ok) aplicar(await r.json());
    else if (r.status === 403) avisar('Link desativado. Copie o link novo na Operação › Tela de projeção.');
  } catch { /* servidor fora: mantém a tela */ }
}

function conectar() {
  const fonte = new EventSource(comChave('/api/projecao/eventos-tela'));
  fonte.onmessage = (e) => {
    let ev;
    try { ev = JSON.parse(e.data); } catch { return; }
    if (ev.tipo === 'conectado') buscar();
    else if (ev.tipo === 'aovivo') aplicar(ev.aovivo);
    else if (ev.tipo === 'encerrar' && modo === 'navegador') window.close();
  };
  // O EventSource reconecta sozinho; ao voltar, "conectado" busca o estado de novo.
}

function avisar(texto) {
  const a = document.getElementById('aviso');
  a.textContent = texto;
  a.hidden = false;
}

// Aberta por link: duplo clique alterna a tela cheia (TV, outro computador)
if (modo === 'link') {
  const dica = document.getElementById('dica');
  dica.hidden = false;
  setTimeout(() => { dica.hidden = true; }, 4000);
  document.addEventListener('dblclick', () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
}

window.camada?.aoMudarJanela((d) => {
  // A marcação (contorno tracejado) só aparece se "Marcação da janela" estiver ligada
  document.body.classList.toggle('janela-teste', Boolean(d?.modoJanela && d?.marcacao));
  setTimeout(ajustarProporcao, 150);
});
window.camada?.pronto();

conectar();
buscar();
