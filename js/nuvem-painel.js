// =====================================================================
//  nuvem-painel.js — cartão "Celulares pela internet (nuvem)" no Painel do PC.
//  • Ligado e principal: mostra a sincronização e os pedidos de outros PCs (Aprovar / Recusar).
//  • Em espera: outro PC está ligado recebendo os cadastros; este assume sozinho depois.
//  • Precisa ligar: mostra o CÓDIGO deste PC (um PC já ligado aprova) ou liga com a senha
//    de administrador do PC principal. A chave manual do Cloudflare fica em "Avançado".
// =====================================================================

let caixa = null;
let aoMudar = () => {};
let info = null;
let chaveNova = '';
let timer = null;
let ocupado = false;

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

const status = (cor, texto) => el('p', { class: `nv-status nv-status--${cor}`, role: 'status' }, el('i', { 'aria-hidden': 'true' }), texto);
const segs = (s) => (s == null ? '' : s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`);

function blocoVincular() {
  const v = info.vinculo || {};
  const campo = el('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '12', 'data-senha': 'admin',
    class: 'nv-senha', placeholder: 'Senha de administrador do PC principal', 'aria-label': 'Senha de administrador do PC principal' });
  const erro = el('p', { class: 'erro', role: 'alert' });
  return el('div', { class: 'nv-chave' },
    el('b', {}, 'Ligar este PC à nuvem'),
    el('p', { class: 'cartao__sub' }, 'Código deste PC:'),
    el('code', { class: 'nv-codigo', 'aria-live': 'polite' }, v.codigo || 'gerando…'),
    el('ol', {},
      el('li', {}, 'No PC que já está ligado à nuvem, abra o Painel › Celulares pela internet e clique em Aprovar ao lado deste código.'),
      el('li', {}, v.adminPossivel ? 'Ou digite abaixo a senha de administrador do PC principal:' : 'Ainda não tem um PC ligado? Envie este código para o responsável pela multimídia.')),
    v.adminPossivel ? el('form', { class: 'nv-acoes', onsubmit: async (ev) => {
      ev.preventDefault();
      erro.textContent = '';
      try { info = await pedir('/api/nuvem/vincular-senha', { senha: campo.value }); campo.value = ''; render(); aoMudar(info); } catch (e) { erro.textContent = e.message; }
    } }, campo, el('button', { type: 'submit', class: 'botao botao--primario' }, 'Ligar')) : null,
    erro);
}

function blocoPedidos() {
  const pedidos = info.pedidos || [];
  if (!pedidos.length) return null;
  return el('div', { class: 'nv-chave' },
    el('b', {}, 'Outros PCs pedindo para ligar'),
    ...pedidos.map((p) => el('div', { class: 'nv-pedido' },
      el('span', {}, `${p.nome} — código `, el('code', {}, p.codigo)),
      el('button', { type: 'button', class: 'botao botao--primario', onclick: () => acao('/api/nuvem/aprovar', { pcId: p.pcId, codigo: p.codigo }) }, 'Aprovar'),
      el('button', { type: 'button', class: 'botao', onclick: () => acao('/api/nuvem/remover', { pcId: p.pcId }) }, 'Recusar'))),
    el('p', { class: 'cartao__sub' }, 'Só aprove se o código for o mesmo que aparece na tela do outro PC.'));
}

function blocoPcs() {
  const pcs = (info.pcs || []).filter((p) => !p.este);
  if (!pcs.length) return null;
  return el('details', { class: 'nv-pcs' },
    el('summary', {}, `Outros PCs ligados (${pcs.length})`),
    ...pcs.map((p) => el('div', { class: 'nv-pedido' },
      el('span', {}, `${p.nome} · ${p.vistoHa == null ? 'nunca' : `visto há ${segs(p.vistoHa)}`}${p.versao ? ` · ${p.versao}` : ''}`),
      el('button', { type: 'button', class: 'botao', onclick: () => {
        if (confirm(`Desligar o PC "${p.nome}" da nuvem? Ele vai precisar ser aprovado de novo.`)) acao('/api/nuvem/remover', { pcId: p.pcId });
      } }, 'Desligar'))));
}

function blocoAvancado() {
  return el('details', { class: 'nv-pcs' },
    el('summary', {}, 'Avançado (chave manual do Cloudflare)'),
    el('p', { class: 'cartao__sub' }, 'Só para instalações antigas: a mesma chave precisa estar no Cloudflare como secret CHAVE_PC.'),
    chaveNova ? el('div', { class: 'nv-chave' }, el('b', {}, 'Chave nova (aparece só agora):'), el('code', {}, chaveNova),
      el('div', { class: 'nv-acoes' }, el('button', { type: 'button', class: 'botao', onclick: copiarChave }, 'Copiar chave'))) : null,
    el('div', { class: 'nv-acoes' },
      el('button', { type: 'button', class: 'botao', onclick: gerar }, 'Gerar chave'),
      el('button', { type: 'button', class: 'botao', onclick: colar }, 'Colar chave'),
      info.configurada && !info.chaveDoAmbiente ? el('button', { type: 'button', class: 'botao', onclick: () => ligar(!info.ligada) }, info.ligada ? 'Desligar a nuvem' : 'Ligar a nuvem') : null));
}

function render() {
  if (!caixa || !info) return;
  let topo;
  if (!info.ligada) topo = status('cinza', 'Nuvem desligada neste computador.');
  else if (info.espera) topo = status('azul', `Em espera: o PC "${info.espera.nome}" está ligado e recebendo os cadastros. Este assume sozinho quando aquele desligar.`);
  else if (info.online) {
    const ha = info.ultimaOk ? Math.max(0, Math.round(Date.now() / 1000 - info.ultimaOk)) : 0;
    topo = status('verde', `Conectado · este PC é o principal · sincronizado há ${ha} s${info.recebidos ? ` · ${info.recebidos} recebido(s)` : ''}`);
  } else if (info.vinculo) topo = status('ambar', 'Este PC ainda não está ligado à nuvem.');
  else topo = status('ambar', info.erro ? `Sem conexão com a nuvem: ${info.erro}` : 'Conectando…');
  caixa.replaceChildren(...[
    topo,
    el('p', { class: 'cartao__sub' }, 'Link para mandar à equipe: ', el('a', { href: `${info.endereco}/`, target: '_blank', rel: 'noopener' }, `${info.endereco}/`)),
    info.ligada && info.vinculo ? blocoVincular() : null,
    info.espera ? el('div', { class: 'nv-acoes' }, el('button', { type: 'button', class: 'botao', onclick: () => {
      if (confirm(`Fazer ESTE computador receber os cadastros agora? O PC "${info.espera.nome}" passa a esperar.`)) acao('/api/nuvem/assumir', {});
    } }, 'Usar este PC como principal')) : null,
    info.online ? blocoPedidos() : null,
    info.online ? blocoPcs() : null,
    blocoAvancado(),
  ].filter(Boolean));
}

async function acao(url, corpo) {
  if (ocupado) return;
  ocupado = true;
  try { info = await pedir(url, corpo); render(); aoMudar(info); } catch (e) { alert(e.message); } finally { ocupado = false; }
}

async function copiarChave() {
  try { await navigator.clipboard.writeText(chaveNova); alert('Chave copiada.'); } catch { prompt('Copie a chave:', chaveNova); }
}

async function gerar() {
  if (!confirm('Gerar uma chave mestra nova? Só use se você vai colocar a MESMA chave no Cloudflare (CHAVE_PC).')) return;
  try { const r = await pedir('/api/nuvem/gerar-chave', {}); chaveNova = r.chave; info = r; render(); aoMudar(info); } catch (e) { alert(e.message); }
}

async function colar() {
  const chave = prompt('Cole a chave (a mesma do secret CHAVE_PC no Cloudflare):');
  if (!chave) return;
  try { info = await pedir('/api/nuvem', { chave: chave.trim(), ligada: true }); render(); aoMudar(info); } catch (e) { alert(e.message); }
}

async function ligar(sim) {
  try { info = await pedir('/api/nuvem', { ligada: sim }); render(); aoMudar(info); } catch (e) { alert(e.message); }
}

async function atualizar() {
  // Não redesenha enquanto alguém digita a senha no cartão
  const digitando = caixa && caixa.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
  try {
    const novo = await pedir('/api/nuvem');
    info = novo;
    if (!digitando) render();
    aoMudar(info);
  } catch { /* fora do PC: nada */ }
  clearTimeout(timer);
  timer = setTimeout(atualizar, 4000);
}

export function iniciarNuvem(elemento, callback) {
  caixa = elemento;
  aoMudar = callback || (() => {});
  atualizar();
}
