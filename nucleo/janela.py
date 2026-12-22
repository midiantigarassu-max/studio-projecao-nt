"""
janela.py — o app abre na PRÓPRIA janela (sem Chrome/Edge com barra de endereço), com ABAS.

Usa o pywebview com o motor do Windows (Microsoft Edge WebView2, que já vem no Windows 10/11).
Se não der (WebView2 faltando, modo script sem pywebview), o sistema volta a abrir no navegador.

  • Uma janela só: Painel, Studio, Recepção e ajustes abrem em abas (app.html), como no navegador.
  • A janela aparece na hora, com a animação de abertura, enquanto o sistema termina de ligar.
  • Fechar a janela some para perto do relógio: o sistema continua ligado para os celulares.
    Para desligar: ícone perto do relógio › Desligar, ou no Painel.
  • Só a tela de projeção (se aberta por aqui) fica numa janela separada, para ir ao outro monitor.
"""

import base64
import json
import os
import threading
import time
from urllib.parse import quote, urlsplit

from . import caminhos

webview = None
_principal = None
_separadas = {}        # tela de projeção aberta por aqui (janela própria)
_pronto = threading.Event()     # a página das abas já carregou
_pendentes = []
_trava = threading.Lock()
_ao_esconder = None    # avisa (ícone da bandeja) quando a janela vai para perto do relógio
_saindo = False
_base = None           # http://127.0.0.1:PORTA

# Usada só se faltar algum arquivo da animação de abertura (js/abertura.js, assets/abertura)
CARREGANDO_SIMPLES = """<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#05070f;color:#e6ebff;font:15px "Segoe UI",system-ui,sans-serif}
body{display:grid;place-items:center;text-align:center}p{margin:6px 0;color:#93a0c8}b{font-size:18px}
</style></head><body><div><b>Studio de Projeção NT</b><p id="m">Abrindo…</p></div></body></html>"""

FIGURAS_ABERTURA = ("igreja", "filmadora", "monitor", "foto", "lampada")


def pagina_abertura():
    """Página da abertura (logo da igreja → logo do Studio, símbolo por símbolo). Vai inteira num HTML só, com as
    figuras dentro, porque aparece ANTES de o servidor ligar."""
    try:
        figuras = {}
        for nome in FIGURAS_ABERTURA:
            with open(os.path.join(caminhos.PASTA_APP, "assets", "abertura", nome + ".webp"), "rb") as f:
                figuras[nome] = "data:image/webp;base64," + base64.b64encode(f.read()).decode("ascii")
        with open(os.path.join(caminhos.PASTA_APP, "js", "abertura.js"), encoding="utf-8") as f:
            codigo = f.read().replace("</script", "<\\/script")
    except OSError:
        return CARREGANDO_SIMPLES
    return ('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;'
            'background:#05070f;overflow:hidden}</style></head><body><script>' + codigo + '</script><script>'
            'window.abertura=Abertura.criar({comecar:"igreja",imagens:' + json.dumps(figuras) + '});'
            '</script></body></html>')


def esperar_abertura(perguntar, dormir=time.sleep, limite=80):
    """O sistema já ligou: espera um bom momento para trocar de página sem cortar a animação.
    Devolve "estudio" (a 2ª parte continua em app.html, com o Painel carregando por baixo) ou "fim"."""
    for _ in range(limite):  # no máximo ~8 s; nunca prende a abertura
        try:
            fase = perguntar()
        except Exception:
            return "fim"
        if fase in ("estudio", "fim"):
            return fase
        dormir(0.1)
    return "fim"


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

    def janela_separada(self, url):
        _janela_separada(str(url))
        return True

    def maximizar(self):
        try:
            _principal.maximize()
        except Exception:
            pass
        return True


def _url_abas(url, abertura=None):
    """http://127.0.0.1:8080/operacao.html -> http://127.0.0.1:8080/app.html?abrir=%2Foperacao.html"""
    p = urlsplit(url)
    pagina = (p.path or "/painel.html") + (f"?{p.query}" if p.query else "") + (f"#{p.fragment}" if p.fragment else "")
    return f"{p.scheme}://{p.netloc}/app.html?abrir={quote(pagina, safe='')}" + (f"&abertura={abertura}" if abertura else "")


