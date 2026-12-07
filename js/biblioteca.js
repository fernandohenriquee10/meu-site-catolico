(() => {
  'use strict';
  const root = document.getElementById('biblioteca-catolica');
  if (!root) return;
  const search = root.querySelector('#librarySearch');
  const filters = [...root.querySelectorAll('[data-library-filter]')];
  const entries = [...root.querySelectorAll('.library-card, .library-panel')];
  const empty = root.querySelector('#libraryNoResults');
  let activeFilter = 'all';
  const normalize = value => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function update() {
    const query = normalize(search.value);
    let visible = 0;
    entries.forEach(entry => {
      const categories = (entry.dataset.libraryCategory || '').split(/\s+/);
      const text = normalize(entry.textContent + ' ' + (entry.dataset.librarySearch || ''));
      const categoryMatch = activeFilter === 'all' || categories.includes(activeFilter);
      const searchMatch = !query || query.split(/\s+/).every(token => text.includes(token));
      const show = categoryMatch && searchMatch;
      entry.hidden = !show;
      if (show) visible++;
    });
    empty.hidden = visible > 0;
  }
  filters.forEach(button => button.addEventListener('click', () => {
    activeFilter = button.dataset.libraryFilter;
    filters.forEach(item => {
      const selected = item === button;
      item.classList.toggle('is-active', selected);
      item.setAttribute('aria-pressed', String(selected));
    });
    update();
  }));
  search.addEventListener('input', update);
  update();
})();
