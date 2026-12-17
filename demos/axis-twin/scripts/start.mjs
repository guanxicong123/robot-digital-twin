import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
if (!existsSync("node_modules/vite/bin/vite.js"))
  throw new Error("Dependencies missing: run npm ci first.");
const probe = (port) =>
  new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
    socket.setTimeout(800, () => {
      socket.destroy();
      resolve(false);
    });
  });
const ports = [5173, 9090, 9001, 1883, 5273];
const busy = await Promise.all(ports.map(probe));
if (busy.some(Boolean)) {
  console.error(
    "Ports already in use: " + ports.filter((_, i) => busy[i]).join(", "),
  );
  console.error(
    "If AXIS TWIN is already running, open http://127.0.0.1:5173 ; use npm run stop before restarting.",
  );
  process.exit(1);
}
mkdirSync("logs", { recursive: true });
let linuxRoot = root;
if (process.platform === "win32")
  linuxRoot = execFileSync(
    "wsl.exe",
    [
      "-d",
      "Ubuntu-22.04",
      "--exec",
      "wslpath",
      "-a",
      root.replaceAll("\\", "/"),
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  ).trim();
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
const script = `source /opt/ros/humble/setup.bash; export ROS_DOMAIN_ID=29 ROS_LOCALHOST_ONLY=1; echo $$ > ${quote(linuxRoot + "/logs/ros-supervisor.pid")}; exec ros2 launch ${quote(linuxRoot + "/ros/bringup.launch.py")}`;
const children = [];
let shuttingDown = false;
function run(label, command, args) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.push(child);
  child.stdout.on("data", (data) => process.stdout.write(`[${label}] ${data}`));
  child.stderr.on("data", (data) => process.stderr.write(`[${label}] ${data}`));
  child.on("error", (e) => {
    console.error(`${label}: ${e.message}`);
    shutdown(1);
  });
  child.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`${label} exited (${code})`);
      shutdown(code || 1);
    }
  });
  return child;
}
const control = createServer((req, res) => {
  if (req.method === "POST" && req.url === "/stop") {
    res.end("Stopping AXIS TWIN");
    shutdown(0);
  } else {
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        service: "axis-twin-supervisor",
        root,
        pid: process.pid,
      }),
    );
  }
});
control.listen(5273, "127.0.0.1");
run(
  "ROS",
  process.platform === "win32" ? "wsl.exe" : "bash",
  process.platform === "win32"
    ? ["-d", "Ubuntu-22.04", "--exec", "bash", "-c", script]
    : ["-c", script],
);
run("MQTT", process.execPath, ["server/gateway.mjs"]);
run("WEB", process.execPath, [
  "node_modules/vite/bin/vite.js",
  "--host",
  "127.0.0.1",
  "--port",
  "5173",
  "--strictPort",
]);
console.log(
  "\nAXIS TWIN → http://127.0.0.1:5173\nCtrl+C stops this demo only.\n",
);
async function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  // Signal the exact Linux launch process, allowing ROS Launch to stop its children.
  const stopCode = `import os,signal,pathlib; p=pathlib.Path(${JSON.stringify(linuxRoot + "/logs/ros-supervisor.pid")}); pid=int(p.read_text()) if p.exists() else 0; c=pathlib.Path('/proc/'+str(pid)+'/cmdline'); valid=pid>1 and c.exists() and ${JSON.stringify(linuxRoot + "/ros/bringup.launch.py")} in c.read_bytes().decode(errors='replace'); os.kill(pid,signal.SIGINT) if valid else None`;
  try {
    if (process.platform === "win32")
      await new Promise((resolve) => {
        const p = spawn(
          "wsl.exe",
          ["-d", "Ubuntu-22.04", "--exec", "python3", "-c", stopCode],
          { stdio: "ignore", windowsHide: true },
        );
        p.on("exit", resolve);
        p.on("error", resolve);
      });
    else execFileSync("python3", ["-c", stopCode]);
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 2000));
  for (const child of children) if (child.exitCode === null) child.kill();
  control.close();
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
