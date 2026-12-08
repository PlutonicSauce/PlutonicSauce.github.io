// An original closed course, measured in the artwork's coordinate system.
export const courseSize = { width: 820, height: 380 };
export const laneLimit = 24;
const points = [
  [410, 306], [550, 304], [678, 312], [748, 280], [738, 211],
  [659, 170], [589, 113], [519, 72], [434, 87], [380, 132],
  [345, 195], [278, 222], [220, 205], [181, 140], [133, 111],
  [83, 149], [79, 220], [140, 285], [255, 309]
];

function spline(a, b, c, d, t) {
  return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

export const course = [];
let distance = 0;
for (let index = 0; index < points.length; index++) {
  const [a, b, c, d] = [-1, 0, 1, 2].map(offset => points[(index + offset + points.length) % points.length]);
  for (let segment = 0; segment < 18; segment++) {
    const t = segment / 18;
    const x = spline(a[0], b[0], c[0], d[0], t);
    const y = spline(a[1], b[1], c[1], d[1], t);
    const previous = course.at(-1);
    if (previous) distance += Math.hypot(x - previous.x, y - previous.y);
    course.push({ x, y, distance });
  }
}
const last = course.at(-1);
export const lapLength = last.distance + Math.hypot(last.x - course[0].x, last.y - course[0].y);
course.push({ ...course[0], distance: lapLength });

export const gates = [
  { lapFraction: .23, marker: '1' },
  { lapFraction: .46, marker: '2' },
  { lapFraction: .72, marker: '3' }
];

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function positionAt(progress) {
  const target = ((progress % lapLength) + lapLength) % lapLength;
  let low = 0;
  let high = course.length - 1;
  while (high - low > 1) {
    const middle = (high + low) >> 1;
    if (course[middle].distance > target) high = middle;
    else low = middle;
  }
  const start = course[low];
  const end = course[high];
  const proportion = (target - start.distance) / (end.distance - start.distance);
  return {
    x: start.x + (end.x - start.x) * proportion,
    y: start.y + (end.y - start.y) * proportion
  };
}

export function poseAt(progress) {
  const position = positionAt(progress);
  const before = positionAt(progress - 3);
  const after = positionAt(progress + 3);
  return { ...position, heading: Math.atan2(after.y - before.y, after.x - before.x) };
}

export function freshLap() {
  return { progress: 0, speed: 0, offset: 0, drift: 0, seconds: 0, checkpoint: 0 };
}

export function drive(lap, inputs, dt) {
  if (lap.progress >= lapLength) return;
  const before = poseAt(lap.progress - 7).heading;
  const after = poseAt(lap.progress + 7).heading;
  const turn = Math.atan2(Math.sin(after - before), Math.cos(after - before)) / 14;
  // The car stays on the course. Running over the kerb costs grip and speed.
  const shoulder = Math.max(0, Math.abs(lap.offset) - 17);
  const acceleration = inputs.brake ? -128 : inputs.throttle ? 86 : -25;
  lap.speed = clamp(lap.speed + (acceleration - lap.speed * (.41 + shoulder * .14)) * dt, 0, 143);

  const steering = Number(Boolean(inputs.right)) - Number(Boolean(inputs.left));
  const canSteer = Math.min(1, lap.speed / 44);
  const targetDrift = (steering * 66 - turn * lap.speed ** 2 * .21) * canSteer;
  lap.drift += (targetDrift - lap.drift) * (1 - Math.exp(-9 * dt));
  lap.offset = clamp(lap.offset + lap.drift * dt, -laneLimit, laneLimit);

  const step = lap.speed * dt;
  lap.seconds += step && lap.progress + step > lapLength ? dt * (lapLength - lap.progress) / step : dt;
  lap.progress = Math.min(lap.progress + step, lapLength);
  while (gates[lap.checkpoint] && lap.progress >= gates[lap.checkpoint].lapFraction * lapLength) lap.checkpoint++;
}
