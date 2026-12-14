// =====================================================================
//  ajustes.js — AJUSTES: modo de atualização ao vivo, navegador de
//  inicialização, atalhos de teclado, backup/restauração, diagnóstico
//  e desligar o sistema.
// =====================================================================

import { E, ao, alterar, api, recarregarProjeto } from './estado.js';
import { $, h, ligarSegmento, marcarSegmento, formatarTamanho, escaparHtml } from './dom.js';
import { ACOES, rotuloTecla, teclaDoEvento } from './atalhos.js';
import { confirmar, toast } from '../utils.js';

let gravando = null;  // ação cujo atalho está sendo gravado

export function estaGravandoAtalho() { return gravando !== null; }

export function iniciarAjustes() {
  ligarSegmento($('modo-atualizacao'), (v) => {
    alterar((p) => { p.prefs.atualizacao = v; }, { rotulo: 'modo atualização' });
    toast(v === 'instantanea' ? 'A projeção acompanha as edições na hora' : 'A projeção só muda ao clicar em "Enviar alterações"');
  });
  const alternancia = (id, chave) => $(id).addEventListener('change', (e) => alterar((p) => { p.prefs[chave] = e.target.checked; }, { rotulo: chave }));
  alternancia('pref-confirmar-limpar', 'confirmarLimpar');
  alternancia('pref-abrir-ao-iniciar', 'abrirProjecaoAoIniciar');
  alternancia('pref-desligar-ao-fechar', 'desligarAoFechar');
  alternancia('pref-atalhos-globais', 'atalhosGlobais');
  alternancia('pref-marcacao', 'marcacaoJanela');
  ao('atalhosRotulos', preencherKbd);
  $('pref-atalhos-globais').addEventListener('change', (e) => {
    if (e.target.checked && !E.camada.conectada) toast('Os atalhos globais passam a valer quando a camada de projeção estiver aberta');
  });

  $('atalhos-padrao').addEventListener('click', () => {
    alterar((p) => { p.prefs.atalhos = { ...E.padroes.atalhos }; }, { rotulo: 'atalhos padrão' });
    toast('✓ Atalhos padrão restaurados');
  });
  document.addEventListener('keydown', gravarTecla, true);

  $('backup-arquivo').addEventListener('change', importarBackup);
  $('backup-criar').addEventListener('click', async () => {
    try {
      const r = await api('/api/projecao/backups/criar', {});
      toast(`✓ Ponto de restauração criado`);
      if ($('backups-detalhes').open) carregarBackups();
      return r;
    } catch (e) { toast(e.message, 'erro'); }
  });
  $('backups-detalhes').addEventListener('toggle', (e) => { if (e.target.open) carregarBackups(); });
  $('diag-detalhes').addEventListener('toggle', (e) => { if (e.target.open) carregarDiagnostico(); });

  $('btn-desligar').addEventListener('click', async () => {
    const ok = await confirmar({
      titulo: 'Desligar o sistema?',
      texto: 'A tela de projeção fecha e os celulares da recepção param de funcionar. Tudo continua salvo. Para ligar de novo, use o INICIAR_SISTEMA.bat.',
      botao: 'Desligar',
    });
    if (!ok) return;
    try { await api('/api/projecao/desligar', {}); } catch { /* já desligou */ }
    document.body.dataset.desligado = '1';
    $('desligado').hidden = false;
  });

  ao('tudo', () => { renderizar(); carregarNavegadores(); });
  ao('projeto', renderizar);
}

function renderizar() {
  const p = E.projeto?.prefs;
  if (!p) return;
  marcarSegmento($('modo-atualizacao'), p.atualizacao);
  $('pref-confirmar-limpar').checked = p.confirmarLimpar;
  $('pref-abrir-ao-iniciar').checked = p.abrirProjecaoAoIniciar;
  $('pref-desligar-ao-fechar').checked = p.desligarAoFechar;
  $('pref-atalhos-globais').checked = p.atalhosGlobais;
  $('pref-marcacao').checked = Boolean(p.marcacaoJanela);
  renderizarAtalhos();
}

