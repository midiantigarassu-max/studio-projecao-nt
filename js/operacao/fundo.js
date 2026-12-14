// =====================================================================
//  fundo.js — FUNDO E VÍDEOS: tipo de fundo, biblioteca de mídia
//  (importar do computador, converter, excluir), enquadramento,
//  escurecimento e reprodução (pausar, volume) — esta vale na hora.
// =====================================================================

import { E, ao, alterar, api, clonar, fundoDoSlide, recarregarBiblioteca, slideAtual } from './estado.js';
import { $, h, botaoIcone, formatarTamanho, ligarSegmento, marcarSegmento } from './dom.js';
import { GRUPOS_FUNDO, montarControles } from './aparencia.js';
import { icone } from './icones.js';
import { confirmar, toast } from '../utils.js';

let comando = async () => {};
let tipoMontado = null;
let atualizarControles = () => {};

const DICAS = {
  transparente: 'Os nomes ficam por cima do que já está na tela.',
  cor: 'Uma cor atrás dos nomes.',
  gradiente: 'Um degradê atrás dos nomes.',
  midia: 'Escolha um vídeo ou imagem na biblioteca.',
};

/** O fundo editado: o do slide (se ele tiver fundo próprio) ou o de todos os slides. */
function alvoFundo() {
  return fundoDoSlide(slideAtual());
}

export function iniciarFundo(opcoes) {
  comando = opcoes.comando;
  ligarSegmento($('escopo-fundo'), async (v) => {
    const s = slideAtual();
    if (!s) return;
    if (v === 'slide' && !s.fundoProprio) {
      alterar(() => { s.fundoProprio = true; s.fundo = clonar(E.projeto.fundo); }, { rotulo: 'fundo próprio' });
      toast(`Agora "${s.nome}" tem fundo próprio`);
    } else if (v === 'global' && s.fundoProprio) {
      const ok = await confirmar({ titulo: 'Usar o fundo de todos os slides?', texto: 'O fundo próprio deste slide será descartado (Ctrl+Z desfaz).', botao: 'Usar o geral' });
      if (ok) alterar(() => { s.fundoProprio = false; s.fundo = null; }, { rotulo: 'fundo geral' });
    }
  });
  ligarSegmento($('fundo-tipo'), (tipo) => {
    if (tipo === 'midia' && !alvoFundo().midia) {
      const primeira = E.biblioteca.find((m) => m.estado === 'pronto');
      alterar(() => { const f = alvoFundo(); f.tipo = 'midia'; if (primeira) f.midia = primeira.id; }, { rotulo: 'fundo tipo' });
      if (!primeira) toast('Importe um vídeo ou imagem na biblioteca abaixo');
      return;
    }
    alterar(() => { alvoFundo().tipo = tipo; }, { rotulo: 'fundo tipo' });
  });

  $('midia-arquivo').addEventListener('change', (e) => {
    enviarArquivos([...e.target.files]);
    e.target.value = '';
  });
  const painel = document.querySelector('.op3-painel[data-painel="fundo"]');
  painel.addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); painel.classList.add('op-soltar'); }
  });
  painel.addEventListener('dragleave', (e) => { if (e.target === painel) painel.classList.remove('op-soltar'); });
  painel.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    painel.classList.remove('op-soltar');
    enviarArquivos([...e.dataTransfer.files]);
  });

  // Reprodução: vale na hora (não depende de "enviar alterações")
  $('rep-pausar').addEventListener('click', () => comando('pausarVideo'));
  $('rep-mudo').addEventListener('click', () => comando('mudo'));
  let timerVol;
  $('rep-volume').addEventListener('input', (e) => {
    $('rep-volume-valor').textContent = `${e.target.value}%`;
    clearTimeout(timerVol);
    timerVol = setTimeout(() => comando('volume', { valor: Number(e.target.value) }), 120);
  });

  const atualizar = () => renderizar();
  ao('tudo', atualizar);
  ao('projeto', atualizar);
  ao('biblioteca', atualizar);
  ao('reproducao', () => { if (E.projeto) renderizarReproducao(); });
}

function renderizar() {
  if (!E.projeto) return;
  const f = alvoFundo();
  const s = slideAtual();
  marcarSegmento($('escopo-fundo'), s?.fundoProprio ? 'slide' : 'global');
  marcarSegmento($('fundo-tipo'), f.tipo);
  $('fundo-dica').textContent = DICAS[f.tipo] || '';
  if (tipoMontado !== f.tipo) {
    tipoMontado = f.tipo;
    const grupos = GRUPOS_FUNDO[f.tipo] || [];
    $('controles-fundo').hidden = !grupos.length;
    atualizarControles = montarControles($('controles-fundo'), grupos, alvoFundo, 'fundo');
  } else {
    atualizarControles();
  }
  renderizarBiblioteca();
  renderizarReproducao();
}

