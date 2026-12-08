try {
  if (localStorage.getItem('portfolio-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
  if (localStorage.getItem('portfolio-effects') === 'off') document.documentElement.dataset.effects = 'off';
} catch {
  // The default appearance is available when storage is disabled.
}

function preparePageTransition(event) {
  const transition = event.viewTransition;
  if (!transition) return;
  // A navigation can be superseded or opt out before the incoming document paints.
  for (const promise of [transition.ready, transition.finished, transition.updateCallbackDone]) {
    promise?.catch(() => {});
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.effects === 'off') {
    transition.skipTransition();
  }
}
addEventListener('pageswap', preparePageTransition);
addEventListener('pagereveal', preparePageTransition);
