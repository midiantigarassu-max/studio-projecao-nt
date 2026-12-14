// =====================================================================
//  atualizacao.js — versão do app e "Atualizar" (Painel e Studio).
//  • Faixa no topo quando há versão nova: Novidades / Atualizar agora.
//  • Cartão "Aplicativo" (versão, pasta dos dados, procurar, atualizar sozinho).
//  • Durante a troca: mostra o progresso e recarrega a página quando o app novo voltar.
//  Só funciona no computador da projeção (o servidor recusa nos celulares).
// =====================================================================

let info = null;
let timer = null;
let cartao = null;

async function pedir(url, corpo) {
  const r = await fetch(url, corpo === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || `Erro ${r.status}`);
  return dados;
}

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

function faixa() {
  let f = document.getElementById('app-faixa');
  if (!f) {
    f = el('div', { id: 'app-faixa', class: 'app-faixa', role: 'status', 'aria-live': 'polite' });
    document.body.prepend(f);
  }
  return f;
}

function renderizarFaixa() {
  const f = faixa();
  const a = info;
  const mostrar = a && (a.nova || a.baixando || a.reiniciando);
  f.hidden = !mostrar;
  if (!mostrar) return;
  f.dataset.estado = a.reiniciando ? 'reiniciando' : a.baixando ? 'baixando' : 'nova';
  const textoNotas = (a.notas || '').trim();
  f.replaceChildren(...[
    el('span', { class: 'app-faixa__ico', 'aria-hidden': 'true' }, a.reiniciando ? '⟳' : '⬆'),
    el('span', { class: 'app-faixa__texto' },
      a.reiniciando ? 'Atualizado! Reiniciando o sistema… a página volta sozinha.'
        : a.baixando ? `Baixando a versão ${a.nova}… ${a.progresso || 0}%`
          : `Nova versão ${a.nova} disponível (você está na ${a.versao}).`),
    a.baixando ? el('progress', { max: '100', value: String(a.progresso || 0), class: 'app-faixa__barra' }) : null,
    !a.baixando && !a.reiniciando && textoNotas ? el('details', { class: 'app-faixa__notas' },
      el('summary', {}, 'Novidades'), el('pre', {}, textoNotas)) : null,
    !a.baixando && !a.reiniciando && a.modo === 'exe'
      ? el('button', { type: 'button', class: 'app-faixa__btn', onclick: instalar }, 'Atualizar agora') : null,
    !a.baixando && !a.reiniciando && a.modo !== 'exe'
      ? el('span', { class: 'app-faixa__dica' }, 'Para atualizar sozinho, use o aplicativo StudioProjecaoNT.exe.') : null,
  ].filter(Boolean));
}

function renderizarCartao() {
  if (!cartao || !info) return;
  const a = info.atualizacao || info;
  const quando = a.verificadoEm ? new Date(a.verificadoEm * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ainda não';
  cartao.replaceChildren(...[
    el('div', { class: 'app-cartao__linha' },
      el('b', {}, `Versão ${a.versao}`),
      el('span', { class: 'app-cartao__modo' }, a.modo === 'exe' ? 'aplicativo' : 'modo .bat')),
    el('p', { class: 'app-cartao__sub' },
      a.erro ? `⚠ ${a.erro}` : a.nova ? `Versão ${a.nova} disponível.` : `Em dia. Última consulta: ${quando}.`),
    info.pastaDados ? el('p', { class: 'app-cartao__sub' }, 'Dados: ', el('code', {}, info.pastaDados)) : null,
    el('div', { class: 'app-cartao__acoes' },
      el('button', { type: 'button', class: 'botao botao--p', onclick: verificar }, 'Procurar atualização'),
      a.nova && a.modo === 'exe' ? el('button', { type: 'button', class: 'botao botao--p botao--primario', onclick: instalar }, `Atualizar para ${a.nova}`) : null,
      info.pastaDados ? el('button', { type: 'button', class: 'botao botao--p', onclick: abrirPasta }, 'Abrir pasta dos dados') : null),
    a.modo === 'exe' ? el('label', { class: 'app-cartao__auto' },
      el('input', { type: 'checkbox', checked: a.automatica, onchange: (e) => definirAutomatica(e.target.checked) }),
      ' Atualizar sozinho (instala quando não houver nada projetando)') : null,
  ].filter(Boolean));
}

function aplicar(dados) {
  info = dados.atualizacao ? { ...info, ...dados, ...dados.atualizacao } : { ...info, ...dados };
  renderizarFaixa();
  renderizarCartao();
  agendar();
}

function agendar() {
  clearTimeout(timer);
  const rapido = info?.baixando || info?.reiniciando;
  timer = setTimeout(rapido && info?.reiniciando ? esperarVoltar : carregar, rapido ? 1000 : 60000);
}

async function carregar() {
  try { aplicar(await pedir('/api/app/atualizacao')); } catch { agendar(); }
}

async function verificar() {
  try { aplicar(await pedir('/api/app/atualizacao/verificar', {})); } catch (e) { alert(e.message); }
}

async function instalar() {
  if (!confirm(`Atualizar para a versão ${info.nova}?\n\nO sistema reinicia sozinho (uns 10 segundos). Os dados não são mexidos.`)) return;
  try { aplicar(await pedir('/api/app/atualizacao/instalar', {})); } catch (e) { alert(e.message); }
}

async function definirAutomatica(ligada) {
  try { aplicar(await pedir('/api/app/atualizacao/automatica', { ligada })); } catch (e) { alert(e.message); }
}

async function abrirPasta() {
  try { await pedir('/api/app/abrir-pasta', {}); } catch (e) { alert(e.message); }
}

/** O app antigo desligou: espera o novo responder e recarrega a página. */
async function esperarVoltar() {
  const versaoAntiga = info?.versao;
  for (let i = 0; i < 90; i += 1) {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      const r = await fetch('/api/status', { cache: 'no-store' });
      const s = await r.json();
      if (s.versao && s.versao !== versaoAntiga) { location.reload(); return; }
    } catch { /* ainda reiniciando */ }
  }
  location.reload();
}

/**
 * opcoes.cartao: elemento onde montar o cartão "Aplicativo" (opcional).
 * Para o Studio, chame também aoEventoAtualizacao(dados) quando chegar o evento em tempo real.
 */
export async function iniciarAtualizacao(opcoes = {}) {
  cartao = opcoes.cartao || null;
  try {
    aplicar(await pedir('/api/app/info'));
  } catch {
    // Fora do computador da projeção (celular): não mostra nada
  }
}

export function aoEventoAtualizacao(dados) {
  if (dados) aplicar(dados);
}