function renderizarReproducao() {
  const r = E.projeto.prefs.reproducao;
  const b = $('rep-pausar');
  b.querySelector('span').textContent = r.pausado ? 'Continuar vídeo' : 'Pausar vídeo';
  b.querySelector('svg').outerHTML = icone(r.pausado ? 'play' : 'pausa');
  b.classList.toggle('botao--primario', r.pausado);
  const comSom = !r.mudo && r.volume > 0;
  const vol = $('rep-volume');
  if (document.activeElement !== vol) vol.value = String(comSom ? r.volume : 0);
  $('rep-volume-valor').textContent = comSom ? `${r.volume}%` : 'mudo';
  const m = $('rep-mudo');
  m.querySelector('span').textContent = comSom ? 'Com som' : 'Sem som';
  m.querySelector('svg').outerHTML = icone(comSom ? 'volume' : 'mudo');
  m.title = comSom ? 'O vídeo está com som: clique para silenciar' : 'O vídeo está sem som: clique para ligar';
  m.classList.toggle('botao--sucesso', comSom);
}

function renderizarBiblioteca() {
  const lista = $('lista-midias');
  const f = alvoFundo();
  const noAr = E.aovivo?.conteudo?.fundo?.midia;
  $('midias-vazio').hidden = E.biblioteca.length > 0;
  // Mantém os elementos de vídeo já criados (evita recarregar as miniaturas)
  const existentes = new Map([...lista.children].map((c) => [c.dataset.id, c]));
  const novos = E.biblioteca.map((m) => {
    const chave = `${m.id}|${m.arquivo}|${m.estado}|${m.nome}|${f.midia === m.id}|${f.tipo}|${noAr === m.id}|${m.estadoReverso}|${f.repeticao}`;
    const velho = existentes.get(m.id);
    if (velho && velho.dataset.chave === chave) return velho;
    const card = cartaoMidia(m, f.tipo === 'midia' && f.midia === m.id, noAr === m.id);
    card.dataset.chave = chave;
    return card;
  });
  lista.replaceChildren(...novos);
}

function cartaoMidia(m, emUso, noAr) {
  const url = m.url || `/biblioteca/${encodeURIComponent(m.arquivo)}`;
  let miniatura;
  if (m.estado !== 'pronto') {
    miniatura = h('div', { class: 'op-midia__img', style: { display: 'grid', placeItems: 'center', color: '#8da0c4' } }, m.estado === 'convertendo' ? 'Convertendo…' : 'Indisponível');
  } else if (m.tipo === 'imagem') {
    miniatura = h('img', { class: 'op-midia__img', src: url, alt: '', loading: 'lazy', draggable: 'false' });
  } else {
    miniatura = h('video', { class: 'op-midia__img', src: `${url}#t=1.5`, muted: true, preload: 'metadata', playsinline: true });
    miniatura.muted = true;
    miniatura.addEventListener('mouseenter', () => miniatura.play().catch(() => {}));
    miniatura.addEventListener('mouseleave', () => miniatura.pause());
    miniatura.addEventListener('error', () => {
      card.querySelector('.op-midia__det').append(h('span', { class: 'op-midia__alerta', title: 'Este navegador não consegue tocar este vídeo. Converta para MP4.' }, '⚠ não toca'));
    });
  }
  const selos = [];
  if (noAr) selos.push(h('span', { class: 'op-midia__selo op-midia__selo--uso' }, 'NO AR'));
  else if (emUso) selos.push(h('span', { class: 'op-midia__selo op-midia__selo--uso' }, 'FUNDO'));
  const det = [m.tipo === 'video' ? 'Vídeo' : 'Imagem', formatarTamanho(m.tamanho)];
  const avisos = [];
  if (m.estado === 'erro') avisos.push(h('span', { class: 'op-midia__erro', title: m.erro }, '⚠ erro'));
  else if (m.compativel === 'nao' && m.estado === 'pronto') avisos.push(h('span', { class: 'op-midia__alerta', title: 'Formato que o navegador pode não tocar' }, '⚠ converter'));
  else if (m.compativel === 'talvez') avisos.push(h('span', { class: 'op-midia__alerta', title: 'MOV toca se for H.264; se não tocar, converta' }, 'MOV'));
  if (m.tipo === 'video' && emUso && alvoFundo().repeticao === 'vaivem') {
    const ev = m.estadoReverso;
    avisos.push(h('span', {
      class: ev === 'erro' ? 'op-midia__erro' : 'op-midia__ok',
      title: ev === 'pronto' ? 'Cópia de trás pra frente pronta: a volta fica lisa'
        : ev === 'preparando' ? 'Preparando a volta (o vídeo já funciona enquanto isso)'
          : ev === 'erro' ? 'Não deu para preparar a volta; o navegador faz a volta sozinho'
            : 'Sem o ffmpeg, o navegador faz a volta sozinho',
    }, ev === 'pronto' ? '⇄ pronto' : ev === 'preparando' ? '⇄ preparando…' : '⇄ ida e volta'));
  }

  const acoes = h('div', { class: 'op-midia__acoes' },
    (m.tipo === 'video' && m.compativel !== 'sim' && m.estado !== 'convertendo')
      ? botaoIcone('reabrir', 'Converter para MP4 (precisa do ffmpeg)', (e) => { e.stopPropagation(); converter(m); }) : null,
    (m.tipo === 'video' && m.estadoReverso === 'erro' && E.ffmpeg)
      ? botaoIcone('reabrir', 'Tentar preparar a ida e volta de novo', (e) => { e.stopPropagation(); api(`/api/projecao/midia/${m.id}/volta`, {}).catch((err) => toast(err.message, 'erro')); }) : null,
    botaoIcone('editar', 'Renomear', (e) => { e.stopPropagation(); renomear(m); }),
    botaoIcone('lixeira', 'Excluir da biblioteca', (e) => { e.stopPropagation(); excluir(m); }, 'op-icone--perigo'));

  const card = h('div', {
    class: 'op-midia', role: 'button', tabindex: '0', 'aria-pressed': String(emUso), dataset: { id: m.id },
    title: m.estado === 'pronto' ? `Usar "${m.nome}" como fundo` : (m.erro || m.nome),
    onclick: () => usar(m),
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); usar(m); } },
  }, miniatura, ...selos, acoes,
  h('div', { class: 'op-midia__info' },
    h('div', { class: 'op-midia__nome' }, m.nome),
    h('div', { class: 'op-midia__det' }, det.join(' · '), ...avisos)));
  return card;
}

