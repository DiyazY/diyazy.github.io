// Edition chooser on /books.html. Each featured book renders, server-side, a
// plain list of every edition as links (.edition-list). This script swaps that
// list for one "Buy" button, plus edition chips when a book has more than one
// edition: picking a chip changes the cover, title, price, store and link. The
// page opens on the edition for the reader's country (book-edition.js), else on
// the first one.
// Without JS the list stays and nothing is lost.
//
// The buy button keeps data-edition / data-store / data-asin in step with the
// chosen chip, because assets/js/analytics.js reads them for book_clicked.
import { editionFor } from './book-edition.js';

(function () {
  'use strict';

  var books = document.querySelectorAll('[data-book-editions]');
  for (var i = 0; i < books.length; i++) setup(books[i]);

  function setup(book) {
    var chooser = book.querySelector('.edition-chooser');
    var buy = book.querySelector('.book-buy');
    var list = book.querySelector('.edition-list');
    if (!buy) return;

    var btn = buy.querySelector('[data-book-buy]');
    var cover = book.querySelector('[data-book-cover]');
    var title = buy.querySelector('[data-book-title]');
    var price = buy.querySelector('[data-book-price]');
    var store = buy.querySelector('[data-book-store]');

    buy.hidden = false;
    if (list) list.hidden = true;
    if (!chooser) return;
    chooser.hidden = false;

    var chips = chooser.querySelectorAll('.edition-chip');

    function pick(chip) {
      for (var n = 0; n < chips.length; n++) {
        chips[n].setAttribute('aria-pressed', chips[n] === chip ? 'true' : 'false');
      }
      var d = chip.dataset;
      btn.href = d.url;
      btn.dataset.edition = d.label;
      btn.dataset.store = d.store;
      btn.dataset.asin = d.asin;
      store.textContent = d.store;
      price.textContent = d.price || '';
      title.textContent = d.title;
      title.setAttribute('lang', d.lang);
      if (cover && d.cover) {
        cover.src = d.cover;
        cover.alt = 'Cover of ' + d.title;
      }
    }

    var editions = Array.prototype.map.call(chips, function (chip) {
      return { country: chip.dataset.country, lang: chip.dataset.lang };
    });
    // The first edition is already on the page: leave it alone when it fits.
    var mine = editionFor(editions, navigator.languages);
    if (mine > 0) pick(chips[mine]);

    chooser.addEventListener('click', function (e) {
      var chip = e.target.closest && e.target.closest('.edition-chip');
      if (chip) pick(chip);
    });
  }
})();
