import { parseIcons, makeIcon } from './avatars.js';
import { fetchList } from './content.js';
import { collectActivity, collectPositionActivity } from './activity.js?v=positions';
import { getYoutubeIdFromUrl, medalId } from './util.js';

const repo = '/repos/The-One-More-Funk-List/OneMoreFunk-List';
const branch = 'main';
const $ = (id) => document.getElementById(id);
const connect = $('connect');
const workspace = $('workspace');
const form = $('edit');
const ranking = $('level-order');
const metadataFields = {
    name: 'name', id: 'level-id', author: 'author', creators: 'creators',
    verifier: 'verifier', percentToQualify: 'qualification', verification: 'verification',
    showcase: 'showcase', password: 'password', handcam: 'handcam', difficulty: 'difficulty',
};
const optionalFields = new Set(['showcase', 'password', 'handcam']);
const names = new Map();
const publishedNames = new Map();
const originals = new Map();
const drafts = new Map();
const pendingForms = new Map();
let formChanged = false;
const deleted = new Set();
const publishedDisabled = new Set();
let loadedOrder, dragged;
let challenge = false;
const rankingFile = () => challenge ? '_challenges' : '_list';

function labelRanking() {
    $('ranking-title').textContent = challenge ? 'Challenge rankings' : 'Demon rankings';
    $('new-level').textContent = challenge ? 'Add challenge' : 'Add level';
    $('delete-level').textContent = challenge ? 'Delete challenge' : 'Delete level';
    $('discard-new').textContent = challenge ? 'Discard new challenge' : 'Discard new level';
    $('empty-levels').textContent = challenge ? 'No challenges yet. Choose Add challenge to create the first one.' : 'No levels yet. Use Add level to create one.';
    $('difficulty').closest('fieldset').hidden = challenge;
    $('view-site').href = challenge ? '/#/?list=challenges' : '/#/';
    ranking.setAttribute('aria-label', $('ranking-title').textContent);
}

function switchRanking(nextChallenge, panel = false) {
    if (busy) return;
    if (challenge === nextChallenge) return showEditorPanel(panel);
    if (dirty) {
        status('Save your changes before switching lists.');
        return;
    }
    return run(async () => {
        const nextOrder = await readJson(nextChallenge ? '_challenges.json' : '_list.json', head);
        if (!Array.isArray(nextOrder) || new Set(nextOrder).size !== nextOrder.length ||
            nextOrder.some(path => typeof path !== 'string' || !path || path.includes('/') ||
                (nextChallenge ? !path.startsWith('challenge-') : path.startsWith('challenge-')))) {
            throw new Error('Invalid ranking file.');
        }
        const first = nextOrder[0];
        if (first && !originals.has(first)) {
            const data = await readJson(first + '.json', head);
            if (!Array.isArray(data.records)) throw new Error('Invalid level records.');
            originals.set(first, data);
            names.set(first, data.name);
        }
        challenge = nextChallenge;
        selectedPack = activePacks()[0];
        $('pack-search').value = '';
        order = nextOrder;
        loadedOrder = [...order];
        movedLevels.clear();
        levelSearch.value = '';
        recordSearch.value = '';
        labelRanking();
        await openLevel(first);
        ranking.scrollTop = 0;
        showEditorPanel(panel);
        status(challenge ? 'Editing challenges. Points are separate from demons.' : 'Editing demons.');
    });
}
const movedLevels = new Set();
let packs = [], savedPacks = '', selectedPack, packsReady = false;
let dropTarget;
const rank = $('rank');
const records = $('records');
const activePacks = () => packs.filter(pack => (pack.challenge === true) === challenge);
const playerNames = new Map();
const playerKey = (name) => name.trim().toLowerCase();
let playersRequest;
let token, head, order, selected, level;
let useLogin = false;
let busy = false;
let dirty = false;
const levelSearch = $('level-search');
const recordSearch = $('record-search');

