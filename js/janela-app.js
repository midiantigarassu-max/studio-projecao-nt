// janela-app.js — dentro do app (janela própria do StudioProjecaoNT.exe), links que abririam
// "em outra aba" do próprio sistema abrem numa janela do app. Fora do app não faz nada.
(function () {
  function noApp() { return Boolean(window.pywebview && window.pywebview.api && window.pywebview.api.abrir); }
  function mesmoSistema(href) {
    try { return new URL(href, location.href).origin === location.origin; } catch (e) { return false; }
  }
  document.addEventListener('click', function (ev) {
    if (!noApp() || ev.defaultPrevented || ev.button !== 0) return;
    var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a || a.target !== '_blank' || !mesmoSistema(a.href)) return;
    ev.preventDefault();
    window.pywebview.api.abrir(new URL(a.href, location.href).href);
  }, true);
  var abrirOriginal = window.open;
  window.open = function (url, alvo, opcoes) {
    if (noApp() && url && mesmoSistema(url)) { window.pywebview.api.abrir(new URL(url, location.href).href); return null; }
    return abrirOriginal.call(window, url, alvo, opcoes);
  };
})();
