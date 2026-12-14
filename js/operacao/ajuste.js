// =====================================================================
//  ajuste.js — o conteúdo de cada painel cabe no tamanho que o usuário
//  deixou: em vez de barra de rolagem, ele diminui (até 60%).
//  (Slides e Nomes têm listas que rolam sozinhas; Telas e Controles já
//  se ajustam pelo tamanho com consultas de contêiner.)
// =====================================================================

const MINIMO = 0.75;
const PAINEIS = ['fundo'];

function embrulhar(corpo) {
  let wrap = corpo.querySelector(':scope > .op3-ajuste');
  if (wrap) return wrap;
  wrap = document.createElement('div');
  wrap.className = 'op3-ajuste';
  while (corpo.firstChild) wrap.append(corpo.firstChild);
  corpo.append(wrap);
  return wrap;
}

function ajustar(corpo, wrap) {
  const estilo = getComputedStyle(corpo);
  const disp = corpo.clientHeight - parseFloat(estilo.paddingTop) - parseFloat(estilo.paddingBottom);
  if (disp <= 0) return;
  wrap.style.zoom = '';
  const natural = wrap.scrollHeight;
  if (!natural) return;
  const z = Math.max(MINIMO, Math.min(1, disp / natural));
  if (z < 0.995) wrap.style.zoom = String(Math.floor(z * 1000) / 1000);
  corpo.classList.toggle('op3-ajustado', z < 0.995);
}

export function iniciarAjuste() {
  for (const nome of PAINEIS) {
    const painel = document.querySelector(`.op3-painel[data-painel="${nome}"]`);
    const corpo = painel?.querySelector('.op3-painel__corpo');
    if (!corpo) continue;
    const wrap = embrulhar(corpo);
    let quadro = 0;
    const agendar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => ajustar(corpo, wrap));
    };
    new ResizeObserver(agendar).observe(corpo);
    // Conteúdo mudou (abriu outro grupo, mais controles…): confere de novo, mas só quando parar
    // de mexer (arrastar um controle não fica remedindo a cada quadro)
    let espera = 0;
    new MutationObserver(() => { clearTimeout(espera); espera = setTimeout(agendar, 250); })
      .observe(wrap, { childList: true, subtree: true });
    agendar();
  }
}