def _ao_fechar_principal():
    # Fechar a janela só esconde: o sistema continua ligado (celulares, projeção).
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


def _carregou():
    try:
        atual = _principal.get_current_url() or ""
    except Exception:
        atual = ""
    if urlsplit(atual).path == "/app.html":
        _pronto.set()
        with _trava:
            fila = list(_pendentes)
            _pendentes.clear()
        for u in fila:
            abrir(u)


def _janela_separada(url):
    existente = _separadas.get("projecao")
    try:
        if existente is not None:
            existente.load_url(url)
            existente.restore()
            existente.show()
            return
        j = webview.create_window("Tela de projeção — Studio de Projeção NT", url, width=1280, height=760,
                                  background_color="#000000", js_api=Api())
        _separadas["projecao"] = j

        def fechou():
            if _separadas.get("projecao") is j:
                _separadas.pop("projecao", None)
        j.events.closed += fechou
    except Exception:
        pass


def abrir(url):
    """Abre (ou mostra) a página numa aba da janela do app. Pode ser chamada de qualquer thread."""
    if urlsplit(url).path.startswith(("/projecao.html", "/tela")):
        _janela_separada(url)
        return True
    if _principal is None or not _pronto.is_set():
        with _trava:
            _pendentes.append(url)
        return True
    try:
        _principal.show()
        _principal.maximize()   # volta sempre em tela cheia (restore deixava a janela pequena)
        p = urlsplit(url)
        pagina = (p.path or "/") + (f"?{p.query}" if p.query else "") + (f"#{p.fragment}" if p.fragment else "")
        _principal.evaluate_js(f"window.abasApp && window.abasApp.abrir({json.dumps(pagina)})")
        return True
    except Exception:
        return False


def mostrar_principal():
    if _principal is not None:
        try:
            _principal.show()
            _principal.maximize()
        except Exception:
            pass


def encerrar():
    """Fecha todas as janelas (o loop do webview termina e o app sai)."""
    global _saindo
    _saindo = True
    for j in [*_separadas.values(), _principal]:
        try:
            if j is not None:
                j.destroy()
        except Exception:
            pass


def executar(esperar_url, pasta_dados, ao_esconder=None, maximizada=True):
    """Mostra a janela NA HORA (animação de abertura) e carrega as abas quando o sistema responder.

    esperar_url(): bloqueia até o sistema ligar e devolve a URL da página de início (ou None se falhou).
    Roda o laço das janelas (precisa ser na thread principal). Devolve quando tudo fechar.
    Lança exceção se o WebView2 não funcionar (quem chama volta para o navegador)."""
    global _ao_esconder, _principal
    _ao_esconder = ao_esconder
    _principal = webview.create_window("Studio de Projeção NT", html=pagina_abertura(), width=1320, height=860,
                                       min_size=(760, 520), background_color="#05070f", js_api=Api(),
                                       maximized=maximizada, text_select=True)
    _principal.events.closing += _ao_fechar_principal
    if maximizada:
        # Garante a tela cheia mesmo se o Windows abrir no tamanho guardado
        _principal.events.shown += lambda: _principal.maximize()
    _principal.events.loaded += _carregou

    def ao_iniciar():
        url = esperar_url()
        if not url:
            try:
                texto = json.dumps("Não foi possível ligar o sistema. Feche e abra de novo.")
                _principal.evaluate_js(f"window.abertura ? abertura.avisar({texto}) : "
                                       f"(document.getElementById('m').textContent = {texto})")
            except Exception:
                pass
            return
        fase = esperar_abertura(lambda: _principal.evaluate_js("window.abertura ? abertura.pronto() : 'fim'"))
        _principal.load_url(_url_abas(url, fase))

    # O motor do Edge guarda localStorage (preferências do Studio) nesta pasta, junto dos dados.
    perfil = os.path.join(pasta_dados, "janela-app")
    os.makedirs(perfil, exist_ok=True)
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.start(ao_iniciar, gui="edgechromium", private_mode=False, storage_path=perfil, debug=False)