async function siteApi(path, method = 'GET', body) {
    const response = await fetch('/api/' + path, {
        method,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The request failed.');
    return data;
}

async function github(path, method = 'GET', body) {
    if (useLogin) return siteApi('github?path=' + encodeURIComponent(path.slice(repo.length)), method, body);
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

function warnUnsaved(event) {
    event.preventDefault();
    event.returnValue = true;
}

function setDirty(value) {
    dirty = value;
    const indicator = $('change-state');
    if (indicator) indicator.textContent = value ? 'Unsaved changes' : 'All changes saved';
    if (value) window.addEventListener('beforeunload', warnUnsaved);
    else window.removeEventListener('beforeunload', warnUnsaved);
}

function filterRecords() {
    const query = playerKey(recordSearch?.value ?? '');
    let count = 0;
    for (const row of records.children) {
        row.hidden = !playerKey(row.querySelector('[name=user]').value).includes(query);
        if (!row.hidden) count++;
    }
    const empty = $('record-results');
    if (empty) empty.textContent = count ? '' : query ? 'No matching records.' : 'No player records yet.';
}

async function run(work, prepare) {
    if (busy) return;
    busy = true;
    try {
        prepare?.();
    } catch (error) {
        busy = false;
        status(error.message);
        return;
    }
    connect.querySelector('button').disabled = true;
    $('fields').disabled = true;
    $('disconnect').disabled = true;
    $('new-level').disabled = true;
    $('save').disabled = true;
    $('icon-workspace').inert = true;
    ranking.inert = true;
    if ($('pack-workspace')) $('pack-workspace').inert = true;
    try {
        await work();
    } catch (error) {
        status(error.message);
    } finally {
        busy = false;
        connect.querySelector('button').disabled = false;
        $('fields').disabled = !selected;
        $('disconnect').disabled = false;
        $('new-level').disabled = false;
        $('save').disabled = false;
        $('icon-workspace').inert = false;
        ranking.inert = false;
        if ($('pack-workspace')) $('pack-workspace').inert = false;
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
    listIconPlayers();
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
    filterRecords();
}

function addRecord(record) {
    const row = $('record').content.firstElementChild.cloneNode(true);
    row.original = record;
    record ??= {};
    const player = row.querySelector('[name=user]');
    player.value = record.user ?? '';
    player.readOnly = Boolean(row.original);
    const caption = row.querySelector('legend');
    const updateCaption = () => { caption.textContent = player.value.trim() || 'New player record'; };
    updateCaption();
    player.addEventListener('input', updateCaption);
    row.querySelector('[name=percent]').value = record.percent ?? '';
    row.querySelector('[name=link]').value = record.link ?? '';
    row.querySelector('[name=hz]').value = record.hz ?? '';
    row.querySelector('[name=mobile]').checked = Boolean(record.mobile);
    row.querySelector('button').onclick = () => {
        row.remove();
        formChanged = true;
        filterRecords();
        setDirty(true);
    };
    records.append(row);
}

function rememberForm() {
    if (!selected || !formChanged) return;
    pendingForms.set(selected, {
        values: Object.values(metadataFields).map((id) => $(id).value),
        disabled: $('disabled').checked,
        rows: [...records.children],
    });
    const name = $('name').value.trim();
    if (name) names.set(selected, name);
}

function showLevel(path, data) {
    const changedLevel = selected !== path;
    selected = path;
    level = data;
    if (changedLevel && recordSearch) recordSearch.value = '';
    if (changedLevel) records.scrollTop = 0;
    $('empty-levels').hidden = true;
    $('fields').hidden = false;
    $('disabled').checked = data.disabled === true;
    $('delete-level').hidden = !originals.has(path);
    $('level-heading').textContent = data.name || (challenge ? 'New challenge' : 'New level');
    $('discard-new').hidden = originals.has(path);
    for (const [key, id] of Object.entries(metadataFields)) {
        $(id).value = key === 'creators' ? (data.creators ?? []).join('\n') : (data[key] ?? '');
    }
    rememberPlayers([data]);
    const pending = pendingForms.get(path);
    formChanged = Boolean(pending);
    if (pending) {
        Object.values(metadataFields).forEach((id, index) => { $(id).value = pending.values[index]; });
        $('disabled').checked = pending.disabled;
        records.replaceChildren(...pending.rows);
        filterRecords();
    } else {
        renderRecords();
    }
    const choices = form.elements.namedItem('demon-choice');
    const difficulty = $('difficulty');
    if (!['Easy','Medium','Hard','Insane','Extreme'].includes(difficulty.value)) difficulty.value = 'Easy';
    choices.value = difficulty.value;
    renderRanking();
}

function showEmpty() {
    selected = undefined;
    level = undefined;
    formChanged = false;
    records.replaceChildren();
    $('fields').hidden = true;
    $('empty-levels').hidden = false;
    renderRanking();
}

async function openLevel(path) {
    if (!path) {
        showEmpty();
        return;
    }
    if (!originals.has(path) && !drafts.has(path)) {
        const data = await readJson(path + '.json', head);
        if (!Array.isArray(data.records)) throw new Error('This level has an invalid records list.');
        originals.set(path, data);
        names.set(path, data.name);
    }
    showLevel(path, drafts.get(path) ?? originals.get(path));
}

function isYouTubeVideo(value) {
    try {
        const url = new URL(value);
        return ['https:', 'http:'].includes(url.protocol) &&
            /^(?:[a-z]+\.)?(?:youtube\.com|youtu\.be)$/.test(url.hostname) &&
            /^[\w-]{11}$/.test(getYoutubeIdFromUrl(value));
    } catch {
        return false;
    }
}

function stageLevel() {
    if (!selected) return;
    if (!form.reportValidity()) {
        throw new Error('Complete the highlighted fields for this level first.');
    }
    const updated = { ...level, records: readRecords() };
    for (const [key, id] of Object.entries(metadataFields)) {
        const input = $(id);
        const value = input.value.trim();
        if (challenge && key === 'difficulty') continue;
        if (optionalFields.has(key) && !value) {
            if (level[key]) delete updated[key];
            continue;
        }
        if (key === 'creators') {
            updated[key] = value.split('\n').map((name) => name.trim()).filter(Boolean);
        } else if (key === 'id') {
            if (!Number.isSafeInteger(input.valueAsNumber)) throw new Error('Enter a valid level ID.');
            updated[key] = input.valueAsNumber;
        } else if (key === 'verification' || key === 'showcase') {
            if (value !== level[key] && !isYouTubeVideo(value) && !medalId(value)) {
                throw new Error('Enter a YouTube video or Medal clip URL for the ' + key + ' video.');
            }
            updated[key] = value;
        } else {
            if (!value) throw new Error('Enter a value for ' + input.labels[0].textContent.trim() + '.');
            updated[key] = value;
        }
    }
    if ($('disabled').checked) updated.disabled = true;
    else delete updated.disabled;
    drafts.set(selected, updated);
    names.set(selected, updated.name);
}

function moveLevel(path, index, focusControl) {
    const from = order.indexOf(path);
    if (from < 0 || index < 0 || index >= order.length || index === from) return;
    order.splice(from, 1);
    order.splice(index, 0, path);
    movedLevels.add(path);
    setDirty(true);
    renderRanking();
    if (focusControl) {
        const row = ranking.children[index];
        const button = row.querySelector('[data-move="' + focusControl + '"]');
        (button.disabled ? row.firstElementChild : button).focus();
    }
    status((names.get(path) ?? publishedNames.get(path) ?? path) + ' moved to position ' + (index + 1) + '.');
}

function clearDrop() {
    dropTarget?.classList.remove('drop-before', 'drop-after');
    dropTarget = undefined;
}

function renderRanking() {
    rank.max = order.length;
    rank.value = selected ? order.indexOf(selected) + 1 : '';
    const scrollTop = ranking.scrollTop;
    let publicRank = 0;
    let matches = 0;
    const query = playerKey(levelSearch?.value ?? '');
    ranking.replaceChildren(...order.map((path, index) => {
        const row = document.createElement('li');
        const pick = document.createElement('button');
        const name = names.get(path) ?? publishedNames.get(path) ?? path;
        pick.type = 'button';
        const data = drafts.get(path) ?? originals.get(path);
        const disabled = path === selected ? $('disabled').checked :
            pendingForms.get(path)?.disabled ?? (data ? data.disabled === true : publishedDisabled.has(path));
        if (disabled) {
            pick.textContent = 'Hidden · ' + name;
        } else {
            publicRank++;
            pick.textContent = (publicRank <= 75 ? '#' + publicRank : 'Legacy ' + publicRank) + ' ' + name;
        }
        if (path === selected) pick.setAttribute('aria-current', 'true');
        row.hidden = Boolean(query) && ![name, path, pick.textContent].some((value) => value.toLowerCase().includes(query));
        if (!row.hidden) matches++;
        pick.draggable = !query;
        pick.onclick = () => {
            if (selected === path) return;
            run(async () => {
                await openLevel(path);
                status('');
            }, rememberForm);
        };
        pick.ondragstart = (event) => {
            dragged = path;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', path);
        };
        pick.ondragend = () => {
            dragged = undefined;
            clearDrop();
        };
        const after = (event) => {
            const bounds = row.getBoundingClientRect();
            return event.clientY > bounds.top + bounds.height / 2;
        };
        row.ondragover = (event) => {
            if (!dragged || dragged === path) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            clearDrop();
            dropTarget = row;
            row.classList.add(after(event) ? 'drop-after' : 'drop-before');
        };
        row.ondragleave = (event) => {
            if (!row.contains(event.relatedTarget) && dropTarget === row) clearDrop();
        };
        row.ondrop = (event) => {
            if (!dragged || dragged === path) return;
            event.preventDefault();
            const destination = index + Number(after(event)) - Number(order.indexOf(dragged) < index);
            const pathToMove = dragged;
            dragged = undefined;
            clearDrop();
            moveLevel(pathToMove, destination);
        };
        row.append(pick);
        for (const direction of [-1, 1]) {
            const move = document.createElement('button');
            const label = direction < 0 ? 'up' : 'down';
            move.type = 'button';
            move.textContent = direction < 0 ? '↑' : '↓';
            move.dataset.move = label;
            move.setAttribute('aria-label', 'Move ' + name + ' ' + label);
            move.disabled = Boolean(query) || !order[index + direction];
            move.onclick = () => moveLevel(path, index + direction, label);
            row.append(move);
        }
        return row;
    }));
    ranking.scrollTop = scrollTop;
    const empty = $('level-results');
    if (empty) empty.textContent = query && !matches ? 'No matching levels.' : '';
    const hint = $('ranking-help');
    if (hint) hint.textContent = query ? 'Clear search to drag or use the move buttons.' : 'Drag to reorder, or use the arrow buttons.';
}

levelSearch?.addEventListener('input', () => {
    ranking.scrollTop = 0;
    renderRanking();
});

recordSearch?.addEventListener('input', () => {
    records.scrollTop = 0;
    filterRecords();
});

form.addEventListener('invalid', (event) => {
    if (recordSearch && event.target.closest('.victor[hidden]')) {
        recordSearch.value = '';
        filterRecords();
    }
}, true);

$('disabled').onchange = () => renderRanking();

rank.onchange = () => {
    if (rank.checkValidity()) moveLevel(selected, rank.valueAsNumber - 1);
};

$('new-level').onclick = () => run(async () => {
    const path = (challenge ? 'challenge-' : 'level-') + crypto.randomUUID();
    const data = { name: '', creators: [], percentToQualify: '100', records: [] };
    names.set(path, challenge ? 'New challenge' : 'New level');
    drafts.set(path, data);
    order.push(path);
    if (levelSearch) levelSearch.value = '';
    setDirty(true);
    showLevel(path, data);
    formChanged = true;
    status('New level added at the bottom. Move it to its intended rank before saving.');
}, rememberForm);

async function removeSelected() {
    const path = selected;
    const index = order.indexOf(path);
    await openLevel(order[index + 1] ?? order[index - 1]);
    order.splice(index, 1);
    drafts.delete(path);
    pendingForms.delete(path);
    names.delete(path);
    setDirty(true);
    renderRanking();
}

$('delete-level').onclick = () => run(async () => {
    const path = selected;
    if (!confirm('Delete "' + level.name + '" and all of its records when you save?')) return;
    await removeSelected();
    deleted.add(path);
    status('Level marked for deletion. Save all changes to apply it.');
});

$('discard-new').onclick = () => run(async () => {
    if (!confirm('Discard this new level?')) return;
    await removeSelected();
    status('New level discarded.');
});

const maintenancePanel = $('maintenance-panel');
const maintenanceSwitch = $('maintenance-toggle');
let maintenanceOn;
function showMaintenance(value) {
    maintenanceOn = value;
    maintenanceSwitch.setAttribute('aria-checked', String(value === true));
    maintenanceSwitch.textContent = value === undefined ? 'Retry' : value ? 'On' : 'Off';
    $('maintenance-note').textContent = value === undefined ? 'Cannot read site status. Retry to check.' :
        value ? 'Visitors see the maintenance page. You can browse while signed in. New submissions are paused.' :
        'The site is public. This switch takes effect immediately without saving to GitHub.';
}
async function refreshMaintenance() {
    if (!useLogin || workspace.hidden || !token) return;
    maintenancePanel.hidden = false;
    maintenanceSwitch.disabled = true;
    try {
        showMaintenance((await siteApi('maintenance')).maintenance);
    } catch { showMaintenance(undefined); }
    finally { maintenanceSwitch.disabled = false; }
}
maintenanceSwitch.onclick = async () => {
    if (maintenanceOn === undefined) return refreshMaintenance();
    const value = !maintenanceOn;
    if (!confirm(value ? 'Turn on maintenance now? Visitors will only see the maintenance page and developer sign-in.' : 'Turn off maintenance and reopen the public website now?')) return;
    maintenanceSwitch.disabled = true;
    try {
        showMaintenance((await siteApi('maintenance', 'PATCH', { maintenance: value })).maintenance);
    } catch (error) {
        await refreshMaintenance();
        status(error.message);
    } finally { maintenanceSwitch.disabled = false; }
};
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !maintenancePanel.hidden && !maintenanceSwitch.disabled) refreshMaintenance();
});

async function loadWorkspace() {
    head = (await github(repo + '/git/ref/heads/' + branch)).object.sha;
    challenge = false;
    labelRanking();
    order = await readJson('_list.json', head);
    if (!Array.isArray(order) ||
        order.some((path) => typeof path !== 'string' || !path || path.includes('/')) ||
        new Set(order).size !== order.length) {
        throw new Error('The ranking file is invalid.');
    }
    if (levelSearch) levelSearch.value = '';
    if (recordSearch) recordSearch.value = '';
    loadedOrder = [...order];
    movedLevels.clear();
    await readIcons();
    packsReady = false;
    packs = [];
    selectedPack = undefined;
    if ($('packs-tab')) {
        try {
            packs = await readJson('_packs.json', head);
            if (!Array.isArray(packs)) throw new Error('Invalid packs.');
            savedPacks = JSON.stringify(packs);
            selectedPack = activePacks()[0];
            packsReady = true;
        } catch {
            // Keep level editing available if the pack catalog cannot be read.
        }
    }
    originals.clear();
    drafts.clear();
    pendingForms.clear();
    deleted.clear();
    names.clear();
    await openLevel(order[0]);
    setDirty(false);
    connect.hidden = true;
    workspace.hidden = false;
    if (useLogin) void refreshMaintenance();
    status(useLogin ? 'Signed in.' : 'Connected to GitHub.');
    if ($('editor-navigation')) $('editor-navigation').hidden = !useLogin && !$('packs-tab');
    if ($('submissions-tab')) $('submissions-tab').hidden = !useLogin;
    showEditorPanel(false);
    playersRequest ??= Promise.all([false,true].map(challenge => fetchList({ includeDisabled:true, challenge })))
        .then(lists => lists.flatMap(list => list ?? []))
        .then((list) => {
            const levels = (list ?? []).flatMap(([level]) => level ? [level] : []);
            rememberPlayers(levels);
            for (const data of levels) {
                publishedNames.set(data.path, data.name);
                if (data.disabled === true) publishedDisabled.add(data.path);
            }
            // A deployment can finish loading while a drag is in progress.
            if (!dragged && !busy && token && order) renderRanking();
            if (!$('pack-workspace').hidden) renderPackLevels();
        })
        .catch(() => { playersRequest = undefined; });
}

connect.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
        status(useLogin ? 'Signing in…' : 'Checking GitHub access…');
        try {
            if (useLogin) {
                const username = $('dev-username').value;
                const password = $('dev-password').value;
                $('dev-password').value = '';
                await siteApi('login', 'POST', { username, password });
                $('dev-username').value = '';
                token = true;
            } else {
                token = $('token').value.trim();
                $('token').value = '';
                const repository = await github(repo);
                if (!repository.permissions?.push) {
                    throw new Error('Your GitHub account needs write access to OneMoreFunk-List.');
                }
            }
            await loadWorkspace();
        } catch (error) {
            token = undefined;
            throw error;
        }
    });
};

