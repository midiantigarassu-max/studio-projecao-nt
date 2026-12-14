// =====================================================================
//  aparencia.js — EDITOR VISUAL: tipografia, cores, contornos, sombras,
//  posição, colunas, título e animação. Também monta os controles do
//  fundo (aba Fundo e vídeos). Tudo aparece na prévia na mesma hora.
// =====================================================================

import { E, ao, alterar, clonar, gravarCaminho, lerCaminho, slideAtual, api } from './estado.js';
import { $, h, ligarSegmento, marcarSegmento } from './dom.js';
import { icone } from './icones.js';
import { confirmar, toast } from '../utils.js';

// ----------------------------- Esquema dos controles -----------------------------
const POS = ['topo-esquerda', 'topo', 'topo-direita', 'esquerda', 'centro', 'direita', 'base-esquerda', 'base', 'base-direita'];

export const GRUPOS_ESTILO = [
  {
    titulo: 'Texto', ico: 'fonte', campos: [
      { k: 'fonte', t: 'fonte', r: 'Fonte' },
      { k: 'tamanho', t: 'num', r: 'Tamanho', min: 16, max: 300, un: 'px' },
      { k: 'tamanhoAuto', t: 'alt', r: 'Preencher', dica: 'Aumenta a letra quando há poucos nomes' },
      { k: 'tamanhoMax', t: 'num', r: 'Até', min: 20, max: 400, un: 'px', se: 'tamanhoAuto' },
      { k: 'tamanhoMin', t: 'num', r: 'Mínimo', min: 10, max: 200, un: 'px', dica: 'Com muitos nomes a letra diminui sozinha até aqui' },
      { k: 'negrito', t: 'alt', r: 'Negrito' },
      { k: 'italico', t: 'alt', r: 'Itálico' },
      { k: 'espacamentoLetras', t: 'num', r: 'Entre letras', min: -10, max: 60, un: 'px' },
      { k: 'alturaLinha', t: 'num', r: 'Entre linhas', min: 0.7, max: 2.5, passo: 0.05, un: '×' },
      { k: 'caixaTexto', t: 'seg', r: 'Letras', op: [['maiusculas', 'AA'], ['capitalizar', 'Aa'], ['minusculas', 'aa'], ['normal', 'Como digitado']] },
    ],
  },
  {
    titulo: 'Cores', ico: 'cor', campos: [
      { k: 'cor', t: 'cor', r: 'Cor do texto' },
      { k: 'opacidade', t: 'num', r: 'Opacidade', min: 0, max: 100, un: '%' },
      { k: 'gradiente.ativo', t: 'alt', r: 'Gradiente' },
      { k: 'gradiente.cor1', t: 'cor', r: 'Cor inicial', se: 'gradiente.ativo' },
      { k: 'gradiente.cor2', t: 'cor', r: 'Cor final', se: 'gradiente.ativo' },
      { k: 'gradiente.angulo', t: 'num', r: 'Direção', min: 0, max: 360, un: '°', se: 'gradiente.ativo' },
      { k: 'gradiente.animar', t: 'alt', r: 'Animar', se: 'gradiente.ativo', dica: 'As cores do degradê ficam passeando devagar' },
      { k: 'gradiente.velocidade', t: 'num', r: 'Tempo', min: 1, max: 60, un: 's', se: ['gradiente.ativo', 'gradiente.animar'], dica: 'Quanto maior, mais devagar' },
    ],
  },
  {
    titulo: 'Contorno e caixa', ico: 'contorno', campos: [
      { k: 'contorno.ativo', t: 'alt', r: 'Contorno' },
      { k: 'contorno.espessura', t: 'num', r: 'Espessura', min: 0, max: 20, passo: 0.5, un: 'px', se: 'contorno.ativo' },
      { k: 'contorno.cor', t: 'cor', r: 'Cor', se: 'contorno.ativo' },
      { k: 'caixa.ativa', t: 'alt', r: 'Caixa de fundo', dica: 'Um retângulo atrás dos nomes, para destacar a leitura' },
      { k: 'caixa.cor', t: 'cor', r: 'Cor da caixa', se: 'caixa.ativa' },
      { k: 'caixa.opacidade', t: 'num', r: 'Opacidade', min: 0, max: 100, un: '%', se: 'caixa.ativa' },
      { k: 'caixa.raio', t: 'num', r: 'Cantos', min: 0, max: 120, un: 'px', se: 'caixa.ativa' },
      { k: 'caixa.espacamento', t: 'num', r: 'Folga interna', min: 0, max: 200, un: 'px', se: 'caixa.ativa' },
      { k: 'caixa.desfoque', t: 'num', r: 'Desfocar atrás', min: 0, max: 40, un: 'px', se: 'caixa.ativa' },
      { k: 'caixa.borda', t: 'alt', r: 'Borda', se: 'caixa.ativa' },
      { k: 'caixa.bordaCor', t: 'cor', r: 'Cor da borda', se: ['caixa.ativa', 'caixa.borda'] },
      { k: 'caixa.bordaEspessura', t: 'num', r: 'Espessura', min: 1, max: 20, un: 'px', se: ['caixa.ativa', 'caixa.borda'] },
    ],
  },
  {
    titulo: 'Efeitos', ico: 'sombra', campos: [
      { k: 'sombra.ativa', t: 'alt', r: 'Sombra' },
      { k: 'sombra.cor', t: 'cor', r: 'Cor', se: 'sombra.ativa' },
      { k: 'sombra.opacidade', t: 'num', r: 'Intensidade', min: 0, max: 100, un: '%', se: 'sombra.ativa' },
      { k: 'sombra.desfoque', t: 'num', r: 'Desfoque', min: 0, max: 80, un: 'px', se: 'sombra.ativa' },
      { k: 'sombra.distancia', t: 'num', r: 'Distância', min: 0, max: 60, un: 'px', se: 'sombra.ativa' },
      { k: 'sombra.angulo', t: 'num', r: 'Direção', min: 0, max: 360, un: '°', se: 'sombra.ativa', dica: '90° = sombra para baixo' },
      { k: 'brilho.ativo', t: 'alt', r: 'Brilho' },
      { k: 'brilho.cor', t: 'cor', r: 'Cor do brilho', se: 'brilho.ativo' },
      { k: 'brilho.intensidade', t: 'num', r: 'Intensidade', min: 0, max: 80, un: 'px', se: 'brilho.ativo' },
    ],
  },
  {
    titulo: 'Posição', ico: 'posicao', campos: [
      { k: 'posicao', t: 'pos', r: 'Posição na tela' },
      { k: 'alinhamento', t: 'seg', r: 'Texto', op: [['esquerda', 'Esquerda'], ['centro', 'Centro'], ['direita', 'Direita']] },
      { k: 'deslocX', t: 'num', r: 'Ajuste horiz.', min: -50, max: 50, un: '%' },
      { k: 'deslocY', t: 'num', r: 'Ajuste vert.', min: -50, max: 50, un: '%' },
      { k: 'margens.topo', t: 'num', r: 'Margem topo', min: 0, max: 45, un: '%' },
      { k: 'margens.base', t: 'num', r: 'Margem base', min: 0, max: 45, un: '%' },
      { k: 'margens.esquerda', t: 'num', r: 'Margem esq.', min: 0, max: 45, un: '%' },
      { k: 'margens.direita', t: 'num', r: 'Margem dir.', min: 0, max: 45, un: '%' },
    ],
  },
  {
    titulo: 'Colunas', ico: 'colunas', campos: [
      { k: 'colunas.maxPorColuna', t: 'num', r: 'Nomes por coluna', min: 1, max: 20, un: '', dica: 'Até este número, uma coluna só; depois abre a próxima' },
      { k: 'colunas.maxColunas', t: 'num', r: 'Máx. de colunas', min: 1, max: 10, un: '' },
      { k: 'colunas.distribuicao', t: 'seg', r: 'Distribuição', op: [['equilibrada', 'Equilibrada'], ['preencher', 'Encher coluna']] },
      { k: 'colunas.espaco', t: 'num', r: 'Entre colunas', min: 0, max: 400, un: 'px' },
      { k: 'espacoNomes', t: 'num', r: 'Entre nomes', min: 0, max: 120, un: 'px' },
      { k: 'colunas.larguraIgual', t: 'alt', r: 'Colunas iguais' },
    ],
  },
  {
    titulo: 'Animação', ico: 'animacao', campos: [
      { k: 'animacao.tipo', t: 'seg', r: 'Ao entrar', op: [['suave', 'Suave'], ['subir', 'Subir'], ['zoom', 'Zoom'], ['cascata', 'Um a um'], ['nenhuma', 'Nenhuma']] },
      { k: 'animacao.duracao', t: 'num', r: 'Duração', min: 0, max: 3000, passo: 50, un: 'ms' },
      { k: 'animacaoContinua.tipo', t: 'seg', r: 'Contínua', op: [['nenhuma', 'Nenhuma'], ['flutuar', 'Vai e volta ↕'], ['deslizar', 'Vai e volta ↔'], ['pulsar', 'Pulsar'], ['piscar', 'Acende e apaga'], ['sumir', 'Apaga e acende'], ['esticar', 'Estica e volta'], ['respirar', 'Respirar'], ['brilhar', 'Brilhar'], ['balancar', 'Balançar'], ['onda', 'Onda (um a um)']], dica: 'Fica se movendo enquanto está na tela' },
      { k: 'animacaoContinua.velocidade', t: 'num', r: 'Tempo do ciclo', min: 0.5, max: 20, passo: 0.5, un: 's', nao: 'animacaoContinua.tipo=nenhuma', dica: 'Quanto maior, mais devagar' },
      { k: 'animacaoContinua.intensidade', t: 'num', r: 'Intensidade', min: 5, max: 100, un: '%', nao: 'animacaoContinua.tipo=nenhuma' },
    ],
  },
];

