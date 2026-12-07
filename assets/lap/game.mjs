import { course, courseSize, drive, freshLap, gates, lapLength, poseAt } from './course.mjs';

const { width, height } = courseSize;
const labels = new Map([
  ['arrowleft', 'left'], ['a', 'left'], ['arrowright', 'right'], ['d', 'right'],
  ['arrowup', 'throttle'], ['w', 'throttle'], ['arrowdown', 'brake'], ['s', 'brake']
]);

function readPalette(root) {
  const style = getComputedStyle(root);
  const color = token => style.getPropertyValue(token).trim();
  return {
    map: color('--map'), grid: color('--map-grid'), edge: color('--map-edge'),
    road: color('--map-road'), dash: color('--map-dash'), ink: color('--night-ink'),
    dark: color('--night'), car: color('--color-accent'),
    sectors: ['--sector-one', '--sector-two', '--sector-three'].map(color),
    type: style.getPropertyValue('--body').trim()
  };
}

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

function strokeSegment(ctx, from, to, offset, color, weight) {
  ctx.beginPath();
  const pointAt = distance => {
    const { x, y, heading } = poseAt(distance);
    return [x - Math.sin(heading) * offset, y + Math.cos(heading) * offset];
  };
  ctx.moveTo(...pointAt(from));
  for (let distance = from + 7; distance < to; distance += 7) ctx.lineTo(...pointAt(distance));
  ctx.lineTo(...pointAt(to));
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.stroke();
}

function drawTrack(ctx, colors) {
  ctx.fillStyle = colors.map;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 10; x < width; x += 25) {
    ctx.moveTo(x + .5, 0);
    ctx.lineTo(x + .5, height);
  }
  for (let y = 15; y < height; y += 25) {
    ctx.moveTo(0, y + .5);
    ctx.lineTo(width, y + .5);
  }
  ctx.stroke();

  strokeCourse(ctx, colors.dark, 72);
  strokeCourse(ctx, colors.edge, 61);
  strokeCourse(ctx, colors.road, 57);
  ctx.setLineDash([12, 13]);
  strokeCourse(ctx, colors.dash, 1);
  ctx.setLineDash([]);
  const sectorStarts = [0, ...gates.map(gate => gate.lapFraction * lapLength)];
  for (let index = 0; index < gates.length; index++) {
    strokeSegment(ctx, sectorStarts[index] + 12, sectorStarts[index + 1] - 12, 30.5, colors.sectors[index], 2.7);
  }

  const start = poseAt(0);
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(start.heading);
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillStyle = (row + col) % 2 ? colors.dark : colors.ink;
      ctx.fillRect(col * 5 - 7.5, row * 5.5 - 27.5, 5, 5.5);
    }
  }
  ctx.restore();
  ctx.fillStyle = colors.ink;
  ctx.font = `600 14px ${colors.type}`;
  ctx.textAlign = 'center';
  ctx.fillText('Start / finish', start.x, start.y + 52);
}

