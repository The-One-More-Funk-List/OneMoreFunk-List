import { fetchList } from './content.js';

const repo = '/repos/The-One-More-Funk-List/OneMoreFunk-List';
const branch = 'main';
const $ = (id) => document.getElementById(id);
const connect = $('connect');
const workspace = $('workspace');
const select = $('level');
const rank = $('rank');
const records = $('records');
const playerNames = new Map();
const playerKey = (name) => name.trim().toLowerCase();
let playersRequest;
let token, head, order, selected, level;
let busy = false;
let dirty = false;

async function github(path, method = 'GET', body) {
    const response = await fetch('https://api.github.com' + path, {
        method,
        redirect: 'error',
        cache: 'no-store',
        headers: {
            Authorization: 'Bearer ' + token,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || 'GitHub returned HTTP ' + response.status + '.');
    }
    return response.json();
}

function status(message) {
    $('status').textContent = message;
}

async function run(work) {
    if (busy) return;
    busy = true;
    connect.querySelector('button').disabled = true;
    $('fields').disabled = true;
    $('disconnect').disabled = true;
    try {
        await work();
    } catch (error) {
        status(error.message);
    } finally {
        busy = false;
        connect.querySelector('button').disabled = false;
        $('fields').disabled = false;
        $('disconnect').disabled = false;
    }
}

async function readJson(path, ref) {
    const file = await github(repo + '/contents/data/' + encodeURIComponent(path) + '?ref=' + ref);
    return JSON.parse(new TextDecoder().decode(
        Uint8Array.from(atob(file.content), (character) => character.charCodeAt(0))
    ));
}

function rememberPlayers(levels) {
    for (const { verifier, records } of levels) {
        for (const name of [verifier, ...records.map((record) => record.user)]) {
            if (typeof name === 'string' && playerKey(name)) {
                playerNames.set(playerKey(name), name);
            }
        }
    }
    $('players').replaceChildren(...[...playerNames.values()]
        .sort((a, b) => a.localeCompare(b))
        .map((name) => new Option(name, name)));
}

function bestRecords(records) {
    const best = new Map();
    for (const record of records) {
        const key = playerKey(record.user);
        if (!best.has(key) || Number(record.percent) > Number(best.get(key).percent)) {
            best.set(key, record);
        }
    }
    return best;
}

function renderRecords() {
    records.replaceChildren();
    bestRecords(level.records).forEach(addRecord);
}

function addRecord(record) {
    const row = $('record').content.firstElementChild.cloneNode(true);
    row.original = record;
    record ??= {};
    const player = row.querySelector('[name=user]');
    player.value = record.user ?? '';
    player.readOnly = Boolean(row.original);
    row.querySelector('[name=percent]').value = record.percent ?? '';
    row.querySelector('[name=link]').value = record.link ?? '';
    row.querySelector('[name=hz]').value = record.hz ?? '';
    row.querySelector('[name=mobile]').checked = Boolean(record.mobile);
    row.querySelector('button').onclick = () => {
        row.remove();
        dirty = true;
    };
    records.append(row);
}

async function loadLevel(path, ref) {
    const data = await readJson(path + '.json', ref);
    if (!Array.isArray(data.records)) throw new Error('This level has an invalid records list.');
    level = data;
    selected = path;
    select.value = path;
    rank.value = order.indexOf(path) + 1;
    rememberPlayers([data]);
    renderRecords();
    dirty = false;
}

connect.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
        token = $('token').value.trim();
        $('token').value = '';
        status('Checking GitHub access…');
        try {
            const repository = await github(repo);
            if (!repository.permissions?.push) {
                throw new Error('Your GitHub account needs write access to OneMoreFunk-List.');
            }
            head = (await github(repo + '/git/ref/heads/' + branch)).object.sha;
            order = await readJson('_list.json', head);
            if (!Array.isArray(order) || !order.length ||
                order.some((path) => typeof path !== 'string' || !path || path.includes('/')) ||
                new Set(order).size !== order.length) {
                throw new Error('The ranking file is invalid.');
            }
            select.replaceChildren(...order.map((path) => new Option(path, path)));
            rank.max = order.length;
            await loadLevel(order[0], head);
            connect.hidden = true;
            workspace.hidden = false;
            status('Connected to GitHub.');
            playersRequest ??= fetchList()
                .then((list) => rememberPlayers((list ?? []).flatMap(([level]) => level ? [level] : [])))
                .catch(() => { playersRequest = undefined; });
        } catch (error) {
            token = undefined;
            throw error;
        }
    });
};

