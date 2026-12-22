"""
holyrics.py — ligação com o Holyrics (programa de letras e versículos) deste mesmo computador.

Usa a API oficial do Holyrics (Arquivo › Configurações › API Server), documentada em
github.com/holyrics/API-Server. Duas automações, cada uma liga e desliga no Studio:

  1. PROJETAR os nomes → o Holyrics fica em papel de parede (F8) ou tela vazia (F9), para a letra não
     ficar embaixo dos nomes. Ao SAIR DA PROJEÇÃO, volta como estava (só desfaz o que nós ligamos).
  2. Entrou outra música, versículo ou vídeo no Holyrics → os nomes saem da tela sozinhos.

Regras:
  • Só conversa com o Holyrics deste PC. O token fica no banco local e nunca volta para a página.
  • Nada aqui pode travar ou atrasar a projeção: tudo roda numa thread própria, com tempo curto;
    se o Holyrics estiver fechado, a projeção segue normal.
"""

import json
import re
import threading
import time
import urllib.error
import urllib.request
from http import HTTPStatus
from urllib.parse import quote

PORTA_PADRAO = 8091
TEMPO = 1.5            # segundos por pedido (é o mesmo computador)
OLHAR_A_CADA = 1.0     # com os nomes no ar, confere o que o Holyrics está apresentando
MODOS = {"nada": None, "papel": "F8", "vazia": "F9"}

ctx = None
_no_ar = None          # função: há nomes/fundo na projeção?
_sair = None           # função: tira os nomes da projeção
_acordar = threading.Event()
_trava = threading.Lock()
_ligamos = None        # "F8"/"F9" que NÓS ligamos (e precisamos desligar)


class ErroHolyrics(Exception):
    """tipo: fechado | token | permissao | outro"""

    def __init__(self, tipo, texto):
        super().__init__(texto)
        self.tipo = tipo


# ----------------------------- Configuração -----------------------------

def config():
    try:
        c = json.loads(ctx.ler_cfg("holyrics") or "{}")
    except (ValueError, TypeError):
        c = {}
    return {"token": str(c.get("token") or ""), "porta": int(c.get("porta") or PORTA_PADRAO),
            "modo": c.get("modo") if c.get("modo") in MODOS else "nada",
            "sairQuandoMudar": bool(c.get("sairQuandoMudar"))}


def _gravar(c):
    ctx.gravar_cfg("holyrics", json.dumps(c))


# Só o que as opções usam (é o que o operador precisa marcar no Holyrics)
PERMISSOES = ["GetCurrentPresentation", "GetF8", "SetF8", "GetF9", "SetF9"]


# ----------------------------- Conversa com o Holyrics -----------------------------

def _pedir(c, acao, dados=None):
    if not c["token"]:
        raise ErroHolyrics("token", "Cole o token do Holyrics.")
    req = urllib.request.Request(
        f"http://127.0.0.1:{c['porta']}/api/{acao}?token={quote(c['token'], safe='')}",
        data=json.dumps(dados or {}).encode("utf-8"), headers={"Content-Type": "application/json"}, method="POST")
    # Sem proxy: é este computador
    abrir = urllib.request.build_opener(urllib.request.ProxyHandler({})).open
    try:
        with abrir(req, timeout=TEMPO) as r:
            corpo = r.read(512 * 1024)
    except urllib.error.HTTPError as e:
        corpo = e.read(64 * 1024)
        if not corpo:
            raise ErroHolyrics("token" if e.code in (401, 403) else "outro", f"O Holyrics recusou o pedido ({e.code}).")
    except OSError:  # URLError, tempo esgotado, conexão recusada
        raise ErroHolyrics("fechado", "O Holyrics não respondeu. Confira se ele está aberto, com o API Server "
                                      f"ligado (acesso local) na porta {c['porta']}.")
    try:
        resposta = json.loads(corpo.decode("utf-8", "replace"))
        assert isinstance(resposta, dict)
    except (ValueError, AssertionError):
        raise ErroHolyrics("outro", f"Quem respondeu na porta {c['porta']} não parece ser o Holyrics.")
    if resposta.get("status") == "ok":
        return resposta.get("data")
    erro = resposta.get("error")
    if isinstance(erro, dict) and erro.get("unauthorized_actions"):
        raise ErroHolyrics("permissao", str(erro["unauthorized_actions"])[:300])
    texto = str(erro or "")[:200]
    if re.search(r"token", texto, re.I):
        raise ErroHolyrics("token", "O Holyrics não aceitou o token. Copie de novo em API Server › Gerenciar permissões.")
    if re.search(r"unauthor|permission|denied|not allowed", texto, re.I):
        raise ErroHolyrics("permissao", acao)
    raise ErroHolyrics("outro", f"O Holyrics respondeu com erro: {texto or 'sem detalhe'}")


