// =====================================================================
//  realtime.js — recebe os avisos do servidor (Server-Sent Events)
//  e mostra o indicador "Ao vivo".
// =====================================================================

const assinantes = new Set();      // funções chamadas a cada mudança
const ouvintesStatus = new Set();
let fonte = null;
let estado = 'conectando';

function definirEstado(novo) {
  estado = navigator.onLine === false ? 'offline' : novo;
  ouvintesStatus.forEach((fn) => fn(estado));
}

function conectar() {
  if (fonte) return;
  fonte = new EventSource('/api/eventos');
  fonte.onopen = () => definirEstado('online');
  fonte.onmessage = (e) => {
    // "conectado" (inclusive após reconectar), "mudou", "config" ou "sessoes"
    definirEstado('online');
    assinantes.forEach((fn) => fn(e.data));
  };
  fonte.onerror = () => {
    // O navegador tenta reconectar sozinho a cada 2 segundos.
    definirEstado(fonte.readyState === EventSource.CLOSED ? 'offline' : 'conectando');
    if (fonte.readyState === EventSource.CLOSED) {
      fonte = null;
      setTimeout(conectar, 3000);
    }
  };
}

window.addEventListener('online', () => definirEstado(estado));
window.addEventListener('offline', () => definirEstado('offline'));

/** Recebe 'online' | 'conectando' | 'offline' sempre que a conexão muda. */
export function aoMudarConexao(fn) {
  ouvintesStatus.add(fn);
  fn(estado);
}

/**
 * Chama aoMudar() sempre que algum cadastro muda (e ao reconectar).
 * O nome da tabela é mantido para a mesma interface da versão Supabase.
 * Retorna uma função para cancelar.
 */
export function escutarTabela(_tabela, aoMudar) {
  assinantes.add(aoMudar);
  conectar();
  return async () => {
    assinantes.delete(aoMudar);
  };
}
