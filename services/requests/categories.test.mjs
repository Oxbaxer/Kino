// Tests of the categories (categories.mjs): node --test services/requests
import { test } from "node:test";
import assert from "node:assert/strict";
import { InputError } from "./lib.mjs";
import {
  folderName, rootFor, proposeCategory, categoryOf, parseNewCategory, parseCategoryChange, reorder, BUILT_IN,
} from "./categories.mjs";

const manga = { id: "m", name: "Manga", folder: "Manga", builtIn: false, kinds: ["movie", "tv"], rules: { genres: ["Animation"], country: "JP", language: "" } };
const docs = { id: "d", name: "Documentaires", folder: "Documentaires", builtIn: false, kinds: ["movie"], rules: { genres: ["Documentaire"], country: "", language: "" } };
const empty = { id: "e", name: "À trier", folder: "À trier", builtIn: false, kinds: ["movie"], rules: { genres: [], country: "", language: "" } };

test("folder names are safe on Windows and Linux", () => {
  assert.equal(folderName('  Films: "cultes" / à voir. '), "Films cultes à voir");
  assert.equal(folderName("???"), "");
});

test("built-in categories keep today's folders; the others are split into Films and Series", () => {
  assert.equal(rootFor(BUILT_IN[0], "movie"), "/media/Film");
  assert.equal(rootFor(BUILT_IN[1], "tv"), "/media/serie");
  assert.equal(rootFor(manga, "movie"), "/media/Manga/Films");
  assert.equal(rootFor(manga, "tv"), "/media/Manga/Series");
});

test("the first matching rule wins, a category without rules never matches, else Films or Séries", () => {
  const custom = [empty, docs, manga];
  assert.equal(proposeCategory({ kind: "tv", genres: ["Animation", "Action"], countries: ["JP"] }, custom), "m");
  assert.equal(proposeCategory({ kind: "tv", genres: ["Animation"], countries: ["FR"] }, custom), "series");
  assert.equal(proposeCategory({ kind: "movie", genres: ["documentaire"], countries: ["FR"] }, custom), "d");
  assert.equal(proposeCategory({ kind: "tv", genres: ["Documentaire"], countries: ["FR"] }, custom), "series");
  assert.equal(proposeCategory({ kind: "movie", genres: ["Drame"], countries: ["US"] }, custom), "films");
});

test("a request whose category was removed falls back to Films or Séries", () => {
  assert.equal(categoryOf({ kind: "tv", category: "m" }, [manga]).id, "m");
  assert.equal(categoryOf({ kind: "tv", category: "gone" }, [manga]).id, "series");
  assert.equal(categoryOf({ kind: "tv", category: "d" }, [docs]).id, "series");
});

test("a new category needs a free name and at least one kind", () => {
  const made = parseNewCategory({ name: " Manga ", kinds: ["movie", "tv"], rules: { genres: ["Animation"], country: "jp" } }, [], "x");
  assert.deepEqual(made, { id: "x", name: "Manga", folder: "Manga", builtIn: false, kinds: ["movie", "tv"], rules: { genres: ["Animation"], country: "JP", language: "" } });
  assert.throws(() => parseNewCategory({ name: "manga", kinds: ["movie"] }, [manga], "y"), InputError);
  assert.throws(() => parseNewCategory({ name: "Films", kinds: ["movie"] }, [], "y"), InputError);
  assert.throws(() => parseNewCategory({ name: "Telechargements", kinds: ["movie"] }, [], "y"), InputError);
  assert.throws(() => parseNewCategory({ name: "Anime", kinds: [] }, [], "y"), InputError);
  assert.throws(() => parseNewCategory({ name: "Anime", kinds: ["movie"], rules: { country: "Japon" } }, [], "y"), InputError);
});

test("changing a category keeps its halves and leaves built-ins alone", () => {
  assert.deepEqual(parseCategoryChange(docs, { kinds: ["movie", "tv"] }).kinds, ["movie", "tv"]);
  assert.throws(() => parseCategoryChange(manga, { kinds: ["movie"] }), InputError);
  assert.throws(() => parseCategoryChange(BUILT_IN[0], { rules: {} }), InputError);
  assert.deepEqual(reorder([manga, docs], ["d", "m"]).map((c) => c.id), ["d", "m"]);
  assert.throws(() => reorder([manga, docs], ["d"]), InputError);
});