function usar(m) {
  if (m.estado !== 'pronto') {
    toast(m.estado === 'convertendo' ? 'Aguarde a conversão terminar' : (m.erro || 'Mídia indisponível'), 'erro');
    return;
  }
  alterar(() => { const f = alvoFundo(); f.tipo = 'midia'; f.midia = m.id; }, { rotulo: 'fundo mídia' });
}

async function converter(m) {
  if (!E.ffmpeg) {
    toast('Para converter, coloque o ffmpeg.exe na pasta "ferramentas" do sistema (veja o LEIA-ME).', 'erro');
    return;
  }
  try {
    await api(`/api/projecao/midia/${m.id}/converter`, {});
    toast('Convertendo para MP4… pode levar alguns minutos');
  } catch (e) { toast(e.message, 'erro'); }
}

/** Renomear no próprio cartão (sem janelas do navegador). */
function renomear(m) {
  const alvo = document.querySelector(`.op-midia[data-id="${m.id}"] .op-midia__nome`);
  if (!alvo) return;
  const input = h('input', { class: 'op-nome__editor', value: m.nome, maxlength: '120', 'aria-label': 'Novo nome' });
  input.addEventListener('click', (e) => e.stopPropagation());
  alvo.replaceWith(input);
  input.focus();
  input.select();
  let feito = false;
  const fechar = async (salvar) => {
    if (feito) return;
    feito = true;
    const nome = input.value.trim();
    if (salvar && nome && nome !== m.nome) {
      try { await api(`/api/projecao/midia/${m.id}/renomear`, { nome }); } catch (e) { toast(e.message, 'erro'); }
    } else {
      input.replaceWith(alvo);
    }
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') fechar(true);
    if (e.key === 'Escape') fechar(false);
  });
  input.addEventListener('blur', () => fechar(true));
}

async function excluir(m) {
  const ok = await confirmar({ titulo: `Excluir "${m.nome}"?`, texto: 'O arquivo sai da biblioteca do sistema (o original no seu computador não é apagado).', botao: 'Excluir' });
  if (!ok) return;
  try {
    await api(`/api/projecao/midia/${m.id}`, undefined, 'DELETE');
    toast('Mídia excluída');
  } catch (e) { toast(e.message, 'erro'); }
}

// ----------------------------- Envio de arquivos -----------------------------
let fila = Promise.resolve();

function enviarArquivos(arquivos) {
  for (const a of arquivos) fila = fila.then(() => enviarUm(a)).catch(() => {});
}

function enviarUm(arquivo) {
  return new Promise((resolve) => {
    const envio = $('envio');
    envio.hidden = false;
    $('envio-texto').textContent = `Importando "${arquivo.name}"…`;
    $('envio-barra').style.width = '0%';
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/projecao/midia?nome=${encodeURIComponent(arquivo.name)}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) $('envio-barra').style.width = `${Math.round((e.loaded / e.total) * 100)}%`;
    };
    xhr.onload = () => {
      envio.hidden = true;
      let dados = {};
      try { dados = JSON.parse(xhr.responseText || '{}'); } catch { /* */ }
      if (xhr.status >= 200 && xhr.status < 300) {
        toast(`✓ "${dados.nome || arquivo.name}" importado`);
        recarregarBiblioteca().then(() => {
          if (alvoFundo().tipo === 'midia' && !alvoFundo().midia && dados.estado === 'pronto') usar(dados);
        });
      } else {
        toast(dados.erro || `Não foi possível importar "${arquivo.name}"`, 'erro');
      }
      resolve();
    };
    xhr.onerror = () => {
      envio.hidden = true;
      toast(`Falha ao importar "${arquivo.name}". O sistema está ligado?`, 'erro');
      resolve();
    };
    xhr.send(arquivo);
  });
}
