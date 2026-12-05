// Logo de BingAPP: una entrada inclinada con la cuadrilla (tres caras) dentro.
// Mismas coordenadas que icons/icon.svg. Uso: el.innerHTML = BingLogo.svg(132, true)
// La animación (clases bl-*) está en logo.css.
(function () {
  'use strict';

  var count = 0;
  var TICKET = 'M118 146H394A32 32 0 0 1 426 178V222A34 34 0 0 0 426 290V334A32 32 0 0 1 394 366H118A32 32 0 0 1 86 334V290A34 34 0 0 0 86 222V178A32 32 0 0 1 118 146Z';

  function face(cls, ink, cx, cy, r, eyeX, eyeY, eyeR, mouth, stroke) {
    return '<g class="bl-face ' + cls + '">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="url(#' + ink + ')"/>' +
      '<circle cx="' + (cx - eyeX) + '" cy="' + eyeY + '" r="' + eyeR + '" fill="#fff"/>' +
      '<circle cx="' + (cx + eyeX) + '" cy="' + eyeY + '" r="' + eyeR + '" fill="#fff"/>' +
      '<path d="' + mouth + '" fill="none" stroke="#fff" stroke-width="' + stroke + '" stroke-linecap="round"/>' +
      '</g>';
  }

  function svg(size, animated) {
    var s = Number(size) > 0 ? Number(size) : 64;
    var n = ++count;
    var bg = 'bl-bg' + n, gl = 'bl-gl' + n, ink = 'bl-ink' + n, sh = 'bl-sh' + n, cl = 'bl-cl' + n;
    var stops = '<stop offset="0" stop-color="#FF5E62"/><stop offset="1" stop-color="#FF9966"/>';

    return '<svg xmlns="http://www.w3.org/2000/svg" class="bl-logo' + (animated ? ' bl-anim' : '') + '"' +
      ' viewBox="0 0 512 512" width="' + s + '" height="' + s + '" aria-hidden="true" focusable="false">' +
      '<defs>' +
        '<linearGradient id="' + bg + '" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="512" y2="512">' + stops + '</linearGradient>' +
        '<linearGradient id="' + gl + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
        '<linearGradient id="' + ink + '" gradientUnits="userSpaceOnUse" x1="140" y1="200" x2="372" y2="312">' + stops + '</linearGradient>' +
        '<linearGradient id="' + sh + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
        '<clipPath id="' + cl + '"><rect width="512" height="512" rx="112"/></clipPath>' +
      '</defs>' +
      '<g class="bl-tile">' +
        '<rect width="512" height="512" rx="112" fill="url(#' + bg + ')"/>' +
        '<rect width="512" height="512" rx="112" fill="url(#' + gl + ')"/>' +
      '</g>' +
      '<g clip-path="url(#' + cl + ')"><rect class="bl-shine" x="-200" y="-40" width="140" height="600" fill="url(#' + sh + ')" opacity="0"/></g>' +
      // El giro fijo va en el grupo exterior: el transform de CSS pisaría el atributo.
      '<g transform="rotate(-12 256 256)"><g class="bl-ticket">' +
        '<path transform="translate(2 14)" fill="#B8323F" fill-opacity=".18" d="' + TICKET + '"/>' +
        '<path fill="#fff" d="' + TICKET + '"/>' +
        face('bl-face1', ink, 174, 266, 34, 11, 259, 5, 'M163 276q11 10 22 0', 6) +
        face('bl-face2', ink, 256, 244, 44, 14, 235, 6.5, 'M241 256q15 14 30 0', 7.5) +
        face('bl-face3', ink, 338, 266, 34, 11, 259, 5, 'M327 276q11 10 22 0', 6) +
      '</g></g>' +
    '</svg>';
  }

  window.BingLogo = { svg: svg };
})();
