import routes from './routes.js';

export const store = Vue.reactive({
    dark: true,
});

const app = Vue.createApp({
    data: () => ({ store }),
});
const router = VueRouter.createRouter({
    history: VueRouter.createWebHashHistory(),
    routes,
});

app.use(router);

app.mount('#app');

fetch('/api/status', { cache: 'no-store' })
    .then((response) => response.json())
    .then(({ enabled }) => {
        const link = document.querySelector('.nav__cta');
        if (!enabled || !link) return;
        link.href = '/submit-record';
        link.removeAttribute('target');
        link.removeAttribute('rel');
    })
    .catch(() => {});
