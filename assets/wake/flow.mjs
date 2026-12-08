const vertex = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2. - 1., 0., 1.);
}`;

const fluid = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D history;
uniform vec4 lobes[9];
uniform vec2 velocity;
uniform float aspect, time, stepSize;
void main() {
  vec2 p = uv;
  vec2 eddy = vec2(sin(p.y * 21. + time * 1.35 + cos(p.x * 12.)),
                  cos(p.x * 17. - time * 1.65 + sin(p.y * 10.)));
  vec2 upstream = p - (eddy * .0042 + velocity * .020) * stepSize;
  float previous = texture(history, upstream).r * pow(.949, stepSize);
  float field = 0.;
  vec2 axis = normalize(vec2(.0001, .0001) + velocity * vec2(aspect, 1.));
  float force = min(.85, length(velocity) * 5.5);
  for (int i = 0; i < 9; i++) {
    vec4 lobe = lobes[i];
    vec2 delta = (p - lobe.xy) * vec2(aspect, 1.);
    float ripple = sin(p.x * 26. + p.y * 21. + time * 1.67 + float(i)) * .13;
    delta += eddy * lobe.z * .13;
    float stretch = force * exp(-float(i) * .24);
    delta -= axis * dot(axis, delta) * stretch;
    float k = max(0., 1. - dot(delta, delta) / (lobe.z * lobe.z * (1. + ripple)));
    field += k * k * lobe.w;
  }
  float density = max(previous, min(field, 1.));
  color = vec4(density, 0., 0., 1.);
}`;

