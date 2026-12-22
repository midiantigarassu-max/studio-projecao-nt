"""
atualizar.py — o app .exe se atualiza sozinho a partir das versões publicadas no GitHub.

Como funciona
  1. Cada versão nova é publicada como "Release" no repositório (o GitHub Actions monta o .exe):
       StudioProjecaoNT.exe  +  StudioProjecaoNT.exe.sha256
  2. O app consulta a última versão (api.github.com/repos/<repo>/releases/latest) ao ligar e a cada 6 h.
  3. Tem versão nova? Aparece "Atualizar" no Painel e no Studio. Com "Atualizar sozinho" ligado,
     instala sozinha quando não houver nada projetando.
  4. Instalar: baixa para "<app>.novo", confere o SHA-256, troca o .exe (o antigo vira "<app>.antigo")
     e reinicia. Os DADOS não são tocados (ficam na pasta de dados, separada do app).

Segurança
  • Só HTTPS para o GitHub; o arquivo só é usado se o SHA-256 bater com o publicado na mesma versão.
  • Nenhuma senha ou token no app: o repositório das versões é público (o código não tem segredos;
    senhas e cadastros ficam só na pasta de dados do computador).
  • As rotas de atualizar só funcionam no próprio computador da projeção.
"""

import hashlib
import json
import os
import re
import ssl
import subprocess
import sys
import threading
import time
import urllib.request

from . import caminhos
from .versao import VERSAO

REPO_PADRAO = "midiantigarassu-max/studio-projecao-nt"
NOME_ARQUIVO = "StudioProjecaoNT.exe"
VERIFICAR_A_CADA = 3600  # procura versão nova a cada hora

estado = {
    "versao": VERSAO, "modo": "exe" if caminhos.EH_EXE else "script",
    "nova": None, "notas": "", "url": None, "urlHash": None, "publicadaEm": None,
    "verificadoEm": None, "baixando": False, "progresso": 0, "erro": "", "reiniciando": False,
}
_trava = threading.Lock()
ctx = None  # registrar, ler_cfg, gravar_cfg, repo, desligar, tem_projecao_no_ar, publicar


def _num(v):
    """'v2.10.3' -> (2, 10, 3); partes não numéricas viram 0."""
    partes = re.findall(r"\d+", str(v or "0"))[:4]
    return tuple(int(p) for p in partes) + (0,) * (4 - len(partes))


def eh_mais_nova(remota, local=VERSAO):
    return _num(remota) > _num(local)


def _baixar_json(url):
    req = urllib.request.Request(url, headers={
        "Accept": "application/vnd.github+json", "User-Agent": f"{caminhos.NOME_APP}/{VERSAO}"})
    with urllib.request.urlopen(req, timeout=15, context=ssl.create_default_context()) as r:
        return json.loads(r.read().decode("utf-8"))


def link_confiavel(url):
    """Só aceita arquivos das Releases do próprio repositório configurado (HTTPS, github.com)."""
    return str(url or "").startswith(f"https://github.com/{ctx.repo()}/releases/download/")


def automatica():
    # Ligada por padrão: o app se atualiza sozinho quando não houver nada projetando
    return (ctx.ler_cfg("atualizacao_automatica") or "sim") == "sim"


def verificar(publicar=True):
    """Consulta a última versão publicada. Não lança erro: guarda em estado['erro']."""
    url = f"https://api.github.com/repos/{ctx.repo()}/releases/latest"
    try:
        dados = _baixar_json(url)
        tag = str(dados.get("tag_name") or "").strip()
        ativos = {a.get("name"): a.get("browser_download_url") for a in dados.get("assets") or []}
        with _trava:
            estado["verificadoEm"] = time.time()
            estado["erro"] = ""
            if tag and eh_mais_nova(tag) and link_confiavel(ativos.get(NOME_ARQUIVO)) \
                    and link_confiavel(ativos.get(NOME_ARQUIVO + ".sha256")):
                estado.update(nova=tag.lstrip("vV"), notas=str(dados.get("body") or "")[:4000],
                              url=ativos[NOME_ARQUIVO], urlHash=ativos.get(NOME_ARQUIVO + ".sha256"),
                              publicadaEm=dados.get("published_at"))
            else:
                estado.update(nova=None, notas="", url=None, urlHash=None)
    except Exception as e:  # sem internet, repositório ainda sem versões, GitHub fora…
        with _trava:
            estado["verificadoEm"] = time.time()
            estado["erro"] = ("Ainda não há versões publicadas." if "404" in str(e)
                              else f"Não foi possível consultar as atualizações ({e.__class__.__name__}).")
    if publicar:
        ctx.publicar(copia())
    return copia()


def copia():
    with _trava:
        return dict(estado, automatica=automatica() if ctx else False, repo=ctx.repo() if ctx else REPO_PADRAO)


def _baixar_arquivo(url, destino):
    req = urllib.request.Request(url, headers={"User-Agent": f"{caminhos.NOME_APP}/{VERSAO}"})
    with urllib.request.urlopen(req, timeout=60, context=ssl.create_default_context()) as r, open(destino, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        feito = 0
        ultimo = 0
        while True:
            bloco = r.read(256 * 1024)
            if not bloco:
                break
            f.write(bloco)
            feito += len(bloco)
            if total:
                pct = int(feito * 100 / total)
                if pct - ultimo >= 3:
                    ultimo = pct
                    with _trava:
                        estado["progresso"] = pct
                    ctx.publicar(copia())
    return destino


def _sha256(caminho):
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1024 * 1024), b""):
            h.update(bloco)
    return h.hexdigest()


