# =====================================================================
#  nucleo/projecao.py — Projeção de Visitantes (servidor)
#
#  • Guarda slides, nomes, estilos, fundos e preferências (dados/projecao.json)
#  • Estado "ao vivo" (o que está na tela de projeção) e comandos rápidos
#  • Tempo real para a Operação e a Projeção (SSE com dados em JSON)
#  • Biblioteca de vídeos/imagens (upload, conversão com ffmpeg, Range)
#  • Monitores, fontes, navegador de inicialização, backups e diagnóstico
#  • Gerencia a CAMADA DE PROJEÇÃO (Electron): janela transparente, sem
#    bordas, sempre por cima dos outros programas, no monitor escolhido
#
#  Tudo aqui só responde para o PRÓPRIO computador (127.0.0.1).
# =====================================================================

import base64
import copy
import json
import os
import platform
import re
import secrets
import shutil
import sys
import threading
import time
from datetime import datetime
from http import HTTPStatus
from urllib.parse import quote, unquote

from . import holyrics, sistema

ctx = None                      # preenchido por iniciar()
trava = threading.RLock()

ARQ_PROJETO = ARQ_BIBLIOTECA = PASTA_MIDIA = PASTA_BACKUPS = PASTA_CAMADA = None

# ----------------------------- Padrões -----------------------------

ESTILO_PADRAO = {
    "fonte": "Segoe UI",
    "tamanho": 84,               # px numa tela de 1080 linhas (a projeção escala sozinha)
    "tamanhoAuto": False,        # True = aumenta para preencher a tela quando há poucos nomes
    "tamanhoMax": 160,
    "tamanhoMin": 24,            # (sempre diminui sozinho para não cortar nomes)
    "negrito": True,
    "italico": False,
    "espacamentoLetras": 2,
    "alturaLinha": 1.15,
    "caixaTexto": "maiusculas",  # maiusculas | minusculas | capitalizar | normal
    "cor": "#ffffff",
    "opacidade": 100,
    "gradiente": {"ativo": False, "cor1": "#ffffff", "cor2": "#93c5fd", "angulo": 90, "animar": False, "velocidade": 6},
    "contorno": {"ativo": True, "espessura": 3, "cor": "#0a1a40"},
    "sombra": {"ativa": True, "cor": "#000000", "opacidade": 75, "desfoque": 14, "distancia": 5, "angulo": 90},
    "brilho": {"ativo": False, "cor": "#60a5fa", "intensidade": 22},
    "caixa": {"ativa": False, "cor": "#05070f", "opacidade": 60, "raio": 28, "espacamento": 44,
              "borda": False, "bordaCor": "#2563eb", "bordaEspessura": 3, "desfoque": 0},
    "alinhamento": "centro",     # texto dentro das colunas: esquerda | centro | direita
    "posicao": "centro",         # 9 posições: topo-esquerda … base-direita
    "deslocX": 0,
    "deslocY": 0,
    "margens": {"topo": 6, "base": 6, "esquerda": 5, "direita": 5},
    "colunas": {"maxPorColuna": 5, "maxColunas": 5, "distribuicao": "equilibrada", "espaco": 96,
                "larguraIgual": True},
    "espacoNomes": 8,
    # Título com aparência própria (separada da dos nomes)
    "titulo": {"escala": 100, "cor": "#93c5fd", "usarCorNomes": False, "espaco": 34, "negrito": True,
               "caixaTexto": "normal", "fonte": "", "italico": False, "espacamentoLetras": 2, "opacidade": 100,
               "gradiente": {"ativo": False, "cor1": "#ffffff", "cor2": "#93c5fd", "angulo": 90, "animar": False,
                             "velocidade": 6},
               "efeitosProprios": False,
               "contorno": {"ativo": True, "espessura": 3, "cor": "#0a1a40"},
               "sombra": {"ativa": True, "cor": "#000000", "opacidade": 75, "desfoque": 14, "distancia": 5,
                          "angulo": 90},
               "brilho": {"ativo": False, "cor": "#60a5fa", "intensidade": 22},
               "animacaoContinua": {"tipo": "nenhuma", "velocidade": 3, "intensidade": 40}},
    "animacao": {"tipo": "suave", "duracao": 600},
    # Animação contínua (enquanto está na tela): flutuar, pulsar, piscar, brilhar, balançar, onda
    "animacaoContinua": {"tipo": "nenhuma", "velocidade": 3, "intensidade": 40},
}

FUNDO_PADRAO = {
    "tipo": "transparente",      # transparente | cor | gradiente | midia
    "cor": "#05070f",
    "gradiente": {"cor1": "#05070f", "cor2": "#1d4ed8", "angulo": 135, "animar": False, "velocidade": 10},
    "midia": None,               # id da biblioteca
    "ajuste": "cover",           # cover | contain | fill
    "posX": 50, "posY": 50, "zoom": 100,
    "escurecer": 30, "corSobreposicao": "#000000",
    "opacidade": 100,
    "repeticao": "normal",       # normal (volta ao início) | vaivem (ida e volta: no fim, toca de trás pra frente)
}

ATALHOS_PADRAO = {
    "projetar": "F5", "alternar": "F6", "pausarVideo": "F7", "limpar": "F8",
    "abrirFecharTela": "F9", "telaCheia": "F10", "anterior": "PageUp", "proximo": "PageDown",
    "enviar": "Ctrl+Enter",
    # Ações separadas (sem tecla de fábrica). A mesma tecla pode ir em várias ações:
    # cada toque faz a próxima que fizer sentido (ex.: Ocultar texto ↔ Mostrar texto).
    "ocultar": "", "mostrar": "", "pausar": "", "retomar": "", "mudo": "",
}

PREFS_PADRAO = {
    "atualizacao": "instantanea",   # instantanea | confirmar
    "proporcao": "auto",            # auto | 16:9 | 16:10 | 4:3 | 21:9 | 9:16
    "monitor": None,                # {chave, rotulo, x, y, largura, altura, principal, indice}
    "modoJanela": False,            # True = janela de teste (não tela cheia)
    "atalhos": dict(ATALHOS_PADRAO),
    "atalhosGlobais": False,        # atalhos funcionam com outro programa em foco (camada)
    "desligarAoFechar": False,
    "confirmarLimpar": False,
    "reproducao": {"pausado": False, "volume": 0, "mudo": True},
    "abrirProjecaoAoIniciar": False,
    "marcacaoJanela": False,        # contorno tracejado na janela de teste
    "paineisTrancados": False,      # trava a posição/tamanho dos painéis da Operação
    "layout": {},                   # ordem e tamanho dos painéis (livre)
}

# Pré-slide: outro slide (de "abertura") que aparece por alguns segundos antes deste.
# A abertura é um slide completo: texto ou em branco, fundo próprio (vídeo, loop…), aparência.
PRE_PADRAO = {"ativo": False, "slideId": None, "duracao": 5}

NOMES_EXEMPLO = ["João", "Maria", "Pedro", "Ana", "Carlos", "Lucas", "Juliana", "Rafael"]


def novo_id(prefixo=""):
    return prefixo + secrets.token_hex(5)


def slide_padrao(nome="Novo slide", nomes=None, recepcao=None):
    return {
        "id": novo_id("s"), "nome": nome, "titulo": "Sejam bem-vindos!", "mostrarTitulo": True,
        "nomes": [{"id": novo_id("n"), "texto": t, "oculto": False, "cor": None, "origem": None}
                  for t in (nomes or [])],
        "estiloProprio": False, "estilo": None, "recepcao": recepcao, "ignorados": [],
        "pre": copy.deepcopy(PRE_PADRAO), "tipo": "normal", "fundoProprio": False, "fundo": None,
    }


def projeto_inicial():
    exemplo = slide_padrao("Exemplo", NOMES_EXEMPLO)
    hoje = slide_padrao("Visitantes de hoje (recepção)", [], {"modo": "auto"})
    return {
        "formato": "projecao-visitantes", "versao": 1,
        "slides": [exemplo, hoje], "slideAtual": exemplo["id"],
        "estilo": copy.deepcopy(ESTILO_PADRAO), "fundo": copy.deepcopy(FUNDO_PADRAO),
        "prefs": copy.deepcopy(PREFS_PADRAO), "listasSalvas": [],
    }


# ----------------------------- Validação (mescla com os padrões) -----------------------------

def mesclar(padrao, valor):
    """Completa 'valor' com 'padrao' (mesmos tipos). Chaves desconhecidas são descartadas."""
    if isinstance(padrao, dict):
        if not isinstance(valor, dict):
            return copy.deepcopy(padrao)
        return {k: mesclar(v, valor.get(k, v)) for k, v in padrao.items()}
    if isinstance(padrao, bool):
        return valor if isinstance(valor, bool) else padrao
    if isinstance(padrao, (int, float)):
        if isinstance(valor, bool) or not isinstance(valor, (int, float)):
            return padrao
        return valor
    if isinstance(padrao, str):
        return valor[:200] if isinstance(valor, str) else padrao
    if padrao is None:
        return valor if valor is None or isinstance(valor, (dict, str, int, float)) else None
    return valor


def _texto(v, limite):
    return " ".join(str(v or "").split())[:limite]


def normalizar_slide(s):
    if not isinstance(s, dict):
        return None
    nomes = []
    for n in (s.get("nomes") or [])[:600]:
        if not isinstance(n, dict):
            continue
        texto = _texto(n.get("texto"), 120)
        if not texto:
            continue
        cor = n.get("cor") if isinstance(n.get("cor"), str) and re.match(r"^#[0-9a-fA-F]{6}$", n.get("cor")) else None
        nomes.append({"id": str(n.get("id") or novo_id("n"))[:40], "texto": texto, "oculto": bool(n.get("oculto")),
                      "cor": cor, "origem": (str(n["origem"])[:60] if n.get("origem") else None)})
    rec = s.get("recepcao")
    if isinstance(rec, dict) and rec.get("modo") in ("auto", "lista"):
        rec = {"modo": rec["modo"], "tipo": str(rec.get("tipo") or "")[:10], "culto": _texto(rec.get("culto"), 60),
               "data": str(rec.get("data") or "")[:10]}
        if rec["modo"] == "auto":
            rec = {"modo": "auto"}
    else:
        rec = None
    estilo = mesclar(ESTILO_PADRAO, s.get("estilo")) if isinstance(s.get("estilo"), dict) else None
    ignorados = [str(x)[:60] for x in (s.get("ignorados") or [])[:2000] if x] if rec else []
    return {
        "id": str(s.get("id") or novo_id("s"))[:40], "nome": _texto(s.get("nome"), 80) or "Slide",
        "titulo": str(s.get("titulo") or "")[:160], "mostrarTitulo": bool(s.get("mostrarTitulo", True)),
        "nomes": nomes, "estiloProprio": bool(s.get("estiloProprio")) and estilo is not None,
        "estilo": estilo, "recepcao": rec, "ignorados": ignorados,
        # Nomes que saem do slide na próxima projeção (ligou a recepção com "excluir os atuais" com o slide no ar)
        "removerNaProxima": [str(x)[:40] for x in (s.get("removerNaProxima") or [])[:2000] if x],
        "pre": normalizar_pre(s.get("pre")),
        "tipo": "abertura" if s.get("tipo") == "abertura" else "normal",
        "fundoProprio": bool(s.get("fundoProprio")) and isinstance(s.get("fundo"), dict),
        "fundo": normalizar_fundo(s.get("fundo")) if isinstance(s.get("fundo"), dict) else None,
        "_preAntigo": s.get("pre") if isinstance(s.get("pre"), dict) and s["pre"].get("texto") is not None
        and not s["pre"].get("slideId") else None,
    }


