// =====================================================================
//  painel.js — painel do computador da projeção (abre pelo INICIAR.bat).
//  Mostra o link/QR Code dos celulares, como abrir, a escolha do navegador
//  e o botão para desligar o sistema (já que não há janela do CMD).
// =====================================================================

import { confirmar, copiarTexto, toast } from './utils.js';
import { iniciarAtualizacao } from './atualizacao.js';
import { iniciarNuvem } from './nuvem-painel.js';
import { iniciarRecuperar } from './recuperar-painel.js';

const $ = (id) => document.getElementById(id);

async function api(caminho, corpo) {
  const r = await fetch(caminho, {
    method: corpo ? 'POST' : 'GET',
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
    cache: 'no-store',
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(dados.erro || `Erro ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return dados;
}

function estado(ligado) {
  const el = $('status');
  el.dataset.estado = ligado ? 'online' : 'offline';
  el.querySelector('.status__texto').textContent = ligado ? 'Sistema ligado' : 'Desligado';
}

function botaoNavegador(nav, escolhido) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'botao navegador' + (nav.id === escolhido ? ' navegador--escolhido' : '');
  b.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
  const nome = document.createElement('span');
  nome.textContent = nav.nome;
  b.append(nome);
  if (nav.id === escolhido) {
    const selo = document.createElement('small');
    selo.textContent = 'último usado';
    b.append(selo);
  }
  b.addEventListener('click', async () => {
    try {
      await api('/api/painel/abrir', { pagina: 'projecao', navegador: nav.id });
      document.querySelectorAll('.navegador').forEach((x) => x.classList.remove('navegador--escolhido'));
      b.classList.add('navegador--escolhido');
      toast(`✓ Abrindo no ${nav.nome}`);
    } catch (err) {
      toast(err.message, 'erro');
    }
  });
  return b;
}

let linkLocal = '';
let linkNuvem = '';
let modoQr = 'nuvem';

/** QR/link: pela internet (nuvem, quando ligada) ou pela rede da igreja. */
function mostrarQr(modo) {
  modoQr = modo;
  const nuvem = modo === 'nuvem' && Boolean(linkNuvem);
  const url = nuvem ? linkNuvem : linkLocal;
  if (!url) return;
  $('link').textContent = url;
  $('qr').src = `/api/qr.svg?texto=${encodeURIComponent(url)}`;
  $('qr-texto').textContent = nuvem
    ? 'Funciona em qualquer internet (Wi-Fi ou dados móveis). Os nomes chegam aqui em segundos.'
    : 'O celular precisa estar no mesmo Wi-Fi deste computador.';
  $('qr-modo').hidden = !linkNuvem;
  document.querySelectorAll('#qr-modo button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modo === (nuvem ? 'nuvem' : 'local'))));
}
document.querySelectorAll('#qr-modo button').forEach((b) => b.addEventListener('click', () => mostrarQr(b.dataset.modo)));

async function carregar() {
  let p;
  try {
    p = await api('/api/painel');
  } catch (err) {
    if (err.status === 403) {
      $('fora-do-pc').hidden = false;
      estado(true);
      return;
    }
    estado(false);
    $('desligado').hidden = false;
    return;
  }
  estado(true);
  $('conteudo-painel').hidden = false;
  $('titulo-sistema').textContent = p.titulo;
  document.title = `Painel · ${p.titulo}`;

  linkLocal = p.enderecoRecepcao;
  mostrarQr(modoQr);
  $('sem-rede').hidden = !p.semRede;
  $('outros').hidden = !p.outrosEnderecos.length;
  $('outros-lista').replaceChildren(...p.outrosEnderecos.map((u) => {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = u;
    li.append(code);
    return li;
  }));

  const navs = [...p.navegadores, { id: 'padrao', nome: 'Navegador padrão' }];
  $('navegadores').replaceChildren(...navs.map((n) => botaoNavegador(n, p.navegadorEscolhido)));

  const avisos = [];
  if (!p.adminConfigurado) avisos.push('Primeiro acesso: abra os Ajustes para criar a senha de administrador.');
  if (!p.senhaRecepcaoDefinida) avisos.push('A recepção está sem senha: defina uma nos Ajustes.');
  $('info-adm').textContent = avisos.join(' ') || 'Senhas, cultos, título, prazo e planilha';
  $('info-adm').classList.toggle('alerta', avisos.length > 0);
  $('info-adm').closest('.pn-acesso')?.classList.toggle('pn-acesso--aviso', avisos.length > 0);
}

$('copiar-link').addEventListener('click', async () => {
  const ok = await copiarTexto($('link').textContent);
  toast(ok ? '✓ Link copiado' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
});

$('desligar').addEventListener('click', async () => {
  const sim = await confirmar({
    titulo: 'Desligar o sistema?',
    texto: 'Os celulares da recepção e a projeção param de atualizar. Os nomes continuam salvos. Para ligar de novo, use o INICIAR.bat.',
    botao: 'Desligar',
  });
  if (!sim) return;
  try {
    await api('/api/painel/desligar', {});
  } catch { /* já desligou */ }
  $('conteudo-painel').hidden = true;
  $('desligado').hidden = false;
  estado(false);
});

carregar();
iniciarAtualizacao({ cartao: document.getElementById('pn-app') });
iniciarNuvem(document.getElementById('pn-nuvem'), (info) => {
  linkNuvem = info.ligada ? `${info.endereco}/` : '';
  mostrarQr(modoQr);
});
iniciarRecuperar(document.getElementById('pn-recuperar'));