function drawGates(ctx, colors, cleared, detailScale, highlighted, pulse) {
  for (let index = 0; index < gates.length; index++) {
    const gate = gates[index];
    const { x, y, heading } = poseAt(gate.lapFraction * lapLength);
    const lateral = { x: -Math.sin(heading), y: Math.cos(heading) };
    const pin = { x: x + lateral.x * 44, y: y + lateral.y * 44 };
    const passed = index < cleared;
    const active = index === highlighted;
    const color = colors.sectors[index];

    ctx.strokeStyle = color;
    ctx.lineWidth = active || passed ? 3 : 1.5;
    if (!active && !passed) ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(x - lateral.x * 26, y - lateral.y * 26);
    ctx.lineTo(pin.x, pin.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const size = (active ? 18 : 14) * detailScale;
    if (pulse && index === cleared - 1) {
      ctx.save();
      ctx.globalAlpha = 1 - pulse;
      ctx.lineWidth = 2;
      for (const spread of [0, 10]) {
        const radius = size + 4 + spread + pulse * 23;
        ctx.strokeRect(pin.x - radius, pin.y - radius, radius * 2, radius * 2);
      }
      ctx.restore();
    }
    ctx.fillStyle = color;
    ctx.fillRect(pin.x - size, pin.y - size, 2 * size, 2 * size);
    ctx.fillStyle = colors.dark;
    ctx.font = `700 ${16 * detailScale}px ${colors.type}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(passed ? '✓' : gate.marker.padStart(2, '0'), pin.x, pin.y + 1);
  }
}

function carPosition(lap) {
  const { x, y, heading } = poseAt(lap.progress || -13);
  return {
    x: x - Math.sin(heading) * lap.offset,
    y: y + Math.cos(heading) * lap.offset,
    heading: heading + Math.max(-.25, Math.min(.25, lap.drift / 240))
  };
}

function drawTrail(ctx, trail, colors, now) {
  const fadeTime = 380;
  while (trail.length && now - trail[0].time >= fadeTime) trail.shift();
  for (const point of trail) {
    const life = 1 - (now - point.time) / fadeTime;
    ctx.globalAlpha = life * (point.onKerb ? .85 : .42);
    ctx.fillStyle = point.onKerb ? colors.sectors[2] : colors.car;
    const size = point.onKerb ? 3 : 2;
    for (const side of [-1, 1]) {
      const spread = side * (5 + (point.onKerb ? (1 - life) * 10 : 0));
      ctx.fillRect(point.x - Math.sin(point.heading) * spread, point.y + Math.cos(point.heading) * spread, size, size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawCar(ctx, position, detailScale, colors) {
  const { x, y, heading } = position;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(detailScale, detailScale);
  ctx.fillStyle = colors.dark;
  for (const wheelX of [-9, 6]) {
    ctx.fillRect(wheelX, -9, 6, 4);
    ctx.fillRect(wheelX, 5, 6, 4);
  }
  ctx.beginPath();
  ctx.moveTo(-14, -5);
  ctx.lineTo(6, -6.5);
  ctx.lineTo(16, -3.5);
  ctx.lineTo(16, 3.5);
  ctx.lineTo(6, 6.5);
  ctx.lineTo(-14, 5);
  ctx.closePath();
  ctx.fillStyle = colors.car;
  ctx.fill();
  ctx.strokeStyle = colors.dark;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = colors.dark;
  ctx.fillRect(-2, -3.5, 8, 7);
  ctx.fillStyle = colors.ink;
  ctx.fillRect(11, -2, 3, 4);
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

export function mountLap(root, motion) {
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const track = document.createElement('canvas');
  track.width = width;
  track.height = height;
  const paint = track.getContext('2d');
  if (!ctx || !paint) return;
  const colors = readPalette(root);
  drawTrack(paint, colors);

  const stage = root.querySelector('[data-lap-stage]');
  const play = root.querySelector('[data-lap-play]');
  const reset = root.querySelector('[data-lap-reset]');
  const status = root.querySelector('[data-lap-status]');
  const timer = root.querySelector('[data-lap-time]');
  const bestTime = root.querySelector('[data-lap-best]');
  const distance = root.querySelector('[data-lap-distance]');
  const progressBar = root.querySelector('[data-lap-progress]');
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
  let checkpointAt = 0;
  let pointedCheckpoint = -1;
  let focusedCheckpoint = -1;
  const trail = [];

  function render(now = performance.now()) {
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.drawImage(track, 0, 0);
    const position = carPosition(lap);
    const moving = state === 'driving' && !motion.matches;
    const pulse = moving && checkpointAt ? Math.max(0, Math.min(1, (now - checkpointAt) / 650)) : 0;
    if (moving) {
      if (lap.speed > 20 && (!trail.length || now - trail.at(-1).time >= 24)) {
        trail.push({ ...position, time: now, onKerb: Math.abs(lap.offset) > 17 });
      }
      drawTrail(ctx, trail, colors, now);
    }
    const highlighted = focusedCheckpoint !== -1 ? focusedCheckpoint : pointedCheckpoint;
    drawGates(ctx, colors, lap.checkpoint, detailScale, highlighted, pulse < 1 ? pulse : 0);
    drawCar(ctx, position, detailScale, colors);
    const next = formatTime(lap.seconds);
    if (next !== timer.textContent) timer.textContent = next;
    const progress = lap.progress / lapLength;
    const percent = `${Math.floor(progress * 100)}%`;
    if (distance.textContent !== percent) distance.textContent = percent;
    progressBar.style.setProperty('--lap-progress', progress.toFixed(4));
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
      const split = item.querySelector('[data-lap-cleared]');
      const passed = index < lap.checkpoint;
      item.classList.toggle('cleared', passed);
      if (passed && split.hidden) {
        split.textContent = formatTime(lap.seconds);
        split.setAttribute('aria-label', `Passed at ${split.textContent}`);
      }
      split.hidden = !passed;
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
      trail.length = 0;
      checkpointAt = 0;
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
    render();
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
      checkpointAt = now;
      const item = checkpointLinks[lap.checkpoint - 1];
      status.textContent = `${item.querySelector('a').textContent.trim()}. ${item.dataset.lapNote}`;
    }
    render(now);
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
    render();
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
  checkpointLinks.forEach((item, index) => {
    const link = item.querySelector('a');
    link.addEventListener('click', pause);
    item.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      pointedCheckpoint = index;
      render();
    });
    item.addEventListener('pointerleave', () => {
      pointedCheckpoint = -1;
      render();
    });
    link.addEventListener('focus', () => {
      focusedCheckpoint = index;
      render();
    });
    link.addEventListener('blur', () => {
      focusedCheckpoint = -1;
      render();
    });
  });
  motion.addEventListener('change', () => {
    trail.length = 0;
    render();
  });
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) pause();
    }).observe(root);
  }

  bestTime.textContent = best === null ? 'None' : formatTime(best);
  changeState('ready', 'Ready at the starting line.');
  stage.hidden = false;
  root.querySelector('[data-lap-actions]').hidden = false;
  resize();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
  else addEventListener('resize', resize);
}