const composite = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D density, surface, thermal;
uniform vec2 texel, cover;
uniform float time, reveal, inkMode;
void main() {
  vec2 p = uv;
  float d = texture(density, p).r;
  vec2 gradient = vec2(
    texture(density, p + vec2(texel.x, 0.)).r - texture(density, p - vec2(texel.x, 0.)).r,
    texture(density, p + vec2(0., texel.y)).r - texture(density, p - vec2(0., texel.y)).r
  );
  float oscillation = sin(p.x * 93. + sin(p.y * 51. + time * 2.) * 2.) * .013;
  float edge = d + oscillation * smoothstep(.03, .18, d);
  float mask = smoothstep(.24, .305, edge);
  float outside = smoothstep(.198, .232, edge) - smoothstep(.238, .265, edge);
  float inside = smoothstep(.323, .343, edge) - smoothstep(.351, .374, edge);
  vec2 imageUV = (p - .5) * cover + .5;
  vec3 base = texture(surface, imageUV + gradient * .028).rgb;
  vec3 hot = texture(thermal, imageUV + gradient * .079).rgb;
  float luminance = dot(hot, vec3(.26, .62, .12));
  vec3 copper = mix(vec3(.12, .075, .039), vec3(1., .76, .46), luminance);
  hot = mix(hot, copper, inkMode * .78);
  vec3 inks = mix(base, hot, mix(mask, 1., reveal));
  inks += (vec3(.18, .073, .018) * outside + vec3(.21, .071, .035) * inside) * (1. - reveal);
  color = vec4(inks, 1.);
}`;

const desktopPixels = 420_000;
const mobilePixels = 250_000;
const blend = (a, b, rate) => a + (b - a) * rate;

function program(gl, fragment, names) {
  const handle = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    const compiled = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
    if (compiled) gl.attachShader(handle, shader);
    gl.deleteShader(shader);
    if (!compiled) {
      gl.deleteProgram(handle);
      throw new Error('Unable to compile Wake Study shader');
    }
  }
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    gl.deleteProgram(handle);
    throw new Error('Unable to link Wake Study shader');
  }
  const uniforms = Object.fromEntries(names.map(name => [name, gl.getUniformLocation(handle, name)]));
  return { handle, uniforms };
}

function texture(gl) {
  const handle = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, handle);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return handle;
}

function renderTarget(gl, width, height) {
  const image = texture(gl);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(image);
    throw new Error('Unable to allocate the Wake Study feedback buffer');
  }
  return { image, framebuffer };
}

function plateTexture(gl, plate) {
  const image = texture(gl);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plate);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  return image;
}

export async function mountFlow(scene, motionPreference) {
  const canvas = scene.querySelector('canvas');
  const control = scene.querySelector('[data-view-toggle]');
  const background = scene.hasAttribute('data-fluid-background');
  const surface = scene.querySelector(background ? '.opening-camera img' : '.surface-plate');
  const plates = [surface, background ? surface : scene.querySelector('.thermal-plate')];
  const pointerArea = scene.querySelector(background ? '.opening-camera' : '.plate-stack');
  const eventArea = background ? scene : pointerArea;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false,
    powerPreference: 'low-power', preserveDrawingBuffer: false });
  if (!gl) return null;

  await Promise.all(plates.map(image => image.decode()));
  let imageRatio = surface.naturalWidth / surface.naturalHeight;
  const abort = new AbortController();
  const options = { signal: abort.signal, passive: true };
  let feedback, scenePass, photos, vao;
  const targets = [];
  const lobes = new Float32Array(36);
  const positions = Array.from({ length: 9 }, () => ({ x: .66, y: .57 }));
  let width = 1, height = 1;
  let aspect = 1;
  let scale = 1;
  let shown = false;
  let enabled = !motionPreference.matches;
  let previousFrame = 0;
  let motion = 0;
  let lastInput = -Infinity;
  let until = 0;
  let frame = 0;
  let sampleCount = 0;
  let slow = 0;
  let pointer = { x: .66, y: .57, dx: 0, dy: 0 };
  let speedX = 0, speedY = 0;
  let blendView = 0;

  function releaseTargets() {
    for (const target of targets.splice(0)) {
      gl.deleteFramebuffer(target.framebuffer);
      gl.deleteTexture(target.image);
    }
  }

  function release() {
    releaseTargets();
    if (photos) photos.forEach(image => gl.deleteTexture(image));
    if (feedback) gl.deleteProgram(feedback.handle);
    if (scenePass) gl.deleteProgram(scenePass.handle);
    if (vao) gl.deleteVertexArray(vao);
  }

  function request(duration) {
    until = Math.max(until, performance.now() + duration);
    if (!frame && shown && enabled && !document.hidden && !gl.isContextLost()) {
      previousFrame = 0;
      frame = requestAnimationFrame(draw);
    }
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function resize() {
    if (gl.isContextLost() || !feedback) return;
    ({ width, height } = pointerArea.getBoundingClientRect());
    if (!width || !height) return;
    const pixelLimit = width < 650 ? mobilePixels : desktopPixels;
    const density = Math.min(devicePixelRatio, 1.3, Math.sqrt(pixelLimit / (width * height))) * scale;
    const nextWidth = Math.max(2, Math.round(width * density));
    const nextHeight = Math.max(2, Math.round(height * density));
    if (canvas.width === nextWidth && canvas.height === nextHeight && targets.length === 2) return;
    delete scene.dataset.flow;
    canvas.width = nextWidth;
    canvas.height = nextHeight;
    aspect = width / height;
    releaseTargets();
    const w = Math.max(2, Math.ceil(canvas.width * .65));
    const h = Math.max(2, Math.ceil(canvas.height * .65));
    targets.push(renderTarget(gl, w, h));
    targets.push(renderTarget(gl, w, h));
    request(900);
  }

  function setup() {
    feedback = program(gl, fluid, ['history', 'lobes[0]', 'aspect', 'time', 'stepSize', 'velocity']);
    scenePass = program(gl, composite, ['density', 'surface', 'thermal', 'texel', 'cover', 'time', 'reveal', 'inkMode']);
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    photos = plates.map(plate => plateTexture(gl, plate));
    resize();
  }

  function updateLobes(now, dt) {
    const time = now / 1000;
    const active = now - lastInput < 380;
    const idle = { x: .67 + .105 * Math.sin(time * .63), y: .54 + .107 * Math.sin(time * .79 + 1.54) };
    motion = blend(motion, Number(active), 1 - Math.exp(-7 * dt));
    const first = positions[0];
    const oldX = first.x;
    const oldY = first.y;
    const drag = 1 - Math.exp(-dt * 20);
    first.x = blend(first.x, blend(idle.x, pointer.x, motion), drag);
    first.y = blend(first.y, blend(idle.y, pointer.y, motion), drag);
    speedX = blend(speedX, (first.x - oldX) * .9 + pointer.dx * motion * .64, .31);
    speedY = blend(speedY, (first.y - oldY) * .9 + pointer.dy * motion * .64, .31);
    pointer.dx *= .72;
    pointer.dy *= .72;
    const radius = Math.min(.19, .19 / aspect ** .37);
    for (let i = 0; i < positions.length; i++) {
      const current = positions[i];
      if (i > 0) {
        const spring = 1 - Math.exp(-dt * (22 - i * 1.6));
        current.x = blend(current.x, positions[i - 1].x, spring);
        current.y = blend(current.y, positions[i - 1].y, spring);
      }
      const offset = i * 4;
      const phase = time * 2 + i * 1.32;
      const sway = (i === 0 ? .012 : .023 + i * .0024) * (1 - motion * .53);
      lobes[offset] = current.x + Math.cos(phase) * sway / aspect;
      lobes[offset + 1] = current.y + Math.sin(phase * 1.16) * sway;
      lobes[offset + 2] = radius * (1 - .073 * i) * (1. + .12 * Math.cos(phase));
      lobes[offset + 3] = .70 / (1 + i * .28);
    }
  }

  function bindImage(unit, image) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, image);
  }

  function draw(now) {
    frame = 0;
    if (!shown || !enabled || document.hidden || gl.isContextLost() || targets.length < 2) return;
    const elapsed = previousFrame ? now - previousFrame : 16;
    const active = now - lastInput < 480;
    if (!active && elapsed < 29 && now < until) {
      frame = requestAnimationFrame(draw);
      return;
    }
    previousFrame = now;
    const dt = Math.min(elapsed / 1000, .05);
    updateLobes(now, dt);
    blendView = blend(blendView, Number(scene.dataset.view === 'thermal'), 1 - Math.exp(-8 * dt));
    const [past, next] = targets;
    const fieldWidth = Math.ceil(canvas.width * .65);
    const fieldHeight = Math.ceil(canvas.height * .65);
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.framebuffer);
    gl.viewport(0, 0, fieldWidth, fieldHeight);
    gl.useProgram(feedback.handle);
    const f = feedback.uniforms;
    bindImage(0, past.image);
    gl.uniform1i(f.history, 0);
    gl.uniform4fv(f['lobes[0]'], lobes);
    gl.uniform1f(f.aspect, aspect);
    gl.uniform1f(f.time, now / 1000);
    gl.uniform1f(f.stepSize, dt * 60);
    gl.uniform2f(f.velocity, speedX, speedY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(scenePass.handle);
    const u = scenePass.uniforms;
    bindImage(0, next.image);
    bindImage(1, photos[0]);
    bindImage(2, photos[1]);
    gl.uniform1i(u.density, 0);
    gl.uniform1i(u.surface, 1);
    gl.uniform1i(u.thermal, 2);
    gl.uniform2f(u.cover, Math.min(1, aspect / imageRatio), Math.min(1, imageRatio / aspect));
    gl.uniform2f(u.texel, 1 / fieldWidth, 1 / fieldHeight);
    gl.uniform1f(u.time, now / 1000);
    gl.uniform1f(u.reveal, blendView);
    gl.uniform1f(u.inkMode, Number(background));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    targets.reverse();
    if (scene.dataset.flow !== 'ready') scene.dataset.flow = 'ready';

    if (active) {
      slow += Number(elapsed > 24);
      if (++sampleCount >= 28) {
        if (slow >= 15 && scale > .56) {
          scale *= .78;
          resize();
        }
        slow = 0;
        sampleCount = 0;
      }
    }
    if (!frame && now < until) frame = requestAnimationFrame(draw);
  }

  function handlePointer(event) {
    if (!enabled || (event.pointerType === 'touch' && event.type !== 'pointerdown' && !event.buttons)) return;
    const rect = pointerArea.getBoundingClientRect();
    const x = (event.clientX - rect.left) / width;
    const y = 1 - (event.clientY - rect.top) / height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const now = performance.now();
    const close = now - lastInput < 170;
    pointer = { x, y, dx: close ? x - pointer.x : 0, dy: close ? y - pointer.y : 0 };
    if (!close) {
      positions[0].x = blend(positions[0].x, x, .58);
      positions[0].y = blend(positions[0].y, y, .58);
    }
    lastInput = now;
    request(1850);
  }

  try {
    setup();
  } catch (error) {
    release();
    throw error;
  }
  const visibility = new IntersectionObserver(([entry]) => {
    shown = entry.isIntersecting;
    if (shown) request(2300);
    else stop();
  }, { threshold: .06 });
  visibility.observe(pointerArea);
  const dimensions = new ResizeObserver(resize);
  dimensions.observe(pointerArea);
  if (background) surface.addEventListener('load', () => {
    if (gl.isContextLost()) return;
    imageRatio = surface.naturalWidth / surface.naturalHeight;
    photos?.forEach(photo => gl.deleteTexture(photo));
    photos = plates.map(plate => plateTexture(gl, plate));
    request(1000);
  }, options);

  eventArea.addEventListener('pointermove', handlePointer, options);
  eventArea.addEventListener('pointerdown', handlePointer, options);
  control?.addEventListener('click', () => request(1100), options);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else request(1000);
  }, options);
  motionPreference.addEventListener('change', () => {
    enabled = !motionPreference.matches;
    if (enabled) request(1600);
    else {
      stop();
      delete scene.dataset.flow;
    }
  }, options);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    stop();
    delete scene.dataset.flow;
  }, { signal: abort.signal });
  canvas.addEventListener('webglcontextrestored', () => {
    targets.length = 0;
    try {
      setup();
      request(1500);
    } catch {
      release();
    }
  }, options);
  return () => {
    stop();
    visibility.disconnect();
    dimensions.disconnect();
    abort.abort();
    delete scene.dataset.flow;
    release();
  };
}