$('disconnect').onclick = () => run(async () => {
    if (dirty && !confirm('Discard unsaved changes?')) return;
    if (useLogin) await siteApi('logout', 'POST');
    token = undefined;
    setDirty(false);
    records.replaceChildren();
    maintenancePanel.hidden = true;
    workspace.hidden = true;
    connect.hidden = false;
    status(useLogin ? 'Signed out.' : 'Disconnected.');
});

form.oninput = (event) => {
    if (event.target.name === 'demon-choice') $('difficulty').value = event.target.value;
    if (event.target === recordSearch || event.target === rank) return;
    formChanged = true;
    setDirty(true);
};
$('add').onclick = () => {
    if (recordSearch) recordSearch.value = '';
    addRecord();
    formChanged = true;
    filterRecords();
    records.lastElementChild.querySelector('[name=user]').focus();
    setDirty(true);
};
window.addEventListener('pagehide', (event) => {
    token = undefined;
    if (event.persisted) {
        maintenancePanel.hidden = true;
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

form.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
        if (!dirty) {
            status('There are no changes to save.');
            return;
        }
        const changes = [];
        function write(path, value) {
            changes.push({
                path: 'data/' + path + '.json',
                mode: '100644',
                type: 'blob',
                content: JSON.stringify(value, null, 4) + '\n',
            });
        }
        if (JSON.stringify(order) !== JSON.stringify(loadedOrder)) write(rankingFile(), order);
        if (icons && JSON.stringify(Object.fromEntries(icons)) !== savedIcons) write('_avatars', Object.fromEntries(icons));
        if (packsReady && JSON.stringify(packs) !== savedPacks) write('_packs', packs);
        for (const [path, data] of drafts) {
            if (JSON.stringify(data) !== JSON.stringify(originals.get(path))) write(path, data);
        }
        for (const path of deleted) {
            changes.push({ path: 'data/' + path + '.json', mode: '100644', type: 'blob', sha: null });
        }
        if (!changes.length) {
            setDirty(false);
            status('There are no changes to save.');
            return;
        }

        status('Saving to GitHub…');
        const date = new Date().toISOString();
        const readLevel = (path) => readJson(path + '.json', head);
        const activity = await collectActivity(originals, drafts, activePacks(), order, readLevel, date);
        const positions = await collectPositionActivity(
            loadedOrder, order, movedLevels, (path) => drafts.get(path) ?? originals.get(path) ?? readLevel(path), date
        );
        activity.unshift(...positions);
        if (challenge) for (const entry of activity) entry.challenge = true;
        if (activity.length) {
            const previous = await readJson('_activity.json', head);
            if (!Array.isArray(previous)) throw new Error('The recent changes file is invalid.');
            write('_activity', [...activity, ...previous].slice(0, 150));
        }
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
            message: challenge ? 'Update challenges and player icons' : 'Update list, packs and player icons',
            tree: tree.sha,
            parents: [head],
        });
        await github(repo + '/git/refs/heads/' + branch, 'PATCH', {
            sha: commit.sha,
            force: false,
        });
        head = commit.sha;
        if (icons) savedIcons = JSON.stringify(Object.fromEntries(icons));
        loadedOrder = [...order];
        movedLevels.clear();
        if (packsReady) savedPacks = JSON.stringify(packs);
        for (const [path, data] of drafts) originals.set(path, data);
        drafts.clear();
        for (const path of deleted) originals.delete(path);
        deleted.clear();
        if (selected) showLevel(selected, originals.get(selected));
        setDirty(false);
        const savedMessage = 'Saved to GitHub. The live list will update after the next deployment.';
        status(savedMessage);
        if (activity.length && useLogin) {
            try {
                const result = await siteApi('discord', 'POST', { events: activity });
                status(savedMessage + ' Discord: ' + result.sent + ' announcements sent.');
            } catch (error) {
                status(savedMessage + ' Discord announcement failed: ' + error.message);
            }
        }
    }, () => {
        if (!dirty) return;
        if (selected && rank.checkValidity()) moveLevel(selected, rank.valueAsNumber - 1);
        rememberForm();
        const current = selected;
        if (pendingForms.size && $('level-workspace').hidden) showEditorPanel(false);
        for (const path of [...pendingForms.keys()]) {
            showLevel(path, drafts.get(path) ?? originals.get(path));
            stageLevel();
            pendingForms.delete(path);
            formChanged = false;
        }
        if (current) showLevel(current, drafts.get(current) ?? originals.get(current));
        validatePacks();
    });
};

