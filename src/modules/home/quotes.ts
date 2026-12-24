export const QUOTES: [string, string][] = [
  ["Per aspera ad astra.", "Through hardships to the stars"],
  ["To strive, to seek, to find, and not to yield.", "Alfred Tennyson, Ulysses"],
  ["إذا غامَرتَ في شَرَفٍ مَرومِ، فلا تَقنَع بما دونَ النُّجومِ", "المتنبي"],
  ["I am the master of my fate, I am the captain of my soul.", "W. E. Henley, Invictus"],
  ["It's always darkest before dawn.", "English proverb"],
  ["What stands in the way becomes the way.", "Marcus Aurelius"],
  ["على قَدرِ أهلِ العَزمِ تأتي العَزائمُ", "المتنبي"],
  ["Dare mighty things.", "Theodore Roosevelt"],
  ["Fortune favours the bold.", "Virgil"],
  ["وَأَن لَّيْسَ لِلْإِنسَانِ إِلَّا مَا سَعَىٰ", "النجم ٣٩"],
  ["A man's reach should exceed his grasp, or what's a heaven for?", "Robert Browning"],
  ["We choose to go to the Moon, not because it is easy, but because it is hard.", "After John F. Kennedy, 1962"],
  ["وما نَيلُ المَطالبِ بالتَّمَنّي، ولكن تُؤخَذُ الدُّنيا غِلابا", "أحمد شوقي"],
  ["By endurance we conquer.", "Ernest Shackleton's family motto"],
  ["ومن يتهيَّب صعودَ الجبال، يعِش أبدَ الدهرِ بين الحُفَر", "أبو القاسم الشابي"],
  ["Arise, awake, and stop not till the goal is reached.", "Swami Vivekananda"],
];

export function quoteOfTheDay(d = new Date()) {
  const day = Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
  return QUOTES[day % QUOTES.length];
}
