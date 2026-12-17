# BridgeDP 岗位关键词 → 作品证据

查阅日期：2026-12-14。

## 来源与可信范围

- [桥介数物官网招聘页](https://www.bridgedp.com/careers)：确认官网列有前端开发岗位，并链接官方飞书招聘入口。
- [官方飞书入口](https://bridgedp.jobs.feishu.cn/426122/)：本次工具未能读取具体岗位正文，因此不将转载当作最新官方原文。
- [三维可视化岗位公开转载](https://s.niuqizp.com/s_campus_%E4%B8%89%E7%BB%B4%E5%8F%AF%E8%A7%86%E5%8C%96%E5%BC%80%E5%8F%91%E5%B7%A5%E7%A8%8B%E5%B8%88/?ur=article)：包含机器人可视化、模型、关节、动作、回放及性能相关职责。
- [实时 3D 岗位公开转载](https://s.niuqizp.com/s_campus_%E5%AE%9E%E6%97%B63D%E5%BA%94%E7%94%A8%E5%BC%80%E5%8F%91%E5%B7%A5%E7%A8%8B%E5%B8%88/?ur=article)：列有 MQTT/WebSocket 相关加分能力。
- [校招公开转载](https://campus.niuqizp.com/job-vsl5LMta5.html)：可交叉核对 React/TypeScript、Three.js 与工程协作方向。

这里只概括与作品有关的技术方向，不转载完整 JD。不同时间版本的招聘内容可能不同。

## 用户指定能力：逐项落地

| 关键词 | 代码与交互 | 如何验收 | 状态 |
| --- | --- | --- | --- |
| 模型加载 | `RobotScene.load()`、GLTFLoader、原创 GLB、本地 GLB 导入 | 导入 `public/models/ax6.glb`，查看加载事件与实际模型；缺少节点的模型报错 | 已实现/浏览器验证 |
| 关节映射 | `JointMapping`、`mapState()`；名称、节点、局部轴、方向、偏移、限位 | 消息中的关节顺序可变化；映射 JSON 可编辑；重复节点、非法轴被拒绝 | 已实现/单元与浏览器验证 |
| 动作解析 | `parseMotion()`；rad/deg、ROS Duration、关节重排、时间/数值/限位检查 | 导入样例或错误数据，查看关键帧与明确错误；避免无效数据进入执行链路 | 已实现/单元与浏览器验证 |
| 轨迹回放 | `sampleMotion()`、播放/暂停/拖动/倍速、TCP 轨迹、录制/导出 | 本地预览与实时仿真标签区分；轨迹录制后可再次导入回放 | 已实现/浏览器验证 |
| WebSocket | `RosLink`、实际 rosbridge server、ROS JointState/JointTrajectory | 从浏览器发指令，观察 ROS 节点到达目标和反向遥测；断线可重连 | 已实现/真实链路与浏览器验证 |
| MQTT | MQTT.js、Aedes TCP/WS、ROS 网关、QoS 1 指令、短期去重 | 切换 MQTT 数据源；发送动作与停止指令；检查 ROS 和 MQTT 两条反馈 | 已实现/真实链路与浏览器验证 |

## 关联能力

| 方向 | 本作品的证据与边界 |
| --- | --- |
| 场景交互 | 旋转、缩放、平移、选关节、相机复位、网格、线框、目标姿态 |
| 性能与内存 | 约 300 KiB 自包含 GLB；WebGL 资源释放；PixelRatio 上限；后台不绘制；限长队列；曲线缓存；关键帧标记抽样；二分查找插值 |
| React/TypeScript | React Hooks、严格类型检查、连接生命周期、Vite 构建与拆包 |
| 技术文档与质量 | 启停脚本、协议说明、演示步骤、8 项单元测试、通信与浏览器验收 |
| 设备状态 | 连接/遥测新鲜度/执行进度/停止状态、运行日志；设备为单台仿真机械臂 |

## 不作为已完成项

- 当前为 React + Vite + CSS；没有采用 Next.js、Tailwind 或 Shadcn。
- 没有训练任务、云端部署、多人工作流、账号权限和真实机器人调试。
- 没有 URDF/碰撞网格导入、逆运动学、动力学或真实硬件标定。
- 没有 ROS 2 FollowJointTrajectory Action Server；动作通过 JointTrajectory 话题发送，执行反馈通过状态话题返回。

这些边界应在面试中主动说明。作品的价值在于核心可视化与实时通信闭环有可操作、可验证的实现。
