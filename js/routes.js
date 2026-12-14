import List from './pages/List.js';
import Packs from './pages/Packs.js';
import Leaderboard from './pages/Leaderboard.js';
import Stats from './pages/Stats.js';
import Activity from './pages/Activity.js';
import Roulette from './pages/Roulette.js';

export default [
    { path: '/', component: List },
    { path: '/packs', component: Packs },
    { path: '/leaderboard', component: Leaderboard },
    { path: '/stats', component: Stats },
    { path: '/activity', component: Activity },
    { path: '/roulette', component: Roulette },
];
