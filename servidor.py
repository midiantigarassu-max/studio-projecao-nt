#!/usr/bin/env python3
# =====================================================================
#  Boas-Vindas · Novo Tempo Igarassu — servidor local
#
#  Roda no computador da projeção, escondido (sem a janela preta do CMD).
#  Não precisa de internet nem de conta. Usa só o Python (3.9 ou mais novo).
#
#  • Guarda cadastros e configurações em dados/visitantes.db (SQLite)
#  • Uma lista de visitantes para cada culto/evento e data
#  • Envia as mudanças em tempo real para todos os aparelhos (SSE)
#  • Apaga cada cadastro após o prazo configurado (padrão: 7 dias)
#  • Painel no navegador com o link/QR Code dos celulares
#  • Ajustes do administrador só no computador da projeção
#
#  • Studio de Projeção NT (nucleo/projecao.py): slides, estilos, vídeos,
#    tela de projeção transparente sobre outros programas (camada-projecao)
#
#  Como abrir:   INICIAR_SISTEMA.bat         -> Studio de Projeção NT (operação)
#                INICIAR.bat                 -> painel (celulares da recepção)
#                AJUSTES-ADMINISTRADOR.bat   -> ajustes do administrador
#                ENCERRAR_SISTEMA.bat        -> desliga tudo
#  Opções:       --operacao --ajustes --projecao --sem-navegador --redefinir-adm --desligar
# =====================================================================

import sys

if sys.version_info < (3, 9):  # sem CMD, o aviso precisa aparecer numa caixa
    _msg = "O sistema Boas-Vindas precisa do Python 3.9 ou mais novo.\n\nInstale em python.org/downloads."
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, _msg, "Boas-Vindas", 0x10)
    except Exception:
        print(_msg)
    sys.exit(1)

def _erro_na_tela(tipo, valor, tb):
    import traceback
    texto = "".join(traceback.format_exception(tipo, valor, tb))
    try:
        pasta = globals().get("PASTA_DADOS") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "dados")
        if getattr(sys, "frozen", False) and not globals().get("PASTA_DADOS"):
            pasta = os.path.join(os.path.dirname(os.path.abspath(sys.executable)), "dados-studio")
        os.makedirs(pasta, exist_ok=True)
        with open(os.path.join(pasta, "registro.log"), "a", encoding="utf-8") as f:
            f.write("\n[ERRO]\n" + texto)
    except Exception:
        pass
    dica = ("Feche esta mensagem, espere uns 10 segundos e abra o programa de novo.\n"
            "Se continuar, mande uma foto desta mensagem." if getattr(sys, "frozen", False) else
            "Dê dois cliques em DIAGNOSTICO.bat para ver os detalhes, ou mande uma foto desta mensagem.")
    msg = f"O Studio de Projeção NT não conseguiu ligar.\n\n{tipo.__name__}: {valor}\n\n{dica}"
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, msg, "Studio de Projeção NT — erro", 0x10 | 0x40000)
    except Exception:
        print(texto)


import os
sys.excepthook = _erro_na_tela

import configparser
import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import shutil
import socket
import sqlite3
import subprocess
import threading
import time
import urllib.request
import uuid
import webbrowser
from datetime import date, datetime, timedelta, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

from nucleo import atualizar, caminhos, nuvem, projecao, recuperar, sistema
from nucleo.versao import VERSAO

# PASTA_APP = páginas e código (dentro do .exe, ou a pasta do servidor.py)
# PASTA     = os DADOS do usuário (config.ini, dados\, biblioteca\, camada-projecao\, ferramentas\)
# No modo .bat as duas são a mesma pasta; no app .exe ficam separadas (veja nucleo/caminhos.py).
PASTA_APP = caminhos.PASTA_APP
if not caminhos.EH_EXE and (".zip" in PASTA_APP.lower() or not os.path.isfile(os.path.join(PASTA_APP, "index.html"))):
    raise SystemExit(_erro_na_tela(RuntimeError, RuntimeError(
        "Os arquivos não foram extraídos do .zip. Clique com o botão direito no zip, "
        "escolha 'Extrair tudo' e abra o INICIAR.bat de dentro da pasta extraída."), None))
PASTA = caminhos.descobrir_pasta_dados()
caminhos.preparar_pasta_dados(PASTA)
PASTA_DADOS = os.path.join(PASTA, "dados")
ARQUIVO_DB = os.path.join(PASTA_DADOS, "visitantes.db")
ARQUIVO_LOG = os.path.join(PASTA_DADOS, "registro.log")
ARQUIVO_CONFIG = os.path.join(PASTA, "config.ini")
WINDOWS = sys.platform.startswith("win")

LIMPEZA_A_CADA_SEG = 10 * 60
DURACAO_SESSAO_ADM = timedelta(hours=12)

CULTOS_PADRAO = [
    {"nome": "Culto de Domingo", "dia": 0, "hora": "18:00"},
    {"nome": "Culto de Quarta", "dia": 3, "hora": "19:30"},
]
PADROES = {
    "titulo": "Boas-Vindas",
    "dias_expirar": "7",
    "idade_crianca": "18",
    "cultos": json.dumps(CULTOS_PADRAO, ensure_ascii=False),
    "navegador": "padrao",
}
DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"]

# ----------------------------- config.ini (só o que precisa antes de ligar) -----------------------------

config = configparser.ConfigParser()
config.read(ARQUIVO_CONFIG, encoding="utf-8-sig")
PORTA = config.getint("servidor", "porta", fallback=8080)
PORTA_CONFIG = PORTA
SO_ESTE_COMPUTADOR = config.get("servidor", "acesso", fallback="rede").strip().lower() in ("local", "computador")
SEM_GPU = config.get("projecao", "desativar_aceleracao_grafica", fallback="nao").strip().lower() in (
    "sim", "yes", "true", "1")
INSTALAR_CAMADA_AUTO = config.get("projecao", "instalar_camada_automaticamente", fallback="sim").strip().lower() not in (
    "nao", "não", "no", "false", "0")
SENHA_INICIAL_RECEPCAO = config.get("servidor", "senha_recepcao", fallback="").strip()
ABRIR_NAVEGADOR = config.get("servidor", "abrir_navegador", fallback="sim").strip().lower() not in (
    "nao", "não", "no", "false", "0")
# App .exe: janela própria do programa (pywebview/WebView2) em vez do navegador
JANELA_PROPRIA = config.get("servidor", "janela_propria", fallback="sim").strip().lower() not in (
    "nao", "não", "no", "false", "0")
# Abrir o Painel/Studio numa janela própria do navegador, SEM extensões (IDM, bloqueadores, tradutores…
# não aparecem por cima das páginas do sistema). Só em navegadores Chrome/Edge/Brave/Opera.
SEM_EXTENSOES = config.get("servidor", "abrir_sem_extensoes", fallback="sim").strip().lower() not in (
    "nao", "não", "no", "false", "0")

# ----------------------------- Registro (substitui a janela preta) -----------------------------

os.makedirs(PASTA_DADOS, exist_ok=True)


def registrar(msg):
    linha = f"[{datetime.now():%d/%m %H:%M:%S}] {msg}"
    try:
        print(linha, flush=True)
    except Exception:
        pass
    try:
        if os.path.exists(ARQUIVO_LOG) and os.path.getsize(ARQUIVO_LOG) > 1_000_000:
            os.replace(ARQUIVO_LOG, ARQUIVO_LOG + ".antigo")
        with open(ARQUIVO_LOG, "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def aviso_na_tela(titulo, texto):
    """Mostra uma caixa de mensagem (sem CMD) no Windows; nos outros sistemas, escreve no terminal."""
    registrar(f"{titulo}: {texto}")
    if WINDOWS:
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, texto, titulo, 0x40 | 0x40000)  # ícone de informação, no topo
        except Exception:
            pass


# ----------------------------- Banco de dados -----------------------------

trava_db = threading.Lock()

db = sqlite3.connect(ARQUIVO_DB, check_same_thread=False)
db.row_factory = sqlite3.Row
db.execute("PRAGMA journal_mode=WAL")
db.executescript(
    """
    create table if not exists visitantes (
      id            text primary key,
      nome_completo text,                                                     -- vazio quando anônimo
      idade         integer check (idade is null or idade between 0 and 130), -- opcional
      classificacao text check (classificacao is null or classificacao in ('adulto', 'crianca')), -- opcional
      telefone      text,
      anonimo       integer not null default 0,
      criado_em     text not null,
      expira_em     text not null
    );
    create index if not exists visitantes_expira on visitantes (expira_em);
    create table if not exists configuracoes (chave text primary key, valor text not null);
    create table if not exists sessoes (token text primary key, criada_em text not null);
    -- Chat entre o Studio (computador) e a recepção (celulares). Só texto; fica 7 dias.
    create table if not exists chat (
      id        integer primary key autoincrement,
      origem    text not null,          -- 'studio' | 'recepcao'
      aparelho  text not null,          -- quem enviou (id do aparelho)
      autor     text not null,          -- nome mostrado
      texto     text not null,
      criado_em text not null
    );
    create index if not exists chat_criado on chat (criado_em);
    """
)


def colunas(tabela):
    return [c["name"] for c in db.execute(f"pragma table_info({tabela})")]


# Versões antigas exigiam nome/idade/classificação e não tinham "anônimo": refaz a tabela
if "anonimo" not in colunas("visitantes"):
    db.executescript(
        """
        create table visitantes_nova (
          id text primary key, nome_completo text,
          idade integer check (idade is null or idade between 0 and 130),
          classificacao text check (classificacao is null or classificacao in ('adulto', 'crianca')),
          telefone text, anonimo integer not null default 0,
          criado_em text not null, expira_em text not null
        );
        insert into visitantes_nova (id, nome_completo, idade, classificacao, telefone, anonimo, criado_em, expira_em)
          select id, nome_completo, idade, classificacao, telefone, 0, criado_em, expira_em from visitantes;
        drop table visitantes;
        alter table visitantes_nova rename to visitantes;
        create index if not exists visitantes_expira on visitantes (expira_em);
        """
    )
# Cada cadastro pertence a uma lista: culto (ou evento) + data
if "culto" not in colunas("visitantes"):
    db.execute("alter table visitantes add column culto text not null default ''")
    db.execute("alter table visitantes add column tipo_lista text not null default 'culto'")
    db.execute("alter table visitantes add column data_culto text not null default ''")
    for l in db.execute("select id, criado_em from visitantes").fetchall():
        dia = datetime.fromisoformat(l["criado_em"].replace("Z", "+00:00")).astimezone().date().isoformat()
        db.execute("update visitantes set culto = 'Cadastros anteriores', tipo_lista = 'evento', data_culto = ? "
                   "where id = ?", (dia, l["id"]))
db.execute("create index if not exists visitantes_lista on visitantes (tipo_lista, culto, data_culto)")
if "tipo" not in colunas("sessoes"):
    db.execute("alter table sessoes add column tipo text not null default 'recepcao'")
# Mensagens que vieram da nuvem guardam o id de lá (para não voltarem para a nuvem)
if "nuvem_id" not in colunas("chat"):
    db.execute("alter table chat add column nuvem_id integer")
