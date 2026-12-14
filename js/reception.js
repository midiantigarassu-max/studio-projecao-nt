// =====================================================================
//  reception.js — aba RECEPÇÃO: login, cadastro, lista e exclusão.
// =====================================================================

import {
  avisarPresenca, cadastrarVisitante, entrar, excluirVisitante, finalizarRecepcao, infoSistema, listarListas, listarVisitantes,
  novaRecepcao, precisaSenha, sair, situacaoRecepcao, zerarLista,
} from './database.js';
import { rotuloData, rotuloLista } from './culto.js';
import { escutarTabela } from './realtime.js';
import { criarSeletor } from './seletor-lista.js';
import {
  confirmar, copiarTexto, debounce, formatarDataHora, mascaraTelefone, mensagemErro, normalizarNome, telefoneValido, toast,
} from './utils.js';

const $ = (id) => document.getElementById(id);

let visitantes = [];
let idsVistos = new Set();
let primeiraCarga = true;
let pararRealtime = null;
let relogio = null;

let classificacao = null;   // 'adulto' | 'crianca'
let seletor = null;         // culto/evento + data escolhidos
let pedidoAtual = 0;        // evita mostrar a lista antiga se a troca for rápida

// ----------------------------- Login -----------------------------

export function mostrarLogin() {
  $('login').hidden = false;
  $('recepcao-area').hidden = true;
}

function ligarLogin() {
  $('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const senha = $('login-senha').value;
    const erro = $('login-erro');
    erro.textContent = '';
    if (!senha) {
      erro.textContent = 'Digite a senha.';
      return;
    }
    const botao = $('login-botao');
    botao.disabled = true;
    botao.textContent = 'Entrando…';
    try {
      await entrar(senha);
      $('login-senha').value = '';
    } catch (err) {
      erro.textContent = mensagemErro(err);
    } finally {
      botao.disabled = false;
      botao.textContent = 'Entrar';
    }
  });

  $('sair').addEventListener('click', async () => {
    await sair();
  });
}

// ----------------------------- Formulário -----------------------------

function definirClassificacao(valor) {
  classificacao = valor;
  document.querySelectorAll('.segmento__opcao').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.valor === valor));
    b.tabIndex = b.dataset.valor === valor || (!valor && b.dataset.valor === 'adulto') ? 0 : -1;
  });
  if (valor) mostrarErro('classificacao', '');
}

function mostrarErro(campo, texto) {
  const alvo = document.querySelector(`[data-erro="${campo}"]`);
  if (alvo) alvo.textContent = texto;
  if (campo === 'classificacao') {
    document.querySelector('.segmento').classList.toggle('invalido', Boolean(texto));
  } else {
    $(campo)?.setAttribute('aria-invalid', texto ? 'true' : 'false');
  }
}

function anonimo() {
  return $('anonimo').checked;
}

/** Visitante anônimo: o nome fica desligado (não aparece na projeção). */
function aplicarAnonimo() {
  const ligado = anonimo();
  $('nome').disabled = ligado;
  $('campo-nome').classList.toggle('desligado', ligado);
  if (ligado) {
    $('nome').value = '';
    mostrarErro('nome', '');
  }
}

function validar() {
  const nome = normalizarNome($('nome').value);
  const idadeTexto = $('idade').value.trim();
  const idade = Number(idadeTexto);
  const telefone = $('telefone').value.trim();
  let primeiroErro = null;
  const falhar = (campo, texto) => {
    mostrarErro(campo, texto);
    if (!primeiroErro) primeiroErro = campo;
  };

  ['nome', 'idade', 'classificacao', 'telefone'].forEach((c) => mostrarErro(c, ''));

  if (!anonimo() && nome.length < 2) falhar('nome', 'Informe o nome completo ou marque Visitante anônimo.');
  if (idadeTexto !== '' && (!Number.isInteger(idade) || idade < 0 || idade > 130)) falhar('idade', 'Idade inválida (0 a 130).');
  if (!telefoneValido(telefone)) falhar('telefone', 'Telefone incompleto. Use DDD + número.');

  if (primeiroErro) {
    const foco = primeiroErro === 'classificacao' ? document.querySelector('.segmento__opcao') : $(primeiroErro);
    foco?.focus();
    return null;
  }
  return {
    anonimo: anonimo(),
    nome_completo: anonimo() ? null : nome,
    idade: idadeTexto === '' ? null : idade,
    classificacao: classificacao || null,
    telefone: telefone || null,
  };
}

