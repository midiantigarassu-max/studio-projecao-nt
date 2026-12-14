# =====================================================================
#  nucleo/sistema.py — recursos do Windows usados pela Projeção de Visitantes
#
#  • Monitores conectados (posição, resolução, escala, principal)
#  • Fontes instaladas (lê o nome real de cada arquivo .ttf/.otf/.ttc)
#  • Navegadores instalados (lista conhecida + registro do Windows)
#  • Processos escondidos (sem janela do CMD)
#
#  Usa só a biblioteca padrão do Python (ctypes, winreg, struct).
# =====================================================================

import os
import shutil
import struct
import subprocess
import sys

WINDOWS = sys.platform.startswith("win")
SEM_JANELA = 0x08000000 if WINDOWS else 0          # CREATE_NO_WINDOW
NOVO_GRUPO = 0x00000200 if WINDOWS else 0          # CREATE_NEW_PROCESS_GROUP


# ----------------------------- Processos -----------------------------

def iniciar_escondido(args, cwd=None, saida=None, env=None):
    """Inicia um processo sem mostrar janela de terminal."""
    kwargs = {"cwd": cwd, "close_fds": True}
    if env:
        kwargs["env"] = {**os.environ, **env}
    if saida is not None:
        kwargs["stdout"] = saida
        kwargs["stderr"] = subprocess.STDOUT
    else:
        kwargs["stdout"] = subprocess.DEVNULL
        kwargs["stderr"] = subprocess.DEVNULL
    kwargs["stdin"] = subprocess.DEVNULL
    if WINDOWS:
        kwargs["creationflags"] = SEM_JANELA | NOVO_GRUPO
    else:
        kwargs["start_new_session"] = True
    return subprocess.Popen(args, **kwargs)


def encerrar_arvore(proc):
    """Fecha um processo e os filhos dele (Chrome/Electron abrem vários)."""
    if not proc or proc.poll() is not None:
        return
    try:
        if WINDOWS:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], creationflags=SEM_JANELA,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
        else:
            import signal
            os.killpg(proc.pid, signal.SIGTERM)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


# ----------------------------- Monitores -----------------------------

_dpi_ok = False


def _ativar_dpi():
    """Coordenadas em pixels reais (sem a 'escala' do Windows atrapalhar)."""
    global _dpi_ok
    if _dpi_ok or not WINDOWS:
        return
    import ctypes
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass
    _dpi_ok = True


def monitores_windows():
    """Monitores pelo próprio Windows: [{nome, dispositivo, principal, x, y, largura, altura, escala}]."""
    import ctypes
    from ctypes import wintypes

    _ativar_dpi()
    user32 = ctypes.windll.user32

    class MONITORINFOEXW(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT),
                    ("dwFlags", wintypes.DWORD), ("szDevice", wintypes.WCHAR * 32)]

    class DISPLAY_DEVICEW(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("DeviceName", wintypes.WCHAR * 32),
                    ("DeviceString", wintypes.WCHAR * 128), ("StateFlags", wintypes.DWORD),
                    ("DeviceID", wintypes.WCHAR * 128), ("DeviceKey", wintypes.WCHAR * 128)]

    achados = []
    Proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC,
                              ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
    # Tipos explícitos: no Windows 64 bits os "handles" não cabem num int comum
    user32.EnumDisplayMonitors.argtypes = [wintypes.HDC, ctypes.c_void_p, Proc, wintypes.LPARAM]
    user32.GetMonitorInfoW.argtypes = [wintypes.HMONITOR, ctypes.c_void_p]
    user32.EnumDisplayDevicesW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
    try:
        ctypes.windll.shcore.GetDpiForMonitor.argtypes = [wintypes.HMONITOR, ctypes.c_int,
                                                          ctypes.POINTER(wintypes.UINT), ctypes.POINTER(wintypes.UINT)]
    except Exception:
        pass

    def cada(hmon, _hdc, _rect, _dados):
        info = MONITORINFOEXW()
        info.cbSize = ctypes.sizeof(MONITORINFOEXW)
        if not user32.GetMonitorInfoW(hmon, ctypes.byref(info)):
            return True
        r = info.rcMonitor
        escala = 1.0
        try:
            dx, dy = wintypes.UINT(), wintypes.UINT()
            ctypes.windll.shcore.GetDpiForMonitor(hmon, 0, ctypes.byref(dx), ctypes.byref(dy))
            escala = round(dx.value / 96, 2) or 1.0
        except Exception:
            pass
        nome = ""
        dd = DISPLAY_DEVICEW()
        dd.cb = ctypes.sizeof(DISPLAY_DEVICEW)
        if user32.EnumDisplayDevicesW(info.szDevice, 0, ctypes.byref(dd), 0):
            nome = dd.DeviceString.strip()
        achados.append({
            "dispositivo": info.szDevice,
            "nome": nome if nome and "PnP" not in nome else "",
            "principal": bool(info.dwFlags & 1),
            "x": r.left, "y": r.top, "largura": r.right - r.left, "altura": r.bottom - r.top,
            "escala": escala,
        })
        return True

    user32.EnumDisplayMonitors(None, None, Proc(cada), 0)
    return achados


