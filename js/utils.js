// =====================================================================
//  utils.js — funções auxiliares sem dependência do banco.
// =====================================================================

const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'di', 'du', 'e', "d'"]);

/** Remove espaços extras e padroniza maiúsculas: "joão  PEDRO da silva" -> "João Pedro da Silva". */
export function normalizarNome(nome) {
  return String(nome || '')
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((parte, i) => {
      const min = parte.toLocaleLowerCase('pt-BR');
      if (i > 0 && PARTICULAS.has(min)) return min;
      // Mantém nomes já escritos com maiúsculas internas (ex.: "McDonald"),
      // corrige apenas o que veio todo minúsculo ou todo maiúsculo.
      const tudoIgual = parte === min || parte === parte.toLocaleUpperCase('pt-BR');
      const base = tudoIgual ? min : parte;
      return base.charAt(0).toLocaleUpperCase('pt-BR') + base.slice(1);
    })
    .join(' ');
}

/** Só os dígitos de um texto. */
export function digitos(texto) {
  return String(texto || '').replace(/\D/g, '');
}

/** Máscara de telefone brasileiro: (81) 3456-7890 ou (81) 98765-4321. */
export function mascaraTelefone(valor) {
  const d = digitos(valor).slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Telefone vazio é válido (é opcional); preenchido precisa ter DDD + 8 ou 9 dígitos. */
export function telefoneValido(valor) {
  const n = digitos(valor).length;
  return n === 0 || n === 10 || n === 11;
}

/** "1 nome" / "3 nomes" */
export function plural(n, singular, pluralForma) {
  return `${n} ${n === 1 ? singular : pluralForma}`;
}

/** Data/hora curta: "dom 15/11 · 19:42" */
export function formatarDataHora(iso) {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${dia} · ${hora}`;
}

/** Copia texto para a área de transferência (API Clipboard com alternativa antiga). */
export async function copiarTexto(texto) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      /* segue para a alternativa */
    }
  }
  const area = document.createElement('textarea');
  area.value = texto;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
  document.body.appendChild(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, texto.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/** Mensagem rápida no rodapé da tela. */
let toastTimer;
export function toast(mensagem, tipo = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = mensagem;
  el.classList.toggle('erro-toast', tipo === 'erro');
  el.classList.add('visivel');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visivel'), tipo === 'erro' ? 4200 : 2200);
}

/** Agrupa chamadas seguidas em uma só (útil para várias mudanças em tempo real). */
export function debounce(fn, ms = 150) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

/** Traduz erros do servidor/rede para mensagens claras. */
export function mensagemErro(erro) {
  const msg = String(erro?.message || erro || '');
  if (/failed to fetch|network|load failed/i.test(msg)) return 'Sem conexão com o computador da projeção. Confira o Wi-Fi e se o sistema está ligado.';
  return msg || 'Algo deu errado. Tente novamente.';
}

/** Caixa de confirmação própria (substitui o confirm() do navegador). */
export function confirmar({ titulo, texto, botao = 'Confirmar', cancelar: rotuloCancelar = 'Cancelar' }) {
  const $ = (id) => document.getElementById(id);
  return new Promise((resolver) => {
    const modal = $('modal');
    const cancelar = $('modal-cancelar');
    const ok = $('modal-confirmar');
    const anterior = document.activeElement;
    $('modal-titulo').textContent = titulo;
    $('modal-texto').textContent = texto;
    ok.textContent = botao;
    cancelar.textContent = rotuloCancelar;
    modal.hidden = false;
    cancelar.focus();

    const fechar = (resposta) => {
      modal.hidden = true;
      cancelar.removeEventListener('click', aoCancelar);
      ok.removeEventListener('click', aoConfirmar);
      modal.removeEventListener('click', aoFundo);
      document.removeEventListener('keydown', aoTecla);
      anterior?.focus?.();
      resolver(resposta);
    };
    const aoCancelar = () => fechar(false);
    const aoConfirmar = () => fechar(true);
    const aoFundo = (e) => { if (e.target === modal) fechar(false); };
    const aoTecla = (e) => {
      if (e.key === 'Escape') fechar(false);
      if (e.key === 'Tab') { // mantém o foco dentro da caixa
        e.preventDefault();
        (document.activeElement === cancelar ? ok : cancelar).focus();
      }
    };

    cancelar.addEventListener('click', aoCancelar);
    ok.addEventListener('click', aoConfirmar);
    modal.addEventListener('click', aoFundo);
    document.addEventListener('keydown', aoTecla);
  });
}
