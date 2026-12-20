r"""
recuperar.py — traz de volta os dados de uma instalação antiga (backup).

Como usar:
  1. Copie para dentro de <pasta dos dados>\RECUPERAR-BACKUP\ o que tiver da instalação antiga.
     Serve de qualquer jeito: a pasta antiga inteira, só a pasta "dados", só o arquivo visitantes.db,
     um .zip com tudo, ou planilhas .csv exportadas pelo Painel.
  2. Abra (ou reinicie) o programa, ou clique em "Recuperar agora" no Painel.

O que é recuperado (sem apagar nada do que já existe hoje):
  • visitantes cadastrados (os que ainda não existem aqui). Os antigos voltam a aparecer na lista
    por mais <dias para expirar> dias, e TODOS ficam guardados em visitantes-recuperados-<data>.csv
  • mensagens do chat
  • ajustes que ainda não existem aqui (inclusive senhas, se aqui ainda não tiver)
  • slides/projeção: se aqui só existe o slide padrão, os slides antigos passam a valer;
    senão, o projeto antigo vira um backup (Studio › Configurações › Backups › Restaurar)
  • biblioteca: vídeos e imagens (com nome, ajustes e o "vai e volta" pronto); vídeos/imagens soltos também entram
  • backups antigos da projeção, ffmpeg e a camada instalada

O que foi usado vai para RECUPERAR-BACKUP\_importados\ (nada é apagado) e o resultado fica em
RECUPERAR-BACKUP\RELATORIO.txt — inclusive quando nada foi reconhecido (aí ele diz o que achou).
"""

import csv
import json
import os
import shutil
import sqlite3
import tempfile
import uuid
import zipfile
from datetime import datetime, timedelta, timezone

PASTA_NOME = "RECUPERAR-BACKUP"
IGNORAR = ("LEIA-ME.txt", "RELATORIO.txt", "_importados")
PROFUNDIDADE = 6
ZIP_MAX = 8 * 1024 ** 3  # 8 GB descompactados, no máximo
LEIA = """COMO RECUPERAR UMA INSTALAÇÃO ANTIGA
=====================================

1. Copie para dentro DESTA pasta o que tiver da instalação antiga. Qualquer um serve:
   - a pasta antiga inteira (ex.: "boas-vindas-local"), ou
   - só a pasta "dados", ou só o arquivo "visitantes.db", ou
   - um arquivo .zip com tudo, ou
   - planilhas .csv de visitantes exportadas pelo Painel, ou
   - uma pasta só com os vídeos e imagens da biblioteca.
2. Feche e abra o programa (ou clique em "Recuperar agora" no Painel).
3. Pronto: visitantes, slides, vídeos, chat e ajustes antigos são juntados aos atuais.
   Nada do que já existe é apagado.

Depois, o que foi usado vai para "_importados" e o resultado fica em RELATORIO.txt.
Todos os visitantes antigos também ficam numa planilha: visitantes-recuperados-<data>.csv
"""

estado = {"ultimo": None}  # resumo da última recuperação (para o Painel)


def pasta_recuperar(pasta_dados_raiz):
    p = os.path.join(pasta_dados_raiz, PASTA_NOME)
    os.makedirs(p, exist_ok=True)
    leia = os.path.join(p, "LEIA-ME.txt")
    try:
        with open(leia, encoding="utf-8") as f:
            atual = f.read()
    except OSError:
        atual = ""
    if atual != LEIA:
        with open(leia, "w", encoding="utf-8") as f:
            f.write(LEIA)
    return p


def esperando(raiz):
    """O que está na pasta esperando para ser recuperado (para o Painel)."""
    return [n for n in os.listdir(raiz) if n not in IGNORAR and not n.startswith("visitantes-recuperados-")]


# ----------------------------- procurar -----------------------------

def _eh_sqlite(caminho):
    try:
        with open(caminho, "rb") as f:
            return f.read(16) == b"SQLite format 3\x00"
    except OSError:
        return False


def _copia_temporaria(arquivo, pasta_tmp):
    """Copia o banco (e o -wal, se houver) para não mexer no original nem travar o arquivo."""
    destino = os.path.join(pasta_tmp, f"{uuid.uuid4().hex}.db")
    shutil.copy2(arquivo, destino)
    for ext in ("-wal", "-shm"):
        if os.path.isfile(arquivo + ext):
            shutil.copy2(arquivo + ext, destino + ext)
    return destino


