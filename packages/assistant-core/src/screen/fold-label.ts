const WHITESPACE_RUN = /\s+/g;
const COMBINING_MARKS = /\p{M}/gu;
const DOTLESS_I = /ı/g;

/**
 * A label in the form two spellings of it are compared in.
 *
 * @remarks
 * - **Case, accents and spacing do not count.** A speech-to-text "cafe" must
 *   find a "Café" button, and "kayit" a "Kayıt" one: recognisers drop accents,
 *   people do not say capitals.
 * - **Dotless ı folds to i** because Unicode does not decompose it, and the
 *   Turkish İ lowers to i plus a combining dot, which the mark strip removes.
 */
export function foldLabel(label: string): string {
  return label
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(DOTLESS_I, 'i')
    .replace(WHITESPACE_RUN, ' ')
    .trim();
}