db.commit()


def agora():
    return datetime.now(timezone.utc)


def iso(dt):
    return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def de_iso(texto):
    return datetime.fromisoformat(texto.replace("Z", "+00:00"))


def ler_cfg(chave):
    with trava_db:
        linha = db.execute("select valor from configuracoes where chave = ?", (chave,)).fetchone()
    return linha["valor"] if linha else PADROES.get(chave)


def gravar_cfg(chave, valor):
    with trava_db:
        if valor is None:
            db.execute("delete from configuracoes where chave = ?", (chave,))
        else:
            db.execute(
                "insert into configuracoes values (?, ?) on conflict(chave) do update set valor = excluded.valor",
                (chave, str(valor)),
            )
        db.commit()


def cultos():
    try:
        return json.loads(ler_cfg("cultos"))
    except (TypeError, ValueError):
        return list(CULTOS_PADRAO)


# ----------------------------- Senhas (guardadas só como hash) -----------------------------

def gerar_hash(senha):
    sal = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), bytes.fromhex(sal), 200_000).hex()
    return f"pbkdf2${sal}${h}"


def confere_senha(senha, guardado):
    try:
        _, sal, h = guardado.split("$")
    except (AttributeError, ValueError):
        return False
    teste = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), bytes.fromhex(sal), 200_000).hex()
    return hmac.compare_digest(teste, h)


# Primeira vez: a senha da recepção pode vir do config.ini; depois é trocada nos Ajustes.
if ler_cfg("senha_recepcao") is None and SENHA_INICIAL_RECEPCAO:
    gravar_cfg("senha_recepcao", gerar_hash(SENHA_INICIAL_RECEPCAO))
    if SENHA_INICIAL_RECEPCAO.isdigit():
        gravar_cfg("senha_recepcao_numerica", "sim")


def senha_numerica(tipo):
    """A senha guardada é só de números? (as novas sempre são; uma antiga com letras ainda é aceita
    no login até ser trocada). Sem senha = numérica (o teclado já abre só com números)."""
    chave = "senha_recepcao" if tipo == "recepcao" else "senha_admin"
    return ler_cfg(chave) is None or ler_cfg(chave + "_numerica") == "sim"


# Tentativas de senha erradas (por IP): senhas só de números precisam de limite contra adivinhação
TENTATIVAS_MAX = 8
TENTATIVAS_JANELA = 600  # segundos
_tentativas = {}
_trava_tentativas = threading.Lock()


def checar_tentativas(ip):
    agora_s = time.time()
    with _trava_tentativas:
        lista = [t for t in _tentativas.get(ip, []) if agora_s - t < TENTATIVAS_JANELA]
        _tentativas[ip] = lista
        if len(lista) >= TENTATIVAS_MAX:
            espera = int(TENTATIVAS_JANELA - (agora_s - lista[0])) // 60 + 1
            raise ErroPedido(HTTPStatus.TOO_MANY_REQUESTS, f"Muitas senhas erradas. Espere {espera} minuto(s) e tente de novo.")


def errou_senha(ip):
    with _trava_tentativas:
        _tentativas.setdefault(ip, []).append(time.time())


def acertou_senha(ip):
    with _trava_tentativas:
        _tentativas.pop(ip, None)


def senha_recepcao_definida():
    return ler_cfg("senha_recepcao") is not None


def admin_configurado():
    return ler_cfg("senha_admin") is not None


# ----------------------------- Sessões -----------------------------

def criar_sessao(tipo):
    token = secrets.token_urlsafe(24)
    with trava_db:
        db.execute("insert into sessoes (token, criada_em, tipo) values (?, ?, ?)", (token, iso(agora()), tipo))
        db.commit()
    return token


def sessao_valida(token, tipo):
    if not token:
        return False
    with trava_db:
        linha = db.execute("select criada_em from sessoes where token = ? and tipo = ?", (token, tipo)).fetchone()
    if not linha:
        return False
    if tipo == "admin" and agora() - de_iso(linha["criada_em"]) > DURACAO_SESSAO_ADM:
        encerrar_sessao(token)
        return False
    return True


def encerrar_sessao(token):
    with trava_db:
        db.execute("delete from sessoes where token = ?", (token,))
        db.commit()


def encerrar_sessoes(tipo):
    with trava_db:
        n = db.execute("delete from sessoes where tipo = ?", (tipo,)).rowcount
        db.commit()
    return n


def contar_sessoes(tipo):
    with trava_db:
        return db.execute("select count(*) from sessoes where tipo = ?", (tipo,)).fetchone()[0]


# ----------------------------- Regras dos cadastros -----------------------------

PARTICULAS = {"da", "de", "do", "das", "dos", "di", "du", "e", "d'"}
RE_DATA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def nome_projecao(nome):
    """'João Pedro da Silva' -> 'João Pedro'; 'Maria da Silva Lima' -> 'Maria Silva'."""
    resultado = []
    for parte in nome.split():
        if not resultado:
            resultado.append(parte)
        elif parte.lower() not in PARTICULAS:
            resultado.append(parte)
            break
    return " ".join(resultado)


def dias_expirar():
    return int(ler_cfg("dias_expirar"))


def limpar_expirados():
    with trava_db:
        apagados = db.execute("delete from visitantes where expira_em <= ?", (iso(agora()),)).rowcount
        db.execute("delete from chat where criado_em < ?", (iso(agora() - timedelta(days=CHAT_DIAS)),))
        db.commit()
    if apagados:
        avisar("mudou")
        registrar(f"Limpeza automática: {apagados} cadastro(s) fora do prazo removido(s).")
    return apagados


def ler_lista(dados):
    """Valida {tipo, culto, data} vindos do aparelho (a lista do culto/evento daquele dia)."""
    tipo = dados.get("tipo") or "culto"
    culto = " ".join(str(dados.get("culto") or "").split())
    data = str(dados.get("data") or "")
    if tipo not in ("culto", "evento"):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Tipo de lista inválido.")
    if not 1 <= len(culto) <= 60:
        raise ErroPedido(HTTPStatus.BAD_REQUEST,
                         "Escreva o nome do evento." if tipo == "evento" else "Escolha o culto.")
    if not RE_DATA.match(data):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Data inválida.")
    try:
        date.fromisoformat(data)
    except ValueError:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Data inválida.")
    return tipo, culto, data


# ----------------------------- Tempo real (SSE) -----------------------------

eventos = []  # lista de (versão, tipo)
versao = 0
condicao = threading.Condition()


def avisar(tipo="mudou"):
    """tipo: 'mudou' (cadastros), 'config' (ajustes) ou 'sessoes' (celulares desconectados)."""
    global versao
    with condicao:
        versao += 1
        eventos.append((versao, tipo))
        del eventos[:-50]
        condicao.notify_all()
    if tipo == "mudou" and projecao.ctx is not None:
        projecao.ao_mudar_recepcao()  # slides ligados à recepção recebem os nomes novos
    if tipo in ("mudou", "chat", "chat-apagado", "config"):
        nuvem.acordar()  # manda para a nuvem na hora (celulares pela internet veem em ~1 s)


# ----------------------------- Rede e navegadores -----------------------------

