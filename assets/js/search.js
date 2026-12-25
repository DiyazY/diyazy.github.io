// Simple Jekyll Search (a module, see _layouts/default.html)
import { isSearchShortcut } from './shortcuts.js';
import { prepareIndex, search, excerpt, highlight, escapeHtml } from './search-core.js';

(function() {
  'use strict';

  let searchIndex = [];
  let indexState = 'idle'; // 'loading', 'ready' or 'failed'
  let indexLoad = null;
  let loadError = null; // the "couldn't load" box while it is shown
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
      // Escape to clear and blur, also from a result or the Try again button
      if (e.key === 'Escape' && (document.activeElement === searchInput ||
          searchResults.contains(document.activeElement))) {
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

  function hasQuery() {
    return searchInput.value.trim().length >= 2;
  }

  // Fetch search.json once. A failed fetch (offline, an HTTP error, bad JSON)
  // is retried on the next use of the box or by the Try again button; only
  // this function fetches, so performSearch() cannot start a refetch loop.
  function loadIndex() {
    if (indexState === 'ready' || indexState === 'loading') return indexLoad;
    indexState = 'loading';
    indexLoad = fetch('/search.json')
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(data => { searchIndex = prepareIndex(data); })
      .then(() => {
        indexState = 'ready';
        // A query typed while the index was on its way gets its results now.
        if (hasQuery()) performSearch();
      }, err => {
        indexState = 'failed';
        console.error('Error loading search index:', err);
        // Not over a box the reader has emptied in the meantime.
        if (hasQuery()) showLoadError();
      });
    return indexLoad;
  }

  // Built from nodes, not HTML. Shown once: a repeat failure keeps the same
  // box (no flash, no second announcement) and only resets the button.
  function showLoadError() {
    if (loadError && searchResults.contains(loadError)) {
      loadError.querySelector('button').textContent = 'Try again';
    } else {
      loadError = document.createElement('div');
      loadError.className = 'search-no-results search-load-error';
      loadError.setAttribute('role', 'alert');
      const text = document.createElement('p');
      text.textContent = "Search couldn't load. Check your connection and try again.";
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'search-retry';
      retry.textContent = 'Try again';
      retry.addEventListener('click', () => {
        // Text only: replacing the button now would detach the click target,
        // and the click-outside handler below would then close the box.
        retry.textContent = 'Trying again…';
        const hadFocus = document.activeElement === retry;
        loadIndex().then(() => {
          // The results replaced the focused button: give focus back to the box.
          const lost = !document.activeElement || document.activeElement === document.body;
          if (indexState === 'ready' && hadFocus && lost) searchInput.focus();
        });
      });
      loadError.append(text, retry);
      searchResults.replaceChildren(loadError);
    }
    searchResults.classList.add('visible');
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

    // A search that could not run sends no analytics event.
    if (indexState === 'failed') {
      showLoadError();
      return;
    }
    // Until the index arrives, loadIndex() re-runs this search (nothing is
    // shown meanwhile, so no false "No results").
    if (indexState !== 'ready') return;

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
