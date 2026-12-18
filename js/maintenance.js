(() => {
    const offline = document.documentElement.hasAttribute('data-maintenance');
    let checking = false;
    async function check() {
        if (checking || document.hidden) return;
        checking = true;
        try {
            const response = await fetch('/api/maintenance', { cache: 'no-store' });
            if (!response.ok) return;
            const { maintenance, blocked = maintenance } = await response.json();
            if (typeof blocked === 'boolean' && offline !== blocked) location.reload();
        } catch {
            // Retry on the next check when the connection returns.
        } finally { checking = false; }
    }
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('hashchange', check);
    setInterval(check, 30000);
})();