function packLevelName(path) {
    return names.get(path) ?? publishedNames.get(path) ?? path;
}

function renderPackLevels() {
    const host = $('pack-level-options');
    if (!host || !selectedPack) return;
    const query = $('pack-search').value.trim().toLowerCase();
    const paths = [...new Set([...order, ...selectedPack.levels])];
    const options = paths.filter((path) => packLevelName(path).toLowerCase().includes(query))
        .map((path) => {
            const label = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = selectedPack.levels.includes(path);
            const pack = selectedPack;
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) pack.levels.push(path);
                else pack.levels = pack.levels.filter((member) => member !== path);
                $('pack-count').textContent = pack.levels.length + ' levels selected';
                setDirty(true);
            });
            label.append(checkbox, packLevelName(path) + (order.includes(path) ? '' : ' (removed from list)'));
            return label;
        });
    host.replaceChildren(...options);
    if (!options.length) host.textContent = 'No matching levels.';
}

function renderPacks() {
    const list = $('pack-list');
    if (!list) return;
    $('new-pack').disabled = !packsReady;
    $('pack-form').hidden = !packsReady || !selectedPack;
    $('pack-title').textContent = challenge ? 'Challenge packs' : 'Demon packs';
    const buttons = activePacks().map((pack) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = pack.name || 'Untitled pack';
        button.setAttribute('aria-pressed', String(pack === selectedPack));
        button.onclick = () => {
            selectedPack = pack;
            $('pack-search').value = '';
            renderPacks();
        };
        return button;
    });
    list.replaceChildren(...buttons);
    if (!buttons.length) list.textContent = packsReady ? 'No packs yet.' : 'Could not load packs. Reconnect to try again.';
    if (!selectedPack) return;
    $('pack-name').value = selectedPack.name;
    $('pack-bonus').value = selectedPack.bonus;
    $('pack-count').textContent = selectedPack.levels.length + ' levels selected';
    renderPackLevels();
}