/** Título: aparência separada da dos nomes. */
export const GRUPOS_TITULO = [
  {
    titulo: 'Texto', ico: 'fonte', campos: [
      { k: 'titulo.fonte', t: 'fonte', r: 'Fonte', vazio: true },
      { k: 'titulo.escala', t: 'num', r: 'Tamanho', min: 30, max: 300, un: '%', dica: 'Em relação ao tamanho dos nomes' },
      { k: 'titulo.negrito', t: 'alt', r: 'Negrito' },
      { k: 'titulo.italico', t: 'alt', r: 'Itálico' },
      { k: 'titulo.espacamentoLetras', t: 'num', r: 'Entre letras', min: -10, max: 60, un: 'px' },
      { k: 'titulo.caixaTexto', t: 'seg', r: 'Letras', op: [['normal', 'Como digitado'], ['maiusculas', 'AA'], ['capitalizar', 'Aa'], ['minusculas', 'aa']] },
      { k: 'titulo.espaco', t: 'num', r: 'Espaço abaixo', min: 0, max: 200, un: 'px' },
    ],
  },
  {
    titulo: 'Cores', ico: 'cor', campos: [
      { k: 'titulo.usarCorNomes', t: 'alt', r: 'Igual aos nomes', dica: 'Usa a mesma cor (ou degradê) dos nomes' },
      { k: 'titulo.cor', t: 'cor', r: 'Cor', nao: 'titulo.usarCorNomes' },
      { k: 'titulo.opacidade', t: 'num', r: 'Opacidade', min: 0, max: 100, un: '%' },
      { k: 'titulo.gradiente.ativo', t: 'alt', r: 'Gradiente', nao: 'titulo.usarCorNomes' },
      { k: 'titulo.gradiente.cor1', t: 'cor', r: 'Cor inicial', se: 'titulo.gradiente.ativo', nao: 'titulo.usarCorNomes' },
      { k: 'titulo.gradiente.cor2', t: 'cor', r: 'Cor final', se: 'titulo.gradiente.ativo', nao: 'titulo.usarCorNomes' },
      { k: 'titulo.gradiente.angulo', t: 'num', r: 'Direção', min: 0, max: 360, un: '°', se: 'titulo.gradiente.ativo', nao: 'titulo.usarCorNomes' },
      { k: 'titulo.gradiente.animar', t: 'alt', r: 'Animar', se: 'titulo.gradiente.ativo', nao: 'titulo.usarCorNomes' },
      { k: 'titulo.gradiente.velocidade', t: 'num', r: 'Tempo', min: 1, max: 60, un: 's', se: ['titulo.gradiente.ativo', 'titulo.gradiente.animar'], nao: 'titulo.usarCorNomes' },
    ],
  },
  {
    titulo: 'Efeitos', ico: 'sombra', campos: [
      { k: 'titulo.efeitosProprios', t: 'alt', r: 'Efeitos próprios', dica: 'Desligado: usa o contorno, a sombra e o brilho dos nomes' },
      { k: 'titulo.contorno.ativo', t: 'alt', r: 'Contorno', se: 'titulo.efeitosProprios' },
      { k: 'titulo.contorno.espessura', t: 'num', r: 'Espessura', min: 0, max: 20, passo: 0.5, un: 'px', se: ['titulo.efeitosProprios', 'titulo.contorno.ativo'] },
      { k: 'titulo.contorno.cor', t: 'cor', r: 'Cor do contorno', se: ['titulo.efeitosProprios', 'titulo.contorno.ativo'] },
      { k: 'titulo.sombra.ativa', t: 'alt', r: 'Sombra', se: 'titulo.efeitosProprios' },
      { k: 'titulo.sombra.cor', t: 'cor', r: 'Cor da sombra', se: ['titulo.efeitosProprios', 'titulo.sombra.ativa'] },
      { k: 'titulo.sombra.opacidade', t: 'num', r: 'Intensidade', min: 0, max: 100, un: '%', se: ['titulo.efeitosProprios', 'titulo.sombra.ativa'] },
      { k: 'titulo.sombra.desfoque', t: 'num', r: 'Desfoque', min: 0, max: 80, un: 'px', se: ['titulo.efeitosProprios', 'titulo.sombra.ativa'] },
      { k: 'titulo.sombra.distancia', t: 'num', r: 'Distância', min: 0, max: 60, un: 'px', se: ['titulo.efeitosProprios', 'titulo.sombra.ativa'] },
      { k: 'titulo.sombra.angulo', t: 'num', r: 'Direção', min: 0, max: 360, un: '°', se: ['titulo.efeitosProprios', 'titulo.sombra.ativa'] },
      { k: 'titulo.brilho.ativo', t: 'alt', r: 'Brilho', se: 'titulo.efeitosProprios' },
      { k: 'titulo.brilho.cor', t: 'cor', r: 'Cor do brilho', se: ['titulo.efeitosProprios', 'titulo.brilho.ativo'] },
      { k: 'titulo.brilho.intensidade', t: 'num', r: 'Intensidade', min: 0, max: 80, un: 'px', se: ['titulo.efeitosProprios', 'titulo.brilho.ativo'] },
    ],
  },
  {
    titulo: 'Animação', ico: 'animacao', campos: [
      { k: 'titulo.animacaoContinua.tipo', t: 'seg', r: 'Contínua', op: [['nenhuma', 'Nenhuma'], ['flutuar', 'Vai e volta ↕'], ['deslizar', 'Vai e volta ↔'], ['pulsar', 'Pulsar'], ['piscar', 'Acende e apaga'], ['sumir', 'Apaga e acende'], ['esticar', 'Estica e volta'], ['respirar', 'Respirar'], ['brilhar', 'Brilhar'], ['balancar', 'Balançar']], dica: 'Fica se movendo enquanto está na tela' },
      { k: 'titulo.animacaoContinua.velocidade', t: 'num', r: 'Tempo do ciclo', min: 0.5, max: 20, passo: 0.5, un: 's', nao: 'titulo.animacaoContinua.tipo=nenhuma' },
      { k: 'titulo.animacaoContinua.intensidade', t: 'num', r: 'Intensidade', min: 5, max: 100, un: '%', nao: 'titulo.animacaoContinua.tipo=nenhuma' },
    ],
  },
];

