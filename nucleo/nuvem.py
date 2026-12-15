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
# Reserva (mesmo banco D1): usada se o endereço principal falhar
ENDERECOS_RESERVA = ["https://cadastrar-recepcao.midiant-igarassu.workers.dev"]
INTERVALO = 5          # segundos entre sincronizações
INTERVALO_RAPIDO = 1   # logo depois de receber algo (para confirmar e mandar a lista atualizada)

S = None  # o módulo servidor (funções do banco, avisos etc.)
estado = {"online": False, "ultimaOk": None, "erro": "", "recebidos": 0, "ultimosNomes": [], "desde": None, "chegada": None}
_trava = threading.Lock()
_confirmar = {"visitantes": [], "comandos": [], "chat": []}
_ultimo_hash_listas = {"h": None, "em": 0}


# ----------------------------- Configuração -----------------------------

def endereco():
    return (S.ler_cfg("nuvem_endereco") or ENDERECO_PADRAO).rstrip("/")


_endereco_ok = {"url": None}


def enderecos():
    """O que funcionou por último primeiro; depois o principal e as reservas."""
    lista = [endereco()] + [e for e in ENDERECOS_RESERVA if not S.ler_cfg("nuvem_endereco")]
    if _endereco_ok["url"] in lista:
        lista.remove(_endereco_ok["url"])
        lista.insert(0, _endereco_ok["url"])
    return lista


def chave():
    return os.environ.get("STUDIO_NT_CHAVE_NUVEM") or S.ler_cfg("nuvem_chave") or ""


def ligada():
    return (S.ler_cfg("nuvem_ligada") or "sim") == "sim" and bool(chave())


def gerar_chave():
    nova = secrets.token_urlsafe(32)
    S.gravar_cfg("nuvem_chave", nova)
    _ultimo_hash_listas["h"] = None
    return nova


def info():
    with _trava:
        e = dict(estado)
    c = chave()
    return {**e, "ligada": ligada(), "configurada": bool(c), "endereco": endereco(),
            "chaveFinal": c[-4:] if c else "", "chaveDoAmbiente": bool(os.environ.get("STUDIO_NT_CHAVE_NUVEM"))}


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
                                             "idadeCrianca": int(S.ler_cfg("idade_crianca"))}, {}),
        "senha": _seguro("senha", verificador_senha, None),
        "finalizadas": _seguro("finalizadas", S.listas_finalizadas, {}),
        "chat": _seguro("chat", chat_para_enviar, []),
        "confirmar": {k: list(v) for k, v in _confirmar.items()},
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
    return nomes, bool(novos_conf["visitantes"] or novos_conf["comandos"] or novos_conf["chat"])


def _enviar(base, corpo):
    req = urllib.request.Request(base + "/api/pc/sincronizar", data=corpo, method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {chave().strip()}",
        "User-Agent": f"StudioProjecaoNT/{S.VERSAO}"})
    contexto = ssl.create_default_context() if base.startswith("https://") else None
    try:
        with urllib.request.urlopen(req, timeout=20, context=contexto) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read().decode("utf-8")).get("erro")
        except Exception:
            msg = None
        erro = RuntimeError(msg or f"A nuvem respondeu {e.code}.")
        erro.definitivo = e.code in (400, 401, 403, 413)  # chave errada etc.: não adianta tentar a reserva
        raise erro
    except urllib.error.URLError as e:
        raise RuntimeError(f"Sem internet ou nuvem fora do ar ({getattr(e, 'reason', e)}).")


def sincronizar():
    pedido = montar_pedido()
    h = pedido.pop("_hash", None)
    corpo = json.dumps(pedido, ensure_ascii=False, default=str).encode("utf-8")
    ultimo_erro = None
    for base in enderecos():
        try:
            resp = _enviar(base, corpo)
            _endereco_ok["url"] = base
            break
        except RuntimeError as e:
            ultimo_erro = e
            if getattr(e, "definitivo", False):
                raise
    else:
        raise ultimo_erro
    # Deu certo: o que foi confirmado já foi apagado lá; a lista mandada vale como a última
    for k in _confirmar:
        _confirmar[k] = []
    if h:
        _ultimo_hash_listas.update(h=h, em=time.time())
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
        try:
            nomes, recebeu = sincronizar()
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
            time.sleep(INTERVALO_RAPIDO if recebeu else INTERVALO)
        except Exception as e:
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


def iniciar(modulo_servidor):
    global S
    S = modulo_servidor
    threading.Thread(target=rotina, daemon=True, name="nuvem").start()