function validatePacks() {
    if (!packsReady) return;
    const paths = new Set(order);
    for (const pack of activePacks()) {
        let message = '';
        if (!pack.name.trim()) message = 'Enter a name for the pack.';
        else if (!Number.isSafeInteger(pack.bonus) || pack.bonus < 0 || pack.bonus > 1000000) {
            message = 'Enter a whole pack bonus between 0 and 1,000,000.';
        } else if (new Set(pack.levels).size < 2 || pack.levels.some((path) => !paths.has(path))) {
            message = 'Choose at least two listed levels for ' + pack.name + ' and remove any deleted levels.';
        }
        if (!message) continue;
        selectedPack = pack;
        showEditorPanel('packs');
        throw new Error(message);
    }
}

$('new-pack')?.addEventListener('click', () => {
    selectedPack = { id: crypto.randomUUID(), name: '', bonus: 0, levels: [] };
    if (challenge) selectedPack.challenge = true;
    packs.push(selectedPack);
    $('pack-search').value = '';
    renderPacks();
    $('pack-name').focus();
    setDirty(true);
});
$('pack-name')?.addEventListener('input', (event) => {
    selectedPack.name = event.target.value.trim();
    const active = $('pack-list').querySelector('[aria-pressed=true]');
    if (active) active.textContent = selectedPack.name || 'Untitled pack';
    setDirty(true);
});
$('pack-bonus')?.addEventListener('input', (event) => {
    selectedPack.bonus = event.target.value === '' ? null : event.target.valueAsNumber;
    setDirty(true);
});
$('pack-search')?.addEventListener('input', renderPackLevels);
$('delete-pack')?.addEventListener('click', () => {
    if (!confirm('Remove this pack and its bonus when you save?')) return;
    packs = packs.filter((pack) => pack !== selectedPack);
    selectedPack = activePacks()[0];
    $('pack-search').value = '';
    renderPacks();
    setDirty(true);
});
$('challenge-packs-tab')?.addEventListener('click', () => switchRanking(true, 'packs'));
$('packs-tab')?.addEventListener('click', () => switchRanking(false, 'packs'));