export const GRUPOS_FUNDO = {
  cor: [{ titulo: 'Cor de fundo', ico: 'cor', campos: [
    { k: 'cor', t: 'cor', r: 'Cor' },
    { k: 'opacidade', t: 'num', r: 'Opacidade', min: 0, max: 100, un: '%' },
  ] }],
  gradiente: [{ titulo: 'Gradiente', ico: 'cor', campos: [
    { k: 'gradiente.cor1', t: 'cor', r: 'Cor inicial' },
    { k: 'gradiente.cor2', t: 'cor', r: 'Cor final' },
    { k: 'gradiente.angulo', t: 'num', r: 'Direção', min: 0, max: 360, un: '°' },
    { k: 'gradiente.animar', t: 'alt', r: 'Animar', dica: 'As cores do degradê ficam passeando devagar' },
    { k: 'gradiente.velocidade', t: 'num', r: 'Tempo', min: 1, max: 60, un: 's', se: 'gradiente.animar', dica: 'Quanto maior, mais devagar' },
    { k: 'opacidade', t: 'num', r: 'Opacidade', min: 0, max: 100, un: '%' },
  ] }],
  midia: [
    { titulo: 'Vídeo e enquadramento', ico: 'editarFundo', campos: [
      { k: 'repeticao', t: 'seg', r: 'Repetição', op: [['normal', 'Do início'], ['vaivem', 'Ida e volta']], dica: 'Ida e volta: no fim, o vídeo volta de trás pra frente até o começo, sem cortes' },
      { k: 'ajuste', t: 'seg', r: 'Ajuste', op: [['cover', 'Preencher'], ['contain', 'Mostrar tudo'], ['fill', 'Esticar']] },
      { k: 'zoom', t: 'num', r: 'Zoom', min: 50, max: 300, un: '%' },
      { k: 'posX', t: 'num', r: 'Posição horiz.', min: 0, max: 100, un: '%' },
      { k: 'posY', t: 'num', r: 'Posição vert.', min: 0, max: 100, un: '%' },
    ] },
    { titulo: 'Leitura dos nomes', ico: 'sombra', campos: [
      { k: 'escurecer', t: 'num', r: 'Escurecer', min: 0, max: 95, un: '%', dica: 'Camada por cima do vídeo para os nomes se destacarem' },
      { k: 'corSobreposicao', t: 'cor', r: 'Cor da camada' },
      { k: 'opacidade', t: 'num', r: 'Opacidade do fundo', min: 0, max: 100, un: '%', dica: 'Abaixo de 100% deixa ver o que está por trás' },
    ] },
  ],
};

