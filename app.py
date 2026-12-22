"""
app.py — entrada do aplicativo Windows (StudioProjecaoNT.exe).

O mesmo servidor do INICIAR_SISTEMA.bat, empacotado num .exe só (PyInstaller):
  • abre na JANELA PRÓPRIA do programa (motor do Edge/WebView2), com ABAS (Painel, Studio, Recepção),
    sem Chrome e sem barra de endereço; a janela aparece na hora ("Abrindo…") enquanto o sistema liga;
    se o WebView2 faltar, volta a abrir no navegador;
  • ícone perto do relógio: Abrir Painel / Studio / Pasta dos dados / Desligar;
  • fechar a janela do Painel deixa o sistema ligado perto do relógio (para os celulares);
  • a pasta de DADOS fica separada do app (nucleo/caminhos.py) e há recuperação de backup
    (pasta RECUPERAR-BACKUP, nucleo/recuperar.py);
  • se atualiza sozinho pelas versões publicadas no GitHub (nucleo/atualizar.py).

Opções de linha de comando:
  --pasta "C:\\pasta"   usa esta pasta de dados (e lembra dela)
  --operacao           abre o Studio em vez do Painel
  --sem-navegador      não abre janela nenhuma (fica só perto do relógio)
  --navegador          abre no navegador em vez da janela própria
  --desligar           desliga o sistema que estiver ligado
  --identificar JSON   (uso interno) mostra os números nos monitores
  --testar-janela ARQ  (uso interno, montagem) confere se a janela própria veio no .exe
  --esperar-pid N      (uso interno, depois de atualizar) espera o app antigo fechar
  --ambiente-novo      (uso interno, depois de atualizar) já está na pasta temporária própria
"""

import os
import sys


def reabrir_independente():
    """Logo depois de atualizar: garante que este app não usa a pasta temporária do app ANTIGO.

    O .exe se descompacta numa pasta temporária (_MEIxxxx). Aberto pelo próprio app (mesmo caminho), o
    PyInstaller 6.9+ reaproveita a pasta de quem abriu, e ela é apagada quando o antigo fecha: aparecia
    "No module named '_sqlite3'". Aqui o app se reabre com uma pasta só dele, antes de o antigo fechar.
    Vale também quando quem atualizou foi uma versão antiga (que ainda abre do jeito errado).
    Fica antes dos outros imports de propósito: depois que a pasta some, eles falham."""
    if not getattr(sys, "frozen", False) or "--esperar-pid" not in sys.argv or "--ambiente-novo" in sys.argv:
        return
    try:
        import subprocess
        flags = 0x00000008 | 0x00000200 if sys.platform.startswith("win") else 0  # separado deste processo
        subprocess.Popen([sys.executable, *sys.argv[1:], "--ambiente-novo"], close_fds=True, creationflags=flags,
                         cwd=os.path.dirname(os.path.abspath(sys.executable)),
                         env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"})
    except Exception:
        return  # não deu: segue neste mesmo processo
    os._exit(0)


if __name__ == "__main__":
    reabrir_independente()

import json
import threading
import time
import urllib.request


INICIO = time.perf_counter()  # para anotar no registro quanto a abertura demorou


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


def icone_na_bandeja(servidor, ao_desligar=None):
    """Ícone perto do relógio do Windows (se a biblioteca pystray veio no .exe)."""
    try:
        import pystray
        from PIL import Image
    except ImportError:
        return None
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
        if ao_desligar:
            ao_desligar()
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


def arrumar_atalhos(servidor):
    """Uma vez só, no .exe: cria o atalho "Studio de Projeção NT" na área de trabalho e conserta os atalhos
    ANTIGOS deste sistema que apontavam para um .bat (eram eles que piscavam a janela preta do CMD).
    Só mexe em atalho cujo alvo é o INICIAR.bat/INICIAR_SISTEMA.bat de uma pasta deste sistema (com o servidor.py)."""
    if not sys.platform.startswith("win") or not getattr(sys, "frozen", False):
        return
    try:
        if servidor.ler_cfg("atalhos_sem_cmd") == "feito":
            return
        import base64
        import subprocess
        script = (
            "$e=$env:STUDIO_NT_EXE;$s=New-Object -ComObject WScript.Shell;"
            "function P($c){$c.TargetPath=$e;$c.Arguments='';$c.WorkingDirectory=(Split-Path -Parent $e);"
            "$c.IconLocation=$e+',0';$c.WindowStyle=1;$c.Save()};"
            "$n='Studio de Proje'+[char]0x00E7+[char]0x00E3+'o NT.lnk';$d=[Environment]::GetFolderPath('Desktop');"
            "$pastas=@($d,[Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('Startup'),"
            "(Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar'));"
            "foreach($p in $pastas){if($p -and (Test-Path -LiteralPath $p)){"
            "Get-ChildItem -LiteralPath $p -Filter *.lnk -ErrorAction SilentlyContinue|ForEach-Object{"
            "try{$c=$s.CreateShortcut($_.FullName);$a=$c.TargetPath;"
            "if($a -match '\\\\(INICIAR|INICIAR_SISTEMA)\\.bat$' -and (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $a) 'servidor.py')))"
            "{P $c}}catch{}}}};"
            "$l=Join-Path $d $n;if(-not (Test-Path -LiteralPath $l)){$c=$s.CreateShortcut($l);"
            "$c.Description='Studio de Projecao NT';P $c}"
        )
        codificado = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
        r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                            "-EncodedCommand", codificado],
                           env={**os.environ, "STUDIO_NT_EXE": sys.executable}, creationflags=0x08000000,  # sem janela
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
        if r.returncode == 0:
            servidor.gravar_cfg("atalhos_sem_cmd", "feito")
    except Exception as e:
        try:
            servidor.registrar(f"Não arrumou os atalhos da área de trabalho ({e}).")
        except Exception:
            pass


