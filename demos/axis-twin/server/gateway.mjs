import { Aedes } from "aedes";
import { createServer as tcpServer } from "node:net";
import { createServer } from "node:http";
import { WebSocket, WebSocketServer, createWebSocketStream } from "ws";

const host = "127.0.0.1";
const broker = await Aedes.createBroker();
const tcp = tcpServer(broker.handle);
const http = createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      service: "axis-mqtt-gateway",
      ros: ros?.readyState === WebSocket.OPEN,
      forwarded,
      telemetry,
      errors,
    }),
  );
});
const ws = new WebSocketServer({
  server: http,
  path: "/mqtt",
  maxPayload: 1024 * 1024,
});
ws.on("connection", (socket, request) =>
  broker.handle(createWebSocketStream(socket), request),
);
let ros,
  closed = false,
  forwarded = 0,
  telemetry = 0,
  errors = 0,
  retry;
const seen = new Map();
const publish = (topic, payload) =>
  broker.publish(
    {
      topic,
      payload: Buffer.from(JSON.stringify(payload)),
      qos: 0,
      retain: false,
    },
    () => {},
  );
const ack = (id, ok, error) =>
  publish("axis/arm01/ack", { id, ok, error, at: Date.now() });
function connectRos() {
  ros = new WebSocket(process.env.ROSBRIDGE_URL || "ws://127.0.0.1:9090");
  ros.on("open", () => {
    for (const [topic, type] of [
      ["/twin/joint_states", "sensor_msgs/msg/JointState"],
      ["/twin/status", "std_msgs/msg/String"],
    ])
      ros.send(
        JSON.stringify({
          op: "subscribe",
          topic,
          type,
          throttle_rate: 50,
          queue_length: 1,
        }),
      );
    ros.send(
      JSON.stringify({
        op: "advertise",
        topic: "/twin/command",
        type: "trajectory_msgs/msg/JointTrajectory",
      }),
    );
    ros.send(
      JSON.stringify({
        op: "advertise",
        topic: "/twin/stop",
        type: "std_msgs/msg/Bool",
      }),
    );
    console.log("Gateway connected to rosbridge");
  });
  ros.on("message", (raw) => {
    try {
      const p = JSON.parse(raw.toString());
      if (p.op === "publish" && p.topic === "/twin/joint_states") {
        telemetry++;
        publish("axis/arm01/joint_states", p.msg);
      }
      if (p.op === "publish" && p.topic === "/twin/status")
        publish("axis/arm01/status", JSON.parse(p.msg.data));
    } catch {
      errors++;
    }
  });
  ros.on("error", () => {
    errors++;
  });
  ros.on("close", () => {
    if (!closed) retry = setTimeout(connectRos, 2000);
  });
}
function validTrajectory(t) {
  const names = Array.from({ length: 6 }, (_, i) => `joint_${i + 1}`),
    limits = [180, 135, 150, 180, 120, 360].map((v) => (v * Math.PI) / 180);
  if (
    !t ||
    !Array.isArray(t.joint_names) ||
    t.joint_names.length !== 6 ||
    new Set(t.joint_names).size !== 6 ||
    !names.every((n) => t.joint_names.includes(n)) ||
    !Array.isArray(t.points) ||
    t.points.length < 2 ||
    t.points.length > 10000
  )
    throw new Error("Invalid trajectory structure");
  let previous = -1;
  for (const p of t.points) {
    const d = p.time_from_start;
    if (
      !d ||
      !Number.isInteger(d.sec) ||
      !Number.isInteger(d.nanosec) ||
      d.nanosec < 0 ||
      d.nanosec >= 1e9
    )
      throw new Error("Invalid time");
    const time = d.sec + d.nanosec / 1e9;
    if (time <= previous || time < 0 || time > 480)
      throw new Error("Invalid time order");
    if (previous === -1 && time !== 0)
      throw new Error("First time must be zero");
    previous = time;
    if (
      !Array.isArray(p.positions) ||
      p.positions.length !== 6 ||
      p.positions.some(
        (v, i) =>
          !Number.isFinite(v) ||
          Math.abs(v) > limits[names.indexOf(t.joint_names[i])] + 1e-8,
      )
    )
      throw new Error("Joint limit exceeded");
  }
}
broker.on("publish", (packet, client) => {
  if (
    !client ||
    !["axis/arm01/command", "axis/arm01/stop"].includes(packet.topic)
  )
    return;
  let id;
  try {
    if (packet.retain)
      throw new Error("Retained control commands are not accepted");
    const data = JSON.parse(packet.payload.toString());
    id = data.id;
    if (
      typeof id === "string" &&
      seen.has(id) &&
      Date.now() - seen.get(id) < 120000
    ) {
      ack(id, true);
      return;
    }
    if (ros?.readyState !== WebSocket.OPEN)
      throw new Error("ROS bridge disconnected");
    if (packet.topic.endsWith("/command")) {
      validTrajectory(data.trajectory);
      ros.send(
        JSON.stringify({
          op: "publish",
          topic: "/twin/command",
          msg: data.trajectory,
        }),
      );
    } else {
      if (data.stop !== true) throw new Error("Invalid stop message");
      ros.send(
        JSON.stringify({
          op: "publish",
          topic: "/twin/stop",
          msg: { data: true },
        }),
      );
    }
    if (typeof id === "string") {
      seen.set(id, Date.now());
      if (seen.size > 256) seen.delete(seen.keys().next().value);
    }
    forwarded++;
    ack(id, true);
  } catch (e) {
    errors++;
    ack(id, false, e.message);
  }
});
tcp.listen(1883, host, () => console.log("MQTT TCP on 127.0.0.1:1883"));
http.listen(9001, host, () =>
  console.log("MQTT WebSocket on ws://127.0.0.1:9001/mqtt"),
);
connectRos();
function shutdown() {
  closed = true;
  clearTimeout(retry);
  ros?.close();
  for (const client of ws.clients) client.terminate();
  ws.close();
  tcp.close();
  http.close();
  broker.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
