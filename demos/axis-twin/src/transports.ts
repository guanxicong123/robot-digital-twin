import mqtt, { type MqttClient } from "mqtt";
import type { JointState, Motion } from "./domain";
import { toTrajectory } from "./domain";
export type LinkState = "connecting" | "connected" | "disconnected";
export interface Execution {
  mode: string;
  progress: number;
  message?: string;
}

export class RosLink {
  socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private closed = false;
  private sequence = 0;
  onState: (s: LinkState) => void = () => {};
  onJoints: (j: JointState) => void = () => {};
  onExecution: (s: Execution) => void = () => {};
  onError: (s: string) => void = () => {};
  constructor(public url = "ws://127.0.0.1:9090") {}
  connect() {
    this.closed = false;
    this.onState("connecting");
    try {
      this.socket = new WebSocket(this.url);
    } catch (e) {
      this.onError(String(e));
      this.onState("disconnected");
      return;
    }
    const socket = this.socket;
    socket.onopen = () => {
      this.onState("connected");
      this.send({
        op: "subscribe",
        id: "joints",
        topic: "/twin/joint_states",
        type: "sensor_msgs/msg/JointState",
        throttle_rate: 33,
        queue_length: 1,
      });
      this.send({
        op: "subscribe",
        id: "execution",
        topic: "/twin/status",
        type: "std_msgs/msg/String",
        throttle_rate: 100,
      });
      this.send({
        op: "advertise",
        topic: "/twin/command",
        type: "trajectory_msgs/msg/JointTrajectory",
      });
      this.send({
        op: "advertise",
        topic: "/twin/stop",
        type: "std_msgs/msg/Bool",
      });
    };
    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data));
        if (data.op === "publish" && data.topic === "/twin/joint_states")
          this.onJoints(data.msg);
        if (data.op === "publish" && data.topic === "/twin/status")
          this.onExecution(JSON.parse(data.msg.data));
        if (data.op === "status" && data.level === "error")
          this.onError(data.msg);
      } catch (e) {
        this.onError(`消息解析失败：${String(e)}`);
      }
    };
    socket.onerror = () => this.onError("rosbridge 连接异常，请检查 ROS 服务");
    socket.onclose = () => {
      this.onState("disconnected");
      if (!this.closed) this.retry = setTimeout(() => this.connect(), 2500);
    };
  }
  send(packet: unknown) {
    if (this.socket?.readyState !== WebSocket.OPEN)
      throw new Error("rosbridge 尚未连接");
    const json = JSON.stringify(packet);
    if (new TextEncoder().encode(json).byteLength > 900000)
      throw new Error("指令超过 900 KB，请减少轨迹采样点");
    this.socket.send(json);
  }
  execute(motion: Motion, speed: number) {
    this.send({
      op: "publish",
      id: `command-${++this.sequence}`,
      topic: "/twin/command",
      msg: toTrajectory(motion, speed),
    });
  }
  stop() {
    this.send({ op: "publish", topic: "/twin/stop", msg: { data: true } });
  }
  disconnect() {
    this.closed = true;
    clearTimeout(this.retry);
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close();
    }
    this.onState("disconnected");
  }
}

export class MqttLink {
  client?: MqttClient;
  onState: (s: LinkState) => void = () => {};
  onJoints: (s: JointState) => void = () => {};
  onExecution: (s: Execution) => void = () => {};
  onError: (s: string) => void = () => {};
  constructor(public url = "ws://127.0.0.1:9001/mqtt") {}
  connect() {
    this.onState("connecting");
    this.client = mqtt.connect(this.url, {
      clientId: `axis-ui-${crypto.randomUUID().slice(0, 8)}`,
      reconnectPeriod: 2500,
      connectTimeout: 5000,
      clean: true,
    });
    this.client.on("connect", () => {
      this.onState("connected");
      this.client!.subscribe([
        "axis/arm01/joint_states",
        "axis/arm01/status",
        "axis/arm01/ack",
      ]);
    });
    this.client.on("close", () => this.onState("disconnected"));
    this.client.on("error", (e) => this.onError(e.message));
    this.client.on("message", (topic, payload) => {
      try {
        const data = JSON.parse(payload.toString());
        if (topic.endsWith("/joint_states")) this.onJoints(data);
        if (topic.endsWith("/status")) this.onExecution(data);
        if (topic.endsWith("/ack") && !data.ok) this.onError(data.error);
      } catch (e) {
        this.onError(String(e));
      }
    });
  }
  execute(motion: Motion, speed: number) {
    if (!this.client?.connected) throw new Error("MQTT 尚未连接");
    const json = JSON.stringify({
      id: crypto.randomUUID(),
      trajectory: toTrajectory(motion, speed),
    });
    if (new TextEncoder().encode(json).byteLength > 900000)
      throw new Error("指令超过 900 KB，请减少轨迹采样点");
    this.client.publish("axis/arm01/command", json, { qos: 1, retain: false });
  }
  stop() {
    if (!this.client?.connected) throw new Error("MQTT 尚未连接");
    this.client.publish("axis/arm01/stop", '{"stop":true}', {
      qos: 1,
      retain: false,
    });
  }
  disconnect() {
    this.client?.end(true);
    this.onState("disconnected");
  }
}