def normalizar_pre(p):
    p = p if isinstance(p, dict) else {}
    try:
        duracao = int(float(p.get("duracao") or 5))
    except (TypeError, ValueError):
        duracao = 5
    return {"ativo": bool(p.get("ativo")), "slideId": str(p["slideId"])[:40] if p.get("slideId") else None,
            "duracao": max(1, min(120, duracao))}


def normalizar_fundo(f):
    fundo = mesclar(FUNDO_PADRAO, f)
    if fundo.get("midia") is not None and not isinstance(fundo["midia"], str):
        fundo["midia"] = None
    return fundo


def normalizar_projeto(p):
    if not isinstance(p, dict):
        raise ValueError("Arquivo inválido.")
    slides = [x for x in (normalizar_slide(s) for s in (p.get("slides") or [])[:200]) if x]
    vistos = set()
    for s in slides:  # ids únicos
        if s["id"] in vistos:
            s["id"] = novo_id("s")
        vistos.add(s["id"])
    if not slides:
        slides = [slide_padrao("Visitantes")]
    # Pré-slides da versão anterior (texto simples) viram um slide de abertura de verdade
    for s in list(slides):
        antigo = s.pop("_preAntigo", None)
        if antigo and antigo.get("ativo"):
            linhas = [t for t in str(antigo.get("subtexto") or "").split("\n") if t.strip()]
            ab = slide_padrao(f"Abertura · {s['nome']}"[:80], linhas)
            ab["titulo"] = str(antigo.get("texto") or "")[:160]
            ab["mostrarTitulo"] = bool(ab["titulo"])
            ab["tipo"] = "abertura"
            slides.insert(slides.index(s), ab)
            s["pre"] = {"ativo": True, "slideId": ab["id"], "duracao": normalizar_pre(antigo)["duracao"]}
    ids = {s["id"] for s in slides}
    for s in slides:
        if s["pre"].get("slideId") not in ids or s["pre"].get("slideId") == s["id"]:
            s["pre"]["slideId"] = None
    atual = p.get("slideAtual") if any(s["id"] == p.get("slideAtual") for s in slides) else slides[0]["id"]
    prefs = mesclar(PREFS_PADRAO, p.get("prefs"))
    at = p.get("prefs", {}).get("atalhos") if isinstance(p.get("prefs"), dict) else None
    if isinstance(at, dict):  # atalhos: aceita vazio (= desativado)
        at = dict(at)
        if "abrirFecharTela" not in at:  # versões antigas: a tecla de "Reabrir tela" passa para "Abrir/fechar tela"
            at["abrirFecharTela"] = at.get("reabrir", ATALHOS_PADRAO["abrirFecharTela"])
        # Ações novas que ainda não existiam na versão salva ganham a tecla de fábrica
        for k, v in ATALHOS_PADRAO.items():
            if k not in at:
                at[k] = v
        prefs["atalhos"] = {k: (str(at.get(k)) if at.get(k) else "")[:40] for k in ATALHOS_PADRAO}
    lay = (p.get("prefs") or {}).get("layout") if isinstance(p.get("prefs"), dict) else None
    prefs["layout"] = lay if isinstance(lay, dict) and len(json.dumps(lay)) < 4000 else {}
    mon = (p.get("prefs") or {}).get("monitor") if isinstance(p.get("prefs"), dict) else None
    prefs["monitor"] = mon if isinstance(mon, dict) else None
    if prefs["atualizacao"] not in ("instantanea", "confirmar"):
        prefs["atualizacao"] = "instantanea"
    listas = []
    for l in (p.get("listasSalvas") or [])[:100]:
        if isinstance(l, dict) and isinstance(l.get("nomes"), list):
            listas.append({"id": str(l.get("id") or novo_id("l"))[:40], "nome": _texto(l.get("nome"), 80) or "Lista",
                           "nomes": [_texto(n, 120) for n in l["nomes"][:600] if _texto(n, 120)],
                           "criadaEm": str(l.get("criadaEm") or "")[:40]})
    fundo = normalizar_fundo(p.get("fundo"))
    return {
        "formato": "projecao-visitantes", "versao": 1, "slides": slides, "slideAtual": atual,
        "estilo": mesclar(ESTILO_PADRAO, p.get("estilo")), "fundo": fundo, "prefs": prefs, "listasSalvas": listas,
    }


# ----------------------------- Estado -----------------------------

projeto = None
rev_projeto = 0
biblioteca = []                 # [{id, nome, arquivo, tipo, tamanho, criadoEm, compativel, estado, erro}]
aovivo = {"visivel": False, "conteudo": None, "rev": 0, "pendente": False, "nomesBase": [], "aguardando": 0}
janela = {"aberta": False, "identificar": 0, "rev": 0}
camada = {"conectada": False, "ultimoPing": 0, "pid": None, "tela": None, "versao": None,
          "instalando": False, "erroInstalacao": "", "modo": None, "aviso": ""}
telas_camada = {"lista": None, "quando": 0}
operador = {"ultimoPing": 0, "saiu": False}
_sujo = False
_proc_camada = None
_proc_navegador = None
_proc_instalacao = None


def gravar_json(caminho, dados):
    tmp = caminho + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False, indent=1)
    for tentativa in range(5):
        try:
            os.replace(tmp, caminho)
            return
        except PermissionError:  # antivírus/indexador segurando o arquivo
            time.sleep(0.15 * (tentativa + 1))
    os.replace(tmp, caminho)


def ler_json(caminho):
    with open(caminho, "r", encoding="utf-8") as f:
        return json.load(f)


def marcar_sujo():
    global _sujo
    _sujo = True


def salvar_agora():
    global _sujo
    with trava:
        if not _sujo:
            return
        dados_p = copy.deepcopy(projeto)
        dados_b = copy.deepcopy(biblioteca)
        _sujo = False
    try:
        gravar_json(ARQ_PROJETO, dados_p)
        gravar_json(ARQ_BIBLIOTECA, dados_b)
    except OSError as e:
        ctx.registrar(f"Projeção: não salvou ({e}). Nova tentativa em instantes.")
        marcar_sujo()


def salvar_ja():
    """Grava agora o que está na memória (antes de juntar um backup no disco)."""
    marcar_sujo()
    salvar_agora()


def recarregar():
    """Lê de novo slides e biblioteca do disco (depois de recuperar um backup) e avisa as telas."""
    global rev_projeto
    with trava:
        carregar()
        rev_projeto += 1
        marcar_sujo()
    publicar_projeto("recuperar")
    canal.publicar({"tipo": "midia"})
    verificar_vaivem()
    atualizar_aovivo_por_edicao()


def rotina_de_salvamento():
    while True:
        time.sleep(0.5)
        try:
            salvar_agora()
        except Exception as e:  # nunca deixa a rotina morrer
            ctx.registrar(f"Projeção: erro ao salvar: {e}")


def fazer_backup(motivo="auto"):
    if not os.path.isfile(ARQ_PROJETO):
        return None
    nome = f"projecao-{datetime.now():%Y-%m-%d_%H-%M-%S}-{motivo}.json"
    destino = os.path.join(PASTA_BACKUPS, nome)
    try:
        shutil.copy2(ARQ_PROJETO, destino)
    except OSError:
        return None
    antigos = sorted(f for f in os.listdir(PASTA_BACKUPS) if f.endswith(".json"))
    for f in antigos[:-30]:  # guarda os 30 mais recentes
        try:
            os.remove(os.path.join(PASTA_BACKUPS, f))
        except OSError:
            pass
    return nome


def carregar():
    global projeto, biblioteca
    if os.path.isfile(ARQ_PROJETO):
        try:
            projeto = normalizar_projeto(ler_json(ARQ_PROJETO))
        except Exception as e:
            ctx.registrar(f"Projeção: projecao.json com problema ({e}). Tentando o backup mais recente.")
            projeto = None
            for f in sorted(os.listdir(PASTA_BACKUPS), reverse=True):
                try:
                    projeto = normalizar_projeto(ler_json(os.path.join(PASTA_BACKUPS, f)))
                    ctx.registrar(f"Projeção: restaurado do backup {f}.")
                    break
                except Exception:
                    continue
    if projeto is None:
        projeto = projeto_inicial()
        marcar_sujo()
    if os.path.isfile(ARQ_BIBLIOTECA):
        try:
            biblioteca = [m for m in ler_json(ARQ_BIBLIOTECA) if isinstance(m, dict)
                          and os.path.isfile(os.path.join(PASTA_MIDIA, m.get("arquivo", "")))]
        except Exception:
            biblioteca = []
    for m in biblioteca:  # conversões interrompidas
        if m.get("estado") == "convertendo":
            m["estado"], m["erro"] = "erro", "A conversão foi interrompida. Tente de novo."
        if m.get("reverso") and not os.path.isfile(os.path.join(PASTA_MIDIA, m["reverso"])):
            m["reverso"] = None
        if m.get("estadoReverso") == "preparando":
            m["estadoReverso"] = None
    # Arquivos copiados para a pasta da biblioteca por fora do sistema também entram
    conhecidos = {m["arquivo"] for m in biblioteca} | {m.get("reverso") for m in biblioteca if m.get("reverso")}
    for arq in sorted(os.listdir(PASTA_MIDIA)):
        if arq not in conhecidos and tipo_midia(arq) and not arq.endswith(".parcial"):
            biblioteca.append(item_midia(arq, arq))
            marcar_sujo()


# ----------------------------- Tempo real (SSE) -----------------------------

class Canal:
    def __init__(self):
        self.cond = threading.Condition()
        self.eventos = []
        self.versao = 0

    def publicar(self, dados):
        texto = json.dumps(dados, ensure_ascii=False)
        with self.cond:
            self.versao += 1
            self.eventos.append((self.versao, dados.get("tipo"), texto))
            del self.eventos[:-200]
            self.cond.notify_all()

    def transmitir(self, h, tipos=None, valido=None):
        """tipos: só estes eventos (link da tela); valido(): False encerra a conexão (link revogado)."""
        h.send_response(HTTPStatus.OK)
        h.send_header("Content-Type", "text/event-stream; charset=utf-8")
        h.send_header("Cache-Control", "no-store")
        h.send_header("Connection", "keep-alive")
        h.end_headers()
        h.close_connection = True
        vista = self.versao
        try:
            h.wfile.write(b"retry: 1500\ndata: {\"tipo\":\"conectado\"}\n\n")
            h.wfile.flush()
            while True:
                with self.cond:
                    self.cond.wait_for(lambda: self.versao != vista, timeout=15)
                    novos = [t for v, tipo, t in self.eventos if v > vista and (tipos is None or tipo in tipos)]
                    vista = self.versao
                if valido and not valido():
                    break
                if novos:
                    for t in novos:
                        h.wfile.write(f"data: {t}\n\n".encode("utf-8"))
                else:
                    h.wfile.write(b": ping\n\n")
                h.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass


