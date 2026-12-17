# AXIS TWIN · 六轴机械臂数字孪生工作台

[← 返回仓库项目目录](../../README.md)

一个可以实际运行、演示和继续开发的作品：React + TypeScript + three.js 前端，通过 rosbridge 接入 ROS 2 Humble 位置仿真，并支持 MQTT over WebSocket 双向通信。

![桌面界面](docs/assets/desktop.png)

## 启动

从仓库根目录进入本项目，安装依赖并启动：

```bash
cd demos/axis-twin
npm ci
npm start
```

打开 **http://127.0.0.1:5173**。一个命令会启动 ROS 仿真与 rosbridge、MQTT Broker/网关、前端。终端按 Ctrl+C 一起停止，也可以在另一个终端运行：

```powershell
npm run stop
```

启动器会检查端口冲突，不会自动结束占用端口的其他程序。已经运行时直接访问网页即可。日志见运行终端；ROS Linux 进程标识位于 `logs/ros-supervisor.pid`。

## 已实现

| 能力 | 可操作的实现 |
| --- | --- |
| 模型加载 | GLTFLoader 加载原创 AX-6 GLB；导入本地 GLB、校验关节节点、切换模型并释放资源 |
| 关节映射 | 按 ROS 关节名称匹配，配置模型节点、局部轴、方向、偏移和限位，支持 JSON 导入/导出 |
| 动作解析 | 自定义关键帧 JSON 与 ROS JointTrajectory；检查单位、名称、有限数值、时间顺序、限位 |
| 轨迹回放 | 本地播放/暂停、时间拖动、0.25～2 倍速、六关节曲线、TCP 轨迹、遥测录制/导出 |
| WebSocket | 浏览器 → rosbridge → ROS 仿真 → JointState 实际反馈 |
| MQTT | 浏览器 MQTT.js → Aedes Broker → 网关 → ROS；关节状态反向转发 |
| 场景交互 | OrbitControls、相机复位、关节选中、目标姿态、网格、线框、轨迹显示 |
| 工程 | TypeScript 严格检查、生产构建、单元测试、真实链路测试、浏览器交互验收、窄屏布局 |

模型为本项目原创的虚构六轴演示设备。后端是位置插值仿真，**不包含真实机器人、碰撞检测、动力学、逆运动学或训练算法**。这里的“动作解析”是动作文件解析，不是自然语言识别或 ROS 2 Action Server。

## 五分钟上手

1. 页面底部确认 ROS 与 MQTT 已连接，并有新鲜遥测。连接成功但没有遥测时，中央会显示“等待遥测”。
2. 点击播放：观察“本地轨迹回放”标签，拖动时间轴、修改倍速。这一步只改变浏览器预览。
3. 点击“发送到仿真”：界面切回实时数据，ROS 节点执行轨迹，运行事件显示进度。
4. 在“通信链路”切换为 MQTT，再发送一次。观察关节与实际 ROS 反馈。
5. 点击“录制实时数据”，执行动作，再结束录制；导出捕获的轨迹 JSON。
6. 在“模型资产”导入 `public/models/ax6.glb`，在“映射配置”查看或编辑映射。

更完整的演示顺序：[DEMO.md](docs/DEMO.md)。岗位关键词与代码、验收步骤对应：[JD-MAPPING.md](docs/JD-MAPPING.md)。

## 结构

```text
src/App.tsx               工作台、模式切换、录制与操作
src/RobotScene.ts         three.js 场景、GLB、关节变换、资源释放
src/domain.ts             映射/动作校验、插值、ROS 轨迹序列化
src/transports.ts         浏览器 rosbridge / MQTT 连接
server/gateway.mjs        MQTT TCP/WS Broker 与 ROS 双向网关
ros/twin_simulator.py     ROS 关节状态与位置轨迹执行
ros/bringup.launch.py     启动 rosbridge 与仿真
scripts/start.mjs         Windows/WSL 服务启动与精确停止
public/models/ax6.glb     原创机械臂模型
public/actions/           可导入的动作样例
```

通信契约、坐标与限位见 [ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 验证

```powershell
npm run build
npm test
# 先启动 npm start，再运行实际通信验证：
npm run verify:integration
```

已通过 8 项单元测试，以及 rosbridge 指令反馈、MQTT 指令反馈、停止保持、后端限位拒绝等实际链路检查。报告：[integration.json](docs/verification/integration.json)。

浏览器验收使用 Playwright CLI：

```powershell
npx --yes --package @playwright/cli playwright-cli -s=axis-twin open http://127.0.0.1:5173 --browser chrome
npx --yes --package @playwright/cli playwright-cli -s=axis-twin run-code --filename scripts/browser-check.js
```

10 项交互验收通过，记录：[ui-check.txt](docs/verification/ui-check.txt)。截图：[桌面](docs/assets/desktop.png)、[390px 窄屏](docs/assets/mobile.png)。本机 Chrome 验收时场景约 60 FPS、10.4k 三角面、81 draw calls；这些是本机实测示例，不是跨设备性能保证。

## 新机器准备

- Windows 11、Node.js ≥22.19、WSL2 Ubuntu 22.04、ROS 2 Humble。
- Ubuntu 安装 `ros-humble-rosbridge-suite`，并确保 `/opt/ros/humble/setup.bash` 可用。
- 项目目录执行 `npm ci`。模型已提供，不需要额外下载；`npm run model` 可重新生成，`npm run fixtures` 可重新生成动作和映射样例。
- 本机入口使用 `ROS_DOMAIN_ID=29`、`ROS_LOCALHOST_ONLY=1`。浏览器必须支持 WebGL2。
- 本地字体有系统回退；没有 Google Fonts 网络连接也可使用全部功能。

端口：前端 5173、rosbridge 9090、MQTT TCP 1883、MQTT WebSocket/健康检查 9001、启动器控制 5273。演示不提供生产鉴权或 TLS，不应直接公开这些控制端口。

本作品对应用户指定的五类核心能力，并参考公开 JD 转载。并未宣称完整实现岗位要求中的训练平台、真机调试、Next.js、Tailwind 或 Shadcn；当前技术栈和未覆盖部分已在岗位对照文档中说明。
