import { fetchList, fetchPacks, getPackProgress } from '../content.js';
import { localize } from '../util.js';

export default {
    props: { challenge: Boolean },
    data: () => ({ packs: [], loading: true, error: '' }),
    template: `
        <main class="page-packs">
            <section class="packs-panel" aria-labelledby="packs-title">
                <h1 id="packs-title">Packs</h1>
                <p v-if="loading" role="status">Loading packs…</p>
                <p v-else-if="error" role="status">{{ error }}</p>
                <p v-else-if="!packs.length">No {{ challenge ? 'challenge' : 'demon' }} packs available yet.</p>
                <div v-else class="pack-catalog">
                    <details v-for="pack in packs" :key="pack.id" class="pack-disclosure">
                        <summary>{{ pack.name }}</summary>
                        <p>{{ pack.total }} levels · {{ localize(pack.bonus) }} bonus {{ challenge ? 'challenge' : 'demon' }} points</p>
                        <ul class="pack-levels">
                            <li v-for="level in pack.levels" :key="level.path">{{ level.name }}</li>
                        </ul>
                    </details>
                </div>
            </section>
        </main>
    `,
    async mounted() {
        try {
            const [list, packs] = await Promise.all([fetchList({ challenge: this.challenge }), fetchPacks(this.challenge)]);
            if (!list) throw new Error('Level list unavailable.');
            const names = new Map(list.flatMap(([level]) => level ? [[level.path, level.name]] : []));
            this.packs = getPackProgress(packs, names);
        } catch {
            this.error = 'Could not load packs. Try refreshing the page.';
        } finally {
            this.loading = false;
        }
    },
    methods: { localize },
};