canal = Canal()


def publicar_aovivo():
    aovivo["agora"] = time.time() * 1000
    canal.publicar({"tipo": "aovivo", "aovivo": aovivo})


def publicar_projeto(origem="servidor"):
    canal.publicar({"tipo": "projeto", "rev": rev_projeto, "origem": origem})


def publicar_camada():
    canal.publicar({"tipo": "camada", "camada": estado_camada()})


def publicar_janela():
    janela["rev"] += 1
    canal.publicar({"tipo": "janela", "janela": dados_janela()})


# ----------------------------- Biblioteca de mídia -----------------------------

EXT_VIDEO_OK = {".mp4", ".webm", ".m4v", ".ogv", ".ogg"}
EXT_VIDEO_TALVEZ = {".mov"}
EXT_VIDEO_CONVERTER = {".mkv", ".avi", ".wmv", ".mpg", ".mpeg", ".flv", ".3gp", ".ts", ".m2ts", ".mts", ".vob"}
EXT_IMAGEM = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif"}
TIPOS_MIME = {
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".ogg": "video/ogg",
    ".mov": "video/quicktime", ".mkv": "video/x-matroska", ".avi": "video/x-msvideo", ".wmv": "video/x-ms-wmv",
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
    ".bmp": "image/bmp", ".avif": "image/avif",
}


def tipo_midia(arquivo):
    ext = os.path.splitext(arquivo)[1].lower()
    if ext in EXT_IMAGEM:
        return "imagem"
    if ext in EXT_VIDEO_OK | EXT_VIDEO_TALVEZ | EXT_VIDEO_CONVERTER:
        return "video"
    return None


def item_midia(arquivo, nome):
    ext = os.path.splitext(arquivo)[1].lower()
    caminho = os.path.join(PASTA_MIDIA, arquivo)
    return {
        "id": novo_id("m"), "nome": nome[:120], "arquivo": arquivo, "tipo": tipo_midia(arquivo),
        "tamanho": os.path.getsize(caminho) if os.path.isfile(caminho) else 0,
        "criadoEm": datetime.now().isoformat(timespec="seconds"),
        "compativel": "sim" if ext in EXT_VIDEO_OK | EXT_IMAGEM else ("talvez" if ext in EXT_VIDEO_TALVEZ else "nao"),
        "estado": "pronto", "erro": "", "reverso": None, "estadoReverso": None,
    }


def midia_por_id(mid):
    return next((m for m in biblioteca if m["id"] == mid), None)


def url_midia(m):
    return "/biblioteca/" + quote(m["arquivo"])


def nome_seguro(nome):
    base, ext = os.path.splitext(os.path.basename(nome))
    base = re.sub(r"[^\w\-. ]+", "", base, flags=re.UNICODE).strip(" .")[:60] or "midia"
    return base, ext.lower()[:6]


def receber_upload(h):
    h.exigir_este_computador()
    nome = unquote(h.consulta().get("nome") or "")
    base, ext = nome_seguro(nome)
    if not tipo_midia("x" + ext):
        h.close_connection = True
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, f"Formato {ext or '(sem extensão)'} não é aceito. "
                             "Use vídeos (MP4, WEBM, MOV, MKV, AVI, WMV…) ou imagens (PNG, JPG, WEBP…).")
    try:
        tamanho = int(h.headers.get("Content-Length") or 0)
    except ValueError:
        tamanho = 0
    if tamanho <= 0:
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Arquivo vazio.")
    livre = shutil.disk_usage(PASTA_MIDIA).free
    if tamanho > livre - 200 * 1024 * 1024:
        h.close_connection = True
        raise ctx.ErroPedido(HTTPStatus.INSUFFICIENT_STORAGE, "Pouco espaço no disco para guardar este arquivo.")
    arquivo = f"{base}-{secrets.token_hex(3)}{ext}"
    destino = os.path.join(PASTA_MIDIA, arquivo)
    parcial = destino + ".parcial"
    restante = tamanho
    try:
        with open(parcial, "wb") as f:
            while restante > 0:
                bloco = h.rfile.read(min(1024 * 1024, restante))
                if not bloco:
                    break
                f.write(bloco)
                restante -= len(bloco)
        if restante:
            raise OSError("envio interrompido")
        os.replace(parcial, destino)
    except OSError as e:
        try:
            os.remove(parcial)
        except OSError:
            pass
        h.close_connection = True
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, f"O arquivo não chegou inteiro ({e}). Tente de novo.")
    item = item_midia(arquivo, base + ext)
    with trava:
        biblioteca.append(item)
        marcar_sujo()
    ctx.registrar(f"Projeção: mídia importada: {item['nome']} ({tamanho // 1024} KB).")
    canal.publicar({"tipo": "midia"})
    if item["compativel"] == "nao" and sistema.achar_ffmpeg(ctx.PASTA):
        converter_midia(item["id"])
    h.responder_json(item, HTTPStatus.CREATED)


def converter_midia(mid):
    ffmpeg = sistema.achar_ffmpeg(ctx.PASTA)
    with trava:
        m = midia_por_id(mid)
        if not m or m["tipo"] != "video" or m.get("estado") == "convertendo":
            return False
        if not ffmpeg:
            m["estado"], m["erro"] = "erro", "Conversor ffmpeg não encontrado (veja o LEIA-ME)."
            marcar_sujo()
            return False
        m["estado"], m["erro"] = "convertendo", ""
        marcar_sujo()
    canal.publicar({"tipo": "midia"})

    def trabalho():
        origem = os.path.join(PASTA_MIDIA, m["arquivo"])
        base = os.path.splitext(m["arquivo"])[0]
        novo = f"{base}-conv.mp4"
        destino = os.path.join(PASTA_MIDIA, novo)
        log = os.path.join(ctx.PASTA_DADOS, "conversao.log")
        try:
            with open(log, "a", encoding="utf-8", errors="replace") as saida:
                p = sistema.iniciar_escondido(
                    [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", origem, "-c:v", "libx264",
                     "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
                     "-movflags", "+faststart", destino], saida=saida)
                ok = p.wait() == 0 and os.path.isfile(destino) and os.path.getsize(destino) > 0
        except OSError as e:
            ok = False
            ctx.registrar(f"Projeção: conversão falhou: {e}")
        with trava:
            if ok:
                try:
                    os.remove(origem)
                except OSError:
                    pass
                m.update({"arquivo": novo, "nome": os.path.splitext(m["nome"])[0] + ".mp4", "compativel": "sim",
                          "estado": "pronto", "erro": "", "tamanho": os.path.getsize(destino),
                          "reverso": None, "estadoReverso": None})
            else:
                m["estado"], m["erro"] = "erro", "Não foi possível converter este vídeo (detalhes em dados/conversao.log)."
            marcar_sujo()
        ctx.registrar(f"Projeção: conversão de {m['nome']}: {'concluída' if ok else 'falhou'}.")
        canal.publicar({"tipo": "midia"})
        if ok:
            atualizar_aovivo_por_edicao()
            verificar_vaivem()

    threading.Thread(target=trabalho, daemon=True).start()
    return True


def preparar_reverso(mid):
    """Cria uma cópia do vídeo de trás pra frente (para a repetição "ida e volta" ficar lisa).
    Feito em pedaços de 2 s, para não usar muita memória com vídeos longos."""
    ffmpeg = sistema.achar_ffmpeg(ctx.PASTA)
    with trava:
        m = midia_por_id(mid)
        if not ffmpeg or not m or m["tipo"] != "video" or m.get("estado") != "pronto" \
                or m.get("reverso") or m.get("estadoReverso") in ("preparando", "erro"):
            return False
        m["estadoReverso"] = "preparando"
        marcar_sujo()
    canal.publicar({"tipo": "midia"})

    def trabalho():
        import tempfile
        origem = os.path.join(PASTA_MIDIA, m["arquivo"])
        final = os.path.splitext(m["arquivo"])[0] + "-volta.mp4"
        destino = os.path.join(PASTA_MIDIA, final)
        log = open(os.path.join(ctx.PASTA_DADOS, "conversao.log"), "a", encoding="utf-8", errors="replace")
        video = ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"]
        ok = False
        try:
            with tempfile.TemporaryDirectory(dir=ctx.PASTA_DADOS) as tmp:
                def rodar(args):
                    p = sistema.iniciar_escondido([ffmpeg, "-y", "-hide_banner", "-loglevel", "error"] + args, saida=log)
                    return p.wait() == 0
                ok = rodar(["-i", origem] + video + ["-force_key_frames", "expr:gte(t,n_forced*2)", "-f", "segment",
                                                     "-segment_time", "2", "-reset_timestamps", "1",
                                                     os.path.join(tmp, "ida%05d.mp4")])
                pedacos = sorted(f for f in os.listdir(tmp) if f.startswith("ida"))
                for nome in pedacos:
                    if not ok:
                        break
                    ok = rodar(["-i", os.path.join(tmp, nome), "-vf", "reverse"] + video +
                               [os.path.join(tmp, nome.replace("ida", "volta"))])
                if ok and pedacos:
                    lista = os.path.join(tmp, "lista.txt")
                    with open(lista, "w", encoding="utf-8") as f:
                        for nome in reversed(pedacos):
                            caminho = os.path.join(tmp, nome.replace("ida", "volta")).replace("\\", "/").replace("'", "'\\''")
                            f.write(f"file '{caminho}'\n")
                    ok = rodar(["-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", "-movflags", "+faststart", destino])
                ok = ok and bool(pedacos) and os.path.isfile(destino) and os.path.getsize(destino) > 0
        except OSError as e:
            ok = False
            ctx.registrar(f"Projeção: ida e volta falhou: {e}")
        finally:
            log.close()
        with trava:
            if ok and midia_por_id(mid):
                m["reverso"], m["estadoReverso"] = final, "pronto"
            else:
                m["estadoReverso"] = "erro"
                try:
                    os.remove(destino)
                except OSError:
                    pass
            marcar_sujo()
        ctx.registrar(f"Projeção: ida e volta de {m['nome']}: {'pronta' if ok else 'falhou'}.")
        canal.publicar({"tipo": "midia"})
        atualizar_aovivo_por_edicao()

    threading.Thread(target=trabalho, daemon=True).start()
    return True


def todos_os_fundos():
    return [projeto["fundo"]] + [s["fundo"] for s in projeto["slides"] if s.get("fundoProprio") and s.get("fundo")]


def verificar_vaivem():
    """Fundo em "ida e volta" com vídeo ainda sem a cópia invertida: prepara (se houver ffmpeg)."""
    for f in todos_os_fundos():
        if f.get("tipo") == "midia" and f.get("repeticao") == "vaivem" and f.get("midia"):
            preparar_reverso(f["midia"])


def servir_discreto(h, caminho):
    """GET /tela-m/<nome em base64url>: a mesma mídia, mas sem ".mp4" no endereço e sem tipo de vídeo
    na resposta. Gerenciadores de download (IDM etc.) não reconhecem como vídeo e não mostram o
    painel "Baixar este vídeo" por cima da projeção. O navegador toca normalmente (ele mesmo detecta)."""
    codigo = caminho[len("/tela-m/"):]
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,400}", codigo):
        return h.erro(HTTPStatus.NOT_FOUND, "Arquivo não encontrado.")
    try:
        arquivo = base64.urlsafe_b64decode(codigo + "=" * (-len(codigo) % 4)).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return h.erro(HTTPStatus.NOT_FOUND, "Arquivo não encontrado.")
    return servir_biblioteca(h, "/biblioteca/" + quote(arquivo), discreto=True)


