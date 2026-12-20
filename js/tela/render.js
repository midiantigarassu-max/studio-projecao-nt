// =====================================================================
//  render.js — desenha a projeção dos visitantes.
//
//  O MESMO código desenha a tela de projeção e as pré-visualizações da
//  Operação: tudo é montado num "palco" de 1080 linhas de altura (largura
//  conforme a proporção da tela) e depois só é ampliado/reduzido. Por isso
//  a prévia é fiel: mesmas colunas, fontes, quebras, contornos e sombras.
// =====================================================================

export const ALTURA_BASE = 1080;

const limitar = (v, min, max, padrao) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};

/** "#rrggbb" + opacidade 0–100 → "rgba(r,g,b,a)" */
export function rgba(hex, opacidade = 100) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  const v = m ? parseInt(m[1], 16) : 0;
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${limitar(opacidade, 0, 100, 100) / 100})`;
}

/**
 * Quantos nomes vão em cada coluna, respeitando a ordem original.
 *  • até "maxPorColuna" (padrão 5) nomes: uma coluna só;
 *  • a partir daí, abre novas colunas (cada uma é uma lista vertical);
 *  • "equilibrada": divide igualmente (as primeiras recebem a sobra);
 *    "preencher": completa cada coluna antes de começar a próxima;
 *  • passou do máximo de colunas: aumenta os nomes por coluna.
 */
export function distribuirColunas(total, cfg = {}) {
  const n = Math.max(0, Math.floor(total));
  if (n === 0) return [];
  const porColuna = limitar(cfg.maxPorColuna, 1, 100, 5);
  const maxColunas = limitar(cfg.maxColunas, 1, 12, 5);
  let colunas = Math.ceil(n / porColuna);
  let capacidade = porColuna;
  if (colunas > maxColunas) {
    colunas = maxColunas;
    capacidade = Math.ceil(n / colunas);
  }
  const contagens = [];
  if (cfg.distribuicao === 'preencher') {
    let resto = n;
    while (resto > 0) {
      contagens.push(Math.min(capacidade, resto));
      resto -= capacidade;
    }
    return contagens;
  }
  const base = Math.floor(n / colunas);
  const sobra = n % colunas;
  for (let i = 0; i < colunas; i++) contagens.push(base + (i < sobra ? 1 : 0));
  return contagens;
}

/** Divide a lista (em ordem) nas colunas calculadas. */
export function montarColunas(itens, cfg) {
  const contagens = distribuirColunas(itens.length, cfg);
  const colunas = [];
  let i = 0;
  for (const c of contagens) {
    colunas.push(itens.slice(i, i + c));
    i += c;
  }
  return colunas;
}

const POSICOES = {
  'topo-esquerda': ['flex-start', 'flex-start'], topo: ['center', 'flex-start'], 'topo-direita': ['flex-end', 'flex-start'],
  esquerda: ['flex-start', 'center'], centro: ['center', 'center'], direita: ['flex-end', 'center'],
  'base-esquerda': ['flex-start', 'flex-end'], base: ['center', 'flex-end'], 'base-direita': ['flex-end', 'flex-end'],
};
const ALINHA = { esquerda: ['left', 'flex-start'], centro: ['center', 'center'], direita: ['right', 'flex-end'] };
const CAIXA = { maiusculas: 'uppercase', minusculas: 'lowercase', capitalizar: 'capitalize', normal: 'none' };

function familia(nome) {
  const limpo = String(nome || '').replace(/["\\]/g, '').trim();
  return `${limpo ? `"${limpo}", ` : ''}"Segoe UI", system-ui, sans-serif`;
}

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

// ----------------------------- Efeitos do texto -----------------------------

function sombras(estilo, k, comGradiente) {
  const lista = [];
  const s = estilo.sombra || {};
  if (s.ativa) {
    const ang = (limitar(s.angulo, -360, 360, 90) * Math.PI) / 180;
    const d = limitar(s.distancia, 0, 100, 4) * k;
    const blur = limitar(s.desfoque, 0, 120, 12) * k;
    lista.push({ x: Math.cos(ang) * d, y: Math.sin(ang) * d, blur, cor: rgba(s.cor, s.opacidade) });
  }
  const b = estilo.brilho || {};
  if (b.ativo) {
    const g = limitar(b.intensidade, 0, 100, 20) * k;
    lista.push({ x: 0, y: 0, blur: g, cor: rgba(b.cor, 100) });
    lista.push({ x: 0, y: 0, blur: g * 2.2, cor: rgba(b.cor, 70) });
  }
  if (comGradiente) {
    return { textShadow: 'none', filter: lista.map((l) => `drop-shadow(${l.x.toFixed(1)}px ${l.y.toFixed(1)}px ${(l.blur / 2).toFixed(1)}px ${l.cor})`).join(' ') || 'none' };
  }
  return { textShadow: lista.map((l) => `${l.x.toFixed(1)}px ${l.y.toFixed(1)}px ${l.blur.toFixed(1)}px ${l.cor}`).join(', ') || 'none', filter: 'none' };
}

function pintarTexto(e, estilo, k, corPropria, corBase) {
  const g = estilo.gradiente || {};
  const usarGradiente = g.ativo && !corPropria;
  if (usarGradiente) {
    aplicarGradiente(e, g, 90);
    e.style.webkitBackgroundClip = 'text';
    e.style.backgroundClip = 'text';
    e.style.webkitTextFillColor = 'transparent';
    e.style.color = 'transparent';
  } else {
    e.style.backgroundImage = 'none';
    e.style.animation = '';
    e.style.webkitTextFillColor = '';
    e.style.color = corPropria || corBase || estilo.cor;
  }
  const c = estilo.contorno || {};
  if (c.ativo && limitar(c.espessura, 0, 40, 0) > 0) {
    // "paint-order" põe o contorno por FORA da letra (não come o desenho)
    e.style.webkitTextStroke = `${(limitar(c.espessura, 0, 40, 3) * 2 * k).toFixed(2)}px ${c.cor}`;
    e.style.paintOrder = 'stroke fill';
  } else {
    e.style.webkitTextStroke = '0';
  }
  return usarGradiente;
}

/** Degradê (texto ou fundo). Com "animar", as cores ficam passeando devagar, indo e voltando. */
function aplicarGradiente(e, g, anguloPadrao) {
  const ang = limitar(g.angulo, -360, 360, anguloPadrao);
  if (g.animar) {
    e.style.backgroundImage = `linear-gradient(${ang}deg, ${g.cor1}, ${g.cor2}, ${g.cor1})`;
    e.style.backgroundSize = '300% 300%';
    const vel = limitar(g.velocidade, 1, 60, 6);
    e.style.animation = `palco-grad ${vel}s ease-in-out ${-((performance.now() / 1000) % (vel * 2)).toFixed(2)}s infinite alternate`;
  } else {
    e.style.backgroundImage = `linear-gradient(${ang}deg, ${g.cor1}, ${g.cor2})`;
    e.style.backgroundSize = '';
    e.style.animation = '';
  }
}

/** Aparência do título: própria, ou herdada dos nomes onde o usuário escolher. */
export function estiloDoTitulo(estilo) {
  const t = estilo.titulo || {};
  const efeitos = t.efeitosProprios ? t : estilo;
  return {
    cor: t.usarCorNomes ? estilo.cor : (t.cor || estilo.cor),
    gradiente: t.usarCorNomes ? (estilo.gradiente || {}) : (t.gradiente || {}),
    contorno: efeitos.contorno || {}, sombra: efeitos.sombra || {}, brilho: efeitos.brilho || {},
    animacaoContinua: t.animacaoContinua || {},
  };
}

// Animações contínuas (enquanto está na tela)
const CONTINUAS = {
  flutuar: 'palco-flutuar', deslizar: 'palco-deslizar', pulsar: 'palco-pulsar', piscar: 'palco-piscar',
  brilhar: 'palco-brilhar', balancar: 'palco-balancar', onda: 'palco-flutuar',
  sumir: 'palco-sumir', esticar: 'palco-esticar', respirar: 'palco-respirar',
};

function aplicarContinua(wrap, cfg = {}, k = 1, cor = '#ffffff') {
  if (!wrap) return;
  const tipo = cfg.tipo || 'nenhuma';
  wrap.style.animation = '';
  wrap.style.willChange = '';
  wrap.querySelectorAll('.palco__nome').forEach((n) => { n.style.animation = ''; n.style.willChange = ''; });
  if (!CONTINUAS[tipo]) return;
  // Só a propriedade que mexe ganha camada própria (menos memória de vídeo, sem travar)
  const mexe = tipo === 'piscar' || tipo === 'sumir' ? 'opacity' : tipo === 'brilhar' ? 'filter' : 'transform';
  const vel = limitar(cfg.velocidade, 0.3, 30, 3);
  const i = limitar(cfg.intensidade, 0, 100, 40) / 100;
  wrap.style.setProperty('--amp', `${((4 + 36 * i) * k).toFixed(1)}px`);
  wrap.style.setProperty('--escala', String(1 + 0.15 * i));
  wrap.style.setProperty('--min', String(Math.max(0.05, 1 - 0.9 * i)));
  wrap.style.setProperty('--glow', `${((6 + 44 * i) * k).toFixed(1)}px`);
  wrap.style.setProperty('--claro', String(1 + 0.7 * i));
  wrap.style.setProperty('--rot', `${(0.5 + 5 * i).toFixed(2)}deg`);
  wrap.style.setProperty('--estica', String(1 + 0.35 * i));
  wrap.style.setProperty('--cor-brilho', cor);
  // Fase contínua: refazer o desenho (editar) não "reinicia" o movimento
  const fase = (performance.now() / 1000) % vel;
  if (tipo === 'onda') {
    const nomes = [...wrap.querySelectorAll('.palco__nome')];
    if (nomes.length) {
      nomes.forEach((n, j) => {
        n.style.animation = `palco-flutuar ${vel}s ease-in-out ${-(fase + (j * vel) / Math.max(6, nomes.length)).toFixed(2)}s infinite`;
        n.style.willChange = 'transform';
      });
      return;
    }
  }
  wrap.style.animation = `${CONTINUAS[tipo]} ${vel}s ease-in-out ${-fase.toFixed(2)}s infinite`;
  wrap.style.willChange = mexe;
}

function aplicarSombra(alvo, textos, est, k, comGradiente) {
  const s = sombras(est, k, comGradiente);
  alvo.style.filter = comGradiente ? s.filter : 'none';
  textos.forEach((t) => { t.style.textShadow = comGradiente ? 'none' : s.textShadow; });
}

// ----------------------------- Vídeo de fundo -----------------------------

function criarVideo(url) {
  const v = el('video', 'palco__midia');
  Object.assign(v, { muted: true, playsInline: true, autoplay: true, preload: 'auto', disablePictureInPicture: true, controls: false });
  v.setAttribute('muted', '');
  v.setAttribute('controlslist', 'nodownload noplaybackrate noremoteplayback');
  v.setAttribute('disableremoteplayback', '');
  v.src = url;
  // Arquivo com defeito ou formato que o navegador não abre: some (fica a cor/escurecer), sem travar
  v.addEventListener('error', () => { v.style.visibility = 'hidden'; }, { once: true });
  return v;
}

/**
 * Libera o vídeo de verdade (decodificador e memória) na hora, sem esperar o navegador.
 * Sem isto, trocar muitos slides com vídeo acumula players e a tela começa a travar.
 */
function liberarVideo(v) {
  if (!v) return;
  try {
    v.pause();
    v.removeAttribute('src');
    v.load();
  } catch { /* já liberado */ }
}

/**
 * Controla o vídeo de fundo.
 *  • normal: repete do início, sem parar;
 *  • vaivem ("ida e volta"): toca até o fim e volta de trás pra frente, e assim por diante.
 *    Com a cópia invertida (feita pelo ffmpeg) a volta é lisa; sem ela, o próprio
 *    navegador volta o vídeo quadro a quadro.
 */
function controleVideo(ida, volta, vaivem, previa) {
  let ativo = ida;
  let manual = false;     // voltando quadro a quadro (sem a cópia invertida)
  let alvo = 0;
  let ultimo = 0;
  let quadro = 0;
  let rep = {};
  let ultimaBusca = 0;
  // Sem a cópia invertida, voltar quadro a quadro custa caro (cada quadro é uma busca no vídeo).
  // Na prévia da Operação (telinha) ele só repete; na projeção, se as buscas ficarem lentas,
  // desiste da volta para não travar a tela.
  let semVoltaManual = previa && !volta;
  let buscas = 0;
  let tempoBuscas = 0;
  let inicioBusca = 0;
  ida.loop = !vaivem || semVoltaManual;
  if (volta) volta.loop = false;
  ida.addEventListener('seeked', () => {
    if (!manual || !inicioBusca) return;
    buscas += 1;
    tempoBuscas += performance.now() - inicioBusca;
    inicioBusca = 0;
    if (buscas >= 8 && tempoBuscas / buscas > 120) {
      // Lento demais neste computador: passa a repetir do início
      semVoltaManual = true;
      manual = false;
      cancelAnimationFrame(quadro);
      ida.loop = true;
      ida.currentTime = 0;
      som();
      if (!rep.pausado) tocar(ida);
    }
  });

  const tocar = (v) => v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  const mostrar = (v) => {
    ida.style.opacity = v === ida ? '1' : '0';
    if (volta) volta.style.opacity = v === volta ? '1' : '0';
  };
  const som = () => {
    const mudo = previa || rep.mudo || !rep.volume;
    ida.muted = mudo || manual || ativo !== ida;
    if (!mudo) ida.volume = limitar(rep.volume, 0, 100, 0) / 100;
    if (volta) volta.muted = true;   // de trás pra frente não tem som
  };
  const voltarQuadros = (agora) => {
    if (!manual) return;
    const dt = Math.min(0.1, (agora - ultimo) / 1000);
    ultimo = agora;
    if (!rep.pausado) alvo -= dt;
    if (alvo <= 0.04) {
      manual = false;
      ida.currentTime = 0;
      som();
      if (!rep.pausado) tocar(ida);
      return;
    }
    // No máximo ~20 buscas por segundo, e só quando a anterior terminou
    if (!ida.seeking && agora - ultimaBusca > 50) {
      ultimaBusca = agora;
      inicioBusca = performance.now();
      ida.currentTime = alvo;
    }
    quadro = requestAnimationFrame(voltarQuadros);
  };

  if (vaivem) {
    ida.addEventListener('ended', () => {
      if (semVoltaManual && !volta) return; // repetindo do início (loop)
      if (volta && volta.readyState >= 2) {
        volta.currentTime = 0;
        ativo = volta;
        mostrar(volta);
        som();
        if (!rep.pausado) tocar(volta);
      } else {
        manual = true;
        som();
        alvo = ida.duration || ida.currentTime;
        ultimo = performance.now();
        quadro = requestAnimationFrame(voltarQuadros);
      }
    });
    volta?.addEventListener('ended', () => {
      ida.currentTime = 0;
      ativo = ida;
      mostrar(ida);
      som();
      if (!rep.pausado) tocar(ida);
    });
  }

  return {
    aplicar(r) {
      rep = r || {};
      som();
      if (manual) return;
      if (rep.pausado) { if (!ativo.paused) ativo.pause(); } else if (ativo.paused && !ativo.ended) tocar(ativo);
    },
    parar() {
      cancelAnimationFrame(quadro);
      manual = false;
      liberarVideo(ida);
      liberarVideo(volta);
    },
  };
}

// ----------------------------- Palco -----------------------------

/**
 * criarPalco(raiz, { previa, aoMudarConteudo })
 *  previa: true na Operação (vídeo sempre mudo, xadrez indica transparência)
 *  aoMudarConteudo(tem): avisa se há algo visível (a camada mostra/esconde a janela)
 */
export function criarPalco(raiz, opcoes = {}) {
  const previa = Boolean(opcoes.previa);
  let largura = 1920;
  let estado = { conteudo: null, visivel: false, reproducao: { pausado: false, volume: 0, mudo: true } };
  let camadaTexto = null;  // { el, slideId, visivel }
  let fundoAtual = null;   // { el, chave }
  let temAvisado = null;
  let timerConteudo = null;

  const palco = el('div', 'palco' + (previa ? ' palco--previa' : ''));
  const camFundo = el('div', 'palco__fundo');
  const camTexto = el('div', 'palco__textos');
  palco.append(camFundo, camTexto);
  raiz.append(palco);

  function escalar() {
    const w = raiz.clientWidth;
    const h = raiz.clientHeight;
    if (!w || !h) return;
    const s = Math.min(w / largura, h / ALTURA_BASE);
    const ox = (w - largura * s) / 2;
    const oy = (h - ALTURA_BASE * s) / 2;
    palco.style.transform = `translate(${ox}px, ${oy}px) scale(${s})`;
  }
  const observador = new ResizeObserver(escalar);
  observador.observe(raiz);

  function definirProporcao(w, h) {
    const nova = Math.round(ALTURA_BASE * (w / h));
    if (!Number.isFinite(nova) || nova < 300 || nova === largura) return;
    largura = nova;
    palco.style.width = `${largura}px`;
    escalar();
    if (camadaTexto && estado.conteudo) ajustar(camadaTexto.el, estado.conteudo.estilo);
  }
  palco.style.width = `${largura}px`;
  palco.style.height = `${ALTURA_BASE}px`;

  // ----------- texto -----------
  function montarTexto(destino, conteudo, anteriores) {
    const estilo = conteudo.estilo;
    const area = el('div', 'palco__area');
    const m = estilo.margens || {};
    area.style.inset = `${limitar(m.topo, 0, 45, 6)}% ${limitar(m.direita, 0, 45, 5)}% ${limitar(m.base, 0, 45, 6)}% ${limitar(m.esquerda, 0, 45, 5)}%`;
    const [jc, ai] = POSICOES[estilo.posicao] || POSICOES.centro;
    area.style.justifyContent = jc;
    area.style.alignItems = ai;

    const bloco = el('div', 'palco__bloco');
    // Deslocamento fino (% da tela), além da posição escolhida
    bloco.style.translate = `${(limitar(estilo.deslocX, -50, 50, 0) / 100) * largura}px ${(limitar(estilo.deslocY, -50, 50, 0) / 100) * ALTURA_BASE}px`;
    const [ta, alinhaItens] = ALINHA[estilo.alinhamento] || ALINHA.centro;
    bloco.style.textAlign = ta;
    bloco.style.alignItems = alinhaItens;
    bloco.style.fontFamily = familia(estilo.fonte);
    bloco.style.fontWeight = estilo.negrito ? '700' : '400';
    bloco.style.fontStyle = estilo.italico ? 'italic' : 'normal';
    bloco.style.lineHeight = String(limitar(estilo.alturaLinha, 0.7, 3, 1.15));
    const cx = estilo.caixa || {};
    if (cx.ativa) {
      bloco.style.background = rgba(cx.cor, cx.opacidade);
      bloco.style.borderRadius = `${limitar(cx.raio, 0, 200, 24)}px`;
      bloco.style.padding = `${limitar(cx.espacamento, 0, 300, 40)}px`;
      bloco.style.border = cx.borda ? `${limitar(cx.bordaEspessura, 0, 40, 3)}px solid ${cx.bordaCor}` : 'none';
      const blur = limitar(cx.desfoque, 0, 60, 0);
      bloco.style.backdropFilter = blur ? `blur(${blur}px)` : 'none';
    }

    const opac = limitar(estilo.opacidade, 0, 100, 100) / 100;
    if (conteudo.titulo) {
      const t = estilo.titulo || {};
      const titulo = el('div', 'palco__titulo', conteudo.titulo);
      titulo.style.textTransform = CAIXA[t.caixaTexto] || 'none';
      titulo.style.fontWeight = t.negrito === false ? '400' : '700';
      titulo.style.fontStyle = t.italico ? 'italic' : 'normal';
      if (t.fonte) titulo.style.fontFamily = familia(t.fonte);
      titulo.style.opacity = limitar(t.opacidade, 0, 100, 100) / 100;
      const embrulho = el('div', 'palco__anim palco__anim--titulo');
      embrulho.append(titulo);
      bloco.append(embrulho);
    }

    const grade = el('div', 'palco__grade');
    grade.style.opacity = opac;
    const col = estilo.colunas || {};
    const colunas = montarColunas(conteudo.nomes, col);
    grade.style.gridTemplateColumns = `repeat(${Math.max(1, colunas.length)}, ${col.larguraIgual === false ? 'auto' : '1fr'})`;
    grade.style.textTransform = CAIXA[estilo.caixaTexto] || 'none';
    for (const lista of colunas) {
      const c = el('div', 'palco__coluna');
      c.style.alignItems = alinhaItens;
      for (const n of lista) {
        const nome = el('div', 'palco__nome', n.texto);
        nome.dataset.id = n.id;
        if (n.cor) nome.dataset.cor = n.cor;
        if (anteriores && !anteriores.has(n.id)) nome.classList.add('palco__nome--novo');
        c.append(nome);
      }
      grade.append(c);
    }
    if (conteudo.nomes.length) {
      const embrulho = el('div', 'palco__anim palco__anim--nomes');
      embrulho.append(grade);
      bloco.append(embrulho);
    }
    area.append(bloco);
    destino.replaceChildren(area);
    ajustar(destino, estilo);
  }

  /** Maior fonte que cabe na área (sem cortar), dentro dos limites escolhidos. */
  function ajustar(destino, estilo) {
    const area = destino.querySelector('.palco__area');
    const bloco = destino.querySelector('.palco__bloco');
    if (!area || !bloco) return;
    const base = limitar(estilo.tamanho, 10, 400, 84);
    const minimo = Math.min(base, limitar(estilo.tamanhoMin, 8, 400, 24));
    const maximo = estilo.tamanhoAuto ? Math.max(base, limitar(estilo.tamanhoMax, 10, 600, 160)) : base;
    const t = estilo.titulo || {};
    const escalaTitulo = limitar(t.escala, 20, 300, 100) / 100;
    const col = estilo.colunas || {};
    const W = area.clientWidth;
    const H = area.clientHeight;

    const aplicarTamanho = (fs) => {
      const k = fs / base;
      bloco.style.fontSize = `${fs}px`;
      bloco.style.letterSpacing = `${(limitar(estilo.espacamentoLetras, -20, 100, 0) * k).toFixed(2)}px`;
      const grade = bloco.querySelector('.palco__grade');
      if (grade) {
        grade.style.columnGap = `${(limitar(col.espaco, 0, 600, 90) * k).toFixed(1)}px`;
        grade.querySelectorAll('.palco__coluna').forEach((c) => { c.style.gap = `${(limitar(estilo.espacoNomes, 0, 200, 8) * k).toFixed(1)}px`; });
      }
      const titulo = bloco.querySelector('.palco__titulo');
      if (titulo) {
        titulo.style.fontSize = `${(fs * escalaTitulo).toFixed(1)}px`;
        titulo.style.letterSpacing = `${(limitar(t.espacamentoLetras ?? estilo.espacamentoLetras, -20, 100, 0) * k).toFixed(2)}px`;
        titulo.style.marginBottom = grade ? `${(limitar(t.espaco, 0, 300, 30) * k).toFixed(1)}px` : '0';
      }
    };
    const cabe = (fs) => {
      aplicarTamanho(fs);
      return bloco.offsetWidth <= W + 0.5 && bloco.offsetHeight <= H + 0.5;
    };

    let fs = maximo;
    if (!cabe(maximo)) {
      let lo = minimo;
      let hi = maximo;
      for (let i = 0; i < 14 && hi - lo > 0.5; i++) {
        const meio = (lo + hi) / 2;
        if (cabe(meio)) lo = meio; else hi = meio;
      }
      fs = Math.floor(lo * 2) / 2;
      aplicarTamanho(fs);
    }
    destino.dataset.tamanho = String(fs);

    // Efeitos (não mudam o tamanho do bloco): proporcionais ao tamanho final
    const k = fs / base;
    const grade = bloco.querySelector('.palco__grade');
    if (grade) {
      const nomes = [...grade.querySelectorAll('.palco__nome')];
      let grad = false;
      nomes.forEach((n) => { if (pintarTexto(n, estilo, k, n.dataset.cor || null)) grad = true; });
      aplicarSombra(grade, nomes, estilo, k, grad);
    }
    const titulo = bloco.querySelector('.palco__titulo');
    if (titulo) {
      const et = estiloDoTitulo(estilo);
      aplicarSombra(titulo, [titulo], et, k, pintarTexto(titulo, et, k, null));
    }
    const corBrilho = (estilo.brilho && estilo.brilho.cor) || '#60a5fa';
    aplicarContinua(bloco.querySelector('.palco__anim--nomes'), estilo.animacaoContinua, k, corBrilho);
    aplicarContinua(bloco.querySelector('.palco__anim--titulo'), estiloDoTitulo(estilo).animacaoContinua, k, corBrilho);
  }

  // ----------- animações -----------
  function animarEntrada(camada, estilo) {
    const a = estilo.animacao || {};
    const dur = limitar(a.duracao, 0, 4000, 600);
    camada.style.opacity = '1';
    camada.getAnimations().forEach((x) => x.cancel());
    if (!dur || a.tipo === 'nenhuma') return;
    const quadros = {
      subir: [{ opacity: 0, transform: 'translateY(46px)' }, { opacity: 1, transform: 'none' }],
      zoom: [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }],
    }[a.tipo] || [{ opacity: 0 }, { opacity: 1 }];
    if (a.tipo === 'cascata') {
      camada.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.min(250, dur), easing: 'ease-out' });
      const nomes = camada.querySelectorAll('.palco__titulo, .palco__nome');
      const passo = Math.min(140, (dur * 1.6) / Math.max(1, nomes.length));
      nomes.forEach((n, i) => n.animate(
        [{ opacity: 0, transform: 'translateY(22px)' }, { opacity: 1, transform: 'none' }],
        { duration: dur, delay: i * passo, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' },
      ));
      return;
    }
    camada.animate(quadros, { duration: dur, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }

  function animarSaida(camada, estilo, remover) {
    const dur = limitar(estilo?.animacao?.duracao, 0, 4000, 600) * 0.6;
    const de = getComputedStyle(camada).opacity;
    camada.getAnimations().forEach((x) => x.cancel());
    camada.style.opacity = '0';
    if (!dur || estilo?.animacao?.tipo === 'nenhuma') {
      if (remover) camada.remove();
      return 0;
    }
    const anim = camada.animate([{ opacity: de }, { opacity: 0 }], { duration: dur, easing: 'ease-in' });
    if (remover) anim.finished.then(() => camada.remove(), () => camada.remove());
    return dur;
  }

  // ----------- fundo -----------
  function aplicarFundo(fundo, reproducao) {
    const tipo = fundo ? fundo.tipo : 'transparente';
    const ehVideo = tipo === 'midia' && fundo.midiaTipo !== 'imagem';
    const vaivem = ehVideo && fundo.repeticao === 'vaivem';
    const chave = tipo === 'midia' ? `m:${fundo.url}|${vaivem ? `vv:${fundo.urlReverso || ''}` : 'loop'}` : tipo;
    if (!fundoAtual || fundoAtual.chave !== chave) {
      const antigo = fundoAtual;
      let novo = null;
      if (tipo !== 'transparente') {
        novo = el('div', 'palco__fundo-item');
        if (tipo === 'midia' && fundo.url) {
          if (!ehVideo) {
            const img = el('img', 'palco__midia');
            img.src = fundo.url;
            img.draggable = false;
            novo.append(img);
          } else {
            const ida = criarVideo(fundo.url);
            const volta = vaivem && fundo.urlReverso ? criarVideo(fundo.urlReverso) : null;
            novo.append(ida);
            if (volta) {
              volta.autoplay = false;
              volta.style.opacity = '0';
              novo.append(volta);
            }
            novo._video = controleVideo(ida, volta, vaivem, previa);
          }
          novo.append(el('div', 'palco__sobreposicao'));
        }
        novo.style.opacity = '0';
        camFundo.append(novo);
        novo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
        novo.style.opacity = '1';
      }
      if (antigo) {
        const sair = () => { antigo.el._video?.parar(); antigo.el.remove(); };
        // Trocas muito rápidas: o que já estava saindo vai embora na hora (nunca mais de 2 vídeos ao mesmo tempo)
        camFundo.querySelectorAll('.palco__fundo-item.saindo').forEach((x) => { x._video?.parar(); x.remove(); });
        antigo.el.classList.add('saindo');
        antigo.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-in' }).finished.then(sair, sair);
        antigo.el.style.opacity = '0';
      }
      fundoAtual = novo ? { el: novo, chave } : null;
    }
    if (!fundoAtual) return;
    const item = fundoAtual.el;
    item.style.setProperty('--opac', String(limitar(fundo.opacidade, 0, 100, 100) / 100));
    if (tipo === 'cor') item.style.background = fundo.cor;
    if (tipo === 'gradiente') aplicarGradiente(item, fundo.gradiente || {}, 135);
    item.querySelectorAll('.palco__midia').forEach((midia) => {
      midia.style.objectFit = ['cover', 'contain', 'fill'].includes(fundo.ajuste) ? fundo.ajuste : 'cover';
      midia.style.objectPosition = `${limitar(fundo.posX, 0, 100, 50)}% ${limitar(fundo.posY, 0, 100, 50)}%`;
      midia.style.transform = `scale(${limitar(fundo.zoom, 50, 400, 100) / 100})`;
    });
    const sob = item.querySelector('.palco__sobreposicao');
    if (sob) sob.style.background = rgba(fundo.corSobreposicao, limitar(fundo.escurecer, 0, 100, 0));
    item._video?.aplicar(reproducao || {});
  }

  // ----------- estado -----------  // ----------- estado -----------
  function avisarConteudo() {
    const c = estado.conteudo;
    const tem = Boolean(c && (estado.visivel || (c.fundo && c.fundo.tipo !== 'transparente')));
    clearTimeout(timerConteudo);
    if (tem === temAvisado) return;
    // Ao esconder, espera a animação de saída terminar
    const atraso = tem ? 0 : limitar(c?.estilo?.animacao?.duracao ?? estadoAnteriorDur, 0, 4000, 600) + 150;
    timerConteudo = setTimeout(() => {
      temAvisado = tem;
      opcoes.aoMudarConteudo?.(tem);
    }, atraso);
  }
  let estadoAnteriorDur = 600;

  // ----------- pré-slide -----------
  let projecaoVista = null;
  let preAte = 0;          // performance.now() em que o pré-slide termina
  let timerPre = null;
  let ultimoNovo = null;
  let exibido = null;      // conteúdo realmente desenhado (pré-slide ou principal)

  /** O pré-slide é um slide completo (texto ou em branco, fundo próprio, aparência própria). */
  function conteudoDoPre(c) {
    return { ...c.pre, slideId: `${c.slideId}#pre` };
  }

  function mostrar(novo) {
    ultimoNovo = novo;
    const c = novo?.conteudo || null;
    if (!c) {
      preAte = 0;
      clearTimeout(timerPre);
    } else if (novo.projecaoId && novo.projecaoId !== projecaoVista) {
      projecaoVista = novo.projecaoId;
      clearTimeout(timerPre);
      preAte = 0;
      if (c.pre) {
        const decorrido = novo.agora && novo.inicio ? Math.max(0, novo.agora - novo.inicio) : 0;
        const resta = limitar(c.pre.duracao, 1, 120, 5) * 1000 - decorrido;
        if (resta > 0) {
          preAte = performance.now() + resta;
          timerPre = setTimeout(() => { preAte = 0; if (ultimoNovo) desenhar(ultimoNovo); }, resta);
        }
      }
    } else if (!c.pre) {
      preAte = 0;
      clearTimeout(timerPre);
    }
    desenhar(novo);
  }

  function desenhar(novo) {
    const anterior = estado;
    estado = {
      conteudo: novo?.conteudo || null,
      visivel: Boolean(novo?.visivel && novo?.conteudo),
      reproducao: novo?.reproducao || anterior.reproducao,
    };
    const principal = estado.conteudo;
    const emPre = principal?.pre && (novo?.forcarPre || preAte > performance.now());
    const c = principal ? (emPre ? conteudoDoPre(principal) : principal) : null;
    const antes = exibido;
    exibido = c;
    aplicarFundo(c ? c.fundo : null, estado.reproducao);

    if (!c) {
      if (camadaTexto) {
        animarSaida(camadaTexto.el, antes?.estilo, true);
        estadoAnteriorDur = antes?.estilo?.animacao?.duracao ?? 600;
        camadaTexto = null;
      }
      avisarConteudo();
      return;
    }
    estadoAnteriorDur = c.estilo?.animacao?.duracao ?? 600;

    const trocouSlide = !camadaTexto || camadaTexto.slideId !== c.slideId;
    if (trocouSlide) {
      const velha = camadaTexto;
      const nova = el('div', 'palco__texto');
      nova.style.opacity = '0';
      camTexto.append(nova);
      montarTexto(nova, c, null);
      camadaTexto = { el: nova, slideId: c.slideId, visivel: false };
      if (velha) animarSaida(velha.el, antes?.estilo, true);
    } else {
      const ids = new Set([...camadaTexto.el.querySelectorAll('.palco__nome')].map((n) => n.dataset.id));
      montarTexto(camadaTexto.el, c, camadaTexto.visivel ? ids : null);
    }
    if (estado.visivel && !camadaTexto.visivel) animarEntrada(camadaTexto.el, c.estilo);
    if (!estado.visivel && camadaTexto.visivel) animarSaida(camadaTexto.el, c.estilo, false);
    if (!estado.visivel && !camadaTexto.visivel) camadaTexto.el.style.opacity = '0';
    camadaTexto.visivel = estado.visivel;
    avisarConteudo();
  }

  // Fontes do sistema às vezes carregam depois: refaz o ajuste
  const refazer = () => { if (camadaTexto && exibido) ajustar(camadaTexto.el, exibido.estilo); };
  document.fonts?.addEventListener?.('loadingdone', refazer);

  return {
    mostrar,
    definirProporcao,
    refazer,
    proporcao: () => largura / ALTURA_BASE,
    tamanhoUsado: () => Number(camadaTexto?.el.dataset.tamanho || 0),
    emPreSlide: () => preAte > performance.now(),
    pausarTudo(p) { palco.querySelectorAll('video').forEach((v) => (p ? v.pause() : v.play().catch(() => {}))); },
    destruir() {
      clearTimeout(timerPre);
      clearTimeout(timerConteudo);
      palco.querySelectorAll('.palco__fundo-item').forEach((x) => x._video?.parar());
      observador.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', refazer);
      palco.remove();
    },
  };
}
