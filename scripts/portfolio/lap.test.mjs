import assert from 'node:assert/strict';
import test from 'node:test';
import { course, drive, freshLap, gates, laneLimit, lapLength, poseAt } from '../../assets/lap/course.mjs';

const step = 1 / 60;

test('the start and finish meet with a continuous heading', () => {
  assert.deepEqual(course[0], { ...course.at(-1), distance: 0 });
  assert.deepEqual(poseAt(lapLength), poseAt(0));
  assert.ok(Math.abs(poseAt(-1).heading - poseAt(1).heading) < .04);
});

test('the three checkpoints register in order and the clock stops on the finish line', () => {
  const lap = freshLap();
  const crossings = [];
  for (let frame = 0; frame < 3600 && lap.progress < lapLength; frame++) {
    const previous = lap.checkpoint;
    drive(lap, { throttle: true }, step);
    if (lap.checkpoint !== previous) crossings.push(lap.checkpoint);
    assert.ok(Math.abs(lap.offset) <= laneLimit);
  }
  assert.deepEqual(crossings, gates.map((_, index) => index + 1));
  assert.equal(lap.progress, lapLength);
  assert.ok(lap.seconds > 10 && lap.seconds < 40);
  const finished = { ...lap };
  drive(lap, { throttle: true }, step);
  assert.deepEqual(lap, finished);
});

test('braking slows the car and keeping off the kerb improves lap time', () => {
  const lap = freshLap();
  for (let frame = 0; frame < 90; frame++) drive(lap, { throttle: true }, step);
  const speed = lap.speed;
  for (let frame = 0; frame < 30; frame++) drive(lap, { throttle: true, brake: true }, step);
  assert.ok(lap.speed < speed);

  const timedLap = keepCenter => {
    const state = freshLap();
    for (let frame = 0; frame < 3600 && state.progress < lapLength; frame++) {
      drive(state, {
        throttle: true, left: keepCenter && state.offset > 7, right: keepCenter && state.offset < -7
      }, step);
    }
    assert.equal(state.progress, lapLength);
    return state.seconds;
  };
  assert.ok(timedLap(true) < timedLap(false));
});
