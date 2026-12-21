// Before the first paint: the theme chosen here, or the one of the system.
{
  const saved = localStorage.getItem('hoard-theme');
  if ((saved || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) === 'light') document.documentElement.dataset.theme = 'light';
}
