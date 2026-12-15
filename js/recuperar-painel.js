// recuperar-painel.js — cartão "Recuperar backup" no Painel do PC.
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
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v);
  }
  e.append(...filhos.filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

export async function iniciarRecuperar(caixa) {
  if (!caixa) return;
  let info;
  try { info = await pedir('/api/recuperar'); } catch { caixa.closest('section')?.remove(); return; }
  const esperando = info.esperando || [];
  caixa.replaceChildren(...[
    el('p', { class: 'cartao__sub' }, 'Para trazer dados de uma instalação antiga: copie a pasta antiga inteira para dentro de ',
      el('code', {}, info.pasta), ' e reinicie o programa. Nada do que existe hoje é apagado.'),
    esperando.length ? el('p', { class: 'nv-status nv-status--ambar', role: 'status' }, el('i', { 'aria-hidden': 'true' }),
      `Esperando para recuperar: ${esperando.join(', ')}`) : null,
    info.ultimo ? el('p', { class: 'nv-status nv-status--verde', role: 'status' }, el('i', { 'aria-hidden': 'true' }),
      `${info.ultimo.resumo} (${new Date(info.ultimo.em).toLocaleString('pt-BR')})`) : null,
    el('div', { class: 'nv-acoes' },
      el('button', { type: 'button', class: 'botao', onclick: async () => { try { await pedir('/api/recuperar/abrir-pasta', {}); } catch (e) { alert(e.message); } } }, 'Abrir a pasta RECUPERAR-BACKUP'),
      esperando.length ? el('button', { type: 'button', class: 'botao', onclick: async () => {
        try {
          const r = await pedir('/api/recuperar/agora', {});
          alert(r.ultimo ? `${r.ultimo.resumo}\n\nFeche e abra o programa para os slides e vídeos aparecerem.` : 'Nada para recuperar.');
          iniciarRecuperar(caixa);
        } catch (e) { alert(e.message); }
      } }, 'Recuperar agora') : null),
  ].filter(Boolean));
}
