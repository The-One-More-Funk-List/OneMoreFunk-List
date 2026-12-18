import { round, score } from './score.js';

/**
 * Path to directory containing `_list.json` and all levels
 */
const dir = '/data';

export async function fetchList({ includeDisabled = false, challenge = false } = {}) {
    try {
        const listResult = await fetch(dir + (challenge ? '/_challenges.json' : '/_list.json'));
        const list = await listResult.json();
        const levels = await Promise.all(
            list.map(async (path, rank) => {
                const levelResult = await fetch(`${dir}/${path}.json`);
                try {
                    const level = await levelResult.json();
                    return [
                        {
                            ...level,
                            path,
                            records: level.records.sort(
                                (a, b) => b.percent - a.percent,
                            ),
                        },
                        null,
                    ];
                } catch {
                    console.error(`Failed to load level #${rank + 1} ${path}.`);
                    return [null, path];
                }
            }),
        );
        return includeDisabled ? levels : levels.filter(([level]) => level?.disabled !== true);
    } catch {
        console.error(`Failed to load list.`);
        return null;
    }
}

export async function fetchEditors() {
    try {
        const editorsResults = await fetch(`${dir}/_editors.json`);
        const editors = await editorsResults.json();
        return editors;
    } catch {
        return null;
    }
}

export async function fetchPacks(challenge = false) {
    const response = await fetch(dir + '/_packs.json');
    if (response.status === 404) return [];
    if (!response.ok) throw new Error('Could not load level packs.');
    const packs = await response.json();
    if (!Array.isArray(packs)) throw new Error('Invalid level packs.');
    return packs.filter(pack => (pack.challenge === true) === challenge);
}

export function getPackProgress(packs, levelNames, finished = new Set()) {
    return packs.flatMap((pack) => {
        if (!Array.isArray(pack?.levels) || !Number.isSafeInteger(pack.bonus) || pack.bonus < 0) return [];
        const paths = [...new Set(pack.levels)];
        if (paths.length < 2 || paths.some((path) => !levelNames.has(path))) return [];
        const levels = paths.map((path) => ({ path, name: levelNames.get(path), completed: finished.has(path) }));
        const done = levels.filter((level) => level.completed).length;
        return [{ id: pack.id, name: pack.name, done, total: levels.length, bonus: pack.bonus, levels }];
    });
}

export async function fetchLeaderboard(challenge = false) {
    const [list, catalog] = await Promise.all([fetchList({ challenge }), fetchPacks(challenge).catch(() => null)]);
    const packs = catalog ?? [];
    const levelNames = new Map((list ?? []).flatMap(([level]) => level ? [[level.path, level.name]] : []));

    const scoreMap = Object.create(null);
    const errs = [];
    if (!list) errs.push('level list');
    if (!catalog) errs.push('level packs');
    (list ?? []).forEach(([level, err], rank) => {
        if (err) {
            errs.push(err);
            return;
        }

        // Verification
        const verifier = Object.keys(scoreMap).find(
            (u) => u.toLowerCase() === level.verifier.toLowerCase(),
        ) || level.verifier;
        scoreMap[verifier] ??= {
            verified: [],
            completed: [],
            progressed: [],
        };
        const { verified } = scoreMap[verifier];
        verified.push({
            rank: rank + 1,
            level: level.name,
            path: level.path,
            score: score(rank + 1, 100, level.percentToQualify),
            link: level.verification,
        });

        // Records
        level.records.forEach((record) => {
            if (challenge && record.user.trim().toLowerCase() === verifier.trim().toLowerCase()) return;
            const user = Object.keys(scoreMap).find(
                (u) => u.toLowerCase() === record.user.toLowerCase(),
            ) || record.user;
            scoreMap[user] ??= {
                verified: [],
                completed: [],
                progressed: [],
            };
            const { completed, progressed } = scoreMap[user];
            if (record.percent === 100) {
                completed.push({
                    rank: rank + 1,
                    level: level.name,
                    path: level.path,
                    score: score(rank + 1, 100, level.percentToQualify),
                    link: record.link,
                });
                return;
            }

            progressed.push({
                rank: rank + 1,
                level: level.name,
                percent: record.percent,
                score: score(rank + 1, record.percent, level.percentToQualify),
                link: record.link,
            });
        });
    });

    // Wrap in extra Object containing the user and total score
    const res = Object.entries(scoreMap).map(([user, scores]) => {
        const { verified, completed, progressed } = scores;
        const total = [verified, completed, progressed]
            .flat()
            .reduce((prev, cur) => prev + cur.score, 0);

        const finished = new Set([...verified, ...completed].map((record) => record.path));
        const missingDemons = (list ?? []).flatMap(([level], index) =>
            level && !finished.has(level.path) ? [{ path: level.path, name: level.name, rank: index + 1 }] : []
        );
        const packProgress = getPackProgress(packs, levelNames, finished);
        const finishedPacks = packProgress.filter((pack) => pack.done === pack.total);
        const packBonus = finishedPacks.reduce((sum, pack) => sum + pack.bonus, 0);
        return {
            user,
            total: round(total + packBonus),
            packProgress,
            missingDemons,
            demonsBeaten: levelNames.size - missingDemons.length,
            demonCount: levelNames.size,
            packsFinished: finishedPacks.length,
            packBonus,
            ...scores,
        };
    });

    // Sort by total score
    return [res.sort((a, b) => b.total - a.total), errs];
}
