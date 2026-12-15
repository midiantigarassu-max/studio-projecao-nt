"""
janela.py — o app abre na PRÓPRIA janela (sem Chrome/Edge com abas e barra de endereço).

Usa o pywebview com o motor do Windows (Microsoft Edge WebView2, que já vem no Windows 10/11).
Se não der (WebView2 faltando, modo script sem pywebview), o sistema volta a abrir no navegador.

  • A janela principal (Painel) ao ser fechada some para perto do relógio: o sistema continua
    ligado para os celulares. Para desligar: ícone perto do relógio › Desligar, ou no Painel.
  • Studio, Ajustes e outras páginas abrem em janelas próprias (uma de cada; se já estiver aberta,
    só vem para a frente).
"""

import os
import threading
import time
from urllib.parse import urlsplit

webview = None
_janelas = {}          # caminho da página -> janela
_principal = None
_pronto = threading.Event()
_pendentes = []
_trava = threading.Lock()
_ao_esconder = None    # avisa (ícone da bandeja) quando a janela principal vai para perto do relógio
_saindo = False

TITULOS = {
    "/painel.html": "Studio de Projeção NT — Painel",
    "/operacao.html": "Studio de Projeção NT",
    "/index.html": "Visitantes — Recepção e Ajustes",
    "/": "Visitantes — Recepção e Ajustes",
    "/recepcao/": "Recepção de visitantes",
}
TAMANHOS = {"/painel.html": (1180, 820), "/operacao.html": (1500, 900)}


def disponivel():
    """pywebview importa e tem o motor do Edge (WebView2)?"""
    global webview
    try:
        import webview as wv  # noqa: F401
        webview = wv
        return True
    except Exception:
        return False


class Api:
    """Funções que as páginas chamam (window.pywebview.api.*)."""

    def abrir(self, url):
        abrir(str(url))
        return True


def _caminho(url):
    p = urlsplit(url).path or "/"
    return p if p in TITULOS else ("/recepcao/" if p.startswith("/recepcao") else p)


def _ao_fechar_principal():
    # Fechar a janela principal só esconde: o sistema continua ligado (celulares, projeção).
    if _saindo:
        return True
    try:
        _principal.hide()
    except Exception:
        return True
    if _ao_esconder:
        try:
            _ao_esconder()
        except Exception:
            pass
    return False


def _criar(url):
    global _principal
    cam = _caminho(url)
    w, h = TAMANHOS.get(cam, (1200, 820))
    janela = webview.create_window(TITULOS.get(cam, "Studio de Projeção NT"), url, width=w, height=h,
                                   min_size=(760, 520), background_color="#05070f", js_api=Api(),
                                   maximized=cam == "/operacao.html", text_select=True)
    _janelas[cam] = janela

    def fechou():
        if _janelas.get(cam) is janela:
            _janelas.pop(cam, None)
    janela.events.closed += fechou
    if _principal is None:
        _principal = janela
        janela.events.closing += _ao_fechar_principal
    return janela


def abrir(url):
    """Abre (ou traz para a frente) a janela desta página. Pode ser chamada de qualquer thread."""
    if not _pronto.is_set():
        with _trava:
            _pendentes.append(url)
        return True
    cam = _caminho(url)
    existente = _janelas.get(cam)
    try:
        if existente is not None:
            if existente is _principal:
                existente.show()
            atual = existente.get_current_url() or ""
            if urlsplit(atual).path != urlsplit(url).path or urlsplit(url).query or urlsplit(url).fragment:
                existente.load_url(url)
            existente.restore()
            existente.show()
            return True
        _criar(url)
        return True
    except Exception:
        return False


def mostrar_principal():
    if _principal is not None:
        try:
            _principal.show()
            _principal.restore()
        except Exception:
            pass


def encerrar():
    """Fecha todas as janelas (o loop do webview termina e o app sai)."""
    global _saindo
    _saindo = True
    for j in list(_janelas.values()):
        try:
            j.destroy()
        except Exception:
            pass


def executar(url_inicial, pasta_dados, ao_esconder=None):
    """Roda o laço das janelas (precisa ser na thread principal). Devolve quando tudo fechar.
    Lança exceção se o WebView2 não funcionar (quem chama volta para o navegador)."""
    global _ao_esconder
    _ao_esconder = ao_esconder
    _criar(url_inicial)

    def ao_iniciar():
        _pronto.set()
        time.sleep(0.2)
        with _trava:
            fila = list(_pendentes)
            _pendentes.clear()
        for u in fila:
            if _caminho(u) != _caminho(url_inicial):
                abrir(u)

    # O motor do Edge guarda localStorage (preferências do Studio) nesta pasta, junto dos dados.
    perfil = os.path.join(pasta_dados, "janela-app")
    os.makedirs(perfil, exist_ok=True)
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.start(ao_iniciar, gui="edgechromium", private_mode=False, storage_path=perfil, debug=False)
