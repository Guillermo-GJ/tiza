window.pizarraEscritorio = navigator.userAgent.includes('QtWebEngine');
// Se carga antes que nada para que no haya un destello del tema equivocado.
document.documentElement.dataset.tema = localStorage.getItem('pizarra-tema') ||
  (matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro');
