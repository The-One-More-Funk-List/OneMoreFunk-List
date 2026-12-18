import { iconKey, loadIcons } from '../avatars.js';
import { fetchLeaderboard } from '../content.js';
import { localize } from '../util.js';

import Spinner from '../components/Spinner.js';

export default {
    props: { challenge: Boolean },
    components: {
        Spinner,
    },
    data: () => ({
        leaderboard: [],
        loading: true, icons: new Map(),
        selected: 0,
        err: [],
    }),
    template: `
        <main v-if="loading">
            <Spinner></Spinner>
        </main>
        <main v-else class="page-leaderboard-container">
            <section v-if="!leaderboard.length" class="empty-category">
                <h2>{{ challenge ? 'Challenge points' : 'Demon points' }}</h2>
                <p>{{err.length ? 'Could not load rankings.' : challenge ? 'No challenge records yet.' : 'No demon records yet.'}}</p>
            </section>
            <div v-else class="page-leaderboard">
                <div class="error-container">
                    <p class="error" v-if="err.length > 0">
                        Leaderboard may be incorrect, as the following levels could not be loaded: {{ err.join(', ') }}
                    </p>
                </div>
                <div class="board-container" role="region" aria-label="Player rankings" tabindex="0">
                    <table class="board">
                        <tr v-for="(ientry, i) in leaderboard">
                            <td class="rank">
                                <p class="type-label-lg">#{{ i + 1 }}</p>
                            </td>
                            <td class="total">
                                <p class="type-label-lg">{{ localize(ientry.total) }}</p>
                            </td>
                            <td class="user" :class="{ 'active': selected == i }">
                                <button @click="selected = i">
                                    <img class="player-icon" :src="iconFor(ientry.user)" alt="">
                                    <span class="type-label-lg">{{ ientry.user }}</span>
                                </button>
                            </td>
                        </tr>
                    </table>
                </div>
                <div class="player-container">
                    <div class="player" v-if="entry">
                        <h1><img class="player-icon" :src="iconFor(entry.user)" alt="">#{{ selected + 1 }} {{ entry.user }}</h1>
                        <h3>{{ localize(entry.total) }} {{ challenge ? 'challenge' : 'demon' }} points</h3>
                        <details class="pack-disclosure" :key="'demons-' + selected">
                            <summary>{{ challenge ? 'Challenges completed' : 'Demons beaten' }} · {{ entry.demonsBeaten ?? 0 }}/{{ entry.demonCount ?? 0 }}</summary>
                            <p v-if="!entry.missingDemons?.length">{{ challenge ? 'All challenges completed.' : 'No missing demons.' }}</p>
                            <template v-else>
                                <p>{{ entry.missingDemons.length }} still to beat</p>
                                <ul class="pack-levels player-records" :aria-label="challenge ? 'Missing challenges' : 'Missing demons'" tabindex="0">
                                    <li v-for="demon in entry.missingDemons" :key="demon.path">{{ demon.name }} <span>{{ demon.rank <= 75 ? '#' + demon.rank : 'Legacy' }}</span></li>
                                </ul>
                            </template>
                        </details>
                        <details v-if="!challenge" class="pack-disclosure" :key="'packs-' + selected">
                            <summary>Pack progress · {{ entry.packsFinished ?? 0 }}/{{ entry.packProgress?.length ?? 0 }} finished</summary>
                            <p>{{ localize(entry.packBonus ?? 0) }} bonus points earned</p>
                            <p v-if="!entry.packProgress?.length">No packs available yet.</p>
                            <ul v-else class="player-records pack-items" aria-label="Pack progress by pack" tabindex="0">
                                <li v-for="pack in entry.packProgress" :key="pack.id">
                                    <details class="pack-disclosure">
                                        <summary>{{ pack.name }} · {{ pack.done }}/{{ pack.total }} levels</summary>
                                        <p>{{ pack.done === pack.total ? 'Completed · +' : 'Bonus: ' }}{{ localize(pack.bonus) }} points</p>
                                        <progress :value="pack.done" :max="pack.total" :aria-label="pack.name + ' progress'"></progress>
                                        <ul class="pack-levels">
                                            <li v-for="level in pack.levels" :key="level.path">
                                                {{ level.name }}
                                                <span :class="{ 'pack-complete': level.completed }">{{ level.completed ? 'Completed' : 'To beat' }}</span>
                                            </li>
                                        </ul>
                                    </details>
                                </li>
                            </ul>
                        </details>
                        <div class="player-records" :key="selected" role="region" aria-label="Player level records" tabindex="0">
                            <h2 v-if="entry.verified.length > 0">Verified ({{ entry.verified.length}})</h2>
                            <table class="table">
                                <tr v-for="score in entry.verified">
                                    <td class="rank">
                                        <p>#{{ score.rank }}</p>
                                    </td>
                                    <td class="level">
                                        <a class="type-label-lg" target="_blank" :href="score.link">{{ score.level }}</a>
                                    </td>
                                    <td class="score">
                                        <p>+{{ localize(score.score) }}</p>
                                    </td>
                                </tr>
                            </table>
                            <h2 v-if="entry.completed.length > 0">Completed ({{ entry.completed.length }})</h2>
                            <table class="table">
                                <tr v-for="score in entry.completed">
                                    <td class="rank">
                                        <p>#{{ score.rank }}</p>
                                    </td>
                                    <td class="level">
                                        <a class="type-label-lg" target="_blank" :href="score.link">{{ score.level }}</a>
                                    </td>
                                    <td class="score">
                                        <p>+{{ localize(score.score) }}</p>
                                    </td>
                                </tr>
                            </table>
                            <h2 v-if="entry.progressed.length > 0">Progressed ({{entry.progressed.length}})</h2>
                            <table class="table">
                                <tr v-for="score in entry.progressed">
                                    <td class="rank">
                                        <p>#{{ score.rank }}</p>
                                    </td>
                                    <td class="level">
                                        <a class="type-label-lg" target="_blank" :href="score.link">{{ score.percent }}% {{ score.level }}</a>
                                    </td>
                                    <td class="score">
                                        <p>+{{ localize(score.score) }}</p>
                                    </td>
                                </tr>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    `,
    computed: {
        entry() {
            return this.leaderboard[this.selected];
        },
    },
    async mounted() {
        loadIcons().then(icons => { this.icons = icons; });
        const [leaderboard, err] = await fetchLeaderboard(this.challenge);
        this.leaderboard = leaderboard;
        this.err = err;
        // Hide loading spinner
        this.loading = false;
    },
    methods: {
        iconFor(name) { return this.icons.get(iconKey(name)) || '/assets/default-player.svg'; },
        localize,
    },
};
