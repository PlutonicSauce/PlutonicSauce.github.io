const mobileMenu = document.querySelector('.mobile-nav');
mobileMenu?.addEventListener('click', event => {
  if (event.target.closest('a')) mobileMenu.open = false;
});
mobileMenu?.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mobileMenu.open) {
    mobileMenu.open = false;
    mobileMenu.querySelector('summary').focus();
  }
});

const navigation = [...document.querySelectorAll('.desktop-nav a')];
if ('IntersectionObserver' in window && navigation.length) {
  const visible = new Set();
  const sections = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    const distance = section => Math.abs(section.getBoundingClientRect().top - 80);
    const current = [...visible].sort((first, second) => distance(first) - distance(second))[0];
    for (const link of navigation) {
      if (current && link.hash === '#' + current.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }, { threshold: .03 });
  for (const link of navigation) {
    const target = document.getElementById(link.hash.slice(1));
    if (target) sections.observe(target);
  }
}

const scene = document.querySelector('[data-scene]');
if (scene) {
  const toggle = scene.querySelector('[data-view-toggle]');
  const guide = scene.querySelector('.scene-guide');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const stack = scene.querySelector('.plate-stack');
  let dispose;
  let starting = false;
  let attempted = false;

  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    const thermal = scene.dataset.view !== 'thermal';
    scene.dataset.view = thermal ? 'thermal' : 'surface';
    toggle.setAttribute('aria-pressed', String(thermal));
  });

  async function startFlow() {
    if (starting || attempted || motion.matches) return;
    starting = true;
    try {
      const { mountFlow } = await import('./assets/wake/flow.mjs');
      if (motion.matches) return;
      attempted = true;
      dispose = await mountFlow(scene, motion);
      guide.hidden = !dispose || motion.matches;
    } catch {
      // A static pair of plates remains available if WebGL or the textures fail.
    } finally {
      starting = false;
    }
  }

  if ('IntersectionObserver' in window && 'ResizeObserver' in window) {
    const visible = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      visible.disconnect();
      if ('requestIdleCallback' in window) requestIdleCallback(startFlow, { timeout: 750 });
      else requestAnimationFrame(startFlow);
    });
    visible.observe(stack);
    stack.addEventListener('pointerdown', startFlow, { once: true, passive: true });
    motion.addEventListener('change', () => {
      guide.hidden = motion.matches || !dispose;
      if (!motion.matches) startFlow();
    });
    addEventListener('pagehide', event => {
      if (!event.persisted) dispose?.();
    });
  }
}

const copyEmail = document.querySelector('[data-copy-email]');
if (copyEmail && navigator.clipboard) {
  copyEmail.hidden = false;
  const email = document.querySelector('.contact-email');
  const status = document.querySelector('[data-copy-status]');
  copyEmail.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(email.textContent.trim());
      copyEmail.textContent = 'Copied';
      status.textContent = 'Email address copied.';
    } catch {
      email.focus();
      status.textContent = 'Copy was unavailable. The email link is focused.';
    }
  });
}

document.querySelector('[data-print]')?.removeAttribute('hidden');
document.querySelector('[data-print]')?.addEventListener('click', () => window.print());

const evaluationToggle = document.querySelector('[data-evaluation-toggle]');
if (evaluationToggle) {
  const overlay = document.getElementById(evaluationToggle.getAttribute('aria-controls'));
  evaluationToggle.hidden = false;
  evaluationToggle.addEventListener('click', () => {
    const expanded = evaluationToggle.getAttribute('aria-expanded') === 'true';
    overlay.setAttribute('aria-hidden', String(expanded));
    evaluationToggle.setAttribute('aria-expanded', String(!expanded));
  });
}
