(() => {
  const directory = document.getElementById('ipeds-institutions');
  if (!directory) return;
  const filters = directory.querySelector('.campus-filters');
  const query = filters.querySelector('input');
  const city = filters.querySelector('select');
  const count = directory.querySelector('[role="status"]');
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const cards = Array.from(directory.querySelectorAll('li[data-city]'), item => ({
    item, text: normalize(item.querySelector('h3').textContent + ' ' + item.dataset.city)
  }));
  function filter() {
    const terms = normalize(query.value).split(/\s+/);
    let matches = 0;
    for (const {item, text} of cards) {
      item.hidden = Boolean(city.value && city.value !== item.dataset.city) ||
        !terms.every(term => text.includes(term));
      if (!item.hidden) matches++;
    }
    count.textContent = matches ? matches + (matches === 1 ? ' listing' : ' listings') :
      'No colleges match. Try a shorter name or clear the filters.';
  }
  query.addEventListener('input', filter);
  city.addEventListener('change', filter);
  filters.querySelector('button').addEventListener('click', () => {
    query.value = city.value = '';
    filter();
    query.focus();
  });
  window.addEventListener('pageshow', filter);
  filters.hidden = false;
  filter();
})();
