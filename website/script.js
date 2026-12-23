(() => {
  'use strict';

  // Single source of verified release metadata shared across header, hero, downloads, and footer
  const RELEASE_META = {
    version: 'v2.2.0',
    releasesUrl: 'https://github.com/infinity-me/MySpace-Notes-app/releases',
    repoUrl: 'https://github.com/infinity-me/MySpace-Notes-app',
    android: {
      size: '58.9 MB',
      mib: '56.2 MiB',
      url: 'https://github.com/infinity-me/MySpace-Notes-app/releases/download/v2.2.0/app-release.apk',
      sha256: '55b43ade4f9a5462dc8829fb9630060dc4c3cab6d07815ec61d326077ac71497',
    },
    windows: {
      size: '90.5 MB',
      mib: '86.4 MiB',
      file: 'MySpace-Setup-2.2.0-x64.exe',
      url: 'https://github.com/infinity-me/MySpace-Notes-app/releases/download/v2.2.0/MySpace-Setup-2.2.0-x64.exe',
      sha256: '2670bffeedf5154732300dae7be21764432b324fa35c36d4d7eedfda9cb42f35',
    },
  };

  function syncReleaseMetadata() {
    document.querySelectorAll('[data-release-version]').forEach((el) => {
      el.textContent = RELEASE_META.version;
    });
    document.querySelectorAll('[data-release-android-size]').forEach((el) => {
      el.textContent = RELEASE_META.android.size;
    });
    document.querySelectorAll('[data-release-android-mib]').forEach((el) => {
      el.textContent = RELEASE_META.android.mib;
    });
    document.querySelectorAll('[data-release-android-sha]').forEach((el) => {
      el.textContent = RELEASE_META.android.sha256;
    });
    document.querySelectorAll('[data-release-android-copy]').forEach((el) => {
      el.setAttribute('data-copy', RELEASE_META.android.sha256);
    });
    document.querySelectorAll('[data-release-android-link]').forEach((el) => {
      el.setAttribute('href', RELEASE_META.android.url);
    });
    document.querySelectorAll('[data-release-windows-size]').forEach((el) => {
      el.textContent = RELEASE_META.windows.size;
    });
    document.querySelectorAll('[data-release-windows-mib]').forEach((el) => {
      el.textContent = RELEASE_META.windows.mib;
    });
    document.querySelectorAll('[data-release-windows-file]').forEach((el) => {
      el.textContent = RELEASE_META.windows.file;
    });
    document.querySelectorAll('[data-release-windows-sha]').forEach((el) => {
      el.textContent = RELEASE_META.windows.sha256;
    });
    document.querySelectorAll('[data-release-windows-copy]').forEach((el) => {
      el.setAttribute('data-copy', RELEASE_META.windows.sha256);
    });
    document.querySelectorAll('[data-release-windows-link]').forEach((el) => {
      el.setAttribute('href', RELEASE_META.windows.url);
    });
    document.querySelectorAll('[data-release-history-link]').forEach((el) => {
      el.setAttribute('href', RELEASE_META.releasesUrl);
    });
    document.querySelectorAll('[data-release-repo-link]').forEach((el) => {
      el.setAttribute('href', RELEASE_META.repoUrl);
    });
  }

  // Theme management: system preference on first visit, manual choice persisted
  const html = document.documentElement;
  const THEME_KEY = 'myspace_theme';
  const themeBtn = document.getElementById('themeToggle');
  const iconSun = document.getElementById('iconSun');
  const iconMoon = document.getElementById('iconMoon');
  const metaThemeColor = document.getElementById('metaThemeColor');
  const mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function applyTheme(next) {
    const theme = next === 'dark' ? 'dark' : 'light';
    if (theme === 'dark') {
      html.setAttribute('data-theme', 'dark');
    } else {
      html.removeAttribute('data-theme');
    }
    if (iconSun && iconMoon) {
      iconSun.hidden = theme !== 'dark';
      iconMoon.hidden = theme === 'dark';
    }
    if (themeBtn) {
      themeBtn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      themeBtn.setAttribute('title', theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode');
    }
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', theme === 'dark' ? '#111110' : '#FAF8F4');
    }
  }

  function resolveInitialTheme() {
    try {
      const stored = localStorage.getItem(THEME_KEY);
      if (stored === 'dark' || stored === 'light') return stored;
    } catch (_) {}
    return mediaDark && mediaDark.matches ? 'dark' : 'light';
  }

  applyTheme(resolveInitialTheme());

  themeBtn?.addEventListener('click', () => {
    const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
    applyTheme(next);
  });

  if (mediaDark && typeof mediaDark.addEventListener === 'function') {
    mediaDark.addEventListener('change', (e) => {
      try {
        const stored = localStorage.getItem(THEME_KEY);
        if (stored === 'dark' || stored === 'light') return;
      } catch (_) {}
      applyTheme(e.matches ? 'dark' : 'light');
    });
  }

  // Mobile Menu Drawer with keyboard Escape + outside dismissal
  const menuBtn = document.getElementById('mobileMenuBtn');
  const drawer = document.getElementById('mobileDrawer');
  function closeDrawer(restoreFocus) {
    if (!menuBtn || !drawer || drawer.hidden) return;
    drawer.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) menuBtn.focus();
  }
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', () => {
      const opening = drawer.hidden;
      drawer.hidden = !opening;
      menuBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      if (opening) {
        const firstLink = drawer.querySelector('a');
        if (firstLink) firstLink.focus();
      }
    });
    drawer.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => closeDrawer(false));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !drawer.hidden) {
        closeDrawer(true);
      }
    });
    document.addEventListener('click', (e) => {
      if (!drawer.hidden && !drawer.contains(e.target) && !menuBtn.contains(e.target)) {
        closeDrawer(false);
      }
    });
  }

  // Navigation active-section indicator
  const navLinks = Array.from(document.querySelectorAll('[data-nav-link]'));
  const drawerLinks = Array.from(document.querySelectorAll('[data-drawer-link]'));
  const trackedIds = ['top', 'features', 'app-tour', 'sync', 'faq'];
  const trackedSections = trackedIds
    .map((id) => document.getElementById(id))
    .filter(Boolean);

  function setCurrentNav(hashId) {
    const targetHash = `#${hashId}`;
    [...navLinks, ...drawerLinks].forEach((link) => {
      if (link.getAttribute('href') === targetHash) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  }

  if ('IntersectionObserver' in window && trackedSections.length > 0) {
    const visibleRatios = new Map();
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          visibleRatios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        });
        let bestId = null;
        let bestRatio = 0;
        trackedIds.forEach((id) => {
          const r = visibleRatios.get(id) || 0;
          if (r > bestRatio) {
            bestRatio = r;
            bestId = id;
          }
        });
        if (bestId) setCurrentNav(bestId);
      },
      { rootMargin: '-22% 0px -55% 0px', threshold: [0, 0.15, 0.35, 0.6] },
    );
    trackedSections.forEach((sec) => obs.observe(sec));
  }

  navLinks.forEach((link) => {
    link.addEventListener('click', () => {
      const href = link.getAttribute('href') || '';
      if (href.startsWith('#')) setCurrentNav(href.slice(1));
    });
  });

  // Feature Switcher Tabs with ArrowLeft / ArrowRight / Home / End keyboard navigation
  document.querySelectorAll('[data-tab-group]').forEach((group) => {
    const tabs = Array.from(group.querySelectorAll('[role="tab"]'));
    const panels = Array.from(group.querySelectorAll('[role="tabpanel"]'));

    function activate(tab) {
      const targetId = tab.getAttribute('aria-controls');
      tabs.forEach((t) => {
        const active = t === tab;
        t.setAttribute('aria-selected', active ? 'true' : 'false');
        t.classList.toggle('is-active', active);
      });
      panels.forEach((p) => {
        p.hidden = p.id !== targetId;
      });
    }

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => activate(tab));
      tab.addEventListener('keydown', (e) => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabs.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          tabs[nextIdx].focus();
          activate(tabs[nextIdx]);
        }
      });
    });
  });

  // App Tour Platform Filter
  const filterBtns = Array.from(document.querySelectorAll('[data-gallery-filter]'));
  const androidGroup = document.querySelector('[data-gallery-group="android"]');
  const desktopGroup = document.querySelector('[data-gallery-group="desktop"]');
  const androidLabel = document.querySelector('[data-group-label="android"]');
  const desktopLabel = document.querySelector('[data-group-label="desktop"]');

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-gallery-filter') || 'all';
      filterBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const showAndroid = mode === 'all' || mode === 'android';
      const showDesktop = mode === 'all' || mode === 'desktop';
      if (androidGroup) androidGroup.hidden = !showAndroid;
      if (androidLabel) androidLabel.hidden = !showAndroid;
      if (desktopGroup) desktopGroup.hidden = !showDesktop;
      if (desktopLabel) {
        desktopLabel.hidden = !showDesktop;
        desktopLabel.style.marginTop = showAndroid ? '34px' : '0';
      }
    });
  });

  // Accessible Screenshot Lightbox Viewer (Arrow keys, swipe, Escape & focus restore)
  const lightbox = document.getElementById('lightbox');
  const lbImg = document.getElementById('lbImg');
  const lbTitle = document.getElementById('lbTitle');
  const lbDesc = document.getElementById('lbDesc');
  const lbPrev = document.getElementById('lbPrev');
  const lbNext = document.getElementById('lbNext');
  const lbClose = document.getElementById('lbClose');
  const lbStage = document.getElementById('lbStage');
  const galleryTriggers = Array.from(document.querySelectorAll('#app-tour [data-lightbox-src]'));
  const allTriggers = Array.from(document.querySelectorAll('[data-lightbox-src]'));
  let activeGalleryItems = [];
  let activeIndex = 0;
  let lastFocusedTrigger = null;
  let touchStartX = null;

  function visibleGalleryItems() {
    const visible = galleryTriggers.filter((el) => {
      const grp = el.closest('[data-gallery-group]');
      return !grp || !grp.hidden;
    });
    return visible.length > 0 ? visible : galleryTriggers;
  }

  function renderLightboxItem() {
    const item = activeGalleryItems[activeIndex];
    if (!item || !lbImg) return;
    const src = item.getAttribute('data-lightbox-src') || '';
    const title = item.getAttribute('data-lightbox-title') || 'App Screen';
    const platform = item.getAttribute('data-lightbox-platform') || '';
    const desc = item.getAttribute('data-lightbox-desc') || '';
    const imgAlt = item.querySelector('img')?.getAttribute('alt') || title;

    lbImg.src = src;
    lbImg.alt = imgAlt;
    if (lbTitle) {
      lbTitle.textContent = platform ? `${platform} — ${title}` : title;
    }
    if (lbDesc) {
      lbDesc.textContent = `${desc} (${activeIndex + 1} of ${activeGalleryItems.length})`;
    }
  }

  function openLightbox(triggerEl) {
    if (!lightbox) return;
    lastFocusedTrigger = triggerEl;
    activeGalleryItems = visibleGalleryItems();
    const idxInGallery = activeGalleryItems.indexOf(triggerEl);
    if (idxInGallery >= 0) {
      activeIndex = idxInGallery;
    } else {
      const src = triggerEl.getAttribute('data-lightbox-src');
      const matchIdx = activeGalleryItems.findIndex((x) => x.getAttribute('data-lightbox-src') === src);
      activeIndex = matchIdx >= 0 ? matchIdx : 0;
    }
    renderLightboxItem();
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
    lbClose?.focus();
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.style.overflow = '';
    if (lbImg) lbImg.removeAttribute('src');
    if (lastFocusedTrigger && typeof lastFocusedTrigger.focus === 'function') {
      lastFocusedTrigger.focus();
    }
    lastFocusedTrigger = null;
  }

  function stepLightbox(delta) {
    if (!activeGalleryItems.length) return;
    activeIndex = (activeIndex + delta + activeGalleryItems.length) % activeGalleryItems.length;
    renderLightboxItem();
  }

  allTriggers.forEach((btn) => {
    btn.addEventListener('click', () => openLightbox(btn));
  });

  lbPrev?.addEventListener('click', () => stepLightbox(-1));
  lbNext?.addEventListener('click', () => stepLightbox(1));
  lbClose?.addEventListener('click', closeLightbox);

  lightbox?.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  document.addEventListener('keydown', (e) => {
    if (!lightbox || lightbox.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeLightbox();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepLightbox(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepLightbox(-1);
    }
  });

  lbStage?.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length === 1) {
      touchStartX = e.touches[0].clientX;
    }
  }, { passive: true });

  lbStage?.addEventListener('touchend', (e) => {
    if (touchStartX === null || !e.changedTouches || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) > 42) {
      stepLightbox(dx < 0 ? 1 : -1);
    }
  }, { passive: true });

  // SHA-256 Checksum copy with inline button state + accessible live toast
  const toastEl = document.getElementById('copyToast');
  let toastTimer = null;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const val = btn.getAttribute('data-copy');
      if (!val) return;
      const origLabel = btn.textContent;
      try {
        await navigator.clipboard.writeText(val);
        btn.textContent = 'Copied';
        showToast('SHA-256 checksum copied to clipboard');
        setTimeout(() => {
          btn.textContent = origLabel;
        }, 1800);
      } catch {
        showToast('Copy failed — select the checksum text manually');
      }
    });
  });

  syncReleaseMetadata();
})();
