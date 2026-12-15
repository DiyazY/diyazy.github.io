// Simple Jekyll Search (a module, see _layouts/default.html)
import { isSearchShortcut } from './shortcuts.js';
import { prepareIndex, search, excerpt, highlight, escapeHtml } from './search-core.js';

(function() {
  'use strict';

  let searchIndex = [];
  let indexLoad = null;
  let searchInput, searchResults, searchWrapper;

  // Initialize search
  function init() {
    searchInput = document.getElementById('search-input');
    searchResults = document.getElementById('search-results');
    searchWrapper = document.querySelector('.search-wrapper');

    if (!searchInput || !searchResults) return;

    // Event listeners. The index holds every post in full, so it is fetched
    // on first use of the box rather than on every page load.
    searchInput.addEventListener('input', loadIndex);
    searchInput.addEventListener('input', debounce(performSearch, 200));
    searchInput.addEventListener('focus', loadIndex);
    searchInput.addEventListener('focus', () => searchWrapper?.classList.add('focused'));
    searchInput.addEventListener('blur', () => {
      setTimeout(() => searchWrapper?.classList.remove('focused'), 200);
    });

    // Keyboard shortcut: / to focus search
    document.addEventListener('keydown', (e) => {
      if (isSearchShortcut(e)) {
        e.preventDefault();
        searchInput.focus();
      }
      // Escape to clear and blur
      if (e.key === 'Escape' && document.activeElement === searchInput) {
        searchInput.value = '';
        searchResults.innerHTML = '';
        searchResults.classList.remove('visible');
        searchInput.blur();
      }
    });

    // Close results when clicking outside
    document.addEventListener('click', (e) => {
      if (!searchWrapper?.contains(e.target)) {
        searchResults.classList.remove('visible');
      }
    });
  }

  // Fetch search.json once. A failed fetch may be retried on the next use.
  function loadIndex() {
    if (!indexLoad) {
      indexLoad = fetch('/search.json')
        .then(response => response.json())
        .then(data => {
          searchIndex = prepareIndex(data);
          // A query typed while the index was on its way gets its results now.
          if (searchInput.value.trim().length >= 2) performSearch();
        })
        .catch(err => {
          indexLoad = null;
          console.error('Error loading search index:', err);
        });
    }
    return indexLoad;
  }

  // Perform search
  function performSearch() {
    // Not lower-cased here: search() and highlight() fold it exactly as they
    // fold the index, which toLowerCase() on the whole string does not ("İ").
    const query = searchInput.value.trim();

    if (query.length < 2) {
      searchResults.innerHTML = '';
      searchResults.classList.remove('visible');
      return;
    }

    // Until the index arrives, loadIndex() re-runs this search.
    if (!searchIndex.length) return;

    const matches = search(searchIndex, query); // title matches first

    // Let analytics (assets/js/analytics.js) observe the search with the true
    // match count, before we cap the displayed list below. No-op if nothing is
    // listening, so this stays independent of whether analytics is loaded.
    document.dispatchEvent(new CustomEvent('site:search', {
      detail: { query: query.toLowerCase(), resultsCount: matches.length }
    }));

    displayResults(matches.slice(0, 8), query); // Show at most 8 results
  }

  // Display search results
  function displayResults(results, query) {
    if (results.length === 0) {
      searchResults.innerHTML = '<div class="search-no-results">No results found</div>';
      searchResults.classList.add('visible');
      return;
    }

    // Plain text from search.json, escaped here (highlight escapes too).
    const html = results.map(item => `
        <a href="${escapeHtml(item.url)}" class="search-result-item">
          <div class="search-result-title">${highlight(item.title, query)}</div>
          <div class="search-result-excerpt">${highlight(excerpt(item.content, query), query)}</div>
          ${item.date ? `<div class="search-result-date">${escapeHtml(item.date)}</div>` : ''}
        </a>
      `).join('');

    searchResults.innerHTML = html;
    searchResults.classList.add('visible');
  }

  // Debounce function
  function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
