// =====================================================================
//  app.js — ponto de entrada: abas, conexão, sessão e ajustes.
// =====================================================================

import {
  aoMudarSessao, atualizarInfo, enviarChat, ErroConfiguracao, infoSistema, iniciarBanco, lerChat, verificarSessao,
} from './database.js';
import { aoMudarConexao, escutarTabela } from './realtime.js';
import {
  ativarRecepcao, atualizarCultosRecepcao, desativarRecepcao, idAparelho, iniciarRecepcao, mostrarLogin, nomeAparelho,
  recarregarRecepcao,
} from './reception.js';
import { criarChat } from './chat.js';
import { atualizarCultosProjecao, iniciarProjecao, recarregarProjecao } from './projection.js';
import { abrirAjustes, atualizarAjustes, iniciarAjustes } from './settings.js';
import { copiarTexto, toast } from './utils.js';

const $ = (id) => document.getElementById(id);
const ABAS = ['recepcao', 'projecao', 'ajustes'];
const NOMES = { recepcao: 'Recepção', projecao: 'Projeção', ajustes: 'Ajustes' };
let pronto = false;

// ----------------------------- Abas -----------------------------
// O endereço guarda a aba (#recepcao, #projecao ou #ajustes), então cada
// aparelho pode salvar o link direto da sua tela.

function abaDoEndereco() {
  const h = location.hash.replace('#', '');
  return ABAS.includes(h) ? h : 'recepcao';
}

function mostrarAba(aba) {
  ABAS.forEach((nome) => {
    const ativo = nome === aba;
    $(`aba-${nome}`).setAttribute('aria-selected', String(ativo));
    $(`aba-${nome}`).tabIndex = ativo ? 0 : -1;
    $(`painel-${nome}`).hidden = !ativo;
  });
  document.title = `${NOMES[aba]} · ${infoSistema().titulo}`;
  if (aba === 'ajustes' && pronto) abrirAjustes();
}

function ligarAbas() {
  document.querySelectorAll('.aba').forEach((botao) => {
    botao.addEventListener('click', () => {
      if (location.hash !== `#${botao.dataset.aba}`) location.hash = botao.dataset.aba;
      else mostrarAba(botao.dataset.aba);
    });
    botao.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const i = ABAS.indexOf(botao.dataset.aba);
      const outra = ABAS[(i + (e.key === 'ArrowRight' ? 1 : ABAS.length - 1)) % ABAS.length];
      location.hash = outra;
      $(`aba-${outra}`).focus();
    });
  });
  window.addEventListener('hashchange', () => mostrarAba(abaDoEndereco()));
  mostrarAba(abaDoEndereco());
}

// ----------------------------- Título e indicador -----------------------------

function aplicarInfo() {
  const { titulo, enderecoRecepcao, esteComputador } = infoSistema();
  $('titulo-sistema').textContent = titulo;
  // Ajustes do administrador: só no computador da projeção (AJUSTES-ADMINISTRADOR.bat).
  $('aba-ajustes').hidden = !esteComputador && abaDoEndereco() !== 'ajustes';
  // No computador da projeção, mostra o link que os celulares devem abrir.
  $('link-celulares').hidden = !enderecoRecepcao;
  $('link-celulares-url').textContent = enderecoRecepcao || '';
  document.title = `${NOMES[abaDoEndereco()]} · ${titulo}`;
}

function ligarIndicador() {
  const el = $('status');
  const textos = { online: 'Ao vivo', conectando: 'Conectando…', offline: 'Sem conexão' };
  aoMudarConexao((estado) => {
    el.dataset.estado = estado;
    // Mostra a qual computador este aparelho está ligado
    const pc = infoSistema()?.computador;
    const texto = estado === 'online' && pc?.nome ? `Conectado · ${pc.nome}` : textos[estado];
    el.querySelector('.status__texto').textContent = texto;
    el.title = pc ? `${textos[estado]} — computador ${pc.nome} (${pc.ip}:${pc.porta})` : `Tempo real: ${textos[estado]}`;
  });
}

// ----------------------------- Início -----------------------------

async function iniciar() {
  ligarAbas();

  try {
    await iniciarBanco();
  } catch (erro) {
    $('aviso-config').hidden = false;
    $('aviso-config-texto').innerHTML = erro instanceof ErroConfiguracao
      ? erro.message
      : 'Não foi possível iniciar o sistema. Recarregue a página.';
    $('status').dataset.estado = 'offline';
    $('status').querySelector('.status__texto').textContent = 'Desligado';
    document.querySelectorAll('button, input').forEach((el) => {
      if (!el.classList.contains('aba')) el.disabled = true;
    });
    mostrarLogin();
    return;
  }

  pronto = true;
  aplicarInfo();
  $('link-celulares-copiar').addEventListener('click', async () => {
    const ok = await copiarTexto($('link-celulares-url').textContent);
    toast(ok ? '✓ Link dos celulares copiado' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
  });
  ligarIndicador();
  iniciarRecepcao();
  iniciarProjecao();
  iniciarAjustes();
  if (abaDoEndereco() === 'ajustes') abrirAjustes();

  // Avisos do servidor: ajustes salvos, celulares desconectados, cadastros alterados
  escutarTabela('sistema', async (tipo) => {
    if (tipo === 'config') {
      await atualizarInfo().catch(() => {});
      aplicarInfo();
      atualizarCultosRecepcao();
      atualizarCultosProjecao();
    }
    if (tipo === 'sessoes' || tipo === 'config') verificarSessao();
    if (['config', 'sessoes', 'mudou'].includes(tipo)) atualizarAjustes();
  });

  // Sessão da equipe da recepção (fica salva no aparelho)
  mostrarLogin();
  let logado = false;
  let chat = null;
  aoMudarSessao((sessao) => {
    if (sessao && !logado) {
      logado = true;
      ativarRecepcao();
      // Chat com o Studio (o mesmo botão do computador da projeção)
      chat = criarChat({
        origem: 'recepcao',
        aparelho: idAparelho,
        autor: nomeAparelho,
        ler: (depois) => lerChat(depois),
        enviar: (m) => enviarChat(m),
        assinar: (fn) => escutarTabela('chat', (tipo) => {
          if (tipo === 'chat') fn('chat');
          if (tipo === 'chat-apagado') fn('apagado');
        }),
      });
    } else if (!sessao && logado) {
      logado = false;
      desativarRecepcao();
      chat?.destruir();
      chat = null;
    }
  });

  // Ao voltar para a aba do navegador (ex.: celular ficou bloqueado), atualiza tudo.
  const atualizarTudo = () => {
    atualizarInfo().then(aplicarInfo).catch(() => {});
    verificarSessao();
    recarregarProjecao();
    recarregarRecepcao();
    atualizarAjustes();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') atualizarTudo();
  });
  window.addEventListener('online', atualizarTudo);
}

iniciar();
