// Loaded before anything else, so the wrong theme never flashes on screen.
document.documentElement.dataset.theme =
  localStorage.getItem('tiza-theme') ||
  (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
