const repo = '/repos/The-One-More-Funk-List/OneMoreFunk-List';
const branch = 'main';
const $ = (id) => document.getElementById(id);
const connect = $('connect');
const workspace = $('workspace');
const select = $('level');
const rank = $('rank');
const victors = $('victors');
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

function addVictor(record = {}) {
    const row = $('victor').content.firstElementChild.cloneNode(true);
    row.original = record;
    row.querySelector('[name=user]').value = record.user ?? '';
    row.querySelector('[name=link]').value = record.link ?? '';
    row.querySelector('[name=hz]').value = record.hz ?? '';
    row.querySelector('[name=mobile]').checked = Boolean(record.mobile);
    row.querySelector('button').onclick = () => {
        row.remove();
        dirty = true;
    };
    victors.append(row);
}

async function loadLevel(path, ref) {
    const data = await readJson(path + '.json', ref);
    if (!Array.isArray(data.records)) throw new Error('This level has an invalid records list.');
    level = data;
    selected = path;
    select.value = path;
    rank.value = order.indexOf(path) + 1;
    victors.replaceChildren();
    data.records.filter((record) => record.percent === 100).forEach(addVictor);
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
    victors.replaceChildren();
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
    addVictor();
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

function readVictors() {
    return Array.from(victors.children, (row) => {
        const user = row.querySelector('[name=user]').value.trim();
        const link = row.querySelector('[name=link]').value.trim();
        const hz = row.querySelector('[name=hz]').valueAsNumber;
        const mobile = row.querySelector('[name=mobile]').checked;
        if (!user) throw new Error('Enter a player name for every victor.');
        if (link && !['https:', 'http:'].includes(new URL(link).protocol)) {
            throw new Error('Proof URLs must begin with https:// or http://.');
        }
        const record = { ...row.original, user, percent: 100 };
        if (link) record.link = link;
        else delete record.link;
        if (Number.isFinite(hz)) record.hz = hz;
        else delete record.hz;
        if (mobile) record.mobile = true;
        else if (record.mobile) delete record.mobile;
        return record;
    });
}

$('edit').onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
        if (!dirty) {
            status('There are no changes to save.');
            return;
        }
        const newVictors = readVictors();
        const oldVictors = level.records.filter((record) => record.percent === 100);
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
        if (JSON.stringify(newVictors) !== JSON.stringify(oldVictors)) {
            let index = 0;
            nextLevel.records = level.records.flatMap((record) => {
                if (record.percent !== 100) return [record];
                return index < newVictors.length ? [newVictors[index++]] : [];
            }).concat(newVictors.slice(index));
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
        select.replaceChildren(...order.map((path) => new Option(path, path)));
        select.value = selected;
        dirty = false;
        status('Saved to GitHub. The live list will update after the next deployment.');
    });
};
