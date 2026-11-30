// Time-aware greeting. The local time is read in the browser with Date.
// Nothing is sent to the Pagor API.

const greetingEl = document.getElementById('welcome-greeting');
if (greetingEl) {
  let name = '';
  try { name = localStorage.getItem('pagor_name') || ''; } catch (error) {}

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
    const hour = new Date().getHours();
    greetingEl.textContent = greetingFor(hour) + (name ? ', ' + firstName(name) : '') + '.';
  };

  render();
  window.setInterval(render, 60000);

  // The name may not be cached yet. Read it from the existing session once.
  if (!name) {
    try {
      const token = localStorage.getItem('pagor_session');
      if (token) {
        fetch((window.PAGOR_API_BASE || '') + '/api/me', { headers: { Authorization: 'Bearer ' + token } })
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
