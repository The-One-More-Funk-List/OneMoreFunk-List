import List from './pages/List.js';
import Packs from './pages/Packs.js';
import Leaderboard from './pages/Leaderboard.js';
import Stats from './pages/Stats.js';
import Activity from './pages/Activity.js';
import Roulette from './pages/Roulette.js';

const listProps = route => ({ challenge: route.query.list === 'challenges' });

export default [
    { path: '/', component: List, props: listProps },
    { path: '/packs', component: Packs, props: listProps },
    { path: '/leaderboard', component: Leaderboard, props: listProps },
    { path: '/stats', component: Stats, props: listProps },
    { path: '/activity', component: Activity, props: listProps },
    { path: '/roulette', component: Roulette, props: listProps },
];
