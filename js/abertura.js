// =====================================================================
//  abertura.js — animação de abertura do programa.
//   1) logo da igreja, suave;
//   2) logo do Studio: o "X" abre e os símbolos surgem em volta, um atrás do
//      outro, com movimento de MOLA (passa um pouco, volta e assenta).
//  É usada em dois lugares, com a mesma aparência:
//   • na janela, enquanto o sistema liga (nucleo/janela.py monta a página);
//   • por cima das abas (app.html), para o Painel carregar POR BAIXO.
//  Clique ou qualquer tecla pula. Com "efeitos de animação" desligados no
//  Windows, só aparece e some.
//  Script comum (sem módulo) de propósito: também roda sem o servidor.
// =====================================================================
(function () {
  'use strict';

  // Lugar de cada símbolo dentro da logo (em % do quadro), na ordem em que surgem
  var SIMBOLOS = [
    { nome: 'x', l: 0, t: 0, w: 100, h: 100 },   // desenhado aqui: dois traços iguais, inteiros
    { nome: 'filmadora', l: 33.75, t: 6.20, w: 32.50, h: 23.85 },   // no meio, com folga igual dos dois traços
    { nome: 'lampada', l: 67.30, t: 33.89, w: 30.94, h: 34.53 },
    { nome: 'foto', l: 35.57, t: 69.78, w: 29.19, h: 24.48 },
    { nome: 'monitor', l: 5.42, t: 38.92, w: 29.27, h: 27.67 },
  ];
  var IGREJA_MS = 2100;                    // aparece, fica e some
  var MOLA = 1100;                         // duração do movimento de cada símbolo
  var ENTRADAS = [0, 300, 460, 620, 780];  // o X e, no mesmo ritmo, os quatro símbolos no sentido do relógio
  var NOME_EM = 980;
  var ESTUDIO_MS = 3000;

  /** Quadros de uma mola de verdade (oscilação amortecida): sai de `de` e assenta em 1, sem trancos.
   *  amortecer: 1 = não passa do tamanho; quanto menor, mais balança. */
  function mola(nome, de, amortecer) {
    var w = Math.PI / (.3 * Math.sqrt(1 - amortecer * amortecer));   // chega ao ponto mais alto em 30% do tempo
    var wd = w * Math.sqrt(1 - amortecer * amortecer);
    var q = '';
    for (var i = 0; i <= 40; i += 1) {
      var t = i / 40;
      var x = i === 40 ? 1 : 1 - Math.exp(-amortecer * w * t) * (Math.cos(wd * t) + amortecer * w / wd * Math.sin(wd * t));
      q += (t * 100) + '%{opacity:' + Math.min(1, t / .16).toFixed(3) + ';transform:scale(' + (de + (1 - de) * x).toFixed(4) + ')}';
    }
    return '@keyframes ' + nome + '{' + q + '}';
  }

  var CSS = [
    '.ab{position:fixed;inset:0;z-index:99999;display:grid;place-items:center;overflow:hidden;cursor:default;user-select:none;',
    ' background:radial-gradient(70vmax 46vmax at 50% 42%,#12307a 0,#0a1a40 34%,#05070f 72%);color:#e8eefc;',
    ' font-family:"Segoe UI",system-ui,sans-serif}',
    '.ab>*{grid-area:1/1}',
    '.ab--sai{animation:ab-some .42s ease forwards;pointer-events:none}',
    '.ab-igreja{width:min(46vw,430px);height:auto;opacity:0;animation:ab-igreja ' + IGREJA_MS + 'ms ease-in-out both}',
    '.ab-estudio{display:grid;justify-items:center;gap:26px}',
    '.ab-logo{position:relative;width:min(52vh,46vw,440px);aspect-ratio:1}',
    '.ab-s{position:absolute;display:block}',
    '.ab-s{animation:ab-mola ' + MOLA + 'ms linear both}.ab-x{animation-name:ab-mola-x}',
    '.ab-nome{margin:0;font-size:clamp(20px,3.4vh,30px);font-weight:700;letter-spacing:.01em;animation:ab-sobe .8s cubic-bezier(.2,.7,.2,1) both}',
    '.ab-msg{position:absolute;left:0;right:0;bottom:7vh;margin:0;text-align:center;font-size:14px;color:#9fb2da;opacity:0;transition:opacity .4s}',
    '.ab-msg[data-ver="1"]{opacity:1}',
    '@keyframes ab-some{to{opacity:0}}',
    '@keyframes ab-igreja{0%{opacity:0;transform:scale(.97)}34%{opacity:1}72%{opacity:1}100%{opacity:0;transform:scale(1.01)}}',
    mola('ab-mola', .3, .48),
    mola('ab-mola-x', .62, .62),
    '@keyframes ab-sobe{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
    '@media (prefers-reduced-motion:reduce){',
    ' .ab-s,.ab-nome{animation:ab-aparece .5s ease both!important;animation-delay:0s!important}',
    ' .ab-igreja{animation-name:ab-igreja-calma}@keyframes ab-aparece{from{opacity:0}}',
    ' @keyframes ab-igreja-calma{0%,100%{opacity:0}34%,72%{opacity:1}}}',
  ].join('\n');

  var TRACOS = '<svg viewBox="0 0 100 100" width="100%" height="100%" style="display:block" aria-hidden="true">'
    + '<path d="M15 14.5 85 86.5M85 14.5 15 86.5" fill="none" stroke="#fff" stroke-width="3.9" stroke-linecap="round"/></svg>';

  function el(classe, estilo, tag) {
    var e = document.createElement(tag || 'div');
    e.className = classe;
    Object.keys(estilo || {}).forEach(function (k) {
      if (k.indexOf('--') === 0) e.style.setProperty(k, estilo[k]); else e.style[k] = estilo[k];
    });
    return e;
  }

  /**
   * criar({ imagens, comecar: 'igreja' | 'estudio', aoFim })
   *   imagens: { igreja, filmadora, monitor, foto, lampada } → endereço de cada figura
   */
  function criar(op) {
    var img = op.imagens;
    var reduzido = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.getElementById('ab-css')) {
      var s = document.createElement('style'); s.id = 'ab-css'; s.textContent = CSS; document.head.append(s);
    }
    var raiz = el('ab');
    raiz.setAttribute('role', 'status');
    raiz.setAttribute('aria-label', 'Studio de Projeção NT, abrindo');
    var msg = el('ab-msg', {}, 'p'); msg.id = 'm'; msg.textContent = 'Abrindo…';
    raiz.append(msg);
    document.body.append(raiz);

    var fase = '';           // 'igreja' → 'vao' (tela limpa) → 'estudio' → 'fim'
    var sistemaPronto = false;
    var timers = [];
    function depois(ms, fn) { timers.push(setTimeout(fn, ms)); }
    function parar() { timers.forEach(clearTimeout); timers = []; }
    function limpar() { [].slice.call(raiz.children).forEach(function (f) { if (f !== msg) f.remove(); }); }

    function igreja() {
      fase = 'igreja';
      var i = el('ab-igreja', {}, 'img'); i.src = img.igreja; i.alt = '';
      raiz.prepend(i);
      depois(IGREJA_MS, function () {
        limpar();
        fase = 'vao';
        // Sistema já ligado? A segunda parte toca em app.html, com o Painel carregando por baixo.
        if (!sistemaPronto) estudio();
      });
    }

    function estudio() {
      parar();
      limpar();
      fase = 'estudio';
      var bloco = el('ab-estudio');
      var logo = el('ab-logo');
      SIMBOLOS.forEach(function (p, i) {
        var f = el('ab-s ab-' + p.nome, { left: p.l + '%', top: p.t + '%', width: p.w + '%', height: p.h + '%', animationDelay: ENTRADAS[i] + 'ms' },
          p.nome === 'x' ? 'div' : 'img');
        if (p.nome === 'x') f.innerHTML = TRACOS;
        else { f.src = img[p.nome]; f.alt = ''; }
        logo.append(f);
      });
      var nome = el('ab-nome', { animationDelay: NOME_EM + 'ms' }, 'p');
      nome.textContent = 'Studio de Projeção NT';
      bloco.append(logo, nome);
      raiz.prepend(bloco);
      depois(reduzido ? 1100 : ESTUDIO_MS, fim);
    }

    function fim() {
      if (fase === 'fim') return;
      parar();
      fase = 'fim';
      if (op.aoFim) op.aoFim();
      else depois(1500, function () { msg.dataset.ver = '1'; });  // ainda ligando: mostra "Abrindo…"
    }

    function fechar() {
      raiz.classList.add('ab--sai');
      window.removeEventListener('keydown', pular, true);
      setTimeout(function () { raiz.remove(); }, 430);
    }

    function pular(ev) {
      if (ev && ev.type === 'keydown') { ev.preventDefault(); ev.stopPropagation(); }
      if (fase === 'igreja' && !op.aoFim) { limpar(); if (sistemaPronto) { parar(); fase = 'vao'; } else estudio(); return; }
      fim();
    }
    raiz.addEventListener('pointerdown', pular);
    window.addEventListener('keydown', pular, true);

    if (op.comecar === 'estudio') estudio(); else igreja();
    return {
      fechar: fechar,
      /** O sistema ligou: já dá para trocar de página? '' (espera), 'estudio' (falta a 2ª parte) ou 'fim'. */
      pronto: function () {
        sistemaPronto = true;
        return fase === 'vao' ? 'estudio' : fase === 'fim' ? 'fim' : '';
      },
      avisar: function (texto) { fim(); msg.textContent = texto; msg.dataset.ver = '1'; },
    };
  }

  window.Abertura = { criar: criar };
})();