// Temas rápidos (só mudam a aparência; a fonte escolhida é mantida)
const TEMAS = {
  classico: { nome: 'Clássico (contorno e sombra)', p: { negrito: true, cor: '#ffffff', contorno: { ativo: true, espessura: 3, cor: '#0a1a40' }, sombra: { ativa: true, cor: '#000000', opacidade: 75, desfoque: 14, distancia: 5, angulo: 90 }, brilho: { ativo: false }, caixa: { ativa: false }, gradiente: { ativo: false }, posicao: 'centro', titulo: { cor: '#93c5fd', usarCorNomes: false } } },
  faixa: { nome: 'Faixa na parte de baixo', p: { tamanho: 58, posicao: 'base', margens: { topo: 6, base: 5, esquerda: 5, direita: 5 }, caixa: { ativa: true, cor: '#05070f', opacidade: 72, raio: 22, espacamento: 30, borda: true, bordaCor: '#2563eb', bordaEspessura: 3, desfoque: 8 }, contorno: { ativo: false }, sombra: { ativa: true, opacidade: 50, desfoque: 8, distancia: 2, angulo: 90, cor: '#000000' }, colunas: { maxPorColuna: 4, maxColunas: 5, espaco: 70 }, titulo: { escala: 85, cor: '#93c5fd', usarCorNomes: false } } },
  caixa: { nome: 'Caixa elegante no centro', p: { caixa: { ativa: true, cor: '#0e1526', opacidade: 82, raio: 36, espacamento: 56, borda: true, bordaCor: '#3b82f6', bordaEspessura: 4, desfoque: 10 }, contorno: { ativo: false }, sombra: { ativa: false }, brilho: { ativo: false }, posicao: 'centro', titulo: { cor: '#60a5fa', usarCorNomes: false } } },
  neon: { nome: 'Brilho azul', p: { cor: '#ffffff', contorno: { ativo: false }, sombra: { ativa: false }, brilho: { ativo: true, cor: '#3b82f6', intensidade: 26 }, caixa: { ativa: false }, gradiente: { ativo: false }, titulo: { cor: '#bfdbfe', usarCorNomes: false } } },
  degrade: { nome: 'Degradê dourado', p: { gradiente: { ativo: true, cor1: '#fff7d6', cor2: '#f59e0b', angulo: 90 }, contorno: { ativo: true, espessura: 2, cor: '#3b2300' }, sombra: { ativa: true, cor: '#000000', opacidade: 80, desfoque: 12, distancia: 4, angulo: 90 }, brilho: { ativo: false }, titulo: { usarCorNomes: true } } },
  limpo: { nome: 'Minimalista', p: { negrito: false, contorno: { ativo: false }, sombra: { ativa: true, cor: '#000000', opacidade: 45, desfoque: 18, distancia: 0, angulo: 90 }, brilho: { ativo: false }, caixa: { ativa: false }, gradiente: { ativo: false }, caixaTexto: 'capitalizar', espacamentoLetras: 0, titulo: { cor: '#e2e8f0', usarCorNomes: false, negrito: false } } },
};

