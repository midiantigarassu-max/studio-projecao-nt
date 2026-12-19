r"""
recuperar.py — traz de volta os dados de uma instalação antiga (backup).

Como usar:
  1. Copie a PASTA ANTIGA inteira (ex.: boas-vindas-local) para dentro de
        <pasta dos dados>\RECUPERAR-BACKUP\
  2. Abra (ou reinicie) o programa. Ele junta tudo sozinho e avisa no Painel.

O que é recuperado (sem apagar nada do que já existe hoje):
  • visitantes cadastrados (os que ainda não existem aqui)
  • mensagens do chat
  • ajustes que ainda não existem aqui (inclusive senhas, se aqui ainda não tiver)
  • slides/projeção: se aqui só existe o slide padrão, os slides antigos passam a valer;
    senão, o projeto antigo vira um backup (Studio › Configurações › Backups › Restaurar)
  • backups antigos da projeção, vídeos/imagens da biblioteca, ffmpeg e a camada instalada

Depois de recuperada, a pasta antiga vai para RECUPERAR-BACKUP\_importados\ (nada é apagado)
e um relatório fica em RECUPERAR-BACKUP\RELATORIO.txt.
"""

import json
import os
import shutil
import sqlite3
from datetime import datetime

PASTA_NOME = "RECUPERAR-BACKUP"
LEIA = """COMO RECUPERAR UMA INSTALAÇÃO ANTIGA
=====================================

1. Copie a pasta antiga INTEIRA do sistema (por exemplo "boas-vindas-local",
   a que tem a pasta "dados" dentro) para dentro DESTA pasta.
2. Abra o programa (ou feche e abra de novo).
3. Pronto: visitantes, slides, vídeos, chat e ajustes antigos são juntados aos atuais.
   Nada do que já existe é apagado.

Depois, a pasta antiga vai para "_importados" e o resultado fica em RELATORIO.txt.
"""

estado = {"ultimo": None}  # resumo da última recuperação (para o Painel)


def pasta_recuperar(pasta_dados_raiz):
    p = os.path.join(pasta_dados_raiz, PASTA_NOME)
    os.makedirs(p, exist_ok=True)
    leia = os.path.join(p, "LEIA-ME.txt")
    if not os.path.isfile(leia):
        with open(leia, "w", encoding="utf-8") as f:
            f.write(LEIA)
    return p


def _achar_instalacoes(raiz, limite=4):
    """Pastas dentro de RECUPERAR-BACKUP que parecem uma instalação (têm dados\\visitantes.db ou projecao.json)."""
    achadas = []
    for atual, pastas, _ in os.walk(raiz):
        rel = os.path.relpath(atual, raiz)
        nivel = 0 if rel == "." else rel.count(os.sep) + 1
        pastas[:] = [p for p in pastas if not p.startswith("_importados")]
        if nivel > limite:
            pastas[:] = []
            continue
        dados = os.path.join(atual, "dados")
        if os.path.isfile(os.path.join(dados, "visitantes.db")) or os.path.isfile(os.path.join(dados, "projecao.json")):
            achadas.append(atual)
            pastas[:] = []  # não procura de novo dentro dela
    return achadas


def _colunas(con, banco, tabela):
    try:
        return [l[1] for l in con.execute(f"pragma {banco}.table_info({tabela})")]
    except sqlite3.DatabaseError:
        return []


def _juntar_banco(db, trava, arquivo, rel):
    """Junta visitantes, chat e ajustes que faltam, a partir do banco antigo."""
    with trava:
        db.execute("attach database ? as antigo", (arquivo,))
        try:
            # Visitantes
            atuais = _colunas(db, "main", "visitantes")
            velhas = _colunas(db, "antigo", "visitantes")
            comuns = [c for c in atuais if c in velhas]
            if "id" in comuns:
                cols = ", ".join(comuns)
                antes = db.total_changes
                db.execute(f"insert or ignore into main.visitantes ({cols}) select {cols} from antigo.visitantes")
                rel["visitantes"] += db.total_changes - antes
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


