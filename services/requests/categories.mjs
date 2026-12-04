// Kino requests: categories (docs/design/requests-contract.md, Categories). Films and Séries are built
// in; the administrator adds others (Manga, Documentaires…), each with its own folder, split on disk into
// Films and Series halves. Rules propose the category of a request: the first matching one wins.
// Pure: read by server.mjs and categories.test.mjs. No I/O here.
import { InputError, KINDS } from "./lib.mjs";

const MEDIA = "/media";
const NAME_MAX = 40;
const GENRES_MAX = 30;
const HALVES = { movie: "Films", tv: "Series" };
const RESERVED = new Set(["film", "serie", "series", "films", "telechargements", "en-cours"]);
const CODE = { country: /^[A-Z]{2}$/, language: /^[a-z]{2,3}$/ };

export const BUILT_IN = [
  { id: "films", name: "Films", builtIn: true, kinds: ["movie"], rules: { genres: [], country: "", language: "" } },
  { id: "series", name: "Séries", builtIn: true, kinds: ["tv"], rules: { genres: [], country: "", language: "" } },
];
const BUILT_IN_ROOTS = { films: `${MEDIA}/Film`, series: `${MEDIA}/serie` };

/** A folder name Windows and Linux both accept, from the category's name. */
export function folderName(name) {
  return String(name || "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, NAME_MAX);
}

/** The library folder of a category for films (movie) or series (tv). */
export function rootFor(category, kind) {
  if (category.builtIn) return BUILT_IN_ROOTS[category.id];
  return `${MEDIA}/${category.folder}/${HALVES[kind]}`;
}

/** Every category, built-in first, then the administrator's in their order. */
export const allCategories = (custom) => [...BUILT_IN, ...custom];

/** The fallback category of a kind of title. */
export const defaultCategory = (kind) => (kind === "movie" ? "films" : "series");

const hasRule = (rules) => rules.genres.length > 0 || Boolean(rules.country) || Boolean(rules.language);

/** Whether a title (its kind, genres, countries, original language) fits a category's rules. */
export function matches(category, title) {
  const { rules } = category;
  if (!category.kinds.includes(title.kind) || !hasRule(rules)) return false;
  const genres = (title.genres || []).map((g) => g.toLowerCase());
  if (rules.genres.length && !rules.genres.some((g) => genres.includes(g.toLowerCase()))) return false;
  if (rules.country && !(title.countries || []).includes(rules.country)) return false;
  if (rules.language && title.language !== rules.language) return false;
  return true;
}

/** The category Kino proposes for a title: the first of the administrator's that matches, else Films / Séries. */
export function proposeCategory(title, custom) {
  return custom.find((c) => matches(c, title))?.id || defaultCategory(title.kind);
}

/** The category a request belongs to, falling back when its category was removed. */
export function categoryOf(request, custom) {
  return allCategories(custom).find((c) => c.id === request.category && c.kinds.includes(request.kind))
    || BUILT_IN.find((c) => c.id === defaultCategory(request.kind));
}

function parseRules(rules) {
  const genres = Array.isArray(rules?.genres) ? rules.genres : [];
  if (genres.length > GENRES_MAX || !genres.every((g) => typeof g === "string" && g.trim() && g.length <= NAME_MAX)) {
    throw new InputError("Genres illisibles.");
  }
  const country = typeof rules?.country === "string" ? rules.country.trim().toUpperCase() : "";
  const language = typeof rules?.language === "string" ? rules.language.trim().toLowerCase() : "";
  if (country && !CODE.country.test(country)) throw new InputError("Pays inconnu.");
  if (language && !CODE.language.test(language)) throw new InputError("Langue inconnue.");
  return { genres: [...new Set(genres.map((g) => g.trim()))], country, language };
}

function parseKinds(kinds) {
  const list = Array.isArray(kinds) ? [...new Set(kinds)] : [];
  if (!list.length || !list.every((k) => KINDS.includes(k))) throw new InputError("Coche Films, Séries, ou les deux.");
  return list;
}

/** A new category from the administrator's form: { name, kinds, rules }. Throws InputError. */
export function parseNewCategory(body, custom, id) {
  const name = String(body?.name ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
  const folder = folderName(name);
  if (!folder) throw new InputError("Donne un nom à la catégorie.");
  const taken = allCategories(custom).some((c) => c.name.toLowerCase() === name.toLowerCase() || c.folder?.toLowerCase() === folder.toLowerCase());
  if (taken || RESERVED.has(folder.toLowerCase())) throw new InputError("Ce nom est déjà pris : choisis-en un autre.");
  return { id, name, folder, builtIn: false, kinds: parseKinds(body?.kinds), rules: parseRules(body?.rules) };
}

/** A category after the administrator changed its rules or kinds (its name and folder stay). Throws InputError. */
export function parseCategoryChange(category, body) {
  if (category.builtIn) throw new InputError("Films et Séries sont fixes.");
  const kinds = body?.kinds === undefined ? category.kinds : parseKinds(body.kinds);
  if (category.kinds.some((k) => !kinds.includes(k))) throw new InputError("Une moitié déjà créée ne peut pas être retirée.");
  return { ...category, kinds, rules: body?.rules === undefined ? category.rules : parseRules(body.rules) };
}

/** The categories in a new order (ids of the administrator's categories, all of them). Throws InputError. */
export function reorder(custom, ids) {
  if (!Array.isArray(ids) || ids.length !== custom.length || !custom.every((c) => ids.includes(c.id))) {
    throw new InputError("Ordre illisible.");
  }
  return ids.map((id) => custom.find((c) => c.id === id));
}
