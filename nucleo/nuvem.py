"""
nuvem.py — liga o PC da projeção ao link da recepção na internet (Cloudflare Pages + D1).

Caminho dos nomes (nuvem primeiro):
  celular (cadastrar-recepcao.pages.dev) → nuvem → este PC busca a cada 5 s → slides/Studio

A cada sincronização (uma ida e volta só):
  PC → nuvem : "estou ligado" (nome, IP), título, cultos, a senha da recepção (só um verificador
               derivado do hash, nunca a senha), as listas de hoje/ontem (para os celulares verem
               quem já está no PC), recepções finalizadas, mensagens do chat feitas aqui, e a
               confirmação do que recebeu na vez anterior.
  nuvem → PC : cadastros novos, comandos dos celulares (apagar, finalizar, lista nova),
               mensagens do chat e quais celulares estão com a recepção aberta.

Se o PC estava desligado, tudo que os celulares mandaram fica guardado na nuvem e entra aqui
na primeira sincronização depois de abrir o programa. A nuvem apaga o que o PC já confirmou.

Segurança: a chave do PC (nuvem_chave) fica só neste computador (banco de dados local ou
variável de ambiente STUDIO_NT_CHAVE_NUVEM) e no Cloudflare como secret CHAVE_PC. Nunca no site.
"""

import hashlib
import json
import re
import socket
import uuid
import traceback
import os
import secrets
import ssl
import threading
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone

ENDERECO_PADRAO = "https://cadastrar-recepcao.pages.dev"
# Link curto que a equipe usa (QR Code e botões). É outro site com o MESMO app e o MESMO banco D1.
# A sincronização do PC continua no ENDERECO_PADRAO: lá ainda vale a chave antiga (CHAVE_PC).
LINK_PUBLICO = "https://visitantes.pages.dev"
# Reserva (mesmo banco D1): usada se o endereço principal falhar
ENDERECOS_RESERVA = ["https://cadastrar-recepcao.midiant-igarassu.workers.dev"]
INTERVALO = 5          # segundos entre sincronizações
INTERVALO_RAPIDO = 1   # logo depois de receber algo (para confirmar e mandar a lista atualizada)

S = None  # o módulo servidor (funções do banco, avisos etc.)
estado = {"online": False, "ultimaOk": None, "erro": "", "recebidos": 0, "ultimosNomes": [], "desde": None, "chegada": None,
          "vinculo": None, "espera": None, "pedidos": [], "pcs": []}
_assumir = {"agora": False}
_trava = threading.Lock()
_confirmar = {"visitantes": [], "comandos": [], "chat": []}
_ajustes = {"resultados": [], "feitos": {}}  # ajustes do celular: resultado a mandar e ids já aplicados
_acordar = threading.Event()   # a nuvem avisou (ao vivo) que tem coisa nova: sincroniza na hora
_ao_vivo = {"ligado": False}
INTERVALO_AO_VIVO = 8          # com o aviso ao vivo ligado, sincroniza sozinho só a cada 8 s (o resto é na hora)
_ultimo_hash_listas = {"h": None, "em": 0}


# ----------------------------- Configuração -----------------------------

def endereco():
    # STUDIO_NT_NUVEM_ENDERECO: testes apontam para uma nuvem de teste desde o 1º segundo
    return (os.environ.get("STUDIO_NT_NUVEM_ENDERECO") or S.ler_cfg("nuvem_endereco") or ENDERECO_PADRAO).rstrip("/")


def link_publico():
    """Endereço para mostrar às pessoas. Se o PC usa uma nuvem própria (configurada à mão), mostra a dela."""
    atual = endereco()
    return LINK_PUBLICO if atual == ENDERECO_PADRAO else atual


_endereco_ok = {"url": None}


def enderecos():
    """O que funcionou por último primeiro; depois o principal e as reservas."""
    proprio = os.environ.get("STUDIO_NT_NUVEM_ENDERECO") or S.ler_cfg("nuvem_endereco")
    lista = [endereco()] + [e for e in ENDERECOS_RESERVA if not proprio]
    if _endereco_ok["url"] in lista:
        lista.remove(_endereco_ok["url"])
        lista.insert(0, _endereco_ok["url"])
    return lista


