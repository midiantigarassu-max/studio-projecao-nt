// =====================================================================
//  chat.js — chat de texto entre o Studio (computador) e a recepção
//  (celulares). O mesmo botão nos dois lados, com o número de mensagens
//  novas no balão. As mensagens ficam 7 dias; só o administrador apaga.
// =====================================================================

const ICONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.9 8.9 0 0 1-3.8-.8L3 21l1.9-4.9A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/></svg>';
const ENVIAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>';
const FECHAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

function guardar(chave, valor) { try { localStorage.setItem(chave, valor); } catch { /* sem armazenamento */ } }
function lerGuardado(chave) { try { return localStorage.getItem(chave); } catch { return null; } }

function hora(iso) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function dia(iso) {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(Date.now() - 864e5);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
}

/**
 * opcoes: {
 *   origem: 'studio' | 'recepcao',
 *   aparelho(): id deste aparelho,  autor(): nome mostrado,
 *   ler(depois): Promise<{ mensagens }>,  enviar({ texto, origem, aparelho, autor }): Promise<mensagem>,
 *   assinar(fn): chama fn quando chega mensagem nova (tempo real),
 * }
 */
export function criarChat(opcoes) {
  if (document.getElementById('chat-botao')) return null;
  const chaveLido = `chat-lido-${opcoes.origem}`;
  let mensagens = [];
  let ultimoId = 0;
  let lido = Number(lerGuardado(chaveLido)) || 0;
  let aberto = false;
  let carregando = null;
  let enviando = false;

  const botao = document.createElement('button');
  botao.type = 'button';
  botao.id = 'chat-botao';
  botao.className = 'chat-botao';
  botao.title = opcoes.origem === 'studio' ? 'Chat com a recepção' : 'Chat com o Studio de Projeção';
  botao.setAttribute('aria-label', botao.title);
  botao.innerHTML = `${ICONE}<span class="chat-botao__num" hidden></span>`;

  const painel = document.createElement('section');
  painel.className = 'chat-painel';
  painel.hidden = true;
  painel.setAttribute('role', 'dialog');
  painel.setAttribute('aria-label', 'Chat');
  painel.innerHTML = `
    <header class="chat-painel__cab">
      <span class="chat-painel__ico">${ICONE}</span>
      <div><b>Chat Studio ↔ Recepção</b><small>Só texto · as mensagens ficam 7 dias</small></div>
      <button type="button" class="chat-painel__fechar" title="Fechar">${FECHAR}</button>
    </header>
    <div class="chat-painel__lista" aria-live="polite"></div>
    <form class="chat-painel__form" autocomplete="off">
      <textarea rows="1" maxlength="1000" placeholder="Escreva uma mensagem" aria-label="Mensagem"></textarea>
      <button type="submit" title="Enviar">${ENVIAR}</button>
    </form>`;
  document.body.append(botao, painel);

  const lista = painel.querySelector('.chat-painel__lista');
  const campo = painel.querySelector('textarea');
  const num = botao.querySelector('.chat-botao__num');

  function minha(m) { return m.aparelho === opcoes.aparelho(); }

  function atualizarBalao() {
    const novas = mensagens.filter((m) => m.id > lido && !minha(m)).length;
    num.hidden = novas === 0;
    num.textContent = novas > 99 ? '99+' : String(novas);
    botao.classList.toggle('tem-novas', novas > 0);
    botao.title = novas ? `${novas} mensagem(ns) nova(s) no chat` : (opcoes.origem === 'studio' ? 'Chat com a recepção' : 'Chat com o Studio de Projeção');
  }

  function marcarLidas() {
    if (!mensagens.length) return;
    lido = Math.max(lido, mensagens[mensagens.length - 1].id);
    guardar(chaveLido, String(lido));
    atualizarBalao();
  }

  function renderizar() {
    const pertoDoFim = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
    const frag = document.createDocumentFragment();
    let ultimoDia = '';
    if (!mensagens.length) {
      const v = document.createElement('p');
      v.className = 'chat-vazio';
      v.textContent = 'Nenhuma mensagem ainda. Escreva para a ' + (opcoes.origem === 'studio' ? 'recepção.' : 'equipe do Studio.');
      frag.append(v);
    }
    for (const m of mensagens) {
      const d = dia(m.criado_em);
      if (d !== ultimoDia) {
        ultimoDia = d;
        const sep = document.createElement('p');
        sep.className = 'chat-dia';
        sep.textContent = d;
        frag.append(sep);
      }
      const b = document.createElement('div');
      b.className = `chat-msg ${minha(m) ? 'chat-msg--minha' : ''} chat-msg--${m.origem}`;
      const autor = document.createElement('span');
      autor.className = 'chat-msg__autor';
      autor.textContent = `${m.autor}${m.origem === 'studio' ? ' · Studio' : ' · Recepção'}`;
      const texto = document.createElement('span');
      texto.className = 'chat-msg__texto';
      texto.textContent = m.texto; // só texto: nada de HTML
      const h = document.createElement('time');
      h.className = 'chat-msg__hora';
      h.textContent = hora(m.criado_em);
      b.append(autor, texto, h);
      frag.append(b);
    }
    lista.replaceChildren(frag);
    if (pertoDoFim || aberto) lista.scrollTop = lista.scrollHeight;
  }

  async function carregar() {
    if (carregando) return carregando;
    carregando = (async () => {
      try {
        const r = await opcoes.ler(ultimoId);
        const novas = (r.mensagens || []).filter((m) => m.id > ultimoId);
        if (ultimoId === 0) mensagens = r.mensagens || [];
        else mensagens = mensagens.concat(novas);
        // Mensagens apagadas pelo administrador ou com mais de 7 dias saem da lista
        const limite = Date.now() - 7 * 864e5;
        mensagens = mensagens.filter((m) => new Date(m.criado_em).getTime() >= limite).slice(-500);
        if (mensagens.length) ultimoId = mensagens[mensagens.length - 1].id;
        const chegou = ultimoId && novas.some((m) => !minha(m));
        if (chegou && !aberto && !document.hidden) navigator.vibrate?.(60);
        renderizar();
        if (aberto && !document.hidden) marcarLidas(); else atualizarBalao();
      } catch { /* sem conexão: tenta de novo no próximo aviso */ }
      finally { carregando = null; }
    })();
    return carregando;
  }

  /** Recarrega tudo (ex.: o administrador apagou mensagens). */
  async function recarregarTudo() {
    ultimoId = 0;
    await carregar();
  }

  // Celular: com o chat aberto, a página de trás não rola (só a conversa)
  let rolagemSalva = null;
  const telaPequena = () => window.matchMedia('(max-width: 700px)').matches;
  function travarFundo(sim) {
    const b = document.body;
    if (sim && telaPequena() && rolagemSalva === null) {
      rolagemSalva = window.scrollY;
      Object.assign(b.style, { position: 'fixed', top: `-${rolagemSalva}px`, left: '0', right: '0', width: '100%' });
      document.documentElement.classList.add('chat-aberto');
    } else if (!sim && rolagemSalva !== null) {
      Object.assign(b.style, { position: '', top: '', left: '', right: '', width: '' });
      document.documentElement.classList.remove('chat-aberto');
      window.scrollTo(0, rolagemSalva);
      rolagemSalva = null;
    }
  }

  // O tamanho acompanha a tela de verdade (inclusive com o teclado do celular aberto)
  function medirTela() {
    const vv = window.visualViewport;
    const alto = vv ? vv.height : window.innerHeight;
    const teclado = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    document.documentElement.style.setProperty('--chat-vh', `${Math.round(alto)}px`);
    document.documentElement.style.setProperty('--chat-teclado', `${Math.round(teclado)}px`);
  }
  medirTela();
  window.visualViewport?.addEventListener('resize', medirTela);
  window.visualViewport?.addEventListener('scroll', medirTela);
  window.addEventListener('resize', medirTela);

  function abrir(sim = !aberto) {
    aberto = sim;
    painel.hidden = !sim;
    botao.classList.toggle('aberto', sim);
    travarFundo(sim);
    medirTela();
    if (sim) {
      renderizar();
      lista.scrollTop = lista.scrollHeight;
      marcarLidas();
      setTimeout(() => campo.focus(), 50);
    }
  }

  async function enviar() {
    const texto = campo.value.trim();
    if (!texto || enviando) return;
    enviando = true;
    try {
      const m = await opcoes.enviar({ texto, origem: opcoes.origem, aparelho: opcoes.aparelho(), autor: opcoes.autor() });
      campo.value = '';
      ajustarAltura();
      if (m && m.id && !mensagens.some((x) => x.id === m.id)) {
        mensagens.push(m);
        ultimoId = Math.max(ultimoId, m.id);
      }
      renderizar();
      lista.scrollTop = lista.scrollHeight;
      marcarLidas();
    } catch (e) {
      const aviso = document.createElement('p');
      aviso.className = 'chat-erro';
      aviso.textContent = e?.message || 'Não foi possível enviar. Verifique a conexão.';
      lista.append(aviso);
      lista.scrollTop = lista.scrollHeight;
    } finally {
      enviando = false;
    }
  }

  function ajustarAltura() {
    campo.style.height = 'auto';
    campo.style.height = `${Math.min(120, campo.scrollHeight)}px`;
  }

  botao.addEventListener('click', () => abrir());
  painel.querySelector('.chat-painel__fechar').addEventListener('click', () => abrir(false));
  painel.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); enviar(); });
  campo.addEventListener('input', ajustarAltura);
  campo.addEventListener('keydown', (e) => {
    // Enter envia; Shift+Enter quebra a linha. Os atalhos do Studio não disparam aqui.
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(); }
    if (e.key === 'Escape') abrir(false);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { carregar(); if (aberto) marcarLidas(); } });

  opcoes.assinar?.((tipo) => { if (tipo === 'apagado') recarregarTudo(); else carregar(); });
  carregar();
  // Sem tempo real (ou se um aviso se perder), confere de tempos em tempos
  const relogio = setInterval(() => { if (!document.hidden) carregar(); }, 20000);
  // De hora em hora, recarrega tudo (pega mensagens apagadas pelo administrador)
  const relogio2 = setInterval(recarregarTudo, 3600000);

  return {
    abrir,
    recarregar: recarregarTudo,
    destruir() { travarFundo(false); clearInterval(relogio); clearInterval(relogio2); botao.remove(); painel.remove(); },
  };
}