def monitores():
    """Lista de telas em pixels reais, da esquerda para a direita."""
    lista = []
    if WINDOWS:
        try:
            lista = monitores_windows()
        except Exception:
            lista = []
    if not lista:
        lista = [{"dispositivo": "", "nome": "", "principal": True, "x": 0, "y": 0,
                  "largura": 1920, "altura": 1080, "escala": 1.0, "generico": True}]
    lista.sort(key=lambda m: (m["x"], m["y"]))
    telas = []
    for i, m in enumerate(lista, 1):
        disp = m.get("dispositivo", "")
        telas.append({
            "chave": f"{m['x']},{m['y']},{m['largura']},{m['altura']}",
            "indice": i,
            "rotulo": m.get("nome") or (disp.replace("\\\\.\\", "") if disp else "Tela"),
            "dispositivo": disp,
            "principal": m["principal"],
            "x": m["x"], "y": m["y"], "largura": m["largura"], "altura": m["altura"],
            "escala": m.get("escala", 1.0),
            "origem": "generico" if m.get("generico") else "windows",
        })
    return telas


# ----------------------------- Fontes instaladas -----------------------------

def _pastas_de_fontes():
    if WINDOWS:
        windir = os.environ.get("WINDIR", r"C:\Windows")
        local = os.environ.get("LOCALAPPDATA", "")
        return [os.path.join(windir, "Fonts"), os.path.join(local, "Microsoft", "Windows", "Fonts")]
    casa = os.path.expanduser("~")
    return ["/usr/share/fonts", "/usr/local/share/fonts", os.path.join(casa, ".fonts"),
            os.path.join(casa, ".local", "share", "fonts"), "/Library/Fonts", "/System/Library/Fonts",
            os.path.join(casa, "Library", "Fonts")]


def _nomes_da_fonte(dados, inicio):
    """Lê a tabela 'name' de uma fonte (TrueType/OpenType) e devolve a família."""
    if len(dados) < inicio + 12:
        return None
    num_tabelas = struct.unpack_from(">H", dados, inicio + 4)[0]
    for i in range(min(num_tabelas, 100)):
        p = inicio + 12 + i * 16
        if p + 16 > len(dados):
            return None
        tag, _soma, desloc, _tam = struct.unpack_from(">4sIII", dados, p)
        if tag != b"name":
            continue
        if desloc + 6 > len(dados):
            return None
        _fmt, qtd, base = struct.unpack_from(">HHH", dados, desloc)
        candidatos = {}
        for j in range(qtd):
            q = desloc + 6 + j * 12
            if q + 12 > len(dados):
                break
            plat, enc, ling, nid, tam, off = struct.unpack_from(">HHHHHH", dados, q)
            if nid not in (1, 16):
                continue
            ini = desloc + base + off
            bruto = dados[ini:ini + tam]
            try:
                if plat == 3 or plat == 0:
                    texto = bruto.decode("utf-16-be")
                elif plat == 1 and enc == 0:
                    texto = bruto.decode("mac_roman")
                else:
                    continue
            except UnicodeDecodeError:
                continue
            texto = texto.strip().strip("\x00")
            if not texto:
                continue
            # Preferência: Windows + inglês (é o nome que o Chrome/Edge reconhecem)
            nota = (0 if plat == 3 else 1, 0 if ling in (0x409, 0) else 1)
            atual = candidatos.get(nid)
            if atual is None or nota < atual[0]:
                candidatos[nid] = (nota, texto)
        if 16 in candidatos:
            return candidatos[16][1]
        if 1 in candidatos:
            return candidatos[1][1]
        return None
    return None


