import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import WebSocket from "ws";
import mqtt from "mqtt";
import { HOME, JOINTS, parseMotion, toTrajectory } from "../src/domain.ts";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ros = new WebSocket("ws://127.0.0.1:9090");
ros.on("error", (error) =>
  console.error("ROS connection error; run npm start first:", error.message),
);
let last: number[] = [],
  count = 0,
  mode = "",
  mqttCount = 0,
  lastMqtt: number[] = [];
const rosSend = (packet: unknown) => ros.send(JSON.stringify(packet));
const wait = async (predicate: () => boolean, label: string, ms = 10000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(30);
  }
  throw new Error("Timeout: " + label);
};
ros.on("message", (raw) => {
  const p = JSON.parse(raw.toString());
  if (p.topic === "/twin/joint_states") {
    last = p.msg.position;
    count++;
  }
  if (p.topic === "/twin/status") mode = JSON.parse(p.msg.data).mode;
});
const client = mqtt.connect("ws://127.0.0.1:9001/mqtt", {
  clientId: "axis-integration-" + Date.now(),
  reconnectPeriod: 0,
  connectTimeout: 5000,
});
client.on("error", (error) => console.error("MQTT connection:", error.message));
client.on("message", (topic, raw) => {
  const p = JSON.parse(raw.toString());
  if (topic.endsWith("/joint_states")) {
    lastMqtt = p.position;
    mqttCount++;
  }
});
const close = (target: number[]) =>
  last.length === 6 && last.every((v, i) => Math.abs(v - target[i]) < 0.025);
function action(end: number[], duration = 1) {
  return parseMotion({
    name: "integration",
    joint_names: JOINTS.map((j) => j.ros),
    points: [
      { t: 0, positions: last },
      { t: duration, positions: end },
    ],
  });
}
const checks: Record<string, unknown> = {};
try {
  await wait(() => ros.readyState === WebSocket.OPEN, "rosbridge open");
  rosSend({
    op: "subscribe",
    topic: "/twin/joint_states",
    type: "sensor_msgs/msg/JointState",
  });
  rosSend({
    op: "subscribe",
    topic: "/twin/status",
    type: "std_msgs/msg/String",
  });
  rosSend({
    op: "advertise",
    topic: "/twin/command",
    type: "trajectory_msgs/msg/JointTrajectory",
  });
  rosSend({ op: "advertise", topic: "/twin/stop", type: "std_msgs/msg/Bool" });
  await wait(() => count > 5, "ROS telemetry");
  checks.rosTelemetry = true;
  const pose1 = [0.4, -0.4, 0.8, 0.2, 0.3, -0.2];
  rosSend({
    op: "publish",
    topic: "/twin/command",
    msg: toTrajectory(action(pose1)),
  });
  await wait(() => close(pose1), "WebSocket command reached endpoint");
  checks.websocketCommandFeedback = true;
  await wait(() => client.connected, "MQTT connection");
  await new Promise<void>((resolve, reject) =>
    client.subscribe("axis/arm01/joint_states", (err) =>
      err ? reject(err) : resolve(),
    ),
  );
  await wait(() => mqttCount > 3, "MQTT mirrored telemetry");
  checks.mqttTelemetry = true;
  const pose2 = [-0.35, -0.65, 1.1, -0.2, 0.4, 0.3];
  client.publish(
    "axis/arm01/command",
    JSON.stringify({
      id: `integration-${Date.now()}`,
      trajectory: toTrajectory(action(pose2)),
    }),
    { qos: 1 },
  );
  await wait(() => close(pose2), "MQTT command reached ROS endpoint");
  await wait(
    () =>
      lastMqtt.length === 6 &&
      lastMqtt.every((v, i) => Math.abs(v - pose2[i]) < 0.03),
    "MQTT feedback endpoint",
  );
  checks.mqttCommandFeedback = true;
  rosSend({
    op: "publish",
    topic: "/twin/command",
    msg: toTrajectory(action(pose1, 3)),
  });
  await wait(() => mode === "executing", "execution started");
  await delay(400);
  client.publish("axis/arm01/stop", '{"stop":true}', { qos: 1 });
  await wait(() => mode === "stopped", "MQTT stop");
  await delay(100);
  const held = [...last];
  await delay(600);
  assert(last.every((v, i) => Math.abs(v - held[i]) < 0.005));
  checks.stopHoldsPose = true;
  const invalid = toTrajectory(action(pose2));
  invalid.points[1].positions[0] = 100;
  rosSend({ op: "publish", topic: "/twin/command", msg: invalid });
  await delay(500);
  assert(last.every((v, i) => Math.abs(v - held[i]) < 0.005));
  checks.backendRejectsJointLimit = true;
  rosSend({
    op: "publish",
    topic: "/twin/command",
    msg: toTrajectory(action(HOME)),
  });
  await wait(() => close(HOME), "home restored");
  const report = {
    result: "PASS",
    ...checks,
    rosMessages: count,
    mqttMessages: mqttCount,
    at: new Date().toISOString(),
  };
  await mkdir("output", { recursive: true });
  await writeFile("output/integration.json", JSON.stringify(report, null, 2));
  console.log(report);
} finally {
  ros.close();
  client.end(true);
}