def servir_biblioteca(h, caminho, discreto=False):
    """GET /biblioteca/<arquivo> com suporte a Range (o vídeo pode repetir e avançar sem travar)."""
    arquivo = unquote(caminho[len("/biblioteca/"):])
    if "/" in arquivo or "\\" in arquivo or arquivo.startswith(".") or not tipo_midia(arquivo):
        return h.erro(HTTPStatus.NOT_FOUND, "Arquivo não encontrado.")
    real = os.path.join(PASTA_MIDIA, arquivo)
    if not os.path.isfile(real):
        return h.erro(HTTPStatus.NOT_FOUND, "Arquivo não encontrado.")
    tamanho = os.path.getsize(real)
    tipo = "application/octet-stream" if discreto else TIPOS_MIME.get(os.path.splitext(arquivo)[1].lower(), "application/octet-stream")
    inicio, fim = 0, tamanho - 1
    faixa = h.headers.get("Range")
    parcial = False
    if faixa:
        m = re.match(r"bytes=(\d*)-(\d*)$", faixa.strip())
        if m:
            a, b = m.groups()
            if a == "" and b:
                inicio = max(0, tamanho - int(b))
            else:
                inicio = int(a or 0)
                if b:
                    fim = min(int(b), tamanho - 1)
            if inicio >= tamanho or inicio > fim:
                h.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                h.send_header("Content-Range", f"bytes */{tamanho}")
                h.send_header("Content-Length", "0")
                h.end_headers()
                return
            parcial = True
    comprimento = fim - inicio + 1
    h.send_response(HTTPStatus.PARTIAL_CONTENT if parcial else HTTPStatus.OK)
    h.send_header("Content-Type", tipo)
    h.send_header("Accept-Ranges", "bytes")
    h.send_header("Content-Length", str(comprimento))
    h.send_header("Cache-Control", "no-store" if discreto else "max-age=3600")
    if parcial:
        h.send_header("Content-Range", f"bytes {inicio}-{fim}/{tamanho}")
    h.end_headers()
    if h.command == "HEAD":
        return
    try:
        with open(real, "rb") as f:
            f.seek(inicio)
            restante = comprimento
            while restante > 0:
                bloco = f.read(min(256 * 1024, restante))
                if not bloco:
                    break
                h.wfile.write(bloco)
                restante -= len(bloco)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
        h.close_connection = True


# ----------------------------- Ao vivo -----------------------------

def slide_por_id(sid):
    return next((s for s in projeto["slides"] if s["id"] == sid), None)


def fundo_do_slide(slide):
    return slide["fundo"] if slide.get("fundoProprio") and slide.get("fundo") else projeto["fundo"]


def fundo_resolvido(base=None):
    f = copy.deepcopy(base or projeto["fundo"])
    f["url"], f["midiaTipo"], f["urlReverso"] = None, None, None
    if f["tipo"] == "midia":
        m = midia_por_id(f.get("midia"))
        if m and m.get("estado") == "pronto":
            f["url"], f["midiaTipo"] = url_midia(m), m["tipo"]
            if m.get("reverso") and f.get("repeticao") == "vaivem":
                f["urlReverso"] = "/biblioteca/" + quote(m["reverso"])
        else:
            f["tipo"] = "transparente"
    return f


def montar_conteudo(slide, com_pre=True):
    estilo = slide["estilo"] if slide.get("estiloProprio") and slide.get("estilo") else projeto["estilo"]
    conteudo = {
        "slideId": slide["id"], "slideNome": slide["nome"],
        "titulo": slide["titulo"] if slide.get("mostrarTitulo") else "",
        "nomes": [{"id": n["id"], "texto": n["texto"], "cor": n.get("cor")} for n in slide["nomes"]
                  if not n.get("oculto") and n["id"] not in set(slide.get("removerNaProxima") or [])],
        "estilo": copy.deepcopy(estilo), "fundo": fundo_resolvido(fundo_do_slide(slide)), "pre": None,
    }
    pre = slide.get("pre") or {}
    abertura = slide_por_id(pre.get("slideId")) if com_pre and pre.get("ativo") else None
    if abertura and abertura["id"] != slide["id"]:
        conteudo["pre"] = {**montar_conteudo(abertura, com_pre=False), "duracao": pre.get("duracao", 5)}
    return conteudo


def nova_projecao(slide):
    """Um slide acabou de ir para o ar: novo id de projeção (o pré-slide, se houver, toca de novo).
    Guarda quais nomes estavam no slide: os que a recepção mandar DEPOIS só entram na próxima projeção."""
    global rev_projeto
    if slide.get("removerNaProxima"):
        # Agora sim: os nomes antigos saem e os da recepção entram
        tirar = set(slide["removerNaProxima"])
        slide["nomes"] = [n for n in slide["nomes"] if n["id"] not in tirar]
        slide["removerNaProxima"] = []
        rev_projeto += 1
        marcar_sujo()
        publicar_projeto("servidor")
    aovivo["conteudo"] = montar_conteudo(slide)
    aovivo["projecaoId"] = novo_id("p")
    aovivo["inicio"] = time.time() * 1000
    aovivo["nomesBase"] = [n["id"] for n in slide["nomes"]]
    aovivo["aguardando"] = 0


def conteudo_vivo(slide):
    """O que vai para o ar ao editar o slide que já está projetando: tudo, menos os nomes que a
    recepção mandou depois que ele foi projetado (esses entram na próxima projeção dele)."""
    c = montar_conteudo(slide)
    viva = aovivo.get("conteudo")
    if not viva or viva.get("slideId") != slide["id"]:
        return c
    base = set(aovivo.get("nomesBase") or [])
    sair = set(slide.get("removerNaProxima") or [])
    c["nomes"] = [{"id": n["id"], "texto": n["texto"], "cor": n.get("cor")} for n in slide["nomes"]
                  if not n.get("oculto")
                  and (n["id"] in base if (n.get("origem") or n["id"] in sair) else True)]
    return c


def contar_aguardando():
    """Quantos nomes da recepção estão esperando a próxima projeção do slide no ar."""
    viva = aovivo.get("conteudo")
    s = slide_por_id(viva["slideId"]) if viva else None
    if not s:
        return 0
    base = set(aovivo.get("nomesBase") or [])
    return sum(1 for n in s["nomes"] if n.get("origem") and n["id"] not in base and not n.get("oculto"))


def calcular_pendente():
    c = aovivo.get("conteudo")
    if not c:
        return False
    s = slide_por_id(c["slideId"])
    return bool(s) and conteudo_vivo(s) != c


def mudou_aovivo():
    aovivo["rev"] += 1
    aovivo["pendente"] = calcular_pendente()
    aovivo["aguardando"] = contar_aguardando()
    aovivo["reproducao"] = copy.deepcopy(projeto["prefs"]["reproducao"])
    publicar_aovivo()
    holyrics.avisar()


def atualizar_aovivo_por_edicao():
    """Depois de editar: no modo instantâneo, a projeção acompanha; senão, marca 'pendente'."""
    with trava:
        c = aovivo.get("conteudo")
        if c and projeto["prefs"]["atualizacao"] == "instantanea":
            s = slide_por_id(c["slideId"])
            if s:
                novo = conteudo_vivo(s)
                if novo != c:
                    aovivo["conteudo"] = novo
                    mudou_aovivo()
                    return
        pend = calcular_pendente()
        if pend != aovivo.get("pendente") or contar_aguardando() != aovivo.get("aguardando", 0):
            mudou_aovivo()


ultima_da_tecla = {}  # tecla -> índice da última ação feita por ela


def acao_faz_sentido(acao):
    """Para teclas com várias ações: esta ação muda alguma coisa agora?"""
    c = aovivo.get("conteudo")
    no_ar = bool(c)
    rep = projeto["prefs"]["reproducao"]
    if acao == "projetar":
        return (not no_ar or c.get("slideId") != projeto["slideAtual"] or bool(aovivo.get("pendente"))
                or bool(aovivo.get("aguardando")))
    if acao in ("limpar", "projetarOuSair"):
        return no_ar if acao == "limpar" else True
    if acao == "ocultar":
        return no_ar and aovivo.get("visivel")
    if acao == "mostrar":
        return not (no_ar and aovivo.get("visivel"))
    if acao == "pausar":
        return not rep.get("pausado")
    if acao == "retomar":
        return bool(rep.get("pausado"))
    if acao == "enviar":
        return bool(aovivo.get("pendente"))
    return True


def escolher_acao_da_tecla(tecla, acoes):
    """Uma tecla com várias ações: a partir da que vem depois da última, a primeira que faz sentido."""
    acoes = [a for a in acoes if a in ATALHOS_PADRAO]
    if not acoes:
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Comando desconhecido.")
    with trava:
        inicio = (ultima_da_tecla.get(tecla, -1) + 1) % len(acoes)
        ordem = acoes[inicio:] + acoes[:inicio]
        escolhida = next((a for a in ordem if acao_faz_sentido(a)), ordem[0])
        ultima_da_tecla[tecla] = acoes.index(escolhida)
    return escolhida


def _vivo(proc):
    return proc is not None and proc.poll() is None


def garantir_tela_aberta():
    """PROJETAR com a tela fechada: abre de novo (a camada fica escondida; o navegador é reaberto)."""
    try:
        if camada_instalada():
            if not _vivo(_proc_camada) and time.time() - camada["ultimoPing"] > 9:
                janela["aberta"] = True
                iniciar_camada()
                camada["modo"] = "camada"
                publicar_janela()
                publicar_camada()
        elif not _vivo(_proc_navegador):
            janela["aberta"] = True
            camada["aviso"] = ""
            if abrir_no_modo_navegador():
                publicar_camada()
    except Exception as e:
        ctx.registrar(f"Projeção: não abriu a tela ({e}).")


def sair_da_tela_se_vazia():
    """SAIR DA PROJEÇÃO: depois da animação de saída, a tela de projeção é FECHADA
    (camada ou navegador). O próximo PROJETAR abre de novo."""
    def depois():
        time.sleep(1.0)  # deixa a animação de saída terminar
        with trava:
            vazio = not aovivo.get("conteudo")
        if vazio and estado_camada()["telaAberta"]:
            fechar_tela()
            ctx.registrar("Projeção: saiu da projeção — a tela de projeção foi fechada (abre no próximo PROJETAR).")
    threading.Thread(target=depois, daemon=True).start()


ABREM_A_TELA = ("projetar", "ir", "mostrar", "alternar", "projetarOuSair", "proximo", "anterior", "enviar")


