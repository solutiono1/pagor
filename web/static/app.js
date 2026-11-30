(() => {
  'use strict';

  const apiBase = window.EDJ_API_BASE || '';
  const SESSION_TIMEOUT_MINUTES = 720; // 12 hours, recommended
  const SESSION_TIMEOUT_MS = SESSION_TIMEOUT_MINUTES * 60 * 1000;
  const LAST_ACTIVE_KEY = 'pagor_last_active';
  const SESSION_KEY = 'edj_session';

  const isAppPage = Boolean(document.querySelector('.app'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clearSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('edj_name');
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
      }
    });
  }

  const verified = !isAppPage && token
    ? fetch(apiBase + '/api/me', { headers: { Authorization: 'Bearer ' + token } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    : Promise.resolve(null);

  // Landing page: one Get started path. It checks the session, then goes to
  // the app or to login. No Dashboard or Open app duplicates.
  async function start() {
    const current = localStorage.getItem(SESSION_KEY);
    if (!current) {
      location.href = '/login';
      return;
    }
    const user = await verified;
    if (user && user.sub) {
      markActive();
      location.href = '/portfolio';
      return;
    }
    clearSession();
    location.href = '/login';
  }

  if (!isAppPage) {
    const getStartedLinks = Array.from(document.querySelectorAll('a[href="/signup"], a.btn-nav'))
      .filter((a) => /get started/i.test(a.textContent || ''));
    for (const link of getStartedLinks) {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        start();
      });
    }

    // If a valid session exists, the nav should not offer "Log in".
    if (token) {
      verified.then((user) => {
        if (!user || !user.sub) return;
        const login = document.querySelector('.nav-login');
        if (!login) return;
        login.textContent = 'Log out';
        login.setAttribute('href', '#');
        login.addEventListener('click', (event) => {
          event.preventDefault();
          clearSession();
          location.href = '/';
        });
      });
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

  // Cloud iOS simulator. If config supplies an embed URL, show the live
  // iframe. Otherwise keep the honest fallback card.
  const embed = document.getElementById('ios-embed');
  const embedFrame = document.getElementById('ios-embed-iframe');
  const preview = document.getElementById('ios-preview-card');
  const embedUrl = window.PAGOR_IOS_EMBED_URL || '';
  const appUrl = window.PAGOR_IOS_APP_URL || '';
  const previewLink = document.getElementById('ios-preview-link');
  if (previewLink && appUrl) previewLink.href = appUrl;
  if (embed && embedFrame) {
    if (embedUrl) {
      embed.hidden = false;
      if (preview) preview.hidden = true;
      embedFrame.src = embedUrl;

      // Revyl embeds start on demand. When autostart is on, send the start
      // command once the frame is loaded and the simulator is visible.
      let frameReady = false;
      let embedVisible = false;
      let embedStarted = false;
      let startAttempts = 0;
      const autoStart = window.PAGOR_IOS_AUTOSTART === true && embedUrl.includes('app.revyl.ai');
      const startEmbed = () => {
        if (!autoStart || embedStarted || !frameReady || !embedVisible) return;
        if (!embedFrame.contentWindow) return;
        embedFrame.contentWindow.postMessage({ type: 'revyl-embed-start' }, '*');
        startAttempts += 1;
        if (startAttempts < 6) {
          window.setTimeout(startEmbed, 900);
        }
      };
      embedFrame.addEventListener('load', () => {
        frameReady = true;
        startEmbed();
      });
      window.addEventListener('message', (event) => {
        if (event.source !== embedFrame.contentWindow) return;
        if (event.data && event.data.type === 'revyl-embed-started') embedStarted = true;
      });

      if (reduce || !('IntersectionObserver' in window)) {
        embed.classList.add('in');
        embedVisible = true;
        startEmbed();
      } else {
        const observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              embedVisible = true;
              embed.classList.add('in');
              startEmbed();
              observer.disconnect();
            }
          }
        }, { threshold: 0.25 });
        observer.observe(embed);
      }

      // If Revyl cannot start, show the fallback card instead of a blank frame.
      window.addEventListener('message', (event) => {
        if (event.source !== embedFrame.contentWindow) return;
        if (event.data && event.data.type === 'revyl-embed-error') {
          embed.hidden = true;
          if (preview) preview.hidden = false;
        }
      });
    } else {
      embed.hidden = true;
    }
  }
})();
