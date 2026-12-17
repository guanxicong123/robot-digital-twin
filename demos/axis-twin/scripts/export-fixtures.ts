import { mkdir, writeFile } from "node:fs/promises";
import { JOINTS, PICK_PLACE, INSPECT } from "../src/domain.ts";
await mkdir("public/actions", { recursive: true });
for (const [name, motion] of [
  ["pick-place", PICK_PLACE],
  ["inspection", INSPECT],
] as const)
  await writeFile(
    `public/actions/${name}.json`,
    JSON.stringify(
      {
        name: motion.name,
        unit: "rad",
        joint_names: motion.joint_names,
        points: motion.points,
      },
      null,
      2,
    ),
  );
await writeFile("public/joint-mapping.json", JSON.stringify(JOINTS, null, 2));
