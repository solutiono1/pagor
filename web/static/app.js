(() => {
  'use strict';

  const apiBase = window.PAGOR_API_BASE || '';
  const SESSION_TIMEOUT_MINUTES = 720; // 12 hours, recommended
  const SESSION_TIMEOUT_MS = SESSION_TIMEOUT_MINUTES * 60 * 1000;
  const LAST_ACTIVE_KEY = 'pagor_last_active';
  const SESSION_KEY = 'pagor_session';

  const isAppPage = Boolean(document.querySelector('.app'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clearSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('pagor_name');
      localStorage.removeItem(LAST_ACTIVE_KEY);
    } catch (error) {}
  }

  function markActive() {
    try {
      localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    } catch (error) {}
  }

  // Inactivity across reloads and visits. A tab that was closed for longer
  // than the window starts signed out.
  let token = null;
  try { token = localStorage.getItem(SESSION_KEY); } catch (error) {}
  let lastActive = 0;
  try { lastActive = Number(localStorage.getItem(LAST_ACTIVE_KEY) || 0); } catch (error) {}
  if (token && lastActive && Date.now() - lastActive > SESSION_TIMEOUT_MS) {
    clearSession();
    token = null;
  }
  if (token) markActive();

  // Throttle writes so mousemove does not hammer localStorage.
  let lastWrite = Date.now();
  const onActivity = () => {
    const now = Date.now();
    if (now - lastWrite < 15000) return;
    lastWrite = now;
    markActive();
    if (localStorage.getItem(SESSION_KEY)) resetIdleTimer();
  };
  ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach((event) => {
    document.addEventListener(event, onActivity, { passive: true });
  });

  // In-page idle timer. When it fires, the session is cleared and an app page
  // moves to login. The landing page just updates its own state.
  let idleTimer = null;
  function resetIdleTimer() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      clearSession();
      token = null;
      if (isAppPage) location.href = '/login';
    }, SESSION_TIMEOUT_MS);
  }
  if (token) resetIdleTimer();

  if (isAppPage) {
    // The app page owns its own section routing. Only enforce the timeout.
    if (!token) location.href = '/login';
    const verifiedApp = token
      ? fetch(apiBase + '/api/me', { headers: { Authorization: 'Bearer ' + token } })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null);
    verifiedApp.then((user) => {
      if (!user || !user.sub) {
        clearSession();
        location.href = '/login';
        return;
      }
      try { localStorage.setItem('pagor_known_browser', '1'); } catch (error) {}
    });
  }

  const verified = !isAppPage && token
    ? fetch(apiBase + '/api/me', { headers: { Authorization: 'Bearer ' + token } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    : Promise.resolve(null);

  // Landing nav: Log in is always available. Open account appears for a
  // browser that has signed in before, even after the session ended. A fresh
  // browser gets Sign up instead.
  const KNOWN_KEY = 'pagor_known_browser';
  let knownBrowser = false;
  try { knownBrowser = localStorage.getItem(KNOWN_KEY) === '1'; } catch (error) {}
  const rememberBrowser = () => {
    try { localStorage.setItem(KNOWN_KEY, '1'); } catch (error) {}
  };

  async function openAccount(event) {
    if (event) event.preventDefault();
    const current = localStorage.getItem(SESSION_KEY);
    if (!current) {
      location.href = '/login';
      return;
    }
    const user = await verified;
    if (user && user.sub) {
      markActive();
      rememberBrowser();
      location.href = '/portfolio';
      return;
    }
    clearSession();
    location.href = '/login';
  }

  if (!isAppPage) {
    const login = document.querySelector('.nav-login');
    const cta = document.querySelector('.btn-nav');

    // Three states:
    // 1. Active session -> just "Open account" (straight into the app). No
    //    separate "Log in" button: it would be redundant and confusing next
    //    to a button that already does that.
    // 2. No active session, but this browser has signed in before -> "Open
    //    account" and "Log in", both landing on /login (the session needs a
    //    fresh sign-in either way; "Open account" stays for recognition).
    // 3. Browser has never signed in -> "Log in" and "Sign up".
    const showLoggedOut = () => {
      if (login) { login.hidden = false; login.textContent = 'Log in'; login.setAttribute('href', '/login'); }
      if (cta) {
        cta.removeEventListener('click', openAccount);
        if (knownBrowser) {
          cta.textContent = 'Open account';
          cta.setAttribute('href', '/login');
        } else {
          cta.textContent = 'Sign up';
          cta.setAttribute('href', '/signup');
        }
      }
      clearSession();
    };
    const showLoggedIn = () => {
      if (login) login.hidden = true;
      if (cta) {
        cta.textContent = 'Open account';
        cta.setAttribute('href', '#');
        cta.addEventListener('click', openAccount);
      }
      rememberBrowser();
    };

    if (token) {
      // Assume logged in for the first paint (avoids a login/open-account
      // flash while /api/me resolves); correct it if the session turns out
      // to be invalid.
      showLoggedIn();
      verified.then((user) => {
        if (!user || !user.sub) showLoggedOut();
      });
    } else {
      showLoggedOut();
    }
  }

  // Product and Developers dropdowns. Hover opens, click toggles, escape and
  // outside clicks close. Only one panel is shown at a time.
  const navPanel = document.getElementById('nav-panel');
  const navGroups = Array.from(document.querySelectorAll('.nav-group[data-menu]'));
  if (navPanel && navGroups.length) {
    let closeTimer = null;

    const closeNavPanel = () => {
      clearTimeout(closeTimer);
      navPanel.classList.remove('open');
      for (const group of navGroups) {
        group.querySelector('.nav-trigger')?.setAttribute('aria-expanded', 'false');
      }
    };

    const openNavPanel = (group) => {
      clearTimeout(closeTimer);
      const trigger = group.querySelector('.nav-trigger');
      const name = group.dataset.menu;
      if (!trigger) return;
      for (const set of navPanel.querySelectorAll('.panel-set')) {
        set.hidden = set.dataset.set !== name;
      }
      const nav = group.closest('.nav');
      if (nav) {
        const triggerRect = trigger.getBoundingClientRect();
        const navRect = nav.getBoundingClientRect();
        navPanel.style.setProperty('--panel-left', (triggerRect.left + triggerRect.width / 2 - navRect.left) + 'px');
      }
      navPanel.classList.add('open');
      for (const other of navGroups) {
        other.querySelector('.nav-trigger')?.setAttribute('aria-expanded', String(other === group));
      }
    };

    for (const group of navGroups) {
      const trigger = group.querySelector('.nav-trigger');
      if (!trigger) continue;
      group.addEventListener('mouseenter', () => openNavPanel(group));
      group.addEventListener('mouseleave', () => {
        closeTimer = setTimeout(closeNavPanel, 140);
      });
      trigger.addEventListener('click', (event) => {
        event.preventDefault();
        if (trigger.getAttribute('aria-expanded') === 'true') closeNavPanel();
        else openNavPanel(group);
      });
      trigger.addEventListener('focus', () => openNavPanel(group));
    }

    navPanel.addEventListener('mouseenter', () => clearTimeout(closeTimer));
    navPanel.addEventListener('mouseleave', () => {
      closeTimer = setTimeout(closeNavPanel, 140);
    });
    document.addEventListener('click', (event) => {
      if (!event.target.closest('.nav-group') && !event.target.closest('#nav-panel')) closeNavPanel();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeNavPanel();
    });
  }

  // FAQ accordion. All closed by default; one open at a time; plus becomes x.
  const faqItems = Array.from(document.querySelectorAll('.faq-item'));
  if (faqItems.length) {
    for (const item of faqItems) {
      const button = item.querySelector('.faq-q');
      if (!button) continue;
      button.addEventListener('click', () => {
        const willOpen = !item.classList.contains('open');
        for (const other of faqItems) {
          other.classList.remove('open');
          other.querySelector('.faq-q')?.setAttribute('aria-expanded', 'false');
        }
        if (willOpen) {
          item.classList.add('open');
          button.setAttribute('aria-expanded', 'true');
        }
      });
    }
  }

  // Copy the support email when the address button is clicked.
  const copySupport = document.getElementById('copy-support-email');
  if (copySupport) {
    copySupport.addEventListener('click', () => {
      const text = 'hello@usepagor.xyz';
      const done = () => {
        const original = copySupport.textContent;
        copySupport.textContent = 'Copied';
        window.setTimeout(() => { copySupport.textContent = original; }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(() => {});
      }
    });
  }

  // Scroll story: reveal Send, Pay teams, Prove, Settle one after another.
  const story = document.getElementById('story');
  if (story) {
    const lines = Array.from(story.querySelectorAll('.story-line'));
    const counted = new WeakSet();
    const countUp = (line) => {
      if (counted.has(line)) return;
      counted.add(line);
      for (const el of line.querySelectorAll('[data-count]')) {
        const target = Number(el.dataset.count) || 0;
        const start = performance.now();
        const step = (now) => {
          const p = Math.min(1, (now - start) / 700);
          el.textContent = String(Math.round(target * p));
          if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
    };
    const updateStory = () => {
      const total = Math.max(1, story.offsetHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, -story.getBoundingClientRect().top / total));
      const index = Math.min(lines.length - 1, Math.floor(progress * lines.length));
      lines.forEach((line, i) => {
        const revealed = i <= index;
        line.classList.toggle('revealed', revealed);
        line.classList.toggle('current', i === index);
        if (revealed) countUp(line);
      });
    };
    window.addEventListener('scroll', updateStory, { passive: true });
    window.addEventListener('resize', updateStory);
    updateStory();
  }

  // Nav: transparent over the hero at the top, compact island after scrolling.
  const nav = document.getElementById('nav');
  if (nav && !reduce) {
    let ticking = false;
    const updateNav = () => {
      nav.classList.toggle('island', window.scrollY > 24);
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateNav);
    }, { passive: true });
  }

  // Footer reveal on the home page. The footer is fixed, so progress is based
  // on how close the page is to the reserved footer space.
  const footer = document.querySelector('.home .footer');
  const revealFooter = () => {
    if (!footer) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const start = Math.max(0, max - 640);
    const progress = max <= start ? 1 : Math.min(1, Math.max(0, (window.scrollY - start) / (max - start)));
    document.documentElement.style.setProperty('--fp', progress.toFixed(3));
  };
  if (footer) {
    window.addEventListener('scroll', revealFooter, { passive: true });
    window.addEventListener('resize', revealFooter);
    revealFooter();
  }

  // Back to top button in the footer.
  const topButton = document.querySelector('[data-top]');
  if (topButton) {
    topButton.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    });
  }

})();
