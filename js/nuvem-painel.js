// =====================================================================
//  nuvem-painel.js — cartão "Celulares pela internet (nuvem)" no Painel do PC.
//  Mostra se o PC está sincronizando com cadastrar-recepcao.pages.dev e cuida da chave
//  (gerar uma vez, copiar para o Cloudflare como secret CHAVE_PC, ou colar uma existente).
// =====================================================================

let caixa = null;
let aoMudar = () => {};
let info = null;
let chaveNova = '';
let timer = null;

async function pedir(url, corpo) {
  const r = await fetch(url, corpo === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || `Erro ${r.status}`);
  return d;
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

function situacao() {
  if (!info.configurada) return { cor: 'cinza', texto: 'Ainda não ligado: gere a chave abaixo e coloque no Cloudflare.' };
  if (!info.ligada) return { cor: 'cinza', texto: 'Desligado neste computador.' };
  if (info.online) {
    const ha = info.ultimaOk ? Math.max(0, Math.round(Date.now() / 1000 - info.ultimaOk)) : 0;
    return { cor: 'verde', texto: `Conectado · sincronizado há ${ha} s${info.recebidos ? ` · ${info.recebidos} recebido(s) desde que o programa abriu` : ''}` };
  }
  return { cor: 'ambar', texto: info.erro ? `Sem conexão com a nuvem: ${info.erro}` : 'Conectando…' };
}

function render() {
  if (!caixa || !info) return;
  const s = situacao();
  caixa.replaceChildren(...[
    el('p', { class: `nv-status nv-status--${s.cor}`, role: 'status' }, el('i', { 'aria-hidden': 'true' }), s.texto),
    el('p', { class: 'cartao__sub' }, 'Link para mandar à equipe: ', el('a', { href: `${info.endereco}/`, target: '_blank', rel: 'noopener' }, `${info.endereco}/`)),
    chaveNova ? el('div', { class: 'nv-chave' },
      el('b', {}, 'Chave nova (aparece só agora):'),
      el('code', {}, chaveNova),
      el('ol', {},
        el('li', {}, 'Copie a chave.'),
        el('li', {}, 'No Cloudflare: Workers e Pages › cadastrar-recepcao › Settings › Variables and Secrets › Add › tipo Secret, nome CHAVE_PC, cole a chave e salve.'),
        el('li', {}, 'Em Deployments, clique em "Retry deployment" no mais recente (para a chave valer).')),
      el('div', { class: 'nv-acoes' },
        el('button', { type: 'button', class: 'botao', onclick: copiarChave }, 'Copiar chave'),
        el('button', { type: 'button', class: 'botao', onclick: () => { chaveNova = ''; render(); } }, 'Já coloquei no Cloudflare'))) : null,
    el('div', { class: 'nv-acoes' },
      info.configurada && !info.chaveDoAmbiente ? el('button', { type: 'button', class: 'botao', onclick: () => ligar(!info.ligada) }, info.ligada ? 'Desligar a nuvem' : 'Ligar a nuvem') : null,
      el('button', { type: 'button', class: 'botao', onclick: gerar }, info.configurada ? 'Gerar chave nova' : 'Gerar chave'),
      el('button', { type: 'button', class: 'botao', onclick: colar }, 'Colar chave existente')),
    info.configurada ? el('p', { class: 'cartao__sub' }, `Chave atual termina em …${info.chaveFinal}.`) : null,
  ].filter(Boolean));
}

async function copiarChave() {
  try { await navigator.clipboard.writeText(chaveNova); alert('Chave copiada.'); } catch { prompt('Copie a chave:', chaveNova); }
}

async function gerar() {
  if (info.configurada && !confirm('Gerar uma chave nova? A antiga para de funcionar até você trocar no Cloudflare também.')) return;
  try {
    const r = await pedir('/api/nuvem/gerar-chave', {});
    chaveNova = r.chave;
    info = r;
    render();
    aoMudar(info);
  } catch (e) { alert(e.message); }
}

async function colar() {
  const chave = prompt('Cole a chave do PC (a mesma do secret CHAVE_PC no Cloudflare):');
  if (!chave) return;
  try { info = await pedir('/api/nuvem', { chave: chave.trim(), ligada: true }); render(); aoMudar(info); } catch (e) { alert(e.message); }
}

async function ligar(sim) {
  try { info = await pedir('/api/nuvem', { ligada: sim }); render(); aoMudar(info); } catch (e) { alert(e.message); }
}

async function atualizar() {
  try {
    info = await pedir('/api/nuvem');
    render();
    aoMudar(info);
  } catch { /* fora do PC: nada */ }
  clearTimeout(timer);
  timer = setTimeout(atualizar, 5000);
}

export function iniciarNuvem(elemento, callback) {
  caixa = elemento;
  aoMudar = callback || (() => {});
  atualizar();
}
