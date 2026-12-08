import { mountInterface } from './assets/experience/interface.mjs';

const effectsToggle = document.querySelector('[data-effects-toggle]');
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motion = Object.assign(new EventTarget(), { matches: systemMotion.matches });
let effectsDisabled = false;
try {
  effectsDisabled = localStorage.getItem('portfolio-effects') === 'off';
} catch {
  // The button still works for the current visit.
}

function syncEffects() {
  const reduced = systemMotion.matches || effectsDisabled;
  document.documentElement.dataset.effects = reduced ? 'off' : 'on';
  effectsToggle?.setAttribute('aria-pressed', String(!reduced));
  if (effectsToggle) effectsToggle.hidden = systemMotion.matches;
  if (motion.matches !== reduced) {
    motion.matches = reduced;
    motion.dispatchEvent(new Event('change'));
  }
}

effectsToggle?.addEventListener('click', () => {
  effectsDisabled = !effectsDisabled;
  try {
    localStorage.setItem('portfolio-effects', effectsDisabled ? 'off' : 'on');
  } catch {
    // The current preference takes effect without storage.
  }
  syncEffects();
});
systemMotion.addEventListener('change', syncEffects);
syncEffects();
mountInterface(motion);

if (document.body.classList.contains('portfolio-page')) {
  import('./assets/experience/motion.mjs').then(({ mountMotion }) => mountMotion(motion));
}

const activity = document.querySelector('[data-activity]');
if (activity) import('./assets/experience/activity.mjs').then(({ mountActivity }) => mountActivity(activity));
const vectorLab = document.querySelector('[data-vector-lab]');
if (vectorLab) import('./assets/experience/vector.mjs').then(({ mountVectorLab }) => mountVectorLab(vectorLab, motion));
if (document.querySelector('[data-demo]')) import('./assets/experience/demos.mjs').then(({ mountDemos }) => mountDemos());

const background = document.querySelector('[data-fluid-background]');
if (background && 'IntersectionObserver' in window && 'ResizeObserver' in window) {
  let starting = false;
  const plate = background.querySelector('.opening-camera img');
  async function startBackground() {
    if (motion.matches || starting || !plate.complete || !plate.naturalWidth) return;
    starting = true;
    try {
      const { mountFlow } = await import('./assets/wake/flow.mjs');
      if (motion.matches) {
        starting = false;
        return;
      }
      const dispose = await mountFlow(background, motion);
      addEventListener('pagehide', event => {
        if (!event.persisted) dispose?.();
      });
    } catch {
      // The aerial photograph is the static rendering of this scene.
    }
  }
  background.addEventListener('pointermove', startBackground, {passive: true});
  background.addEventListener('pointerdown', startBackground, {passive: true});
}

const circuit = document.querySelector('[data-project-lap]');
if (circuit) {
  const garage = circuit.closest('details');
  function loadLap() {
    if (garage && !garage.open) return;
    garage?.removeEventListener('toggle', loadLap);
    import('./assets/lap/game.mjs').then(({ mountLap }) => mountLap(circuit, motion)).catch(() => {
      // The project links are available if the interactive track cannot load.
    });
  }
  garage?.addEventListener('toggle', loadLap);
  loadLap();
}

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
      if (current && link.pathname === location.pathname && link.hash === '#' + current.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }, { threshold: .03 });
  for (const link of navigation) {
    const target = document.getElementById(link.hash.slice(1));
    if (target && link.pathname === location.pathname) sections.observe(target);
  }
}

const scene = document.querySelector('[data-scene]');
if (scene) {
  const toggle = scene.querySelector('[data-view-toggle]');
  const guide = scene.querySelector('.scene-guide');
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

const walkthrough = document.querySelector('[data-clayzer-walkthrough]');
if (walkthrough) {
  const tabList = walkthrough.querySelector('[role="tablist"]');
  const tabs = [...tabList.querySelectorAll('[role="tab"]')];
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));

  function showStep(selected) {
    if (!tabList.hidden && tabs[selected].getAttribute('aria-selected') === 'true') return;
    if (!tabList.hidden) walkthrough.setAttribute('data-step-changed', '');
    tabs.forEach((tab, index) => {
      const active = index === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[index].hidden = !active;
    });
  }

  panels.forEach((panel, index) => {
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tabs[index].id);
  });
  tabList.addEventListener('click', event => {
    const selected = tabs.indexOf(event.target.closest('[role="tab"]'));
    if (selected !== -1) showStep(selected);
  });
  tabList.addEventListener('keydown', event => {
    const current = tabs.indexOf(event.target);
    if (current === -1) return;
    let next;
    if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabs.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    showStep(next);
    tabs[next].focus();
  });

  showStep(0);
  tabList.hidden = false;
}

// Older links to individual Clayzer screens still reach the corresponding case page.
const caseFragments = new Set(['#clayzer-product', '#field-observe', '#clayzer-step-case', '#clayzer-step-claims', '#clayzer-step-compare']);
if (document.body.classList.contains('experience-home') && caseFragments.has(location.hash)) {
  location.replace('./clayzer.html' + location.hash);
}
