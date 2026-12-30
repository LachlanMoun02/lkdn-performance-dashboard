// Runs before every connector call. Blocks any Superset tool that isn't on the read-only list.
import { READ_ONLY, hookInput, supersetTool } from './superset-tools.mjs';
try {
  const tool = supersetTool((await hookInput()).tool_name);
  if (tool && !READ_ONLY.has(tool)) {
    console.error(`Blocked: ${tool} is not on this project's read-only Superset list (ops/superset-tools.mjs).`);
    process.exit(2);
  }
} catch (e) { console.error(`Blocked: the Superset check could not run (${e.message}).`); process.exit(2); }
