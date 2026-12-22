// =====================================================================
//  holyrics.js — "Sincronizar com o Holyrics" (Configurações › Link e
//  Holyrics): token, situação da ligação e as duas automações.
//  O token só vai (nunca volta) para o servidor deste computador.
// =====================================================================

import { api } from './estado.js';
import { $, ligarSegmento, marcarSegmento } from './dom.js';
import { toast } from '../utils.js';

const ROTA = '/api/projecao/holyrics';

function mostrar(d) {
  const caixa = $('holy-estado');
  caixa.dataset.estado = d.estado;
  caixa.querySelector('span').textContent = d.texto;
  $('holy-token').placeholder = d.temToken ? 'Token salvo (cole outro para trocar)' : 'Cole aqui';
  if (document.activeElement !== $('holy-porta')) $('holy-porta').value = d.porta;
  $('holy-ligar').textContent = d.temToken ? 'Testar' : 'Ligar';
  $('holy-desligar').hidden = !d.temToken;
  $('holy-opcoes').hidden = !d.temToken;
  marcarSegmento($('holy-modo'), d.modo);
  $('holy-sair').checked = d.sairQuandoMudar;
}

export async function atualizarHolyrics() {
  try { mostrar(await api(ROTA)); } catch { /* sem conexão com o servidor: mantém o que está na tela */ }
}

async function salvar(dados, aoDarCerto) {
  try {
    const d = await api(ROTA, dados);
    mostrar(d);
    if (aoDarCerto) aoDarCerto(d);
  } catch (e) {
    toast(e.message, 'erro');
    atualizarHolyrics();
  }
}

export function iniciarHolyrics() {
  $('holy-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = $('holy-token').value.trim();
    if (!token && $('holy-desligar').hidden) { $('holy-token').focus(); toast('Cole o token do Holyrics', 'erro'); return; }
    $('holy-ligar').disabled = true;
    await salvar({ porta: $('holy-porta').value, ...(token ? { token } : {}) }, (d) => {
      $('holy-token').value = '';
      toast(d.estado === 'ligado' ? '✓ Ligado ao Holyrics' : d.texto, d.estado === 'ligado' ? 'ok' : 'erro');
    });
    $('holy-ligar').disabled = false;
  });
  $('holy-desligar').addEventListener('click', () => salvar({ desligar: true }, () => toast('Holyrics desligado do Studio')));
  ligarSegmento($('holy-modo'), (modo) => salvar({ modo }));
  $('holy-sair').addEventListener('change', (e) => salvar({ sairQuandoMudar: e.target.checked }));
  $('holy-guia').addEventListener('click', () => window.guiaNT?.iniciar('holyrics'));
}
