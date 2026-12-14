// =====================================================================
//  nuvem-studio.js — no Studio: "N nomes chegaram da nuvem" quando o PC liga e busca
//  o que a recepção cadastrou enquanto ele estava desligado (ou sem internet).
// =====================================================================

const VISTA = 'nuvem-chegada-vista';
let faixa = null;

function mostrar(chegada) {
  if (!chegada || !chegada.n) return;
  try { if (Number(localStorage.getItem(VISTA) || 0) >= chegada.em) return; } catch { /* sem armazenamento */ }
  if (!faixa) {
    faixa = document.createElement('div');
    faixa.className = 'app-faixa';
    faixa.dataset.estado = 'reiniciando';
    faixa.setAttribute('role', 'status');
    document.body.prepend(faixa);
  }
  const texto = document.createElement('span');
  texto.className = 'app-faixa__texto';
  texto.textContent = `☁ ${chegada.n} ${chegada.n === 1 ? 'nome chegou' : 'nomes chegaram'} da nuvem: ${chegada.nomes.slice(0, 8).join(', ')}${chegada.n > 8 ? '…' : ''}`;
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'app-faixa__btn';
  ok.textContent = 'Ok';
  ok.addEventListener('click', () => {
    try { localStorage.setItem(VISTA, String(chegada.em)); } catch { /* sem armazenamento */ }
    faixa.hidden = true;
  });
  faixa.replaceChildren(texto, ok);
  faixa.hidden = false;
}

export async function iniciarNuvemStudio() {
  try {
    const r = await fetch('/api/nuvem', { cache: 'no-store' });
    if (r.ok) {
      const info = await r.json();
      // Só avisa o que chegou nos últimos 30 minutos
      if (info.chegada && Date.now() / 1000 - info.chegada.em < 1800) mostrar(info.chegada);
    }
  } catch { /* sem nuvem */ }
}

export function aoEventoNuvem(d) {
  mostrar({ em: Date.now() / 1000, n: d.chegaram, nomes: d.nomes || [] });
}