let icons, savedIcons;
const iconPlayer = $('icon-player');
const iconFile = $('icon-file');
function previewIcon() {
    const key = iconPlayer.value;
    const src = icons?.get(key);
    $('icon-card').hidden = !key;
    $('icon-name').textContent = playerNames.get(key) || key;
    $('icon-default').hidden = !!src;
    $('icon-preview').hidden = !src;
    if (src) $('icon-preview').src = src;
    else $('icon-preview').removeAttribute('src');
    $('icon-remove').disabled = !src;
    iconFile.value = '';
}
function listIconPlayers() {
    if (!icons || $('icon-workspace').hidden) return;
    const key = iconPlayer.value;
    const query = playerKey($('icon-search').value);
    const keys = [...new Set([...playerNames.keys(), ...icons.keys()])]
        .filter(k => k.includes(query)).sort((a,b) => a.localeCompare(b));
    iconPlayer.replaceChildren(...keys.map(k => new Option(playerNames.get(k) || k, k)));
    if (keys.includes(key)) iconPlayer.value = key;
    $('icon-status').textContent = keys.length ? '' : query ? 'No matching players.' : 'No players found yet.';
    previewIcon();
}
async function readIcons() {
    icons = null;
    $('icon-controls').hidden = true;
    $('icon-search').value = '';
    try {
        icons = parseIcons(await readJson('_avatars.json', head));
        savedIcons = JSON.stringify(Object.fromEntries(icons));
        $('icon-controls').hidden = false;
    } catch {
        $('icon-status').textContent = 'Unable to load icons. Reconnect to try again.';
    }
}
$('icons-tab').onclick = () => showEditorPanel('icons');
$('icon-search').oninput = listIconPlayers;
iconPlayer.onchange = previewIcon;
iconFile.onchange = () => {
    const file = iconFile.files[0];
    const key = iconPlayer.value;
    if (!file || !key || busy) return;
    run(async () => {
        const src = await makeIcon(file);
        const next = new Map(icons).set(key, src);
        if (new Blob([JSON.stringify(Object.fromEntries(next), null, 4)]).size > 1000000)
            throw Error('Icon storage is full. Remove an unused icon before uploading.');
        icons = next;
        setDirty(true);
        previewIcon();
        status('Icon ready for ' + (playerNames.get(key) || key) + '. Save to publish.');
    }).finally(() => { iconFile.value = ''; });
};
$('icon-remove').onclick = () => {
    if (!icons.delete(iconPlayer.value)) return;
    setDirty(true);
    previewIcon();
    status('Default icon selected. Save to publish.');
};

