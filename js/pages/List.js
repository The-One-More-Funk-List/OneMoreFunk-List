import { iconKey, loadIcons } from '../avatars.js';
import { store } from "../main.js";
import { embed, medalId } from "../util.js";
import { score } from "../score.js";
import { fetchEditors, fetchList } from "../content.js";

import Spinner from "../components/Spinner.js";
import LevelAuthors from "../components/List/LevelAuthors.js";

const roleIconMap = {
    owner: "crown",
    admin: "user-gear",
    helper: "user-shield",
    dev: "code",
    trial: "user-lock",
};

// Layout adapted from TheShittyList (https://tsl.pages.dev/).
export default {
    props: { challenge: Boolean },
    components: { Spinner, LevelAuthors },
    template: `
        <main v-if="loading">
            <Spinner></Spinner>
        </main>
        <main v-else class="page-list">
            <section v-if="!list?.length" class="empty-category">
                <h2>{{ challenge ? 'Challenge List' : 'Demon List' }}</h2>
                <p>{{ !list ? 'Could not load the list. Try refreshing.' : challenge ? 'No challenges have been added yet.' : 'No demons have been added yet.' }}</p>
            </section>
            <div v-if="list?.length" class="list-container level-browser">
                <div class="level-search" v-if="list?.length" role="search">
                    <div class="section-title"><h2>{{ challenge ? 'Challenge List' : 'Demon List' }}</h2><small>{{ list.length }} levels</small></div>
                    <input id="level-search" type="search" v-model="searchQuery" aria-label="Search levels" placeholder="Search levels…" autocomplete="off">
                </div>
                <div class="level-results" ref="levelResults">
                    <p v-if="searchQuery.trim() && !visibleLevels.length" class="no-results" role="status">No matching levels.</p>
                    <table class="list" v-if="visibleLevels.length">
                        <tr v-for="{ level, err, i } in visibleLevels" :key="i">
                            <td class="rank">
                                <p v-if="i + 1 <= 75" class="type-label-lg">#{{ i + 1 }}</p>
                                <p v-else class="type-label-lg">Legacy</p>
                            </td>
                            <td class="level" :class="{ 'active': selected == i, 'error': !level }">
                                <button @click="selected = i; toggledShowcase = false; playing = false; filter = 'All records'; copied = false">
                                    <span v-if="challenge" class="challenge-bolt" aria-hidden="true">ϟ</span>
                                    <span v-else class="demon" :data-demon="difficulty(level)" :title="difficulty(level) + ' Demon'" aria-hidden="true"></span>
<span class="type-label-lg">{{ level?.name || \`Error (\${err}.json)\` }}</span>
                                </button>
                            </td>
                        </tr>
                    </table>
                </div>
            </div>
            <div v-if="list?.length" class="level-container">
                <div class="level" v-if="level">
                    <section class="feature">
    <div v-if="playing" ref="player" class="preview-player" :class="{'fill-window': fillWindow}" @fullscreenchange="syncFullscreen">
        <iframe class="video" title="Level video" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen :src="video + (isMedal ? '?autoplay=1' : '?autoplay=1&fs=1&playsinline=1')"></iframe>
        <button type="button" class="expand-video" @click="toggleFullscreen">
            <span aria-hidden="true">⛶</span>{{ full || fillWindow ? 'Exit fullscreen' : 'Fullscreen' }}
        </button>
    </div>
    <button v-else class="poster" :class="{'medal-poster':isMedal}" @click="playing = true" :aria-label="'Play ' + level.name">
        <img v-if="!isMedal && video.split('/').pop()" :src="'https://i.ytimg.com/vi/' + video.split('/').pop() + '/hqdefault.jpg'" alt="" :key="video" @error="$event.target.hidden = true">
        <span class="caption"><b class="display">#{{selected+1}}</b><h1>{{level.name}}</h1><em class="display">by {{level.author}}</em></span>
        <span class="play" aria-hidden="true">▶</span>
    </button>
    <a v-if="isMedal" class="medal-link" :href="sourceVideo" target="_blank" rel="noopener noreferrer">Watch on Medal ↗</a>
    <div class="metrics">
        <div>{{challenge ? 'Challenge points' : 'Demon points'}}<strong>{{score(selected+1,100,level.percentToQualify)}}</strong></div>
        <div>To qualify<strong>{{selected < 75 ? level.percentToQualify + '%' : selected < 150 ? '100%' : 'Closed'}}</strong></div>
        <button @click="copyId" :aria-label="'Copy level ID ' + level.id">Level ID<strong>{{copied ? 'Copied!' : level.id}} ⧉</strong></button>
    </div>
</section>
<section class="runs">
    <div class="section-title"><h2>Records <small>{{runs.length}}</small></h2>
        <select aria-label="Filter records" v-model="filter"><option>All records</option><option>Completions</option><option>Progress</option></select>
    </div>
    <div class="run" v-for="r in runs">
        <img class="player-icon" :src="iconFor(r.user)" alt="">
        <div><a :href="r.link || undefined" target="_blank" rel="noopener">{{r.user}}</a> <small v-if="r.verified">Verifier</small>
        <small v-if="r.mobile">Mobile</small> <small v-if="r.hz">{{r.hz}}Hz</small></div>
        <progress :value="r.percent" max="100" :aria-label="r.user" :class="{partial:r.percent < 100}"></progress>
        <b>{{r.percent}}%</b>
    </div>
    <p v-if="!runs.length">No matching records.</p>
</section>
<details class="credits"><summary>Level details &amp; credits</summary>
    <LevelAuthors :author="level.author" :creators="level.creators" :verifier="level.verifier"></LevelAuthors>
    <p>Password · {{level.password || 'Free to Copy'}} &nbsp; Handcam · {{level.handcam || 'Not Needed'}}</p>
    <button v-if="level.showcase" @click="toggledShowcase = !toggledShowcase; playing = true">{{toggledShowcase ? 'Show verification' : 'Show showcase'}}</button>
</details>
                </div>
                <div v-else class="level" style="height: 100%; justify-content: center; align-items: center;">
                    <p>{{ list?.length === 0 ? 'No levels are currently listed.' : '(ノಠ益ಠ)ノ彡┻━┻' }}</p>
                </div>
            </div>
            <div class="meta-container">
                <div class="meta">
                    <div class="errors" v-show="errors.length > 0">
                        <p class="error" v-for="error of errors">{{ error }}</p>
                    </div>
                    <template v-if="editors">
                        <h3>List Editors</h3>
                        <ol class="editors">
                            <li v-for="editor in editors">
                                <img :src="\`/assets/\${roleIconMap[editor.role]}\${store.dark ? '-dark' : ''}.svg\`" :alt="editor.role">
                                <a v-if="editor.link" class="type-label-lg link" target="_blank" :href="editor.link">{{ editor.name }}</a>
                                <p v-else>{{ editor.name }}</p>
                            </li>
                        </ol>
                    </template>
                    <p><a class="link" href="./editor.html">Developer editor</a></p>
                    <h3>Submission Requirements</h3>
                    <p>
                        Achieved the record without using hacks (however, FPS bypass is allowed, up to 360fps)
                    </p>
                    <p>
                        Achieved the record on the level that is listed on the site - please check the level ID before you submit a record
                    </p>
                    <p>
                        Do not use secret routes or bug routes
                    </p>
                    <p>
                        Do not use easy modes, only a record of the unmodified level qualifies
                    </p>
                </div>
            </div>
        </main>
    `,
    data: () => ({
        list: [],
        editors: [],
        loading: true, icons: new Map(),
        selected: 0, playing:false, full:false, fillWindow:false, copied:false, filter:'All records',
        searchQuery: "",
        toggledShowcase: false,
        errors: [],
        roleIconMap,
        store
    }),
    computed: {
        runs() {
            const {verifier,verification,records=[]} = this.level;
            const rows = records.slice();
            if (verifier) {
                const index = rows.findIndex(r=>r.user===verifier && +r.percent===100);
                const existing = index < 0 ? {} : rows.splice(index,1)[0];
                rows.unshift({...existing,user:verifier,link:verification || existing.link,percent:100,verified:true});
            }
            return rows.filter(r=>this.filter==='All records'||(this.filter==='Completions' ? +r.percent===100 : +r.percent<100));
        },
        visibleLevels() {
            const query = this.searchQuery.trim().toLowerCase();
            return (this.list ?? [])
                .map(([level, err], i) => ({ level, err, i }))
                .filter(({ level }) => !query || level?.name?.toLowerCase().includes(query));
        },
        level() {
            return this.list?.[this.selected]?.[0];
        },
        sourceVideo() {
            return (this.toggledShowcase && this.level.showcase) || this.level.verification || '';
        },
        isMedal() { return Boolean(medalId(this.sourceVideo)); },
        video() { return embed(this.sourceVideo); },
    },
    watch: {
        searchQuery() {
            if (this.$refs.levelResults) this.$refs.levelResults.scrollTop = 0;
        },
    },
    beforeUnmount() {
        document.removeEventListener('keydown', this.exitWindow);
    },
    async mounted() {
        loadIcons().then(icons => { this.icons = icons; });
        document.addEventListener('keydown', this.exitWindow);
        // Hide loading spinner
        this.list = await fetchList({ challenge: this.challenge });
        this.editors = await fetchEditors();

        // Error handling
        if (!this.list) {
            this.errors = [
                "Failed to load list. Retry in a few minutes or notify list staff.",
            ];
        } else {
            this.errors.push(
                ...this.list
                    .filter(([_, err]) => err)
                    .map(([_, err]) => {
                        return `Failed to load level. (${err}.json)`;
                    })
            );
            if (!this.editors) {
                this.errors.push("Failed to load list editors.");
            }
        }

        this.loading = false;
    },
    methods: {
        iconFor(name) { return this.icons.get(iconKey(name)) || '/assets/default-player.svg'; },
        difficulty(level) {
            return ['Medium','Hard','Insane','Extreme'].includes(level?.difficulty) ? level.difficulty : 'Easy';
        },
        syncFullscreen() {
            this.full = !!this.$refs.player && document.fullscreenElement === this.$refs.player;
        },
        exitWindow(event) {
            if (event.key === 'Escape') this.fillWindow = false;
        },
        async toggleFullscreen() {
            const player = this.$refs.player;
            if (this.fillWindow) {
                this.fillWindow = false;
            } else if (document.fullscreenElement === player) {
                await document.exitFullscreen();
            } else {
                try {
                    await player.requestFullscreen();
                } catch {
                    if (this.$refs.player === player) this.fillWindow = true;
                }
            }
        },
        async copyId() {
            const id=this.level.id;
            try { await navigator.clipboard.writeText(String(id)); }
            catch { window.prompt('Copy level ID',String(id)); return; }
            if(this.level.id===id) this.copied=true;
            setTimeout(()=>this.copied=false,1500);
        },
        embed,
        score,
    },
};
