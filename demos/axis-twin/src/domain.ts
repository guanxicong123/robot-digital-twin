export type Axis = "x" | "y" | "z";
export interface JointMapping {
  ros: string;
  node: string;
  axis: Axis;
  sign: number;
  offset: number;
  min: number;
  max: number;
}
export interface JointState {
  name: string[];
  position: number[];
  velocity?: number[];
  header?: { stamp?: { sec: number; nanosec: number } };
}
export interface Frame {
  t: number;
  positions: number[];
}
export interface Motion {
  name: string;
  joint_names: string[];
  points: Frame[];
  duration: number;
}
export const RAD = Math.PI / 180;
export const HOME = [0, -35, 65, 0, 25, 0].map((v) => v * RAD);
export const JOINTS: JointMapping[] = ["y", "z", "z", "x", "z", "x"].map(
  (axis, i) => ({
    ros: `joint_${i + 1}`,
    node: `joint_${i + 1}`,
    axis: axis as Axis,
    sign: 1,
    offset: 0,
    min: [-180, -135, -150, -180, -120, -360][i] * RAD,
    max: [180, 135, 150, 180, 120, 360][i] * RAD,
  }),
);
export const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function parseMapping(input: unknown): JointMapping[] {
  if (!Array.isArray(input) || input.length !== 6)
    throw new Error("映射必须恰好包含 6 个关节");
  const rows = input.map((row, i) => {
    if (
      !row ||
      typeof row.ros !== "string" ||
      !row.ros ||
      typeof row.node !== "string" ||
      !row.node ||
      !["x", "y", "z"].includes(row.axis) ||
      ![1, -1].includes(row.sign) ||
      !finite(row.offset) ||
      !finite(row.min) ||
      !finite(row.max) ||
      row.min >= row.max
    )
      throw new Error(`关节 ${i + 1} 的映射格式不正确`);
    return {
      ros: row.ros,
      node: row.node,
      axis: row.axis,
      sign: row.sign,
      offset: row.offset,
      min: row.min,
      max: row.max,
    } as JointMapping;
  });
  if (
    new Set(rows.map((r) => r.ros)).size !== 6 ||
    new Set(rows.map((r) => r.node)).size !== 6
  )
    throw new Error("ROS 关节名和模型节点名都不能重复");
  return rows;
}

export function mapState(state: JointState, mapping: JointMapping[]): number[] {
  if (
    !Array.isArray(state.name) ||
    !Array.isArray(state.position) ||
    state.name.length !== state.position.length ||
    new Set(state.name).size !== state.name.length
  )
    throw new Error("JointState 的 name/position 长度或名称不合法");
  return mapping.map((joint) => {
    const index = state.name.indexOf(joint.ros);
    if (index < 0 || !finite(state.position[index]))
      throw new Error(`JointState 缺少有效关节 ${joint.ros}`);
    return state.position[index];
  });
}

export function parseMotion(input: unknown, mapping = JOINTS): Motion {
  if (!input || typeof input !== "object")
    throw new Error("动作必须是 JSON 对象");
  const data = input as Record<string, any>;
  const names = data.joint_names;
  if (
    !Array.isArray(names) ||
    names.length !== 6 ||
    new Set(names).size !== 6 ||
    !mapping.every((j) => names.includes(j.ros))
  )
    throw new Error("joint_names 必须包含且仅包含映射中的六个 ROS 关节");
  if (data.unit && !["rad", "deg"].includes(data.unit))
    throw new Error("unit 只支持 rad 或 deg");
  if (
    !Array.isArray(data.points) ||
    data.points.length < 2 ||
    data.points.length > 10000
  )
    throw new Error("动作需要 2～10000 个关键帧");
  const factor = data.unit === "deg" ? RAD : 1;
  const points: Frame[] = data.points.map((point: any, index: number) => {
    const d = point.time_from_start;
    if (
      d &&
      (!Number.isInteger(d.sec) ||
        !Number.isInteger(d.nanosec) ||
        d.nanosec < 0 ||
        d.nanosec >= 1e9)
    )
      throw new Error(`帧 ${index + 1} 的 ROS Duration 无效`);
    const t = point.t ?? (d ? d.sec + d.nanosec / 1e9 : undefined);
    if (!finite(t) || t < 0 || t > 120)
      throw new Error(`帧 ${index + 1} 的时间必须在 0～120 秒之间`);
    if (
      !Array.isArray(point.positions) ||
      point.positions.length !== 6 ||
      !point.positions.every(finite)
    )
      throw new Error(`帧 ${index + 1} 必须包含 6 个有限角度`);
    const positions = mapping.map(
      (j) => point.positions[names.indexOf(j.ros)] * factor,
    );
    positions.forEach((value, i) => {
      if (value < mapping[i].min - 1e-8 || value > mapping[i].max + 1e-8)
        throw new Error(`帧 ${index + 1} 的 ${mapping[i].ros} 超出关节限位`);
    });
    return { t, positions };
  });
  if (points[0].t !== 0) throw new Error("第一个关键帧必须从 t=0 开始");
  if (points.some((p, i) => i > 0 && p.t <= points[i - 1].t))
    throw new Error("关键帧时间必须严格递增");
  return {
    name: typeof data.name === "string" ? data.name.slice(0, 80) : "导入动作",
    joint_names: mapping.map((j) => j.ros),
    points,
    duration: points.at(-1)!.t,
  };
}

export function sampleMotion(motion: Motion, seconds: number): number[] {
  if (seconds <= 0) return [...motion.points[0].positions];
  if (seconds >= motion.duration) return [...motion.points.at(-1)!.positions];
  let lo = 0,
    hi = motion.points.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (motion.points[m].t <= seconds) lo = m;
    else hi = m;
  }
  const a = motion.points[lo],
    b = motion.points[hi];
  const u = (seconds - a.t) / (b.t - a.t),
    ease = u * u * (3 - 2 * u);
  return a.positions.map((v, i) => v + (b.positions[i] - v) * ease);
}

export function toTrajectory(motion: Motion, speed = 1) {
  if (!finite(speed) || speed < 0.25 || speed > 2)
    throw new Error("速度倍率必须在 0.25～2 之间");
  return {
    joint_names: motion.joint_names,
    points: motion.points.map((p) => {
      const nanos = Math.round((p.t / speed) * 1e9);
      return {
        positions: p.positions,
        time_from_start: { sec: Math.floor(nanos / 1e9), nanosec: nanos % 1e9 },
      };
    }),
  };
}

export const PICK_PLACE = parseMotion({
  name: "拾取与放置",
  unit: "deg",
  joint_names: JOINTS.map((j) => j.ros),
  points: [
    { t: 0, positions: [0, -35, 65, 0, 25, 0] },
    { t: 2, positions: [-40, -65, 95, 0, 30, -20] },
    { t: 4, positions: [-40, -45, 60, 35, 45, -20] },
    { t: 6, positions: [40, -35, 60, -35, 40, 30] },
    { t: 8, positions: [40, -65, 95, 0, 30, 30] },
    { t: 10, positions: [0, -35, 65, 0, 25, 0] },
  ],
});
export const INSPECT = parseMotion({
  name: "工位巡检",
  unit: "deg",
  joint_names: JOINTS.map((j) => j.ros),
  points: [
    { t: 0, positions: [0, -35, 65, 0, 25, 0] },
    { t: 2, positions: [65, -20, 40, 30, -35, 80] },
    { t: 4, positions: [-65, -20, 40, -30, -35, -80] },
    { t: 6, positions: [0, -35, 65, 0, 25, 0] },
  ],
});