function mesclarProfundo(alvo, origem) {
  for (const [k, v] of Object.entries(origem)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && alvo[k] && typeof alvo[k] === 'object') mesclarProfundo(alvo[k], v);
    else alvo[k] = v;
  }
  return alvo;
}

// ----------------------------- Construção dos controles -----------------------------

/**
 * montarControles(container, grupos, obterAlvo, aoMudar)
 *  obterAlvo(): o objeto editado (estilo global, do slide ou o fundo)
 *  Retorna atualizar() para sincronizar os valores com o objeto atual.
 */
export function montarControles(container, grupos, obterAlvo, chaveRotulo) {
  const ligacoes = [];

  const mudar = (k, valor) => {
    alterar(() => gravarCaminho(obterAlvo(), k, valor), { rotulo: `${chaveRotulo}:${k}` });
  };

  const bloco = (g) => {
    const caixa = h('div', { class: 'op-grupo-estilo' }, h('h3', { html: icone(g.ico) + g.titulo }));
    for (const c of g.campos) caixa.append(controle(c));
    return caixa;
  };

  function controle(c) {
    const id = `ctl-${chaveRotulo}-${c.k.replace(/\./g, '-')}`;
    const linha = h('div', { class: 'op-ctl', title: c.dica || null });
    const rotulo = h('label', { for: id }, c.r);
    let entrada;
    let ler;
    if (c.t === 'num') {
      const passo = c.passo ?? 1;
      const faixa = h('input', { type: 'range', id, min: c.min, max: c.max, step: passo, 'aria-label': c.r });
      const num = h('input', { type: 'number', min: c.min, max: c.max, step: passo, 'aria-label': `${c.r} (número)` });
      faixa.addEventListener('input', () => { num.value = faixa.value; mudar(c.k, Number(faixa.value)); });
      num.addEventListener('change', () => {
        let v = Number(num.value);
        if (!Number.isFinite(v)) return;
        v = Math.min(c.max * 4, Math.max(c.min, v));
        faixa.value = String(v);
        mudar(c.k, v);
      });
      entrada = h('div', { class: 'op-faixa' }, faixa, h('div', { class: 'op-faixa__num' }, num, c.un ? h('span', {}, c.un) : null));
      ler = (v) => {
        if (document.activeElement !== num) num.value = String(v);
        if (document.activeElement !== faixa) faixa.value = String(v);
      };
    } else if (c.t === 'cor') {
      const cor = h('input', { type: 'color', id, 'aria-label': c.r });
      const txt = h('input', { type: 'text', maxlength: '7', spellcheck: 'false', 'aria-label': `${c.r} (código)` });
      cor.addEventListener('input', () => { txt.value = cor.value; mudar(c.k, cor.value); });
      txt.addEventListener('change', () => {
        const v = txt.value.trim().startsWith('#') ? txt.value.trim() : `#${txt.value.trim()}`;
        if (/^#[0-9a-f]{6}$/i.test(v)) { cor.value = v.toLowerCase(); mudar(c.k, v.toLowerCase()); } else txt.value = cor.value;
      });
      entrada = h('div', { class: 'op-corcampo' }, cor, txt);
      ler = (v) => { if (document.activeElement !== txt) txt.value = v || '#000000'; cor.value = /^#[0-9a-f]{6}$/i.test(v) ? v : '#000000'; };
    } else if (c.t === 'alt') {
      const chk = h('input', { type: 'checkbox', id, role: 'switch' });
      chk.addEventListener('change', () => mudar(c.k, chk.checked));
      entrada = h('label', { class: 'op-alt' }, chk, h('span', { class: 'interruptor__trilho', 'aria-hidden': 'true' }, h('span', { class: 'interruptor__bola' })));
      ler = (v) => { chk.checked = Boolean(v); };
    } else if (c.t === 'seg') {
      entrada = h('div', { class: 'op-segctl', role: 'group', 'aria-label': c.r }, ...c.op.map(([v, r]) => h('button', {
        type: 'button', dataset: { valor: v }, 'aria-pressed': 'false', onclick: () => mudar(c.k, v),
      }, r)));
      ler = (v) => entrada.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === v)));
    } else if (c.t === 'pos') {
      entrada = h('div', { class: 'op-pos', role: 'group', 'aria-label': c.r }, ...POS.map((v) => h('button', {
        type: 'button', title: v.replace('-', ' '), 'aria-label': v.replace('-', ' '), dataset: { valor: v }, 'aria-pressed': 'false', onclick: () => mudar(c.k, v),
      })));
      ler = (v) => entrada.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === v)));
    } else if (c.t === 'fonte') {
      const btn = h('button', { type: 'button', class: 'op-fonte', id, 'aria-haspopup': 'listbox' }, h('span'), h('span', { html: icone('baixo') }));
      btn.addEventListener('click', () => abrirFontes(btn, (nome) => mudar(c.k, nome), c.vazio ? lerCaminho(obterAlvo(), c.k) : null, c.vazio));
      entrada = btn;
      ler = (v) => {
        btn.firstChild.textContent = v || (c.vazio ? 'Mesma dos nomes' : '');
        btn.firstChild.style.fontFamily = v ? `"${String(v).replace(/"/g, '')}", system-ui` : '';
      };
      linha.classList.add('op-ctl--fonte');
    }
    linha.append(rotulo, entrada);
    ligacoes.push(() => {
      const alvo = obterAlvo();
      if (!alvo) return;
      ler(lerCaminho(alvo, c.k));
      const conds = c.se ? [].concat(c.se) : [];
      let ativo = conds.every((k) => lerCaminho(alvo, k));
      if (c.nao) {
        const [cam, val] = c.nao.split('=');
        const atual = lerCaminho(alvo, cam);
        if (val === undefined ? atual : String(atual ?? 'nenhuma') === val) ativo = false;
      }
      linha.classList.toggle('desligado', !ativo);
    });
    return linha;
  }

  container.replaceChildren(...grupos.map(bloco));
  const atualizar = () => ligacoes.forEach((f) => f());
  atualizar();
  return atualizar;
}

