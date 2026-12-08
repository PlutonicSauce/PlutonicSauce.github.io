const root = document.documentElement;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');

export function mountMotion(motion) {
  const cursor = document.createElement('div');
  const preview = document.createElement('div');
  const image = document.createElement('img');
  cursor.className = 'ink-cursor';
  preview.className = 'floating-preview';
  cursor.setAttribute('aria-hidden', 'true');
  preview.setAttribute('aria-hidden', 'true');
  image.alt = '';
  preview.append(image);
  root.classList.add('js');
  document.body.append(cursor, preview);

  let position = null;
  let aim = null;
  let magnet = null;
  let previewLink = null;
  let focusedPreview = null;
  let frame = 0;
  let previewFrame = 0;

  function clearMagnet() {
    magnet?.style.removeProperty('--magnet-x');
    magnet?.style.removeProperty('--magnet-y');
    magnet = null;
  }

  function placePreview(x, y) {
    preview.style.setProperty('--preview-x', clamp(x + 27, 12, innerWidth - preview.offsetWidth - 12) + 'px');
    preview.style.setProperty('--preview-y', clamp(y - preview.offsetHeight / 2, 12, innerHeight - preview.offsetHeight - 12) + 'px');
  }

  function showPreview(link, x, y) {
    if (!link || motion.matches || !finePointer.matches || innerWidth < 820) {
      previewLink = null;
      preview.classList.remove('is-visible');
      return;
    }
    if (previewLink !== link) {
      previewLink = link;
      image.src = link.dataset.preview;
    }
    placePreview(x, y);
    preview.classList.add('is-visible');
  }

  function paint() {
    frame = 0;
    if (!aim) return;
    position ??= { ...aim };
    const dx = aim.x - position.x;
    const dy = aim.y - position.y;
    position.x += dx * .35;
    position.y += dy * .35;
    const stretch = Math.min(.54, Math.hypot(dx, dy) * .013);
    const angle = Math.atan2(dy, dx);
    cursor.style.transform = `translate3d(${position.x}px,${position.y}px,0) translate(-50%,-50%) rotate(${angle}rad) scale(${1 + stretch},${1 - stretch * .44})`;
    if (Math.hypot(dx, dy) > .15) frame = requestAnimationFrame(paint);
  }

  function resetPointer() {
    clearMagnet();
    aim = position = null;
    root.classList.remove('has-ink-cursor');
    cursor.classList.remove('is-visible', 'is-pressed');
    showPreview(null);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(previewFrame);
    frame = previewFrame = 0;
  }

  addEventListener('pointermove', event => {
    if (motion.matches || !finePointer.matches || event.pointerType !== 'mouse') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('input,textarea,select,dialog,iframe,[data-skills],[data-project-lap]')) {
      resetPointer();
      return;
    }
    aim = {x: event.clientX, y: event.clientY};
    const button = target.closest('.desktop-nav a, .site-tools button, .field-action, .case-next a');
    if (button !== magnet) {
      clearMagnet();
      magnet = button;
    }
    if (magnet) {
      const rect = magnet.getBoundingClientRect();
      magnet.style.setProperty('--magnet-x', clamp((aim.x - rect.x - rect.width / 2) * .17, -7, 7) + 'px');
      magnet.style.setProperty('--magnet-y', clamp((aim.y - rect.y - rect.height / 2) * .2, -5, 5) + 'px');
    }
    cursor.classList.toggle('is-target', Boolean(target.closest('a,button,summary')));
    root.classList.add('has-ink-cursor');
    cursor.classList.add('is-visible');
    if (!focusedPreview) showPreview(target.closest('[data-preview]'), aim.x, aim.y);
    if (!frame) frame = requestAnimationFrame(paint);
  }, {passive: true});

  document.addEventListener('pointerdown', () => cursor.classList.add('is-pressed'), {passive: true});
  document.addEventListener('pointerup', () => cursor.classList.remove('is-pressed'), {passive: true});
  document.addEventListener('pointercancel', resetPointer, {passive: true});
  root.addEventListener('pointerleave', resetPointer, {passive: true});
  addEventListener('blur', resetPointer);
  motion.addEventListener('change', resetPointer);

  document.addEventListener('focusin', event => {
    if (!event.target.matches('[data-preview]:focus-visible')) return;
    focusedPreview = event.target;
    const rect = focusedPreview.getBoundingClientRect();
    showPreview(focusedPreview, rect.right - 35, rect.top + rect.height / 2);
  });
  document.addEventListener('focusout', event => {
    if (event.target === focusedPreview) {
      focusedPreview = null;
      showPreview(null);
    }
  });
  addEventListener('scroll', () => {
    clearMagnet();
    if (previewFrame || (!aim && !focusedPreview)) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      if (focusedPreview) {
        const rect = focusedPreview.getBoundingClientRect();
        showPreview(rect.bottom > 0 && rect.top < innerHeight ? focusedPreview : null,
          rect.right - 35, rect.top + rect.height / 2);
      } else if (aim) {
        const link = document.elementFromPoint(aim.x, aim.y)?.closest('[data-preview]');
        showPreview(link, aim.x, aim.y);
      }
    });
  }, {passive: true});

  mountSpringScroll(motion);
  if ('IntersectionObserver' in window) {
    const reveal = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const heading = entry.target;
        const content = heading.children.length === 1 && heading.firstElementChild.matches('a') ? heading.firstElementChild : heading;
        if (!motion.matches && !content.children.length) {
          let index = 0;
          const words = content.textContent.split(/(\s+)/).filter(Boolean).map(part => {
            if (!part.trim()) return document.createTextNode(part);
            const word = document.createElement('span');
            word.className = 'reveal-word';
            word.style.setProperty('--word', index++);
            word.textContent = part;
            return word;
          });
          content.replaceChildren(...words);
        }
        heading.classList.add('is-introduced');
        reveal.unobserve(entry.target);
      }
    }, {threshold: .22});
    document.querySelectorAll('[data-reveal], #other-projects-title').forEach(heading => reveal.observe(heading));
  }
}

