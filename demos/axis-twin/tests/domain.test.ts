import { test } from "node:test";
import assert from "node:assert/strict";
import {
  JOINTS,
  PICK_PLACE,
  RAD,
  mapState,
  parseMapping,
  parseMotion,
  sampleMotion,
  toTrajectory,
} from "../src/domain.ts";
const base = () => ({
  name: "test",
  unit: "deg",
  joint_names: JOINTS.map((j) => j.ros),
  points: [
    { t: 0, positions: [0, 0, 0, 0, 0, 0] },
    { t: 1, positions: [10, 20, 30, 40, 50, 60] },
  ],
});
test("joint state names determine mapping, independent of message order", () => {
  const names = JOINTS.map((j) => j.ros).reverse();
  assert.deepEqual(
    mapState({ name: names, position: [6, 5, 4, 3, 2, 1] }, JOINTS),
    [1, 2, 3, 4, 5, 6],
  );
});
test("missing / duplicate / nonfinite joint states cannot drive model", () => {
  assert.throws(() => mapState({ name: ["joint_1"], position: [0] }, JOINTS));
  assert.throws(() =>
    mapState(
      { name: JOINTS.map((j) => j.ros), position: [NaN, 0, 0, 0, 0, 0] },
      JOINTS,
    ),
  );
});
test("motion degrees convert to canonical radians and are reordered by names", () => {
  const m = base();
  m.joint_names.reverse();
  m.points[1].positions.reverse();
  assert.deepEqual(
    parseMotion(m).points[1].positions,
    [10, 20, 30, 40, 50, 60].map((v) => v * RAD),
  );
});
test("out of range, missing joints, and non-increasing timestamps rejected", () => {
  const m = base();
  m.points[1].positions[1] = 150;
  assert.throws(() => parseMotion(m), /限位/);
  m.points[1].positions[1] = 20;
  m.points[1].t = 0;
  assert.throws(() => parseMotion(m), /递增/);
  assert.throws(() => parseMotion({ ...m, joint_names: ["joint_1"] }));
});
test("ROS Duration parsed and nanoseconds constrained", () => {
  const m = base();
  const points = m.points.map((p) => ({
    positions: p.positions,
    time_from_start: { sec: p.t, nanosec: 0 },
  }));
  assert.equal(parseMotion({ ...m, points }).duration, 1);
  points[1].time_from_start.nanosec = 1e9;
  assert.throws(() => parseMotion({ ...m, points }), /Duration/);
});
test("smoothstep interpolation preserves endpoints and midpoint", () => {
  const m = parseMotion(base());
  assert.deepEqual(sampleMotion(m, -1), m.points[0].positions);
  assert.deepEqual(sampleMotion(m, 2), m.points[1].positions);
  assert.equal(sampleMotion(m, 0.5)[0], 5 * RAD);
});
test("trajectory speed changes duration without changing positions", () => {
  const t = toTrajectory(PICK_PLACE, 2);
  assert.equal(t.points.at(-1)!.time_from_start.sec, 5);
  assert.deepEqual(t.points[1].positions, PICK_PLACE.points[1].positions);
  assert.throws(() => toTrajectory(PICK_PLACE, 0));
});
test("mapping rejects duplicate model nodes and invalid rotation axes", () => {
  assert.throws(() =>
    parseMapping(JOINTS.map((j) => ({ ...j, node: "same" }))),
  );
  assert.throws(() => parseMapping(JOINTS.map((j) => ({ ...j, axis: "w" }))));
  assert.equal(parseMapping(JOINTS).length, 6);
});
