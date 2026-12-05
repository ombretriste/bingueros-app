// Logo de BingAPP (by OmT Finance), como el resto de apps 2.0: una entrada en línea blanca con la
// cuadrilla (tres amigos) dentro, sobre un cuadrado redondeado con degradado coral. Mismas coordenadas
// que icons/icon.svg (rejilla de 120). Uso: el.innerHTML = BingLogo.svg(132)
// La animación (clases lg-*) solo se ve dentro de .splash; está en logo.css.
(function () {
  'use strict';

  var count = 0;

  function svg(size) {
    var s = Number(size) > 0 ? Number(size) : 64;
    var n = count++;
    return '<svg class="logo-mark" viewBox="0 0 120 120" width="' + s + '" height="' + s + '" fill="none"' +
      ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      '<defs>' +
        '<linearGradient id="bl-bg' + n + '" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0" stop-color="#b4232f"/><stop offset=".55" stop-color="#ff5e62"/><stop offset="1" stop-color="#ff9966"/>' +
        '</linearGradient>' +
        '<linearGradient id="bl-gl' + n + '" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/>' +
        '</linearGradient>' +
        '<linearGradient id="bl-sh' + n + '" x1="0" y1="0" x2="1" y2="0">' +
          '<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>' +
        '</linearGradient>' +
        '<clipPath id="bl-cl' + n + '"><rect width="120" height="120" rx="26.9"/></clipPath>' +
      '</defs>' +
      '<g class="lg-tile">' +
        '<rect width="120" height="120" rx="26.9" fill="url(#bl-bg' + n + ')"/>' +
        '<rect width="120" height="120" rx="26.9" fill="url(#bl-gl' + n + ')"/>' +
      '</g>' +
      '<g clip-path="url(#bl-cl' + n + ')"><rect class="lg-shine" x="-50" y="-10" width="34" height="140" fill="url(#bl-sh' + n + ')"/></g>' +
      '<g transform="translate(7 7) scale(.88) rotate(-12 60 60)">' +
        '<path class="lg-ticket" pathLength="1" d="M25 33H95a7 7 0 0 1 7 7v12a8 8 0 0 0 0 16v12a7 7 0 0 1-7 7H25a7 7 0 0 1-7-7V68a8 8 0 0 0 0-16V40a7 7 0 0 1 7-7z" stroke="#fff" stroke-width="5.5"/>' +
        '<path class="lg-perf" d="M38 41v38" stroke="#fff" stroke-width="3.5" stroke-dasharray="4 6" opacity=".9"/>' +
        '<g stroke="#fff" stroke-width="5">' +
          '<g class="lg-p lg-p1"><circle cx="52" cy="56" r="4.8"/><path d="M44 76a9 9 0 0 1 8.5-9"/></g>' +
          '<g class="lg-p lg-p3"><circle cx="88" cy="56" r="4.8"/><path d="M96 76a9 9 0 0 0-8.5-9"/></g>' +
          '<g class="lg-p lg-p2"><circle cx="70" cy="51" r="7"/><path d="M57 77a13 13 0 0 1 26 0"/></g>' +
        '</g>' +
      '</g>' +
    '</svg>';
  }

  window.BingLogo = { svg: svg };
})();