// ----------------------------- Aba Aparência -----------------------------

function alvoEstilo() {
  const s = slideAtual();
  if (!s || !E.projeto) return null;
  return s.estiloProprio && s.estilo ? s.estilo : E.projeto.estilo;
}

let atualizarEstilo = () => {};

function renderizarEscopo() {
  const s = slideAtual();
  if (!s) return;
  marcarSegmento($('escopo-estilo'), s.estiloProprio ? 'slide' : 'global');
  const proprios = E.projeto.slides.filter((x) => x.estiloProprio).length;
  $('escopo-info').textContent = s.estiloProprio
    ? `Editando só o slide "${s.nome}".`
    : `Editando todos os slides${proprios ? ` (menos ${proprios} com estilo próprio)` : ''}.`;
}

/** Chips no topo: mostra uma seção por vez (menos poluição, nada escondido). */
function montarSubnav(container, grupos, chave) {
  const nav = h('div', { class: 'op-subnav', role: 'group', 'aria-label': 'Seções da aparência' });
  container.before(nav);
  let atual = '0';
  try { atual = localStorage.getItem(chave) || '0'; } catch { /* */ }
  const mostrar = (i) => {
    atual = String(i);
    try { localStorage.setItem(chave, atual); } catch { /* */ }
    [...container.children].forEach((g, j) => { g.hidden = atual !== 'todas' && String(j) !== atual; });
    container.classList.toggle('op-estilo--uma', atual !== 'todas');
    nav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.secao === atual)));
  };
  grupos.forEach((g, i) => nav.append(h('button', { type: 'button', dataset: { secao: String(i) }, html: icone(g.ico) + g.titulo, onclick: () => mostrar(i) })));
  nav.append(h('button', { type: 'button', dataset: { secao: 'todas' }, title: 'Mostrar todas as seções juntas', onclick: () => mostrar('todas') }, 'Todas'));
  if (Number(atual) >= grupos.length) atual = '0';
  mostrar(atual);
  nav.mostrar = mostrar;
  return nav;
}