def situacao(testar=True):
    """Para a tela de Configurações. O token nunca é devolvido."""
    c = config()
    r = {"temToken": bool(c["token"]), "porta": c["porta"], "modo": c["modo"], "sairQuandoMudar": c["sairQuandoMudar"],
         "estado": "desligado", "texto": "Ainda não ligado.", "faltam": []}
    if not c["token"] or not testar:
        return r
    try:
        for acao in ("GetCurrentPresentation", "GetF8", "GetF9"):
            _pedir(c, acao)
        faltam = []
        try:
            # Versões 2.25+: confere todas de uma vez e, se faltar, o próprio Holyrics pede a liberação
            _pedir(c, "CheckPermissions", {"actions": ",".join(PERMISSOES)})
        except ErroHolyrics as e:
            if e.tipo == "permissao" and e.args[0] != "CheckPermissions":
                faltam = [p.strip() for p in e.args[0].split(",") if p.strip() in PERMISSOES]
        if faltam:
            raise ErroHolyrics("permissao", ",".join(faltam))
        r.update(estado="ligado", texto="Ligado ao Holyrics.")
    except ErroHolyrics as e:
        r["estado"] = e.tipo
        if e.tipo == "permissao":
            r["faltam"] = [p.strip() for p in e.args[0].split(",") if p.strip()]
            r["texto"] = "Falta liberar no Holyrics (Gerenciar permissões): " + ", ".join(r["faltam"]) + "."
        else:
            r["texto"] = str(e)
    return r


# ----------------------------- Automações -----------------------------

def avisar():
    """A projeção mudou (chamado pelo projecao.py): a thread confere na hora."""
    _acordar.set()


def _apresentando(c):
    """Identifica o que o Holyrics está mostrando (None = nada)."""
    d = _pedir(c, "GetCurrentPresentation")
    if not isinstance(d, dict):
        return None
    return "|".join(str(d.get(k) or "") for k in ("type", "id", "song_id", "name"))


def _cobrir(c):
    global _ligamos
    tecla = MODOS[c["modo"]]
    if not tecla or _ligamos:
        return
    if _pedir(c, "Get" + tecla) is True:
        return  # já estava assim: não é nosso, não desfaz depois
    _pedir(c, "Set" + tecla, {"enable": True})
    _ligamos = tecla


def _descobrir(c):
    global _ligamos
    if _ligamos:
        tecla, _ligamos = _ligamos, None
        _pedir(c, "Set" + tecla, {"enable": False})


def _rotina():
    estava = False
    base = None          # o que o Holyrics mostrava quando os nomes entraram
    avisou = ""
    while True:
        _acordar.wait(OLHAR_A_CADA if estava else None)
        _acordar.clear()
        try:
            c = config()
            agora = bool(_no_ar())
            if not c["token"] and not _ligamos:
                estava = False
                continue
            if agora and not estava:
                estava = True
                base = _apresentando(c) if c["sairQuandoMudar"] else None
                with _trava:
                    _cobrir(c)
            elif not agora and estava:
                estava = False
                with _trava:
                    _descobrir(c)
            elif agora and c["sairQuandoMudar"]:
                atual = _apresentando(c)
                if atual and atual != base:
                    ctx.registrar("Holyrics: entrou outra apresentação; os nomes saíram da projeção.")
                    _sair()
                    _acordar.set()
                base = atual
            avisou = ""
        except ErroHolyrics as e:
            if e.tipo != avisou:  # uma linha no registro, não uma por segundo
                avisou = e.tipo
                ctx.registrar(f"Holyrics: {e if e.tipo != 'permissao' else 'falta permissão para ' + str(e)}")
        except Exception as e:
            ctx.registrar(f"Holyrics: erro inesperado ({e.__class__.__name__}).")
            time.sleep(1)


def encerrar():
    """Desligando o sistema com os nomes no ar: devolve a tela do Holyrics."""
    if _ligamos:
        try:
            with _trava:
                _descobrir(config())
        except ErroHolyrics:
            pass


# ----------------------------- Rotas (só neste computador) -----------------------------

def r_ver(h):
    h.exigir_este_computador()
    h.responder_json(situacao(h.consulta().get("testar") != "0"))


def r_salvar(h):
    h.exigir_este_computador()
    dados = h.ler_json()
    c = config()
    if dados.get("desligar"):
        c["token"] = ""
    if dados.get("token"):
        t = str(dados["token"]).strip()
        if not re.fullmatch(r"[\x21-\x7e]{3,200}", t):
            raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Token inválido. Copie só o token, sem espaços.")
        c["token"] = t
    if "porta" in dados:
        try:
            porta = int(dados["porta"])
        except (TypeError, ValueError):
            porta = 0
        if not 1 <= porta <= 65535 or porta == ctx.porta():
            raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Porta inválida. No Holyrics ela aparece em API Server (o normal é 8091).")
        c["porta"] = porta
    if "modo" in dados:
        if dados["modo"] not in MODOS:
            raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Opção inválida.")
        c["modo"] = dados["modo"]
    if "sairQuandoMudar" in dados:
        c["sairQuandoMudar"] = bool(dados["sairQuandoMudar"])
    if dados.get("desligar") or ("modo" in dados and MODOS[c["modo"]] != _ligamos):
        try:
            with _trava:
                _descobrir(config())
        except ErroHolyrics:
            pass
    _gravar(c)
    avisar()
    h.responder_json(situacao())


ROTAS = {
    ("GET", "/api/projecao/holyrics"): r_ver,
    ("POST", "/api/projecao/holyrics"): r_salvar,
}


def iniciar(contexto, no_ar, sair):
    global ctx, _no_ar, _sair
    ctx, _no_ar, _sair = contexto, no_ar, sair
    threading.Thread(target=_rotina, name="holyrics", daemon=True).start()