// ----------------------------- Atalhos -----------------------------
function renderizarAtalhos() {
  const at = E.projeto.prefs.atalhos;
  const usados = {};
  Object.entries(at).forEach(([a, t]) => { if (t) (usados[t] = usados[t] || []).push(a); });
  $('lista-atalhos').replaceChildren(...Object.entries(ACOES).map(([acao, nome]) => {
    const tecla = at[acao] || '';
    const juntas = tecla ? usados[tecla].filter((a) => a !== acao) : [];
    return h('div', {
      class: `op-atalho${juntas.length ? ' compartilhada' : ''}`,
      title: juntas.length ? `Mesma tecla de: ${juntas.map((a) => ACOES[a]).join(', ')}. Cada toque alterna entre elas.` : null,
    },
      h('span', {}, nome, juntas.length ? h('small', { class: 'op-atalho__junto' }, `↔ ${juntas.map((a) => ACOES[a]).join(' · ')}`) : null),
      h('button', {
        type: 'button', class: `botao botao--p${gravando === acao ? ' gravando' : ''}`,
        onclick: () => { gravando = gravando === acao ? null : acao; renderizarAtalhos(); },
        title: 'Clique e aperte a tecla desejada (Esc cancela). Pode repetir a tecla de outra ação: ela passa a alternar entre as duas.',
      }, gravando === acao ? 'Aperte a tecla…' : (rotuloTecla(tecla) || '— nenhum —')),
      h('button', {
        type: 'button', class: 'op-icone op-icone--p', title: 'Remover atalho', 'aria-label': `Remover atalho de ${nome}`,
        onclick: () => alterar((p) => { p.prefs.atalhos[acao] = ''; }, { rotulo: 'atalho' }),
        html: '×',
      }));
  }));
  preencherKbd();
  const resumo = ['projetar', 'alternar', 'limpar', 'proximo'].filter((a) => at[a]).map((a) => `<b>${escaparHtml(rotuloTecla(at[a]))}</b> ${ACOES[a].toLowerCase()}`);
  $('rodape-atalhos').innerHTML = resumo.join(' · ');
}

/** As teclas aparecem nos botões (kbd). */
function preencherKbd() {
  const at = E.projeto?.prefs.atalhos || {};
  // data-atalho pode ter alternativas: "alternar|ocultar" mostra a primeira que tiver tecla
  document.querySelectorAll('kbd[data-atalho]').forEach((k) => {
    const acao = k.dataset.atalho.split('|').find((a) => at[a]);
    k.textContent = rotuloTecla(acao ? at[acao] : '');
  });
}

function gravarTecla(e) {
  if (!gravando) return;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
  e.preventDefault();
  e.stopPropagation();
  const acao = gravando;
  gravando = null;
  if (e.key === 'Escape') { renderizarAtalhos(); return; }
  const tecla = teclaDoEvento(e);
  if (!tecla) { toast('Esta tecla não pode ser usada. Tente F1–F12, letras, números ou setas (com ou sem Ctrl/Alt/Shift).', 'erro'); renderizarAtalhos(); return; }
  // A mesma tecla pode ficar em várias ações: cada toque alterna entre elas.
  const outras = Object.entries(E.projeto.prefs.atalhos).filter(([a, t]) => t === tecla && a !== acao).map(([a]) => a);
  alterar((p) => { p.prefs.atalhos[acao] = tecla; }, { rotulo: 'atalho' });
  toast(outras.length
    ? `✓ ${rotuloTecla(tecla)} agora alterna: ${[...outras, acao].map((a) => ACOES[a]).join(' ↔ ')}`
    : `✓ ${rotuloTecla(tecla)} → ${ACOES[acao]}`);
}

