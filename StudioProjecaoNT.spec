# -*- mode: python ; coding: utf-8 -*-
# PyInstaller: monta o StudioProjecaoNT.exe (um arquivo só, sem janela preta).
# Rodar:  pyinstaller StudioProjecaoNT.spec --noconfirm     (gera dist\StudioProjecaoNT.exe)
#
# Vai DENTRO do .exe: o código Python, as páginas (html/css/js/assets), o código da camada
# e um config.ini modelo. NÃO vai: dados\, biblioteca\midia, node_modules, ffmpeg — ficam na pasta de dados.

import glob
import os

PAGINAS = ["index.html", "operacao.html", "painel.html", "projecao.html"]
datas = [(p, ".") for p in PAGINAS]
datas += [("config.ini", ".")]
datas += [("css", "css"), ("js", "js"), ("assets", "assets"), ("recepcao", "recepcao")]
datas += [(os.path.join("camada-projecao", n), "camada-projecao") for n in ("main.js", "preload.js", "package.json")]
# Manifesto/service worker, se existirem
datas += [(f, ".") for f in glob.glob("*.webmanifest") + glob.glob("sw.js") + glob.glob("manifest.json")]

a = Analysis(
    ["app.py"],
    pathex=["."],
    binaries=[],
    datas=datas,
    hiddenimports=["nucleo.identificar_telas", "qrcodigo", "pystray._win32", "PIL.Image"],
    excludes=["unittest", "pydoc", "test"],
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
