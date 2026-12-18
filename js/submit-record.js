const form = document.querySelector('form');
const status = document.querySelector('#status');
const submit = form.querySelector('button');
const field = (name) => form.elements.namedItem(name);

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = 'Sending your record…';
    const payload = {
        player: field('player').value.trim(),
        level: (category.value === 'challenges' ? '[Challenge] ' : '') + field('level').value.trim(),
        percent: field('percent').valueAsNumber,
        hz: field('hz').value ? field('hz').valueAsNumber : null,
        mobile: field('mobile').checked,
        proof: field('proof').value.trim(),
        notes: field('notes').value.trim(),
    };
    try {
        const response = await fetch('/api/records', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        const current = category.value;
        form.reset();
        category.value = current;
        status.textContent = 'Record submitted for review. Reference: ' + result.id;
    } catch (error) {
        status.textContent = error.message || 'The record could not be sent. Try again.';
    } finally {
        submit.disabled = false;
    }
});

const category = field('category');
if (new URLSearchParams(location.search).get('list') === 'challenges') category.value = 'challenges';
form.addEventListener('change', event => {
    if (event.target.name === 'category') {
        field('level').value = '';
        suggestLevels();
    }
});
suggestLevels();
function suggestLevels() {
    const kind = category.value;
    field('level').maxLength = kind === 'challenges' ? 108 : 120;
    document.querySelector('#submission-levels').replaceChildren();
    fetch(kind === 'challenges' ? '/data/_challenges.json' : '/data/_list.json')
    .then((response) => response.json())
    .then((paths) => Promise.allSettled(paths.map(async (path) => {
        const response = await fetch('/data/' + encodeURIComponent(path) + '.json');
        const level = await response.json();
        return level.disabled ? '' : level.name;
    })))
    .then((results) => {
        if (category.value !== kind) return;
        const names = [...new Set(results.flatMap((result) =>
            result.status === 'fulfilled' && result.value ? [result.value] : []
        ))].sort((a, b) => a.localeCompare(b));
        document.querySelector('#submission-levels').replaceChildren(...names.map((name) => new Option(name)));
    })
    .catch(() => {});

}