function showEditorPanel(showInbox) {
    const navigation = $('editor-navigation');
    if (!navigation) return;
    const iconsOpen = showInbox === 'icons';
    $('icon-workspace').hidden = !iconsOpen;
    $('icons-tab').setAttribute('aria-pressed', String(iconsOpen));
    if (iconsOpen) listIconPlayers();
    const packsOpen = showInbox === 'packs';
    const inboxOpen = showInbox === true;
    $('level-workspace').hidden = inboxOpen || packsOpen || iconsOpen;
    $('submission-inbox').hidden = !inboxOpen;
    if ($('pack-workspace')) $('pack-workspace').hidden = !packsOpen;
    const rankingOpen = !inboxOpen && !packsOpen && !iconsOpen;
    $('levels-tab').setAttribute('aria-pressed', String(rankingOpen && !challenge));
    $('challenges-tab').setAttribute('aria-pressed', String(rankingOpen && challenge));
    $('submissions-tab').setAttribute('aria-pressed', String(inboxOpen));
    $('packs-tab')?.setAttribute('aria-pressed', String(packsOpen && !challenge));
    $('challenge-packs-tab')?.setAttribute('aria-pressed', String(packsOpen && challenge));
    $('save').hidden = inboxOpen;
    if (packsOpen) renderPacks();
    if (inboxOpen) loadInbox();
}

