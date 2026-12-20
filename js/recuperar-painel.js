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
  const ult = info.ultimo;
  caixa.replaceChildren(...[
    el('p', { class: 'cartao__sub' }, 'Para trazer dados de uma instalação antiga, copie para dentro de ',
      el('code', {}, info.pasta),
      ' a pasta antiga inteira, só a pasta "dados", só o arquivo visitantes.db, a pasta da biblioteca (vídeos e imagens), um .zip ou planilhas .csv. ',
      'Depois clique em "Recuperar agora". Nada do que existe hoje é apagado.'),
    esperando.length ? el('p', { class: 'nv-status nv-status--ambar', role: 'status' }, el('i', { 'aria-hidden': 'true' }),
      `Esperando para recuperar: ${esperando.join(', ')}`) : null,
    ult ? el('p', { class: `nv-status ${ult.ok === false ? 'nv-status--vermelho' : 'nv-status--verde'}`, role: 'status' },
      el('i', { 'aria-hidden': 'true' }), `${ult.resumo} (${new Date(ult.em).toLocaleString('pt-BR')})`) : null,
    ult?.relatorio ? el('details', { class: 'pn-relatorio' }, el('summary', {}, 'Ver relatório'),
      el('pre', {}, ult.relatorio)) : null,
    el('div', { class: 'nv-acoes' },
      el('button', { type: 'button', class: 'botao', onclick: async () => { try { await pedir('/api/recuperar/abrir-pasta', {}); } catch (e) { alert(e.message); } } }, 'Abrir a pasta RECUPERAR-BACKUP'),
      el('button', { type: 'button', class: 'botao botao--primario', disabled: esperando.length ? null : 'disabled', onclick: async (ev) => {
        const b = ev.currentTarget;
        b.disabled = true; b.textContent = 'Recuperando…';
        try {
          const r = await pedir('/api/recuperar/agora', {});
          if (!r.ultimo) alert('A pasta RECUPERAR-BACKUP está vazia.');
          else alert(r.ultimo.ok ? `${r.ultimo.resumo}\n\nJá está tudo no Studio (biblioteca e slides).` : r.ultimo.resumo);
        } catch (e) { alert(e.message); }
        iniciarRecuperar(caixa);
      } }, 'Recuperar agora')),
  ].filter(Boolean));
}