def _tabelas(arquivo):
    try:
        con = sqlite3.connect(arquivo)
        try:
            return {l[0] for l in con.execute("select name from sqlite_master where type = 'table'")}
        finally:
            con.close()
    except sqlite3.DatabaseError:
        return set()


def _eh_csv_visitantes(caminho):
    try:
        with open(caminho, encoding="utf-8-sig", errors="replace") as f:
            cab = f.readline()
        return "Nome completo" in cab and ";" in cab
    except OSError:
        return False


def _raiz_de(arquivo):
    """Pasta da instalação a que o arquivo pertence: a de cima de "dados", ou a própria pasta dele."""
    pai = os.path.dirname(arquivo)
    if os.path.basename(pai).lower() in ("dados", "backups"):
        avo = os.path.dirname(pai)
        if os.path.basename(pai).lower() == "backups" and os.path.basename(avo).lower() == "dados":
            return os.path.dirname(avo)
        return avo
    return pai


def _extrair_zips(raiz, rel):
    """Abre os .zip (com proteção contra caminhos maliciosos) em _extraidos/<nome>."""
    for atual, pastas, arquivos in os.walk(raiz):
        pastas[:] = [p for p in pastas if not p.startswith(("_importados", "_extraidos"))]
        for nome in arquivos:
            if not nome.lower().endswith(".zip"):
                continue
            zarq = os.path.join(atual, nome)
            destino = os.path.join(raiz, "_extraidos", f"{os.path.splitext(nome)[0]}-{uuid.uuid4().hex[:6]}")
            try:
                with zipfile.ZipFile(zarq) as z:
                    if sum(i.file_size for i in z.infolist()) > ZIP_MAX:
                        rel["avisos"].append(f"{nome}: grande demais para abrir sozinho (descompacte e copie a pasta)")
                        continue
                    base = os.path.realpath(destino)
                    for i in z.infolist():
                        alvo = os.path.realpath(os.path.join(destino, i.filename))
                        if not (alvo == base or alvo.startswith(base + os.sep)):
                            raise ValueError(f"caminho inválido dentro do zip: {i.filename}")
                    z.extractall(destino)
                rel["usados"].append(zarq)
                rel["zips"] += 1
            except (OSError, zipfile.BadZipFile, ValueError, RuntimeError) as e:
                shutil.rmtree(destino, ignore_errors=True)
                rel["avisos"].append(f"{nome}: não deu para abrir o zip ({e})")


def _procurar(raiz):
    """Acha bancos com visitantes, projetos de slides, planilhas e o resto (até PROFUNDIDADE níveis)."""
    achado = {"bancos": [], "projetos": [], "csvs": [], "raizes": [], "vistos": []}
    for atual, pastas, arquivos in os.walk(raiz):
        rel = os.path.relpath(atual, raiz)
        nivel = 0 if rel == "." else rel.count(os.sep) + 1
        pastas[:] = [p for p in pastas if not p.startswith("_importados") and p not in ("node_modules", ".git")]
        if nivel >= PROFUNDIDADE:
            pastas[:] = []
        for nome in arquivos:
            if nivel == 0 and nome in IGNORAR or nome.startswith("visitantes-recuperados-"):
                continue
            caminho = os.path.join(atual, nome)
            if len(achado["vistos"]) < 40:
                achado["vistos"].append(os.path.relpath(caminho, raiz))
            baixo = nome.lower()
            if baixo.endswith((".db", ".sqlite", ".sqlite3", ".bak")) and _eh_sqlite(caminho):
                achado["bancos"].append(caminho)
            elif baixo == "projecao.json":
                achado["projetos"].append(caminho)
            elif baixo.endswith(".csv") and _eh_csv_visitantes(caminho):
                achado["csvs"].append(caminho)
            elif baixo == "biblioteca.json":
                achado["raizes"].append(_raiz_de(caminho))
        if os.path.isdir(os.path.join(atual, "biblioteca", "midia")):
            achado["raizes"].append(atual)
    for lista in ("bancos", "projetos", "csvs"):
        achado["raizes"] += [_raiz_de(a) for a in achado[lista]]
    vistas, unicas = set(), []
    for r in achado["raizes"]:
        k = os.path.normcase(os.path.abspath(r))
        if k not in vistas:
            vistas.add(k)
            unicas.append(r)
    achado["raizes"] = unicas
    return achado


# ----------------------------- juntar -----------------------------

def _colunas(con, banco, tabela):
    try:
        return [l[1] for l in con.execute(f"pragma {banco}.table_info({tabela})")]
    except sqlite3.DatabaseError:
        return []