def ip_da_rede():
    """IP deste computador na rede Wi-Fi/cabo (o que os celulares devem usar)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # não envia nada; só descobre a placa de rede principal
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def outros_ips(principal):
    """Outras placas de rede (ex.: cabo + Wi-Fi), caso o endereço principal não abra no celular."""
    encontrados = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip != principal and not ip.startswith(("127.", "169.254.")) and ip not in encontrados:
                encontrados.append(ip)
    except OSError:
        pass
    return encontrados


def endereco_recepcao(ip=None):
    return f"http://{ip or ip_da_rede()}:{PORTA}/recepcao/"


def endereco_local(pagina):
    if pagina == "painel":
        return f"http://127.0.0.1:{PORTA}/painel.html"
    if pagina == "operacao":
        return f"http://127.0.0.1:{PORTA}/operacao.html"
    return f"http://127.0.0.1:{PORTA}/#{pagina}"


def gravar_arquivo_de_enderecos(ip, extras):
    """Cria ENDERECO-DOS-CELULARES.txt na pasta do sistema, atualizado a cada vez que liga."""
    texto = [
        "BOAS-VINDAS · NOVO TEMPO IGARASSU",
        f"Atualizado em {datetime.now():%d/%m/%Y às %H:%M} (muda se o computador trocar de rede).",
        "",
        "ABRA NO CELULAR DA RECEPÇÃO (mesmo Wi-Fi deste computador):",
        f"    {endereco_recepcao(ip)}",
        "",
        "Neste computador:",
        f"    Studio de Projeção NT (operação): {endereco_local('operacao')}",
        f"    Painel:   {endereco_local('painel')}",
        f"    Projeção: {endereco_local('projecao')}",
        f"    Ajustes:  {endereco_local('ajustes')}",
    ]
    if extras:
        texto += ["", "Se o endereço acima não abrir no celular, tente:"]
        texto += [f"    {endereco_recepcao(x)}" for x in extras]
    try:
        with open(os.path.join(PASTA, "ENDERECO-DOS-CELULARES.txt"), "w", encoding="utf-8-sig") as f:
            f.write("\r\n".join(texto) + "\r\n")
    except OSError:
        pass


def navegadores_instalados():
    """Navegadores encontrados neste computador (conhecidos + registrados no Windows)."""
    return sistema.navegadores_instalados()


# No app .exe as páginas abrem na janela própria do programa (nucleo/janela.py). O app.py liga isto.
ABRIR_PAGINA = None


def abrir_no_navegador(url, navegador=None, avisar_se_faltar=False):
    """Abre a página no navegador escolhido (ou no padrão do computador).
    Se o escolhido não existir mais, abre no padrão e (opcional) avisa na própria página."""
    if ABRIR_PAGINA and urlsplit(url).hostname in ("127.0.0.1", "localhost"):
        try:
            if ABRIR_PAGINA(url):
                return True
        except Exception as e:
            registrar(f"Janela do app não abriu ({e}); abrindo no navegador.")
    navegador = navegador or ler_cfg("navegador")
    if avisar_se_faltar and navegador and navegador != "padrao" and \
            navegador not in [n["id"] for n in navegadores_instalados()]:
        registrar(f"Navegador escolhido ({navegador}) não encontrado; abrindo no padrão.")
        url += ("&" if "?" in url else "?") + "aviso=navegador"
    instalados = navegadores_instalados()
    escolhido = next((n for n in instalados if n["id"] == navegador), None)
    if SEM_EXTENSOES:
        # Janela própria, com perfil separado e extensões desligadas (sem o painel do IDM por cima).
        # Sem um Chrome/Edge escolhido, usa o primeiro que existir (o Edge sempre existe no Windows).
        cromo = escolhido if escolhido and escolhido.get("chromium") else \
            (None if escolhido else next((n for n in instalados if n.get("chromium")), None))
        if cromo:
            perfil = os.path.join(PASTA_DADOS, "perfil-sistema")
            try:
                subprocess.Popen([cromo["caminho"], f"--user-data-dir={perfil}", "--disable-extensions",
                                  "--disable-component-extensions-with-background-pages", "--no-first-run",
                                  "--no-default-browser-check", "--disable-features=Translate", "--lang=pt-BR",
                                  "--autoplay-policy=no-user-gesture-required", url], close_fds=True)
                return True
            except OSError as e:
                registrar(f"Não abriu {cromo['nome']} sem extensões: {e}")
    if escolhido:
        try:
            subprocess.Popen([escolhido["caminho"], url], close_fds=True)
            return True
        except OSError as e:
            registrar(f"Não abriu {escolhido['nome']}: {e}")
    try:
        if WINDOWS:
            os.startfile(url)  # navegador padrão
        else:
            webbrowser.open(url)
        return True
    except Exception as e:
        registrar(f"Não abriu o navegador: {e}")
        return False


# ----------------------------- Servidor HTTP -----------------------------

RE_ID = re.compile(r"^/api/visitantes/([0-9a-f-]{36})$")
RE_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
PAGINAS_SO_DO_SISTEMA = {"/", "/index.html", "/painel.html", "/operacao.html", "/app.html"}
EXT_BLOQUEADAS = (".py", ".pyc", ".bat", ".cmd", ".ini", ".command", ".log", ".json", ".db", ".txt", ".md")
PASTAS_BLOQUEADAS = [os.path.normcase(os.path.join(base, n)) for base in {PASTA_APP, PASTA} for n in
                     ("dados", "nucleo", "camada-projecao", "biblioteca", "ferramentas", "__pycache__",
                      "build", "dist", ".github", "dados-studio", "functions")]
servidor_http = None


def host_permitido(nome):
    """IP (qualquer um da rede), localhost ou o nome deste computador. Nomes de sites de fora, não."""
    import ipaddress
    try:
        ipaddress.ip_address(nome)
        return True
    except ValueError:
        pass
    proprio = socket.gethostname().lower()
    return nome in ("localhost", proprio, proprio + ".local", proprio + ".lan")


class ErroPedido(Exception):
    def __init__(self, status, mensagem):
        super().__init__(mensagem)
        self.status = status


class Manipulador(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PASTA_APP, **kwargs)

    def log_message(self, *args):
        pass

    # --- utilidades ---
    def responder_json(self, dados, status=HTTPStatus.OK):
        corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
        self.responder_bytes(corpo, "application/json; charset=utf-8", status)

    def responder_bytes(self, corpo, tipo, status=HTTPStatus.OK, extras=None):
        self.send_response(status)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extras or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(corpo)

    def erro(self, status, mensagem):
        self.responder_json({"erro": mensagem}, status)

    def ler_corpo(self):
        """Lê sempre o corpo inteiro, para a conexão (keep-alive) não ficar com sobras."""
        try:
            tamanho = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            tamanho = 0
        limite = projecao.LIMITE_CORPO if self.path.startswith("/api/projecao/") else 20_000
        if tamanho > limite:
            self.close_connection = True
            raise ErroPedido(HTTPStatus.BAD_REQUEST, "Requisição grande demais.")
        self.corpo = self.rfile.read(tamanho) if tamanho > 0 else b""

    def ler_json(self):
        try:
            dados = json.loads(self.corpo.decode("utf-8") or "{}")
        except (ValueError, UnicodeDecodeError):
            raise ErroPedido(HTTPStatus.BAD_REQUEST, "Dados inválidos.")
        if not isinstance(dados, dict):
            raise ErroPedido(HTTPStatus.BAD_REQUEST, "Dados inválidos.")
        return dados

    def consulta(self):
        q = parse_qs(urlsplit(self.path).query)
        return {k: v[0] for k, v in q.items()}

    def token(self):
        return self.headers.get("Authorization", "").removeprefix("Bearer ").strip()

    def eh_recepcao(self):
        return not senha_recepcao_definida() or sessao_valida(self.token(), "recepcao")

    def exigir_recepcao(self):
        if not self.eh_recepcao():
            raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Sessão expirada. Entre novamente.")

    def eh_este_computador(self):
        return self.client_address[0] in ("127.0.0.1", "::1", "::ffff:127.0.0.1")

    def exigir_este_computador(self):
        if not self.eh_este_computador():
            raise ErroPedido(HTTPStatus.FORBIDDEN,
                             "Os ajustes só podem ser abertos no computador da projeção (AJUSTES-ADMINISTRADOR.bat).")

    def exigir_admin(self):
        self.exigir_este_computador()
        if not sessao_valida(self.token(), "admin"):
            raise ErroPedido(HTTPStatus.FORBIDDEN, "Sessão de administrador expirada. Entre novamente.")

    def translate_path(self, path):
        real = os.path.normcase(os.path.realpath(super().translate_path(path)))
        base = os.path.normcase(os.path.realpath(PASTA_APP))
        # Só arquivos das páginas: nada fora da pasta do app (cuidado com "C:\app" x "C:\app2")
        dentro = real == base or real.startswith(base.rstrip(os.sep) + os.sep)
        bloqueado = real.endswith(EXT_BLOQUEADAS) or not dentro or any(
            real == p or real.startswith(p + os.sep) for p in PASTAS_BLOQUEADAS)
        if bloqueado:
            return os.path.join(PASTA_APP, "__bloqueado__")
        return real

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
            # Páginas de operação/ajustes só podem ser mostradas dentro do próprio sistema (abas do app):
            # nenhum site de fora consegue colocá-las num quadro para enganar o clique (clickjacking).
            # A tela de projeção continua livre (OBS/vMix e o código HTML do Studio usam iframe).
            if urlsplit(self.path).path in PAGINAS_SO_DO_SISTEMA:
                self.send_header("X-Frame-Options", "SAMEORIGIN")
                self.send_header("Content-Security-Policy", "frame-ancestors 'self'")
        super().end_headers()

    def pedido_confiavel(self, metodo, caminho):
        """Bloqueia sites de fora usando o navegador deste PC contra o sistema:
        • DNS rebinding: o endereço (Host) tem de ser um IP, "localhost" ou o nome deste computador;
        • CSRF: pedidos que mudam algo (POST/DELETE) têm de vir das páginas do próprio sistema."""
        if not (caminho.startswith("/api/") or caminho.startswith("/biblioteca/") or caminho.startswith("/tela-m/")):
            return True
        host = (self.headers.get("Host") or "").strip().lower()
        nome = host.rsplit(":", 1)[0].strip("[]") if host.count(":") <= 1 or host.startswith("[") else host
        if nome and not host_permitido(nome):
            return False
        if metodo in ("GET", "HEAD"):
            return True
        if (self.headers.get("Sec-Fetch-Site") or "").lower() == "cross-site":
            return False
        origem = self.headers.get("Origin")
        if origem and origem != "null" and urlsplit(origem).netloc.lower() != host:
            return False
        return True

    def tratar(self, metodo):
        caminho = urlsplit(self.path).path
        self.corpo = b""
        try:
            if not self.pedido_confiavel(metodo, caminho):
                raise ErroPedido(HTTPStatus.FORBIDDEN, "Pedido bloqueado: veio de um site de fora do sistema.")
            if metodo in ("GET", "HEAD") and caminho.startswith("/biblioteca/"):
                projecao.autorizar_tela(self)  # este computador ou link da projeção com a chave
                return projecao.servir_biblioteca(self, caminho)
            if metodo in ("GET", "HEAD") and caminho.startswith("/tela-m/"):
                projecao.autorizar_tela(self)
                return projecao.servir_discreto(self, caminho)
            if metodo not in ("GET", "HEAD") and caminho not in projecao.ROTAS_FLUXO:
                self.ler_corpo()
            if metodo == "HEAD":
                return super().do_HEAD()
            if metodo == "GET" and not caminho.startswith("/api/"):
                return super().do_GET()
            if metodo == "GET" and caminho == "/api/eventos":
                return self.transmitir_eventos()
            rota = ROTAS.get((metodo, caminho))
            if rota:
                return rota(self)
            m = RE_ID.match(caminho)
            if metodo == "DELETE" and m:
                return excluir_visitante(self, m.group(1))
            for met, regex, func in projecao.ROTAS_DINAMICAS:
                m = regex.match(caminho)
                if met == metodo and m:
                    return func(self, m)
            self.erro(HTTPStatus.NOT_FOUND, "Rota inexistente.")
        except ErroPedido as e:
            self.erro(e.status, str(e))
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self.close_connection = True
        except Exception as e:  # erro inesperado: registra e responde, sem derrubar o sistema
            import traceback
            registrar("Erro inesperado em " + caminho + ":\n" + traceback.format_exc())
            try:
                self.erro(HTTPStatus.INTERNAL_SERVER_ERROR, f"Erro interno: {e}")
            except Exception:
                self.close_connection = True

    def do_GET(self):
        self.tratar("GET")

    def do_POST(self):
        self.tratar("POST")

    def do_DELETE(self):
        self.tratar("DELETE")

    def do_HEAD(self):
        self.tratar("HEAD")

    def transmitir_eventos(self):
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        self.close_connection = True
        vista = versao
        try:
            self.wfile.write(b"retry: 2000\ndata: conectado\n\n")
            self.wfile.flush()
            while True:
                with condicao:
                    condicao.wait_for(lambda: versao != vista, timeout=15)
                    novos = [t for v, t in eventos if v > vista]
                    vista = versao
                if novos:
                    for tipo in dict.fromkeys(novos):  # sem repetir
                        self.wfile.write(f"data: {tipo}\n\n".encode())
                else:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass


# ----------------------------- Rotas públicas e da recepção -----------------------------

def status(h):
    este = h.eh_este_computador()
    h.responder_json({
        "ok": True,
        "sistema": "boas-vindas",
        "projecao": True,
        "versao": VERSAO,
        "titulo": ler_cfg("titulo"),
        "idadeCrianca": int(ler_cfg("idade_crianca")),
        "diasExpirar": dias_expirar(),
        "cultos": cultos(),
        "senhaObrigatoria": senha_recepcao_definida(),
        "senhaRecepcaoNumerica": senha_numerica("recepcao"),
        "senhaAdminNumerica": senha_numerica("admin"),
        "adminConfigurado": admin_configurado(),
        "esteComputador": este,
        # O link dos celulares só é mostrado na tela do próprio computador da projeção.
        "enderecoRecepcao": endereco_recepcao() if este else None,
        # Para o celular mostrar a qual computador está ligado
        "computador": info_computador(),
        "enderecoNuvem": nuvem.link_publico() if este and nuvem.ligada() else None,
    })


def info_computador():
    try:
        nome = socket.gethostname()
    except OSError:
        nome = "Computador"
    return {"nome": nome[:40], "ip": ip_da_rede(), "porta": PORTA}


def sessao(h):
    h.responder_json({"valida": h.eh_recepcao()})


def login(h):
    ip = h.client_address[0]
    checar_tentativas(ip)
    dados = h.ler_json()
    senha = str(dados.get("senha", ""))
    nome = " ".join(str(dados.get("nome") or "").split())[:40]
    guardada = ler_cfg("senha_recepcao")
    if guardada is None or confere_senha(senha, guardada):
        acertou_senha(ip)
        if nome:
            registrar(f"Recepção (rede da igreja): {nome} entrou ({ip}).")
        return h.responder_json({"token": criar_sessao("recepcao")})
    errou_senha(ip)
    if nome:
        registrar(f"Recepção (rede da igreja): senha errada com o nome \"{nome}\" ({ip}).")
    time.sleep(0.8)
    raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Senha incorreta.")


def logout(h):
    encerrar_sessao(h.token())
    h.responder_json({"ok": True})


def listar_listas(h):
    """Listas (culto/evento + data) com cadastros, da mais recente para a mais antiga."""
    with trava_db:
        linhas = db.execute(
            "select tipo_lista, culto, data_culto, count(*) as total, "
            "sum(case when anonimo = 0 and coalesce(nome_completo, '') <> '' then 1 else 0 end) as com_nome, "
            "max(criado_em) as ultimo from visitantes where expira_em > ? "
            "group by tipo_lista, culto, data_culto order by ultimo desc",
            (iso(agora()),),
        ).fetchall()
    h.responder_json([
        {"tipo": l["tipo_lista"], "culto": l["culto"], "data": l["data_culto"], "total": l["total"],
         "comNome": l["com_nome"], "ultimo": l["ultimo"]}
        for l in linhas
    ])


def listar_nomes(h):
    # Só a lista pedida. Visitantes anônimos contam na recepção, mas não aparecem na projeção.
    tipo, culto, data = ler_lista(h.consulta())
    with trava_db:
        linhas = db.execute(
            "select id, nome_completo, criado_em, expira_em from visitantes "
            "where expira_em > ? and tipo_lista = ? and culto = ? and data_culto = ? "
            "and anonimo = 0 and coalesce(nome_completo, '') <> '' order by criado_em",
            (iso(agora()), tipo, culto, data),
        ).fetchall()
    cortes = cortes_da_lista(tipo, culto, data)
    h.responder_json([
        {"id": l["id"], "nome": nome_projecao(l["nome_completo"]), "criado_em": l["criado_em"], "expira_em": l["expira_em"],
         "finalizadoEm": finalizado_em(l["criado_em"], cortes)}
        for l in linhas
    ])


# ----------------------------- Turnos da recepção -----------------------------
# "Zerar para a próxima recepção" não apaga ninguém: grava um CORTE (data/hora) na lista.
# Quem foi cadastrado antes do último corte é de uma recepção já finalizada: some do celular,
# mas continua na aba Projeção (separado como "finalizado") e pode ser apagado à parte.

def todos_os_cortes():
    try:
        dados = json.loads(ler_cfg("recepcao_cortes") or "{}")
        return dados if isinstance(dados, dict) else {}
    except (ValueError, TypeError):
        return {}


def cortes_da_lista(tipo, culto, data):
    return sorted(todos_os_cortes().get(f"{tipo}|{culto}|{data}") or [])


def ultimo_corte(tipo, culto, data):
    c = cortes_da_lista(tipo, culto, data)
    return c[-1] if c else ""


def gravar_corte(tipo, culto, data, quando=None):
    dados = todos_os_cortes()
    chave = f"{tipo}|{culto}|{data}"
    dados[chave] = sorted((dados.get(chave) or []) + [iso(quando or agora())])[-20:]
    limite = (date.today() - timedelta(days=40)).isoformat()
    dados = {k: v for k, v in dados.items() if k.rsplit("|", 1)[-1] >= limite}
    gravar_cfg("recepcao_cortes", json.dumps(dados, ensure_ascii=False))


def remover_cortes(tipo, culto, data):
    dados = todos_os_cortes()
    if dados.pop(f"{tipo}|{culto}|{data}", None) is not None:
        gravar_cfg("recepcao_cortes", json.dumps(dados, ensure_ascii=False))


def finalizado_em(criado_em, cortes):
    """O corte que fechou a recepção deste cadastro (None = recepção atual)."""
    return next((c for c in cortes if criado_em <= c), None)


def listar_visitantes(h):
    """Celular da recepção: só a recepção atual (depois do último 'zerar para a próxima')."""
    h.exigir_recepcao()
    tipo, culto, data = ler_lista(h.consulta())
    corte = ultimo_corte(tipo, culto, data)
    with trava_db:
        linhas = db.execute(
            "select * from visitantes where expira_em > ? and tipo_lista = ? and culto = ? and data_culto = ? "
            "and criado_em > ? order by criado_em desc",
            (iso(agora()), tipo, culto, data, corte),
        ).fetchall()
    h.responder_json([dict(l) for l in linhas])


def nova_recepcao(h):
    """Depois de finalizar: zera a lista do celular para a próxima recepção (os nomes continuam na Projeção)."""
    if not (h.eh_recepcao() or h.eh_este_computador()):
        raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Sessão expirada. Entre novamente.")
    tipo, culto, data = ler_lista(h.ler_json())
    gravar_corte(tipo, culto, data)
    avisar("mudou")
    notificar_situacao(forcar=True)
    registrar(f"Recepção zerada para a próxima: {culto} ({data}). Os nomes continuam na Projeção como finalizados.")
    h.responder_json({"ok": True})


def inserir_visitante(dados, id_=None, criado=None):
    """Valida e grava um cadastro (celular na rede local ou vindo da nuvem). Devolve o registro.
    Com id_ repetido não grava de novo (a nuvem pode reenviar o mesmo cadastro)."""
    tipo, culto, data = ler_lista(dados)
    anonimo = bool(dados.get("anonimo"))
    nome = None if anonimo else " ".join(str(dados.get("nome_completo") or "").split())
    telefone = str(dados.get("telefone") or "").strip() or None
    classificacao = dados.get("classificacao") or None
    idade = dados.get("idade")
    if idade in (None, ""):
        idade = None
    else:
        try:
            idade = int(idade)
        except (TypeError, ValueError):
            idade = -1
    if not anonimo and not 2 <= len(nome) <= 120:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Informe o nome completo ou marque Visitante anônimo.")
    if idade is not None and not 0 <= idade <= 130:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Idade inválida.")
    if classificacao not in (None, "adulto", "crianca"):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Classificação inválida.")
    if classificacao is None and idade is not None:
        # Sem escolha no botão, a idade decide: a partir do limite (padrão 18) = adulto.
        classificacao = "crianca" if idade < int(ler_cfg("idade_crianca")) else "adulto"
    if telefone and len(telefone) > 20:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Telefone inválido.")
    criado = criado or agora()
    registro = {
        "id": id_ or str(uuid.uuid4()), "nome_completo": nome, "idade": idade, "classificacao": classificacao,
        "telefone": telefone, "anonimo": 1 if anonimo else 0,
        "culto": culto, "tipo_lista": tipo, "data_culto": data,
        "criado_em": iso(criado), "expira_em": iso(criado + timedelta(days=dias_expirar())),
    }
    with trava_db:
        cur = db.execute(
            "insert or ignore into visitantes (id, nome_completo, idade, classificacao, telefone, anonimo, culto, "
            "tipo_lista, data_culto, criado_em, expira_em) values (:id, :nome_completo, :idade, :classificacao, "
            ":telefone, :anonimo, :culto, :tipo_lista, :data_culto, :criado_em, :expira_em)", registro)
        db.commit()
    registro["novo"] = cur.rowcount > 0
    if registro["novo"]:
        reabrir_se_finalizada({"tipo": tipo, "culto": culto, "data": data})
    return registro


def cadastrar(h):
    h.exigir_recepcao()
    dados = h.ler_json()
    id_ = str(dados.get("id") or "")
    registro = inserir_visitante(dados, id_ if RE_UUID.match(id_) else None)
    avisar("mudou")
    notificar_situacao()
    registrar(f"Cadastrado em {registro['culto']} ({registro['data_culto']}): "
              + ("visitante anônimo" if registro["anonimo"] else registro["nome_completo"]))
    registro.pop("novo", None)
    h.responder_json(registro, HTTPStatus.CREATED)


def apagar_visitante(id_):
    with trava_db:
        cur = db.execute("delete from visitantes where id = ?", (id_,))
        db.commit()
    return cur.rowcount > 0


def excluir_visitante(h, id_):
    h.exigir_recepcao()
    apagar_visitante(id_)
    avisar("mudou")
    notificar_situacao()
    registrar("Cadastro excluído.")
    h.responder_json({"ok": True})


def zerar_lista(h):
    """Apaga todos os cadastros de UMA lista (culto/evento + data). Recepção ou o PC da projeção."""
    if not (h.eh_recepcao() or h.eh_este_computador()):
        raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Sessão expirada. Entre novamente.")
    dados = h.ler_json()
    tipo, culto, data = ler_lista(dados)
    # modo: "tudo" (a lista inteira), "atual" (só a recepção atual) ou "finalizados" (só as recepções já finalizadas)
    modo = dados.get("modo") if dados.get("modo") in ("tudo", "atual", "finalizados") else "tudo"
    corte = ultimo_corte(tipo, culto, data)
    filtro, extra = "", ()
    if modo == "atual":
        filtro, extra = " and criado_em > ?", (corte,)
    elif modo == "finalizados":
        if not corte:
            return h.responder_json({"ok": True, "apagados": 0})
        filtro, extra = " and criado_em <= ?", (corte,)
    with trava_db:
        n = db.execute("delete from visitantes where tipo_lista = ? and culto = ? and data_culto = ?" + filtro,
                       (tipo, culto, data) + extra).rowcount
        db.commit()
    if modo in ("tudo", "finalizados"):
        remover_cortes(tipo, culto, data)
    if modo != "finalizados":
        reabrir_se_finalizada({"tipo": tipo, "culto": culto, "data": data})
    avisar("mudou")
    notificar_situacao()
    registrar(f"Lista zerada ({modo}): {culto} ({data}) — {n} cadastro(s).")
    h.responder_json({"ok": True, "apagados": n})


# ----------------------------- Painel do computador da projeção -----------------------------

def painel(h):
    h.exigir_este_computador()
    ip = ip_da_rede()
    h.responder_json({
        "titulo": ler_cfg("titulo"),
        "enderecoRecepcao": endereco_recepcao(ip),
        "outrosEnderecos": [endereco_recepcao(x) for x in outros_ips(ip)],
        "semRede": ip.startswith("127."),
        "porta": PORTA,
        "navegadores": [{"id": n["id"], "nome": n["nome"]} for n in navegadores_instalados()],
        "navegadorEscolhido": ler_cfg("navegador"),
        "adminConfigurado": admin_configurado(),
        "senhaRecepcaoDefinida": senha_recepcao_definida(),
        "windows": WINDOWS,
    })


def painel_abrir(h):
    h.exigir_este_computador()
    dados = h.ler_json()
    pagina = dados.get("pagina")
    if pagina not in ("projecao", "recepcao", "ajustes", "painel", "operacao"):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Página inválida.")
    navegador = str(dados.get("navegador") or "padrao")
    if navegador != "padrao" and navegador not in [n["id"] for n in navegadores_instalados()]:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Navegador não encontrado.")
    if dados.get("lembrar", True):
        gravar_cfg("navegador", navegador)
    ok = abrir_no_navegador(endereco_local(pagina), navegador)
    h.responder_json({"ok": ok})


def desligar_servidor():
    registrar("Sistema desligado.")
    threading.Timer(0.5, lambda: servidor_http and servidor_http.shutdown()).start()


def painel_desligar(h):
    h.exigir_este_computador()
    h.responder_json({"ok": True})
    desligar_servidor()


def qr_svg(h):
    from qrcodigo import gerar_svg
    texto = h.consulta().get("texto") or endereco_recepcao()
    if len(texto) > 200:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Texto longo demais.")
    h.responder_bytes(gerar_svg(texto).encode("utf-8"), "image/svg+xml")


# ----------------------------- Rotas de administrador (só no PC da projeção) -----------------------------

SENHA_MAX = 12


def validar_senha_nova(senha, minimo):
    """Senhas novas: só números (0 a 9), de `minimo` a 12 dígitos."""
    if not (senha.isascii() and senha.isdigit()):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Use só números (0 a 9) na senha.")
    if len(senha) < minimo:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, f"A senha precisa ter pelo menos {minimo} números.")
    if len(senha) > SENHA_MAX:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, f"A senha pode ter no máximo {SENHA_MAX} números.")


def admin_criar(h):
    if admin_configurado():
        raise ErroPedido(HTTPStatus.CONFLICT, "A senha de administrador já foi criada.")
    h.exigir_este_computador()
    senha = str(h.ler_json().get("senha", ""))
    validar_senha_nova(senha, 6)
    if senha_recepcao_definida() and confere_senha(senha, ler_cfg("senha_recepcao")):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Use uma senha diferente da senha da recepção.")
    gravar_cfg("senha_admin", gerar_hash(senha))
    gravar_cfg("senha_admin_numerica", "sim")
    registrar("Senha de administrador criada.")
    h.responder_json({"token": criar_sessao("admin")})


def admin_login(h):
    h.exigir_este_computador()
    ip = h.client_address[0]
    checar_tentativas(ip)
    senha = str(h.ler_json().get("senha", ""))
    guardada = ler_cfg("senha_admin")
    if guardada and confere_senha(senha, guardada):
        acertou_senha(ip)
        return h.responder_json({"token": criar_sessao("admin")})
    errou_senha(ip)
    time.sleep(1.0)
    raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Senha de administrador incorreta.")


def admin_logout(h):
    encerrar_sessao(h.token())
    h.responder_json({"ok": True})


def admin_config(h):
    h.exigir_admin()
    with trava_db:
        total = db.execute("select count(*) from visitantes where expira_em > ?", (iso(agora()),)).fetchone()[0]
    h.responder_json({
        "titulo": ler_cfg("titulo"),
        "diasExpirar": dias_expirar(),
        "idadeCrianca": int(ler_cfg("idade_crianca")),
        "cultos": cultos(),
        "senhaRecepcaoDefinida": senha_recepcao_definida(),
        "celularesConectados": contar_sessoes("recepcao"),
        "totalVisitantes": total,
        "porta": PORTA,
        "enderecoRecepcao": endereco_recepcao(),
    })


def salvar_config(titulo, dias, idade, origem="PC"):
    """Título, prazo e idade de adulto (do Painel do PC ou de um ajuste feito pelo celular)."""
    titulo = " ".join(str(titulo or "").split())
    try:
        dias, idade = int(dias), int(idade)
    except (TypeError, ValueError):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Preencha os números corretamente.")
    if not 1 <= len(titulo) <= 40:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "O título precisa ter de 1 a 40 caracteres.")
    if not 1 <= dias <= 365:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "O prazo precisa ser de 1 a 365 dias.")
    if not 1 <= idade <= 21:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "A idade de adulto precisa ser de 1 a 21.")

    dias_antes = dias_expirar()
    gravar_cfg("titulo", titulo)
    gravar_cfg("idade_crianca", idade)
    gravar_cfg("dias_expirar", dias)
    if dias != dias_antes:
        # O novo prazo vale também para quem já está cadastrado (contado do momento do cadastro).
        with trava_db:
            linhas = db.execute("select id, criado_em from visitantes").fetchall()
            for l in linhas:
                db.execute("update visitantes set expira_em = ? where id = ?",
                           (iso(de_iso(l["criado_em"]) + timedelta(days=dias)), l["id"]))
            db.commit()
        limpar_expirados()
        avisar("mudou")
    avisar("config")
    registrar(f"Ajustes salvos{' pelo celular (nuvem)' if origem != 'PC' else ''}.")


def admin_salvar_config(h):
    h.exigir_admin()
    dados = h.ler_json()
    salvar_config(dados.get("titulo", ""), dados.get("diasExpirar"), dados.get("idadeCrianca"))
    h.responder_json({"ok": True})


RE_HORA = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def salvar_cultos(lista, origem="PC"):
    if not isinstance(lista, list) or len(lista) > 30:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Lista de cultos inválida.")
    limpos, vistos = [], set()
    for i, c in enumerate(lista, 1):
        if not isinstance(c, dict):
            raise ErroPedido(HTTPStatus.BAD_REQUEST, "Lista de cultos inválida.")
        nome = " ".join(str(c.get("nome") or "").split())
        hora = str(c.get("hora") or "")
        try:
            dia = int(c.get("dia"))
        except (TypeError, ValueError):
            dia = -1
        if not 1 <= len(nome) <= 60:
            raise ErroPedido(HTTPStatus.BAD_REQUEST, f"Culto {i}: escreva o nome (até 60 letras).")
        if nome.lower() == "evento":
            raise ErroPedido(HTTPStatus.BAD_REQUEST, f"Culto {i}: \"Evento\" já existe como opção fixa.")
        if not 0 <= dia <= 6:
            raise ErroPedido(HTTPStatus.BAD_REQUEST, f"Culto {i}: escolha o dia da semana.")
        if not RE_HORA.match(hora):
            raise ErroPedido(HTTPStatus.BAD_REQUEST, f"Culto {i}: horário inválido.")
        chave = (nome.lower(), dia)
        if chave in vistos:
            raise ErroPedido(HTTPStatus.BAD_REQUEST, f"\"{nome}\" aparece duas vezes no mesmo dia. Use nomes diferentes.")
        vistos.add(chave)
        limpos.append({"nome": nome, "dia": dia, "hora": hora})
    limpos.sort(key=lambda c: (c["dia"], c["hora"]))
    gravar_cfg("cultos", json.dumps(limpos, ensure_ascii=False))
    avisar("config")
    registrar(f"Lista de cultos salva ({len(limpos)}){' pelo celular (nuvem)' if origem != 'PC' else ''}.")
    return limpos


def admin_salvar_cultos(h):
    h.exigir_admin()
    limpos = salvar_cultos(h.ler_json().get("cultos"))
    h.responder_json({"ok": True, "cultos": limpos})


RE_HEX32 = re.compile(r"^[0-9a-f]{32}$")
RE_HEX64 = re.compile(r"^[0-9a-f]{64}$")


def definir_senha_por_hash(tipo, sal, hash_):
    """Senha nova feita no celular: chega só o PBKDF2 (sal novo, 200 mil voltas, igual ao gerar_hash)."""
    if tipo not in ("recepcao", "admin") or not RE_HEX32.match(str(sal or "")) or not RE_HEX64.match(str(hash_ or "")):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Senha inválida.")
    if tipo == "admin" and not admin_configurado():
        raise ErroPedido(HTTPStatus.CONFLICT, "Crie a senha de administrador no PC primeiro.")
    gravar_cfg(f"senha_{tipo}", f"pbkdf2${sal}${hash_}")
    gravar_cfg(f"senha_{tipo}_numerica", "sim")
    if tipo == "recepcao":
        encerrar_sessoes("recepcao")
        avisar("sessoes")
        avisar("config")
        registrar("Senha da recepção alterada pelo celular (nuvem).")
    else:
        encerrar_sessoes("admin")
        registrar("Senha de administrador alterada pelo celular (nuvem).")


def aplicar_ajuste_remoto(tipo, dados):
    """Ajuste feito pelo celular (nuvem) e recebido agora. Valida de novo aqui: o PC é quem manda."""
    dados = dados if isinstance(dados, dict) else {}
    if tipo == "config":
        salvar_config(dados.get("titulo"), dados.get("diasExpirar"), dados.get("idadeCrianca"), origem="nuvem")
    elif tipo == "cultos":
        salvar_cultos(dados.get("cultos"), origem="nuvem")
    elif tipo == "senha_recepcao":
        definir_senha_por_hash("recepcao", dados.get("sal"), dados.get("hash"))
    elif tipo == "senha_admin":
        definir_senha_por_hash("admin", dados.get("sal"), dados.get("hash"))
    else:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Ajuste desconhecido.")


def admin_senha_recepcao(h):
    h.exigir_admin()
    dados = h.ler_json()
    nova = str(dados.get("nova", ""))
    validar_senha_nova(nova, 4)
    if admin_configurado() and confere_senha(nova, ler_cfg("senha_admin")):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Use uma senha diferente da senha de administrador.")
    gravar_cfg("senha_recepcao", gerar_hash(nova))
    gravar_cfg("senha_recepcao_numerica", "sim")
    desconectados = 0
    if dados.get("desconectar", True):
        desconectados = encerrar_sessoes("recepcao")
        avisar("sessoes")
    avisar("config")
    registrar("Senha da recepção alterada.")
    h.responder_json({"ok": True, "desconectados": desconectados})


def admin_senha_admin(h):
    h.exigir_admin()
    dados = h.ler_json()
    atual, nova = str(dados.get("atual", "")), str(dados.get("nova", ""))
    ip = h.client_address[0]
    checar_tentativas(ip)
    if not confere_senha(atual, ler_cfg("senha_admin")):
        errou_senha(ip)
        time.sleep(1.0)
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "A senha atual de administrador está incorreta.")
    validar_senha_nova(nova, 6)
    if senha_recepcao_definida() and confere_senha(nova, ler_cfg("senha_recepcao")):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Use uma senha diferente da senha da recepção.")
    gravar_cfg("senha_admin", gerar_hash(nova))
    gravar_cfg("senha_admin_numerica", "sim")
    encerrar_sessoes("admin")
    registrar("Senha de administrador alterada.")
    h.responder_json({"token": criar_sessao("admin")})


def admin_desconectar(h):
    h.exigir_admin()
    n = encerrar_sessoes("recepcao")
    avisar("sessoes")
    registrar(f"{n} celular(es) desconectado(s) da recepção.")
    h.responder_json({"ok": True, "desconectados": n})


def admin_apagar_tudo(h):
    h.exigir_admin()
    if h.ler_json().get("confirmacao") != "APAGAR":
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Digite APAGAR para confirmar.")
    with trava_db:
        n = db.execute("delete from visitantes").rowcount
        db.commit()
    avisar("mudou")
    registrar(f"Todos os cadastros apagados pelo administrador ({n}).")
    h.responder_json({"ok": True, "apagados": n})


# ----------------------------- Chat Studio ↔ Recepção -----------------------------
CHAT_DIAS = 7
CHAT_MAX = 1000  # caracteres por mensagem


def chat_autorizado(h):
    if not (h.eh_recepcao() or h.eh_este_computador()):
        raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Sessão expirada. Entre novamente.")


def r_chat(h):
    """Mensagens dos últimos 7 dias (ou só as novas: ?depois=id)."""
    chat_autorizado(h)
    try:
        depois = int(h.consulta().get("depois") or 0)
    except ValueError:
        depois = 0
    limite = iso(agora() - timedelta(days=CHAT_DIAS))
    with trava_db:
        linhas = db.execute("select * from chat where id > ? and criado_em >= ? order by id desc limit 500",
                            (depois, limite)).fetchall()
    h.responder_json({"mensagens": [dict(l) for l in reversed(linhas)], "dias": CHAT_DIAS})


def r_chat_enviar(h):
    chat_autorizado(h)
    dados = h.ler_json()
    texto = str(dados.get("texto") or "").replace("\r\n", "\n").strip()
    if not texto:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Escreva a mensagem.")
    if len(texto) > CHAT_MAX:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, f"Mensagem grande demais (máximo {CHAT_MAX} letras).")
    origem = "studio" if dados.get("origem") == "studio" and h.eh_este_computador() else "recepcao"
    aparelho = re.sub(r"[^A-Za-z0-9_-]", "", str(dados.get("aparelho") or ""))[:40] or "desconhecido"
    autor = " ".join(str(dados.get("autor") or "").split())[:40] or ("Studio" if origem == "studio" else "Recepção")
    msg = inserir_chat(origem, aparelho, autor, texto)
    avisar_chat()
    h.responder_json(msg, HTTPStatus.CREATED)


def inserir_chat(origem, aparelho, autor, texto, criado_em=None, nuvem_id=None):
    msg = {"origem": origem, "aparelho": aparelho, "autor": autor, "texto": texto,
           "criado_em": criado_em or iso(agora()), "nuvem_id": nuvem_id}
    with trava_db:
        if nuvem_id is not None and db.execute("select 1 from chat where nuvem_id = ?", (nuvem_id,)).fetchone():
            return None
        cur = db.execute("insert into chat (origem, aparelho, autor, texto, criado_em, nuvem_id) values "
                         "(:origem, :aparelho, :autor, :texto, :criado_em, :nuvem_id)", msg)
        db.commit()
        msg["id"] = cur.lastrowid
    return msg


def avisar_chat(apagado=False):
    avisar("chat-apagado" if apagado else "chat")
    try:
        projecao.canal.publicar({"tipo": "chat", "apagado": apagado})
    except Exception:
        pass


def admin_chat_apagar(h):
    """Só o administrador apaga mensagens: {id} apaga uma; {tudo: true} apaga todas."""
    h.exigir_admin()
    dados = h.ler_json()
    with trava_db:
        if dados.get("tudo") is True:
            n = db.execute("delete from chat").rowcount
        else:
            try:
                n = db.execute("delete from chat where id = ?", (int(dados.get("id")),)).rowcount
            except (TypeError, ValueError):
                raise ErroPedido(HTTPStatus.BAD_REQUEST, "Mensagem inválida.")
        db.commit()
    avisar_chat(apagado=True)
    registrar(f"Chat: {n} mensagem(ns) apagada(s) pelo administrador.")
    h.responder_json({"ok": True, "apagadas": n})


def admin_exportar(h):
    h.exigir_admin()
    with trava_db:
        linhas = db.execute(
            "select nome_completo, idade, classificacao, telefone, anonimo, culto, tipo_lista, data_culto, criado_em "
            "from visitantes where expira_em > ? order by data_culto, culto, criado_em", (iso(agora()),)
        ).fetchall()
    ni = "Não informado"
    rotulos = {"adulto": "Adulto", "crianca": "Criança"}
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow(["Data", "Culto/Evento", "Nome completo", "Idade", "Classificação", "Telefone", "Anônimo",
                "Cadastrado em"])
    for l in linhas:
        quando = de_iso(l["criado_em"]).astimezone().strftime("%d/%m/%Y %H:%M")
        try:
            dia = date.fromisoformat(l["data_culto"]).strftime("%d/%m/%Y")
        except ValueError:
            dia = l["data_culto"]
        lista = l["culto"] + (" (evento)" if l["tipo_lista"] == "evento" else "")
        w.writerow([dia, lista, l["nome_completo"] or ni, ni if l["idade"] is None else l["idade"],
                    rotulos.get(l["classificacao"], ni), l["telefone"] or ni,
                    "Sim" if l["anonimo"] else "Não", quando])
    corpo = ("\ufeff" + buf.getvalue()).encode("utf-8")  # BOM: abre certo no Excel
    h.responder_bytes(corpo, "text/csv; charset=utf-8", extras={
        "Content-Disposition": f'attachment; filename="visitantes-{datetime.now():%Y-%m-%d}.csv"'})


# ----------------------------- Situação da recepção (celulares) -----------------------------
# desconectada (vermelho): nenhum celular com a recepção aberta e a lista não foi finalizada
# servindo (amarelo): há celular(es) com a recepção aberta, cadastrando
# finalizada (verde): a equipe tocou em "Recepção finalizada" (volta a "servindo" se cadastrarem de novo)

PRESENCA_SEG = 15          # sem sinal do celular por este tempo = desconectado (o celular avisa a cada 5 s)
presenca = {}              # aparelho -> {"visto": tempo, "lista": {tipo, culto, data} | None}
trava_presenca = threading.Lock()
situacao_anterior = {"chave": None}


def chave_lista(l):
    return f"{l['tipo']}|{l['culto']}|{l['data']}" if l else ""


def listas_finalizadas():
    try:
        dados = json.loads(ler_cfg("recepcao_finalizadas") or "{}")
        return dados if isinstance(dados, dict) else {}
    except (ValueError, TypeError):
        return {}


def marcar_finalizada(lista, finalizada):
    dados = listas_finalizadas()
    chave = chave_lista(lista)
    if finalizada:
        dados[chave] = iso(agora())
    else:
        dados.pop(chave, None)
    # guarda só as dos últimos dias
    limite = (date.today() - timedelta(days=7)).isoformat()
    dados = {k: v for k, v in dados.items() if k.rsplit("|", 1)[-1] >= limite}
    gravar_cfg("recepcao_finalizadas", json.dumps(dados, ensure_ascii=False))


def lista_valida(dados):
    try:
        tipo, culto, data = ler_lista(dados or {})
        return {"tipo": tipo, "culto": culto, "data": data}
    except ErroPedido:
        return None


def situacao_recepcao():
    agora_s = time.time()
    with trava_presenca:
        for k in [k for k, v in presenca.items() if agora_s - v["visto"] > PRESENCA_SEG]:
            del presenca[k]
        ativos = list(presenca.values())
    # A lista em foco: a que os celulares estão usando agora; sem celular, a lista de hoje mais recente.
    com_lista = sorted((v for v in ativos if v.get("lista")), key=lambda v: v["visto"], reverse=True)
    lista = com_lista[0]["lista"] if com_lista else None
    if lista is None:
        try:
            lista = lista_auto()
        except Exception:
            lista = None
    finalizada_em = listas_finalizadas().get(chave_lista(lista)) if lista else None
    estado = "finalizada" if finalizada_em else ("servindo" if ativos else "desconectada")
    total = 0
    if lista:
        try:
            total = len(nomes_recepcao(lista["tipo"], lista["culto"], lista["data"]))
        except Exception:
            total = 0
    celulares = [{"nome": v.get("nome") or "Celular", "ip": v.get("ip") or "", "vistoHa": int(agora_s - v["visto"]),
                  "conectadoHa": int(agora_s - (v.get("desde") or v["visto"]))}
                 for v in sorted(ativos, key=lambda v: v.get("desde") or 0)]
    return {"estado": estado, "aparelhos": len(ativos), "lista": lista, "finalizadaEm": finalizada_em, "total": total,
            "celulares": celulares, "computador": info_computador()}


def notificar_situacao(forcar=False):
    """Avisa celulares e a operação quando a situação muda (cor do indicador)."""
    sit = situacao_recepcao()
    chave = json.dumps([sit["estado"], chave_lista(sit["lista"]), sit["finalizadaEm"], sit["total"],
                        sorted((c["nome"], c["ip"]) for c in sit["celulares"])])
    if forcar or chave != situacao_anterior["chave"]:
        situacao_anterior["chave"] = chave
        avisar("recepcao")
        try:
            projecao.canal.publicar({"tipo": "recepcao", "recepcao": sit})
        except Exception:
            pass
    return sit


def rotina_situacao():
    while True:
        time.sleep(2)
        try:
            notificar_situacao()
        except Exception as e:
            registrar(f"Erro na situação da recepção: {e}")


def r_situacao(h):
    if not (h.eh_recepcao() or h.eh_este_computador()):
        raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Sessão expirada. Entre novamente.")
    h.responder_json(situacao_recepcao())


def r_presenca(h):
    """O celular com a recepção aberta avisa a cada 10 s que continua ali (e qual lista usa)."""
    h.exigir_recepcao()
    dados = h.ler_json()
    aparelho = str(dados.get("aparelho") or "")[:40]
    if not re.fullmatch(r"[A-Za-z0-9_-]{6,40}", aparelho):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Aparelho inválido.")
    nome = " ".join(str(dados.get("nome") or "").split())[:40] or "Celular"
    with trava_presenca:
        antes = presenca.get(aparelho) or {}
        presenca[aparelho] = {"visto": time.time(), "lista": lista_valida(dados.get("lista")), "nome": nome,
                              "ip": h.client_address[0], "desde": antes.get("desde") or time.time(),
                              "ua": str(h.headers.get("User-Agent") or "")[:300]}
    h.responder_json(notificar_situacao())


def r_presenca_sair(h):
    """A página da recepção foi fechada (sendBeacon, sem login): só remove o sinal daquele aparelho."""
    try:
        dados = h.ler_json()
    except ErroPedido:
        dados = {}
    aparelho = str((dados or {}).get("aparelho") or "")[:40]
    with trava_presenca:
        presenca.pop(aparelho, None)
    notificar_situacao()
    h.responder_json({"ok": True})


def r_finalizar(h):
    """Recepção finalizada (ou reaberta). Pode vir do celular da equipe ou do computador da projeção."""
    if not (h.eh_recepcao() or h.eh_este_computador()):
        raise ErroPedido(HTTPStatus.UNAUTHORIZED, "Sessão expirada. Entre novamente.")
    dados = h.ler_json()
    lista = lista_valida(dados.get("lista")) or situacao_recepcao()["lista"]
    if not lista:
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Ainda não há lista de visitantes hoje.")
    finalizar = dados.get("finalizada", True) is not False
    marcar_finalizada(lista, finalizar)
    registrar(("Recepção finalizada: " if finalizar else "Recepção reaberta: ") + f"{lista['culto']} ({lista['data']})")
    h.responder_json(notificar_situacao(forcar=True))


def reabrir_se_finalizada(lista):
    """Cadastrou ou zerou depois de finalizar: a recepção volta a 'servindo'."""
    if listas_finalizadas().get(chave_lista(lista)):
        marcar_finalizada(lista, False)


def grupos_recepcao(dias=4):
    """Cada recepção (turno) das listas recentes: a atual (em andamento) e as já finalizadas,
    com culto, data, hora de início/fim e os nomes. O Studio escolhe qual trazer."""
    limite = (date.today() - timedelta(days=dias)).isoformat()
    grupos = []
    for l in listas_recepcao():
        if l["data"] < limite:
            continue
        with trava_db:
            linhas = db.execute(
                "select id, nome_completo, criado_em from visitantes where expira_em > ? and tipo_lista = ? "
                "and culto = ? and data_culto = ? and anonimo = 0 and coalesce(nome_completo, '') <> '' "
                "order by criado_em", (iso(agora()), l["tipo"], l["culto"], l["data"])).fetchall()
        cortes = cortes_da_lista(l["tipo"], l["culto"], l["data"])
        fin = listas_finalizadas().get(chave_lista(l))
        por = {}
        for x in linhas:
            por.setdefault(finalizado_em(x["criado_em"], cortes), []).append(x)
        for corte, itens in por.items():
            grupos.append({
                "tipo": l["tipo"], "culto": l["culto"], "data": l["data"],
                "grupo": corte or "atual",
                # finalizada: zerada para a próxima (corte) ou marcada como finalizada e ainda não zerada
                "finalizadaEm": corte or fin,
                "inicio": itens[0]["criado_em"], "fim": itens[-1]["criado_em"], "total": len(itens),
                "nomes": [{"id": x["id"], "nome": nome_projecao(x["nome_completo"])} for x in itens],
            })
    grupos.sort(key=lambda g: g["fim"], reverse=True)
    return grupos


def r_grupos_recepcao(h):
    h.exigir_este_computador()
    h.responder_json({"grupos": grupos_recepcao()})


# ----------------------------- Aplicativo: versão e atualização -----------------------------
REPO_ATUALIZACAO = config.get("atualizacao", "repositorio", fallback=atualizar.REPO_PADRAO).strip() or atualizar.REPO_PADRAO


def r_app_info(h):
    h.exigir_este_computador()
    h.responder_json({"versao": VERSAO, "modo": "exe" if caminhos.EH_EXE else "script",
                      "pastaDados": PASTA, "pastaApp": caminhos.PASTA_EXE, "atualizacao": atualizar.copia()})


def r_app_atualizacao(h):
    h.exigir_este_computador()
    h.responder_json(atualizar.copia())


def r_app_verificar(h):
    h.exigir_este_computador()
    h.responder_json(atualizar.verificar())


def r_app_instalar(h):
    h.exigir_este_computador()
    try:
        h.responder_json(atualizar.instalar())
    except RuntimeError as e:
        raise ErroPedido(HTTPStatus.CONFLICT, str(e))


def r_app_automatica(h):
    h.exigir_este_computador()
    ligada = h.ler_json().get("ligada") is True
    gravar_cfg("atualizacao_automatica", "sim" if ligada else "nao")
    registrar(f"Atualização automática {'ligada' if ligada else 'desligada'}.")
    h.responder_json(atualizar.copia())


def r_app_abrir_pasta(h):
    """Abre a pasta dos dados no Explorador do Windows."""
    h.exigir_este_computador()
    try:
        if WINDOWS:
            os.startfile(PASTA)  # noqa: só existe no Windows
        else:
            webbrowser.open("file://" + PASTA)
    except Exception as e:
        raise ErroPedido(HTTPStatus.INTERNAL_SERVER_ERROR, f"Não abriu a pasta: {e}")
    h.responder_json({"ok": True})


def publicar_atualizacao(info):
    try:
        projecao.canal.publicar({"tipo": "atualizacao", "atualizacao": info})
    except Exception:
        pass


# ----------------------------- Nuvem (link da recepção na internet) -----------------------------

def r_nuvem(h):
    h.exigir_este_computador()
    h.responder_json(nuvem.info())


def r_nuvem_salvar(h):
    """Liga/desliga a nuvem, troca o endereço ou cola uma chave (só no computador da projeção)."""
    h.exigir_este_computador()
    dados = h.ler_json()
    if "endereco" in dados:
        end = str(dados.get("endereco") or "").strip().rstrip("/")
        local = end.startswith(("http://127.0.0.1", "http://localhost"))
        if end and not (re.fullmatch(r"https://[A-Za-z0-9.-]+(:\d+)?", end) or local):
            raise ErroPedido(HTTPStatus.BAD_REQUEST, "Endereço inválido. Ex.: https://cadastrar-recepcao.pages.dev")
        gravar_cfg("nuvem_endereco", end or None)
    if "chave" in dados:
        chave = str(dados.get("chave") or "").strip()
        if chave and not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", chave):
            raise ErroPedido(HTTPStatus.BAD_REQUEST, "Chave inválida (32 a 128 letras, números, - ou _).")
        gravar_cfg("nuvem_chave", chave or None)
        gravar_cfg("nuvem_chave_recusada", None)
    if "ligada" in dados:
        gravar_cfg("nuvem_ligada", "sim" if dados.get("ligada") else "nao")
    registrar("Nuvem: configuração alterada.")
    h.responder_json(nuvem.info())


def r_nuvem_gerar_chave(h):
    """Cria uma chave nova e mostra UMA vez (para colar no Cloudflare como secret CHAVE_PC)."""
    h.exigir_este_computador()
    nova = nuvem.gerar_chave()
    registrar("Nuvem: chave nova gerada.")
    h.responder_json({**nuvem.info(), "chave": nova})


# ----------------------------- Recuperar backup (pasta antiga) -----------------------------

def r_recuperar(h):
    h.exigir_este_computador()
    pasta = recuperar.pasta_recuperar(PASTA)
    h.responder_json({"pasta": pasta, "esperando": recuperar.esperando(pasta), "ultimo": recuperar.estado["ultimo"]})


def r_recuperar_abrir(h):
    h.exigir_este_computador()
    pasta = recuperar.pasta_recuperar(PASTA)
    try:
        if WINDOWS:
            os.startfile(pasta)  # noqa: só existe no Windows
        else:
            webbrowser.open("file://" + pasta)
    except Exception as e:
        raise ErroPedido(HTTPStatus.INTERNAL_SERVER_ERROR, f"Não abriu a pasta: {e}")
    h.responder_json({"ok": True})


def r_recuperar_agora(h):
    """Junta agora o que estiver na pasta: visitantes, slides e biblioteca entram na hora (sem reiniciar)."""
    h.exigir_este_computador()
    try:
        projecao.salvar_ja()  # o que está na memória vai para o disco antes de juntar
        r = recuperar.recuperar(PASTA, db, trava_db, registrar, dias_expirar())
        if r and r.get("ok"):
            projecao.recarregar()  # sem isso, a memória antiga sobrescreveria a biblioteca e os slides juntados
    except Exception as e:
        raise ErroPedido(HTTPStatus.INTERNAL_SERVER_ERROR, f"Não foi possível recuperar: {e}")
    if r:
        avisar("mudou")
    h.responder_json({"ok": True, "ultimo": r, "reiniciar": False})


def r_app_janela(h):
    """Abre uma página na janela do app (usado pelo ícone perto do relógio e ao abrir o .exe de novo)."""
    h.exigir_este_computador()
    pagina = str(h.ler_json().get("pagina") or "painel")
    if pagina not in ("painel", "operacao", "ajustes", "projecao", "recepcao"):
        raise ErroPedido(HTTPStatus.BAD_REQUEST, "Página inválida.")
    abrir_no_navegador(endereco_local(pagina) if pagina != "recepcao" else f"http://127.0.0.1:{PORTA}/recepcao/")
    h.responder_json({"ok": True})


def _nuvem_acao(h, fn):
    h.exigir_este_computador()
    try:
        fn(h.ler_json())
    except RuntimeError as e:
        raise ErroPedido(getattr(e, "status", 0) if getattr(e, "status", 0) in (400, 401, 403, 404, 409, 429) else 502, str(e))
    h.responder_json(nuvem.info())


def r_nuvem_vincular_senha(h):
    """Liga este PC à nuvem com a senha de administrador do PC principal."""
    def fazer(d):
        nuvem.vincular_com_senha(str(d.get("senha") or ""))
        registrar("Nuvem: PC ligado com a senha de administrador.")
    _nuvem_acao(h, fazer)


def r_nuvem_aprovar(h):
    def fazer(d):
        nuvem.gerenciar_pc("aprovar", str(d.get("pcId") or ""), str(d.get("codigo") or ""))
        registrar(f"Nuvem: PC aprovado (código {d.get('codigo')}).")
    _nuvem_acao(h, fazer)


def r_nuvem_remover(h):
    def fazer(d):
        nuvem.gerenciar_pc("remover", str(d.get("pcId") or ""))
        registrar("Nuvem: um PC foi desligado da nuvem.")
    _nuvem_acao(h, fazer)


def r_nuvem_assumir(h):
    _nuvem_acao(h, lambda d: nuvem.assumir())


ROTAS = {
    **projecao.ROTAS,
    ("GET", "/api/status"): status,
    ("GET", "/api/app/info"): r_app_info,
    ("GET", "/api/nuvem"): r_nuvem,
    ("POST", "/api/app/janela"): r_app_janela,
    ("GET", "/api/recuperar"): r_recuperar,
    ("POST", "/api/recuperar/abrir-pasta"): r_recuperar_abrir,
    ("POST", "/api/recuperar/agora"): r_recuperar_agora,
    ("POST", "/api/nuvem"): r_nuvem_salvar,
    ("POST", "/api/nuvem/gerar-chave"): r_nuvem_gerar_chave,
    ("POST", "/api/nuvem/vincular-senha"): r_nuvem_vincular_senha,
    ("POST", "/api/nuvem/aprovar"): r_nuvem_aprovar,
    ("POST", "/api/nuvem/remover"): r_nuvem_remover,
    ("POST", "/api/nuvem/assumir"): r_nuvem_assumir,
    ("GET", "/api/app/atualizacao"): r_app_atualizacao,
    ("POST", "/api/app/atualizacao/verificar"): r_app_verificar,
    ("POST", "/api/app/atualizacao/instalar"): r_app_instalar,
    ("POST", "/api/app/atualizacao/automatica"): r_app_automatica,
    ("POST", "/api/app/abrir-pasta"): r_app_abrir_pasta,
    ("GET", "/api/sessao"): sessao,
    ("POST", "/api/login"): login,
    ("POST", "/api/logout"): logout,
    ("GET", "/api/listas"): listar_listas,
    ("GET", "/api/nomes"): listar_nomes,
    ("GET", "/api/visitantes"): listar_visitantes,
    ("POST", "/api/visitantes"): cadastrar,
    ("POST", "/api/zerar"): zerar_lista,
    ("GET", "/api/painel"): painel,
    ("POST", "/api/painel/abrir"): painel_abrir,
    ("POST", "/api/painel/desligar"): painel_desligar,
    ("GET", "/api/qr.svg"): qr_svg,
    ("POST", "/api/admin/criar"): admin_criar,
    ("POST", "/api/admin/login"): admin_login,
    ("POST", "/api/admin/logout"): admin_logout,
    ("GET", "/api/admin/config"): admin_config,
    ("POST", "/api/admin/config"): admin_salvar_config,
    ("POST", "/api/admin/cultos"): admin_salvar_cultos,
    ("POST", "/api/admin/senha-recepcao"): admin_senha_recepcao,
    ("POST", "/api/admin/senha-admin"): admin_senha_admin,
    ("POST", "/api/admin/desconectar"): admin_desconectar,
    ("POST", "/api/admin/apagar-tudo"): admin_apagar_tudo,
    ("GET", "/api/admin/exportar"): admin_exportar,
    ("GET", "/api/recepcao/situacao"): r_situacao,
    ("POST", "/api/recepcao/presenca"): r_presenca,
    ("POST", "/api/recepcao/sair"): r_presenca_sair,
    ("POST", "/api/recepcao/finalizar"): r_finalizar,
    ("POST", "/api/recepcao/nova"): nova_recepcao,
    ("GET", "/api/recepcao/grupos"): r_grupos_recepcao,
    ("GET", "/api/chat"): r_chat,
    ("POST", "/api/chat"): r_chat_enviar,
    ("POST", "/api/admin/chat/apagar"): admin_chat_apagar,
}

# ----------------------------- Início -----------------------------

def rotina_de_limpeza():
    while True:
        try:
            limpar_expirados()
        except Exception as e:
            registrar(f"Erro na limpeza: {e}")
        time.sleep(LIMPEZA_A_CADA_SEG)


def redefinir_admin():
    gravar_cfg("senha_admin", None)
    encerrar_sessoes("admin")
    print("\n  Senha de administrador apagada.")
    print("  Abra o AJUSTES-ADMINISTRADOR.bat para criar uma nova.\n")


def ja_esta_ligado(porta=None):
    """True se o sistema Boas-Vindas já está rodando nesta porta (aí só abrimos o navegador)."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{porta or PORTA}/api/status", timeout=1.5) as r:
            return json.loads(r.read().decode("utf-8")).get("sistema") == "boas-vindas"
    except Exception:
        return False


