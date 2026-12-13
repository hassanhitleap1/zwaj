/**
 * Members may not pass phone numbers, social media accounts or outside links to each other. Numbers are caught as digits
 * (Latin or Arabic), spread with spaces or symbols, spelled as words, or split over several messages.
 * It is a filter, not a guarantee: blocking and reporting remain the backstop.
 */
export type Contact = 'phone' | 'link' | 'social';

const words: Record<string, number> = {};
const define = (value: number, ...names: string[]) => names.forEach(name => { words[name] = value; });
// Arabic spellings are written after normalize(): أ→ا and ة→ه.
define(0, 'صفر', 'زيرو', 'zero');
define(1, 'واحد', 'وحده', 'وحد', 'one');
define(2, 'اثنين', 'اتنين', 'تنين', 'ثنين', 'اثنان', 'two');
define(3, 'ثلاثه', 'تلاته', 'ثلاث', 'تلات', 'تلت', 'three');
define(4, 'اربعه', 'اربع', 'four');
define(5, 'خمسه', 'خمس', 'five');
define(6, 'سته', 'ست', 'six');
define(7, 'سبعه', 'سبع', 'seven');
define(8, 'ثمانيه', 'تمانيه', 'تمنيه', 'ثمان', 'تمان', 'eight');
define(9, 'تسعه', 'تسع', 'nine');
define(10, 'عشره', 'عشر', 'ten');
['eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'].forEach((w, i) => define(11 + i, w));
[['عشرين', 'twenty'], ['ثلاثين', 'تلاتين', 'thirty'], ['اربعين', 'forty'], ['خمسين', 'fifty'], ['ستين', 'sixty'],
  ['سبعين', 'seventy'], ['ثمانين', 'تمانين', 'eighty'], ['تسعين', 'ninety']].forEach((names, i) => define((i + 2) * 10, ...names));

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/[ً-ٰٟـ​-‏⁠️⃣]/g, '')
    .replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 0xf))
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
}

/** Digit groups that follow each other with no ordinary words in between, plus how many other letters the text has. */
function digitRuns(text: string) {
  const runs: string[][] = [[]];
  let otherLetters = 0, repeat = 1;
  for (const token of normalize(text).match(/\d+|\p{L}+|[^\p{L}\d]+/gu) || []) {
    let run = runs[runs.length - 1]!;
    if (/^\d/.test(token)) { run.push(token.repeat(repeat)); repeat = 1; continue; }
    if (!/^\p{L}/u.test(token) || token === 'و' || token === 'and') continue;
    if (token === 'دبل' || token === 'double') { repeat = 2; continue; }
    const joined = !(token in words) && token.startsWith('و') && token.slice(1) in words;
    const value = words[joined ? token.slice(1) : token];
    if (value === undefined) {
      otherLetters += token.length;
      if (run.length) runs.push([]);
      repeat = 1;
      continue;
    }
    const last = run[run.length - 1];
    if (joined && value >= 20 && last?.length === 1) run[run.length - 1] = String(value + Number(last));        // سبعه وثمانين
    else if (value < 10 && last && /^[2-9]0$/.test(last) && repeat === 1) run[run.length - 1] = last[0]! + value; // seventy eight
    else run.push(String(value).repeat(repeat));
    repeat = 1;
  }
  return { runs: runs.filter(r => r.length), otherLetters };
}

/** A Jordanian, Saudi or Emirati mobile being typed, or any 7+ digits in a row. */
const isPhone = (run: string[]) => run.join('').length >= 7
  || run.some((_, i) => /^(07[789]\d|05\d{3}|(00)?(962|966|971)0?[57]\d)/.test(run.slice(i).join('')));

const tld = '(com|net|org|io|me|co|app|link|ly|jo|sa|ae|info|xyz|online|site|gg|tv|cc)';
const links = [
  /https?:\/\/|www\./,
  new RegExp(`[a-z0-9-]{1,63}\\.${tld}(?![a-z])`),
  new RegExp(`[a-z0-9-]{1,63}\\s*(\\[\\.\\]|\\(\\.\\)|\\sdot\\s|دوت)\\s*${tld}(?![a-z])`),
  /دوت\s*(كوم|نت)/,
];

/** Other apps by name, with the Arabic prefixes and possessive endings people attach to them, and @handles. */
const arabicApps = 'سناب ?شات|سناب|انستا? ?[غقج]را?م|انستا|فيس ?بوك|فيس|واتس ?ا?ب|وتساب|واتس|ت[يِ]?ل[يِ]?[غجق]رام|تيك ?توك|تويتر|م[ا]?سنجر|يوزر ?نيم|يوزر';
const socials = [
  new RegExp(`(?<!\\p{L})(و|ف)?(عال|هال|بال|لل|ال|ع|ب|ل)?(${arabicApps})(ي|ك|كي|ه|ها|هات|كم|اتي|اتك)?(?!\\p{L})`, 'u'),
  /(?<![a-z])(snap(chat)?|insta(gram)?|ig|face ?book|fb|messenger|whats ?app|telegram|tik ?tok|twitter|discord|skype|user ?name)(?![a-z])/,
  /@[a-z0-9._]{2,}/,
  /(?<![a-z0-9])[a-z0-9]{2,}_[a-z0-9_]{1,}/,
];
/** Undoes "سـنـاااب" and "s n a p" before looking for app names. */
const tighten = (plain: string) => plain
  .replace(/(\p{L})\1{2,}/gu, '$1')
  .replace(/(?<!\p{L})(\p{L}[ .\-*_]){2,}\p{L}(?!\p{L})/gu, run => run.replace(/[ .\-*_]/g, ''));

/** `earlier` is what the same sender wrote just before, newest first. */
export function findContact(text: string, earlier: string[] = []): Contact | null {
  const plain = normalize(text);
  if (links.some(pattern => pattern.test(plain))) return 'link';
  const tight = tighten(plain);
  if (socials.some(pattern => pattern.test(plain) || pattern.test(tight))) return 'social';
  const { runs, otherLetters } = digitRuns(text);
  if (runs.some(isPhone)) return 'phone';
  // A number sent in pieces: short, number-only messages are read together.
  if (!runs.length || otherLetters > 6) return null;
  let pieces = runs.flat();
  for (const message of earlier) {
    const previous = digitRuns(message);
    if (!previous.runs.length || previous.otherLetters > 6) break;
    pieces = [...previous.runs.flat(), ...pieces];
    if (isPhone(pieces)) return 'phone';
  }
  return null;
}
export const contactError = { phone: 'Phone numbers are not allowed', link: 'Links are not allowed', social: 'Social media accounts are not allowed' } as const;