def _escrever_csv(caminho, linhas):
    """Planilha com todos os visitantes antigos (abre certo no Excel)."""
    rotulos = {"adulto": "Adulto", "crianca": "Criança"}
    ni = "Não informado"
    novo = not os.path.isfile(caminho)
    with open(caminho, "a", encoding="utf-8-sig" if novo else "utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";")
        if novo:
            w.writerow(["Data", "Culto/Evento", "Nome completo", "Idade", "Classificação", "Telefone", "Anônimo",
                        "Cadastrado em"])
        for l in linhas:
            try:
                quando = datetime.fromisoformat(str(l["criado_em"]).replace("Z", "+00:00")).astimezone()
                cad = quando.strftime("%d/%m/%Y %H:%M")
            except ValueError:
                quando, cad = None, str(l["criado_em"])
            dia = l["data_culto"] or (quando.strftime("%Y-%m-%d") if quando else "")
            try:
                dia = datetime.strptime(dia, "%Y-%m-%d").strftime("%d/%m/%Y")
            except ValueError:
                pass
            lista = (l["culto"] or "Cadastros anteriores") + (" (evento)" if l["tipo_lista"] == "evento" else "")
            w.writerow([dia, lista, l["nome_completo"] or ni, ni if l["idade"] is None else l["idade"],
                        rotulos.get(l["classificacao"], ni), l["telefone"] or ni,
                        "Sim" if l["anonimo"] else "Não", cad])


def _juntar_banco(db, trava, arquivo, rel, novo_expira, agora_iso, csv_saida):
    """Junta visitantes, chat e ajustes que faltam, a partir de um banco antigo (cópia temporária)."""
    with trava:
        if "visitantes" not in {l[0] for l in db.execute("select name from main.sqlite_master where type='table'")}:
            return
        db.execute("attach database ? as antigo", (arquivo,))
        try:
            atuais = _colunas(db, "main", "visitantes")
            velhas = _colunas(db, "antigo", "visitantes")
            if "criado_em" in velhas:
                # Lista de cada cadastro: as instalações bem antigas não tinham culto/data
                expr = {c: f"a.{c}" for c in atuais if c in velhas}
                if "culto" not in velhas:
                    expr["culto"] = "'Cadastros anteriores'"
                    expr["tipo_lista"] = "'evento'"
                    expr["data_culto"] = "coalesce(date(a.criado_em, 'localtime'), substr(a.criado_em, 1, 10))"
                if "id" not in velhas:
                    expr["id"] = "lower(hex(randomblob(16)))"
                if "expira_em" in atuais:
                    # Os que já tinham vencido voltam a aparecer por mais <dias para expirar> dias
                    expr["expira_em"] = ("case when a.expira_em is not null and julianday(a.expira_em) > julianday(:novo) "
                                         "then a.expira_em else :novo end") if "expira_em" in velhas else ":novo"
                for obrig, valor in (("anonimo", "0"),):
                    if obrig in atuais and obrig not in expr:
                        expr[obrig] = valor
                cols = [c for c in atuais if c in expr]
                nome = "coalesce(a.nome_completo, '')" if "nome_completo" in velhas else "''"
                ja_existe = (f"exists (select 1 from main.visitantes v where "
                             f"{'v.id = a.id or ' if 'id' in velhas else ''}"
                             f"(coalesce(v.nome_completo, '') = {nome} and v.criado_em = a.criado_em))")
                total = db.execute("select count(*) from antigo.visitantes").fetchone()[0]
                vencidos = 0
                if "expira_em" in velhas:
                    vencidos = db.execute(f"select count(*) from antigo.visitantes a where not {ja_existe} "
                                          "and (a.expira_em is null or julianday(a.expira_em) <= julianday(:agora))",
                                          {"agora": agora_iso}).fetchone()[0]
                antes = db.total_changes
                db.execute(f"insert into main.visitantes ({', '.join(cols)}) "
                           f"select {', '.join(expr[c] for c in cols)} from antigo.visitantes a where not {ja_existe}",
                           {"novo": novo_expira})
                novos = db.total_changes - antes
                rel["visitantes"] += novos
                rel["ja_tinha"] += total - novos
                rel["reativados"] += min(vencidos, novos)
                # Planilha com todos os antigos (para guardar, mesmo depois que vencerem de novo)
                sel = {c: (f"a.{c}" if c in velhas else "null") for c in
                       ("nome_completo", "idade", "classificacao", "telefone", "anonimo", "culto", "tipo_lista",
                        "data_culto", "criado_em")}
                db.row_factory, antigo_rf = sqlite3.Row, db.row_factory
                try:
                    linhas = db.execute(f"select {', '.join(f'{v} as {k}' for k, v in sel.items())} "
                                        "from antigo.visitantes a order by a.criado_em").fetchall()
                finally:
                    db.row_factory = antigo_rf
                if linhas:
                    _escrever_csv(csv_saida, linhas)
                    rel["planilha"] += len(linhas)
            # Chat (sem duplicar: mesma origem, texto e hora)
            atuais = _colunas(db, "main", "chat")
            velhas = _colunas(db, "antigo", "chat")
            base = [c for c in ("origem", "aparelho", "autor", "texto", "criado_em") if c in atuais and c in velhas]
            if len(base) == 5:
                antes = db.total_changes
                db.execute(
                    "insert into main.chat (origem, aparelho, autor, texto, criado_em) "
                    "select a.origem, a.aparelho, a.autor, a.texto, a.criado_em from antigo.chat a "
                    "where not exists (select 1 from main.chat c where c.origem = a.origem and c.texto = a.texto "
                    "and c.criado_em = a.criado_em)")
                rel["chat"] += db.total_changes - antes
            # Ajustes que ainda não existem aqui (não troca nada que já está definido)
            if _colunas(db, "antigo", "configuracoes"):
                antes = db.total_changes
                db.execute("insert or ignore into main.configuracoes (chave, valor) "
                           "select chave, valor from antigo.configuracoes "
                           "where chave not in ('nuvem_chave', 'nuvem_chat_ultimo', 'nuvem_pc', 'nuvem_chave_recusada')")
                rel["ajustes"] += db.total_changes - antes
            db.commit()
        finally:
            db.execute("detach database antigo")


def _juntar_csv(db, trava, arquivo, rel, novo_expira):
    """Planilha exportada pelo Painel (Data;Culto/Evento;Nome completo;Idade;Classificação;Telefone;Anônimo;Cadastrado em)."""
    ni = "Não informado"
    classes = {"Adulto": "adulto", "Criança": "crianca"}
    with open(arquivo, encoding="utf-8-sig", errors="replace", newline="") as f:
        linhas = list(csv.DictReader(f, delimiter=";"))
    with trava:
        for l in linhas:
            nome = (l.get("Nome completo") or "").strip()
            nome = None if nome in ("", ni) else nome[:120]
            try:
                criado = datetime.strptime((l.get("Cadastrado em") or "").strip(), "%d/%m/%Y %H:%M").astimezone()
            except ValueError:
                continue
            criado_iso = criado.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            if db.execute("select 1 from visitantes where coalesce(nome_completo, '') = ? and substr(criado_em, 1, 16) = ?",
                          (nome or "", criado_iso[:16])).fetchone():
                rel["ja_tinha"] += 1
                continue
            lista = (l.get("Culto/Evento") or "Cadastros anteriores").strip()
            tipo = "evento" if lista.endswith(" (evento)") else "culto"
            lista = lista.removesuffix(" (evento)")[:60] or "Cadastros anteriores"
            try:
                dia = datetime.strptime((l.get("Data") or "").strip(), "%d/%m/%Y").date().isoformat()
            except ValueError:
                dia = criado.date().isoformat()
            idade = (l.get("Idade") or "").strip()
            idade = int(idade) if idade.isdigit() and int(idade) <= 130 else None
            tel = (l.get("Telefone") or "").strip()
            db.execute("insert into visitantes (id, nome_completo, idade, classificacao, telefone, anonimo, culto, tipo_lista, "
                       "data_culto, criado_em, expira_em) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (str(uuid.uuid4()), nome, idade, classes.get((l.get("Classificação") or "").strip()),
                        None if tel in ("", ni) else tel[:30], 1 if (l.get("Anônimo") or "").strip() == "Sim" else 0,
                        lista, tipo, dia, criado_iso, novo_expira))
            rel["visitantes"] += 1
            rel["reativados"] += 1
        db.commit()


