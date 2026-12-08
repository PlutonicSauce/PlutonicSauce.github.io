export function mountVectorLab(root, motion) {
  const canvas = root.querySelector('canvas');
  const form = root.querySelector('form');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const toggle = form.querySelector('[data-vector-toggle]');
  const {width, height} = canvas;
  const seeds = Array.from({length: 180}, (_, index) => ({
    x: (index * 137.508) % width,
    y: (index * 79.187) % height
  }));
  let shown = false;
  let running = false;
  let frame = 0;
  let phase = 0;
  let direction = 0;
  let curl = 0;

  function draw() {
    const styles = getComputedStyle(root);
    ctx.fillStyle = styles.getPropertyValue('--field-ground');
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = styles.getPropertyValue('--field-line');
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 24; x < width; x += 28) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = 24; y < height; y += 28) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
    ctx.strokeStyle = styles.getPropertyValue('--field-accent');
    ctx.lineWidth = 1.15;
    for (const seed of seeds) {
      let x = seed.x, y = seed.y;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let step = 0; step < 19; step++) {
        const angle = direction + Math.sin(y * .015 + phase) * curl + Math.cos(x * .014 - phase) * curl * .63;
        x += Math.cos(angle) * 4;
        y += Math.sin(angle) * 4;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  function tick() {
    frame = 0;
    if (!running || motion.matches || !shown || document.hidden) return;
    phase += .027;
    draw();
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    direction = Number(form.elements.direction.value) * Math.PI / 180;
    curl = Number(form.elements.curl.value) / 46;
    toggle.disabled = motion.matches;
    toggle.setAttribute('aria-pressed', String(running && !motion.matches));
    toggle.textContent = running && !motion.matches ? 'Pause flow' : 'Start flow';
    if (running && !motion.matches && shown && !document.hidden) frame ||= requestAnimationFrame(tick);
    else {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    draw();
  }

  form.hidden = false;
  form.addEventListener('input', sync);
  form.addEventListener('reset', () => requestAnimationFrame(() => {phase = 0; sync();}));
  toggle.addEventListener('click', () => {running = !running; sync();});
  const observer = new IntersectionObserver(([entry]) => {shown = entry.isIntersecting; sync();});
  observer.observe(root);
  motion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
}
