function bestRuns(level, includeHidden = false) {
    const runs = new Map();
    if (!level || (level.disabled && !includeHidden)) return runs;
    for (const record of [...level.records, { user: level.verifier, percent: 100 }]) {
        const user = record.user?.trim();
        const percent = Number(record.percent);
        if (!user || !Number.isFinite(percent) || percent <= 0 || percent > 100) continue;
        const key = user.toLowerCase();
        if (percent > (runs.get(key)?.percent ?? 0)) runs.set(key, { user, percent });
    }
    return runs;
}

export async function collectActivity(before, after, packs, order, readLevel, date) {
    const entries = [];
    const completions = new Map();
    const listed = new Set(order);

    for (const [path, level] of after) {
        if (!listed.has(path)) continue;
        const previous = bestRuns(before.get(path), true);
        for (const [key, { user, percent }] of bestRuns(level)) {
            const from = previous.get(key)?.percent ?? 0;
            if (percent <= from) continue;
            entries.push({ type: percent === 100 ? 'completion' : 'progress', user, name: level.name, percent, from, date });
            if (percent === 100) {
                if (!completions.has(key)) completions.set(key, { user, paths: new Set() });
                completions.get(key).paths.add(path);
            }
        }
    }

    const snapshots = new Map();
    function getRuns(path) {
        if (!snapshots.has(path)) {
            snapshots.set(path, Promise.resolve(after.has(path) ? after.get(path) : before.get(path) ?? readLevel(path)).then((level) => bestRuns(level)));
        }
        return snapshots.get(path);
    }

    for (const pack of packs) {
        const paths = [...new Set(pack.levels)];
        if (paths.length < 2 || paths.some((path) => !listed.has(path))) continue;
        const candidates = [...completions].filter(([, value]) => paths.some((path) => value.paths.has(path)));
        if (!candidates.length) continue;
        const runs = await Promise.all(paths.map(getRuns));
        for (const [key, { user }] of candidates) {
            if (runs.every((level) => level.get(key)?.percent === 100)) {
                entries.push({ type: 'pack', user, name: pack.name, bonus: pack.bonus, date });
            }
        }
    }

    return entries.reverse();
}