def portas_candidatas():
    """A porta do config.ini e, se estiver ocupada por outro programa, as 10 seguintes."""
    return [PORTA_CONFIG + i for i in range(11)]


def porta_livre(porta):
    """Ninguém usa esta porta? Resposta na hora. (Tentar CONECTAR numa porta vazia leva ~1,5 s no Windows;
    com 11 portas, testadas duas vezes, a abertura do programa demorava mais de 30 s.)"""
    # Os dois endereços: o Windows deixa ocupar 127.0.0.1 mesmo com outro programa em 0.0.0.0 (e vice-versa)
    for endereco in ("0.0.0.0", "127.0.0.1"):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            s.bind((endereco, porta))
        except OSError:
            return False
        finally:
            s.close()
    return True


class ServidorHTTP(ThreadingHTTPServer):
    # No Windows, "reuse_address" deixaria dois programas na MESMA porta (cada pedido cairia num deles)
    allow_reuse_address = not sys.platform.startswith("win")


def achar_sistema_ligado():
    for p in portas_candidatas():
        if not porta_livre(p) and ja_esta_ligado(p):
            return p
    return None


def desligar_sistema_aberto():
    porta = achar_sistema_ligado()
    if not porta:
        return False
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{porta}/api/painel/desligar", data=b"{}", method="POST",
                                     headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=3).read()
        return True
    except Exception:
        return False


