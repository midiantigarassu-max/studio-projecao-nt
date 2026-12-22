r"""
caminhos.py — onde fica o APLICATIVO e onde ficam os DADOS.

Dois jeitos de rodar:
  • script (INICIAR_SISTEMA.bat + Python): app e dados na MESMA pasta (como sempre foi).
  • exe (StudioProjecaoNT.exe, feito pelo PyInstaller): o código e as páginas vêm DENTRO do .exe;
    os dados ficam numa pasta à parte, que o usuário já tem no PC:

        <pasta de dados>\
            config.ini
            dados\              visitantes, slides, chat, senhas, backups, registro.log
            biblioteca\midia\   vídeos e imagens de fundo
            camada-projecao\    a camada (node_modules); os arquivos de código são copiados do .exe
            ferramentas\        ffmpeg.exe (opcional)

Como o .exe acha a pasta de dados (nesta ordem):
  1. --pasta "C:\\..." na linha de comando (ou a variável STUDIO_NT_PASTA)
  2. a pasta guardada em %APPDATA%\\StudioProjecaoNT\\app.json (escolhida antes)
  3. a própria pasta do .exe, se ela já tiver dados (é só colocar o .exe na pasta antiga)
  4. pastas comuns (C:\\StudioProjecaoNT, Área de Trabalho, Documentos…) que tenham dados\\visitantes.db
  5. pergunta numa janela (escolher pasta) e guarda a escolha
"""

import json
import os
import shutil
import sys

NOME_APP = "StudioProjecaoNT"
EH_EXE = bool(getattr(sys, "frozen", False))
WINDOWS = sys.platform.startswith("win")

# Código e páginas: dentro do .exe (pasta temporária do PyInstaller) ou a pasta do servidor.py
PASTA_APP = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Onde está o .exe (no modo script, a mesma pasta do app)
PASTA_EXE = os.path.dirname(os.path.abspath(sys.executable)) if EH_EXE else PASTA_APP
ARQUIVO_EXE = os.path.abspath(sys.executable) if EH_EXE else None

# Arquivos de código da camada que vão junto no .exe e são copiados para a pasta de dados
ARQUIVOS_CAMADA = ("main.js", "preload.js", "package.json")


def _pasta_config_app():
    base = os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, NOME_APP)


def _arquivo_app_json():
    return os.path.join(_pasta_config_app(), "app.json")


def ler_preferencias():
    try:
        with open(_arquivo_app_json(), encoding="utf-8") as f:
            dados = json.load(f)
            return dados if isinstance(dados, dict) else {}
    except (OSError, ValueError):
        return {}


def gravar_preferencias(**valores):
    prefs = ler_preferencias()
    prefs.update(valores)
    os.makedirs(_pasta_config_app(), exist_ok=True)
    temp = _arquivo_app_json() + ".tmp"
    with open(temp, "w", encoding="utf-8") as f:
        json.dump(prefs, f, ensure_ascii=False, indent=2)
    os.replace(temp, _arquivo_app_json())


def tem_dados(pasta):
    """A pasta parece ser uma pasta de dados do sistema?"""
    return bool(pasta) and os.path.isdir(pasta) and (
        os.path.isfile(os.path.join(pasta, "dados", "visitantes.db"))
        or os.path.isfile(os.path.join(pasta, "config.ini")))


def _candidatas_comuns():
    casa = os.path.expanduser("~")
    raizes = [os.environ.get("SystemDrive", "C:") + os.sep, casa,
              os.path.join(casa, "Desktop"), os.path.join(casa, "Área de Trabalho"),
              os.path.join(casa, "OneDrive", "Desktop"), os.path.join(casa, "OneDrive", "Área de Trabalho"),
              os.path.join(casa, "Documents"), os.path.join(casa, "Documentos"),
              os.path.join(casa, "Downloads")]
    nomes = (NOME_APP, "Studio de Projecao NT", "boas-vindas-local", "boas-vindas")
    for r in raizes:
        for n in nomes:
            yield os.path.join(r, n)
            yield os.path.join(r, n, n)  # zip extraído dentro de uma pasta com o mesmo nome


TEXTO_ESCOLHER = ("Escolha a PASTA DOS DADOS do sistema.\n\n"
                  "• Se você já usava o sistema: escolha a pasta antiga (a que tem a pasta 'dados').\n"
                  "• Se é a primeira vez: crie/escolha uma pasta vazia, por exemplo C:\\StudioProjecaoNT.")


