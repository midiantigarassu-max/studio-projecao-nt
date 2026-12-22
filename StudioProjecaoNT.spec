# -*- mode: python ; coding: utf-8 -*-
# PyInstaller: monta o StudioProjecaoNT.exe (um arquivo só, sem janela preta).
# Rodar:  pyinstaller StudioProjecaoNT.spec --noconfirm     (gera dist\StudioProjecaoNT.exe)
#
# Vai DENTRO do .exe: o código Python, as páginas (html/css/js/assets), o código da camada
# e um config.ini modelo. NÃO vai: dados\, biblioteca\midia, node_modules, ffmpeg — ficam na pasta de dados.

import glob
import os

from PyInstaller.utils.hooks import collect_all

# Janela própria (pywebview + motor do Edge/WebView2 via pythonnet)
extras_datas, extras_bin, extras_hidden = [], [], []
for pacote in ("webview", "clr_loader", "pythonnet"):
    try:
        d, b, h = collect_all(pacote)
        extras_datas += d
        extras_bin += b
        extras_hidden += h
    except Exception:
        pass

PAGINAS = ["index.html", "operacao.html", "painel.html", "projecao.html", "app.html"]
datas = [(p, ".") for p in PAGINAS]
datas += [("config.ini", ".")]
datas += [("css", "css"), ("js", "js"), ("assets", "assets"), ("recepcao", "recepcao")]
datas += [(os.path.join("camada-projecao", n), "camada-projecao") for n in ("main.js", "preload.js", "package.json")]
# Manifesto/service worker, se existirem
datas += [(f, ".") for f in glob.glob("*.webmanifest") + glob.glob("sw.js") + glob.glob("manifest.json")]

a = Analysis(
    ["app.py"],
    pathex=["."],
    binaries=extras_bin,
    datas=datas + extras_datas,
    hiddenimports=["nucleo.identificar_telas", "nucleo.janela", "nucleo.recuperar", "qrcodigo", "pystray._win32",
                   "PIL.Image", "webview", "webview.platforms.edgechromium", "webview.platforms.winforms", "clr"]
                  + extras_hidden,
    # Tcl/Tk fora: eram ~900 arquivos descompactados a cada abertura (as janelinhas usam o próprio Windows)
    excludes=["pydoc", "test", "tkinter", "_tkinter", "PIL.ImageTk"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="StudioProjecaoNT",
    icon=os.path.join("assets", "icons", "app.ico"),
    console=False,
    upx=False,            # UPX aumenta alarmes falsos de antivírus
    debug=False,
    strip=False,
    runtime_tmpdir=None,
)