def chave():
    """Chave mestra antiga (CHAVE_PC colada à mão). As instalações novas usam o token do vínculo."""
    return os.environ.get("STUDIO_NT_CHAVE_NUVEM") or S.ler_cfg("nuvem_chave") or ""


# ----------------------------- Identidade deste PC (vínculo) -----------------------------
# Cada computador tem o seu id e o seu token. Fica no banco da pasta de dados, mas preso ao nome do
# computador: se a pasta for copiada para outro PC, aquele PC pede um vínculo próprio.

def identidade():
    host = socket.gethostname()
    try:
        ident = json.loads(S.ler_cfg("nuvem_pc") or "{}")
    except ValueError:
        ident = {}
    if ident.get("host") != host or not ident.get("id"):
        ident = {"host": host, "id": uuid.uuid4().hex + uuid.uuid4().hex[:8], "token": None}
        S.gravar_cfg("nuvem_pc", json.dumps(ident))
    return ident


def gravar_token(token):
    ident = identidade()
    ident["token"] = token
    S.gravar_cfg("nuvem_pc", json.dumps(ident))
    with _trava:
        estado.update(vinculo=None, erro="")


def esquecer_token():
    ident = identidade()
    if ident.get("token"):
        ident["token"] = None
        S.gravar_cfg("nuvem_pc", json.dumps(ident))


def credencial():
    """(segredo, tipo): o token deste PC; senão a chave mestra antiga (se a nuvem ainda não recusou)."""
    ident = identidade()
    if ident.get("token"):
        return ident["token"], "token"
    c = chave().strip()
    if c and S.ler_cfg("nuvem_chave_recusada") != hashlib.sha256(c.encode()).hexdigest()[:16]:
        return c, "chave"
    return None, None


def ligada():
    # Nos testes automáticos do GitHub (ou com STUDIO_NT_SEM_NUVEM=1) o app não fala com a nuvem de verdade:
    # sem isso, cada montagem deixava um "PC pedindo para ligar" no Painel da igreja.
    if os.environ.get("GITHUB_ACTIONS") == "true" or os.environ.get("STUDIO_NT_SEM_NUVEM") == "1":
        return False
    return (S.ler_cfg("nuvem_ligada") or "sim") == "sim"


def _cabecalhos(segredo=None):
    ident = identidade()
    h = {"Content-Type": "application/json", "User-Agent": f"StudioProjecaoNT/{S.VERSAO}",
         "X-PC-Id": ident["id"], "X-PC-Nome": socket.gethostname()[:40]}
    if segredo:
        h["Authorization"] = f"Bearer {segredo}"
    return h


def _post(caminho, dados, segredo=None, timeout=20):
    """POST para a nuvem (tenta o endereço reserva se o principal estiver fora do ar)."""
    corpo = json.dumps(dados, ensure_ascii=False, default=str).encode("utf-8")
    ultimo = None
    for base in enderecos():
        req = urllib.request.Request(base + caminho, data=corpo, method="POST", headers=_cabecalhos(segredo))
        contexto = ssl.create_default_context() if base.startswith("https://") else None
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=contexto) as r:
                _endereco_ok["url"] = base
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            try:
                d = json.loads(e.read().decode("utf-8"))
            except Exception:
                d = {}
            erro = RuntimeError(d.get("erro") or f"A nuvem respondeu {e.code}.")
            erro.status = e.code
            erro.vincular = bool(d.get("vincular"))
            raise erro  # resposta da própria nuvem: não adianta tentar a reserva
        except urllib.error.URLError as e:
            ultimo = RuntimeError(f"Sem internet ou nuvem fora do ar ({getattr(e, 'reason', e)}).")
            ultimo.status = 0
    raise ultimo


def pedir_vinculo():
    """Pede para ligar este PC: recebe um código (para um PC já ligado aprovar) ou o token, se já aprovado."""
    ident = identidade()
    atual = (estado.get("vinculo") or {}).get("codigo")
    r = _post("/api/pc/vincular", {"pcId": ident["id"], "nome": socket.gethostname()[:40], "versao": S.VERSAO, "codigo": atual})
    if r.get("token"):
        gravar_token(r["token"])
        S.registrar("Nuvem: este PC foi ligado à nuvem.")
        return True
    with _trava:
        estado["vinculo"] = {"codigo": r.get("codigo"), "adminSal": r.get("adminSal"), "iteracoes": r.get("iteracoes") or 200000,
                             "adminPossivel": bool(r.get("adminSal"))}
    return False


