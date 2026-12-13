const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default {
    data: () => ({ entries: [], loading: true, error: false }),
    template: `
        <main class="page-activity">
            <section class="packs-panel" aria-labelledby="activity-title">
                <h1 id="activity-title">Recent Changes</h1>
                <p v-if="loading" role="status">Loading recent changes…</p>
                <p v-else-if="error" role="status">Could not load recent changes. Try refreshing.</p>
                <p v-else-if="!entries.length">No activity has been recorded yet.</p>
                <ol v-else class="pack-catalog">
                    <li v-for="(event, index) in entries" :key="index" class="pack-disclosure">
                        <p v-if="event.type === 'pack'"><strong>{{ event.user }}</strong> completed the <strong>{{ event.name }}</strong> pack and earned {{ event.bonus }} bonus points.</p>
                        <p v-else-if="event.type === 'completion'"><strong>{{ event.user }}</strong> beat <strong>{{ event.name }}</strong>.</p>
                        <p v-else-if="event.type === 'level-added'"><strong>{{ event.name }}</strong> was added at list position {{ event.to }}.</p>
                        <p v-else-if="event.type === 'level-moved'"><strong>{{ event.name }}</strong> moved from list position {{ event.from }} to {{ event.to }}.</p>
                        <p v-else><strong>{{ event.user }}</strong> {{ event.from ? 'improved from ' + event.from + '% to ' : 'reached ' }}{{ event.percent }}% on <strong>{{ event.name }}</strong>.</p>
                        <time :datetime="event.date">{{ dateLabel(event.date) }}</time>
                    </li>
                </ol>
            </section>
        </main>
    `,
    async mounted() {
        try {
            const response = await fetch('/data/_activity.json', { cache: 'no-cache' });
            if (!response.ok) throw new Error('Activity unavailable.');
            this.entries = await response.json();
        } catch {
            this.error = true;
        } finally {
            this.loading = false;
        }
    },
    methods: { dateLabel: (value) => formatDate.format(new Date(value)) },
};