let navEstilo = null;
let navTitulo = null;
/** Mostra só uma opção de edição (ex.: "Cores" dos nomes). alvo: 'nomes' | 'titulo'; secao: índice ou 'todas'. */
export function mostrarSecaoAparencia(alvoNovo, secao) {
  mostrarAlvo(alvoNovo === 'titulo' ? 'titulo' : 'nomes');
  (alvoNovo === 'titulo' ? navTitulo : navEstilo)?.mostrar(secao);
}

let atualizarTitulo = () => {};
let alvo = 'nomes';
function mostrarAlvo(v) {
  alvo = v;
  try { localStorage.setItem('op-alvo-estilo', v); } catch { /* */ }
  marcarSegmento($('alvo-estilo'), v);
  const nomes = v === 'nomes';
  $('controles-estilo').hidden = !nomes;
  $('controles-estilo').previousElementSibling.hidden = !nomes;
  $('controles-titulo').hidden = nomes;
  $('controles-titulo').previousElementSibling.hidden = nomes;
}

export function iniciarAparencia() {
  atualizarEstilo = montarControles($('controles-estilo'), GRUPOS_ESTILO, alvoEstilo, 'estilo');
  navEstilo = montarSubnav($('controles-estilo'), GRUPOS_ESTILO, 'op-secao-estilo');
  atualizarTitulo = montarControles($('controles-titulo'), GRUPOS_TITULO, alvoEstilo, 'titulo');
  navTitulo = montarSubnav($('controles-titulo'), GRUPOS_TITULO, 'op-secao-titulo');
  ligarSegmento($('alvo-estilo'), mostrarAlvo);
  try { alvo = localStorage.getItem('op-alvo-estilo') || 'nomes'; } catch { /* */ }
  mostrarAlvo(alvo === 'titulo' ? 'titulo' : 'nomes');

  ligarSegmento($('escopo-estilo'), async (v) => {
    const s = slideAtual();
    if (v === 'slide' && !s.estiloProprio) {
      alterar(() => { s.estiloProprio = true; s.estilo = clonar(E.projeto.estilo); }, { rotulo: 'estilo próprio' });
      toast('Agora este slide tem aparência própria');
    } else if (v === 'global' && s.estiloProprio) {
      const ok = await confirmar({
        titulo: 'Voltar a usar a aparência geral?',
        texto: 'A aparência própria deste slide será descartada (Ctrl+Z desfaz).',
        botao: 'Usar a geral',
      });
      if (ok) alterar(() => { s.estiloProprio = false; s.estilo = null; }, { rotulo: 'estilo global' });
    }
  });

  const temas = $('tema-rapido');
  for (const [k, t] of Object.entries(TEMAS)) temas.append(h('option', { value: k }, t.nome));
  temas.addEventListener('change', () => {
    const t = TEMAS[temas.value];
    temas.value = '';
    if (!t) return;
    alterar(() => mesclarProfundo(alvoEstilo(), clonar(t.p)), { rotulo: 'tema' });
    toast(`✓ Tema "${t.nome}" aplicado · Ctrl+Z desfaz`);
  });

  $('estilo-padrao').addEventListener('click', async () => {
    const ok = await confirmar({ titulo: 'Restaurar a aparência padrão?', texto: 'Fonte, cores, efeitos, posição e colunas voltam ao padrão (Ctrl+Z desfaz).', botao: 'Restaurar' });
    if (!ok) return;
    alterar(() => {
      const alvo = alvoEstilo();
      const padrao = clonar(E.padroes.estilo);
      Object.keys(alvo).forEach((k) => delete alvo[k]);
      Object.assign(alvo, padrao);
    }, { rotulo: 'padrão' });
  });

  const atualizar = () => { renderizarEscopo(); atualizarEstilo(); atualizarTitulo(); };
  ao('tudo', atualizar);
  ao('projeto', atualizar);
  iniciarFontes();
}