def vincular_com_senha(senha):
    """Liga este PC usando a senha de administrador do PC principal (sem precisar de aprovação)."""
    if not (senha.isascii() and senha.isdigit()):
        raise RuntimeError("Use só números (a senha de administrador do PC principal).")
    if not (estado.get("vinculo") or {}).get("adminSal"):
        pedir_vinculo()
    v = estado.get("vinculo") or {}
    if not v.get("adminSal"):
        raise RuntimeError("A nuvem ainda não tem a senha de administrador: aprove pelo código em um PC já ligado.")
    h = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), bytes.fromhex(v["adminSal"]), int(v["iteracoes"])).hex()
    ident = identidade()
    r = _post("/api/pc/vincular", {"pcId": ident["id"], "nome": socket.gethostname()[:40], "versao": S.VERSAO, "h": h})
    if not r.get("token"):
        raise RuntimeError("A nuvem não ligou este PC. Tente de novo.")
    gravar_token(r["token"])
    S.registrar("Nuvem: este PC foi ligado com a senha de administrador.")
    return True


def gerenciar_pc(acao, pc_id, codigo=None):
    segredo, _ = credencial()
    if not segredo:
        raise RuntimeError("Este PC ainda não está ligado à nuvem.")
    _post(f"/api/pc/{acao}", {"pcId": pc_id, "codigo": codigo}, segredo)
    with _trava:
        estado["pedidos"] = [p for p in estado.get("pedidos") or [] if p.get("pcId") != pc_id]
    return True


def assumir():
    _assumir["agora"] = True


def gerar_chave():
    nova = secrets.token_urlsafe(32)
    S.gravar_cfg("nuvem_chave", nova)
    S.gravar_cfg("nuvem_chave_recusada", None)
    _ultimo_hash_listas["h"] = None
    return nova


def info():
    with _trava:
        e = dict(estado)
    if e.get("vinculo"):
        e["vinculo"] = {k: v for k, v in e["vinculo"].items() if k != "adminSal"}
    c = chave()
    segredo, tipo = credencial() if S else (None, None)
    return {**e, "ligada": ligada(), "configurada": bool(segredo), "modo": tipo or "nenhum", "endereco": endereco(), "link": link_publico(),
            "pcNome": socket.gethostname(), "chaveFinal": c[-4:] if c else "",
            "chaveDoAmbiente": bool(os.environ.get("STUDIO_NT_CHAVE_NUVEM"))}


# ----------------------------- O que o PC manda -----------------------------

def _ms(iso_texto):
    try:
        return int(S.de_iso(iso_texto).timestamp() * 1000)
    except Exception:
        return 0


def _de_ms(ms):
    return datetime.fromtimestamp(int(ms) / 1000, timezone.utc)


def verificador_senha():
    """A nuvem confere a senha sem saber a senha nem o hash: o celular calcula o PBKDF2 (mesmo sal e
    iterações do PC) e a nuvem compara o SHA-256 desse resultado com este verificador."""
    guardada = S.ler_cfg("senha_recepcao")
    if not guardada:
        return None
    try:
        _, sal, h = guardada.split("$")
    except ValueError:
        return None
    return {"sal": sal, "iteracoes": 200_000, "verif": hashlib.sha256(h.encode("ascii")).hexdigest(),
            "numerica": S.senha_numerica("recepcao")}


def verificador_admin():
    """Para outros PCs se ligarem com a senha de administrador deste (a nuvem guarda só o verificador)."""
    guardada = S.ler_cfg("senha_admin")
    if not guardada:
        return None
    try:
        _, sal, h = guardada.split("$")
    except ValueError:
        return None
    return {"sal": sal, "iteracoes": 200_000, "verif": hashlib.sha256(h.encode("ascii")).hexdigest()}


def tipo_aparelho(ua):
    """Mesmo resumo da nuvem: "Android 14 · Chrome" / "iPhone · iOS 17 · Safari"."""
    ua = ua or ""
    so = ""
    for padrao, fmt in ((r"iPhone OS (\d+)", "iPhone · iOS {}"), (r"iPad.*OS (\d+)", "iPad · iPadOS {}"), (r"Android (\d+)", "Android {}")):
        m = re.search(padrao, ua)
        if m:
            so = fmt.format(m.group(1))
            break
    if not so:
        so = "Windows" if "Windows" in ua else "Mac" if "Mac OS X" in ua else "Linux" if "Linux" in ua else ""
    nav = ("Edge" if re.search(r"EdgA?/", ua) else "Samsung Internet" if "SamsungBrowser" in ua
           else "Chrome" if re.search(r"CriOS|Chrome/", ua) else "Firefox" if re.search(r"FxiOS|Firefox/", ua)
           else "Safari" if "Safari/" in ua else "")
    return " · ".join(x for x in (so, nav) if x) or None


