// Which edition of a book to open on, from the browser's languages. Pure, no
// DOM and nothing stored or sent; unit-tested in .github/scripts/books-test/.
//
// An edition covers one country's papers, so the country decides and the
// language only chooses between editions of that country. A Swedish-speaking
// reader in Sweden must not get the Swedish edition for Finland.

// BCP 47 tag -> { country, lang }. A tag without a region gets its likely one
// ("fi" -> FI, "sv" -> SE). null for a tag the browser can't parse.
function readTag(tag) {
  try {
    const locale = new Intl.Locale(tag).maximize();
    return { country: locale.region, lang: locale.language };
  } catch {
    return null;
  }
}

// editions: [{ country, lang }]; languages: navigator.languages, best first.
// Returns an index into editions; 0 (the default edition) when no country fits.
export function editionFor(editions, languages) {
  for (const tag of languages || []) {
    const reader = readTag(tag);
    if (!reader) continue;
    const inCountry = editions.filter(e => e.country && e.country === reader.country);
    if (inCountry.length === 0) continue;
    return editions.indexOf(inCountry.find(e => e.lang === reader.lang) || inCountry[0]);
  }
  return 0;
}