def pagina_pedida():
    return "operacao" if "--operacao" in sys.argv else "ajustes" if "--ajustes" in sys.argv else "painel"


def pedir_janela_ao_ligado(porta, pagina):
    """O sistema já está aberto: pede para ele mostrar a janela (em vez de abrir outro)."""
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{porta}/api/app/janela", method="POST",
                                     data=json.dumps({"pagina": pagina}).encode(),
                                     headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=4).read()
        return True
    except Exception:
        return False


def testar_janela(arquivo):
    """Montagem (CI): confere se o pywebview e o motor do Edge vieram dentro do .exe."""
    try:
        import webview  # noqa: F401
        from webview.platforms import edgechromium  # noqa: F401
        resultado = "ok"
    except Exception as e:
        resultado = f"erro: {e.__class__.__name__}: {e}"
    with open(arquivo, "w", encoding="utf-8") as f:
        f.write(resultado)


def main():
    # App sem janela de console (PyInstaller --noconsole): print() quebraria.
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
    if "--testar-janela" in sys.argv:
        i = sys.argv.index("--testar-janela")
        testar_janela(sys.argv[i + 1] if i + 1 < len(sys.argv) else "janela.txt")
        return
    if "--esperar-pid" in sys.argv:
        i = sys.argv.index("--esperar-pid")
        if i + 1 < len(sys.argv):
            esperar_processo(sys.argv[i + 1])

    import servidor
    from nucleo import janela

    if any(a in sys.argv for a in ("--desligar", "--diagnostico", "--redefinir-adm")):
        servidor.main()
        os._exit(0)

    pagina = pagina_pedida()
    depois_de_atualizar = "--depois-de-atualizar" in sys.argv
    sem_janela = "--sem-navegador" in sys.argv and not depois_de_atualizar
    usar_janela = (not sem_janela and "--navegador" not in sys.argv and servidor.JANELA_PROPRIA
                   and janela.disponivel())

    # Já está aberto? Só mostra a janela dele.
    ligado = servidor.achar_sistema_ligado()
    if ligado and not sem_janela and pedir_janela_ao_ligado(ligado, pagina):
        os._exit(0)

    if not usar_janela:
        # Modo antigo: navegador (ou nada, com --sem-navegador)
        icone = None if ligado else icone_na_bandeja(servidor)
        try:
            servidor.main()
        finally:
            if icone:
                try:
                    icone.stop()
                except Exception:
                    pass
        os._exit(0)

    # ---------------- Janela própria ----------------
    servidor.ABRIR_PAGINA = janela.abrir
    if "--sem-navegador" not in sys.argv:
        sys.argv.append("--sem-navegador")  # quem abre a janela é este arquivo, não o servidor
    icone = icone_na_bandeja(servidor, ao_desligar=janela.encerrar)

    def rodar_servidor():
        try:
            servidor.main()
        finally:
            janela.encerrar()  # sistema desligado (Painel › Desligar, bandeja, atualização): fecha as janelas

    t = threading.Thread(target=rodar_servidor, name="servidor", daemon=True)
    t.start()
    pronto = {"url": None}

    def esperar_url():
        """A janela já está na tela ("Abrindo…"); aqui espera o sistema responder (até ~60 s)."""
        for _ in range(600):
            if servidor.servidor_http is not None and servidor.ja_esta_ligado(servidor.PORTA):
                pronto["url"] = servidor.endereco_local(pagina)
                servidor.registrar(f"Abertura: sistema pronto em {time.perf_counter() - INICIO:.1f} s.")
                # Bem depois de abrir, para não pesar a abertura
                atalhos = threading.Timer(20, arrumar_atalhos, args=(servidor,))
                atalhos.daemon = True
                atalhos.start()
                return pronto["url"]
            if not t.is_alive():
                return None
            time.sleep(0.1)
        return None

    def ao_esconder():
        if icone:
            try:
                icone.notify("O sistema continua ligado aqui perto do relógio. Clique no ícone para abrir.",
                             "Studio de Projeção NT")
            except Exception:
                pass

    try:
        janela.executar(esperar_url, servidor.PASTA_DADOS, ao_esconder=ao_esconder, maximizada=True)
    except Exception as e:
        # Sem WebView2 (ou outro problema): volta para o navegador e segue ligado
        servidor.registrar(f"Janela própria indisponível ({e.__class__.__name__}: {e}); usando o navegador.")
        servidor.ABRIR_PAGINA = None
        url = pronto["url"] or esperar_url()
        if url:
            servidor.abrir_no_navegador(url, avisar_se_faltar=True)
        t.join()

    # As janelas fecharam: garante que o sistema desliga e o processo termina
    if t.is_alive():
        servidor.desligar_servidor()
        t.join(timeout=10)
    if icone:
        try:
            icone.stop()
        except Exception:
            pass
    os._exit(0)


if __name__ == "__main__":
    main()
