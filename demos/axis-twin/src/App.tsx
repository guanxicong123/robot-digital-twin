import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  Check,
  ChevronRight,
  CircleHelp,
  CircleStop,
  Crosshair,
  FileJson,
  Gauge,
  Grid2X2,
  Layers,
  Link2,
  Move3D,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Square,
  Unplug,
  Waypoints,
  Wifi,
  X,
} from "lucide-react";
import {
  HOME,
  INSPECT,
  JOINTS,
  PICK_PLACE,
  RAD,
  mapState,
  parseMapping,
  parseMotion,
  sampleMotion,
  type JointMapping,
  type Motion,
} from "./domain";
import {
  MqttLink,
  RosLink,
  type Execution,
  type LinkState,
} from "./transports";
import { RobotScene, type SceneStats } from "./RobotScene";

type Mode = "live" | "replay" | "preview";
type Source = "rosbridge" | "mqtt";
type Panel = "joints" | "mapping" | "links" | "model";
type EventRow = { time: string; text: string; error?: boolean };
const COLORS = [
  "#8fd9c5",
  "#91afee",
  "#e6b075",
  "#c8a1df",
  "#e08d99",
  "#91c5da",
];
const save = (name: string, data: unknown) => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
export default function App() {
  const viewport = useRef<HTMLDivElement>(null),
    scene = useRef<RobotScene | null>(null);
  const ros = useRef<RosLink | null>(null),
    mqtt = useRef<MqttLink | null>(null);
  const [rosState, setRosState] = useState<LinkState>("connecting"),
    [mqttState, setMqttState] = useState<LinkState>("connecting");
  const [source, setSource] = useState<Source>("rosbridge"),
    sourceRef = useRef<Source>("rosbridge");
  const [live, setLive] = useState([...HOME]),
    [draft, setDraft] = useState([...HOME]);
  const [mapping, setMapping] = useState<JointMapping[]>(JOINTS),
    mappingRef = useRef(JOINTS);
  const [mappingText, setMappingText] = useState(
    JSON.stringify(JOINTS, null, 2),
  );
  const [mode, setMode] = useState<Mode>("live"),
    [panel, setPanel] = useState<Panel>("joints");
  const [selected, setSelected] = useState(0),
    [motion, setMotion] = useState<Motion>(PICK_PLACE);
  const [playhead, setPlayhead] = useState(0),
    timeRef = useRef(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1);
  const [recording, setRecording] = useState(false),
    record = useRef<{
      started: number;
      points: { t: number; positions: number[] }[];
    } | null>(null);
  const [modelName, setModelName] = useState("AX-6 Industrial"),
    [modelBytes, setModelBytes] = useState(307672),
    [modelReady, setModelReady] = useState(false),
    [modelError, setModelError] = useState("");
  const [stats, setStats] = useState<SceneStats>({
    fps: 0,
    triangles: 0,
    tcp: [0, 0, 0],
    calls: 0,
  });
  const [grid, setGrid] = useState(true),
    [trail, setTrail] = useState(true),
    [wire, setWire] = useState(false);
  const [execution, setExecution] = useState<Execution>({
      mode: "idle",
      progress: 0,
    }),
    [events, setEvents] = useState<EventRow[]>([]);
  const [help, setHelp] = useState(false),
    [rosUrl, setRosUrl] = useState("ws://127.0.0.1:9090"),
    [mqttUrl, setMqttUrl] = useState("ws://127.0.0.1:9001/mqtt");
  const samples = useRef<Record<Source, number[]>>({ rosbridge: [], mqtt: [] }),
    lastSample = useRef<Record<Source, number>>({ rosbridge: 0, mqtt: 0 });
  const [now, setNow] = useState(performance.now()),
    [packets, setPackets] = useState({ rosbridge: 0, mqtt: 0 }),
    packetCounts = useRef({ rosbridge: 0, mqtt: 0 });
  const modelFile = useRef<HTMLInputElement>(null),
    motionFile = useRef<HTMLInputElement>(null),
    mapFile = useRef<HTMLInputElement>(null);
  const log = (text: string, error = false) =>
    setEvents((rows) =>
      [
        {
          time: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
          text,
          error,
        },
        ...rows,
      ].slice(0, 40),
    );
  const fail = (error: unknown) =>
    log(error instanceof Error ? error.message : String(error), true);
  useEffect(() => {
    if (!help) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const buttons = dialog?.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex="0"]',
    );
    buttons?.[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHelp(false);
      if (event.key === "Tab" && buttons?.length) {
        const first = buttons[0],
          last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      previous?.focus();
    };
  }, [help]);
  const accept = (channel: Source, data: Parameters<typeof mapState>[0]) => {
    try {
      const values = mapState(data, mappingRef.current),
        t = performance.now();
      lastSample.current[channel] = t;
      packetCounts.current[channel]++;
      samples.current[channel].push(t);
      if (samples.current[channel].length > 45)
        samples.current[channel].shift();
      if (sourceRef.current !== channel) return;
      setLive(values);
      const r = record.current;
      if (r) {
        const elapsed = (t - r.started) / 1000;
        if (elapsed > 120 || r.points.length >= 10000) {
          record.current = null;
          setRecording(false);
          log("录制达到上限，请重新开始", true);
        } else
          r.points.push({
            t: r.points.length ? elapsed : 0,
            positions: [...values],
          });
      }
    } catch (error) {
      if (packetCounts.current[channel] % 100 === 0) fail(error);
    }
  };
  useEffect(() => {
    if (!viewport.current) return;
    try {
      const world = new RobotScene(viewport.current);
      scene.current = world;
      world.onStats = setStats;
      world
        .load("/models/ax6.glb", mappingRef.current)
        .then(() => {
          setModelReady(true);
          log("GLB 模型加载完成 · 6 个关节节点已绑定");
        })
        .catch((e) => {
          setModelError(String(e));
          fail(e);
        });
      return () => world.dispose();
    } catch (e) {
      setModelError(String(e));
      fail(e);
    }
  }, []);
  const connectRos = () => {
    ros.current?.disconnect();
    const link = new RosLink(rosUrl);
    ros.current = link;
    link.onState = setRosState;
    link.onJoints = (j) => accept("rosbridge", j);
    link.onExecution = (s) => {
      if (sourceRef.current === "rosbridge") setExecution(s);
    };
    link.onError = (e) => log(e, true);
    link.connect();
  };
  const connectMqtt = () => {
    mqtt.current?.disconnect();
    const link = new MqttLink(mqttUrl);
    mqtt.current = link;
    link.onState = setMqttState;
    link.onJoints = (j) => accept("mqtt", j);
    link.onExecution = (s) => {
      if (sourceRef.current === "mqtt") setExecution(s);
    };
    link.onError = (e) => log(e, true);
    link.connect();
  };
  useEffect(() => {
    connectRos();
    connectMqtt();
    const timer = setInterval(() => {
      setNow(performance.now());
      setPackets({ ...packetCounts.current });
    }, 500);
    return () => {
      clearInterval(timer);
      ros.current?.disconnect();
      mqtt.current?.disconnect();
    };
  }, []);
  useEffect(() => {
    sourceRef.current = source;
    record.current = null;
    setRecording(false);
    setMode("live");
    log(
      `数据源切换为 ${source === "rosbridge" ? "ROS WebSocket" : "MQTT over WebSocket"}`,
    );
  }, [source]);
  useEffect(() => {
    scene.current?.setPose(
      mode === "live"
        ? live
        : mode === "preview"
          ? draft
          : sampleMotion(motion, playhead),
    );
  }, [mode, live, draft, motion, playhead]);
  useEffect(() => {
    scene.current?.select(selected);
  }, [selected]);
  useEffect(() => {
    if (!playing) return;
    let id = 0,
      last = performance.now(),
      paint = last;
    const tick = (t: number) => {
      if (document.hidden) {
        last = t;
        id = requestAnimationFrame(tick);
        return;
      }
      timeRef.current = Math.min(
        motion.duration,
        timeRef.current + ((t - last) / 1000) * speed,
      );
      last = t;
      if (t - paint > 30) {
        setPlayhead(timeRef.current);
        paint = t;
      }
      if (timeRef.current >= motion.duration) {
        setPlaying(false);
        setPlayhead(motion.duration);
      } else id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, motion, speed]);
  const active = source === "rosbridge" ? rosState : mqttState,
    age = lastSample.current[source]
      ? Math.max(0, performance.now() - lastSample.current[source])
      : Infinity,
    fresh = age < 2000;
  const s = samples.current[source],
    hz = s.length > 1 ? ((s.length - 1) * 1000) / (s.at(-1)! - s[0]) : 0;
  const choose = (m: Motion) => {
    setMotion(m);
    setPlaying(false);
    timeRef.current = 0;
    setPlayhead(0);
    setMode("replay");
    scene.current?.clearTrail();
    log(
      `已解析「${m.name}」· ${m.points.length} 帧 · ${m.duration.toFixed(1)} s`,
    );
  };
  const execute = (m = motion) => {
    try {
      (source === "rosbridge" ? ros.current : mqtt.current)?.execute(m, speed);
      setPlaying(false);
      setMode("live");
      log(
        `已通过 ${source === "rosbridge" ? "rosbridge" : "MQTT"} 发送「${m.name}」，等待执行反馈`,
      );
    } catch (e) {
      fail(e);
    }
  };
  const stop = () => {
    setPlaying(false);
    try {
      (source === "rosbridge" ? ros.current : mqtt.current)?.stop();
      setMode("live");
      log("已发送仿真停止指令");
    } catch (e) {
      fail(e);
    }
  };
  const pose = (target: number[], name: string) => {
    try {
      const m = parseMotion(
        {
          name,
          joint_names: mapping.map((j) => j.ros),
          points: [
            { t: 0, positions: live },
            { t: 1.5, positions: target },
          ],
        },
        mapping,
      );
      execute(m);
    } catch (e) {
      fail(e);
    }
  };
  const toggleRecord = () => {
    if (record.current) {
      const points = record.current.points;
      record.current = null;
      setRecording(false);
      try {
        choose(
          parseMotion(
            {
              name: "实时轨迹录制",
              joint_names: mapping.map((j) => j.ros),
              points,
            },
            mapping,
          ),
        );
      } catch (e) {
        fail(e);
      }
    } else {
      if (!fresh) {
        log("尚未收到新鲜遥测，不能录制", true);
        return;
      }
      record.current = { started: performance.now(), points: [] };
      setRecording(true);
      setMode("live");
      setPlaying(false);
      log("开始录制当前数据源的关节遥测");
    }
  };
  const applyMapping = (input: unknown) => {
    try {
      const next = parseMapping(input);
      scene.current?.setMapping(next);
      mappingRef.current = next;
      setMapping(next);
      setMappingText(JSON.stringify(next, null, 2));
      log("关节映射已应用 · 角度单位为弧度");
    } catch (e) {
      fail(e);
    }
  };
  const loadModel = async (file?: File) => {
    setModelReady(false);
    setModelError("");
    const url = file ? URL.createObjectURL(file) : "/models/ax6.glb";
    try {
      await scene.current?.load(url, mappingRef.current);
      setModelName(file?.name ?? "AX-6 Industrial");
      setModelBytes(file?.size ?? 307672);
      setModelReady(true);
      log(`模型加载完成：${file?.name ?? "ax6.glb"}`);
    } catch (e) {
      setModelError(String(e));
      fail(e);
    } finally {
      if (file) URL.revokeObjectURL(url);
    }
  };
  const readFile = async (
    file: File | undefined,
    kind: "motion" | "mapping",
  ) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (kind === "motion") choose(parseMotion(data, mapping));
      else applyMapping(data);
    } catch (e) {
      fail(e);
    }
  };
  const currentAngles =
    mode === "live"
      ? live
      : mode === "preview"
        ? draft
        : sampleMotion(motion, playhead);
  const trajectoryCurves = useMemo(
    () =>
      COLORS.map((_, j) =>
        Array.from({ length: 100 }, (_, i) => {
          const v = sampleMotion(motion, (motion.duration * i) / 99)[j];
          return `${i ? "L" : "M"}${(i * 600) / 99},${36 - (v / Math.PI) * 26}`;
        }).join(" "),
      ),
    [motion],
  );
  const shownKeyframes = useMemo(
    () =>
      motion.points
        .map((p, i) => ({ p, i }))
        .filter(
          ({ i }) =>
            i === motion.points.length - 1 ||
            i % Math.max(1, Math.ceil(motion.points.length / 100)) === 0,
        ),
    [motion],
  );
  const fraction = execution.mode === "executing" ? execution.progress : 0;
  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(e) => e.preventDefault()}>
          <span className="brand-mark">
            <Move3D size={22} />
          </span>
          AXIS<span>TWIN</span>
          <em>STUDIO</em>
        </a>
        <div className="top-center">
          <span className="workspace-dot" />
          机械臂数字孪生工作空间<span className="divider">/</span>
          <b>AX-6</b>
        </div>
        <div className="top-right">
          <span className="sim-label">SIMULATION</span>
          <button
            className="icon-button"
            aria-label="查看能力对照"
            onClick={() => setHelp(true)}
          >
            <CircleHelp size={18} />
          </button>
          <span className="avatar">GX</span>
        </div>
      </header>
      <aside className="sidebar">
        <p className="nav-caption">WORKSPACE</p>
        <button
          className={panel === "joints" ? "nav active" : "nav"}
          onClick={() => setPanel("joints")}
        >
          <Box size={18} />
          孪生工作台
        </button>
        <button
          className={panel === "model" ? "nav active" : "nav"}
          onClick={() => setPanel("model")}
        >
          <Layers size={18} />
          模型资产<span className="nav-count">01</span>
        </button>
        <button
          className="nav"
          onClick={() => {
            choose(PICK_PLACE);
            setPanel("joints");
          }}
        >
          <Waypoints size={18} />
          动作编排
        </button>
        <button
          className={panel === "mapping" ? "nav active" : "nav"}
          onClick={() => setPanel("mapping")}
        >
          <SlidersHorizontal size={18} />
          关节映射
        </button>
        <button
          className={panel === "links" ? "nav active" : "nav"}
          onClick={() => setPanel("links")}
        >
          <Radio size={18} />
          通信链路
        </button>
        <div className="sidebar-bottom">
          <div className="side-device">
            <span className={fresh ? "led" : "led muted"} />
            <div>
              <b>AX-6 / 001</b>
              <small>{fresh ? "仿真设备在线" : "等待仿真设备"}</small>
            </div>
          </div>
          <button className="nav subtle" onClick={() => setHelp(true)}>
            <CircleHelp size={17} />
            作品能力对照
          </button>
          <div className="side-version">
            ROS 2 HUMBLE <span>v1.0</span>
          </div>
        </div>
      </aside>
      <main className="main">
        <div className="page-heading">
          <div>
            <div className="breadcrumb">
              WORKSPACE <ChevronRight size={11} /> DIGITAL TWIN
            </div>
            <h1>
              机械臂数字孪生<span className="title-tag">AX-6</span>
            </h1>
            <p>在虚拟空间中，连接每一次真实的数据变化。</p>
          </div>
          <div className="heading-actions">
            <button
              className="button"
              onClick={() => {
                setMode("live");
                setPlaying(false);
                scene.current?.resetCamera();
              }}
            >
              <RotateCcw size={15} />
              实时视图
            </button>
            <button className="button danger-soft" onClick={stop}>
              <CircleStop size={16} />
              停止仿真
            </button>
          </div>
        </div>
        <div className="work-grid">
          <section className="viewport-card">
            <div className="viewport-toolbar">
              <button
                className="viewport-title"
                aria-label="打开模型资产"
                onClick={() => setPanel("model")}
              >
                <Box size={16} />
                <b>{modelName}</b>
                <span>6 DOF</span>
              </button>
              <div className="view-tools">
                <button
                  title="网格"
                  aria-label="切换网格"
                  className={grid ? "icon-button selected" : "icon-button"}
                  onClick={() => {
                    setGrid(!grid);
                    scene.current?.setGrid(!grid);
                  }}
                >
                  <Grid2X2 size={16} />
                </button>
                <button
                  title="轨迹"
                  aria-label="切换轨迹"
                  className={trail ? "icon-button selected" : "icon-button"}
                  onClick={() => {
                    setTrail(!trail);
                    scene.current?.setTrail(!trail);
                  }}
                >
                  <Waypoints size={16} />
                </button>
                <button
                  title="线框"
                  aria-label="切换线框"
                  className={wire ? "icon-button selected" : "icon-button"}
                  onClick={() => {
                    setWire(!wire);
                    scene.current?.setWireframe(!wire);
                  }}
                >
                  <Layers size={16} />
                </button>
                <span className="tool-separator" />
                <button
                  title="重置相机"
                  aria-label="重置相机"
                  className="icon-button"
                  onClick={() => scene.current?.resetCamera()}
                >
                  <Crosshair size={16} />
                </button>
              </div>
            </div>
            <div
              className="scene-area"
              ref={viewport}
              aria-label="可旋转缩放的六轴机械臂三维视图"
            />
            <div className="scene-overlay">
              <span
                className={`scene-badge ${mode === "live" && fresh ? "live" : ""}`}
              >
                <span
                  className={mode === "live" && fresh ? "led" : "led amber"}
                />
                {mode === "live"
                  ? fresh
                    ? "实时仿真数据"
                    : "等待遥测"
                  : mode === "replay"
                    ? "本地轨迹回放"
                    : "目标姿态预览"}
              </span>
              <span className="scene-reference">PERSPECTIVE · Y-UP</span>
            </div>
            {(!modelReady || modelError) && (
              <div className="model-notice" role="status">
                {modelError || "正在加载 GLB 模型…"}
              </div>
            )}
            <div className="scene-corner">
              <span>
                <i className="axis-x">X</i>
                <i className="axis-y">Y</i>
                <i className="axis-z">Z</i>
              </span>
              <small>拖动旋转 · 滚轮缩放 · 右键平移</small>
            </div>
            <div className="scene-bottom">
              <span>
                <span className="led" />
                {stats.fps || "—"} FPS
              </span>
              <span>{(stats.triangles / 1000).toFixed(1)}k 三角面</span>
              <span>{stats.calls} DRAW CALLS</span>
              <span className="scene-bottom-right">
                GLB · {(modelBytes / 1024).toFixed(0)} KB <Check size={12} />
              </span>
            </div>
          </section>
          <aside className="inspector">
            <div className="inspector-heading">
              <h2>{panel === "model" ? "模型资产" : "设备检查器"}</h2>
              <span>ARM / 001</span>
            </div>
            <div className="tabs">
              <button
                className={panel === "joints" ? "active" : ""}
                onClick={() => setPanel("joints")}
              >
                关节状态
              </button>
              <button
                className={panel === "mapping" ? "active" : ""}
                onClick={() => setPanel("mapping")}
              >
                映射配置
              </button>
              <button
                className={panel === "links" ? "active" : ""}
                onClick={() => setPanel("links")}
              >
                通信链路
              </button>
            </div>
            {panel === "joints" && (
              <>
                <div className="inspector-section">
                  <div className="section-label">
                    JOINT TELEMETRY<span>角度 / deg</span>
                  </div>
                  <div className="joint-list">
                    {mapping.map((joint, i) => (
                      <button
                        key={joint.ros}
                        className={`joint-row ${selected === i ? "highlight" : ""}`}
                        onClick={() => setSelected(i)}
                      >
                        <span
                          className="joint-dot"
                          style={{ background: COLORS[i] }}
                        />
                        <span className="joint-index">J{i + 1}</span>
                        <span className="joint-name">{joint.ros}</span>
                        <span className="angle">
                          {(currentAngles[i] / RAD).toFixed(1)}
                          <small>°</small>
                        </span>
                        <span className="joint-meter">
                          <i
                            style={{
                              width: `${Math.min(100, (Math.abs(currentAngles[i]) / Math.max(Math.abs(joint.min), joint.max)) * 100)}%`,
                              background: COLORS[i],
                            }}
                          />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="inspector-section pose-controls">
                  <div className="section-label">
                    目标姿态
                    <span>
                      J{selected + 1} · {mapping[selected].axis.toUpperCase()}{" "}
                      轴
                    </span>
                  </div>
                  <label className="slider-label" htmlFor="joint-target">
                    {mapping[selected].ros}
                    <b>{(draft[selected] / RAD).toFixed(0)}°</b>
                  </label>
                  <input
                    id="joint-target"
                    aria-label="目标关节角度"
                    type="range"
                    min={mapping[selected].min / RAD}
                    max={mapping[selected].max / RAD}
                    step="1"
                    value={draft[selected] / RAD}
                    onChange={(e) => {
                      const value = Number(e.target.value) * RAD;
                      setDraft((old) =>
                        old.map((v, i) => (i === selected ? value : v)),
                      );
                      setMode("preview");
                      setPlaying(false);
                    }}
                  />
                  <div className="range-label">
                    <span>{(mapping[selected].min / RAD).toFixed(0)}°</span>
                    <span>{(mapping[selected].max / RAD).toFixed(0)}°</span>
                  </div>
                  <div className="button-pair">
                    <button
                      className="button"
                      onClick={() => {
                        setDraft([...HOME]);
                        pose(HOME, "回到初始姿态");
                      }}
                      disabled={active !== "connected"}
                    >
                      <RotateCcw size={13} />
                      回零位
                    </button>
                    <button
                      className="button primary"
                      onClick={() => pose(draft, "目标关节姿态")}
                      disabled={active !== "connected"}
                    >
                      应用姿态
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
                <div className="tcp-card">
                  <div className="section-label">
                    TOOL CENTER POINT<span>m · 场景坐标</span>
                  </div>
                  <div className="tcp-values">
                    {["X", "Y", "Z"].map((axis, i) => (
                      <div key={axis}>
                        <small style={{ color: COLORS[i] }}>{axis}</small>
                        <b>{stats.tcp[i].toFixed(3)}</b>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
            {panel === "mapping" && (
              <div className="inspector-section mapping-panel">
                <div className="section-label">
                  ROS → MODEL<span>弧度</span>
                </div>
                {mapping.map((j, i) => (
                  <div className="map-row" key={j.ros}>
                    <b>J{i + 1}</b>
                    <span>
                      {j.ros}
                      <small>→ {j.node}</small>
                    </span>
                    <code>
                      {j.axis.toUpperCase()} × {j.sign}
                    </code>
                  </div>
                ))}
                <label className="field-label" htmlFor="mapping-json">
                  映射 JSON · 节点 / 轴 / 符号 / 偏移 / 限位
                </label>
                <textarea
                  id="mapping-json"
                  spellCheck={false}
                  value={mappingText}
                  onChange={(e) => setMappingText(e.target.value)}
                />
                <button
                  className="button primary full"
                  onClick={() => {
                    try {
                      applyMapping(JSON.parse(mappingText));
                    } catch (e) {
                      fail(e);
                    }
                  }}
                >
                  校验并应用映射
                </button>
                <div className="button-pair">
                  <button
                    className="button"
                    onClick={() => mapFile.current?.click()}
                  >
                    导入
                  </button>
                  <button
                    className="button"
                    onClick={() => save("joint-mapping.json", mapping)}
                  >
                    导出
                  </button>
                  <button
                    className="button"
                    onClick={() => applyMapping(JOINTS)}
                  >
                    重置
                  </button>
                </div>
              </div>
            )}
            {panel === "links" && (
              <div className="inspector-section links-panel">
                <div className="section-label">
                  DATA SOURCE<span>真实连接</span>
                </div>
                <div className="source-switch">
                  <button
                    className={source === "rosbridge" ? "active" : ""}
                    onClick={() => setSource("rosbridge")}
                  >
                    ROS WebSocket
                  </button>
                  <button
                    className={source === "mqtt" ? "active" : ""}
                    onClick={() => setSource("mqtt")}
                  >
                    MQTT
                  </button>
                </div>
                <label className="field-label" htmlFor="ros-url">
                  rosbridge 地址
                </label>
                <input
                  id="ros-url"
                  value={rosUrl}
                  onChange={(e) => setRosUrl(e.target.value)}
                />
                <div className="link-state">
                  <span
                    className={rosState === "connected" ? "led" : "led amber"}
                  />
                  {rosState === "connected"
                    ? "WebSocket 已连接"
                    : rosState === "connecting"
                      ? "正在连接…"
                      : "未连接"}
                  <button onClick={connectRos}>重连</button>
                  <button onClick={() => ros.current?.disconnect()}>
                    断开
                  </button>
                </div>
                <label className="field-label" htmlFor="mqtt-url">
                  MQTT over WebSocket 地址
                </label>
                <input
                  id="mqtt-url"
                  value={mqttUrl}
                  onChange={(e) => setMqttUrl(e.target.value)}
                />
                <div className="link-state">
                  <span
                    className={mqttState === "connected" ? "led" : "led amber"}
                  />
                  {mqttState === "connected"
                    ? "Broker 已连接"
                    : mqttState === "connecting"
                      ? "正在连接…"
                      : "未连接"}
                  <button onClick={connectMqtt}>重连</button>
                  <button onClick={() => mqtt.current?.disconnect()}>
                    断开
                  </button>
                </div>
                <div className="protocol-notes">
                  <span>ROS 2</span>
                  <code>/twin/joint_states</code>
                  <code>/twin/command</code>
                  <span>MQTT</span>
                  <code>axis/arm01/joint_states</code>
                  <code>axis/arm01/command</code>
                  <p>
                    MQTT 网关双向转发到 ROS
                    仿真节点。停止指令不保留、不离线缓存。
                  </p>
                </div>
              </div>
            )}
            {panel === "model" && (
              <div className="inspector-section model-panel">
                <Box size={42} />
                <h3>{modelName}</h3>
                <p>
                  原创六轴关节层级模型 · 米 / Y-up
                  <br />
                  仿真演示设备，不对应某款真实机械臂。
                </p>
                <dl>
                  <dt>格式</dt>
                  <dd>GLB / glTF 2.0</dd>
                  <dt>关节</dt>
                  <dd>6 个独立旋转节点</dd>
                  <dt>TCP 节点</dt>
                  <dd>tool_tip</dd>
                  <dt>加载状态</dt>
                  <dd>{modelReady ? "已加载" : "等待加载"}</dd>
                </dl>
                <button
                  className="button primary full"
                  onClick={() => modelFile.current?.click()}
                >
                  <ArrowUpFromLine size={15} />
                  导入 GLB 模型
                </button>
                <button className="button full" onClick={() => loadModel()}>
                  恢复 AX-6 示例模型
                </button>
                <p>
                  导入模型需具备映射表指定的关节节点。缺失节点会报错，不会默默跳过。
                </p>
              </div>
            )}
          </aside>
          <section className="timeline-card">
            <div className="timeline-heading">
              <div>
                <Waypoints size={17} />
                <h2>动作与轨迹</h2>
                <span className="timeline-count">
                  {motion.points.length} KEYFRAMES
                </span>
              </div>
              <div className="timeline-actions">
                <button
                  className={`text-button ${recording ? "recording" : ""}`}
                  onClick={toggleRecord}
                  disabled={!recording && !fresh}
                >
                  {recording ? (
                    <Square size={12} />
                  ) : (
                    <span className="record-dot" />
                  )}
                  {recording ? "结束录制" : "录制实时数据"}
                </button>
                <button
                  className="text-button"
                  onClick={() => motionFile.current?.click()}
                >
                  <ArrowUpFromLine size={14} />
                  导入 JSON
                </button>
                <button
                  className="text-button"
                  onClick={() =>
                    save("trajectory.json", {
                      name: motion.name,
                      unit: "rad",
                      joint_names: motion.joint_names,
                      points: motion.points,
                    })
                  }
                >
                  <ArrowDownToLine size={14} />
                  导出
                </button>
              </div>
            </div>
            <div className="motion-presets">
              <button
                className={motion.name === PICK_PLACE.name ? "active" : ""}
                onClick={() => choose(PICK_PLACE)}
              >
                <FileJson size={13} />
                拾取与放置<span>10.0 s</span>
              </button>
              <button
                className={motion.name === INSPECT.name ? "active" : ""}
                onClick={() => choose(INSPECT)}
              >
                <FileJson size={13} />
                工位巡检<span>6.0 s</span>
              </button>
              {![PICK_PLACE.name, INSPECT.name].includes(motion.name) && (
                <button className="active">
                  <FileJson size={13} />
                  {motion.name}
                  <span>{motion.duration.toFixed(1)} s</span>
                </button>
              )}
              <small>POSITION TRAJECTORY · RAD</small>
            </div>
            <div className="timeline-body">
              <div className="playback-controls">
                <button
                  className={`play-button ${playing ? "playing" : ""}`}
                  aria-label={playing ? "暂停回放" : "播放本地轨迹"}
                  onClick={() => {
                    setMode("replay");
                    if (!playing && timeRef.current >= motion.duration) {
                      timeRef.current = 0;
                      setPlayhead(0);
                      scene.current?.clearTrail();
                    }
                    setPlaying(!playing);
                  }}
                >
                  {playing ? (
                    <Pause size={19} fill="currentColor" />
                  ) : (
                    <Play size={19} fill="currentColor" />
                  )}
                </button>
                <div className="time-code">
                  {playhead.toFixed(2)}
                  <span>/ {motion.duration.toFixed(2)} s</span>
                </div>
                <select
                  aria-label="回放速度"
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                >
                  {[0.25, 0.5, 1, 1.5, 2].map((v) => (
                    <option value={v} key={v}>
                      {v}×
                    </option>
                  ))}
                </select>
              </div>
              <div className="trajectory-chart">
                <div className="time-ruler">
                  {[0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => (
                    <span key={v}>{(motion.duration * v).toFixed(1)}s</span>
                  ))}
                </div>
                <svg
                  viewBox="0 0 600 72"
                  preserveAspectRatio="none"
                  aria-label="六个关节的轨迹曲线"
                >
                  {COLORS.map((color, j) => (
                    <path
                      key={j}
                      d={trajectoryCurves[j]}
                      fill="none"
                      stroke={color}
                      strokeWidth="1.4"
                      opacity=".75"
                    />
                  ))}
                  <line
                    x1={(playhead / motion.duration) * 600}
                    x2={(playhead / motion.duration) * 600}
                    y1="0"
                    y2="72"
                    stroke="#d5eee6"
                    strokeWidth="1"
                  />
                </svg>
                <input
                  type="range"
                  aria-label="回放进度"
                  min="0"
                  max={motion.duration}
                  step="0.01"
                  value={playhead}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    timeRef.current = t;
                    setPlayhead(t);
                    setMode("replay");
                    setPlaying(false);
                  }}
                />
                {shownKeyframes.map(({ p, i }) => (
                  <i
                    className="keyframe"
                    key={i}
                    style={{ left: `${(p.t / motion.duration) * 100}%` }}
                    title={`关键帧 ${i + 1}: ${p.t.toFixed(2)}s`}
                  />
                ))}
              </div>
              <button
                className="button primary execute-button"
                onClick={() => execute()}
                disabled={active !== "connected"}
              >
                <Play size={14} />
                发送到仿真
                <small>{source === "rosbridge" ? "ROS" : "MQTT"}</small>
              </button>
            </div>
          </section>
          <section className="activity-card">
            <div className="activity-heading">
              <h2>
                <Activity size={15} />
                运行事件
              </h2>
              <span>
                {execution.mode === "executing"
                  ? `执行中 ${Math.round(fraction * 100)}%`
                  : execution.mode === "stopped"
                    ? "已停止"
                    : "就绪"}
              </span>
            </div>
            <div className="event-list" aria-live="polite">
              {events.slice(0, 4).map((row, i) => (
                <div
                  className={row.error ? "event error" : "event"}
                  key={`${row.time}-${i}`}
                >
                  <time>{row.time}</time>
                  <span>{row.text}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
        <footer className="statusbar">
          <span>
            <span className={rosState === "connected" ? "led" : "led amber"} />
            ROS {rosState === "connected" ? "已连接" : "未连接"}
          </span>
          <span>
            <span className={mqttState === "connected" ? "led" : "led amber"} />
            MQTT {mqttState === "connected" ? "已连接" : "未连接"}
          </span>
          <span>{fresh ? `${hz.toFixed(1)} Hz` : "无新鲜数据"}</span>
          <span>
            {fresh ? `${Math.max(0, Math.round(age))} ms 前更新` : "等待遥测"}
          </span>
          <span className="statusbar-end">
            ROS {packets.rosbridge.toLocaleString()} · MQTT{" "}
            {packets.mqtt.toLocaleString()} 包 <span>仅仿真 · 软件停止</span>
          </span>
        </footer>
      </main>
      <input
        hidden
        type="file"
        accept=".glb"
        ref={modelFile}
        onChange={(e) => {
          loadModel(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        accept=".json"
        ref={motionFile}
        onChange={(e) => {
          readFile(e.target.files?.[0], "motion");
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        accept=".json"
        ref={mapFile}
        onChange={(e) => {
          readFile(e.target.files?.[0], "mapping");
          e.target.value = "";
        }}
      />
      {help && (
        <div className="modal-backdrop" onClick={() => setHelp(false)}>
          <section
            className="capability-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="capability-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="icon-button close-modal"
              aria-label="关闭能力对照"
              onClick={() => setHelp(false)}
            >
              <X size={20} />
            </button>
            <div className="breadcrumb">PORTFOLIO / CAPABILITY MAP</div>
            <h2 id="capability-title">从岗位关键词，到可验证的作品。</h2>
            <p>面向机器人动作研发平台的六轴机械臂数字孪生演示。</p>
            {[
              [
                "模型加载",
                "GLTFLoader 加载原创 GLB，支持本地模型导入与资源释放",
              ],
              ["关节映射", "ROS name → 模型节点 / 旋转轴 / 符号 / 偏移 / 限位"],
              [
                "动作解析",
                "JSON / JointTrajectory，时间、单位、关节名与范围校验",
              ],
              ["轨迹回放", "插值、暂停、拖动、倍速、末端轨迹与遥测录制"],
              [
                "MQTT / WebSocket",
                "真实 rosbridge 与本地 MQTT Broker 双向仿真链路",
              ],
              [
                "性能与工程",
                "帧率/三角面/Draw calls，限长缓冲、后台节流、测试与技术文档",
              ],
            ].map(([title, text]) => (
              <div className="capability-row" key={title}>
                <Check size={16} />
                <b>{title}</b>
                <span>{text}</span>
              </div>
            ))}
            <p className="modal-note">
              本作品使用原创示例机械臂及位置仿真；不包含物理碰撞、动力学和真机控制。MQTT/WebSocket
              对应公开 JD 转载的加分项，来源与逐项验收见项目文档。
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