def presenca_local():
    """Celulares abertos pela rede da igreja (Wi-Fi), para Ajustes › Online agora no celular."""
    agora_s = time.time()
    with S.trava_presenca:
        itens = [(k, dict(v)) for k, v in S.presenca.items() if not k.startswith("nuvem:")]
    saida = []
    for k, p in itens:
        if agora_s - (p.get("visto") or 0) > 30:
            continue
        l = p.get("lista") or None
        saida.append({"aparelho": k[:40], "nome": p.get("nome") or "Celular", "tipo": tipo_aparelho(p.get("ua")),
                      "lista": (("Evento: " if l.get("tipo") == "evento" else "") + str(l.get("culto") or "")) if l else None,
                      "haS": int(agora_s - (p.get("desde") or agora_s))})
    return saida[:30]


def listas_recentes():
    """Recepção atual (depois do último 'lista nova') de cada lista de ontem para cá."""
    desde = (date.today() - timedelta(days=1)).isoformat()
    with S.trava_db:
        linhas = S.db.execute(
            "select id, nome_completo, idade, classificacao, telefone, anonimo, tipo_lista, culto, data_culto, criado_em "
            "from visitantes where expira_em > ? and data_culto >= ? order by criado_em",
            (S.iso(S.agora()), desde)).fetchall()
    listas = {}
    for l in linhas:
        chave_l = f"{l['tipo_lista']}|{l['culto']}|{l['data_culto']}"
        corte = S.ultimo_corte(l["tipo_lista"], l["culto"], l["data_culto"])
        item = listas.setdefault(chave_l, {"corte": _ms(corte) if corte else 0, "itens": []})
        if corte and l["criado_em"] <= corte:
            continue
        item["itens"].append({"id": l["id"], "nome_completo": l["nome_completo"], "idade": l["idade"],
                              "classificacao": l["classificacao"], "telefone": l["telefone"],
                              "anonimo": l["anonimo"], "criado": _ms(l["criado_em"])})
    # Listas que tiveram "lista nova" e ficaram vazias também vão (o celular precisa saber do corte)
    for chave_l, cortes in S.todos_os_cortes().items():
        if chave_l.rsplit("|", 1)[-1] >= desde and chave_l not in listas and cortes:
            listas[chave_l] = {"corte": _ms(cortes[-1]), "itens": []}
    return listas


def chat_para_enviar():
    ultimo = int(S.ler_cfg("nuvem_chat_ultimo") or 0)
    limite = S.iso(S.agora() - timedelta(days=7))
    with S.trava_db:
        linhas = S.db.execute(
            "select id, origem, aparelho, autor, texto, criado_em from chat "
            "where id > ? and nuvem_id is null and criado_em >= ? order by id limit 200", (ultimo, limite)).fetchall()
    return [{"localId": l["id"], "origem": l["origem"], "aparelho": l["aparelho"], "autor": l["autor"],
             "texto": l["texto"], "criado": _ms(l["criado_em"])} for l in linhas]


def _seguro(nome, fn, padrao):
    """Uma parte com problema não pode travar a sincronização inteira."""
    try:
        return fn()
    except Exception as e:
        S.registrar(f"Nuvem: falha ao montar '{nome}' ({e.__class__.__name__}: {e}). "
                    + traceback.format_exc(limit=3).replace("\n", " | ")[-400:])
        return padrao


