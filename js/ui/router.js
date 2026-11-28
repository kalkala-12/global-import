/** ניתוב לפי hash: ‎#/customers/abc → { path: ['customers','abc'] } */
export function createRouter(routes, onNotFound) {
  function match(hash) {
    const path = (hash.replace(/^#\/?/, '').split('?')[0] || '').split('/').filter(Boolean);
    const query = Object.fromEntries(new URLSearchParams(hash.split('?')[1] || ''));
    for (const r of routes) {
      const parts = r.pattern.split('/').filter(Boolean);
      if (parts.length !== path.length) continue;
      const params = {};
      if (parts.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = decodeURIComponent(path[i])), true) : p === path[i]))) {
        return { route: r, params, query };
      }
    }
    return null;
  }
  let seq = 0;
  async function run() {
    const m = match(location.hash || '#/');
    if (!m) return onNotFound();
    const my = ++seq;
    // פס טעינה דק למעלה אם המסך לוקח יותר מרבע שנייה
    const t = setTimeout(() => document.body.classList.add('is-loading'), 250);
    try { await m.route.render(m.params, m.query); }
    catch (e) { console.error(e); if (my === seq) m.route.onError?.(e); }
    finally { clearTimeout(t); if (my === seq) document.body.classList.remove('is-loading'); }
  }
  window.addEventListener('hashchange', run);
  return { run, go: (hash) => { if (location.hash === hash) run(); else location.hash = hash; } };
}
