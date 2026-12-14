// =====================================================================
//  settings.js — aba AJUSTES (somente administrador).
//  Senhas, título, prazo de exclusão, idade de criança e dados.
// =====================================================================

import {
  admApagarChat, admApagarTudo, admCriar, admDesconectar, admEntrar, admExportar, admLerConfig, admLogado,
  admSair, admSalvarConfig, admSalvarCultos, admSenhaAdmin, admSenhaRecepcao, atualizarInfo, infoSistema, lerChat,
} from './database.js';
import { DIAS } from './culto.js';
import { confirmar, copiarTexto, mensagemErro, plural, toast } from './utils.js';

const $ = (id) => document.getElementById(id);
let carregado = false;
let cultosAlterados = false; // não sobrescreve o que o administrador está editando

function mostrar(qual) {
  ['adm-so-pc', 'adm-criar', 'adm-criar-bloqueado', 'adm-login', 'adm-area'].forEach((id) => {
    $(id).hidden = id !== qual;
  });
}

/** Decide o que a aba mostra: criar senha, login ou ajustes. */
export async function abrirAjustes() {
  const info = infoSistema();
  if (!info.esteComputador) {
    mostrar('adm-so-pc');
    return;
  }
  if (!info.adminConfigurado) {
    mostrar(info.esteComputador ? 'adm-criar' : 'adm-criar-bloqueado');
    $('end-ajustes-local').textContent = `http://localhost:${location.port || 80}/#ajustes`;
    if (info.esteComputador) $('adm-criar-senha').focus();
    return;
  }
  if (!admLogado()) {
    mostrar('adm-login');
    return;
  }
  mostrar('adm-area');
  await carregar();
}

function tratarErro(err, alvo) {
  if (err?.obsoleto) return;
  if (err?.sessaoAdmExpirada) {
    toast('Sessão de administrador expirada. Entre novamente.', 'erro');
    mostrar('adm-login');
    return;
  }
  if (alvo) $(alvo).textContent = mensagemErro(err);
  else toast(mensagemErro(err), 'erro');
}

async function carregar() {
  try {
    const c = await admLerConfig();
    if (!carregado || !$('form-geral').contains(document.activeElement)) {
      $('cfg-titulo').value = c.titulo;
      $('cfg-dias').value = c.diasExpirar;
      $('cfg-idade').value = c.idadeCrianca;
    }
    $('info-recepcao').textContent = c.senhaRecepcaoDefinida
      ? `Senha definida · ${plural(c.celularesConectados, 'celular conectado', 'celulares conectados')}.`
      : 'A recepção está SEM senha: qualquer pessoa no Wi-Fi pode ver e cadastrar. Defina uma abaixo.';
    $('info-recepcao').classList.toggle('alerta', !c.senhaRecepcaoDefinida);
    $('info-cadastros').textContent = `${plural(c.totalVisitantes, 'visitante cadastrado', 'visitantes cadastrados')} no momento.`;
    $('info-endereco').textContent = c.enderecoRecepcao;
    if (!cultosAlterados) desenharCultos(c.cultos);
    carregado = true;
    carregarChat();
  } catch (err) {
    tratarErro(err);
  }
}