function limparFormulario() {
  $('form-visitante').reset();
  aplicarAnonimo();
  definirClassificacao(null);
  ['nome', 'idade', 'classificacao', 'telefone'].forEach((c) => mostrarErro(c, ''));
  $('nome').focus();
}

function ligarFormulario() {
  const form = $('form-visitante');

  // Máscara de telefone enquanto digita
  $('telefone').addEventListener('input', (e) => {
    e.target.value = mascaraTelefone(e.target.value);
  });

  // Visitante anônimo liga/desliga o campo de nome
  $('anonimo').addEventListener('change', () => {
    aplicarAnonimo();
    if (anonimo()) $('idade').focus();
    else $('nome').focus();
  });

  // A idade (opcional) já marca a classificação: a partir da idade definida
  // nos Ajustes (padrão 18) = Adulto; abaixo = Criança. Ainda dá para trocar no botão.
  $('idade').addEventListener('input', (e) => {
    const v = e.target.value.trim();
    if (v === '') return;
    const n = Number(v);
    if (Number.isInteger(n) && n >= 0) definirClassificacao(n < infoSistema().idadeCrianca ? 'crianca' : 'adulto');
  });

  // Botões Adulto / Criança (opcionais; tocar de novo desmarca)
  document.querySelectorAll('.segmento__opcao').forEach((botao) => {
    botao.addEventListener('click', () =>
      definirClassificacao(classificacao === botao.dataset.valor ? null : botao.dataset.valor));
    botao.addEventListener('keydown', (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const outro = botao.dataset.valor === 'adulto' ? 'crianca' : 'adulto';
        definirClassificacao(outro);
        document.querySelector(`.segmento__opcao[data-valor="${outro}"]`).focus();
      }
    });
  });

  // Enter no nome pula para a idade
  $('nome').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('idade').focus();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const dados = validar();
    if (!dados) return;
    const lista = seletor.lista();
    if (!lista) {
      mostrarErro('culto', seletor.faltaNomeEvento() ? 'Escreva o nome do evento.' : 'Escolha o culto ou "Evento" antes de cadastrar.');
      seletor.focar();
      return;
    }
    mostrarErro('culto', '');

    const botao = $('cadastrar');
    botao.disabled = true;
    try {
      const novo = await cadastrarVisitante(lista, dados);
      // Mostra na hora; o tempo real confirma em seguida sem duplicar.
      if (!visitantes.some((v) => v.id === novo.id)) visitantes.unshift(novo);
      renderizar();
      limparFormulario();
      toast(novo.anonimo ? '✓ Visitante anônimo cadastrado' : `✓ ${novo.nome_completo} cadastrado(a)`);
    } catch (err) {
      toast(mensagemErro(err), 'erro');
    } finally {
      botao.disabled = false;
    }
  });
}

// ----------------------------- Lista -----------------------------

const ROTULOS = { adulto: 'Adulto', crianca: 'Criança' };

function naoInformado(texto) {
  const el = document.createElement('span');
  el.className = 'ni';
  el.textContent = texto;
  return el;
}

function nomeDe(v) {
  return v.anonimo || !v.nome_completo ? 'Visitante anônimo' : v.nome_completo;
}