function mountSpringScroll(motion) {
  let frame = 0;
  let position = 0;
  let target = 0;
  let velocity = 0;
  let lastTime = 0;
  const maxScroll = () => Math.max(0, (document.scrollingElement?.scrollHeight || 0) - innerHeight);

  function stop() {
    cancelAnimationFrame(frame);
    frame = lastTime = velocity = 0;
  }

  function step(now) {
    const elapsed = lastTime ? Math.min(.024, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    target = Math.min(target, maxScroll());
    const displacement = target - position;
    velocity = (velocity + displacement * 210 * elapsed) * Math.exp(-25 * elapsed);
    position = clamp(position + velocity * elapsed, 0, maxScroll());
    if (Math.abs(displacement) < .6 && Math.abs(velocity) < 3) {
      scrollTo({top: target, behavior: 'instant'});
      stop();
      return;
    }
    scrollTo({top: position, behavior: 'instant'});
    frame = requestAnimationFrame(step);
  }

  addEventListener('wheel', event => {
    if (motion.matches || !finePointer.matches || !event.cancelable ||
        event.ctrlKey || event.metaKey || event.shiftKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX) ||
        event.target.closest?.('dialog, input, select, textarea, [data-native-scroll]')) return;

    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    const delta = clamp(event.deltaY * scale, -innerHeight, innerHeight);
    if (!delta || !maxScroll()) return;
    if (!frame) {
      target = position = scrollY;
      velocity = 0;
    }
    target = clamp(target + delta, 0, maxScroll());
    event.preventDefault();
    if (!frame) frame = requestAnimationFrame(step);
  }, {passive: false});

  addEventListener('scroll', () => {
    if (frame && Math.abs(scrollY - position) > 3) stop();
  }, {passive: true});
  addEventListener('keydown', stop, {passive: true});
  addEventListener('pointerdown', stop, {passive: true});
  addEventListener('hashchange', stop);
  addEventListener('pagehide', stop);
  motion.addEventListener('change', stop);
}
