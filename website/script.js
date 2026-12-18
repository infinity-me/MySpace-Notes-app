document.addEventListener('DOMContentLoaded', () => {
  const filterTabs = document.querySelectorAll('.filter-tab');
  const featureCards = document.querySelectorAll('.feature-card');

  filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const cat = tab.getAttribute('data-filter') || 'all';
      filterTabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');

      featureCards.forEach((card) => {
        const cats = (card.getAttribute('data-category') || '').split(' ');
        if (cat === 'all' || cats.includes(cat)) {
          card.classList.remove('dimmed');
        } else {
          card.classList.add('dimmed');
        }
      });
    });
  });

  document.querySelectorAll('.faq-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = btn.closest('.faq-item');
      if (item) {
        item.classList.toggle('open');
      }
    });
  });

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
      try {
        await navigator.clipboard.writeText(val);
        showToast('SHA-256 checksum copied to clipboard');
      } catch {
        showToast('Copy failed — select checksum text manually');
      }
    });
  });
});