SLIDES_DE_FABRICA = {"Exemplo", "Visitantes de hoje (recepção)", "Visitantes"}


def _so_slide_padrao(caminho):
    """O projeto atual ainda é o de fábrica (instalação nova, só os slides de exemplo)?"""
    try:
        with open(caminho, encoding="utf-8") as f:
            p = json.load(f)
        nomes = {str(s.get("nome") or "") for s in (p.get("slides") or []) if isinstance(s, dict)}
        return nomes <= SLIDES_DE_FABRICA
    except (OSError, ValueError, AttributeError):
        return True


def _copiar_se_falta(origem, destino, rel, chave):
    if os.path.isfile(origem) and not os.path.exists(destino):
        os.makedirs(os.path.dirname(destino), exist_ok=True)
        shutil.copy2(origem, destino)
        rel[chave] += 1


def _primeiro(*caminhos):
    return next((c for c in caminhos if os.path.isfile(c)), None)


EXT_MIDIA = {".mp4", ".m4v", ".webm", ".ogv", ".ogg", ".mov", ".mkv", ".avi", ".wmv", ".mpg", ".mpeg", ".flv",
             ".3gp", ".ts", ".m2ts", ".mts", ".vob", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif"}
PASTAS_DO_PROGRAMA = {"assets", "css", "js", "recepcao", "camada-projecao", "node_modules", "ferramentas", "functions",
                      "nucleo", "__pycache__", ".git", "_importados", "icones", "fontes", "dist", "build"}


def _eh_midia(nome):
    return os.path.splitext(nome)[1].lower() in EXT_MIDIA and not nome.endswith((".parcial", ".tmp"))


def _mesmo_arquivo(a, b):
    """Mesmo tamanho e mesmo começo/fim: é o mesmo vídeo/imagem (sem ler gigabytes)."""
    try:
        if os.path.getsize(a) != os.path.getsize(b):
            return False
        with open(a, "rb") as fa, open(b, "rb") as fb:
            if fa.read(65536) != fb.read(65536):
                return False
            fa.seek(-min(65536, os.path.getsize(a)), os.SEEK_END)
            fb.seek(-min(65536, os.path.getsize(b)), os.SEEK_END)
            return fa.read() == fb.read()
    except OSError:
        return False


def _nome_livre(pasta, nome):
    base, ext = os.path.splitext(nome)
    i = 2
    while os.path.exists(os.path.join(pasta, f"{base} ({i}){ext}")):
        i += 1
    return f"{base} ({i}){ext}"


def _copiar_midia(origem, midia_atual, rel):
    """Copia um vídeo/imagem para a biblioteca. Devolve o nome usado (ou o do igual que já existe)."""
    nome = os.path.basename(origem)
    os.makedirs(midia_atual, exist_ok=True)
    destino = os.path.join(midia_atual, nome)
    if os.path.exists(destino):
        if _mesmo_arquivo(origem, destino):
            rel["midia_ja"] += 1
            return nome
        nome = _nome_livre(midia_atual, nome)
        destino = os.path.join(midia_atual, nome)
    shutil.copy2(origem, destino)
    rel["midias"] += 1
    return nome


def _ler_lista(caminho):
    try:
        with open(caminho, encoding="utf-8") as f:
            dados = json.load(f)
        return [m for m in dados if isinstance(m, dict)] if isinstance(dados, list) else []
    except (OSError, ValueError):
        return []


def _juntar_biblioteca(velha, pasta_raiz, rel):
    """Vídeos e imagens da biblioteca antiga, com nomes, ajustes e o "vai e volta" já pronto.
    Devolve {id antigo: id atual} para os slides antigos continuarem apontando para a mídia certa."""
    dados_atual = os.path.join(pasta_raiz, "dados")
    midia_atual = os.path.join(pasta_raiz, "biblioteca", "midia")
    midia_velha = os.path.join(velha, "biblioteca", "midia")
    bib_velha = _primeiro(os.path.join(velha, "dados", "biblioteca.json"), os.path.join(velha, "biblioteca.json"),
                          os.path.join(velha, "biblioteca", "biblioteca.json"))
    if not os.path.isdir(midia_velha) and not bib_velha:
        return {}
    bib_atual = os.path.join(dados_atual, "biblioteca.json")
    atuais = _ler_lista(bib_atual)
    por_arquivo = {m.get("arquivo"): m for m in atuais}
    ids = {m.get("id") for m in atuais}
    usado = {}  # arquivo antigo -> arquivo na biblioteca de hoje
    if os.path.isdir(midia_velha):
        for nome in sorted(os.listdir(midia_velha)):
            origem = os.path.join(midia_velha, nome)
            if os.path.isfile(origem) and _eh_midia(nome):
                usado[nome] = _copiar_midia(origem, midia_atual, rel)
    mapa, juntos = {}, list(atuais)
    for m in (_ler_lista(bib_velha) if bib_velha else []):
        arq = usado.get(m.get("arquivo"), m.get("arquivo"))
        if not arq or not os.path.isfile(os.path.join(midia_atual, arq)):
            continue
        igual = por_arquivo.get(arq)
        if igual is not None:  # o mesmo arquivo já está na biblioteca de hoje
            if m.get("id") and igual.get("id") and m["id"] != igual["id"]:
                mapa[m["id"]] = igual["id"]
            continue
        novo = dict(m, arquivo=arq)
        if not novo.get("id") or novo["id"] in ids:
            novo["id"] = f"m{uuid.uuid4().hex[:10]}"
            if m.get("id"):
                mapa[m["id"]] = novo["id"]
        rev = usado.get(novo.get("reverso"), novo.get("reverso"))
        if rev and os.path.isfile(os.path.join(midia_atual, rev)):
            novo["reverso"] = rev
        else:
            novo["reverso"], novo["estadoReverso"] = None, None
        juntos.append(novo)
        ids.add(novo["id"])
        por_arquivo[arq] = novo
        rel["biblioteca"] += 1
    if len(juntos) != len(atuais):
        os.makedirs(dados_atual, exist_ok=True)
        with open(bib_atual + ".tmp", "w", encoding="utf-8") as f:
            json.dump(juntos, f, ensure_ascii=False, indent=1)
        os.replace(bib_atual + ".tmp", bib_atual)
    return mapa


def _trocar_ids(dados, mapa):
    """Troca as referências "midia": <id antigo> pelos ids de hoje (slides e fundos)."""
    if isinstance(dados, dict):
        return {k: (mapa.get(v, v) if k == "midia" and isinstance(v, str) else _trocar_ids(v, mapa)) for k, v in dados.items()}
    if isinstance(dados, list):
        return [_trocar_ids(v, mapa) for v in dados]
    return dados


def _copiar_projeto(origem, destino, mapa):
    if not mapa:
        shutil.copy2(origem, destino)
        return
    with open(origem, encoding="utf-8") as f:
        dados = json.load(f)
    with open(destino, "w", encoding="utf-8") as f:
        json.dump(_trocar_ids(dados, mapa), f, ensure_ascii=False, indent=1)


def _midia_solta(raiz, raizes, pasta_raiz, rel):
    """Vídeos e imagens soltos na RECUPERAR-BACKUP (ou numa pasta qualquer de vídeos) entram na biblioteca."""
    midia_atual = os.path.join(pasta_raiz, "biblioteca", "midia")
    chaves = [os.path.normcase(os.path.abspath(r)) for r in raizes]

    def tem_instalacao(p):
        k = os.path.normcase(os.path.abspath(p))
        return any(c == k or c.startswith(k + os.sep) for c in chaves)

    entradas = [os.path.join(raiz, n) for n in esperando(raiz) if n != "_extraidos"]
    extraidos = os.path.join(raiz, "_extraidos")
    if os.path.isdir(extraidos):
        entradas += [os.path.join(extraidos, n) for n in os.listdir(extraidos)]
    for p in entradas:
        if os.path.isfile(p):
            if _eh_midia(p):
                _copiar_midia(p, midia_atual, rel)
            continue
        if not os.path.isdir(p) or tem_instalacao(p):
            continue
        if os.path.basename(p).lower() in ("biblioteca", "dados", "backups") and tem_instalacao(os.path.dirname(p)):
            continue  # é a biblioteca da instalação que está solta na pasta (já foi juntada)
        for atual, pastas, arquivos in os.walk(p):
            pastas[:] = [d for d in pastas if d.lower() not in PASTAS_DO_PROGRAMA]
            for nome in sorted(arquivos):
                if _eh_midia(nome):
                    _copiar_midia(os.path.join(atual, nome), midia_atual, rel)


def _juntar_resto(velha, pasta_raiz, rel, ja_restaurou_slides):
    """Biblioteca, slides, backups da projeção, ffmpeg e camada de uma instalação antiga."""
    dados_atual = os.path.join(pasta_raiz, "dados")
    mapa = _juntar_biblioteca(velha, pasta_raiz, rel)

    proj_velho = _primeiro(os.path.join(velha, "dados", "projecao.json"), os.path.join(velha, "projecao.json"))
    proj_atual = os.path.join(dados_atual, "projecao.json")
    if proj_velho:
        os.makedirs(os.path.join(dados_atual, "backups"), exist_ok=True)
        carimbo = f"{datetime.now():%Y-%m-%d_%H-%M-%S}-{uuid.uuid4().hex[:4]}"
        _copiar_projeto(proj_velho, os.path.join(dados_atual, "backups", f"projecao-recuperado-{carimbo}.json"), mapa)
        if not ja_restaurou_slides and (not os.path.isfile(proj_atual) or _so_slide_padrao(proj_atual)):
            if os.path.isfile(proj_atual):
                shutil.copy2(proj_atual, os.path.join(dados_atual, "backups", f"projecao-antes-de-recuperar-{carimbo}.json"))
            _copiar_projeto(proj_velho, proj_atual, mapa)
            rel["projeto"] = "slides antigos restaurados"
        else:
            rel["projeto"] = ("os slides de hoje foram mantidos; os antigos ficaram como backup "
                              "(Studio › Configurações › Backups › Restaurar)")

    for bk in (os.path.join(velha, "dados", "backups"), os.path.join(velha, "backups")):
        if os.path.isdir(bk):
            for nome in os.listdir(bk):
                destino = os.path.join(dados_atual, "backups", nome)
                if nome.endswith(".json") and not os.path.exists(destino):
                    os.makedirs(os.path.dirname(destino), exist_ok=True)
                    try:
                        _copiar_projeto(os.path.join(bk, nome), destino, mapa)
                        rel["backups"] += 1
                    except (OSError, ValueError):
                        pass

    for nome in ("ffmpeg.exe", "ffprobe.exe"):
        _copiar_se_falta(os.path.join(velha, "ferramentas", nome), os.path.join(pasta_raiz, "ferramentas", nome), rel, "ferramentas")
    nm_velho = os.path.join(velha, "camada-projecao", "node_modules")
    nm_atual = os.path.join(pasta_raiz, "camada-projecao", "node_modules")
    if os.path.isdir(os.path.join(nm_velho, "electron")) and not os.path.isdir(os.path.join(nm_atual, "electron")):
        shutil.copytree(nm_velho, nm_atual, dirs_exist_ok=True)
        rel["avisos"].append("camada da projeção (Electron) copiada")


def _guardar_importados(raiz):
    """Move tudo o que estava esperando para _importados/<data> (nada é apagado)."""
    destino = os.path.join(raiz, "_importados", f"{datetime.now():%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:4]}")
    os.makedirs(destino, exist_ok=True)
    erros = []
    for nome in esperando(raiz):
        try:
            shutil.move(os.path.join(raiz, nome), os.path.join(destino, nome))
        except OSError as e:
            erros.append(f"não foi possível mover {nome} para _importados ({e})")
    return erros


def recuperar(pasta_raiz, db, trava, registrar, dias_expirar=7):
    """Procura dados antigos em RECUPERAR-BACKUP e junta tudo. Devolve o relatório (ou None se a pasta está vazia)."""
    raiz = pasta_recuperar(pasta_raiz)
    if not esperando(raiz):
        return None
    agora = datetime.now(timezone.utc)
    iso = lambda d: d.isoformat(timespec="milliseconds").replace("+00:00", "Z")  # noqa: E731
    novo_expira = iso(agora + timedelta(days=max(1, int(dias_expirar or 7))))
    csv_saida = os.path.join(raiz, f"visitantes-recuperados-{datetime.now():%Y-%m-%d_%H-%M-%S}.csv")
    rel = {"visitantes": 0, "ja_tinha": 0, "reativados": 0, "planilha": 0, "chat": 0, "ajustes": 0, "midias": 0,
           "midia_ja": 0, "biblioteca": 0, "ferramentas": 0, "backups": 0, "zips": 0, "projeto": "", "avisos": [], "usados": []}

    _extrair_zips(raiz, rel)
    achado = _procurar(raiz)
    pasta_tmp = tempfile.mkdtemp(prefix="recuperar-")
    try:
        bancos_ok = 0
        for banco in achado["bancos"]:
            try:
                copia = _copia_temporaria(banco, pasta_tmp)
                if "visitantes" not in _tabelas(copia) and "configuracoes" not in _tabelas(copia):
                    continue
                _juntar_banco(db, trava, copia, rel, novo_expira, iso(agora), csv_saida)
                bancos_ok += 1
            except Exception as e:  # registra e segue com os outros
                rel["avisos"].append(f"ERRO em {os.path.relpath(banco, raiz)}: {e}")
                registrar(f"Recuperação: erro em {banco}: {e}")
        for planilha in achado["csvs"]:
            try:
                _juntar_csv(db, trava, planilha, rel, novo_expira)
            except Exception as e:
                rel["avisos"].append(f"ERRO em {os.path.relpath(planilha, raiz)}: {e}")
        restaurou = False
        for velha in achado["raizes"]:
            try:
                _juntar_resto(velha, pasta_raiz, rel, restaurou)
                restaurou = restaurou or rel["projeto"].startswith("slides antigos restaurados")
            except Exception as e:
                rel["avisos"].append(f"ERRO em {os.path.relpath(velha, raiz)}: {e}")
                registrar(f"Recuperação: erro em {velha}: {e}")
        try:
            _midia_solta(raiz, achado["raizes"], pasta_raiz, rel)
        except Exception as e:
            rel["avisos"].append(f"ERRO ao copiar vídeos/imagens soltos: {e}")
    finally:
        shutil.rmtree(pasta_tmp, ignore_errors=True)

    reconheceu = bancos_ok or achado["csvs"] or achado["projetos"] or achado["raizes"] or rel["midias"] or rel["midia_ja"]
    linhas = [f"Recuperação em {datetime.now():%d/%m/%Y %H:%M}", ""]
    if reconheceu:
        rel["avisos"] += _guardar_importados(raiz)
        linhas += [
            f"Bancos de visitantes lidos: {bancos_ok}   Planilhas .csv: {len(achado['csvs'])}   Zips abertos: {rel['zips']}",
            f"Visitantes novos: {rel['visitantes']}"
            + (f" ({rel['reativados']} já tinham vencido e voltam a aparecer por {dias_expirar} dias)" if rel["reativados"] else ""),
            f"Visitantes que já existiam aqui: {rel['ja_tinha']}",
            f"Planilha com todos os visitantes antigos: {os.path.basename(csv_saida)} ({rel['planilha']} linhas)"
            if rel["planilha"] else "Planilha: nenhum visitante nos bancos antigos",
            f"Mensagens do chat: {rel['chat']}   Ajustes que faltavam: {rel['ajustes']}",
            f"Slides: {rel['projeto'] or 'nenhum projecao.json encontrado'}",
            f"Biblioteca: {rel['midias']} vídeo(s)/imagem(ns) copiados, {rel['biblioteca']} item(ns) novos com nome e ajustes"
            + (f", {rel['midia_ja']} já estavam aqui" if rel["midia_ja"] else ""),
            f"Backups da projeção: {rel['backups']}   Ferramentas (ffmpeg): {rel['ferramentas']}",
            "", "O que foi usado está em _importados (nada foi apagado)."]
        resumo = (f"Backup recuperado: {rel['visitantes']} visitante(s) novo(s), {rel['ja_tinha']} já existiam, "
                  f"biblioteca: {rel['midias']} vídeo(s)/imagem(ns) novos ({rel['midia_ja']} já existiam), "
                  f"{rel['chat']} mensagem(ns), {rel['ajustes']} ajuste(s). "
                  f"Slides: {rel['projeto'] or 'nenhum'}.")
        ok = True
    else:
        linhas += ["NADA FOI RECONHECIDO. Os arquivos continuam na pasta.",
                   "Procurei: visitantes.db (ou outro banco .db com visitantes), projecao.json, biblioteca\\midia,",
                   "vídeos e imagens, arquivos .zip e planilhas .csv exportadas pelo Painel.", "", "Arquivos que encontrei:"]
        linhas += [f"  {v}" for v in achado["vistos"]] or ["  (nenhum)"]
        resumo = ("Nada reconhecido na pasta RECUPERAR-BACKUP. Copie a pasta antiga que tem dados\\visitantes.db "
                  "(veja RELATORIO.txt).")
        ok = False
        shutil.rmtree(os.path.join(raiz, "_extraidos"), ignore_errors=True)  # o zip continua lá
    linhas += [""] + [f"Aviso: {a}" for a in rel["avisos"]]
    texto = "\n".join(linhas).rstrip() + "\n"
    with open(os.path.join(raiz, "RELATORIO.txt"), "w", encoding="utf-8") as f:
        f.write(texto)
    registrar(resumo)
    estado["ultimo"] = {"em": datetime.now().isoformat(timespec="seconds"), "resumo": resumo, "relatorio": texto,
                        "ok": ok, "visitantes": rel["visitantes"], "jaTinha": rel["ja_tinha"], "midias": rel["midias"],
                        "slides": rel["projeto"].startswith("slides antigos restaurados")}
    return estado["ultimo"]