def _perguntar_pasta_windows():
    """No .exe: a janela de pastas do próprio Windows (sem o Tcl/Tk, que deixava a abertura lenta)."""
    import clr
    clr.AddReference("System.Windows.Forms")
    from System.Threading import ApartmentState, Thread, ThreadStart
    from System.Windows.Forms import DialogResult, FolderBrowserDialog
    escolha = []

    def perguntar():
        d = FolderBrowserDialog()
        d.Description = TEXTO_ESCOLHER
        d.ShowNewFolderButton = True
        if d.ShowDialog() == DialogResult.OK:
            escolha.append(str(d.SelectedPath))

    t = Thread(ThreadStart(perguntar))
    t.SetApartmentState(ApartmentState.STA)
    t.Start()
    t.Join()
    return os.path.normpath(escolha[0]) if escolha else None


def _perguntar_pasta():
    """Janela do Windows para escolher a pasta de dados (primeira vez)."""
    if EH_EXE:
        try:
            return _perguntar_pasta_windows()
        except Exception:
            return None
    try:
        import tkinter as tk
        from tkinter import filedialog, messagebox
    except ImportError:
        return None
    raiz = tk.Tk()
    raiz.withdraw()
    raiz.attributes("-topmost", True)
    messagebox.showinfo("Studio de Projeção NT", TEXTO_ESCOLHER, parent=raiz)
    pasta = filedialog.askdirectory(title="Pasta dos dados do Studio de Projeção NT", mustexist=False, parent=raiz)
    raiz.destroy()
    return os.path.normpath(pasta) if pasta else None


def _argumento_pasta(argv):
    if "--pasta" in argv:
        i = argv.index("--pasta")
        if i + 1 < len(argv):
            return argv[i + 1]
    return os.environ.get("STUDIO_NT_PASTA")


def descobrir_pasta_dados(argv=None):
    """Devolve a pasta de dados. No modo script é sempre a pasta do próprio sistema."""
    argv = argv if argv is not None else sys.argv
    pedida = _argumento_pasta(argv)
    if pedida:
        return os.path.abspath(pedida)
    if not EH_EXE:
        return PASTA_APP
    guardada = ler_preferencias().get("pasta")
    if guardada and os.path.isdir(guardada):
        return guardada
    if tem_dados(PASTA_EXE):
        return PASTA_EXE
    for c in _candidatas_comuns():
        if tem_dados(c):
            return c
    # Instalação nova: pasta padrão nos Documentos (sempre dá para gravar, em qualquer PC).
    # Dados de uma instalação antiga entram pela pasta RECUPERAR-BACKUP (veja nucleo/recuperar.py).
    if "--escolher-pasta" in argv:
        escolhida = _perguntar_pasta()
        if escolhida:
            return escolhida
    return pasta_padrao()


def pasta_padrao():
    casa = os.path.expanduser("~")
    for docs in (os.path.join(casa, "Documents"), os.path.join(casa, "Documentos"), os.path.join(casa, "OneDrive", "Documentos"),
                 os.path.join(casa, "OneDrive", "Documents")):
        if os.path.isdir(docs):
            return os.path.join(docs, NOME_APP)
    return os.path.join(casa, NOME_APP)


def preparar_pasta_dados(pasta):
    """Cria o que faltar na pasta de dados e copia o código da camada que veio no app."""
    os.makedirs(os.path.join(pasta, "dados"), exist_ok=True)
    os.makedirs(os.path.join(pasta, "biblioteca", "midia"), exist_ok=True)
    os.makedirs(os.path.join(pasta, "ferramentas"), exist_ok=True)
    cfg = os.path.join(pasta, "config.ini")
    modelo = os.path.join(PASTA_APP, "config.ini")
    if not os.path.isfile(cfg) and os.path.isfile(modelo) and os.path.normcase(cfg) != os.path.normcase(modelo):
        shutil.copyfile(modelo, cfg)
    sincronizar_camada(pasta)
    if EH_EXE:
        gravar_preferencias(pasta=pasta)


def sincronizar_camada(pasta):
    """A camada (Electron) roda da pasta de dados (onde está o node_modules), mas o código dela
    vem do app: a cada versão nova, main.js/preload.js/package.json são atualizados lá."""
    origem = os.path.join(PASTA_APP, "camada-projecao")
    destino = os.path.join(pasta, "camada-projecao")
    if os.path.normcase(os.path.abspath(origem)) == os.path.normcase(os.path.abspath(destino)):
        return
    os.makedirs(destino, exist_ok=True)
    for nome in ARQUIVOS_CAMADA:
        a, b = os.path.join(origem, nome), os.path.join(destino, nome)
        if not os.path.isfile(a):
            continue
        try:
            with open(a, "rb") as fa:
                novo = fa.read()
            antigo = None
            if os.path.isfile(b):
                with open(b, "rb") as fb:
                    antigo = fb.read()
            if novo != antigo:
                with open(b + ".tmp", "wb") as fb:
                    fb.write(novo)
                os.replace(b + ".tmp", b)
        except OSError:
            pass
