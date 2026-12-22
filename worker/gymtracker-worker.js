// Relais GymTracker : l'app dépose un résumé, le widget le lit.
// Prérequis : un namespace KV lié sous le nom GYM.
// Aucun secret dans ce code : le token d'écriture est généré par l'app.
//   token de lecture = SHA-256("read:" + token d'écriture)  (non inversible)
// Trust on first use : le premier écrivain devient le seul autorisé.
// Pour réappairer : supprimer la clé "owner" dans le KV.

const ORIGIN = 'https://piloumzz.github.io';
const MAX_BYTES = 4096;
const CORS = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'PUT',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Cache-Control': 'no-store',
};

const reply = (status, body) =>
  new Response(body || null, { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/summary') return reply(404);
    if (request.method === 'OPTIONS') return reply(204);
    const m = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization') || '');
    if (!m) return reply(401);
    const owner = await env.GYM.get('owner');

    if (request.method === 'GET') {
      if (!owner || (await sha256(m[1])) !== owner) return reply(403);
      return reply(200, await env.GYM.get('summary'));
    }

    if (request.method === 'PUT') {
      const id = await sha256(await sha256('read:' + m[1]));
      if (owner && id !== owner) return reply(403);
      const body = await request.text();
      if (body.length > MAX_BYTES) return reply(413);
      try {
        if (JSON.parse(body).v !== 1) return reply(400);
      } catch (e) {
        return reply(400);
      }
      if (!owner) await env.GYM.put('owner', id);
      await env.GYM.put('summary', body);
      return reply(204);
    }
    return reply(405);
  },
};
