// =====================================================================
//  culto.js — listas por culto/evento e data.
//  O culto é escolhido sozinho pelo dia da semana e o horário do aparelho
//  (computador ou celular), conforme a lista de cultos do administrador.
// =====================================================================

export const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Data local do aparelho no formato AAAA-MM-DD. */
export function hojeISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function minutosDe(hora) {
  const [h, m] = String(hora).split(':').map(Number);
  return h * 60 + m;
}

/**
 * Culto de hoje mais próximo do horário atual (ex.: domingo 16h -> culto de domingo 18h).
 * Retorna null se não houver culto cadastrado para o dia de hoje.
 */
export function cultoAutomatico(cultos, agora = new Date()) {
  const hoje = (cultos || []).filter((c) => Number(c.dia) === agora.getDay());
  if (!hoje.length) return null;
  const minAgora = agora.getHours() * 60 + agora.getMinutes();
  return hoje.reduce((melhor, c) =>
    Math.abs(minutosDe(c.hora) - minAgora) < Math.abs(minutosDe(melhor.hora) - minAgora) ? c : melhor);
}

/** Lista automática de agora: { tipo, culto, data } ou null. */
export function listaAutomatica(cultos, agora = new Date()) {
  const c = cultoAutomatico(cultos, agora);
  return c ? { tipo: 'culto', culto: c.nome, data: hojeISO(agora) } : null;
}

export function mesmaLista(a, b) {
  return Boolean(a && b) && a.tipo === b.tipo && a.culto === b.culto && a.data === b.data;
}

export function listaValida(l) {
  return Boolean(l && l.culto && /^\d{4}-\d{2}-\d{2}$/.test(l.data || ''));
}

/** "15/11" ou "Domingo, 15/11/2026" */
export function rotuloData(iso, longo = false) {
  const [a, m, d] = String(iso).split('-').map(Number);
  if (!a) return '';
  const dt = new Date(a, m - 1, d);
  const dm = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  return longo ? `${DIAS[dt.getDay()]}, ${dm}/${a}` : `${DIAS_CURTOS[dt.getDay()]} ${dm}`;
}

/** "Culto de Domingo · dom 15/11" */
export function rotuloLista(l) {
  if (!l) return '';
  return `${l.tipo === 'evento' ? 'Evento: ' : ''}${l.culto} · ${rotuloData(l.data)}`;
}

/** "Domingo 18:00" */
export function rotuloCulto(c) {
  return `${DIAS[c.dia]} ${c.hora}`;
}

export function consultaLista(l) {
  return new URLSearchParams({ tipo: l.tipo, culto: l.culto, data: l.data }).toString();
}
