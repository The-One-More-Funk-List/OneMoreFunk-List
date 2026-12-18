const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const pageSize = 10;

export default {
    props: { challenge: Boolean },
    data: () => ({ entries: [], page: 1, loading: true, error: false }),
    computed: {
        pageCount() {
            return Math.ceil(this.entries.length / pageSize);
        },
        offset() {
            return (this.page - 1) * pageSize;
        },
        pageEntries() {
            return this.entries.slice(this.offset, this.offset + pageSize);
        },
    },
    template: `
        <main class="page-activity">
            <section class="packs-panel" aria-labelledby="activity-title">
                <h1 id="activity-title">Recent Changes</h1>
                <p v-if="loading" role="status">Loading recent changes…</p>
                <p v-else-if="error" role="status">Could not load recent changes. Try refreshing.</p>
                <p v-else-if="!entries.length">No {{ challenge ? 'challenge' : 'demon' }} changes yet.</p>
                <template v-else>
                    <ol class="pack-catalog" :start="offset + 1">
                        <li v-for="(event, index) in pageEntries" :key="offset + index" class="pack-disclosure">
                            <p v-if="event.type === 'pack'"><strong>{{ event.user }}</strong> completed the <strong>{{ event.name }}</strong> pack and earned {{ event.bonus }} bonus points.</p>
                            <p v-else-if="event.type === 'completion'"><strong>{{ event.user }}</strong> beat <strong>{{ event.name }}</strong>.</p>
                            <p v-else-if="event.type === 'level-added'"><strong>{{ event.name }}</strong> was added at list position {{ event.to }}.</p>
                            <p v-else-if="event.type === 'level-moved'"><strong>{{ event.name }}</strong> moved from list position {{ event.from }} to {{ event.to }}.</p>
                            <p v-else><strong>{{ event.user }}</strong> {{ event.from ? 'improved from ' + event.from + '% to ' : 'reached ' }}{{ event.percent }}% on <strong>{{ event.name }}</strong>.</p>
                            <time :datetime="event.date">{{ dateLabel(event.date) }}</time>
                        </li>
                    </ol>
                    <nav v-if="pageCount > 1" class="stats-controls" aria-label="Recent changes pages">
                        <button type="button" :disabled="page === 1" @click="page--">Newer</button>
                        <p aria-live="polite">Page {{ page }} of {{ pageCount }}</p>
                        <button type="button" :disabled="page === pageCount" @click="page++">Older</button>
                    </nav>
                </template>
            </section>
        </main>
    `,
    async mounted() {
        try {
            const response = await fetch('/data/_activity.json', { cache: 'no-cache' });
            if (!response.ok) throw new Error('Activity unavailable.');
            this.entries = (await response.json()).filter(event => (event.challenge === true) === this.challenge);
        } catch {
            this.error = true;
        } finally {
            this.loading = false;
        }
    },
    methods: { dateLabel: (value) => formatDate.format(new Date(value)) },
};