def _familias_do_arquivo(caminho):
    try:
        with open(caminho, "rb") as f:
            dados = f.read(4 * 1024 * 1024)  # a tabela 'name' fica no começo do arquivo
    except OSError:
        return []
    if len(dados) < 12:
        return []
    assinatura = dados[:4]
    inicios = [0]
    if assinatura == b"ttcf":
        try:
            qtd = struct.unpack_from(">I", dados, 8)[0]
            inicios = list(struct.unpack_from(f">{min(qtd, 64)}I", dados, 12))
        except struct.error:
            return []
    elif assinatura not in (b"\x00\x01\x00\x00", b"OTTO", b"true"):
        return []
    familias = []
    for ini in inicios:
        try:
            nome = _nomes_da_fonte(dados, ini)
        except struct.error:
            nome = None
        if nome and nome not in familias:
            familias.append(nome)
    return familias


_cache_fontes = None


def fontes_instaladas(atualizar=False):
    """Famílias de fontes instaladas no computador, em ordem alfabética."""
    global _cache_fontes
    if _cache_fontes is not None and not atualizar:
        return _cache_fontes
    familias = set()
    for pasta in _pastas_de_fontes():
        if not pasta or not os.path.isdir(pasta):
            continue
        for raiz, _dirs, arquivos in os.walk(pasta):
            for nome in arquivos:
                if nome.lower().endswith((".ttf", ".otf", ".ttc", ".otc")):
                    for fam in _familias_do_arquivo(os.path.join(raiz, nome)):
                        if not fam.startswith(".") and len(fam) <= 80:
                            familias.add(fam)
    if WINDOWS:
        # Fontes registradas fora das pastas padrão (algumas instalações fazem isso)
        try:
            import winreg
            for raiz in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
                try:
                    chave = winreg.OpenKey(raiz, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts")
                except OSError:
                    continue
                i = 0
                while True:
                    try:
                        _n, valor, _t = winreg.EnumValue(chave, i)
                    except OSError:
                        break
                    i += 1
                    if isinstance(valor, str) and os.path.isabs(valor) and os.path.isfile(valor):
                        for fam in _familias_do_arquivo(valor):
                            familias.add(fam)
        except Exception:
            pass
    _cache_fontes = sorted(familias, key=lambda s: s.casefold())
    return _cache_fontes


# ----------------------------- Navegadores -----------------------------

CHROMIUM = {"chrome", "edge", "brave", "vivaldi", "opera", "operagx", "chromium"}


def navegadores_instalados():
    """[{id, nome, caminho, chromium}] — conhecidos + os registrados no Windows."""
    achados = []
    vistos = set()

    def add(id_, nome, caminho):
        chave = os.path.normcase(os.path.abspath(caminho))
        if chave in vistos or not os.path.isfile(caminho):
            return
        vistos.add(chave)
        achados.append({"id": id_, "nome": nome, "caminho": caminho, "chromium": id_ in CHROMIUM})

    if WINDOWS:
        pf = os.environ.get("ProgramFiles", r"C:\Program Files")
        pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
        local = os.environ.get("LOCALAPPDATA", "")
        conhecidos = [
            ("chrome", "Google Chrome", [rf"{pf}\Google\Chrome\Application\chrome.exe",
                                         rf"{pf86}\Google\Chrome\Application\chrome.exe",
                                         rf"{local}\Google\Chrome\Application\chrome.exe"]),
            ("edge", "Microsoft Edge", [rf"{pf86}\Microsoft\Edge\Application\msedge.exe",
                                        rf"{pf}\Microsoft\Edge\Application\msedge.exe"]),
            ("firefox", "Mozilla Firefox", [rf"{pf}\Mozilla Firefox\firefox.exe",
                                            rf"{pf86}\Mozilla Firefox\firefox.exe"]),
            ("opera", "Opera", [rf"{local}\Programs\Opera\opera.exe", rf"{pf}\Opera\opera.exe"]),
            ("operagx", "Opera GX", [rf"{local}\Programs\Opera GX\opera.exe"]),
            ("brave", "Brave", [rf"{pf}\BraveSoftware\Brave-Browser\Application\brave.exe",
                                rf"{local}\BraveSoftware\Brave-Browser\Application\brave.exe"]),
            ("vivaldi", "Vivaldi", [rf"{local}\Vivaldi\Application\vivaldi.exe",
                                    rf"{pf}\Vivaldi\Application\vivaldi.exe"]),
        ]
        for id_, nome, caminhos in conhecidos:
            for c in caminhos:
                if c and os.path.isfile(c):
                    add(id_, nome, c)
                    break
        # Outros navegadores registrados no Windows (Configurações › Aplicativos padrão)
        try:
            import winreg
            for raiz in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
                try:
                    base = winreg.OpenKey(raiz, r"SOFTWARE\Clients\StartMenuInternet")
                except OSError:
                    continue
                i = 0
                while True:
                    try:
                        sub = winreg.EnumKey(base, i)
                    except OSError:
                        break
                    i += 1
                    try:
                        k = winreg.OpenKey(base, sub)
                        nome = winreg.QueryValue(k, None) or sub
                        cmd = winreg.QueryValue(winreg.OpenKey(k, r"shell\open\command"), None)
                    except OSError:
                        continue
                    caminho = cmd.strip().split('"')[1] if cmd.strip().startswith('"') else cmd.split(" ")[0]
                    if caminho.lower().endswith(".exe") and "iexplore" not in caminho.lower():
                        exe = os.path.basename(caminho).lower()
                        id_ = {"chrome.exe": "chrome", "msedge.exe": "edge", "brave.exe": "brave",
                               "vivaldi.exe": "vivaldi", "firefox.exe": "firefox"}.get(exe)
                        if not id_ or any(a["id"] == id_ for a in achados):
                            id_ = "reg:" + "".join(ch for ch in sub.lower() if ch.isalnum())[:30]
                        add(id_, nome, caminho)
        except Exception:
            pass
    else:
        for id_, nome, cmds in (
            ("chrome", "Google Chrome", ["google-chrome", "google-chrome-stable"]),
            ("chromium", "Chromium", ["chromium", "chromium-browser"]),
            ("edge", "Microsoft Edge", ["microsoft-edge"]),
            ("firefox", "Mozilla Firefox", ["firefox"]),
            ("brave", "Brave", ["brave-browser"]),
        ):
            for c in cmds:
                caminho = shutil.which(c)
                if caminho:
                    add(id_, nome, caminho)
                    break
    return achados


def abrir_url_padrao(url):
    """Navegador padrão do Windows."""
    if WINDOWS:
        os.startfile(url)  # noqa
    else:
        import webbrowser
        webbrowser.open(url)


# ----------------------------- Ferramentas opcionais -----------------------------

def achar_ffmpeg(pasta_sistema):
    local = os.path.join(pasta_sistema, "ferramentas", "ffmpeg.exe" if WINDOWS else "ffmpeg")
    if os.path.isfile(local):
        return local
    return shutil.which("ffmpeg")


def achar_npm():
    return shutil.which("npm.cmd" if WINDOWS else "npm") or shutil.which("npm")


def achar_node():
    return shutil.which("node")
