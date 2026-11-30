// Time-aware greeting. The timezone and local time are read in the browser
// with Intl. They are never sent to the Pagor API.

const greetingEl = document.getElementById('welcome-greeting');
if (greetingEl) {
  const dateEl = document.getElementById('welcome-date');
  const timeEl = document.getElementById('welcome-time');
  const zoneEl = document.getElementById('welcome-zone');

  let name = '';
  try { name = localStorage.getItem('edj_name') || ''; } catch (error) {}

  const firstName = (value) => {
    const clean = String(value || '').trim();
    if (!clean) return '';
    if (clean.includes('@')) return clean.split('@')[0].split(/[._-]/)[0];
    return clean.split(/\s+/)[0];
  };

  const greetingFor = (hour) => {
    if (hour < 5) return 'Good night';
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    if (hour < 21) return 'Good evening';
    return 'Good night';
  };

  const render = () => {
    const now = new Date();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
    let shortZone = '';
    try {
      shortZone = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' })
        .formatToParts(now)
        .find((part) => part.type === 'timeZoneName')?.value || '';
    } catch (error) {}

    greetingEl.textContent = greetingFor(now.getHours()) + (name ? ', ' + firstName(name) : '') + '.';
    if (dateEl) dateEl.textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    if (timeEl) timeEl.textContent = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (zoneEl) zoneEl.textContent = [shortZone, zone].filter(Boolean).join(' · ');
  };

  render();
  window.setInterval(render, 30000);

  // The name may not be cached yet. Read it from the existing session and
  // refresh the greeting once it arrives.
  if (!name) {
    try {
      const token = localStorage.getItem('edj_session');
      if (token) {
        fetch((window.EDJ_API_BASE || '') + '/api/me', { headers: { Authorization: 'Bearer ' + token } })
          .then((response) => (response.ok ? response.json() : null))
          .then((user) => {
            if (user && user.name) {
              name = user.name;
              render();
            }
          })
          .catch(() => {});
      }
    } catch (error) {}
  }
}
