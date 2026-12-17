# 架构与接口

```mermaid
flowchart LR
  UI[React 工作台] --> VIEW[three.js / GLB / 关节映射]
  UI <-->|rosbridge JSON / WebSocket| RB[rosbridge :9090]
  UI <-->|MQTT over WebSocket :9001| MQTT[Aedes Broker]
  MQTT <--> GW[Node.js 网关]
  GW <-->|WebSocket| RB
  RB <-->|ROS 2 topics| SIM[Python 六关节位置仿真]
```

## 数据与命令

| 接口 | 类型 | 方向 |
| --- | --- | --- |
| `/twin/joint_states` | `sensor_msgs/msg/JointState` | 仿真 → 浏览器/网关，名义 30 Hz |
| `/twin/command` | `trajectory_msgs/msg/JointTrajectory` | 浏览器/网关 → 仿真 |
| `/twin/stop` | `std_msgs/msg/Bool` | `data=true` 停止当前位置 |
| `/twin/status` | `std_msgs/msg/String` 中的 JSON | `mode/progress/message` 执行反馈 |
| `axis/arm01/joint_states` | JointState JSON | 网关 → MQTT 客户端 |
| `axis/arm01/command` | `{id, trajectory}` | MQTT → 网关 → ROS |
| `axis/arm01/stop` | `{stop:true}` | MQTT → 网关 → ROS |
| `axis/arm01/status` | 状态 JSON | ROS → MQTT |
| `axis/arm01/ack` | `{id,ok,error,at}` | 网关的转发结果；不代表运动已完成 |

MQTT 使用真实 MQTT 3.1.1 Broker，浏览器使用 WebSocket 承载。TCP 客户端也可连接 127.0.0.1:1883。控制消息不 retained、不离线排队；带 id 的指令在 2 分钟窗口内去重，缓存最多 256 条。遥测不保留，避免新连接收到过期状态。

rosbridge 重连后重新订阅并 advertise。界面分别显示“连接成功”和“收到新鲜遥测”，超过 2 秒没有有效数据会显示等待遥测。切换 MQTT 后模型使用 MQTT 反馈，指令也走 MQTT 网关。

## 动作格式

```json
{
  "name": "demo",
  "unit": "deg",
  "joint_names": ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"],
  "points": [
    {"t": 0, "positions": [0, -35, 65, 0, 25, 0]},
    {"t": 2, "positions": [30, -45, 75, 15, 20, 0]}
  ]
}
```

也可传入 ROS JointTrajectory 结构，每帧使用 `time_from_start: {sec,nanosec}`。内部统一转为弧度、秒和映射表顺序。导出统一为 rad。

校验：六个不重复且完整的关节名、2～10000 帧、有限角度、限位、从 t=0 开始且严格递增、原始动作最长 120 秒。速度倍率 0.25～2，发送时调整时间戳；慢放后的执行可达 480 秒。单条发送指令限制为 900 KB，超过时要求减少采样点。

本地回放与 Python 执行端采用相同的分段 smoothstep 插值；它不是动力学规划器。仿真端在首帧与当前位置不匹配时插入 0.5 秒过渡，避免瞬间跳变，因此实际执行时间可能多 0.5 秒。超限轨迹被整体拒绝，当前轨迹不会被无效指令替换。

## 模型与关节

GLB 由 `scripts/generate-model.mjs` 生成，具有 `joint_1`～`joint_6` 的层级旋转节点以及 `tool_tip`。不能把任意静态 GLB 自动变成机械臂：导入模型必须已有正确枢轴与父子层级。

每个映射包含：

```text
ros: ROS 关节名
node: GLB Object3D 名
axis: 局部 x / y / z
sign: 1 或 -1
offset: 弧度偏移
min / max: 允许的 ROS 角度范围，弧度
```

按关节名匹配，不依赖数组顺序。可视旋转为：`bindQuaternion × axisRotation(sign × q + offset)`，保留模型原有绑定姿态。默认局部轴为 Y/Z/Z/X/Z/X；这是原创模型约定，不是真实厂商参数。

场景使用 Y-up、米；TCP 面板显示场景坐标。JointState 中的角度标量不需要做世界坐标转换。以后接入真实 URDF 或世界位姿时，需要另外处理 ROS Z-up 坐标与模型标定。

## 运行模式

- 实时：模型由所选 ROS/MQTT 遥测驱动。
- 本地回放：浏览器插值，不下发运动；标签明确标为本地。
- 目标预览：拖动单关节目标，只改变预览；点击应用才发送。
- 录制：采集当前所选通信源的实际遥测，最多 120 秒/10000 帧，导出可再次解析的动作。

Three.js 渲染循环与 React 状态分开。可视关节有短时间平滑，因而模型可能略落后于数值遥测；它不是控制反馈或计量工具。

## 资源与性能

PixelRatio 上限 2；隐藏标签页不绘制。TCP 轨迹最多 600 点，遥测时间窗口 45 条，事件最多 40 条。曲线数据使用 memo 缓存，最多显示约 100 个关键帧标记，避免导入高帧数动作后产生大量 DOM。

相机控制、ResizeObserver、RAF、WebSocket/MQTT 在卸载时清理；模型切换释放 geometry、material 和 texture。导入 GLB 的 Object URL 使用后撤销。GLB 不依赖远程贴图。

## 启停边界

`npm start` 同时管理三项服务，启动前检查 5173/9090/9001/1883/5273 端口。`npm run stop` 请求本项目启动器正常关闭；ROS 端仅向已记录且命令行包含本项目 bringup 路径的 Linux 进程发送 SIGINT。不会使用全局 pkill 或停止其他 ROS 学习节点。

这是本地演示，不提供真实机器人安全控制、认证、TLS、持久任务队列或生产监控。软件“停止仿真”不是硬件急停。