def recuperar(pasta_raiz, db, trava, registrar):
    """Procura instalações antigas em RECUPERAR-BACKUP e junta tudo. Devolve o relatório (ou None)."""
    raiz = pasta_recuperar(pasta_raiz)
    instalacoes = _achar_instalacoes(raiz)
    if not instalacoes:
        return None
    dados_atual = os.path.join(pasta_raiz, "dados")
    midia_atual = os.path.join(pasta_raiz, "biblioteca", "midia")
    linhas = [f"Recuperação em {datetime.now():%d/%m/%Y %H:%M}", ""]
    total = {"visitantes": 0, "chat": 0, "ajustes": 0, "midias": 0, "backups": 0}
    for velha in instalacoes:
        rel = {"visitantes": 0, "chat": 0, "ajustes": 0, "midias": 0, "backups": 0, "projeto": "", "outros": []}
        dados_velho = os.path.join(velha, "dados")
        try:
            banco = os.path.join(dados_velho, "visitantes.db")
            if os.path.isfile(banco):
                _juntar_banco(db, trava, banco, rel)

            # Slides / projeção
            proj_velho = os.path.join(dados_velho, "projecao.json")
            proj_atual = os.path.join(dados_atual, "projecao.json")
            if os.path.isfile(proj_velho):
                os.makedirs(os.path.join(dados_atual, "backups"), exist_ok=True)
                carimbo = f"{datetime.now():%Y-%m-%d_%H-%M-%S}"
                shutil.copy2(proj_velho, os.path.join(dados_atual, "backups", f"projecao-recuperado-{carimbo}.json"))
                if not os.path.isfile(proj_atual) or _so_slide_padrao(proj_atual):
                    if os.path.isfile(proj_atual):
                        shutil.copy2(proj_atual, os.path.join(dados_atual, "backups", f"projecao-antes-de-recuperar-{carimbo}.json"))
                    shutil.copy2(proj_velho, proj_atual)
                    rel["projeto"] = "slides antigos restaurados"
                else:
                    rel["projeto"] = "slides antigos guardados como backup (Studio › Configurações › Backups)"

            # Backups antigos da projeção
            bk = os.path.join(dados_velho, "backups")
            if os.path.isdir(bk):
                for nome in os.listdir(bk):
                    if nome.endswith(".json"):
                        _copiar_se_falta(os.path.join(bk, nome), os.path.join(dados_atual, "backups", nome), rel, "backups")

            # Vídeos e imagens (a biblioteca junta os arquivos novos sozinha ao ligar)
            midia_velha = os.path.join(velha, "biblioteca", "midia")
            if os.path.isdir(midia_velha):
                for nome in os.listdir(midia_velha):
                    _copiar_se_falta(os.path.join(midia_velha, nome), os.path.join(midia_atual, nome), rel, "midias")
            bib_velha = os.path.join(dados_velho, "biblioteca.json")
            bib_atual = os.path.join(dados_atual, "biblioteca.json")
            if os.path.isfile(bib_velha):
                try:
                    with open(bib_velha, encoding="utf-8") as f:
                        velhos = [m for m in json.load(f) if isinstance(m, dict) and m.get("arquivo")]
                    atuais = []
                    if os.path.isfile(bib_atual):
                        with open(bib_atual, encoding="utf-8") as f:
                            atuais = [m for m in json.load(f) if isinstance(m, dict)]
                    conhecidos = {m.get("arquivo") for m in atuais}
                    juntos = atuais + [m for m in velhos if m["arquivo"] not in conhecidos]
                    with open(bib_atual + ".tmp", "w", encoding="utf-8") as f:
                        json.dump(juntos, f, ensure_ascii=False, indent=1)
                    os.replace(bib_atual + ".tmp", bib_atual)
                except (OSError, ValueError) as e:
                    rel["outros"].append(f"biblioteca.json antiga não pôde ser lida ({e})")

            # ffmpeg e camada já instalada (evita baixar de novo)
            for nome in ("ffmpeg.exe", "ffprobe.exe"):
                _copiar_se_falta(os.path.join(velha, "ferramentas", nome), os.path.join(pasta_raiz, "ferramentas", nome), rel, "midias")
            nm_velho = os.path.join(velha, "camada-projecao", "node_modules")
            nm_atual = os.path.join(pasta_raiz, "camada-projecao", "node_modules")
            if os.path.isdir(os.path.join(nm_velho, "electron")) and not os.path.isdir(os.path.join(nm_atual, "electron")):
                shutil.copytree(nm_velho, nm_atual, dirs_exist_ok=True)
                rel["outros"].append("camada da projeção (Electron) copiada")
        except Exception as e:  # registra e segue com as outras
            rel["outros"].append(f"ERRO: {e}")
            registrar(f"Recuperação: erro em {velha}: {e}")

        # Move a pasta antiga para _importados (nada é apagado)
        destino_base = os.path.join(raiz, "_importados")
        os.makedirs(destino_base, exist_ok=True)
        destino = os.path.join(destino_base, f"{os.path.basename(velha.rstrip(os.sep)) or 'pasta'}-{datetime.now():%Y%m%d-%H%M%S}")
        try:
            if os.path.normcase(os.path.abspath(velha)) != os.path.normcase(os.path.abspath(raiz)):
                shutil.move(velha, destino)
            else:  # arquivos soltos direto na RECUPERAR-BACKUP
                os.makedirs(destino, exist_ok=True)
                for nome in os.listdir(raiz):
                    if nome not in ("_importados", "LEIA-ME.txt", "RELATORIO.txt"):
                        shutil.move(os.path.join(raiz, nome), os.path.join(destino, nome))
        except OSError as e:
            rel["outros"].append(f"não foi possível mover para _importados ({e})")

        for k in total:
            total[k] += rel[k]
        linhas += [f"Pasta: {os.path.relpath(velha, raiz)}",
                   f"  visitantes novos: {rel['visitantes']}", f"  mensagens do chat: {rel['chat']}",
                   f"  ajustes que faltavam: {rel['ajustes']}", f"  slides: {rel['projeto'] or 'sem projecao.json'}",
                   f"  backups da projeção: {rel['backups']}", f"  vídeos/imagens/ferramentas copiados: {rel['midias']}"]
        linhas += [f"  {o}" for o in rel["outros"]] + [""]

    texto = "\n".join(linhas)
    with open(os.path.join(raiz, "RELATORIO.txt"), "w", encoding="utf-8") as f:
        f.write(texto)
    resumo = (f"Backup recuperado: {total['visitantes']} visitante(s), {total['midias']} arquivo(s) de mídia, "
              f"{total['chat']} mensagem(ns), {total['ajustes']} ajuste(s).")
    registrar(resumo)
    estado["ultimo"] = {"em": datetime.now().isoformat(timespec="seconds"), "resumo": resumo, "relatorio": texto}
    return estado["ultimo"]
