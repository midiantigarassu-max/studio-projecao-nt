"""
app.py — entrada do aplicativo Windows (StudioProjecaoNT.exe).

O mesmo servidor do INICIAR_SISTEMA.bat, empacotado num .exe só (PyInstaller):
  • sem janela preta; ícone na bandeja (perto do relógio) com Abrir Painel / Studio / Desligar;
  • a pasta de DADOS fica separada do app (veja nucleo/caminhos.py);
  • se atualiza sozinho pelas versões publicadas no GitHub (veja nucleo/atualizar.py).

Opções de linha de comando:
  --pasta "C:\\pasta"   usa esta pasta de dados (e lembra dela)
  --operacao           abre o Studio em vez do Painel
  --sem-navegador      não abre o navegador
  --desligar           desliga o sistema que estiver ligado
  --identificar JSON   (uso interno) mostra os números nos monitores
  --esperar-pid N      (uso interno, depois de atualizar) espera o app antigo fechar
"""

import os
import sys
import threading
import time


def esperar_processo(pid, limite=30):
    """Espera o app antigo fechar (para a porta ficar livre) — usado logo depois de atualizar."""
    fim = time.time() + limite
    if sys.platform.startswith("win"):
        import ctypes
        SYNCHRONIZE = 0x00100000
        h = ctypes.windll.kernel32.OpenProcess(SYNCHRONIZE, False, int(pid))
        if h:
            ctypes.windll.kernel32.WaitForSingleObject(h, int(limite * 1000))
            ctypes.windll.kernel32.CloseHandle(h)
        time.sleep(1.0)
        return
    while time.time() < fim:
        try:
            os.kill(int(pid), 0)
        except OSError:
            return
        time.sleep(0.3)


def icone_na_bandeja(servidor):
    """Ícone perto do relógio do Windows (se a biblioteca pystray veio no .exe)."""
    try:
        import pystray
        from PIL import Image
    except ImportError:
        return
    from nucleo import caminhos
    try:
        imagem = Image.open(os.path.join(caminhos.PASTA_APP, "assets", "icons", "projecao-64.png"))
    except OSError:
        imagem = Image.new("RGB", (64, 64), "#1d4ed8")

    def abrir(pagina):
        return lambda *_: servidor.abrir_no_navegador(servidor.endereco_local(pagina))

    def pasta_dados(*_):
        try:
            os.startfile(servidor.PASTA)  # noqa — só Windows
        except Exception:
            pass

    def desligar(icone, *_):
        servidor.desligar_servidor()
        icone.stop()

    menu = pystray.Menu(
        pystray.MenuItem("Abrir o Painel", abrir("painel"), default=True),
        pystray.MenuItem("Abrir o Studio de Projeção", abrir("operacao")),
        pystray.MenuItem("Abrir a pasta dos dados", pasta_dados),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Desligar o sistema", desligar),
    )
    icone = pystray.Icon("StudioProjecaoNT", imagem, "Studio de Projeção NT", menu)
    threading.Thread(target=icone.run, daemon=True).start()
    return icone


def main():
    # App sem janela (PyInstaller --noconsole): não existe console, então print() quebraria.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")

    if "--identificar" in sys.argv:
        from nucleo import identificar_telas
        i = sys.argv.index("--identificar")
        sys.argv = [sys.argv[0]] + sys.argv[i + 1:i + 2]
        identificar_telas.main()
        return
    if "--esperar-pid" in sys.argv:
        i = sys.argv.index("--esperar-pid")
        if i + 1 < len(sys.argv):
            esperar_processo(sys.argv[i + 1])

    import servidor
    icone = None
    if not any(a in sys.argv for a in ("--desligar", "--diagnostico", "--redefinir-adm")):
        icone = icone_na_bandeja(servidor)
    try:
        servidor.main()
    finally:
        if icone:
            try:
                icone.stop()  # tira o ícone da bandeja (senão fica um "fantasma" até passar o mouse)
            except Exception:
                pass
    # Garante que o processo termina (libera o .exe e a porta para a versão nova)
    os._exit(0)


if __name__ == "__main__":
    main()