// ----------------------------- Chat (o administrador pode apagar) -----------------------------
async function carregarChat() {
  try {
    const { mensagens } = await lerChat(0);
    const ul = $('adm-chat');
    ul.replaceChildren(...[...mensagens].reverse().map((m) => {
      const li = document.createElement('li');
      const quando = new Date(m.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const cab = document.createElement('small');
      cab.textContent = `${m.autor} · ${m.origem === 'studio' ? 'Studio' : 'Recepção'} · ${quando}`;
      const txt = document.createElement('span');
      txt.textContent = m.texto;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'link';
      b.textContent = 'Apagar';
      b.addEventListener('click', async () => {
        if (!await confirmar({ titulo: 'Apagar esta mensagem?', texto: `"${m.texto.slice(0, 120)}"`, botao: 'Apagar' })) return;
        try { await admApagarChat({ id: m.id }); toast('✓ Mensagem apagada'); carregarChat(); } catch (err) { tratarErro(err); }
      });
      li.append(cab, txt, b);
      return li;
    }));
    if (!mensagens.length) {
      const li = document.createElement('li');
      li.className = 'adm-chat__vazio';
      li.textContent = 'Nenhuma mensagem nos últimos 7 dias.';
      ul.append(li);
    }
    $('adm-chat-tudo').disabled = !mensagens.length;
  } catch (err) {
    tratarErro(err);
  }
}

/** Chamado quando outro aparelho muda algo (mantém os números da aba em dia). */
export function atualizarAjustes() {
  if (!$('adm-area').hidden) carregar();
}

function senhasIguais(a, b, alvo) {
  if ($(a).value !== $(b).value) {
    $(alvo).textContent = 'As duas senhas não são iguais.';
    $(b).focus();
    return false;
  }
  return true;
}

async function comBotao(form, acao) {
  const botao = form.querySelector('button[type=submit]');
  botao.disabled = true;
  try {
    await acao();
  } finally {
    botao.disabled = false;
  }
}

// ----------------------------- Editor de cultos -----------------------------

function linhaCulto({ nome = '', dia = 0, hora = '19:00' } = {}) {
  const linha = document.createElement('div');
  linha.className = 'culto-linha';

  const campoNome = document.createElement('input');
  campoNome.type = 'text';
  campoNome.maxLength = 60;
  campoNome.placeholder = 'Nome do culto (ex.: Culto da Família)';
  campoNome.value = nome;
  campoNome.className = 'culto-linha__nome';
  campoNome.setAttribute('aria-label', 'Nome do culto');

  const campoDia = document.createElement('select');
  campoDia.className = 'culto-linha__dia';
  campoDia.setAttribute('aria-label', 'Dia da semana');
  DIAS.forEach((d, i) => campoDia.append(new Option(d, String(i))));
  campoDia.value = String(dia);

  const campoHora = document.createElement('input');
  campoHora.type = 'time';
  campoHora.value = hora;
  campoHora.className = 'culto-linha__hora';
  campoHora.setAttribute('aria-label', 'Horário');

  const remover = document.createElement('button');
  remover.type = 'button';
  remover.className = 'item__excluir culto-linha__remover';
  remover.title = 'Remover este culto';
  remover.setAttribute('aria-label', 'Remover este culto');
  remover.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  remover.addEventListener('click', () => {
    linha.remove();
    cultosAlterados = true;
    atualizarVazioCultos();
  });

  linha.addEventListener('input', () => { cultosAlterados = true; });
  linha.append(campoNome, campoDia, campoHora, remover);
  return linha;
}

function atualizarVazioCultos() {
  const caixa = $('cultos-lista');
  if (!caixa.querySelector('.culto-linha')) {
    caixa.replaceChildren(Object.assign(document.createElement('p'), {
      className: 'dica', textContent: 'Nenhum culto na lista. Só a opção "Evento" vai aparecer.',
    }));
  } else {
    caixa.querySelector('.dica')?.remove();
  }
}

function desenharCultos(cultos) {
  $('cultos-lista').replaceChildren(...(cultos || []).map(linhaCulto));
  atualizarVazioCultos();
}

function lerCultos() {
  return [...document.querySelectorAll('#cultos-lista .culto-linha')].map((l) => ({
    nome: l.querySelector('.culto-linha__nome').value,
    dia: Number(l.querySelector('.culto-linha__dia').value),
    hora: l.querySelector('.culto-linha__hora').value,
  }));
}

export function iniciarAjustes() {
  $('btn-add-culto').addEventListener('click', () => {
    $('cultos-lista').querySelector('.dica')?.remove();
    const linha = linhaCulto();
    $('cultos-lista').append(linha);
    cultosAlterados = true;
    linha.querySelector('input').focus();
  });

  $('btn-salvar-cultos').addEventListener('click', async (e) => {
    $('cultos-erro').textContent = '';
    e.currentTarget.disabled = true;
    try {
      const r = await admSalvarCultos(lerCultos());
      cultosAlterados = false;
      desenharCultos(r.cultos);
      await atualizarInfo();
      toast('✓ Cultos salvos');
    } catch (err) {
      tratarErro(err, 'cultos-erro');
    } finally {
      $('btn-salvar-cultos').disabled = false;
    }
  });

  // Primeiro acesso
  $('form-adm-criar').addEventListener('submit', (e) => {
    e.preventDefault();
    $('adm-criar-erro').textContent = '';
    if (!senhasIguais('adm-criar-senha', 'adm-criar-senha2', 'adm-criar-erro')) return;
    comBotao(e.target, async () => {
      try {
        await admCriar($('adm-criar-senha').value);
        e.target.reset();
        await atualizarInfo();
        toast('✓ Senha de administrador criada');
        abrirAjustes();
      } catch (err) {
        tratarErro(err, 'adm-criar-erro');
      }
    });
  });

  // Login
  $('form-adm-login').addEventListener('submit', (e) => {
    e.preventDefault();
    $('adm-login-erro').textContent = '';
    if (!$('adm-login-senha').value) {
      $('adm-login-erro').textContent = 'Digite a senha de administrador.';
      return;
    }
    comBotao(e.target, async () => {
      try {
        await admEntrar($('adm-login-senha').value);
        e.target.reset();
        abrirAjustes();
      } catch (err) {
        tratarErro(err, 'adm-login-erro');
      }
    });
  });

  $('adm-sair').addEventListener('click', async () => {
    await admSair();
    mostrar('adm-login');
  });

  // Geral
  $('form-geral').addEventListener('submit', (e) => {
    e.preventDefault();
    $('geral-erro').textContent = '';
    comBotao(e.target, async () => {
      try {
        await admSalvarConfig({
          titulo: $('cfg-titulo').value,
          diasExpirar: Number($('cfg-dias').value),
          idadeCrianca: Number($('cfg-idade').value),
        });
        toast('✓ Ajustes salvos');
        document.activeElement?.blur();
        carregar();
      } catch (err) {
        tratarErro(err, 'geral-erro');
      }
    });
  });

  // Senha da recepção
  $('form-senha-recepcao').addEventListener('submit', (e) => {
    e.preventDefault();
    $('rec-erro').textContent = '';
    if (!senhasIguais('rec-nova', 'rec-nova2', 'rec-erro')) return;
    comBotao(e.target, async () => {
      try {
        const r = await admSenhaRecepcao($('rec-nova').value, $('rec-desconectar').checked);
        e.target.reset();
        $('rec-desconectar').checked = true;
        toast(r.desconectados ? `✓ Senha trocada · ${plural(r.desconectados, 'celular desconectado', 'celulares desconectados')}` : '✓ Senha da recepção trocada');
        carregar();
      } catch (err) {
        tratarErro(err, 'rec-erro');
      }
    });
  });

  $('btn-desconectar').addEventListener('click', async () => {
    const sim = await confirmar({
      titulo: 'Desconectar celulares?',
      texto: 'Todos os celulares da recepção vão precisar digitar a senha de novo.',
      botao: 'Desconectar',
    });
    if (!sim) return;
    try {
      const r = await admDesconectar();
      toast(`✓ ${plural(r.desconectados, 'celular desconectado', 'celulares desconectados')}`);
      carregar();
    } catch (err) {
      tratarErro(err);
    }
  });

  // Senha de administrador
  $('form-senha-adm').addEventListener('submit', (e) => {
    e.preventDefault();
    $('adm-senha-erro').textContent = '';
    if (!senhasIguais('adm-nova', 'adm-nova2', 'adm-senha-erro')) return;
    comBotao(e.target, async () => {
      try {
        await admSenhaAdmin($('adm-atual').value, $('adm-nova').value);
        e.target.reset();
        toast('✓ Senha de administrador trocada');
      } catch (err) {
        tratarErro(err, 'adm-senha-erro');
      }
    });
  });

  // Dados
  $('btn-exportar').addEventListener('click', async () => {
    try {
      await admExportar();
    } catch (err) {
      tratarErro(err);
    }
  });

  $('btn-apagar-tudo').addEventListener('click', async () => {
    const texto = $('apagar-confirmacao').value.trim().toUpperCase();
    if (texto !== 'APAGAR') {
      toast('Digite APAGAR no campo para confirmar.', 'erro');
      $('apagar-confirmacao').focus();
      return;
    }
    const sim = await confirmar({
      titulo: 'Apagar todos os cadastros?',
      texto: 'Todos os visitantes serão removidos da recepção e da projeção. Não dá para desfazer.',
      botao: 'Apagar tudo',
    });
    if (!sim) return;
    try {
      const r = await admApagarTudo('APAGAR');
      $('apagar-confirmacao').value = '';
      toast(`✓ ${plural(r.apagados, 'cadastro apagado', 'cadastros apagados')}`);
      carregar();
    } catch (err) {
      tratarErro(err);
    }
  });

  $('adm-chat-atualizar').addEventListener('click', carregarChat);
  $('adm-chat-tudo').addEventListener('click', async () => {
    if (!await confirmar({ titulo: 'Apagar todas as mensagens do chat?', texto: 'Some do Studio e de todos os celulares. Não dá para desfazer.', botao: 'Apagar todas' })) return;
    try { const r = await admApagarChat({ tudo: true }); toast(`✓ ${plural(r.apagadas, 'mensagem apagada', 'mensagens apagadas')}`); carregarChat(); } catch (err) { tratarErro(err); }
  });

  $('btn-copiar-endereco').addEventListener('click', async () => {
    const ok = await copiarTexto($('info-endereco').textContent);
    toast(ok ? '✓ Endereço copiado' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
  });
}