def executar_comando(acao, dados):
    """Comandos rápidos da projeção (botões, atalhos e atalhos globais usam os mesmos).
    PROJETAR: primeiro abre a tela de projeção (se estiver fechada), depois projeta.
    SAIR DA PROJEÇÃO: tira o conteúdo e FECHA a tela de projeção."""
    with trava:
        no_ar_antes = bool(aovivo.get("conteudo"))
    vai_projetar = acao in ("projetar", "ir", "mostrar") or (acao in ("alternar", "projetarOuSair") and not no_ar_antes)
    if vai_projetar and not estado_camada()["telaAberta"]:
        try:
            abrir_tela(mesmo_vazia=True)
        except Exception as e:  # sem camada e sem navegador: projeta mesmo assim (aparece nas prévias)
            ctx.registrar(f"Projeção: não abriu a tela ({e}).")
    resposta = _executar_comando(acao, dados)
    with trava:
        no_ar = bool(aovivo.get("conteudo"))
    if acao in ABREM_A_TELA and no_ar and not vai_projetar:
        threading.Thread(target=garantir_tela_aberta, daemon=True).start()
    elif acao in ("limpar", "projetarOuSair") and not no_ar:
        sair_da_tela_se_vazia()
    return resposta


def _executar_comando(acao, dados):
    global rev_projeto
    if acao == "tecla":  # atalho com várias ações na mesma tecla (camada / atalhos globais)
        acoes = dados.get("acoes") if isinstance(dados.get("acoes"), list) else []
        acao = escolher_acao_da_tecla(str(dados.get("tecla") or "")[:40], [str(a) for a in acoes][:12])
        resposta = executar_comando(acao, {})
        resposta["acao"] = acao
        return resposta
    alterou_projeto = False
    resposta = {"ok": True}
    with trava:
        prefs = projeto["prefs"]
        ids = [s["id"] for s in projeto["slides"]]
        if acao in ("projetar", "ir"):
            sid = dados.get("slideId") or projeto["slideAtual"]
            s = slide_por_id(sid)
            if not s:
                raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Slide não encontrado.")
            if projeto["slideAtual"] != sid:
                projeto["slideAtual"] = sid
                alterou_projeto = True
            if acao == "projetar" or aovivo.get("conteudo"):
                if acao == "projetar" or aovivo["conteudo"].get("slideId") != sid:
                    nova_projecao(s)
                else:
                    aovivo["conteudo"] = conteudo_vivo(s)
                if acao == "projetar":
                    aovivo["visivel"] = True
        elif acao == "ocultar":
            aovivo["visivel"] = False
        elif acao == "mostrar":
            if not aovivo.get("conteudo"):
                nova_projecao(slide_por_id(projeto["slideAtual"]))
            aovivo["visivel"] = True
        elif acao == "alternar":
            if not aovivo.get("conteudo"):
                nova_projecao(slide_por_id(projeto["slideAtual"]))
                aovivo["visivel"] = True
            else:
                aovivo["visivel"] = not aovivo["visivel"]
        elif acao == "projetarOuSair":
            if aovivo.get("conteudo"):
                aovivo["conteudo"], aovivo["visivel"] = None, False
            else:
                nova_projecao(slide_por_id(projeto["slideAtual"]))
                aovivo["visivel"] = True
        elif acao == "limpar":
            aovivo["conteudo"], aovivo["visivel"] = None, False
        elif acao in ("proximo", "anterior"):
            base = aovivo["conteudo"]["slideId"] if aovivo.get("conteudo") and aovivo["conteudo"]["slideId"] in ids \
                else projeto["slideAtual"]
            i = ids.index(base) if base in ids else 0
            # Os slides de abertura (pré-slides) são pulados: entram sozinhos antes do slide deles
            passo = 1 if acao == "proximo" else -1
            j = i
            k = i + passo
            while 0 <= k < len(ids):
                if slide_por_id(ids[k]).get("tipo") != "abertura":
                    j = k
                    break
                k += passo
            projeto["slideAtual"] = ids[j]
            alterou_projeto = True
            if aovivo.get("conteudo") and aovivo["conteudo"].get("slideId") != ids[j]:
                nova_projecao(slide_por_id(ids[j]))
            resposta["slideId"] = ids[j]
        elif acao == "enviar":
            c = aovivo.get("conteudo")
            s = slide_por_id(c["slideId"]) if c else None
            if s:
                aovivo["conteudo"] = conteudo_vivo(s)
        elif acao in ("pausarVideo", "pausar", "retomar"):
            r = prefs["reproducao"]
            r["pausado"] = (not r["pausado"]) if acao == "pausarVideo" else (acao == "pausar")
            alterou_projeto = True
        elif acao == "volume":
            try:
                v = max(0, min(100, int(dados.get("valor"))))
            except (TypeError, ValueError):
                raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Volume inválido.")
            prefs["reproducao"]["volume"] = v
            prefs["reproducao"]["mudo"] = v == 0
            alterou_projeto = True
        elif acao == "mudo":
            r = prefs["reproducao"]
            r["mudo"] = bool(dados["valor"]) if "valor" in dados else not r["mudo"]
            if not r["mudo"] and r["volume"] == 0:
                r["volume"] = 60
            alterou_projeto = True
        elif acao == "telaCheia":
            prefs["modoJanela"] = not prefs["modoJanela"]
            alterou_projeto = True
            publicar_janela()
            if camada.get("modo") == "navegador":
                threading.Thread(target=abrir_tela, kwargs={"forcar": True}, daemon=True).start()
        elif acao in ("reabrir", "abrir"):
            resposta.update(abrir_tela(forcar=(acao == "reabrir"), mesmo_vazia=True))
        elif acao == "abrirFecharTela":
            # Botão "Abrir tela / Fechar tela": aberta → fecha a janela; fechada → abre
            if estado_camada()["telaAberta"]:
                fechar_tela()
                resposta["tela"] = "fechada"
            else:
                resposta.update(abrir_tela(mesmo_vazia=True))
                resposta["tela"] = "aberta"
        elif acao == "fechar":
            fechar_tela()
        elif acao == "identificar":
            resposta.update(identificar_telas())
        else:
            raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Comando desconhecido.")
        if alterou_projeto:
            rev_projeto += 1
            marcar_sujo()
        mudou_aovivo()
    if alterou_projeto:
        publicar_projeto("comando")
    return resposta


# ----------------------------- Recepção (cadastros do celular) -----------------------------

def sincronizar_recepcao():
    """Slides ligados à recepção recebem os nomes novos (e perdem os excluídos) sozinhos."""
    global rev_projeto
    with trava:
        ligados = [s for s in projeto["slides"] if s.get("recepcao")]
    if not ligados:
        return False
    mudou = False
    for s in ligados:
        rec = s["recepcao"]
        try:
            lista = ctx.lista_auto() if rec["modo"] == "auto" else rec
            vindos = ctx.nomes_recepcao(lista["tipo"], lista["culto"], lista["data"]) if lista else []
        except Exception as e:
            ctx.registrar(f"Projeção: não leu a recepção ({e}).")
            continue
        with trava:
            atual = slide_por_id(s["id"])
            if not atual:
                continue
            ids_vindos = {v["id"] for v in vindos}
            antes = len(atual["nomes"])
            atual["nomes"] = [n for n in atual["nomes"] if not n.get("origem") or n["origem"] in ids_vindos]
            tem = {n.get("origem") for n in atual["nomes"]} | set(atual.get("ignorados") or [])
            novos = [{"id": novo_id("n"), "texto": v["nome"], "oculto": False, "cor": None, "origem": v["id"]}
                     for v in vindos if v["id"] not in tem]
            atual["nomes"].extend(novos)
            if novos or len(atual["nomes"]) - len(novos) != antes:
                mudou = True
    if mudou:
        with trava:
            rev_projeto += 1
            marcar_sujo()
        publicar_projeto("recepcao")
        atualizar_aovivo_por_edicao()
    return mudou


def ao_mudar_recepcao():
    threading.Thread(target=sincronizar_recepcao, daemon=True).start()


# ----------------------------- Camada de projeção (Electron) -----------------------------

def exe_electron():
    base = os.path.join(PASTA_CAMADA, "node_modules", "electron")
    try:
        with open(os.path.join(base, "path.txt"), encoding="utf-8") as f:
            rel = f.read().strip()
        caminho = os.path.join(base, "dist", rel)
        return caminho if os.path.isfile(caminho) else None
    except OSError:
        return None


def camada_instalada():
    return exe_electron() is not None


def estado_camada():
    conectada = time.time() - camada["ultimoPing"] < 9
    if not conectada and camada.get("modo") == "camada":
        if not (_proc_camada and _proc_camada.poll() is None):
            camada["modo"] = None
    nav_vivo = _proc_navegador is not None and _proc_navegador.poll() is None
    if camada.get("modo") == "navegador" and not nav_vivo:
        camada["modo"] = None
    # A janela de projeção está aberta? (camada ligada e não fechada, ou o navegador da projeção aberto)
    aberta = bool(janela["aberta"] and (conectada or (_proc_camada is not None and _proc_camada.poll() is None))) \
        if camada.get("modo") == "camada" else nav_vivo
    return {
        "telaAberta": aberta,
        "instalada": camada_instalada(), "conectada": conectada, "tela": camada.get("tela") if conectada else None,
        "instalando": camada["instalando"], "erroInstalacao": camada["erroInstalacao"],
        "node": bool(sistema.achar_npm()), "modo": camada.get("modo"), "aviso": camada.get("aviso", ""),
        "versao": camada.get("versao"), "windows": sistema.WINDOWS,
        "navegadorCompativel": bool(navegador_para_projecao()),
    }


def dados_janela():
    prefs = projeto["prefs"]
    return {
        "aberta": janela["aberta"], "monitor": prefs["monitor"], "modoJanela": prefs["modoJanela"],
        "identificar": janela["identificar"], "rev": janela["rev"],
        "atalhosGlobais": prefs["atalhosGlobais"], "atalhos": prefs["atalhos"],
        "marcacao": prefs.get("marcacaoJanela", False),
    }