// ----------------------------- Escolha de fonte -----------------------------
let fontes = [];
let aoEscolherFonte = null;

async function carregarFontes(atualizar = false) {
  try {
    const d = await api(`/api/projecao/fontes${atualizar ? '?atualizar=1' : ''}`);
    fontes = d.fontes;
  } catch (e) {
    toast(e.message, 'erro');
  }
  // Fontes que o navegador também conhece (quando a permissão já foi dada)
  if (!fontes.length && 'queryLocalFonts' in window) {
    try {
      const locais = await window.queryLocalFonts();
      fontes = [...new Set(locais.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
    } catch { /* sem permissão */ }
  }
  $('fontes-info').textContent = `${fontes.length} fontes instaladas neste computador`;
  filtrarFontes();
}

let fonteAtual = null;
let permitirVazio = false;
function filtrarFontes() {
  const termo = $('fonte-busca').value.trim().toLocaleLowerCase('pt-BR');
  const atual = fonteAtual ?? alvoEstilo()?.fonte;
  const lista = fontes.filter((f) => !termo || f.toLocaleLowerCase('pt-BR').includes(termo)).slice(0, 600);
  const itens = lista.map((f) => h('li', {
    role: 'option', 'aria-selected': String(f === atual), style: { fontFamily: `"${f.replace(/"/g, '')}", system-ui` },
    dataset: { fonte: f }, title: f,
  }, f));
  if (permitirVazio && !termo) {
    itens.unshift(h('li', { role: 'option', 'aria-selected': String(!atual), dataset: { fonte: '' }, title: 'Usa a mesma fonte dos nomes' }, '— Mesma dos nomes —'));
  }
  $('lista-fontes').replaceChildren(...itens);
}

function abrirFontes(botao, aoEscolher, atual = null, vazio = false) {
  aoEscolherFonte = aoEscolher;
  fonteAtual = vazio ? (atual || '') : null;
  permitirVazio = vazio;
  const pop = $('pop-fontes');
  pop.hidden = false;
  const r = botao.getBoundingClientRect();
  const alto = Math.min(520, window.innerHeight * 0.7);
  pop.style.left = `${Math.min(r.left, window.innerWidth - 350)}px`;
  pop.style.top = `${r.bottom + alto + 8 < window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - alto - 6)}px`;
  $('fonte-busca').value = '';
  filtrarFontes();
  $('fonte-busca').focus();
  requestAnimationFrame(() => $('lista-fontes').querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' }));
}

function fecharFontes() {
  $('pop-fontes').hidden = true;
  aoEscolherFonte = null;
}

function iniciarFontes() {
  carregarFontes();
  $('fonte-busca').addEventListener('input', filtrarFontes);
  $('fonte-busca').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharFontes();
    if (e.key === 'Enter') {
      const primeira = $('lista-fontes').querySelector('li[data-fonte]:not([data-fonte=""])') || $('lista-fontes').querySelector('li');
      if (primeira) { aoEscolherFonte?.(primeira.dataset.fonte); fecharFontes(); }
    }
  });
  $('lista-fontes').addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li) { aoEscolherFonte?.(li.dataset.fonte); fecharFontes(); }
  });
  $('fontes-atualizar').addEventListener('click', () => carregarFontes(true));
  document.addEventListener('mousedown', (e) => {
    if (!$('pop-fontes').hidden && !e.target.closest('#pop-fontes') && !e.target.closest('.op-fonte')) fecharFontes();
  });
}
