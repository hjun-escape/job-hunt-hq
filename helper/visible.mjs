// @ts-check
// A job post, an email or a message is written by strangers. Unicode has characters that take no room and show
// nothing, and a whole sentence can be written in them: Claude would read what the person never saw.
// Plain JavaScript with nothing from Node or a browser: the local helper runs it as it is, the page imports it.

/**
 * One sign that nobody can see: a control character except tab and line break, half of a letter, a character that
 * Unicode says to show as nothing, or a mark around a note between the lines (U+FFF9 to U+FFFB).
 * Two signs build an emoji and stay where they do so. U+FE0F stays directly behind an emoji and inside a keycap
 * (1, U+FE0F, U+20E3). U+200D stays between two emoji, the first of them with one U+FE0F or one skin tone at most.
 * All is decided in one pass over the text as it came, and both halves of a letter go when something stands between
 * them, so what is left never joins into a new sign that nobody can see.
 */
const UNSEEN = /[\0-\x08\x0b-\x1f\x7f-\x9f\p{Cs}\p{Default_Ignorable_Code_Point}\ufff9-\ufffb](?<!\p{Extended_Pictographic}\ufe0f|[0-9#*]\ufe0f(?=\u20e3)|\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]?\u200d(?=\p{Extended_Pictographic}))/gu;

/**
 * The text without what nobody can see. Every line break becomes \n.
 * Lost on purpose: the joiners inside Persian and Indian words, which stay readable, and the flags of England,
 * Scotland and Wales, which become a black flag. A character that shows as a box stays: the person sees the box.
 * @param {string} text
 * @returns {string}
 */
export function visibleText(text) {
  return text.replace(/\r\n?/g, "\n").replace(UNSEEN, "");
}
