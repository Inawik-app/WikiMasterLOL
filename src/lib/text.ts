// Lowercase and strip accents, so "ecu" finds "Écu".
export const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
