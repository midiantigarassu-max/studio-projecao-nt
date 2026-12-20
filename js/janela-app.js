// janela-app.js — dentro do app (StudioProjecaoNT.exe), links que abririam "em outra aba" do próprio
// sistema abrem numa ABA da mesma janela (app.html). Fora do app não faz nada.
(function () {
  function abas() {
    try { return window.top !== window && window.top.abasApp ? window.top.abasApp : null; } catch (e) { return null; }
  }
  function api() { return window.pywebview && window.pywebview.api && window.pywebview.api.abrir ? window.pywebview.api : null; }
  function noApp() { return Boolean(abas() || api()); }
  function mesmoSistema(href) {
    try { return new URL(href, location.href).origin === location.origin; } catch (e) { return false; }
  }
  function abrir(url) {
    var a = abas();
    if (a) a.abrir(url);
    else api().abrir(url);
  }
  document.addEventListener('click', function (ev) {
    if (!noApp() || ev.defaultPrevented || ev.button !== 0) return;
    var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a || a.target !== '_blank' || !mesmoSistema(a.href)) return;
    ev.preventDefault();
    abrir(new URL(a.href, location.href).href);
  }, true);
  var abrirOriginal = window.open;
  window.open = function (url, alvo, opcoes) {
    if (noApp() && url && mesmoSistema(url)) { abrir(new URL(url, location.href).href); return null; }
    if (abas()) { try { return window.top.open(url, alvo, opcoes); } catch (e) { /* segue */ } }
    return abrirOriginal.call(window, url, alvo, opcoes);
  };
})();