# ----------------------------- Ligação com a Studio de Projeção NT -----------------------------

def listas_recepcao():
    with trava_db:
        linhas = db.execute(
            "select tipo_lista, culto, data_culto, "
            "sum(case when anonimo = 0 and coalesce(nome_completo, '') <> '' then 1 else 0 end) as com_nome, "
            "max(criado_em) as ultimo from visitantes where expira_em > ? "
            "group by tipo_lista, culto, data_culto order by ultimo desc", (iso(agora()),)).fetchall()
    return [{"tipo": l["tipo_lista"], "culto": l["culto"], "data": l["data_culto"], "comNome": l["com_nome"]}
            for l in linhas]


def lista_auto():
    """Igual à aba Projeção: a lista de HOJE que recebeu o cadastro mais recente."""
    hoje = date.today().isoformat()
    return next(({"tipo": l["tipo"], "culto": l["culto"], "data": l["data"]}
                 for l in listas_recepcao() if l["data"] == hoje), None)


def nomes_recepcao(tipo, culto, data):
    """Para o Studio: os nomes da recepção atual; se ela ainda não tem ninguém,
    os da última recepção finalizada (os antigos não se misturam com os novos)."""
    with trava_db:
        linhas = db.execute(
            "select id, nome_completo, criado_em from visitantes where expira_em > ? and tipo_lista = ? and culto = ? "
            "and data_culto = ? and anonimo = 0 and coalesce(nome_completo, '') <> '' order by criado_em",
            (iso(agora()), tipo, culto, data)).fetchall()
    cortes = cortes_da_lista(tipo, culto, data)
    if cortes:
        grupos = {}
        for l in linhas:
            grupos.setdefault(finalizado_em(l["criado_em"], cortes), []).append(l)
        if grupos.get(None):
            linhas = grupos[None]
        else:
            fechados = [c for c in grupos if c]
            linhas = grupos[max(fechados)] if fechados else []
    return [{"id": l["id"], "nome": nome_projecao(l["nome_completo"])} for l in linhas]


