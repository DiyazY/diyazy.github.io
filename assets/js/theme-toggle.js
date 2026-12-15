// Theme Toggle - Dark/Light Mode
//
// Follows the system (prefers-color-scheme) until the visitor clicks the
// toggle. Only that click stores a preference; a system change updates the
// page without storing, so later system changes keep being followed.
// Storage access is guarded: with storage blocked the page still follows the
// system, and a click holds for the current page.
(function() {
  'use strict';

  const STORAGE_KEY = 'theme-preference';
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

  // The visitor's choice on this page, kept in memory too so it holds when
  // storage is blocked.
  let chosen = readStored();

  // Stored choice, or null if none, unreadable or not 'dark'/'light'
  function readStored() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored === 'dark' || stored === 'light' ? stored : null;
    } catch (e) {
      return null;
    }
  }

  function store(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (e) {
      // Storage blocked: the choice lasts for this page only.
    }
  }

  function systemTheme() {
    return systemDark.matches ? 'dark' : 'light';
  }

  // Get theme preference
  function getThemePreference() {
    return chosen || readStored() || systemTheme();
  }

  // Apply theme to the page, the button and Giscus (does not store)
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    updateToggleButton(theme);
    updateGiscusTheme(theme);
  }

  // Update toggle button icon
  function updateToggleButton(theme) {
    const toggle = document.getElementById('theme-toggle');
    if (!toggle) return;

    const sunIcon = toggle.querySelector('.icon-sun');
    const moonIcon = toggle.querySelector('.icon-moon');

    if (theme === 'dark') {
      sunIcon?.classList.remove('hidden');
      moonIcon?.classList.add('hidden');
      toggle.setAttribute('aria-label', 'Switch to light mode');
    } else {
      sunIcon?.classList.add('hidden');
      moonIcon?.classList.remove('hidden');
      toggle.setAttribute('aria-label', 'Switch to dark mode');
    }
  }

  // Update Giscus theme if present
  function updateGiscusTheme(theme) {
    const giscusFrame = document.querySelector('iframe.giscus-frame');
    if (giscusFrame) {
      giscusFrame.contentWindow.postMessage(
        { giscus: { setConfig: { theme: theme === 'dark' ? 'dark' : 'light' } } },
        'https://giscus.app'
      );
    }
  }

  // Toggle theme: the only place a preference is stored
  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') ||
                    getThemePreference();
    const next = current === 'dark' ? 'light' : 'dark';
    chosen = next;
    store(next);
    applyTheme(next);
  }

  // Initialize
  function init() {
    // Set initial theme immediately (before DOM ready to prevent flash)
    const theme = getThemePreference();
    document.documentElement.setAttribute('data-theme', theme);

    // Wait for DOM to set up toggle button
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        updateToggleButton(document.documentElement.getAttribute('data-theme'));
        setupToggle();
      });
    } else {
      updateToggleButton(theme);
      setupToggle();
    }

    // Follow system preference changes until the visitor makes a choice
    // (here or, via storage, in another tab, whose choice is applied here)
    systemDark.addEventListener('change', () => {
      if (chosen) return;
      applyTheme(getThemePreference());
    });
  }

  // Setup toggle button
  function setupToggle() {
    const toggle = document.getElementById('theme-toggle');
    if (toggle) {
      toggle.addEventListener('click', toggleTheme);
    }
  }

  // Run immediately
  init();
})();
