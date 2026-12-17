# Robot Digital Twin

工业级 3D、机器人可视化与数字孪生的学习实践仓库。每个 demo 放在独立目录中，包含源码、运行说明和技术文档，便于逐步积累、复现与展示。

## 项目目录

| 项目 | 内容 | 主要技术 | 入口 |
| --- | --- | --- | --- |
| **AXIS TWIN** | 六轴机械臂数字孪生：模型加载、关节映射、动作解析、轨迹回放与实时通信 | React、TypeScript、three.js、ROS 2 Humble、rosbridge、MQTT | [项目说明](demos/axis-twin/README.md) · [演示步骤](demos/axis-twin/docs/DEMO.md) |

### AXIS TWIN 预览

![AXIS TWIN 六轴机械臂数字孪生工作台](demos/axis-twin/docs/assets/desktop.png)

已实现 GLB 模型导入、六轴关节映射、动作数据校验、本地时间轴回放、遥测录制，以及 ROS WebSocket / MQTT 双向仿真链路。设备是原创机械臂的位置仿真，具体能力与边界见 [项目文档](demos/axis-twin/README.md)。

## 仓库结构

```text
robot-digital-twin/
├── README.md                 # 仓库介绍与 demo 目录
└── demos/
    └── axis-twin/            # 六轴机械臂数字孪生
        ├── README.md         # 环境要求、启动与验证
        ├── src/              # React / three.js 前端
        ├── public/           # 模型、动作与映射样例
        ├── ros/              # ROS 2 仿真与 Launch
        ├── server/           # MQTT Broker 与 ROS 网关
        ├── scripts/          # 启停与验收脚本
        ├── tests/            # 单元测试
        └── docs/             # 架构、演示、能力对照与验收记录
```

## 快速开始

```bash
git clone https://github.com/guanxicong123/robot-digital-twin.git
cd robot-digital-twin/demos/axis-twin
npm ci
npm start
```

打开 **http://127.0.0.1:5173**。运行前需要 Node.js ≥22.19 和 ROS 2 Humble 环境；Windows 使用 WSL2 Ubuntu 22.04，并安装 `ros-humble-rosbridge-suite`。完整准备步骤见 [AXIS TWIN README](demos/axis-twin/README.md#新机器准备)。

各 demo 独立安装依赖、运行和验证，请进入对应项目目录执行命令。运行日志、依赖缓存和构建产物不纳入版本管理。

## 添加后续 demo

1. 在 `demos/<demo-name>/` 下新建项目，目录使用小写英文与短横线命名。
2. 为项目提供独立 README，说明目标、技术栈、环境要求、启动方式与实现边界。
3. 将模型、样例和演示截图放入项目内，文档使用相对路径引用。
4. 在本页“项目目录”中增加一行入口。

每个 demo 的授权范围见项目内 LICENSE；AXIS TWIN 源码与原创示例模型使用 MIT License。
