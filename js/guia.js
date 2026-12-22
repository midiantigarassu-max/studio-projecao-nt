// =====================================================================
//  guia.js — GUIA ANIMADO passo a passo (Painel e Studio).
//  Escurece a página, ilumina o botão do passo e uma mão animada mostra
//  onde clicar, digitar ou arrastar. Nada é clicado de verdade: durante o
//  guia a página fica protegida (não projeta nem apaga nada sem querer).
//
//  Um capítulo: { id, pagina, titulo, resumo, passos: [...] }
//  Um passo:    { alvo, titulo, texto, mao, abrir, trilha, demo }
//    alvo   seletor do que iluminar (sem alvo, ou invisível: balão no meio)
//    mao    'clicar' | 'digitar' | 'arrastar'
//    abrir  aba das Configurações do Studio que precisa estar aberta
//    trilha caminho em OUTRO programa (Holyrics): os itens acendem em ordem
//    so     só mostra o passo se o alvo estiver visível
// =====================================================================
(function () {
  'use strict';

  var PAINEL = '/painel.html';
  var STUDIO = '/operacao.html';

  var CAPITULOS = [
    { id: 'painel', pagina: PAINEL, titulo: 'Conhecer o Painel', resumo: 'A primeira tela, em 5 passos', passos: [
      { titulo: 'Este é o Painel', texto: 'Ele abre junto com o programa. Daqui você liga os celulares da recepção e entra no Studio, onde os nomes são projetados.' },
      { alvo: '.pn-qr__moldura', titulo: 'QR Code dos celulares', texto: 'Quem está na recepção aponta a câmera para cá e o formulário de visitantes abre no celular.' },
      { alvo: '.pn-acesso--studio', mao: 'clicar', titulo: 'Entrar no Studio', texto: 'Abre a tela de projeção dos nomes numa aba desta mesma janela.' },
      { alvo: '.pn-acesso--adm', mao: 'clicar', titulo: 'Área do administrador', texto: 'Senhas, cultos, horários e a planilha de visitantes ficam aqui.' },
      { alvo: '.pn-app', titulo: 'Atualizações', texto: 'O programa se atualiza sozinho quando não há nada projetando. Aqui aparece a versão instalada.' },
    ] },
    { id: 'celular', pagina: PAINEL, titulo: 'Recepção pelo celular', resumo: 'Do QR Code ao nome no telão', passos: [
      { alvo: '.pn-qr__moldura', titulo: '1. Abrir no celular', texto: 'Aponte a câmera para o QR Code e toque no link que aparece.' },
      { alvo: '#qr-modo', so: true, mao: 'clicar', titulo: 'Internet ou rede da igreja', texto: 'Pela internet funciona em qualquer lugar. Pela rede da igreja, o celular precisa estar no mesmo Wi-Fi.' },
      { alvo: '#copiar-link', mao: 'clicar', titulo: 'Ou mande o link', texto: 'Copie e envie no WhatsApp da equipe de recepção.' },
      { titulo: '2. Entrar', texto: 'No celular, a pessoa digita o próprio nome e a senha da recepção.', trilha: ['Seu nome', 'Senha da recepção', 'Entrar'] },
      { titulo: '3. Cadastrar e finalizar', texto: 'Cada visitante cadastrado chega ao Studio sozinho. No fim, a recepção toca em Finalizar.', trilha: ['Nome do visitante', 'Cadastrar', 'Finalizar'] },
    ] },
    { id: 'projetar', pagina: STUDIO, titulo: 'Projetar os visitantes', resumo: 'O que se faz em todo culto', passos: [
      { alvo: '#auto-recepcao', mao: 'clicar', titulo: 'Nomes que chegam sozinhos', texto: 'Com esta chave ligada, cada visitante cadastrado no celular entra neste slide.' },
      { alvo: '#novo-nome', mao: 'digitar', titulo: 'Ou digite aqui', texto: 'Escreva o nome e aperte Enter. Dá para colar vários de uma vez, um por linha.' },
      { alvo: '[data-painel="slides"]', titulo: 'Seus slides', texto: 'Clique num slide para editar. Dois cliques já projetam.' },
      { alvo: '#monitor-previa', titulo: 'Confira na prévia', texto: 'A prévia mostra como vai ficar. O público ainda não vê nada.' },
      { alvo: '#ctrl-projetar', mao: 'clicar', titulo: 'PROJETAR', texto: 'Agora sim os nomes aparecem no telão. O mesmo botão vira SAIR DA PROJEÇÃO, para tirar.' },
      { alvo: '#monitor-vivo', so: true, titulo: 'Ao vivo', texto: 'Aqui você vê o que o público está vendo neste momento.' },
      { alvo: '#ctrl-ocultar', mao: 'clicar', titulo: 'Ocultar texto', texto: 'Esconde só os nomes e deixa o fundo. Clique de novo para voltar.' },
    ] },
    { id: 'projetor', pagina: STUDIO, titulo: 'Escolher o projetor', resumo: 'Para os nomes saírem na tela certa', passos: [
      { titulo: 'Antes de tudo', texto: 'Com o projetor ligado, use as teclas Windows + P e escolha Estender.', trilha: ['Windows + P', 'Estender'] },
      { alvo: '#btn-config', mao: 'clicar', titulo: 'Configurações', texto: 'O monitor da projeção se escolhe aqui.' },
      { abrir: 'tela', alvo: '#mapa-telas', mao: 'clicar', titulo: 'Clique no projetor', texto: 'Cada retângulo é uma tela ligada no computador. Escolha a do projetor.' },
      { abrir: 'tela', alvo: '#tela-identificar', mao: 'clicar', titulo: 'Ficou em dúvida?', texto: 'Identificar mostra um número grande em cada tela, para você saber qual é qual.' },
      { abrir: 'tela', alvo: '#tela-abrir', mao: 'clicar', titulo: 'Abrir a tela', texto: 'Abre a projeção no monitor escolhido. Se algo ficar preso, este botão também reabre.' },
    ] },
    { id: 'fundo', pagina: STUDIO, titulo: 'Fundo e vídeos', resumo: 'Colocar um vídeo atrás dos nomes', passos: [
      { alvo: '#fundo-tipo', mao: 'clicar', titulo: 'Tipo de fundo', texto: 'Transparente deixa os nomes por cima do que já está no telão. Ou escolha cor, gradiente, vídeo ou imagem.' },
      { alvo: '.op-importar', mao: 'clicar', titulo: 'Importar', texto: 'Traga vídeos e imagens do computador. Também dá para arrastar os arquivos até aqui.' },
      { alvo: '#escopo-fundo', mao: 'clicar', titulo: 'Para todos ou só um', texto: 'O fundo pode valer para todos os slides ou só para o que está selecionado.' },
      { alvo: '#vista-nomes', mao: 'clicar', titulo: 'Letra, cor e posição', texto: 'Neste menu, troque de Nomes para a aparência e mude fonte, tamanho, cor e animação.' },
    ] },
    { id: 'holyrics', pagina: STUDIO, titulo: 'Sincronizar com o Holyrics', resumo: 'Ligar os dois programas e criar o botão', passos: [
      { titulo: 'O que isso faz', texto: 'Ao projetar os nomes, a letra do Holyrics sai de baixo sozinha e volta depois. E um botão no Holyrics passa a projetar os nomes.' },
      { titulo: '1. No Holyrics, abra o API Server', texto: 'Ligue o acesso local. Anote o número da porta que aparece ali.', trilha: ['Arquivo', 'Configurações', 'API Server'] },
      { titulo: '2. Crie um token', texto: 'O token é a senha que deixa o Studio falar com o Holyrics. Marque estas permissões e copie o token.',
        trilha: ['Gerenciar permissões', 'Novo token', 'Copiar'], lista: ['GetCurrentPresentation', 'GetF8 e SetF8', 'GetF9 e SetF9'] },
      { abrir: 'link', alvo: '#holy-form', mao: 'digitar', titulo: '3. Cole aqui no Studio', texto: 'Cole o token, confira a porta e clique em Ligar. O aviso acima fica verde quando der certo.' },
      { abrir: 'link', alvo: '#holy-opcoes', mao: 'clicar', titulo: '4. Escolha o que acontece', texto: 'Depois de ligar, aparecem as opções: diga como o Holyrics fica enquanto os nomes estão no telão, e se eles saem quando entrar outra música.' },
      { abrir: 'link', alvo: '#lista-comandos-url .op-link__linha', mao: 'clicar', titulo: '5. O botão no Holyrics', texto: 'Copie o endereço Projetar / sair. O mesmo botão coloca e tira os nomes.' },
      { titulo: '6. Crie o item no Holyrics', texto: 'Dê o nome Visitantes, crie um receptor do tipo URL e cole o endereço. Depois coloque o item nos favoritos ou na lista do culto.',
        trilha: ['Ferramentas', 'Diversos', 'API', 'Adicionar', 'Receptor URL'] },
    ] },
  ];

  var RELOGIO_MS = 6500;   // "passar sozinho": tempo de cada passo
  var reduzido = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MAO = '<svg viewBox="0 0 48 56" aria-hidden="true"><path d="M17 4a4.5 4.5 0 0 1 9 0v19l1-.6a4.2 4.2 0 0 1 6 1.6 4.2 4.2 0 0 1 6 1.8 4 4 0 0 1 6 3.6V39c0 9-6.4 15-15.5 15C21 54 17.5 51 14 45L5.6 31.5a4.3 4.3 0 0 1 7-4.9L17 31Z" fill="#fff" stroke="#0b1a3f" stroke-width="2.6" stroke-linejoin="round"/></svg>';

  var camada = null;   // elementos na tela (null = guia fechado)
  var cap = null;
  var n = 0;
  var sozinho = false;
  var relogio = null;
  var quadro = 0;
  var focoAntes = null;
  var abriuConfig = false;

  function el(tag, attrs, filhos) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'onclick') e.addEventListener('click', attrs[k]);
      else if (k === 'html') e.innerHTML = attrs[k];   // só textos fixos deste arquivo
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (filhos || []).forEach(function (f) { if (f) e.append(f); });
    return e;
  }
  function feitos() { try { return JSON.parse(localStorage.getItem('guia-feitos') || '[]'); } catch (e) { return []; } }
  function marcarFeito(id) {
    var f = feitos();
    if (f.indexOf(id) < 0) f.push(id);
    try { localStorage.setItem('guia-feitos', JSON.stringify(f)); localStorage.setItem('guia-visto', '1'); } catch (e) { /* sem memória */ }
  }
  function abas() { try { return window.top !== window && window.top.abasApp && window.top.abasApp.guia ? window.top.abasApp : null; } catch (e) { return null; } }
  function visivel(alvo) {
    var r = alvo && alvo.getBoundingClientRect();
    return Boolean(r && r.width > 2 && r.height > 2);
  }

  // ----------------------------- Menu dos capítulos -----------------------------
  function menu() {
    fechar();
    abrirCamada('ga--menu');
    var prontos = feitos();
    var caixa = el('div', { class: 'ga-menu', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ga-menu-t' }, [
      el('div', { class: 'ga-menu__cab' }, [
        el('div', {}, [el('h2', { id: 'ga-menu-t' }, ['Guia passo a passo']), el('p', {}, ['Escolha o que você quer aprender. Nada é projetado durante o guia.'])]),
        el('button', { type: 'button', class: 'ga-x', 'aria-label': 'Fechar o guia', onclick: fechar }, ['×']),
      ]),
      el('ul', { class: 'ga-lista' }, CAPITULOS.map(function (c) {
        var feito = prontos.indexOf(c.id) >= 0;
        return el('li', {}, [el('button', { type: 'button', class: 'ga-cap' + (feito ? ' ga-cap--feito' : ''), onclick: function () { iniciar(c.id); } }, [
          el('span', { class: 'ga-cap__t' }, [el('b', {}, [c.titulo]), el('small', {}, [c.resumo])]),
          el('span', { class: 'ga-cap__s' }, [feito ? '✓ Visto' : c.passos.length + ' passos']),
        ])]);
      })),
    ]);
    camada.raiz.append(caixa);
    caixa.querySelector('.ga-cap').focus();
  }

  // ----------------------------- Passos -----------------------------
  function iniciar(id) {
    var c = CAPITULOS.filter(function (x) { return x.id === id; })[0];
    if (!c) return menu();
    if (location.pathname !== c.pagina) {
      fechar();
      var a = abas();
      if (a) a.guia(c.pagina, id);
      else location.href = c.pagina + '?guia=' + encodeURIComponent(id);
      return undefined;
    }
    fechar();
    // Passos de algo que não está nesta tela (ex.: "Ao vivo" no visual simplificado) nem entram na conta
    cap = { id: c.id, titulo: c.titulo, passos: c.passos.filter(function (p) { return !p.so || visivel(alvoDe(p)); }) };
    n = 0;
    sozinho = false;
    abrirCamada('ga--passo');
    camada.luz = el('div', { class: 'ga-luz' });
    camada.mao = el('div', { class: 'ga-mao', html: MAO + '<i></i>', hidden: true });
    camada.balao = el('div', { class: 'ga-balao', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ga-t', 'aria-describedby': 'ga-d' });
    camada.raiz.append(camada.luz, camada.mao, camada.balao);
    mostrar(0);
    return undefined;
  }

  function abrirAba(nome) {
    var modal = document.getElementById('modal-config');
    if (!modal) return;
    if (!nome) { if (abriuConfig) { var x = document.getElementById('config-fechar'); if (x) x.click(); abriuConfig = false; } return; }
    var b = document.querySelector('[data-config="' + nome + '"]');
    if (modal.hidden || (b && b.getAttribute('aria-selected') !== 'true')) { abriuConfig = true; if (b) b.click(); }
  }

  function alvoDe(p) { return p.alvo ? document.querySelector(p.alvo) : null; }

  function mostrar(i) {
    if (!cap) return;
    if (i < 0) return;
    if (i >= cap.passos.length) { terminar(); return; }
    var p = cap.passos[i];
    abrirAba(p.abrir);
    n = i;
    var alvo = alvoDe(p);
    if (alvo && visivel(alvo)) alvo.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduzido ? 'auto' : 'smooth' });
    desenharBalao(p);
    acompanhar();
    marcarRelogio();
  }

  function desenharBalao(p) {
    var b = camada.balao;
    var ultimo = n === cap.passos.length - 1;
    var pontos = el('span', { class: 'ga-pontos', 'aria-hidden': 'true' }, cap.passos.map(function (_, i) { return el('i', { class: i === n ? 'on' : i < n ? 'foi' : null }); }));
    var filhos = [
      el('div', { class: 'ga-balao__cab' }, [el('small', {}, [cap.titulo + ' · ' + (n + 1) + ' de ' + cap.passos.length]),
        el('button', { type: 'button', class: 'ga-x', 'aria-label': 'Sair do guia', title: 'Sair (Esc)', onclick: fechar }, ['×'])]),
      el('h2', { id: 'ga-t' }, [p.titulo]),
      el('p', { id: 'ga-d' }, [p.texto]),
      p.trilha ? el('ol', { class: 'ga-trilha', style: '--n:' + p.trilha.length }, p.trilha.map(function (t, i) { return el('li', { style: '--i:' + i }, [t]); })) : null,
      p.lista ? el('ul', { class: 'ga-permissoes' }, p.lista.map(function (t) { return el('li', {}, [t]); })) : null,
      el('div', { class: 'ga-acoes' }, [
        el('button', { type: 'button', class: 'ga-auto', 'aria-pressed': sozinho ? 'true' : 'false', title: 'Os passos avançam sem clicar',
          onclick: function () { sozinho = !sozinho; desenharBalao(cap.passos[n]); posicionar(); marcarRelogio(); } }, [sozinho ? 'Pausar' : 'Passar sozinho']),
        pontos,
        el('button', { type: 'button', class: 'ga-b', disabled: n === 0, onclick: function () { mostrar(n - 1); } }, ['Voltar']),
        el('button', { type: 'button', class: 'ga-b ga-b--ok', onclick: function () { mostrar(n + 1); } }, [ultimo ? 'Concluir' : 'Próximo']),
      ]),
      sozinho ? el('div', { class: 'ga-tempo', style: '--t:' + RELOGIO_MS + 'ms' }, [el('i')]) : null,
    ];
    b.replaceChildren.apply(b, filhos.filter(Boolean));
    b.classList.remove('ga-entra');
    void b.offsetWidth;
    b.classList.add('ga-entra');
    b.querySelector('.ga-b--ok').focus({ preventScroll: true });
  }

  function marcarRelogio() {
    clearTimeout(relogio);
    if (sozinho) relogio = setTimeout(function () { mostrar(n + 1); }, RELOGIO_MS);
  }

  /** Segue o alvo por um tempo (a página ainda está rolando ou abrindo a janela de Configurações). */
  function acompanhar() {
    cancelAnimationFrame(quadro);
    var fim = performance.now() + 900;
    (function passo() {
      if (!camada || !cap) return;
      posicionar();
      if (performance.now() < fim) quadro = requestAnimationFrame(passo);
    })();
  }

  function posicionar() {
    if (!camada || !cap) return;
    var p = cap.passos[n];
    var alvo = alvoDe(p);
    // O Studio tem zoom de página: descobre quanto vale 1px desta camada na tela
    var k = camada.regua.getBoundingClientRect().width / 100 || 1;
    var W = window.innerWidth / k;
    var H = window.innerHeight / k;
    var b = camada.balao;
    var bw = b.offsetWidth;
    var bh = b.offsetHeight;
    var tem = visivel(alvo);
    camada.raiz.classList.toggle('ga--centro', !tem);
    if (!tem) {
      camada.luz.style.cssText = 'left:' + W / 2 + 'px;top:' + H / 2 + 'px;width:0;height:0';
      camada.mao.hidden = true;
      b.style.left = Math.max(12, (W - bw) / 2) + 'px';
      b.style.top = Math.max(12, (H - bh) / 2) + 'px';
      return;
    }
    var r = alvo.getBoundingClientRect();
    var f = 8;
    var x = Math.max(4, r.left / k - f);
    var y = Math.max(4, r.top / k - f);
    var w = Math.min(W - 4, r.right / k + f) - x;
    var h = Math.min(H - 4, r.bottom / k + f) - y;
    camada.luz.style.cssText = 'left:' + x + 'px;top:' + y + 'px;width:' + Math.max(0, w) + 'px;height:' + Math.max(0, h) + 'px';
    // Balão: embaixo, em cima, à direita, à esquerda; se não couber em nenhum, no canto de baixo
    var e = 22;
    var bx = Math.min(Math.max(12, x + w / 2 - bw / 2), W - bw - 12);
    var by;
    if (y + h + e + bh < H - 8) by = y + h + e;
    else if (y - e - bh > 8) by = y - e - bh;
    else {
      by = Math.min(Math.max(12, y + h / 2 - bh / 2), H - bh - 12);
      if (x + w + e + bw < W - 8) bx = x + w + e;
      else if (x - e - bw > 8) bx = x - e - bw;
      else { bx = W - bw - 16; by = H - bh - 16; }
    }
    b.style.left = bx + 'px';
    b.style.top = by + 'px';
    camada.mao.hidden = !p.mao;
    if (p.mao) {
      camada.mao.dataset.gesto = p.mao;
      camada.mao.style.left = (p.mao === 'digitar' ? x + Math.min(w * .3, 120) : x + w / 2) + 'px';
      camada.mao.style.top = (y + Math.min(h / 2, h - 10)) + 'px';
    }
  }

  function terminar() {
    var id = cap.id;
    marcarFeito(id);
    menu();
  }

  // ----------------------------- Abrir, fechar e teclas -----------------------------
  function abrirCamada(classe) {
    focoAntes = document.activeElement;
    var raiz = el('div', { class: 'ga ' + classe });
    var regua = el('div', { class: 'ga-regua' });
    raiz.append(regua);
    document.documentElement.append(raiz);   // fora do <body>: não herda o layout da página
    camada = { raiz: raiz, regua: regua };
    window.addEventListener('keydown', teclas, true);
    window.addEventListener('resize', posicionar);
    window.addEventListener('scroll', posicionar, true);
  }

  function fechar() {
    clearTimeout(relogio);
    cancelAnimationFrame(quadro);
    if (!camada) return;
    camada.raiz.remove();
    camada = null;
    cap = null;
    abrirAba(null);
    window.removeEventListener('keydown', teclas, true);
    window.removeEventListener('resize', posicionar);
    window.removeEventListener('scroll', posicionar, true);
    if (focoAntes && focoAntes.isConnected && focoAntes.focus) focoAntes.focus({ preventScroll: true });
  }

  function teclas(ev) {
    if (!camada) return;
    // Com Ctrl passam as teclas das abas (Ctrl+Tab, Ctrl+1…); o resto não chega à página (F5 projetaria)
    if (ev.ctrlKey && (ev.key === 'Tab' || /^[1-4]$/.test(ev.key))) return;
    ev.stopImmediatePropagation();
    if (ev.key === 'Escape') { ev.preventDefault(); fechar(); return; }
    if (cap && ev.key === 'ArrowRight') { ev.preventDefault(); mostrar(n + 1); return; }
    if (cap && ev.key === 'ArrowLeft') { ev.preventDefault(); mostrar(n - 1); return; }
    if (ev.key === 'Tab') {
      var itens = [].slice.call(camada.raiz.querySelectorAll('button:not([disabled])'));
      var i = itens.indexOf(document.activeElement);
      ev.preventDefault();
      itens[(i + (ev.shiftKey ? -1 : 1) + itens.length) % itens.length].focus();
      return;
    }
    if (ev.key !== 'Enter' && ev.key !== ' ') ev.preventDefault();
  }

  document.addEventListener('click', function (ev) {
    if (ev.target.closest && ev.target.closest('[data-guia-menu]')) menu();
  });

  window.guiaNT = { menu: menu, iniciar: iniciar, fechar: fechar };

  // Fora do app (navegador): a outra página abre com ?guia=capitulo
  var pedido = new URLSearchParams(location.search).get('guia');
  if (pedido) {
    var u = new URL(location.href);
    u.searchParams.delete('guia');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
    window.addEventListener('load', function () { setTimeout(function () { if (pedido === 'menu') menu(); else iniciar(pedido); }, 900); });
  }
})();