def montar_pedido():
    listas = _seguro("listas", listas_recentes, None)
    h = hashlib.sha256(json.dumps(listas, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")).hexdigest()
    pedido = {
        "versao": 1,
        "pc": _seguro("pc", lambda: {**S.info_computador(), "versaoApp": S.VERSAO}, {"nome": "PC", "versaoApp": S.VERSAO}),
        "config": _seguro("config", lambda: {"titulo": S.ler_cfg("titulo"), "cultos": S.cultos(),
                                             "idadeCrianca": int(S.ler_cfg("idade_crianca")),
                                             "diasExpirar": S.dias_expirar()}, {}),
        "senha": _seguro("senha", verificador_senha, None),
        "finalizadas": _seguro("finalizadas", S.listas_finalizadas, {}),
        "chat": _seguro("chat", chat_para_enviar, []),
        "admin": _seguro("admin", verificador_admin, None),
        "assumir": _assumir["agora"],
        "confirmar": {k: list(v) for k, v in _confirmar.items()},
        "ajustesResultado": list(_ajustes["resultados"]),
        "presencaLocal": _seguro("presencaLocal", presenca_local, []),
    }
    # A lista completa só vai quando mudou (ou a cada minuto, por garantia)
    if listas is not None and (h != _ultimo_hash_listas["h"] or time.time() - _ultimo_hash_listas["em"] > 60):
        pedido["listas"] = listas
        pedido["_hash"] = h
    return pedido


# ----------------------------- O que chega da nuvem -----------------------------

def aplicar(resp):
    """Grava aqui o que veio da nuvem. Devolve os nomes novos."""
    nomes, mudou, chat_novo = [], False, False
    novos_conf = {"visitantes": [], "comandos": [], "chat": []}

    for v in resp.get("visitantes") or []:
        try:
            reg = S.inserir_visitante({
                "tipo": v.get("tipo"), "culto": v.get("culto"), "data": v.get("data"),
                "nome_completo": v.get("nome_completo"), "idade": v.get("idade"),
                "classificacao": v.get("classificacao"), "telefone": v.get("telefone"), "anonimo": v.get("anonimo"),
            }, id_=v.get("id"), criado=_de_ms(v.get("criado") or time.time() * 1000))
            if reg.get("novo"):
                mudou = True
                nomes.append("visitante anônimo" if reg["anonimo"] else reg["nome_completo"])
        except Exception as e:  # cadastro inválido: registra e confirma assim mesmo (não fica preso na nuvem)
            S.registrar(f"Nuvem: cadastro ignorado ({e}).")
        novos_conf["visitantes"].append(v.get("id"))

    for c in resp.get("comandos") or []:
        try:
            dados = c.get("dados") or {}
            lista = S.lista_valida(dados.get("lista"))
            quando = _de_ms(c.get("criado") or time.time() * 1000)
            if c.get("tipo") == "apagar":
                mudou = S.apagar_visitante(str(dados.get("id") or "")) or mudou
            elif c.get("tipo") == "finalizar" and lista:
                S.marcar_finalizada(lista, dados.get("finalizada", True) is not False)
                mudou = True
            elif c.get("tipo") == "nova" and lista:
                S.gravar_corte(lista["tipo"], lista["culto"], lista["data"], quando)
                S.reabrir_se_finalizada(lista)
                mudou = True
        except Exception as e:
            S.registrar(f"Nuvem: comando ignorado ({e}).")
        novos_conf["comandos"].append(c.get("id"))

    # Ajustes feitos pelo celular (administrador): valida e aplica aqui; o resultado vai na próxima vez
    for a in resp.get("ajustes") or []:
        try:
            aid = int(a.get("id"))
        except (TypeError, ValueError):
            continue
        if aid in _ajustes["feitos"]:  # já aplicado (a resposta anterior se perdeu): só manda o resultado de novo
            if not any(r["id"] == aid for r in _ajustes["resultados"]):
                _ajustes["resultados"].append(_ajustes["feitos"][aid])
            continue
        try:
            S.aplicar_ajuste_remoto(str(a.get("tipo") or ""), a.get("dados") or {})
            r = {"id": aid, "ok": True}
            mudou = True
        except Exception as e:  # validação do PC recusou: volta o motivo para o celular
            r = {"id": aid, "ok": False, "erro": str(e)[:200]}
            S.registrar(f"Nuvem: ajuste do celular recusado ({e}).")
        _ajustes["feitos"][aid] = r
        _ajustes["resultados"].append(r)
        while len(_ajustes["feitos"]) > 200:
            _ajustes["feitos"].pop(next(iter(_ajustes["feitos"])))

    for m in resp.get("chat") or []:
        try:
            if S.inserir_chat("recepcao", str(m.get("aparelho") or "nuvem")[:40], str(m.get("autor") or "Recepção")[:40],
                              str(m.get("texto") or "")[:S.CHAT_MAX], S.iso(_de_ms(m.get("criado"))), int(m["id"])):
                chat_novo = True
        except Exception as e:
            S.registrar(f"Nuvem: mensagem ignorada ({e}).")
        novos_conf["chat"].append(m.get("id"))

    # Celulares com a recepção aberta pela nuvem contam como "servindo" no Studio
    agora_s = time.time()
    with S.trava_presenca:
        for p in resp.get("presenca") or []:
            k = "nuvem:" + str(p.get("aparelho") or "")[:40]
            antes = S.presenca.get(k) or {}
            S.presenca[k] = {"visto": agora_s - min(int(p.get("vistoHa") or 0), 60), "nome": str(p.get("nome") or "Celular")[:40],
                             "lista": S.lista_valida(p.get("lista")), "ip": "internet", "desde": antes.get("desde") or agora_s}

    if resp.get("chatRecebidoAte"):
        atual = int(S.ler_cfg("nuvem_chat_ultimo") or 0)
        if int(resp["chatRecebidoAte"]) > atual:
            S.gravar_cfg("nuvem_chat_ultimo", str(int(resp["chatRecebidoAte"])))

    _confirmar.update(novos_conf)
    if mudou:
        S.avisar("mudou")
    if chat_novo:
        S.avisar_chat()
    S.notificar_situacao()
    return nomes, bool(novos_conf["visitantes"] or novos_conf["comandos"] or novos_conf["chat"] or _ajustes["resultados"])


def sincronizar(segredo):
    pedido = montar_pedido()
    h = pedido.pop("_hash", None)
    resp = _post("/api/pc/sincronizar", pedido, segredo)
    _assumir["agora"] = False
    if resp.get("espera"):
        # Outro PC está ligado e recebendo os cadastros: este espera (e assume sozinho quando aquele desligar)
        with _trava:
            estado.update(espera=resp.get("ativo") or {"nome": "outro PC"}, pedidos=[], pcs=[])
        return [], False
    # Deu certo: o que foi confirmado já foi apagado lá; a lista mandada vale como a última
    for k in _confirmar:
        _confirmar[k] = []
    enviados = {r["id"] for r in pedido.get("ajustesResultado") or []}
    _ajustes["resultados"] = [r for r in _ajustes["resultados"] if r["id"] not in enviados]
    if h:
        _ultimo_hash_listas.update(h=h, em=time.time())
    with _trava:
        estado.update(espera=None, pedidos=resp.get("pedidos") or [], pcs=resp.get("pcs") or [])
    return aplicar(resp)


def rotina():
    falhas = 0
    offline_desde = time.time()
    primeira = True
    while True:
        if not ligada():
            with _trava:
                estado.update(online=False, erro="")
            time.sleep(INTERVALO)
            continue
        segredo, tipo = credencial()
        if not segredo:
            # Sem vínculo: pede um código e espera ser aprovado (ou a senha de administrador no Painel)
            try:
                if not pedir_vinculo():
                    with _trava:
                        estado.update(online=False, erro="")
                    time.sleep(INTERVALO)
                    continue
                segredo, tipo = credencial()
            except Exception as e:
                with _trava:
                    estado.update(online=False, erro=str(e)[:200])
                time.sleep(min(60, INTERVALO * 3))
                continue
        try:
            if os.environ.get("STUDIO_NT_DEBUG_NUVEM"):
                S.registrar("Nuvem (debug): sincronizando")
            nomes, recebeu = sincronizar(segredo)
            if nomes:
                with _trava:
                    estado["recebidos"] += len(nomes)
                    estado["ultimosNomes"] = nomes[-20:]
                S.registrar(f"Nuvem: {len(nomes)} cadastro(s) recebido(s): {', '.join(nomes[:10])}")
                # Aviso no Studio quando chega o que ficou guardado (PC estava desligado ou sem internet).
                # Fica guardado em estado["chegada"] porque o Studio pode abrir depois.
                if primeira or time.time() - offline_desde > 30:
                    with _trava:
                        estado["chegada"] = {"em": time.time(), "n": len(nomes), "nomes": nomes[:30]}
                    try:
                        S.projecao.canal.publicar({"tipo": "nuvem", "chegaram": len(nomes), "nomes": nomes[:30]})
                    except Exception:
                        pass
            with _trava:
                estado.update(online=True, erro="", ultimaOk=time.time(), desde=estado["desde"] or time.time())
            falhas, primeira, offline_desde = 0, False, time.time()
            esperar = INTERVALO_RAPIDO if recebeu else (INTERVALO_AO_VIVO if _ao_vivo["ligado"] else INTERVALO)
            if _acordar.wait(esperar) and not recebeu:
                time.sleep(0.3)  # junta avisos que chegam quase juntos
            _acordar.clear()
        except Exception as e:
            if getattr(e, "vincular", False):
                # A nuvem não reconhece mais esta chave/token: passa a pedir vínculo (mostra o código no Painel)
                if tipo == "token":
                    esquecer_token()
                else:
                    S.gravar_cfg("nuvem_chave_recusada", hashlib.sha256(segredo.encode()).hexdigest()[:16])
                S.registrar(f"Nuvem: a {'chave' if tipo == 'chave' else 'ligação'} deste PC foi recusada; pedindo vínculo de novo.")
                time.sleep(1)
                continue
            falhas += 1
            texto = str(e) if isinstance(e, RuntimeError) else f"{e.__class__.__name__}: {e}"
            with _trava:
                if estado["online"]:
                    offline_desde = time.time()
                mudou_erro = estado["erro"] != texto[:200]
                estado.update(online=False, erro=texto[:200], desde=None)
            if mudou_erro or falhas % 100 == 0:
                detalhe = "" if isinstance(e, RuntimeError) else " | " + traceback.format_exc(limit=4).replace("\n", " | ")[-600:]
                S.registrar(f"Nuvem: sem conexão ({texto}). Os cadastros esperam guardados na nuvem.{detalhe}")
            time.sleep(min(60, INTERVALO * (2 ** min(falhas - 1, 4))))


def acordar():
    """Algo mudou aqui no PC (cadastro, chat, ajuste): sincroniza já, sem esperar a próxima volta."""
    _acordar.set()


def ouvir():
    """Ligação ao vivo com a nuvem (/api/pc/eventos): quando um celular cadastra, apaga, escreve no chat ou muda
    um ajuste, a nuvem avisa e o PC sincroniza na hora (em vez de esperar a próxima volta)."""
    ultimo = None
    while True:
        segredo, _ = credencial() if S and ligada() else (None, None)
        if not segredo:
            _ao_vivo["ligado"] = False
            time.sleep(5)
            continue
        base = (_endereco_ok["url"] or endereco()).rstrip("/")
        req = urllib.request.Request(base + "/api/pc/eventos", headers={**_cabecalhos(segredo), "Accept": "text/event-stream"})
        contexto = ssl.create_default_context() if base.startswith("https://") else None
        try:
            with urllib.request.urlopen(req, timeout=30, context=contexto) as r:
                if not _ao_vivo["ligado"]:
                    S.registrar("Nuvem: aviso ao vivo ligado (celulares chegam na hora).")
                _ao_vivo["ligado"] = True
                for linha in r:
                    if not linha.startswith(b"data:"):
                        continue
                    try:
                        rev = int((json.loads(linha[5:].decode("utf-8")).get("revs") or {}).get("pc") or 0)
                    except (ValueError, TypeError):
                        continue
                    if ultimo is not None and rev != ultimo:
                        _acordar.set()
                        if os.environ.get("STUDIO_NT_DEBUG_NUVEM"):
                            S.registrar(f"Nuvem (debug): aviso ao vivo rev pc {ultimo} -> {rev}")
                    ultimo = rev
            # a nuvem fecha a cada ~25 s: reconecta na hora
        except urllib.error.HTTPError as e:
            _ao_vivo["ligado"] = False
            time.sleep(60 if e.code == 404 else 10)  # nuvem antiga (sem ao vivo) ou PC ainda não ligado
        except Exception as e:
            if _ao_vivo["ligado"]:
                S.registrar(f"Nuvem: aviso ao vivo caiu ({e.__class__.__name__}); tentando de novo.")
            _ao_vivo["ligado"] = False
            time.sleep(5)


def iniciar(modulo_servidor):
    global S
    S = modulo_servidor
    threading.Thread(target=rotina, daemon=True, name="nuvem").start()
    threading.Thread(target=ouvir, daemon=True, name="nuvem-ao-vivo").start()
