/** One account only, by owner request. No setting, no storage: it either is that account or it is not. */
const EASTER_EGG_ID = '8TavXOjQiUqk8mcZU8aAI';

export function eggText(meId: string | undefined, text: string): string {
  return meId === EASTER_EGG_ID ? text.replace(/christine/gi, 'Voldemort') : text;
}