function renderizar() {
  const agora = Date.now();
  visitantes = visitantes.filter((v) => new Date(v.expira_em).getTime() > agora);

  const lista = $('lista-recepcao');
  const frag = document.createDocumentFragment();

  for (const v of visitantes) {
    const li = document.createElement('li');
    li.className = 'item';
    if (!primeiraCarga && !idsVistos.has(v.id)) li.classList.add('item--novo');

    const info = document.createElement('div');
    info.className = 'item__info';

    const nome = document.createElement('p');
    nome.className = 'item__nome';
    if (v.anonimo || !v.nome_completo) {
      nome.append(naoInformado('Nome não informado'));
      const selo = document.createElement('span');
      selo.className = 'selo selo--anonimo';
      selo.textContent = 'Anônimo';
      selo.title = 'Não aparece na projeção';
      nome.append(' ', selo);
    } else {
      nome.textContent = v.nome_completo;
    }

    const det = document.createElement('p');
    det.className = 'item__det';

    if (v.classificacao) {
      const selo = document.createElement('span');
      selo.className = `selo selo--${v.classificacao}`;
      selo.textContent = ROTULOS[v.classificacao];
      det.append(selo);
    } else {
      det.append(naoInformado('Classificação não informada'));
    }
    if (v.idade !== null && v.idade !== undefined) {
      const idade = document.createElement('span');
      idade.textContent = `${v.idade} ${v.idade === 1 ? 'ano' : 'anos'}`;
      det.append(idade);
    } else {
      det.append(naoInformado('Idade não informada'));
    }
    if (v.telefone) {
      const tel = document.createElement('span');
      tel.textContent = v.telefone;
      det.append(tel);
    } else {
      det.append(naoInformado('Telefone não informado'));
    }
    const quando = document.createElement('span');
    quando.textContent = formatarDataHora(v.criado_em);
    det.append(quando);

    info.append(nome, det);

    const excluir = document.createElement('button');
    excluir.type = 'button';
    excluir.className = 'item__excluir';
    excluir.title = 'Excluir cadastro';
    excluir.setAttribute('aria-label', `Excluir ${nomeDe(v)}`);
    excluir.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
    excluir.addEventListener('click', () => pedirExclusao(v));

    li.append(info, excluir);
    frag.append(li);
  }

  lista.replaceChildren(frag);
  idsVistos = new Set(visitantes.map((v) => v.id));
  primeiraCarga = false;

  const anonimos = visitantes.filter((v) => v.anonimo || !v.nome_completo).length;
  $('contador-recepcao').textContent = String(visitantes.length);
  $('contador-recepcao').title = `${visitantes.length} visitante(s) cadastrado(s)`;
  $('info-anonimos').hidden = anonimos === 0;
  $('info-anonimos').textContent = anonimos === 1
    ? '1 visitante anônimo (conta aqui, mas não aparece na projeção).'
    : `${anonimos} visitantes anônimos (contam aqui, mas não aparecem na projeção).`;
  $('vazio-recepcao').hidden = visitantes.length > 0;
  $('vazio-recepcao').textContent = seletor?.lista()
    ? 'Nenhum visitante cadastrado nesta lista.'
    : 'Escolha o culto (ou "Evento") acima para ver e cadastrar visitantes.';
  $('copiar-relatorio').disabled = visitantes.length === 0;
  if (!visitantes.length) $('compartilhar-relatorio').hidden = true;
  $('r-zerar').hidden = visitantes.length === 0;
}

