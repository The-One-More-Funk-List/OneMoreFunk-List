import { fetchLeaderboard } from '../content.js';

const pageSize = 6;
const pointsFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

export default {
    props: { challenge: Boolean },
    data: () => ({ players: [], pageSize, page: 0, metric: 'demonsBeaten', loading: true, error: false, incomplete: false }),
    computed: {
        countLabel() { return this.challenge ? 'Challenges completed' : 'Demons beaten'; },
        pointsLabel() { return this.challenge ? 'Challenge points' : 'Demon points'; },
        rankedPlayers() {
            const metric = this.metric;
            return [...this.players].sort((a, b) => b[metric] - a[metric] || a.user.localeCompare(b.user));
        },
        showingPoints() {
            return this.metric === 'total';
        },
        chartMax() {
            return this.showingPoints ? this.rankedPlayers[0]?.total ?? 0 : this.totalDemons;
        },
        visiblePlayers() {
            return this.rankedPlayers.slice(this.page * pageSize, (this.page + 1) * pageSize);
        },
        totalDemons() {
            return this.players[0]?.demonCount ?? 0;
        },
    },
    template: `
        <main class="page-stats">
            <section class="packs-panel" aria-labelledby="stats-title">
                <h1 id="stats-title">Stats</h1>
                <div class="stats-controls" role="group" aria-label="Chart metric">
                        <button type="button" :aria-pressed="!showingPoints" :class="{ selected: !showingPoints }" @click="setMetric('demonsBeaten')">{{countLabel}}</button>
                        <button type="button" :aria-pressed="showingPoints" :class="{ selected: showingPoints }" @click="setMetric('total')">{{pointsLabel}}</button>
                    </div>
                <p v-if="loading" role="status">Loading player stats…</p>
                <p v-else-if="error" role="status">Could not load player stats. Try refreshing.</p>
                <p v-else-if="!players.length">{{ challenge ? 'No challenge records yet.' : 'No player stats available yet.' }}</p>
                <template v-else>
                    <p v-if="incomplete" role="status">Some data could not load. Stats may be incomplete.</p>
                    <h2>{{ showingPoints ? pointsLabel : countLabel }}</h2>
                    <div class="stats-layout">
                        <canvas v-if="visiblePlayers.length" ref="radar" width="960" height="720" role="img"
                            :aria-label="'Radar chart of ' + (showingPoints ? pointsLabel : countLabel) + '. Exact values are in the table.'"></canvas>
                        <table class="stats-table">
                            <thead><tr><th scope="col">Player</th><th scope="col">{{ showingPoints ? 'Points' : 'Beaten / Listed' }}</th></tr></thead>
                            <tbody>
                                <tr v-for="player in visiblePlayers" :key="player.user">
                                    <th scope="row">{{ player.user }}</th>
                                    <td>{{ showingPoints ? formatValue(player) : player.demonsBeaten + ' / ' + player.demonCount }}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <div v-if="players.length > pageSize" class="stats-controls">
                        <button type="button" :disabled="page === 0" @click="page--">Previous</button>
                        <p aria-live="polite">{{ page * pageSize + 1 }}–{{ page * pageSize + visiblePlayers.length }} of {{ players.length }} players</p>
                        <button type="button" :disabled="(page + 1) * pageSize >= players.length" @click="page++">Next</button>
                    </div>
                </template>
            </section>
        </main>
    `,
    async mounted() {
        try {
            const [players, errors] = await fetchLeaderboard(this.challenge);
            this.players = players;
            this.incomplete = errors.length > 0;
            this.error = this.incomplete && !players.length;
        } catch {
            this.error = true;
        } finally {
            this.loading = false;
        }
    },
    watch: {
        visiblePlayers: { handler: 'drawRadar', flush: 'post' },
    },
    methods: {
        setMetric(metric) {
            if (this.metric === metric) return;
            this.metric = metric;
            this.page = 0;
        },
        formatValue(player) {
            return this.showingPoints ? pointsFormat.format(player.total) : String(player.demonsBeaten);
        },
        drawRadar() {
            const ctx = this.$refs.radar?.getContext('2d');
            if (!ctx || !this.visiblePlayers.length) return;
            const players = this.visiblePlayers;
            const x = 480;
            const y = 360;
            const radius = 238;
            const axes = players.length;
            const angle = (index) => index * Math.PI * 2 / axes - Math.PI / 2;
            const point = (index, distance) => [x + Math.cos(angle(index)) * distance, y + Math.sin(angle(index)) * distance];
            function polygon(distances) {
                ctx.beginPath();
                distances.forEach((distance, index) => {
                    const [px, py] = point(index, distance);
                    if (index === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                });
                ctx.closePath();
            }

            ctx.clearRect(0, 0, 960, 720);
            ctx.strokeStyle = '#464d54';
            ctx.lineWidth = 2;
            for (const fraction of [.25, .5, .75, 1]) {
                if (axes < 3) {
                    ctx.beginPath();
                    ctx.arc(x, y, radius * fraction, 0, Math.PI * 2);
                } else polygon(Array(axes).fill(radius * fraction));
                ctx.stroke();
            }
            players.forEach((player, index) => {
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(...point(index, radius));
                ctx.stroke();
                const [px, py] = point(index, radius + 44);
                ctx.font = 'bold 29px system-ui';
                ctx.fillStyle = '#fafafa';
                ctx.textAlign = 'center';
                ctx.fillText(player.user, px, py, 225);
                ctx.font = '26px system-ui';
                ctx.fillStyle = '#b4fa15';
                ctx.fillText(this.formatValue(player), px, py + 31);
            });

            const distances = players.map((player) => radius * Math.max(0, player[this.metric]) / Math.max(1, this.chartMax));
            if (axes < 3) {
                ctx.beginPath();
                distances.forEach((d, i) => {
                    ctx.moveTo(x, y);
                    ctx.lineTo(...point(i, d));
                });
            } else polygon(distances);
            ctx.fillStyle = '#b4fa1538';
            ctx.strokeStyle = '#b4fa15';
            ctx.lineWidth = 4;
            if (axes >= 3) ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#d7ff8a';
            distances.forEach((distance, index) => {
                ctx.beginPath();
                ctx.arc(...point(index, distance), 6, 0, Math.PI * 2);
                ctx.fill();
            });
        },
    },
};
