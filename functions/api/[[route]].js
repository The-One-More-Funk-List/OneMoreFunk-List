const repo = '/repos/The-One-More-Funk-List/OneMoreFunk-List';
const encoder = new TextEncoder();
const cookieName = '__Host-omfl-editor';
const sessionSeconds = 8 * 60 * 60;

function json(data, status = 200, extra = {}) {
    return Response.json(data, {
        status,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }
    });
}

function cookie(value, age) {
    return cookieName + '=' + value + '; Path=/; Max-Age=' + age +
        '; HttpOnly; Secure; SameSite=Strict';
}

async function digest(value) {
    const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
    return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function equalSecret(input, expected) {
    const a = await digest(input);
    const b = await digest(expected);
    let difference = 0;
    for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return difference === 0;
}

function configured(env) {
    return Boolean(env.RECORDS_DB && env.DEV_USERNAME && env.DEV_PASSWORD && env.GITHUB_WRITE_TOKEN);
}

async function readJson(request, limit) {
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
        throw new Error('Send a JSON request.');
    }
    const reader = request.body?.getReader();
    if (!reader) throw new Error('Request data is missing.');
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
            await reader.cancel();
            throw new Error('Request is too large.');
        }
        text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
}

async function countAttempt(env, request, purpose, windowSeconds) {
    const now = Math.floor(Date.now() / 1000);
    const bucket = Math.floor(now / windowSeconds);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const key = await digest(env.DEV_PASSWORD + '\u0000' + purpose + '\u0000' + ip);
    const row = await env.RECORDS_DB.prepare(
        'INSERT INTO limits (key, bucket, expires, count) VALUES (?, ?, ?, 1) ' +
        'ON CONFLICT(key, bucket) DO UPDATE SET count = count + 1 RETURNING count'
    ).bind(key, bucket, (bucket + 1) * windowSeconds).first();
    return { count: row.count, key, bucket, retryAfter: (bucket + 1) * windowSeconds - now };
}

export async function session(request, env) {
    const value = request.headers.get('Cookie')?.split(';').map((item) => item.trim())
        .find((item) => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    if (!value || !/^[a-f0-9]{64}$/.test(value)) return;
    const hash = await digest(env.DEV_PASSWORD + '\u0000' + value);
    const row = await env.RECORDS_DB.prepare('SELECT 1 FROM sessions WHERE id = ? AND expires > ?')
        .bind(hash, Math.floor(Date.now() / 1000)).first();
    if (row) return hash;
}

async function login(request, env) {
    if (await session(request, env)) return json({ ok: true });
    const attempt = await countAttempt(env, request, 'login', 900);
    if (attempt.count > 8) {
        const minutes = Math.ceil(attempt.retryAfter / 60);
        const wait = minutes === 1 ? '1 minute' : minutes + ' minutes';
        return json({ error: 'Too many attempts. Try again in ' + wait + '.' }, 429,
            { 'Retry-After': String(attempt.retryAfter) });
    }
    const body = await readJson(request, 2048);
    if (typeof body?.username !== 'string' || typeof body?.password !== 'string' ||
        body.username.length > 128 || body.password.length > 256) {
        return json({ error: 'Invalid username or password.' }, 401);
    }
    const [usernameMatches, passwordMatches] = await Promise.all([
        equalSecret(body.username, env.DEV_USERNAME), equalSecret(body.password, env.DEV_PASSWORD)
    ]);
    if (!usernameMatches || !passwordMatches) return json({ error: 'Invalid username or password.' }, 401);
    const value = [...crypto.getRandomValues(new Uint8Array(32))]
        .map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const now = Math.floor(Date.now() / 1000);
    await env.RECORDS_DB.batch([
        env.RECORDS_DB.prepare('DELETE FROM sessions WHERE expires <= ?').bind(now),
        env.RECORDS_DB.prepare('DELETE FROM limits WHERE expires <= ?').bind(now),
        env.RECORDS_DB.prepare('DELETE FROM limits WHERE key = ? AND bucket = ?').bind(attempt.key, attempt.bucket),
        env.RECORDS_DB.prepare('INSERT INTO sessions (id, expires) VALUES (?, ?)')
            .bind(await digest(env.DEV_PASSWORD + '\u0000' + value), now + sessionSeconds)
    ]);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(value, sessionSeconds) });
}

function requiredText(value, label, limit) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
        throw new Error('Enter a valid ' + label + '.');
    }
    return value.trim();
}

