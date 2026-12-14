// =====================================================================
//  seletor-lista.js — escolha do culto/evento e da data (Recepção e Projeção).
//
//  • Automático: pelo dia da semana e horário do aparelho.
//  • Manual: a pessoa troca o culto, escolhe "Evento" e escreve o nome,
//    ou muda a data. A escolha manual vale até o fim do dia.
// =====================================================================

import { cultoAutomatico, DIAS, hojeISO, listaAutomatica, listaValida, mesmaLista, rotuloData } from './culto.js';
import { debounce } from './utils.js';

const $ = (id) => document.getElementById(id);

function lerMemoria(chave) {
  try {
    const m = JSON.parse(localStorage.getItem(chave) || 'null');
    return m && m.dia === hojeISO() ? m.lista : null;
  } catch {
    return null;
  }
}

function gravarMemoria(chave, lista) {
  try {
    if (lista) localStorage.setItem(chave, JSON.stringify({ dia: hojeISO(), lista }));
    else localStorage.removeItem(chave);
  } catch { /* sem armazenamento: vale só nesta aba */ }
}

/**
 * prefixo: 'r' (recepção) ou 'p' (projeção) — ids: {prefixo}-culto, -data, -evento, -campo-evento, -eventos, -dica
 * aoMudar(lista|null): chamado quando a lista escolhida muda
 * resolverAuto(): lista automática (padrão: culto de hoje pelo horário)
 */
export function criarSeletor({ prefixo, aoMudar, resolverAuto }) {
  const sel = $(`${prefixo}-culto`);
  const data = $(`${prefixo}-data`);
  const evento = $(`${prefixo}-evento`);
  const campoEvento = $(`${prefixo}-campo-evento`);
  const dica = $(`${prefixo}-dica`);
  const chave = `mbv-lista-${prefixo}`;

  let cultos = [];
  let manual = lerMemoria(chave);
  let diaManual = manual ? hojeISO() : null;
  let atual = null;
  let autoFn = resolverAuto || (() => listaAutomatica(cultos));

  function montarOpcoes(lista) {
    const valorAtual = lista ? (lista.tipo === 'evento' ? 'evento' : `c:${lista.culto}`) : '';
    const opcoes = [];
    if (!lista) opcoes.push(new Option('Escolha o culto…', ''));
    const nomes = new Set();
    for (const c of cultos) {
      if (nomes.has(c.nome)) continue;
      nomes.add(c.nome);
      const dias = cultos.filter((x) => x.nome === c.nome).map((x) => `${DIAS[x.dia].slice(0, 3).toLowerCase()} ${x.hora}`);
      opcoes.push(new Option(`${c.nome} (${dias.join(', ')})`, `c:${c.nome}`));
    }
    // Lista antiga cujo culto não está mais na lista do administrador
    if (lista && lista.tipo === 'culto' && !nomes.has(lista.culto)) {
      opcoes.push(new Option(lista.culto, `c:${lista.culto}`));
    }
    opcoes.push(new Option('Evento (escrever o nome)', 'evento'));
    sel.replaceChildren(...opcoes);
    sel.value = valorAtual;
  }

  function mostrar(lista, origem) {
    montarOpcoes(lista);
    data.value = lista?.data || hojeISO();
    const ehEvento = lista?.tipo === 'evento' || sel.value === 'evento';
    campoEvento.hidden = !ehEvento;
    if (ehEvento && document.activeElement !== evento) evento.value = lista?.culto || '';

    const agora = new Date();
    const hora = agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    dica.replaceChildren();
    if (origem === 'auto') {
      dica.textContent = lista
        ? `Marcado automaticamente pelo dia e horário deste aparelho (${rotuloData(hojeISO(), true)}, ${hora}).`
        : `Hoje (${DIAS[agora.getDay()]}) não há culto na lista. Escolha o culto ou "Evento".`;
    } else {
      dica.append('Escolhido manualmente. ');
      const voltar = document.createElement('button');
      voltar.type = 'button';
      voltar.className = 'link';
      voltar.textContent = 'Voltar ao automático';
      voltar.addEventListener('click', () => {
        manual = null;
        gravarMemoria(chave, null);
        aplicar();
      });
      dica.append(voltar);
    }
    dica.classList.toggle('alerta', origem === 'auto' && !lista);
  }

  function aplicar() {
    const lista = manual || autoFn();
    mostrar(lista, manual ? 'manual' : 'auto');
    trocar(lista);
  }

  function trocar(lista) {
    const valida = listaValida(lista) ? lista : null;
    if (mesmaLista(valida, atual) || (!valida && !atual)) return;
    atual = valida;
    aoMudar(atual);
  }

  function escolhaManual() {
    const v = sel.value;
    const dia = data.value || hojeISO();
    let lista = null;
    if (v === 'evento') {
      lista = { tipo: 'evento', culto: evento.value.split(/\s+/).filter(Boolean).join(' '), data: dia };
    } else if (v.startsWith('c:')) {
      lista = { tipo: 'culto', culto: v.slice(2), data: dia };
    }
    manual = lista;
    diaManual = hojeISO();
    gravarMemoria(chave, lista);
    mostrar(lista, 'manual');
    trocar(lista);
  }

  sel.addEventListener('change', () => {
    escolhaManual();
    if (sel.value === 'evento') evento.focus();
  });
  data.addEventListener('change', escolhaManual);
  evento.addEventListener('input', debounce(escolhaManual, 450));

  // Vira o culto sozinho com o passar do tempo (ex.: manhã -> noite), se não houver escolha manual.
  setInterval(() => {
    if (manual && diaManual !== hojeISO()) manual = null; // virou o dia: volta ao automático
    if (!manual) aplicar();
  }, 60_000);

  return {
    lista: () => atual,
    /** Lista atual exige um nome de evento que ainda não foi escrito? */
    faltaNomeEvento: () => sel.value === 'evento' && !evento.value.trim(),
    focar: () => (sel.value === 'evento' ? evento : sel).focus(),
    atualizarCultos(novos) {
      cultos = novos || [];
      aplicar();
    },
    reaplicarAuto() {
      if (!manual) aplicar();
    },
    atualizarEventos(nomes) {
      $(`${prefixo}-eventos`).replaceChildren(...[...new Set(nomes)].map((n) => new Option(n)));
    },
    definirResolverAuto(fn) {
      autoFn = fn;
    },
    cultoDeHoje: () => cultoAutomatico(cultos),
  };
}