def instalar():
    """Baixa, confere e troca o .exe; depois reinicia o app. Roda numa thread."""
    if not caminhos.EH_EXE:
        raise RuntimeError("A atualização automática funciona no aplicativo (StudioProjecaoNT.exe). "
                           "Na versão com INICIAR_SISTEMA.bat, troque os arquivos pelo zip novo.")
    with _trava:
        if estado["baixando"] or estado["reiniciando"]:
            return copia()
        if not estado["url"]:
            raise RuntimeError("Não há versão nova para instalar.")
        estado.update(baixando=True, progresso=0, erro="")
    ctx.publicar(copia())
    threading.Thread(target=_instalar, daemon=True).start()
    return copia()


def _instalar():
    exe = caminhos.ARQUIVO_EXE
    novo = exe + ".novo"
    antigo = exe + ".antigo"
    try:
        _baixar_arquivo(estado["url"], novo)
        if not estado.get("urlHash"):
            raise RuntimeError("A versão publicada não tem o arquivo de conferência (.sha256).")
        esperado = urllib.request.urlopen(
            urllib.request.Request(estado["urlHash"], headers={"User-Agent": caminhos.NOME_APP}),
            timeout=30, context=ssl.create_default_context()).read().decode("utf-8", "replace").split()[0].lower()
        if _sha256(novo) != esperado:
            raise RuntimeError("O arquivo baixado veio diferente do publicado (conferência SHA-256). Tente de novo.")
        # O Windows deixa RENOMEAR um .exe em uso (não apagar): o atual vira .antigo e o novo assume o nome.
        if os.path.exists(antigo):
            try:
                os.remove(antigo)
            except OSError:
                antigo = exe + f".antigo-{int(time.time())}"
        try:
            os.replace(exe, antigo)
        except PermissionError:
            raise RuntimeError("Sem permissão para trocar o app nesta pasta (ex.: Arquivos de Programas). "
                               "Instale com o StudioProjecaoNT-Instalar.exe (vai para a sua pasta de usuário) e abra de lá.")
        os.replace(novo, exe)
        ctx.registrar(f"Atualização: versão {VERSAO} → {estado['nova']} instalada. Reiniciando.")
        with _trava:
            estado.update(baixando=False, progresso=100, reiniciando=True)
        ctx.publicar(copia())
        reiniciar(exe)
    except Exception as e:
        try:
            if os.path.exists(novo):
                os.remove(novo)
        except OSError:
            pass
        with _trava:
            estado.update(baixando=False, progresso=0, erro=str(e))
        ctx.registrar(f"Atualização falhou: {e}")
        ctx.publicar(copia())


def reiniciar(exe):
    """Abre o app novo (que espera este fechar e liberar a porta) e desliga este."""
    args = [exe, "--esperar-pid", str(os.getpid()), "--sem-navegador", "--depois-de-atualizar", "--ambiente-novo"]
    if "--pasta" in sys.argv:
        i = sys.argv.index("--pasta")
        args += sys.argv[i:i + 2]
    flags = 0x00000008 | 0x00000200 if caminhos.WINDOWS else 0  # DETACHED_PROCESS | NEW_PROCESS_GROUP
    # RESET_ENVIRONMENT: o app novo usa uma pasta temporária SÓ DELE. Sem isto ele usava a deste app,
    # que é apagada ao fechar (erro "No module named '_sqlite3'" depois de atualizar).
    subprocess.Popen(args, close_fds=True, creationflags=flags, cwd=os.path.dirname(exe),
                     env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"})
    time.sleep(0.8)
    ctx.desligar()


def limpar_versao_antiga():
    """Depois de atualizar, apaga o .exe antigo (quando o app novo já está rodando bem)."""
    if not caminhos.EH_EXE:
        return
    pasta = os.path.dirname(caminhos.ARQUIVO_EXE)
    base = os.path.basename(caminhos.ARQUIVO_EXE)
    for nome in os.listdir(pasta):
        if nome.startswith(base + ".antigo") or nome == base + ".novo":
            try:
                os.remove(os.path.join(pasta, nome))
            except OSError:
                pass


def rotina():
    """Ao ligar (depois de 20 s) e a cada 6 h: procura versão nova; instala sozinha se estiver ligado."""
    time.sleep(20)
    limpar_versao_antiga()
    while True:
        try:
            info = verificar()
            if info.get("nova") and automatica() and caminhos.EH_EXE:
                # Não atualiza no meio de uma projeção: espera ficar livre (confere a cada 2 min)
                while ctx.tem_projecao_no_ar():
                    time.sleep(120)
                ctx.registrar(f"Atualização automática para a versão {info['nova']}.")
                instalar()
        except Exception as e:
            ctx.registrar(f"Atualização: erro na verificação automática ({e}).")
        time.sleep(VERIFICAR_A_CADA)


def iniciar(contexto):
    global ctx
    ctx = contexto
    threading.Thread(target=rotina, daemon=True).start()