async function submit(request, env) {
    const attempt = await countAttempt(env, request, 'submission', 3600);
    if (attempt.count > 12) return json({ error: 'Submission limit reached. Try again later.' }, 429);
    const body = await readJson(request, 8192);
    const player = requiredText(body?.player, 'player name', 80);
    const level = requiredText(body.level, 'level name', 120);
    const percent = body.percent;
    if (!Number.isInteger(percent) || percent < 1 || percent > 100) throw new Error('Enter a completion percentage from 1 to 100.');
    const proof = body.proof == null || body.proof === '' ? '' : requiredText(body.proof, 'proof URL', 600);
    if (proof && new URL(proof).protocol !== 'https:') throw new Error('Proof must use an HTTPS URL.');
    const hz = body.hz ?? null;
    if (hz !== null && (!Number.isInteger(hz) || hz < 1 || hz > 10000)) throw new Error('Enter a valid refresh rate.');
    const notes = body.notes == null || body.notes === '' ? '' : requiredText(body.notes, 'note', 1000);
    const id = crypto.randomUUID();
    await env.RECORDS_DB.prepare(
        'INSERT INTO submissions (id, player, level, percent, proof, hz, mobile, notes, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(id, player, level, percent, proof, hz, Number(body.mobile === true), notes, Date.now()).run();
    return json({ ok: true, id }, 201);
}

function allowedGitHubPath(path, method) {
    if (method === 'GET') {
        return path === '/git/ref/heads/main' ||
            /^\/git\/commits\/[a-f0-9]{40}$/.test(path) ||
            /^\/contents\/data\/[A-Za-z0-9_.%~-]+\.json\?ref=[a-f0-9]{40}$/.test(path);
    }
    if (method === 'POST') return path === '/git/trees' || path === '/git/commits';
    return method === 'PATCH' && path === '/git/refs/heads/main';
}

async function github(request, env, url) {
    const path = url.searchParams.get('path');
    const method = request.method;
    if (!path || !allowedGitHubPath(path, method)) return json({ error: 'This GitHub operation is unavailable.' }, 400);
    const body = method === 'GET' ? undefined : await readJson(request, 4000000);
    if (path === '/git/trees' && (!Array.isArray(body?.tree) || body.tree.some((entry) =>
        !/^data\/[A-Za-z0-9_. -]+\.json$/.test(entry?.path) || entry.mode !== '100644' || entry.type !== 'blob'))) {
        return json({ error: 'Only level data can be changed through the editor.' }, 400);
    }
    if (method === 'PATCH' && body?.force !== false) return json({ error: 'Force updates are unavailable.' }, 400);
    const token = env.GITHUB_WRITE_TOKEN.trim().replace(/^Bearer\s+/i, '');
    const tokenUsable = /^[A-Za-z0-9_]+$/.test(token);
    if (!tokenUsable && method !== 'GET') {
        return json({ error: 'The saved GitHub token is malformed. Update GITHUB_WRITE_TOKEN in Cloudflare.' }, 503);
    }

    function upstreamRequest(authenticate) {
        const headers = {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'OneMoreFunkList-Editor'
        };
        if (authenticate) headers.Authorization = 'Bearer ' + token;
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        return fetch('https://api.github.com' + repo + path, {
            method,
            redirect: 'manual',
            headers,
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
    }

    let upstream;
    try {
        if (tokenUsable) upstream = await upstreamRequest(true);
    } catch {
        if (method !== 'GET') return json({ error: 'The editor could not reach GitHub. Try saving again.' }, 502);
    }
    if (method === 'GET' && (!upstream || [401, 403, 404].includes(upstream.status))) {
        try {
            upstream = await upstreamRequest(false);
        } catch {
            return json({ error: 'The editor could not load the rankings from GitHub. Try again.' }, 502);
        }
    }
    if (method !== 'GET' && [401, 403, 404].includes(upstream.status)) {
        return json({ error: 'GitHub refused the save. Check that GITHUB_WRITE_TOKEN is active and has Contents write access to OneMoreFunk-List.' }, 502);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
        return json({ error: 'GitHub redirected the repository request. Check the repository configuration.' }, 502);
    }
    const data = await upstream.json().catch(() => null);
    if (!data) return json({ error: 'GitHub returned an unexpected response. Try again.' }, 502);
    return json(upstream.ok ? data : { error: data.message || 'GitHub rejected the operation.' }, upstream.status);
}

async function announce(request, env) {
    if (!env.DISCORD_WEBHOOK_URL) return json({ error: 'Discord secret is not configured.' }, 503);
    const url = new URL(env.DISCORD_WEBHOOK_URL.trim());
    if (url.protocol !== 'https:' || !['discord.com', 'discordapp.com'].includes(url.hostname) ||
        !/^\/api\/webhooks\/\d+\/[\w-]+$/.test(url.pathname) || url.username || url.password)
        return json({ error: 'Invalid Discord webhook configuration.' }, 503);
    // Use the canonical host directly; legacy discordapp.com redirects POST requests.
    url.hostname = 'discord.com';
    url.searchParams.set('wait', 'true');
    const body = await readJson(request, 200000);
    if (!Array.isArray(body?.events) || body.events.length > 500) return json({ error: 'Invalid activity.' }, 400);
    const embeds = [];
    for (const e of body.events) {
        const name = String(e.name ?? '').slice(0, 120), user = String(e.user ?? '').slice(0, 80);
        const category = e.challenge === true ? 'Challenge' : 'Demon';
        let title, description;
        switch (e.type) {
            case 'completion': title = '🏆 Level completed'; description = user + ' beat ' + name + '!'; break;
            case 'progress': title = '📈 New progress'; description = user + ' reached ' + Number(e.percent) + '% on ' + name + '.'; break;
            case 'pack': title = '📦 Pack completed'; description = user + ' completed ' + name + ' and earned ' + Number(e.bonus) + ' bonus points.'; break;
            case 'level-added': title = '🆕 Level added'; description = name + ' was placed at #' + Number(e.to) + '.'; break;
            case 'level-moved': title = '🔀 Ranking change'; description = name + ' moved from #' + Number(e.from) + ' to #' + Number(e.to) + '.'; break;
            default: continue;
        }
        embeds.push({ title: category + ' · ' + title, description, color: e.challenge === true ? 0x9b59b6 : 0xe74c3c,
            url: 'https://onemorefunk-list.pages.dev/#/activity' + (e.challenge === true ? '?list=challenges' : ''),
            footer: { text: 'One More Funk List' } });
    }
    let sent = 0;
    for (let i = 0; i < embeds.length; i += 10) {
        const batch = embeds.slice(i, i + 10);
        try {
            const response = await fetch(url.href, { method: 'POST', redirect: 'manual',
                headers: { 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://onemorefunk-list.pages.dev, 1.0)' },
                body: JSON.stringify({ embeds: batch, allowed_mentions: { parse: [] } }) });
            if (!response.ok) return json({ error: 'Discord rejected announcements (' + response.status + '). Sent ' + sent + '.' }, 502);
            sent += batch.length;
         } catch (error) {
            const detail = String(error?.message || '').replace(/https?:\/\/[^\s"'<>]+/gi, '[redacted URL]').replace(/[\w-]{20,}/g, '[redacted]').slice(0, 180);
            return json({ error: 'Discord connection failed (v4): ' + detail + '. Sent ' + sent + '.' }, 502);
        }
    }
    return json({ sent });
}

export async function onRequest({ request, env }) {
    const url = new URL(request.url);
    const route = url.pathname;
    const method = request.method;
    if (route === '/api/status' && method === 'GET') return json({ enabled: configured(env) });
    if (!configured(env)) return json({ error: 'This service is awaiting setup.' }, 503);
    if (method !== 'GET' && request.headers.get('Origin') !== url.origin) {
        return json({ error: 'This request must come from the site.' }, 403);
    }
    try {
        if (route === '/api/login' && method === 'POST') return await login(request, env);
        if (route === '/api/records' && method === 'POST') return await submit(request, env);

        const id = await session(request, env);
        if (route === '/api/session' && method === 'GET') return json({ signedIn: Boolean(id) });
        if (!id) return json({ error: 'Sign in to the developer editor.' }, 401);

        if (route === '/api/maintenance' && method === 'PATCH') {
            const body = await readJson(request, 256);
            if (typeof body?.maintenance !== 'boolean') return json({ error: 'Choose on or off.' }, 400);
            await env.RECORDS_DB.batch([
                env.RECORDS_DB.prepare('CREATE TABLE IF NOT EXISTS site_settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL)'),
                env.RECORDS_DB.prepare("INSERT OR REPLACE INTO site_settings (name, value) VALUES ('maintenance', ?)").bind(Number(body.maintenance))
            ]);
            return json({ maintenance: body.maintenance });
        }
        if (route === '/api/logout' && method === 'POST') {
            await env.RECORDS_DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();
            return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
        }
        if (route === '/api/discord' && method === 'POST') return await announce(request, env);
        if (route === '/api/github') return await github(request, env, url);
        if (route === '/api/records' && method === 'GET') {
            const { results } = await env.RECORDS_DB.prepare(
                'SELECT id, player, level, percent, proof, hz, mobile, notes, created FROM submissions WHERE reviewed = ? ORDER BY created DESC LIMIT 100'
            ).bind(url.searchParams.get('view') === 'denied' ? 2 : 0).all();
            return json({ records: results });
        }
        if (route === '/api/records' && method === 'PATCH') {
            const body = await readJson(request, 1024);
            if (typeof body?.id !== 'string' || !/^[a-f0-9-]{36}$/.test(body.id)) {
                return json({ error: 'Invalid submission ID.' }, 400);
            }
            if (body.action !== undefined && !['review', 'deny'].includes(body.action)) {
                return json({ error: 'Invalid submission action.' }, 400);
            }
            const result = await env.RECORDS_DB.prepare('UPDATE submissions SET reviewed = ? WHERE id = ? AND reviewed = 0')
                .bind(body.action === 'deny' ? 2 : 1, body.id).run();
            if (!result.meta.changes) return json({ error: 'This submission is no longer pending.' }, 409);
            return json({ ok: true });
        }
        return json({ error: 'This endpoint is unavailable.' }, 404);
    } catch (error) {
        if (error instanceof SyntaxError || error instanceof TypeError ||
            /^(Enter |Proof |Send |Request )/.test(error.message)) {
            return json({ error: error instanceof TypeError ? 'Check the submitted values and try again.' : error.message }, 400);
        }
        return json({ error: 'The server could not complete the request.' }, 500);
    }
}
