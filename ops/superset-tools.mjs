// The only Superset tools this project may use. All of them read. Anything new stays blocked until it is reviewed and added.
export const READ_ONLY = new Set([
  'list_clients', 'get_roster_summary', 'get_client_profile', 'get_client_details', 'get_client_program', 'get_client_schedule', 'get_client_calendar',
  'get_client_workouts', 'get_client_exercise_history', 'get_client_max_lifts', 'get_client_habits', 'get_client_recovery', 'get_client_checkins',
  'get_client_sessions', 'list_upcoming_sessions',
]);
// The connector is named by ID on this Mac and by name in the cloud.
export function supersetTool(name) {
  const m = String(name ?? '').match(/^mcp__(.+?)__(.+)$/);
  return m && (/superset/i.test(m[1]) || m[1] === 'a25e0262-cd40-4efb-9c6e-7d9af8b86f49') ? m[2] : null;
}
export async function hookInput() {
  let s = '';
  for await (const chunk of process.stdin) s += chunk;
  return JSON.parse(s);
}
