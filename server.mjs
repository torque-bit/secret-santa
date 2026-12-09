import { createServer } from 'node:http';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const token = () => randomBytes(24).toString('base64url');
const fail = (status, message) => Object.assign(new Error(message), { status });
const clean = (s) => typeof s === 'string' ? s.trim() : '';

// Fisher-Yates shuffle with rejection: a uniformly random permutation with no self-matches.
export function derangement(ids) {
  if (ids.length < 2) throw new Error('At least two participants required.');
  for (;;) {
    const out = [...ids];
    for (let i = out.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    if (out.every((id, i) => id !== ids[i])) return out;
  }
}

export function fileStore(path) {
  mkdirSync(dirname(path), { recursive: true });
  let records = {};
  try { records = JSON.parse(readFileSync(path, 'utf8')); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  function persist(next) {
    const tmp = `${path}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(tmp, path);
    records = next;
  }
  // Single Node process only. No await between revision check and atomic file replacement.
  return {
    async insert(e) { persist({ ...records, [e._id]: structuredClone(e) }); },
    async get(id) { return structuredClone(records[id] ?? null); },
    async replace(e, revision) {
      if (records[e._id]?.revision !== revision) return false;
      persist({ ...records, [e._id]: structuredClone(e) });
      return true;
    },
  };
}

export async function mongoStore(uri) {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(uri);
  await client.connect();
  const events = client.db(process.env.MONGODB_DB || 'secret_santa').collection('events');
  return {
    async insert(e) { await events.insertOne(e); },
    async get(id) { return events.findOne({ _id: id }); },
    async replace(e, revision) {
      const result = await events.replaceOne({ _id: e._id, revision }, e);
      return result.modifiedCount === 1;
    },
    async close() { await client.close(); },
  };
}

function newEvent(body) {
  const title = clean(body.title);
  const names = Array.isArray(body.names) ? body.names.map(clean).filter(Boolean) : [];
  if (!title || title.length > 80) throw fail(400, 'Enter an event name (1–80 characters).');
  if (names.length < 2 || names.length > 40) throw fail(400, 'Add between 2 and 40 participants.');
  if (names.some(n => n.length > 60)) throw fail(400, 'Names must be 60 characters or fewer.');
  if (new Set(names.map(n => n.normalize('NFKC').toLowerCase())).size !== names.length) throw fail(400, 'Use distinct display names (e.g. Alex S. and Alex T.).');
  const participants = names.map(name => ({ id: randomUUID(), name, token: token(), revealedAt: null }));
  const assigned = derangement(participants.map(p => p.id));
  participants.forEach((p, i) => { p.recipientId = assigned[i]; });
  return { _id: randomUUID(), title, hostToken: token(), revision: 0, createdAt: new Date().toISOString(), participants };
}
function hostView(e) {
  return { eventId: e._id, title: e.title, participants: e.participants.map(p => ({ id: p.id, name: p.name, token: p.token, revealed: !!p.revealedAt })) };
}
function participant(e, key) {
  const p = e.participants.find(p => p.token === key);
  if (!p) throw fail(403, 'This participant link is invalid.');
  return p;
}
function candidates(e, p) {
  const taken = new Set(e.participants.filter(x => x.revealedAt).map(x => x.recipientId));
  return e.participants.filter(x => x.id !== p.id && !taken.has(x.id)).map(({id,name}) => ({id,name}));
}
function recipient(e, p) {
  const {id, name} = e.participants.find(x => x.id === p.recipientId);
  return {id,name};
}
function playerView(e, p) {
  return { eventId: e._id, title: e.title, name: p.name, candidates: p.revealedAt ? [] : candidates(e, p), recipient: p.revealedAt ? recipient(e,p) : null };
}
async function body(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (Buffer.byteLength(data) > 24_000) throw fail(413, 'Request is too large.');
  }
  try { const value = JSON.parse(data); if (!value || typeof value !== 'object') throw Error(); return value; }
  catch { throw fail(400, 'Invalid JSON.'); }
}
function json(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}
const assets = { '/': ['index.html','text/html; charset=utf-8'], '/index.html':['index.html','text/html; charset=utf-8'], '/app.js':['app.js','text/javascript; charset=utf-8'], '/style.css':['style.css','text/css; charset=utf-8'] };

export function makeServer(store) {
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && assets[path]) {
        const [file, type] = assets[path];
        res.writeHead(200, {'Content-Type':type, 'Cache-Control':'no-store'});
        return res.end(readFileSync(join(root,'public',file)));
      }
      if (req.method === 'POST' && path === '/api/events') {
        const e = newEvent(await body(req));
        await store.insert(e);
        return json(res, 201, {...hostView(e), hostToken:e.hostToken});
      }
      const match = path.match(/^\/api\/events\/([\w-]+)\/(host|player|spin)$/);
      if (!match) throw fail(404, 'Page not found.');
      const [, id, action] = match;
      const key = req.headers.authorization?.replace(/^Bearer /, '');
      if (!key || key.length > 100) throw fail(401, 'Open your private event link first.');
      let e = await store.get(id);
      if (!e) throw fail(404, 'Event not found.');
      if (action === 'host' && req.method === 'GET') {
        if (key !== e.hostToken) throw fail(403, 'This host link is invalid.');
        return json(res, 200, hostView(e));
      }
      if (action === 'player' && req.method === 'GET') return json(res, 200, playerView(e, participant(e,key)));
      if (action === 'spin' && req.method === 'POST') {
        // The whole event is a single record. Compare-and-swap makes each reveal atomic.
        for (let attempt = 0; attempt < 80; attempt++) {
          const p = participant(e,key);
          if (p.revealedAt) return json(res, 200, { ...playerView(e,p), alreadyRevealed:true });
          const before = candidates(e,p);
          const revision = e.revision;
          p.revealedAt = new Date().toISOString();
          e.revision++;
          if (await store.replace(e,revision)) return json(res, 200, { ...playerView(e,p), candidates:before, alreadyRevealed:false });
          e = await store.get(id);
          if (!e) throw fail(404, 'Event not found.');
        }
        throw fail(409, 'The wheel is busy. Please try again.');
      }
      throw fail(405, 'Method not allowed.');
    } catch (err) {
      if (!err.status) console.error(err);
      if (!res.headersSent) json(res, err.status || 500, { error:err.status ? err.message : 'Something went wrong. Please try again.' });
      else res.end();
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const store = process.env.MONGODB_URI ? await mongoStore(process.env.MONGODB_URI) : fileStore(process.env.DATA_FILE || join(root,'data','events.json'));
  const port = Number(process.env.PORT || 3000);
  makeServer(store).listen(port, '0.0.0.0', () => console.log(`Secret Santa running on http://localhost:${port} (${process.env.MONGODB_URI ? 'MongoDB' : 'local JSON'})`));
}
