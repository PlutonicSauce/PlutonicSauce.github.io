import { course, courseSize, drive, freshLap, gates, lapLength, poseAt } from './course.mjs';

const { width, height } = courseSize;
const colors = { asphalt: '#354b51', verge: '#faf8eb', divider: '#849494', accent: '#a34529', text: '#293f43' };
const labels = new Map([
  ['arrowleft', 'left'], ['a', 'left'], ['arrowright', 'right'], ['d', 'right'],
  ['arrowup', 'throttle'], ['w', 'throttle'], ['arrowdown', 'brake'], ['s', 'brake']
]);

function strokeCourse(ctx, color, weight) {
  ctx.beginPath();
  ctx.moveTo(course[0].x, course[0].y);
  for (const { x, y } of course) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineWidth = weight;
  ctx.stroke();
}

function drawTrack(ctx) {
  ctx.fillStyle = '#e6e9df';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#ccd5ca';
  ctx.lineWidth = 1;
  for (let index = -4; index < 22; index++) {
    const y = 20 * index;
    ctx.beginPath();
    ctx.moveTo(-20, y + 50);
    ctx.bezierCurveTo(180, y - 72, 470, y + 120, 860, y - 25);
    ctx.stroke();
  }

  strokeCourse(ctx, '#bac7ba', 70);
  strokeCourse(ctx, colors.verge, 62);
  strokeCourse(ctx, colors.asphalt, 54);

  ctx.setLineDash([12, 11]);
  strokeCourse(ctx, colors.divider, 1.5);
  ctx.setLineDash([]);
  ctx.lineCap = 'butt';
  // Painted kerbs on the outside of the three tighter bends.
  for (const [start, end, side] of [[.175, .252, 1], [.36, .416, 1], [.719, .83, 1]]) {
    for (let d = start * lapLength, index = 0; d < end * lapLength; d += 9, index++) {
      const first = poseAt(d);
      const last = poseAt(d + 9);
      const offset = side * 28.5;
      ctx.strokeStyle = index % 2 ? colors.verge : '#ad644a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(first.x - Math.sin(first.heading) * offset, first.y + Math.cos(first.heading) * offset);
      ctx.lineTo(last.x - Math.sin(last.heading) * offset, last.y + Math.cos(last.heading) * offset);
      ctx.stroke();
    }
  }

  const start = poseAt(0);
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(start.heading);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 2; col++) {
      ctx.fillStyle = (row + col) % 2 ? '#152a30' : colors.verge;
      ctx.fillRect(col * 5 - 5, row * 6 - 24, 5, 6);
    }
  }
  ctx.restore();
  ctx.fillStyle = colors.text;
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('START / FINISH', start.x, start.y + 53);
}

