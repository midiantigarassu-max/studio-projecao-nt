// senha-numerica.js — campos de senha: teclado só de números e aceita só 0 a 9 (até 12 dígitos).
// Exceção: senha ANTIGA com letras (criada antes desta versão) continua podendo ser digitada no
// login até ser trocada por uma numérica nos Ajustes.
(function () {
  var MAX = 12;
  var legado = { recepcao: false, admin: false };

  function prender(campo) {
    var tipo = campo.getAttribute('data-senha') || 'nova';
    if (legado[tipo]) {
      campo.removeAttribute('inputmode');
      campo.removeAttribute('pattern');
      campo.removeAttribute('maxlength');
      campo.placeholder = 'Senha antiga (troque por uma só de números nos Ajustes)';
      return;
    }
    campo.setAttribute('inputmode', 'numeric');
    campo.setAttribute('pattern', '[0-9]*');
    campo.setAttribute('maxlength', String(MAX));
    if (!campo.placeholder) campo.placeholder = tipo === 'nova' ? 'Só números' : '••••';
  }

  function limpar(ev) {
    var campo = ev.target;
    if (!campo || campo.type !== 'password' || legado[campo.getAttribute('data-senha')]) return;
    var limpo = campo.value.replace(/\D/g, '').slice(0, MAX);
    if (limpo !== campo.value) campo.value = limpo;
  }

  function aplicar() {
    var campos = document.querySelectorAll('input[type="password"]');
    for (var i = 0; i < campos.length; i++) prender(campos[i]);
  }

  document.addEventListener('input', limpar, true);
  document.addEventListener('paste', function (ev) { setTimeout(function () { limpar(ev); }, 0); }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', aplicar); else aplicar();

  // Descobre se alguma senha guardada ainda é antiga (com letras)
  function ler(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  ler('/api/status').then(function (s) {
    if (s && typeof s.senhaRecepcaoNumerica === 'boolean') return s;
    return ler('/api/estado').then(function (e) { return e ? { senhaRecepcaoNumerica: e.senhaNumerica !== false, senhaAdminNumerica: true } : null; });
  }).then(function (s) {
    if (!s) return;
    legado.recepcao = s.senhaRecepcaoNumerica === false;
    legado.admin = s.senhaAdminNumerica === false;
    aplicar();
  });
})();
