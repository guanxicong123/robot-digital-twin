try {
  const response = await fetch("http://127.0.0.1:5273");
  const info = await response.json();
  if (info.service !== "axis-twin-supervisor")
    throw new Error("Unexpected process at supervisor port");
  const stopped = await fetch("http://127.0.0.1:5273/stop", { method: "POST" });
  console.log(await stopped.text());
} catch (error) {
  console.error("No AXIS TWIN supervisor is running. " + error.message);
  process.exitCode = 1;
}