def instalar_camada():
    """Instala o Electron da camada (uma vez; precisa de internet e do Node.js)."""
    global _proc_instalacao
    if camada["instalando"]:
        return {"ok": True, "mensagem": "A instalação já está em andamento."}
    npm = sistema.achar_npm()
    if not npm:
        camada["erroInstalacao"] = "O Node.js não está instalado."
        publicar_camada()
        return {"ok": False, "mensagem": "Instale o Node.js (versão LTS) e tente de novo."}
    camada["instalando"], camada["erroInstalacao"] = True, ""
    publicar_camada()
    ctx.registrar("Projeção: instalando a camada de projeção (Electron)…")

    def trabalho():
        global _proc_instalacao
        log = os.path.join(ctx.PASTA_DADOS, "instalacao-camada.log")
        pasta_electron = os.path.join(PASTA_CAMADA, "node_modules", "electron")
        etapa = ""

        def rodar(args, cwd, env=None, titulo=""):
            """Roda um passo da instalação, escondido, guardando a saída no log."""
            global _proc_instalacao
            with open(log, "a", encoding="utf-8", errors="replace") as saida:
                saida.write(f"\n===== {titulo} =====\n")
                saida.flush()
                _proc_instalacao = sistema.iniciar_escondido(args, cwd=cwd, saida=saida, env=env)
                return _proc_instalacao.wait() == 0

        def npm_args(*extra):
            base = ["cmd", "/c", npm] if sistema.WINDOWS else [npm]
            return base + list(extra)

        try:
            open(log, "w").close()
            # 1) Pacotes. "--include=dev" e "--ignore-scripts=false" evitam o "up to date" que não instala nada
            #    (computador com NODE_ENV=production ou scripts desligados no npm).
            etapa = "npm install"
            rodar(npm_args("install", "--no-audit", "--no-fund", "--loglevel=error",
                           "--include=dev", "--ignore-scripts=false"), PASTA_CAMADA, titulo=etapa)
            if not os.path.isdir(pasta_electron):
                etapa = "npm install electron"
                rodar(npm_args("install", "electron@33", "--no-audit", "--no-fund", "--loglevel=error",
                               "--ignore-scripts=false"), PASTA_CAMADA, titulo=etapa)
            # 2) O programa do Electron (~100 MB) é baixado por um script do próprio pacote.
            #    Se o npm disse "up to date" sem baixar, roda o download direto.
            node = sistema.achar_node()
            instalador = os.path.join(pasta_electron, "install.js")
            if not camada_instalada() and node and os.path.isfile(instalador):
                etapa = "download do Electron"
                rodar([node, instalador], pasta_electron, env={"ELECTRON_SKIP_BINARY_DOWNLOAD": ""}, titulo=etapa)
            # 3) Ainda não: tenta de novo por um espelho (alguns provedores bloqueiam o GitHub)
            if not camada_instalada() and node and os.path.isfile(instalador):
                etapa = "download do Electron (espelho)"
                rodar([node, instalador], pasta_electron,
                      env={"ELECTRON_SKIP_BINARY_DOWNLOAD": "", "ELECTRON_MIRROR": "https://npmmirror.com/mirrors/electron/"},
                      titulo=etapa)
        except OSError as e:
            ctx.registrar(f"Projeção: a instalação não executou ({e}).")
        ok = camada_instalada()
        camada["instalando"] = False
        if ok:
            camada["erroInstalacao"] = ""
            ctx.registrar("Projeção: camada de projeção instalada.")
        else:
            try:
                with open(log, encoding="utf-8", errors="replace") as f:
                    fim = f.read()[-700:].strip()
            except OSError:
                fim = ""
            motivo = ("O Node.js foi encontrado, mas o programa da camada (Electron, ~100 MB) não foi baixado. "
                      "Confira a internet (ou se um antivírus/firewall bloqueou o download) e clique em Instalar camada de novo.")
            camada["erroInstalacao"] = motivo + (f"\n\nÚltima etapa: {etapa}\n{fim}" if fim else "")
            ctx.registrar("Projeção: instalação da camada falhou (veja dados/instalacao-camada.log).")
        publicar_camada()

    threading.Thread(target=trabalho, daemon=True).start()
    return {"ok": True, "mensagem": "Instalando… (pode levar alguns minutos na primeira vez)"}


def iniciar_camada(forcar=False):
    global _proc_camada
    exe = exe_electron()
    if not exe:
        return False
    vivo = _proc_camada is not None and _proc_camada.poll() is None
    conectada = time.time() - camada["ultimoPing"] < 9
    if forcar and (vivo or conectada):
        canal.publicar({"tipo": "encerrar"})
        time.sleep(0.8)
        sistema.encerrar_arvore(_proc_camada)
        vivo = False
        camada["ultimoPing"] = 0
    if not vivo and not (conectada and not forcar):
        log = open(os.path.join(ctx.PASTA_DADOS, "camada.log"), "a", encoding="utf-8", errors="replace")
        args = [exe, PASTA_CAMADA, f"--porta={ctx.porta()}", f"--midia={PASTA_MIDIA}"] + (["--sem-gpu"] if getattr(ctx, "sem_gpu", False) else [])
        _proc_camada = sistema.iniciar_escondido(args, cwd=PASTA_CAMADA, saida=log)
        ctx.registrar(f"Projeção: camada de projeção iniciada (pid {_proc_camada.pid}).")
    return True


def navegador_para_projecao():
    navs = [n for n in sistema.navegadores_instalados() if n["chromium"]]
    ordem = {"chrome": 0, "edge": 1, "brave": 2, "vivaldi": 3, "chromium": 4, "opera": 5, "operagx": 6}
    navs.sort(key=lambda n: ordem.get(n["id"], 9))
    return navs[0] if navs else None


def abrir_no_modo_navegador():
    """Sem a camada: abre a projeção num navegador Chromium, em tela cheia, no monitor escolhido.
    Neste modo NÃO há transparência (o navegador não permite)."""
    global _proc_navegador
    nav = navegador_para_projecao()
    if not nav:
        return False
    sistema.encerrar_arvore(_proc_navegador)
    tela = tela_escolhida()
    principal = next((t for t in lista_telas() if t["principal"]), tela)
    esc = principal.get("escala") or 1
    x = int((tela["x"] + 80) / esc)
    y = int((tela["y"] + 80) / esc)
    perfil = os.path.join(ctx.PASTA_DADOS, "perfil-projecao")
    url = f"http://127.0.0.1:{ctx.porta()}/projecao.html?modo=navegador"
    args = [nav["caminho"], f"--user-data-dir={perfil}", "--no-first-run", "--no-default-browser-check",
            "--autoplay-policy=no-user-gesture-required", "--disable-session-crashed-bubble",
            "--disable-features=Translate", f"--window-position={x},{y}",
            # Sem o "pisca branco" ao abrir: a janela e a página nascem pretas
            "--force-dark-mode", "--default-background-color=ff000000", "--hide-scrollbars",
            "--disable-infobars", "--noerrdialogs",
            # Nenhuma extensão na tela de projeção (ex.: o painel "Baixar este vídeo" do IDM)
            "--disable-extensions", "--disable-component-extensions-with-background-pages", "--lang=pt-BR"]
    if projeto["prefs"]["modoJanela"]:
        args += ["--window-size=960,540", f"--app={url}"]
    else:
        args += ["--kiosk", f"--app={url}"]
    _proc_navegador = sistema.iniciar_escondido(args)
    camada["modo"] = "navegador"
    ctx.registrar(f"Projeção: aberta no modo navegador ({nav['nome']}, sem transparência).")
    return True


def abrir_tela(forcar=False, mesmo_vazia=False):
    # Acabou de fechar (a camada ainda está saindo): reinicia limpo, para não sumir logo depois
    if time.time() - camada.get("fechadaEm", 0) < 5:
        forcar = True
    janela["aberta"] = True
    camada["aviso"] = ""
    if camada_instalada():
        sistema.encerrar_arvore(_proc_navegador)
        iniciar_camada(forcar=forcar)
        camada["modo"] = "camada"
        publicar_janela()
        publicar_camada()
        return {"modo": "camada"}
    if not mesmo_vazia and not aovivo.get("conteudo") and not projeto["prefs"].get("modoJanela"):
        # Modo navegador sem nada no ar: não abre uma tela vazia; ela abre sozinha no próximo PROJETAR
        sistema.encerrar_arvore(_proc_navegador)
        camada["modo"] = "navegador"
        camada["aviso"] = "Nada no ar: a tela de projeção abre sozinha quando você clicar em PROJETAR."
        publicar_camada()
        return {"modo": "navegador", "aviso": camada["aviso"]}
    if abrir_no_modo_navegador():
        camada["aviso"] = ("Projeção aberta SEM transparência (modo navegador). Para os nomes aparecerem por cima "
                           "de outros programas, instale a camada de projeção em Tela de projeção.")
        publicar_camada()
        return {"modo": "navegador", "aviso": camada["aviso"]}
    camada["aviso"] = "Não há como abrir a projeção: instale a camada de projeção ou o Google Chrome / Microsoft Edge."
    publicar_camada()
    raise ctx.ErroPedido(HTTPStatus.CONFLICT, camada["aviso"])


def fechar_tela():
    janela["aberta"] = False
    camada["fechadaEm"] = time.time()
    publicar_janela()
    canal.publicar({"tipo": "encerrar"})
    sistema.encerrar_arvore(_proc_navegador)
    publicar_camada()  # o botão "Abrir tela / Fechar tela" do Studio acompanha na hora

    def depois():
        time.sleep(2)
        if janela["aberta"]:  # reaberta nesse meio tempo (PROJETAR logo depois): não fecha
            return
        sistema.encerrar_arvore(_proc_camada)
        camada["ultimoPing"] = 0
        camada["modo"] = None
        publicar_camada()

    threading.Thread(target=depois, daemon=True).start()


# ----------------------------- Telas (monitores) -----------------------------

def lista_telas():
    if telas_camada["lista"] and time.time() - telas_camada["quando"] < 3600 and \
            time.time() - camada["ultimoPing"] < 9:
        return telas_camada["lista"]
    return sistema.monitores()


def tela_escolhida(telas=None):
    """Mesma regra da camada: a escolhida (por posição/tamanho), senão a 1ª que não é a principal."""
    telas = telas or lista_telas()
    pref = projeto["prefs"].get("monitor")
    if pref:
        for t in telas:
            if t["chave"] == pref.get("chave"):
                return t
        for t in telas:
            if (t["largura"], t["altura"], t["principal"]) == (pref.get("largura"), pref.get("altura"),
                                                               pref.get("principal")):
                return t
        for t in telas:
            if t.get("indice") == pref.get("indice"):
                return t
    return next((t for t in telas if not t["principal"]), telas[0])


def identificar_telas():
    if time.time() - camada["ultimoPing"] < 9:
        janela["identificar"] += 1
        publicar_janela()
        return {"modo": "camada"}
    telas = lista_telas()
    if getattr(sys, "frozen", False):
        # App .exe: o próprio .exe mostra os números (ele não roda arquivos .py)
        comando = [sys.executable, "--identificar", json.dumps(telas)]
    else:
        script = os.path.join(ctx.PASTA_APP, "nucleo", "identificar_telas.py")
        exe = sys.executable
        if sistema.WINDOWS and exe.lower().endswith("python.exe"):
            alt = exe[:-10] + "pythonw.exe"
            exe = alt if os.path.isfile(alt) else exe
        comando = [exe, script, json.dumps(telas)]
    try:
        sistema.iniciar_escondido(comando)
    except OSError as e:
        raise ctx.ErroPedido(HTTPStatus.INTERNAL_SERVER_ERROR, f"Não foi possível identificar as telas: {e}")
    return {"modo": "windows"}


# ----------------------------- Rotas -----------------------------

def r_estado(h):
    h.exigir_este_computador()
    with trava:
        dados = {
            "projeto": projeto, "rev": rev_projeto, "aovivo": aovivo, "biblioteca": biblioteca,
            "camada": estado_camada(), "padroes": {"estilo": ESTILO_PADRAO, "fundo": FUNDO_PADRAO,
                                                   "atalhos": ATALHOS_PADRAO},
            "ffmpeg": bool(sistema.achar_ffmpeg(ctx.PASTA)), "porta": ctx.porta(), "links": enderecos_link(),
            "titulo": ctx.ler_cfg("titulo"),
        }
        try:
            dados["recepcao"] = ctx.situacao_recepcao()
        except Exception:
            dados["recepcao"] = None
        corpo = json.dumps(dados, ensure_ascii=False)
    h.responder_bytes(corpo.encode("utf-8"), "application/json; charset=utf-8")


# ----------------------------- Link da tela de projeção -----------------------------
chave_link = {"valor": ""}


