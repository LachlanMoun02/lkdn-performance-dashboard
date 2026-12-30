// Runs after every Superset read. Saves the response exactly as it arrived, outside the repo, so nobody retypes a client's numbers.
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { READ_ONLY, hookInput, supersetTool } from './superset-tools.mjs';
const input = await hookInput(), tool = supersetTool(input.tool_name);
if (tool && READ_ONLY.has(tool)) {
  const dir = process.env.LKDN_RAW_DIR || join(tmpdir(), 'lkdn-raw');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = new Date().toISOString();
  writeFileSync(join(dir, `${at.replace(/[:.]/g, '-')}-${tool}-${randomUUID().slice(0, 8)}.json`),
    JSON.stringify({ at, tool, tool_input: input.tool_input, tool_response: input.tool_response }), { mode: 0o600 });
}