async function recarregar() {
  if (!pararRealtime) return; // ainda não entrou
  const lista = seletor.lista();
  const pedido = ++pedidoAtual;
  $('r-lista-nome').textContent = lista ? rotuloLista(lista) : 'Nenhum culto escolhido';
  try {
    const dados = lista ? await listarVisitantes(lista) : [];
    if (pedido !== pedidoAtual) return; // a pessoa já trocou de lista
    visitantes = dados;
    renderizar();
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
  // Nomes de eventos recentes, para sugerir ao escrever
  listarListas()
    .then((ls) => seletor.atualizarEventos(ls.filter((l) => l.tipo === 'evento').map((l) => l.culto)))
    .catch(() => {});
}
const recarregarEmBreve = debounce(recarregar, 200);

// ----------------------------- Relatório -----------------------------

/**
 * Texto com todos os visitantes, do primeiro ao último cadastro,
 * mostrando cada pergunta do formulário e a resposta.
 */
function montarRelatorio() {
  const ni = 'Não informado';
  const lista = [...visitantes].sort((a, b) => (a.criado_em < b.criado_em ? -1 : 1));
  const anonimos = lista.filter((v) => v.anonimo || !v.nome_completo).length;
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

  const atual = seletor.lista();
  const linhas = [
    `VISITANTES · ${infoSistema().titulo}`,
    atual ? `${atual.tipo === 'evento' ? 'Evento' : 'Culto'}: ${atual.culto}` : '',
    atual ? rotuloData(atual.data, true) : hoje.charAt(0).toUpperCase() + hoje.slice(1),
    `Total: ${lista.length}${anonimos ? ` (${anonimos} anônimo${anonimos > 1 ? 's' : ''})` : ''}`,
  ];
  lista.forEach((v, i) => {
    const anon = v.anonimo || !v.nome_completo;
    const hora = new Date(v.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    linhas.push(
      '',
      `${i + 1}. Nome completo: ${anon ? `${ni} (visitante anônimo)` : v.nome_completo}`,
      `   Idade: ${v.idade === null || v.idade === undefined ? ni : `${v.idade} ${v.idade === 1 ? 'ano' : 'anos'}`}`,
      `   Classificação: ${ROTULOS[v.classificacao] || ni}`,
      `   Telefone: ${v.telefone || ni}`,
      `   Cadastrado em: ${hora.replace(',', ' às')}`,
    );
  });
  return linhas.join('\n');
}

let timerRelatorio;
let ultimoRelatorio = '';

async function compartilharRelatorio() {
  const texto = ultimoRelatorio || montarRelatorio();
  if (navigator.share) {
    try { await navigator.share({ title: 'Relatório de visitantes', text: texto }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  // Sem o menu de compartilhar do celular: abre o WhatsApp com o texto
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
}
async function copiarRelatorio() {
  if (!visitantes.length) {
    toast('Ainda não há visitantes para copiar', 'erro');
    return;
  }
  const texto = montarRelatorio();
  const botao = $('copiar-relatorio');
  ultimoRelatorio = texto;
  $('compartilhar-relatorio').hidden = false; // aviãozinho: mandar pelo WhatsApp, e-mail…
  if (await copiarTexto(texto)) {
    botao.classList.add('copiado');
    $('copiar-relatorio-texto').textContent = 'Relatório copiado!';
    toast(`✓ Relatório com ${visitantes.length} visitante(s) copiado`);
    clearTimeout(timerRelatorio);
    timerRelatorio = setTimeout(() => {
      botao.classList.remove('copiado');
      $('copiar-relatorio-texto').textContent = 'Copiar relatório';
    }, 2200);
    return;
  }
  // Alguns celulares bloqueiam a cópia automática: mostra o texto para copiar à mão.
  $('relatorio-texto').value = texto;
  $('modal-relatorio').hidden = false;
  $('relatorio-texto').focus();
  $('relatorio-texto').select();
}

function ligarRelatorio() {
  $('copiar-relatorio').addEventListener('click', copiarRelatorio);
  $('compartilhar-relatorio').addEventListener('click', compartilharRelatorio);
  const fechar = () => { $('modal-relatorio').hidden = true; $('copiar-relatorio').focus(); };
  $('relatorio-fechar').addEventListener('click', fechar);
  $('modal-relatorio').addEventListener('click', (e) => { if (e.target.id === 'modal-relatorio') fechar(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modal-relatorio').hidden) fechar(); });
}

// ----------------------------- Exclusão -----------------------------

async function pedirExclusao(v) {
  const sim = await confirmar({
    titulo: 'Excluir cadastro?',
    texto: v.anonimo || !v.nome_completo
      ? 'Este visitante anônimo será removido da lista.'
      : `O cadastro de "${v.nome_completo}" será removido da recepção e da projeção.`,
    botao: 'Excluir',
  });
  if (!sim) return;
  try {
    await excluirVisitante(v.id);
    visitantes = visitantes.filter((x) => x.id !== v.id);
    renderizar();
    toast('Cadastro excluído');
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
}

// ----------------------------- Zerar lista -----------------------------

async function pedirZerar() {
  const lista = seletor.lista();
  if (!lista || !visitantes.length) return;
  const sim = await confirmar({
    titulo: 'Zerar esta lista?',
    texto: `Os ${visitantes.length} cadastro(s) de "${rotuloLista(lista)}" serão apagados da recepção e da projeção. As outras listas continuam. Não dá para desfazer.`,
    botao: 'Zerar lista',
  });
  if (!sim) return;
  try {
    const r = await zerarLista(lista, 'atual');
    visitantes = [];
    renderizar();
    toast(`✓ Lista zerada (${r.apagados} cadastro(s) apagado(s))`);
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
}

// ----------------------------- Situação da recepção -----------------------------
// Amarelo (servindo) enquanto há celular com a recepção aberta; verde depois de "Recepção finalizada";
// vermelho quando nenhum celular está com a recepção aberta.

let situacao = null;
let relogioPresenca = null;

export function idAparelho() {
  try {
    let id = localStorage.getItem('bv-aparelho');
    if (!id || !/^[A-Za-z0-9_-]{6,40}$/.test(id)) {
      id = `cel-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem('bv-aparelho', id);
    }
    return id;
  } catch {
    idAparelho.temp = idAparelho.temp || `cel-${Math.random().toString(36).slice(2, 12)}`;
    return idAparelho.temp;
  }
}

/** Nome deste aparelho para o computador identificar: o escolhido pela equipe ou o modelo do celular. */
let modeloReal = '';
function nomeAutomatico() {
  const ua = navigator.userAgent || '';
  const nav = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA?\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  let aparelho;
  if (/iPhone/.test(ua)) aparelho = 'iPhone';
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) aparelho = 'iPad';
  else if (/Android/.test(ua)) {
    const m = /Android[^;]*;\s*([^;)]+?)(?:\s+Build|\))/.exec(ua);
    const modelo = modeloReal || (m && m[1] !== 'K' ? m[1].trim() : '');
    aparelho = modelo ? `Android ${modelo}` : 'Android';
  } else if (/Windows/.test(ua)) aparelho = 'Computador Windows';
  else if (/Macintosh/.test(ua)) aparelho = 'Mac';
  else aparelho = 'Aparelho';
  return nav ? `${aparelho} · ${nav}` : aparelho;
}
export function nomeAparelho() {
  try { return localStorage.getItem('bv-aparelho-nome') || nomeAutomatico(); } catch { return nomeAutomatico(); }
}
// O Chrome do Android esconde o modelo no texto do navegador; pede o modelo de verdade
navigator.userAgentData?.getHighEntropyValues?.(['model']).then((d) => { if (d?.model) modeloReal = d.model; }).catch(() => {});

function renomearAparelho() {
  const atual = nomeAparelho();
  const novo = window.prompt('Nome deste celular (aparece no computador da projeção):', atual);
  if (novo === null) return;
  const limpo = novo.split(/\s+/).join(' ').trim().slice(0, 40);
  try {
    if (limpo && limpo !== nomeAutomatico()) localStorage.setItem('bv-aparelho-nome', limpo);
    else localStorage.removeItem('bv-aparelho-nome');
  } catch { /* sem armazenamento */ }
  renderizarSituacao();
  sinalPresenca();
}

function mesmaLista(a, b) {
  return a && b && a.tipo === b.tipo && a.culto === b.culto && a.data === b.data;
}

function renderizarSituacao() {
  const caixa = $('r-situacao');
  const botao = $('r-finalizar');
  const lista = seletor?.lista();
  const s = situacao;
  // A situação mostrada é a da lista escolhida neste celular
  const fin = Boolean(s && s.estado === 'finalizada' && mesmaLista(s.lista, lista));
  const estado = fin ? 'finalizada' : (s && s.aparelhos > 0 ? 'servindo' : 'desconectada');
  caixa.dataset.estado = estado;
  $('r-situacao-texto').textContent = { finalizada: 'Recepção finalizada', servindo: 'Recepção servindo', desconectada: 'Recepção inativa' }[estado];
  $('r-situacao-det').textContent = estado === 'servindo' && s.aparelhos > 1 ? `${s.aparelhos} celulares` : (estado === 'desconectada' ? 'sem sinal com o computador' : '');
  const pc = s?.computador || infoSistema()?.computador;
  $('r-ligado-pc').textContent = pc ? `${pc.nome} (${pc.ip})` : 'sem conexão';
  $('r-este-cel').textContent = nomeAparelho();
  botao.disabled = !lista;
  botao.classList.toggle('marcado', fin);
  $('r-finalizar-texto').textContent = fin ? 'Recepção finalizada' : 'Marcar como finalizado';
  botao.title = fin ? 'Toque para reabrir a recepção' : 'Marque quando terminar de cadastrar os visitantes';
}

async function sinalPresenca() {
  if (!pararRealtime) return;
  try {
    situacao = await avisarPresenca(idAparelho(), seletor?.lista() || null, nomeAparelho());
  } catch {
    situacao = null; // sem conexão: vermelho
  }
  renderizarSituacao();
}

async function lerSituacao() {
  try { situacao = await situacaoRecepcao(); } catch { situacao = null; }
  renderizarSituacao();
}

async function alternarFinalizada() {
  const lista = seletor.lista();
  if (!lista) return;
  const fin = situacao?.estado === 'finalizada' && mesmaLista(situacao.lista, lista);
  if (fin) {
    const reabrir = await confirmar({
      titulo: 'Reabrir a recepção?',
      texto: 'A recepção volta a "servindo" para continuar cadastrando.',
      botao: 'Reabrir',
    });
    if (!reabrir) return;
  } else {
    const sim = await confirmar({
      titulo: 'Recepção finalizada?',
      texto: `Marque quando terminar de cadastrar os visitantes de "${rotuloLista(lista)}". O computador da projeção fica sabendo na hora. Se cadastrar mais alguém, volta a "servindo".`,
      botao: 'Finalizar',
    });
    if (!sim) return;
  }
  try {
    situacao = await finalizarRecepcao(lista, !fin);
    renderizarSituacao();
    toast(fin ? 'Recepção reaberta' : '✓ Recepção finalizada');
  } catch (err) {
    toast(mensagemErro(err), 'erro');
    return;
  }
  if (fin || !visitantes.length) return;
  // Finalizou: pergunta se já limpa a lista deste celular para a próxima recepção
  const zerar = await confirmar({
    titulo: 'Zerar a lista para a próxima recepção?',
    texto: `Os ${visitantes.length} cadastro(s) saem desta tela, mas NÃO são apagados: continuam na aba Projeção (marcados como "recepção finalizada") e no Studio. Na próxima recepção, os nomes novos ficam separados dos antigos.`,
    botao: 'Zerar lista',
    cancelar: 'Agora não',
  });
  if (!zerar) return;
  try {
    await novaRecepcao(lista);
    visitantes = [];
    renderizar();
    toast('✓ Lista zerada. Os nomes continuam na aba Projeção.');
  } catch (err) {
    toast(mensagemErro(err), 'erro');
  }
}

function sairDaPresenca() {
  try {
    navigator.sendBeacon?.('/api/recepcao/sair', new Blob([JSON.stringify({ aparelho: idAparelho() })], { type: 'application/json' }));
  } catch { /* nada */ }
}

// ----------------------------- Pasta "Visitantes cadastrados" -----------------------------
// Fica fechada (foco no cadastro); toque no título abre e fecha.
function abrirPasta(abrir) {
  $('r-pasta').setAttribute('aria-expanded', String(abrir));
  $('r-pasta-corpo').hidden = !abrir;
  $('r-cadastrados').classList.toggle('aberta', abrir);
  try { localStorage.setItem('bv-pasta-cadastrados', abrir ? '1' : '0'); } catch { /* nada */ }
}

// ----------------------------- Culto e data travados -----------------------------
// Depois de escolher, o culto e a data ficam travados (lápis para trocar) e a tela desce para o nome.
let travado = false;
function travarLista(sim, rolar = false) {
  const lista = seletor?.lista();
  travado = Boolean(sim && lista && !seletor.faltaNomeEvento());
  $('r-lista').classList.toggle('travado', travado);
  $('r-travada').hidden = !travado;
  if (travado) {
    $('r-travada-texto').textContent = rotuloLista(lista);
    if (rolar) {
      $('nome').scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => $('nome').focus({ preventScroll: true }), 350);
    }
  }
}

// ----------------------------- Ciclo de vida -----------------------------

export function iniciarRecepcao() {
  ligarLogin();
  ligarFormulario();
  ligarRelatorio();
  definirClassificacao(null);
  $('r-zerar').addEventListener('click', pedirZerar);
  $('r-finalizar').addEventListener('click', alternarFinalizada);
  $('r-renomear').addEventListener('click', renomearAparelho);
  $('r-pasta').addEventListener('click', () => abrirPasta($('r-pasta-corpo').hidden));
  let pastaAberta = false;
  try { pastaAberta = localStorage.getItem('bv-pasta-cadastrados') === '1'; } catch { /* nada */ }
  abrirPasta(pastaAberta);
  $('r-destravar').addEventListener('click', () => { travarLista(false); seletor.focar(); });
  $('r-confirmar-lista').addEventListener('click', () => {
    if (!seletor.lista() || seletor.faltaNomeEvento()) { mostrarErro('culto', 'Escolha o culto (ou escreva o nome do evento).'); seletor.focar(); return; }
    travarLista(true, true);
  });
  // Trocou o culto ou a data (não o nome do evento, que ainda está sendo digitado): trava e desce para o nome
  ['r-culto', 'r-data'].forEach((id) => $(id).addEventListener('change', () => {
    setTimeout(() => { if ($('r-culto').value !== 'evento') travarLista(true, true); }, 50);
  }));
  $('r-evento').addEventListener('change', () => setTimeout(() => travarLista(true, true), 50));
  window.addEventListener('pagehide', sairDaPresenca);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sinalPresenca(); });
  seletor = criarSeletor({
    prefixo: 'r',
    aoMudar: () => {
      mostrarErro('culto', '');
      primeiraCarga = true;
      recarregar();
      sinalPresenca();
      if (travado) travarLista(true);
    },
  });
  seletor.atualizarCultos(infoSistema().cultos);
}

/** Os cultos mudaram nos Ajustes. */
export function atualizarCultosRecepcao() {
  seletor?.atualizarCultos(infoSistema().cultos);
}

/** Chamado quando há uma sessão válida da equipe. */
export async function ativarRecepcao() {
  $('login').hidden = true;
  $('recepcao-area').hidden = false;
  $('sair').hidden = !precisaSenha();
  if (pararRealtime) return;
  primeiraCarga = true;
  pararRealtime = escutarTabela('visitantes', (tipo) => {
    if (tipo === 'recepcao') lerSituacao();
    else if (tipo === 'mudou' || tipo === 'conectado') recarregarEmBreve();
  });
  await recarregar();
  travarLista(true, false);
  sinalPresenca();
  relogioPresenca = setInterval(sinalPresenca, 5_000);
  // Garante que quem passa de 7 dias some da tela mesmo sem nenhum outro evento.
  relogio = setInterval(recarregar, 60_000);
}

/** Chamado ao sair da conta. */
export async function desativarRecepcao() {
  clearInterval(relogio);
  relogio = null;
  clearInterval(relogioPresenca);
  relogioPresenca = null;
  sairDaPresenca();
  if (pararRealtime) {
    await pararRealtime();
    pararRealtime = null;
  }
  visitantes = [];
  renderizar();
  mostrarLogin();
}

export function recarregarRecepcao() {
  seletor?.reaplicarAuto();
  if (pararRealtime) recarregarEmBreve();
}
