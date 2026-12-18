import { session } from './api/[[route]].js';

const editorAssets = new Set([
    '/editor', '/editor.html', '/css/pages/editor.css', '/css/demons.css',
    '/assets/demons.png', '/assets/default-player.svg', '/js/editor.js',
    '/js/avatars.js', '/js/content.js', '/js/score.js', '/js/activity.js', '/js/util.js',
    '/js/maintenance.js'
]);
const headers = { 'Cache-Control': 'private, no-store' };
async function maintenance(db) {
    if (!db) return false;
    const query = () => db.prepare("SELECT value FROM site_settings WHERE name = 'maintenance'").first();
    try {
        return (await query())?.value === 1;
    } catch (error) {
        if (!/no such table: (main\.)?site_settings/i.test(error.message)) throw error;
        await db.prepare('CREATE TABLE IF NOT EXISTS site_settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL)').run();
        return (await query())?.value === 1;
    }
}

const notice = `<!doctype html><html lang="en" data-maintenance><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Maintenance · OneMoreFunk</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#090a0c;color:#f6f7fb;font:16px/1.55 system-ui;min-height:100svh;display:grid;place-items:center;padding:20px}
main{width:min(100%,34rem);padding:clamp(22px,6vw,44px);background:#131519;border:1px solid #373c43;border-radius:20px}
b{color:#b4fa15;font-size:1.4rem;font-style:italic}h1{font-size:clamp(2rem,7vw,3rem);line-height:1.08;letter-spacing:-.04em;margin:28px 0 12px}
p{color:#c5cbd4;margin:0 0 28px}a{display:inline-block;background:#b4fa15;color:#0b1002;font-weight:750;text-decoration:none;padding:12px 20px;border-radius:9px}
</style><script defer src="/js/maintenance.js"></script></head>
<body><main><b>OneMoreFunk</b><h1>Under maintenance</h1><p>The list is temporarily offline. This page will refresh when it’s back.</p><a href="/editor">Developer editor →</a></main></body></html>`;

export async function onRequest({ request, env, next }) {
    const path = new URL(request.url).pathname;
    const read = request.method === 'GET' || request.method === 'HEAD';
    if (read && editorAssets.has(path)) return next();
    const api = path.startsWith('/api/');
    const status = path === '/api/maintenance' && request.method === 'GET';
    if (api && !status && !(path === '/api/records' && request.method === 'POST')) return next();
    let enabled;
    try {
        enabled = await maintenance(env.RECORDS_DB);
    } catch {
        return Response.json({ error: 'Site status unavailable.' }, { status: 503, headers });
    }
    if (status) return Response.json({ maintenance: enabled }, { headers });
    if (enabled) {
        if (read && /^\/data\/[A-Za-z0-9_.%~-]+\.json$/.test(path) && await session(request, env)) {
            const result = await next();
            const response = new Response(result.body, result);
            response.headers.set('Cache-Control', 'private, no-store');
            return response;
        }
        const options = { status:503, headers:{...headers, 'Retry-After':'30'} };
        if (api || path.startsWith('/data/')) return Response.json({error:'Under maintenance. Please try again later.'}, options);
        return new Response(request.method === 'HEAD' ? null : notice, {
            ...options, headers:{...options.headers, 'Content-Type':'text/html; charset=utf-8'}
        });
    }
    const result = await next();
    const response = new Response(result.body, result);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
}