// ----------------------------- Navegador de inicialização -----------------------------
async function carregarNavegadores() {
  try {
    const d = await api('/api/projecao/navegadores');
    const opcoes = [...d.navegadores, { id: 'padrao', nome: 'Navegador padrão do Windows' }];
    $('lista-navegadores').replaceChildren(...opcoes.map((n) => h('button', {
      type: 'button', class: 'op-nav', role: 'radio', 'aria-checked': String(n.id === d.escolhido),
      onclick: async () => {
        try {
          await api('/api/projecao/navegadores', { id: n.id });
          toast(`✓ O INICIAR_SISTEMA.bat vai abrir no ${n.nome}`);
          carregarNavegadores();
        } catch (e) { toast(e.message, 'erro'); }
      },
    }, h('span', { html: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>' }),
    h('span', {}, n.nome, n.id === d.escolhido ? h('small', {}, 'usado ao iniciar') : null))));
    if (!d.escolhidoExiste) {
      toast('O navegador escolhido não foi encontrado; o sistema está usando o navegador padrão.', 'erro');
    }
  } catch { /* tenta depois */ }
}

// ----------------------------- Backup -----------------------------
async function importarBackup(e) {
  const arquivo = e.target.files[0];
  e.target.value = '';
  if (!arquivo) return;
  let dados;
  try {
    dados = JSON.parse(await arquivo.text());
  } catch {
    toast('Este arquivo não é um backup válido.', 'erro');
    return;
  }
  const ok = await confirmar({
    titulo: 'Restaurar este backup?',
    texto: 'Slides, nomes, aparência e preferências serão substituídos pelos do arquivo. Antes, o sistema guarda um ponto de restauração do estado atual.',
    botao: 'Restaurar',
  });
  if (!ok) return;
  try {
    await api('/api/projecao/backup', dados);
    await recarregarProjeto();
    toast('✓ Backup restaurado');
  } catch (err) { toast(err.message, 'erro'); }
}

async function carregarBackups() {
  try {
    const d = await api('/api/projecao/backups');
    $('lista-backups').replaceChildren(...(d.backups.length ? d.backups.map((b) => {
      const m = /projecao-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-\d{2}-(\w[\w-]*)\.json/.exec(b.arquivo);
      const motivo = { inicio: 'início do dia', manual: 'manual', 'antes-de-importar': 'antes de restaurar' }[m?.[6]] || m?.[6] || '';
      const rotulo = m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]} · ${motivo}` : b.arquivo;
      return h('li', {}, h('span', {}, rotulo), h('small', {}, formatarTamanho(b.tamanho)),
        h('button', {
          type: 'button', class: 'botao botao--p', onclick: async () => {
            const ok = await confirmar({ titulo: 'Voltar a este ponto?', texto: `${rotulo}. O estado atual também é guardado antes.`, botao: 'Restaurar' });
            if (!ok) return;
            try {
              await api('/api/projecao/backups/restaurar', { arquivo: b.arquivo });
              await recarregarProjeto();
              toast('✓ Restaurado');
              carregarBackups();
            } catch (e) { toast(e.message, 'erro'); }
          },
        }, 'Restaurar'));
    }) : [h('li', {}, 'Nenhum ponto de restauração ainda.')]));
  } catch (e) { toast(e.message, 'erro'); }
}

// ----------------------------- Diagnóstico -----------------------------
async function carregarDiagnostico() {
  try {
    const d = await api('/api/projecao/diagnostico');
    const linha = (rotulo, valor) => [h('dt', {}, rotulo), h('dd', {}, valor || '—')];
    $('diagnostico').replaceChildren(
      h('dl', {},
        ...linha('Sistema', d.sistema), ...linha('Python', d.python), ...linha('Pasta', d.pasta),
        ...linha('Endereço', `http://localhost:${d.porta}`),
        ...linha('Camada', d.camada.conectada ? 'conectada' : (d.camada.instalada ? 'instalada (fechada)' : 'não instalada')),
        ...linha('Electron', d.electron), ...linha('Node.js / npm', [d.node, d.npm].filter(Boolean).join(' · ')),
        ...linha('ffmpeg', d.ffmpeg), ...linha('Navegadores', d.navegadores.join(', ')),
        ...linha('Monitores', d.telas.map((t) => `${t.indice}: ${t.largura}×${t.altura}${t.principal ? ' (principal)' : ''}`).join(' · '))),
      h('pre', { class: 'op-log', style: { background: '#0a1222', borderColor: '#243457', color: '#cbd5e1' } }, d.registro.join('\n') || 'Registro vazio.'),
    );
  } catch (e) { toast(e.message, 'erro'); }
}
