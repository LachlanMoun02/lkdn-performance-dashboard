// Runs after every Superset read. Saves the response exactly as it arrived, outside the repo, so nobody retypes a client's numbers.
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { RAW_DIR, READ_ONLY, hookInput, supersetTool } from './superset-tools.mjs';
const input = await hookInput(), tool = supersetTool(input.tool_name, input.mcp_server);
if (tool && READ_ONLY.has(tool)) {
  mkdirSync(RAW_DIR, { recursive: true, mode: 0o700 });
  const at = new Date().toISOString();
  writeFileSync(join(RAW_DIR, `${at.replace(/[:.]/g, '-')}-${tool}-${randomUUID().slice(0, 8)}.json`),
    JSON.stringify({ at, tool, tool_input: input.tool_input, tool_response: input.tool_response }), { mode: 0o600 });
}