def abrir_quando_pronto(pagina):
    """Só abre o navegador depois de confirmar que o servidor está respondendo."""
    for _ in range(100):
        if ja_esta_ligado():
            abrir_no_navegador(endereco_local(pagina), avisar_se_faltar=True)
            return
        time.sleep(0.1)
    aviso_na_tela("Boas-Vindas", "O sistema demorou para responder. Abra o DIAGNOSTICO.bat para ver o motivo.")


def main():
    global servidor_http, PORTA
    if "--redefinir-adm" in sys.argv:
        redefinir_admin()
        return
    if "--desligar" in sys.argv:
        ok = desligar_sistema_aberto()
        aviso_na_tela("Boas-Vindas", "Sistema desligado (projeção e celulares). Os dados continuam salvos." if ok
                      else "O sistema já estava desligado.")
        return

    if "--diagnostico" in sys.argv:
        print(f"Python {sys.version.split()[0]}  ·  app: {PASTA_APP}  ·  dados: {PASTA}")
        print(f"Porta: {PORTA}  ·  IP na rede: {ip_da_rede()}  ·  já ligado: {achar_sistema_ligado()}")
        print(f"Navegadores encontrados: {', '.join(n['nome'] for n in navegadores_instalados()) or 'nenhum (usa o padrão)'}")
        print(f"Monitores: {', '.join(str(t['largura']) + 'x' + str(t['altura']) + (' (principal)' if t['principal'] else '') for t in sistema.monitores())}")
        print(f"Node.js/npm: {sistema.achar_npm() or 'não encontrado'}  ·  ffmpeg: {sistema.achar_ffmpeg(PASTA) or 'não encontrado'}")
        print()
    pagina = ("ajustes" if "--ajustes" in sys.argv else "projecao" if "--projecao" in sys.argv
              else "operacao" if "--operacao" in sys.argv else "painel")
    abrir = ABRIR_NAVEGADOR and "--sem-navegador" not in sys.argv

    # Já está ligado? Não liga de novo: só abre a página pedida.
    ligado = achar_sistema_ligado()
    if ligado:
        PORTA = ligado
        if abrir:
            abrir_no_navegador(endereco_local(pagina), avisar_se_faltar=True)
        return

    endereco = "127.0.0.1" if SO_ESTE_COMPUTADOR else "0.0.0.0"
    for p in portas_candidatas():
        try:
            servidor_http = ServidorHTTP((endereco, p), Manipulador)
            PORTA = p
            break
        except OSError:
            continue
    if not servidor_http:
        aviso_na_tela("Boas-Vindas — não foi possível ligar",
                      f"As portas {PORTA_CONFIG} a {PORTA_CONFIG + 10} estão sendo usadas por outros programas.\n\n"
                      "Feche os outros programas ou troque a porta no arquivo config.ini.")
        sys.exit(1)
    if PORTA != PORTA_CONFIG:
        registrar(f"A porta {PORTA_CONFIG} estava ocupada por outro programa; usando a {PORTA}.")
    servidor_http.daemon_threads = True
    threading.Thread(target=rotina_de_limpeza, daemon=True).start()
    threading.Thread(target=rotina_situacao, daemon=True).start()

    # Pasta antiga colocada em RECUPERAR-BACKUP? Junta tudo antes de carregar slides e biblioteca.
    try:
        recuperar.recuperar(PASTA, db, trava_db, registrar, dias_expirar())
    except Exception as e:
        registrar(f"Recuperação de backup falhou: {e}")

    projecao.iniciar(SimpleNamespace(
        PASTA=PASTA, PASTA_APP=PASTA_APP, PASTA_DADOS=PASTA_DADOS, porta=lambda: PORTA, registrar=registrar, ler_cfg=ler_cfg,
        gravar_cfg=gravar_cfg, ErroPedido=ErroPedido, listas_recepcao=listas_recepcao, lista_auto=lista_auto,
        nomes_recepcao=nomes_recepcao, situacao_recepcao=situacao_recepcao, desligar=desligar_servidor, sem_gpu=SEM_GPU,
        ip_da_rede=ip_da_rede, so_local=SO_ESTE_COMPUTADOR))

    ip = ip_da_rede()
    extras = outros_ips(ip)
    gravar_arquivo_de_enderecos(ip, extras)
    registrar(f"Sistema ligado. Operação: {endereco_local('operacao')}  ·  Celulares: {endereco_recepcao(ip)}")

    def depois_de_ligar():
        if abrir:
            abrir_quando_pronto(pagina)
        projecao.depois_de_ligar(INSTALAR_CAMADA_AUTO)

    threading.Thread(target=depois_de_ligar, daemon=True).start()
    atualizar.iniciar(SimpleNamespace(
        registrar=registrar, ler_cfg=ler_cfg, gravar_cfg=gravar_cfg, repo=lambda: REPO_ATUALIZACAO,
        desligar=desligar_servidor, publicar=publicar_atualizacao,
        tem_projecao_no_ar=lambda: bool(projecao.aovivo.get("conteudo"))))
    nuvem.iniciar(sys.modules[__name__])
    registrar(f"Studio de Projeção NT {VERSAO} ({'aplicativo' if caminhos.EH_EXE else 'modo script'}). "
              f"Dados: {PASTA}")
    try:
        servidor_http.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        projecao.encerrar()
        servidor_http.server_close()
        registrar("Sistema desligado.")


if __name__ == "__main__":
    main()