def carregar_chave_link(nova=False):
    arq = os.path.join(ctx.PASTA_DADOS, "chave-link-projecao.txt")
    if not nova:
        try:
            with open(arq, encoding="utf-8") as f:
                v = f.read().strip()
            if re.fullmatch(r"[a-z0-9]{10,40}", v):
                chave_link["valor"] = v
                return v
        except OSError:
            pass
    chave_link["valor"] = secrets.token_hex(6)
    try:
        with open(arq, "w", encoding="utf-8") as f:
            f.write(chave_link["valor"])
    except OSError:
        pass
    return chave_link["valor"]


def link_valido(h):
    if h.eh_este_computador():
        return True
    if getattr(ctx, "so_local", False):
        return False
    return secrets.compare_digest(str(h.consulta().get("chave") or ""), chave_link["valor"])


def autorizar_tela(h):
    """A tela de projeção pode ser aberta por link em outro aparelho da rede (só leitura)."""
    if not link_valido(h):
        raise ctx.ErroPedido(HTTPStatus.FORBIDDEN, "Link da projeção inválido ou desativado. Copie o link novo na Operação.")


def enderecos_link():
    porta = ctx.porta()
    ip = None if getattr(ctx, "so_local", False) else ctx.ip_da_rede()
    return {
        "local": f"http://localhost:{porta}/projecao.html?modo=link",
        "rede": f"http://{ip}:{porta}/projecao.html?modo=link&chave={chave_link['valor']}" if ip else None,
        "soLocal": bool(getattr(ctx, "so_local", False)),
    }


def r_link_novo(h):
    h.exigir_este_computador()
    carregar_chave_link(nova=True)
    ctx.registrar("Projeção: link da tela renovado (os links antigos pararam de funcionar).")
    canal.publicar({"tipo": "link"})
    h.responder_json({"ok": True, "links": enderecos_link()})


def r_eventos_tela(h):
    autorizar_tela(h)
    local = h.eh_este_computador()
    chave = chave_link["valor"]
    canal.transmitir(h, tipos={"aovivo", "encerrar"},
                     valido=None if local else (lambda: chave_link["valor"] == chave))


def r_aovivo(h):
    # A tela de projeção (camada, navegador ou link) lê daqui
    autorizar_tela(h)
    with trava:
        aovivo["reproducao"] = copy.deepcopy(projeto["prefs"]["reproducao"])
        aovivo["agora"] = time.time() * 1000
        h.responder_json(aovivo)


def r_salvar_projeto(h):
    global projeto, rev_projeto
    h.exigir_este_computador()
    dados = h.ler_json()
    try:
        novo = normalizar_projeto(dados.get("projeto"))
    except ValueError as e:
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, str(e))
    with trava:
        antes = {s["id"]: s.get("recepcao") for s in projeto["slides"]}
        janela_antes = dados_janela()
        projeto = novo
        rev_projeto += 1
        marcar_sujo()
        rev = rev_projeto
        ligacao_mudou = any(s.get("recepcao") and antes.get(s["id"]) != s["recepcao"] for s in novo["slides"])
    publicar_projeto(str(dados.get("origem") or "")[:40])
    with trava:
        janela_mudou = {k: v for k, v in dados_janela().items() if k != "rev"} != \
            {k: v for k, v in janela_antes.items() if k != "rev"}
    if janela_mudou:  # atalhos globais, monitor ou modo: a camada precisa saber
        publicar_janela()
    verificar_vaivem()
    atualizar_aovivo_por_edicao()
    if ligacao_mudou or any(s.get("recepcao") for s in novo["slides"]):
        ao_mudar_recepcao()
    h.responder_json({"ok": True, "rev": rev, "pendente": aovivo["pendente"]})


def r_comando(h):
    h.exigir_este_computador()
    dados = h.ler_json()
    acao = str(dados.get("acao") or "")
    h.responder_json(executar_comando(acao, dados))


def r_comando_url(h):
    """Comandos por URL simples (GET), para o Holyrics (item API/URL), Stream Deck etc.
    Ex.: /api/projecao/comando?acao=projetar&slide=Visitantes  — só deste computador."""
    h.exigir_este_computador()
    # Um site aberto no navegador deste PC não pode mexer na projeção (o Holyrics e o Stream Deck não mandam isto)
    if (h.headers.get("Sec-Fetch-Site") or "").lower() in ("cross-site", "same-site"):
        raise ctx.ErroPedido(HTTPStatus.FORBIDDEN, "Pedido bloqueado: veio de um site de fora do sistema.")
    q = h.consulta()
    dados = {}
    nome = (q.get("slide") or "").strip().casefold()
    if nome:
        with trava:
            s = next((s for s in projeto["slides"] if s["nome"].strip().casefold() == nome), None)
        if not s:
            raise ctx.ErroPedido(HTTPStatus.NOT_FOUND, f"Slide \"{q.get('slide')}\" não encontrado.")
        dados["slideId"] = s["id"]
    if q.get("valor") is not None:
        dados["valor"] = q.get("valor")
    h.responder_json(executar_comando(str(q.get("acao") or ""), dados))


def r_eventos(h):
    h.exigir_este_computador()
    canal.transmitir(h)


def r_fontes(h):
    h.exigir_este_computador()
    atualizar = h.consulta().get("atualizar") == "1"
    h.responder_json({"fontes": sistema.fontes_instaladas(atualizar)})


def r_telas(h):
    h.exigir_este_computador()
    telas = lista_telas()
    escolhida = tela_escolhida(telas)
    h.responder_json({"telas": telas, "escolhida": escolhida["chave"], "camada": estado_camada()})


def r_telas_da_camada(h):
    """A camada informa os monitores como o Electron os vê (inclui o nome real do monitor)."""
    h.exigir_este_computador()
    lista = h.ler_json().get("telas")
    if not isinstance(lista, list):
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Lista inválida.")
    limpas = []
    for i, t in enumerate(lista[:16], 1):
        try:
            limpas.append({
                "chave": f"{int(t['x'])},{int(t['y'])},{int(t['largura'])},{int(t['altura'])}",
                "indice": i, "rotulo": str(t.get("rotulo") or f"Tela {i}")[:80], "dispositivo": "",
                "principal": bool(t.get("principal")), "x": int(t["x"]), "y": int(t["y"]),
                "largura": int(t["largura"]), "altura": int(t["altura"]),
                "escala": float(t.get("escala") or 1), "origem": "camada", "idCamada": str(t.get("id", ""))[:30],
            })
        except (KeyError, TypeError, ValueError):
            continue
    limpas.sort(key=lambda t: (t["x"], t["y"]))
    for i, t in enumerate(limpas, 1):
        t["indice"] = i
    telas_camada["lista"], telas_camada["quando"] = limpas, time.time()
    canal.publicar({"tipo": "telas"})
    h.responder_json({"ok": True})


def r_escolher_tela(h):
    global rev_projeto
    h.exigir_este_computador()
    dados = h.ler_json()
    chave = dados.get("chave")
    with trava:
        if chave in (None, "", "auto"):
            projeto["prefs"]["monitor"] = None
        else:
            t = next((t for t in lista_telas() if t["chave"] == chave), None)
            if not t:
                raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Monitor não encontrado. Clique em Atualizar.")
            projeto["prefs"]["monitor"] = {k: t[k] for k in ("chave", "indice", "rotulo", "principal", "x", "y",
                                                             "largura", "altura")}
        if "modoJanela" in dados:
            projeto["prefs"]["modoJanela"] = bool(dados["modoJanela"])
        rev_projeto += 1
        marcar_sujo()
    publicar_projeto("telas")
    publicar_janela()
    if camada.get("modo") == "navegador":
        threading.Thread(target=abrir_tela, kwargs={"forcar": True}, daemon=True).start()
    h.responder_json({"ok": True})


def r_janela(h):
    h.exigir_este_computador()
    with trava:
        h.responder_json(dados_janela())


def r_ping_camada(h):
    h.exigir_este_computador()
    d = h.ler_json()
    novo = time.time() - camada["ultimoPing"] >= 9
    camada["ultimoPing"] = time.time()
    camada["pid"] = d.get("pid")
    camada["tela"] = d.get("tela") if isinstance(d.get("tela"), dict) else None
    camada["versao"] = str(d.get("versao") or "")[:20]
    camada["modo"] = "camada"
    if novo:
        ctx.registrar("Projeção: camada de projeção conectada.")
        publicar_camada()
    elif d.get("mudou"):
        publicar_camada()
    with trava:
        h.responder_json({"ok": True, "janela": dados_janela()})


def r_camada_instalar(h):
    h.exigir_este_computador()
    h.responder_json(instalar_camada())


def r_midia_excluir(h, m):
    global rev_projeto
    h.exigir_este_computador()
    mid = m.group(1)
    with trava:
        item = midia_por_id(mid)
        if not item:
            raise ctx.ErroPedido(HTTPStatus.NOT_FOUND, "Mídia não encontrada.")
        c = aovivo.get("conteudo")
        if c and mid in (c["fundo"].get("midia"), ((c.get("pre") or {}).get("fundo") or {}).get("midia")):
            raise ctx.ErroPedido(HTTPStatus.CONFLICT, "Este fundo está na projeção agora. Troque o fundo ou limpe a projeção antes.")
        biblioteca.remove(item)
        for f in todos_os_fundos():
            if f.get("midia") == mid:
                f["midia"] = None
                f["tipo"] = "transparente"
                rev_projeto += 1
        marcar_sujo()
    for arq in (item["arquivo"], item.get("reverso")):
        try:
            if arq:
                os.remove(os.path.join(PASTA_MIDIA, arq))
        except OSError:
            pass
    canal.publicar({"tipo": "midia"})
    publicar_projeto("midia")
    h.responder_json({"ok": True})


def r_midia_converter(h, m):
    h.exigir_este_computador()
    if not sistema.achar_ffmpeg(ctx.PASTA):
        raise ctx.ErroPedido(HTTPStatus.CONFLICT, "Para converter, coloque o ffmpeg.exe na pasta 'ferramentas' (veja o LEIA-ME).")
    if not converter_midia(m.group(1)):
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Não foi possível iniciar a conversão.")
    h.responder_json({"ok": True})


def r_midia_volta(h, m):
    h.exigir_este_computador()
    if not sistema.achar_ffmpeg(ctx.PASTA):
        raise ctx.ErroPedido(HTTPStatus.CONFLICT, "Sem o ffmpeg, a volta é feita pelo navegador (pode ficar menos lisa).")
    with trava:
        item = midia_por_id(m.group(1))
        if item and item.get("estadoReverso") == "erro":
            item["estadoReverso"] = None
    if not preparar_reverso(m.group(1)):
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Não foi possível preparar a ida e volta deste vídeo.")
    h.responder_json({"ok": True})


def r_midia_renomear(h, m):
    h.exigir_este_computador()
    nome = _texto(h.ler_json().get("nome"), 120)
    with trava:
        item = midia_por_id(m.group(1))
        if not item or not nome:
            raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Nome inválido.")
        item["nome"] = nome
        marcar_sujo()
    canal.publicar({"tipo": "midia"})
    h.responder_json({"ok": True})