$('disconnect').onclick = () => {
    if (dirty && !confirm('Discard unsaved changes?')) return;
    token = undefined;
    dirty = false;
    records.replaceChildren();
    workspace.hidden = true;
    connect.hidden = false;
    status('Disconnected.');
};

select.onchange = () => {
    const path = select.value;
    select.value = selected;
    if (dirty && !confirm('Discard unsaved changes?')) return;
    run(async () => {
        status('Loading level…');
        await loadLevel(path, head);
        status('');
    });
};

$('edit').oninput = (event) => {
    if (event.target !== select) dirty = true;
};
$('add').onclick = () => {
    addRecord();
    records.lastElementChild.querySelector('[name=user]').focus();
    dirty = true;
};
window.addEventListener('pagehide', (event) => {
    token = undefined;
    if (event.persisted) {
        workspace.hidden = true;
        connect.hidden = false;
        status('Reconnect to GitHub to continue.');
    }
});

function readRecords() {
    const best = bestRecords(level.records);
    const edits = new Map();
    for (const row of records.children) {
        const user = row.querySelector('[name=user]').value.trim();
        const link = row.querySelector('[name=link]').value.trim();
        const hz = row.querySelector('[name=hz]').valueAsNumber;
        const mobile = row.querySelector('[name=mobile]').checked;
        const percent = row.querySelector('[name=percent]').valueAsNumber;
        if (!user) throw new Error('Enter a player name for every record.');
        if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
            throw new Error('Enter a whole percentage from 1 to 100 for ' + user + '.');
        }
        const key = playerKey(user);
        if (edits.has(key) || (!row.original && best.has(key))) {
            throw new Error('Edit the existing record for ' + user + ' instead of adding a duplicate.');
        }
        if (level.records.some((record) => record !== row.original &&
            playerKey(record.user) === key && Number(record.percent) > percent)) {
            throw new Error(user + ' has another saved record above ' + percent + '%.');
        }
        if (link && !['https:', 'http:'].includes(new URL(link).protocol)) {
            throw new Error('Proof URLs must begin with https:// or http://.');
        }
        const record = { ...row.original, user: row.original?.user ?? user, percent };
        if (link) record.link = link;
        else delete record.link;
        if (Number.isFinite(hz)) record.hz = hz;
        else delete record.hz;
        if (mobile) record.mobile = true;
        else if (record.mobile) delete record.mobile;
        edits.set(key, record);
    }

    const updated = level.records.flatMap((record) => {
        const key = playerKey(record.user);
        if (best.get(key) !== record) return [record];
        if (!edits.has(key)) return [];
        const edit = edits.get(key);
        edits.delete(key);
        return [edit];
    });
    return updated.concat([...edits.values()]);
}

$('edit').onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
        if (!dirty) {
            status('There are no changes to save.');
            return;
        }
        const updatedRecords = readRecords();
        const nextOrder = [...order];
        nextOrder.splice(order.indexOf(selected), 1);
        nextOrder.splice(rank.valueAsNumber - 1, 0, selected);
        const nextLevel = { ...level };
        const changes = [];
        function write(path, value) {
            changes.push({
                path: 'data/' + path + '.json',
                mode: '100644',
                type: 'blob',
                content: JSON.stringify(value, null, 4) + '\n',
            });
        }
        if (JSON.stringify(nextOrder) !== JSON.stringify(order)) write('_list', nextOrder);
        if (JSON.stringify(updatedRecords) !== JSON.stringify(level.records)) {
            nextLevel.records = updatedRecords;
            write(selected, nextLevel);
        }
        if (!changes.length) {
            dirty = false;
            status('There are no changes to save.');
            return;
        }

        status('Saving to GitHub…');
        const current = (await github(repo + '/git/ref/heads/' + branch)).object.sha;
        if (current !== head) {
            throw new Error('GitHub has newer changes. Reconnect to load them before editing again.');
        }
        const base = await github(repo + '/git/commits/' + head);
        const tree = await github(repo + '/git/trees', 'POST', {
            base_tree: base.tree.sha,
            tree: changes,
        });
        const commit = await github(repo + '/git/commits', 'POST', {
            message: 'Update list entry for ' + selected,
            tree: tree.sha,
            parents: [head],
        });
        await github(repo + '/git/refs/heads/' + branch, 'PATCH', {
            sha: commit.sha,
            force: false,
        });
        head = commit.sha;
        order = nextOrder;
        level = nextLevel;
        rememberPlayers([level]);
        renderRecords();
        select.replaceChildren(...order.map((path) => new Option(path, path)));
        select.value = selected;
        dirty = false;
        status('Saved to GitHub. The live list will update after the next deployment.');
    });
};
