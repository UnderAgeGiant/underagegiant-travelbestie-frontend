import { getAttractions, findCuratedAttraction, stripInsecureImages } from './attractions.data';
import { CURATED_ALL } from './attractions-curated';
import { City } from '../core/models/city.model';
import { Attraction } from '../core/models/comment.model';
import { WORLD_CITIES } from './cities.data';

const PARIS: City = { id: 'paris', name: 'Paris', country: 'France', flag: '🇫🇷', region: 'europe' };
const UNKNOWN: City = { id: 'oz', name: 'Emerald City', country: 'Oz', flag: '🌈', region: 'europe' };

describe('getAttractions', () => {
  it('returns curated attractions for paris with correct ids', () => {
    const attractions = getAttractions(PARIS);
    expect(attractions.length).toBeGreaterThan(0);
    expect(attractions[0].id).toBe('paris_0');
    expect(attractions.some(a => a.name === 'Torre Eiffel')).toBe(true);
  });

  it('returns no attractions for a city outside the catalog (no template fallback)', () => {
    expect(getAttractions(UNKNOWN)).toEqual([]);
  });

  it('every world city has a curated catalog entry', () => {
    expect(Object.keys(CURATED_ALL).sort()).toEqual(WORLD_CITIES.map(c => c.id).sort());
  });
});

const BASE_ATTRACTION: Attraction = {
  id: 'x', name: 'X', type: 'Histórico', category: 'poi', active: true,
  icon: '🏛️', bg: '#E8F0FD', rating: 4.5, estimatedMinutes: 60,
};

describe('stripInsecureImages', () => {
  it('keeps an https imageUrl and https images entries', () => {
    const result = stripInsecureImages({
      ...BASE_ATTRACTION,
      imageUrl: 'https://img/a.jpg',
      images: ['https://img/b.jpg', 'https://img/c.jpg'],
    });
    expect(result.imageUrl).toBe('https://img/a.jpg');
    expect(result.images).toEqual(['https://img/b.jpg', 'https://img/c.jpg']);
  });

  it('drops an http imageUrl', () => {
    const result = stripInsecureImages({ ...BASE_ATTRACTION, imageUrl: 'http://img/a.jpg' });
    expect(result.imageUrl).toBeUndefined();
  });

  it('filters http entries out of images but keeps https ones', () => {
    const result = stripInsecureImages({
      ...BASE_ATTRACTION,
      images: ['http://img/bad.jpg', 'https://img/good.jpg'],
    });
    expect(result.images).toEqual(['https://img/good.jpg']);
  });

  it('leaves images undefined when the attraction has no images array', () => {
    const result = stripInsecureImages({ ...BASE_ATTRACTION, imageUrl: 'https://img/a.jpg' });
    expect(result.images).toBeUndefined();
  });
});

const NON_LATIN_LETTER = /(?!\p{Script=Latin})\p{L}/u;

describe('curated attraction names', () => {
  const all = Object.values(CURATED_ALL).flat();

  it('every curated attraction has a Spanish, English and native name', () => {
    const missing = all.filter(a => !a.name?.trim() || !a.nameEn?.trim() || !a.nativeName?.trim()).map(a => a.id);
    expect(missing).toEqual([]);
  });

  it('Spanish and English names use only the Latin alphabet', () => {
    const bad = all.filter(a => NON_LATIN_LETTER.test(a.name) || NON_LATIN_LETTER.test(a.nameEn ?? '')).map(a => a.id);
    expect(bad).toEqual([]);
  });
});

describe('deactivated junk entries (owner decision 2026-09-29)', () => {
  const AMBOSELI: City = { id: 'amboseli', name: 'Amboseli', country: 'Kenya', flag: '🇰🇪', region: 'africa' };

  it('are hidden from browsing but still resolvable for saved trips', () => {
    expect(getAttractions(AMBOSELI).some(a => a.id === 'amboseli_4')).toBe(false);
    expect(findCuratedAttraction('amboseli', 'amboseli_4')?.active).toBe(false);
  });
});

import { FREETOURS_CURATED } from './freetours-curated';

describe('curated data hygiene (QA 2026-10-09)', () => {
  const freetours = Object.values(FREETOURS_CURATED).flat();

  it('no free-tour name has a mangled apostrophe ("Santiago39s")', () => {
    expect(freetours.filter(a => /\p{L}39s\b/u.test(a.name)).map(a => a.name)).toEqual([]);
  });

  it('free tours use the display type "Free tour", not the raw "Freetours"', () => {
    expect(freetours.filter(a => a.type === 'Freetours')).toEqual([]);
  });

  it('Santiago no longer lists Sewell or Valparaíso (Valle Nevado stays, owner call)', () => {
    const santiago = CURATED_ALL['santiago'] as { id: string; active?: boolean }[];
    for (const id of ['santiago_0', 'santiago_3']) {
      expect(santiago.find(a => a.id === id)?.active).toBe(false);
    }
  });
});

// Same rule as needsWork in lib/backfill-geo-images.mjs (root repo); PLACEHOLDER copies lib/backfill-lib.mjs. Change both together.
const PLACEHOLDER = [/es un lugar recomendado para visitar/i, /is a recommended place to visit/i, /traducción al español del artículo/i, /^Wikimedia disambiguation page$/i];
const isPlaceholder = (t?: string | null) => !t?.trim() || PLACEHOLDER.some(re => re.test(t));

describe('curated attraction data quality gate (2026-10-30)', () => {
  // Pinned counts. A new bad entry raises one → fail. Fixing entries lowers one → lower the number here in the same PR.
  // F86 (2026-12-05) raised all four by exactly the 51 Caribbean cities (+66 / +298 / +31 / +38): photos there are reported, not gated (Manager decision).
  // F67 wave 4 (2026-12-05): noCoords −5 (Cenote Ik Kil pinned; four coordinate-less Punta Cana tour-operator entries deactivated). noImage +10: no free photo for Playa Chac Mool, Jardín Botánico Dr. Alfredo Barrera Marín, Playa Los Corales, Playa Arena Gorda, Ojos Indígenas, Laguna Bávaro, Montaña Redonda; wrong-subject photos removed from cancun_10 (satellite), cancun_12 (Mérida collage) and puntacana_33 (El Cortecito: a resort entrance).
  // F91 (2026-12-26): raised by exactly the 13 Carretera Austral towns: noImage +48 (no verified free photo; photos there are reported, not gated), placeholderEs/En +1 (puertomontt_7, no citable source).
  const BASELINE = { noCoords: 1800, noImage: 1544, placeholderEs: 395, placeholderEn: 346 };
  const scope = Object.values(CURATED_ALL).flat()
    .filter(a => a.active && !a.id.startsWith('ft_') && a.category !== 'event_party');
  const count = (bad: (a: Attraction) => boolean) => scope.filter(bad).length;

  it.each([
    ['noCoords', (a: Attraction) => a.lat == null && a.lng == null],
    ['noImage', (a: Attraction) => !a.imageUrl],
    ['placeholderEs', (a: Attraction) => isPlaceholder(a.description)],
    ['placeholderEn', (a: Attraction) => isPlaceholder(a.descriptionEn)],
  ] as const)('%s count matches the pinned baseline (run lib/backfill-geo-images.mjs on new cities)', (key, bad) => {
    expect(count(bad)).toBe(BASELINE[key]);
  });
});