function drawGates(ctx, cleared, detailScale) {
  for (let index = 0; index < gates.length; index++) {
    const gate = gates[index];
    const { x, y, heading } = poseAt(gate.lapFraction * lapLength);
    const lateral = { x: -Math.sin(heading), y: Math.cos(heading) };
    const pin = { x: x + lateral.x * 44, y: y + lateral.y * 44 };
    const passed = index < cleared;

    ctx.strokeStyle = passed ? '#e6dcad' : '#c7cfc7';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x - lateral.x * 24, y - lateral.y * 24);
    ctx.lineTo(pin.x, pin.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = passed ? '#2a5346' : colors.accent;
    ctx.beginPath();
    ctx.arc(pin.x, pin.y, 12 * detailScale, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#fffdf4';
    ctx.font = `600 ${14 * detailScale}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gate.marker, pin.x, pin.y + .5);
  }
}

function drawCar(ctx, lap, detailScale) {
  // Keep the car slightly behind the timing line until the run starts.
  const { x, y, heading } = poseAt(lap.progress || -13);
  ctx.save();
  ctx.translate(x - Math.sin(heading) * lap.offset, y + Math.cos(heading) * lap.offset);
  ctx.rotate(heading + Math.max(-.25, Math.min(.25, lap.drift / 240)));
  ctx.scale(detailScale, detailScale);
  ctx.fillStyle = '#15262b';
  for (const wheelX of [-9, 6]) {
    ctx.fillRect(wheelX, -8.5, 5, 4);
    ctx.fillRect(wheelX, 4.5, 5, 4);
  }
  ctx.beginPath();
  ctx.moveTo(-13, -5);
  ctx.lineTo(6, -6.5);
  ctx.lineTo(14, -3.5);
  ctx.lineTo(14, 3.5);
  ctx.lineTo(6, 6.5);
  ctx.lineTo(-13, 5);
  ctx.closePath();
  ctx.fillStyle = '#e69552';
  ctx.fill();
  ctx.strokeStyle = colors.verge;
  ctx.lineWidth = 1.25;
  ctx.stroke();
  ctx.fillStyle = '#273e45';
  ctx.fillRect(-3, -3.8, 7.5, 7.6);
  ctx.fillStyle = '#f3d7a3';
  ctx.fillRect(5, -.85, 7, 1.7);
  ctx.restore();
}

const formatTime = seconds => seconds.toFixed(2) + ' s';

function savedBest() {
  try {
    const time = Number(localStorage.getItem('portfolio-lap-best'));
    return time > 0 && Number.isFinite(time) ? time : null;
  } catch {
    return null;
  }
}

export function mountLap(root) {
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const track = document.createElement('canvas');
  track.width = width;
  track.height = height;
  const paint = track.getContext('2d');
  if (!ctx || !paint) return;
  drawTrack(paint);

  const stage = root.querySelector('[data-lap-stage]');
  const play = root.querySelector('[data-lap-play]');
  const reset = root.querySelector('[data-lap-reset]');
  const status = root.querySelector('[data-lap-status]');
  const timer = root.querySelector('[data-lap-time]');
  const bestTime = root.querySelector('[data-lap-best]');
  const controls = root.querySelector('[data-lap-controls]');
  const controlButtons = [...controls.querySelectorAll('[data-lap-input]')];
  const driveButton = controls.querySelector('[data-lap-input=throttle]');
  const checkpointLinks = [...root.querySelectorAll('[data-lap-checkpoint]')];
  const steeringKeys = new Map();
  const pointers = new Map();
  let lap = freshLap();
  let state = 'ready';
  let best = savedBest();
  let frame = 0;
  let previous = 0;
  let detailScale = 1;
  let throttleOn = false;

  function render() {
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.drawImage(track, 0, 0);
    drawGates(ctx, lap.checkpoint, detailScale);
    drawCar(ctx, lap, detailScale);
    const next = formatTime(lap.seconds);
    if (next !== timer.textContent) timer.textContent = next;
  }

  function resize() {
    const displayWidth = canvas.clientWidth;
    const scale = Math.min(2, window.devicePixelRatio || 1) * displayWidth / width;
    detailScale = displayWidth < 520 ? 1.3 : 1;
    if (!scale) return;
    const nextWidth = Math.round(width * scale);
    const nextHeight = Math.round(height * scale);
    if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
      canvas.width = nextWidth;
      canvas.height = nextHeight;
    }
    render();
  }

  function syncCheckpoints() {
    checkpointLinks.forEach((item, index) => {
      item.classList.toggle('cleared', index < lap.checkpoint);
      item.querySelector('[data-lap-cleared]').hidden = index >= lap.checkpoint;
    });
  }

  function setThrottle(enabled) {
    throttleOn = enabled;
    driveButton.setAttribute('aria-pressed', String(enabled));
  }

  function changeState(next, message) {
    state = next;
    root.dataset.lapState = state;
    play.textContent = { ready: 'Start lap', driving: 'Pause', paused: 'Resume', finished: 'Run again' }[state];
    if (next !== 'driving') {
      cancelAnimationFrame(frame);
      frame = 0;
      steeringKeys.clear();
      pointers.clear();
      setThrottle(false);
      for (const button of controlButtons) button.classList.remove('is-held');
    }
    for (const button of controlButtons) button.disabled = next !== 'driving';
    reset.hidden = next === 'ready';
    status.textContent = message;
  }

  function complete() {
    const personalBest = best === null || lap.seconds < best;
    if (personalBest) {
      best = lap.seconds;
      bestTime.textContent = formatTime(best);
      try { localStorage.setItem('portfolio-lap-best', String(best)); } catch {
        // The current session still shows a best time if storage is unavailable.
      }
    }
    const focusInControls = controls.contains(document.activeElement);
    changeState('finished', `Lap complete in ${formatTime(lap.seconds)}.${personalBest ? ' Personal best.' : ''}`);
    if (focusInControls) play.focus({ preventScroll: true });
  }

  function tick(now) {
    let remaining = Math.min(.35, (now - previous) / 1000);
    previous = now;
    const inputs = Object.fromEntries([...steeringKeys.values(), ...pointers.values()].map(input => [input, true]));
    if (throttleOn) inputs.throttle = true;
    const oldCheckpoint = lap.checkpoint;
    // Simulate slow frames in smaller steps so steering and grip behave consistently.
    while (remaining > 0 && lap.progress < lapLength) {
      const step = Math.min(remaining, 1 / 60);
      drive(lap, inputs, step);
      remaining -= step;
    }
    if (oldCheckpoint !== lap.checkpoint) {
      syncCheckpoints();
      const item = checkpointLinks[lap.checkpoint - 1];
      status.textContent = `${item.querySelector('a').textContent.trim()}. ${item.dataset.lapNote}`;
    }
    render();
    if (lap.progress >= lapLength) complete();
    else frame = requestAnimationFrame(tick);
  }

  function start() {
    if (state !== 'paused') {
      lap = freshLap();
      syncCheckpoints();
      render();
    }
    previous = performance.now();
    changeState('driving', 'Lap running. Stay inside the kerbs for a faster time.');
    stage.focus({ preventScroll: true });
    frame = requestAnimationFrame(tick);
  }

  function pause() {
    if (state !== 'driving') return;
    const focusInControls = controls.contains(document.activeElement);
    changeState('paused', 'Lap paused.');
    if (focusInControls) play.focus({ preventScroll: true });
  }

  play.addEventListener('click', () => state === 'driving' ? pause() : start());
  driveButton.addEventListener('click', () => setThrottle(!throttleOn));
  reset.addEventListener('click', () => {
    lap = freshLap();
    syncCheckpoints();
    changeState('ready', 'Ready at the starting line.');
    play.focus({ preventScroll: true });
    render();
  });

  root.addEventListener('keydown', event => {
    if (state !== 'driving' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      pause();
      play.focus({ preventScroll: true });
      return;
    }
    const key = event.key.toLowerCase();
    const activation = key === ' ' || key === 'enter';
    if (activation && event.target === driveButton) return;
    const input = activation ? event.target.dataset.lapInput : labels.get(key);
    if (input) {
      event.preventDefault();
      steeringKeys.set(key, input);
    }
  });
  addEventListener('keyup', event => steeringKeys.delete(event.key.toLowerCase()));

  for (const button of controlButtons) {
    if (button === driveButton) continue;
    const input = button.dataset.lapInput;
    const stop = event => {
      pointers.delete(event.pointerId);
      if (![...pointers.values()].includes(input)) button.classList.remove('is-held');
    };
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || state !== 'driving') return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, input);
      button.classList.add('is-held');
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, stop);
  }

  root.addEventListener('focusout', event => {
    if (event.relatedTarget && !root.contains(event.relatedTarget)) pause();
  });
  checkpointLinks.forEach(item => item.querySelector('a').addEventListener('click', pause));
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) pause();
    }).observe(root);
  }

  bestTime.textContent = best === null ? '—' : formatTime(best);
  changeState('ready', 'Ready at the starting line.');
  stage.hidden = false;
  root.querySelector('[data-lap-actions]').hidden = false;
  resize();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
  else addEventListener('resize', resize);
}
