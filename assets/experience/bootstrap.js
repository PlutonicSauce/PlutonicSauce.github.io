try {
  if (localStorage.getItem('portfolio-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
  if (localStorage.getItem('portfolio-effects') === 'off') document.documentElement.dataset.effects = 'off';

  const arrival = JSON.parse(sessionStorage.getItem('portfolio-arrival'));
  if (arrival) {
    sessionStorage.removeItem('portfolio-arrival');
    const path = location.pathname.replace(/\.html$/, '').replace(/\/index$/, '/');
    if (arrival.path === path && Date.now() - arrival.time < 10_000 &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches && document.documentElement.dataset.effects !== 'off') {
      document.documentElement.classList.add('project-arriving');
    }
  }
} catch {
  // The default appearance is available when storage is disabled.
}