let inboxRequest = 0;

async function loadInbox() {
    const results = $('submission-results');
    const filter = $('submission-view');
    if (!results || !filter) return;
    const view = filter.value;
    const request = ++inboxRequest;
    results.textContent = 'Loading submissions…';
    try {
        const { records: submissions } = await siteApi('records?view=' + view);
        if (request !== inboxRequest) return;
        const cards = submissions.map((submission) => {
            const card = document.createElement('article');
            card.className = 'submission-card';
            const heading = document.createElement('h3');
            heading.textContent = submission.level;
            const player = document.createElement('p');
            player.textContent = submission.player + ' · ' + submission.percent + '%';
            const detail = document.createElement('p');
            detail.textContent = [
                new Date(submission.created).toLocaleString(),
                submission.hz ? submission.hz + ' Hz' : '',
                submission.mobile ? 'Mobile' : '',
            ].filter(Boolean).join(' · ');
            const actions = document.createElement('div');
            actions.className = 'submission-actions';
            if (submission.proof) {
                const proof = document.createElement('a');
                proof.href = submission.proof;
                proof.target = '_blank';
                proof.rel = 'noopener noreferrer';
                proof.textContent = 'Watch proof';
                actions.append(proof);
            }

            card.append(heading, player, detail);
            if (submission.notes) {
                const notes = document.createElement('p');
                notes.className = 'submission-notes';
                notes.textContent = submission.notes;
                card.append(notes);
            }

            if (view === 'pending') {
                for (const [action, label] of [['review', 'Mark reviewed'], ['deny', 'Deny']]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = label;
                    if (action === 'deny') button.className = 'danger';
                    button.onclick = async () => {
                        const buttons = [...actions.querySelectorAll('button')];
                        buttons.forEach((control) => { control.disabled = true; });
                        try {
                            await siteApi('records', 'PATCH', { id: submission.id, action });
                            status(action === 'deny' ? 'Submission denied.' : 'Submission marked reviewed.');
                            await loadInbox();
                        } catch (error) {
                            buttons.forEach((control) => { control.disabled = false; });
                            status(error.message);
                        }
                    };
                    actions.append(button);
                }
            }
            card.append(actions);
            return card;
        });
        results.replaceChildren(...cards);
        if (!cards.length) results.textContent = view === 'denied' ? 'No denied submissions.' : 'No records awaiting review.';
    } catch (error) {
        if (request === inboxRequest) results.textContent = error.message;
    }
}

$('levels-tab').onclick = () => switchRanking(false);
$('challenges-tab').onclick = () => switchRanking(true);
$('submissions-tab')?.addEventListener('click', () => showEditorPanel(true));
$('submission-view')?.addEventListener('change', loadInbox);
$('refresh-inbox')?.addEventListener('click', loadInbox);

if ($('developer-credentials')) {
    siteApi('status').then(async ({ enabled }) => {
        if (!enabled || busy || token) return;
        useLogin = true;
        $('legacy-credentials').hidden = true;
        $('token').disabled = true;
        $('developer-credentials').hidden = false;
        $('developer-credentials').disabled = false;
        $('disconnect').textContent = 'Sign out';
        connect.querySelector('button').textContent = 'Sign in';
        await run(async () => {
            const { signedIn } = await siteApi('session');
            if (!signedIn) return;
            status('Restoring your editor session…');
            token = true;
            try {
                await loadWorkspace();
            } catch (error) {
                token = undefined;
                throw error;
            }
        });
    }).catch(() => {});
}