def r_navegadores(h):
    h.exigir_este_computador()
    escolhido = ctx.ler_cfg("navegador") or "padrao"
    navs = [{"id": n["id"], "nome": n["nome"]} for n in sistema.navegadores_instalados()]
    h.responder_json({"navegadores": navs, "escolhido": escolhido,
                      "escolhidoExiste": escolhido == "padrao" or any(n["id"] == escolhido for n in navs)})


def r_escolher_navegador(h):
    h.exigir_este_computador()
    nav = str(h.ler_json().get("id") or "padrao")
    if nav != "padrao" and nav not in [n["id"] for n in sistema.navegadores_instalados()]:
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Navegador não encontrado neste computador.")
    ctx.gravar_cfg("navegador", nav)
    ctx.registrar(f"Navegador de inicialização: {nav}.")
    h.responder_json({"ok": True})


def r_backup_baixar(h):
    h.exigir_este_computador()
    with trava:
        dados = {"formato": "projecao-visitantes-backup", "versao": 1,
                 "exportadoEm": datetime.now().isoformat(timespec="seconds"),
                 "projeto": projeto, "biblioteca": biblioteca}
        corpo = json.dumps(dados, ensure_ascii=False, indent=1).encode("utf-8")
    h.responder_bytes(corpo, "application/json; charset=utf-8", extras={
        "Content-Disposition": f'attachment; filename="projecao-visitantes-{datetime.now():%Y-%m-%d}.json"'})


def aplicar_projeto_importado(dados, origem):
    global projeto, rev_projeto
    p = dados.get("projeto") if isinstance(dados, dict) and "projeto" in dados else dados
    try:
        novo = normalizar_projeto(p)
    except ValueError as e:
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, str(e))
    salvar_agora()
    fazer_backup("antes-de-importar")
    with trava:
        if novo["fundo"].get("midia") and not midia_por_id(novo["fundo"]["midia"]):
            novo["fundo"]["midia"], novo["fundo"]["tipo"] = None, "transparente"
        projeto = novo
        rev_projeto += 1
        marcar_sujo()
    publicar_projeto(origem)
    atualizar_aovivo_por_edicao()
    ctx.registrar(f"Projeção: dados restaurados ({origem}).")


def r_backup_importar(h):
    h.exigir_este_computador()
    aplicar_projeto_importado(h.ler_json(), "importar")
    h.responder_json({"ok": True})


def r_backups(h):
    h.exigir_este_computador()
    arquivos = sorted((f for f in os.listdir(PASTA_BACKUPS) if f.endswith(".json")), reverse=True)
    h.responder_json({"backups": [{"arquivo": f, "tamanho": os.path.getsize(os.path.join(PASTA_BACKUPS, f))}
                                  for f in arquivos]})


def r_backup_criar(h):
    h.exigir_este_computador()
    salvar_agora()
    nome = fazer_backup("manual")
    if not nome:
        raise ctx.ErroPedido(HTTPStatus.INTERNAL_SERVER_ERROR, "Não foi possível criar o backup.")
    h.responder_json({"ok": True, "arquivo": nome})


def r_backup_restaurar(h):
    h.exigir_este_computador()
    nome = os.path.basename(str(h.ler_json().get("arquivo") or ""))
    caminho = os.path.join(PASTA_BACKUPS, nome)
    if not nome.endswith(".json") or not os.path.isfile(caminho):
        raise ctx.ErroPedido(HTTPStatus.NOT_FOUND, "Backup não encontrado.")
    try:
        dados = ler_json(caminho)
    except Exception:
        raise ctx.ErroPedido(HTTPStatus.BAD_REQUEST, "Este backup está danificado.")
    aplicar_projeto_importado(dados, "restaurar")
    h.responder_json({"ok": True})


def r_operador(h):
    h.exigir_este_computador()
    acao = h.ler_json().get("acao")
    operador["ultimoPing"] = time.time()
    operador["saiu"] = acao == "saiu"
    h.responder_json({"ok": True})


def r_diagnostico(h):
    h.exigir_este_computador()
    linhas = []
    try:
        with open(os.path.join(ctx.PASTA_DADOS, "registro.log"), encoding="utf-8", errors="replace") as f:
            linhas = f.read().splitlines()[-80:]
    except OSError:
        pass
    h.responder_json({
        "python": sys.version.split()[0], "sistema": f"{platform.system()} {platform.release()}",
        "pasta": ctx.PASTA, "porta": ctx.porta(), "camada": estado_camada(),
        "electron": exe_electron(), "npm": sistema.achar_npm(), "node": sistema.achar_node(),
        "ffmpeg": sistema.achar_ffmpeg(ctx.PASTA),
        "navegadores": [n["nome"] for n in sistema.navegadores_instalados()],
        "telas": lista_telas(), "registro": linhas,
    })


def r_listas_recepcao(h):
    h.exigir_este_computador()
    h.responder_json({"listas": ctx.listas_recepcao(), "auto": ctx.lista_auto()})


def r_nomes_recepcao(h):
    h.exigir_este_computador()
    q = h.consulta()
    h.responder_json({"nomes": ctx.nomes_recepcao(q.get("tipo", ""), q.get("culto", ""), q.get("data", ""))})


def r_desligar(h):
    h.exigir_este_computador()
    h.responder_json({"ok": True})
    ctx.desligar()


ROTAS = {
    ("GET", "/api/projecao/estado"): r_estado,
    ("GET", "/api/projecao/aovivo"): r_aovivo,
    ("POST", "/api/projecao/projeto"): r_salvar_projeto,
    ("POST", "/api/projecao/comando"): r_comando,
    ("GET", "/api/projecao/comando"): r_comando_url,
    ("GET", "/api/projecao/eventos"): r_eventos,
    ("GET", "/api/projecao/eventos-tela"): r_eventos_tela,
    ("POST", "/api/projecao/link/novo"): r_link_novo,
    ("GET", "/api/projecao/fontes"): r_fontes,
    ("GET", "/api/projecao/telas"): r_telas,
    ("POST", "/api/projecao/telas"): r_telas_da_camada,
    ("POST", "/api/projecao/telas/escolher"): r_escolher_tela,
    ("GET", "/api/projecao/janela"): r_janela,
    ("POST", "/api/projecao/camada/ping"): r_ping_camada,
    ("POST", "/api/projecao/camada/instalar"): r_camada_instalar,
    ("POST", "/api/projecao/midia"): receber_upload,
    ("GET", "/api/projecao/navegadores"): r_navegadores,
    ("POST", "/api/projecao/navegadores"): r_escolher_navegador,
    ("GET", "/api/projecao/backup"): r_backup_baixar,
    ("POST", "/api/projecao/backup"): r_backup_importar,
    ("GET", "/api/projecao/backups"): r_backups,
    ("POST", "/api/projecao/backups/criar"): r_backup_criar,
    ("POST", "/api/projecao/backups/restaurar"): r_backup_restaurar,
    ("POST", "/api/projecao/operador"): r_operador,
    ("GET", "/api/projecao/diagnostico"): r_diagnostico,
    ("GET", "/api/projecao/recepcao/listas"): r_listas_recepcao,
    ("GET", "/api/projecao/recepcao/nomes"): r_nomes_recepcao,
    ("POST", "/api/projecao/desligar"): r_desligar,
    **holyrics.ROTAS,
}

ROTAS_DINAMICAS = [
    ("DELETE", re.compile(r"^/api/projecao/midia/([\w-]{1,40})$"), r_midia_excluir),
    ("POST", re.compile(r"^/api/projecao/midia/([\w-]{1,40})/converter$"), r_midia_converter),
    ("POST", re.compile(r"^/api/projecao/midia/([\w-]{1,40})/renomear$"), r_midia_renomear),
    ("POST", re.compile(r"^/api/projecao/midia/([\w-]{1,40})/volta$"), r_midia_volta),
]

ROTAS_FLUXO = {"/api/projecao/midia"}   # o corpo é lido aos poucos (arquivos grandes)
LIMITE_CORPO = 8 * 1024 * 1024          # JSON da projeção (slides + estilos)


# ----------------------------- Início e encerramento -----------------------------

def rotina_operador():
    """Opção 'desligar ao fechar a tela de operação'."""
    while True:
        time.sleep(4)
        try:
            if not projeto["prefs"].get("desligarAoFechar") or not operador["ultimoPing"]:
                continue
            parado = time.time() - operador["ultimoPing"]
            if (operador["saiu"] and parado > 10) or parado > 40:
                ctx.registrar("Projeção: tela de operação fechada; desligando o sistema (opção ativada).")
                ctx.desligar()
                return
        except Exception:
            pass


def iniciar(contexto):
    global ctx, ARQ_PROJETO, ARQ_BIBLIOTECA, PASTA_MIDIA, PASTA_BACKUPS, PASTA_CAMADA
    ctx = contexto
    ARQ_PROJETO = os.path.join(ctx.PASTA_DADOS, "projecao.json")
    ARQ_BIBLIOTECA = os.path.join(ctx.PASTA_DADOS, "biblioteca.json")
    PASTA_MIDIA = os.path.join(ctx.PASTA, "biblioteca", "midia")
    PASTA_BACKUPS = os.path.join(ctx.PASTA_DADOS, "backups")
    PASTA_CAMADA = os.path.join(ctx.PASTA, "camada-projecao")
    os.makedirs(PASTA_MIDIA, exist_ok=True)
    os.makedirs(PASTA_BACKUPS, exist_ok=True)
    carregar_chave_link()
    carregar()
    # Um backup por dia de uso (antes de qualquer mudança)
    hoje = f"projecao-{datetime.now():%Y-%m-%d}"
    if not any(f.startswith(hoje) for f in os.listdir(PASTA_BACKUPS)):
        fazer_backup("inicio")
    aovivo["reproducao"] = copy.deepcopy(projeto["prefs"]["reproducao"])
    threading.Thread(target=rotina_de_salvamento, daemon=True).start()
    threading.Thread(target=rotina_operador, daemon=True).start()
    holyrics.iniciar(ctx, no_ar=lambda: aovivo.get("conteudo"), sair=lambda: executar_comando("limpar", {}))
    threading.Thread(target=sincronizar_recepcao, daemon=True).start()
    verificar_vaivem()


INSTALAR_DEPOIS_S = 90  # na 1ª vez, instala a camada só depois que o programa já abriu (não pesa a abertura)


def depois_de_ligar(instalar_auto=True):
    """Chamado com o servidor já respondendo."""
    if projeto["prefs"].get("abrirProjecaoAoIniciar"):
        try:
            abrir_tela()
        except Exception as e:
            ctx.registrar(f"Projeção: não abriu a tela ao iniciar ({e}).")
    if not camada_instalada() and instalar_auto and os.path.isfile(os.path.join(PASTA_CAMADA, "package.json")):
        time.sleep(INSTALAR_DEPOIS_S)
        if not camada_instalada() and not camada.get("instalando") and sistema.achar_npm():
            instalar_camada()


def encerrar():
    """Desligar o sistema: salva tudo e fecha a camada e o navegador da projeção."""
    holyrics.encerrar()
    try:
        canal.publicar({"tipo": "encerrar"})
        time.sleep(0.3)
    except Exception:
        pass
    sistema.encerrar_arvore(_proc_camada)
    sistema.encerrar_arvore(_proc_navegador)
    sistema.encerrar_arvore(_proc_instalacao)
    try:
        marcar_sujo()
        salvar_agora()
    except Exception:
        pass
