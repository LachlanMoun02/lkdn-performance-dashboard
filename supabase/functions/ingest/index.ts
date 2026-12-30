// The only way synced data gets into the database. Returns only counts and your own thresholds and dates.
// Callers need INGEST_TOKEN, which can do nothing except call this function.
const URL_ = Deno.env.get('SUPABASE_URL')!;
const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const KEY = secretKeys.default ?? Object.values(secretKeys)[0] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const TOKEN = Deno.env.get('INGEST_TOKEN') ?? '';
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function same(a: string, b: string) { // compares every byte, so timing gives nothing away
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}

Deno.serve(async (req) => {
  if (TOKEN.length < 32) return reply(500, { error: 'INGEST_TOKEN is not set' });
  if (!(await same(req.headers.get('x-ingest-token') ?? '', TOKEN))) return reply(401, { error: 'not allowed' });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });
  const { op, p } = await req.json().catch(() => ({}));
  if (!['start', 'client', 'finish'].includes(op) || typeof p !== 'object' || !p) return reply(400, { error: 'bad request' });
  const headers: Record<string, string> = { apikey: KEY, 'content-type': 'application/json' };
  if (!KEY.startsWith('sb_')) headers.authorization = `Bearer ${KEY}`; // older projects
  const res = await fetch(`${URL_}/rest/v1/rpc/ingest`, { method: 'POST', headers, body: JSON.stringify({ op, p }) });
  if (res.ok) return reply(200, await res.json());
  const e = await res.json().catch(() => ({}));
  return reply(422, { error: 'the database refused it, nothing was changed', code: e.code ?? res.status }); // the full message could quote a client's row
});
