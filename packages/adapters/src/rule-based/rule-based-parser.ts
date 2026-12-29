import type {
  ClarificationCandidate,
  ClarificationReason,
  LanguageModel,
  Menu,
  MenuItem,
  OptionGroup,
  OrderDraft,
  OrderLine,
  OrderPatch,
  PatchOperation,
  ProposedClarification,
  ProposePatchInput,
  ProposedPatch,
} from "@thela/core";
import { ModelOutputError, ORDINAL_WORDS, applyPatch, emptyDraft, matchPendingChoice, ordinalWord } from "@thela/core";

type AliasMatch = { id: string; start: number; end: number; length: number };
type Candidate = { id: string; phrases: string[] };

/**
 * Number words in English, Hinglish, and Hindi. The parser understands "do afghani chaap"
 * and "दो अफगानी चाप" as a quantity of two, just like "two afghani chaap".
 */
const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  couple: 2,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  panch: 5,
  paanch: 5,
  chhe: 6,
  che: 6,
  cheh: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  "एक": 1,
  "दो": 2,
  "तीन": 3,
  "चार": 4,
  "पांच": 5,
  "पाँच": 5,
  "छह": 6,
  "छः": 6,
  "सात": 7,
  "आठ": 8,
  "नौ": 9,
  "दस": 10,
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const NUMBER_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(\\d+|${Object.keys(NUMBER_WORDS).map(escapeRegExp).join("|")})(?![\\p{L}\\p{M}\\p{N}])`,
  "gu",
);

const REMOVE_START = /^(please\s+)?(remove|delete|cancel|take off|take away|drop|hold|minus|hatao|hata do)\b/;
const REMOVE_INLINE = /\b(without|no|hold the|no more)\s+/;
const ANOTHER_PATTERN = /\b(another|one more|more of the|again)\b/;
const QUANTITY_CHANGE_PATTERN = /\b(make|set|change|update|put|reduce|kar do|karo)\b/;
const ADD_HINT_PATTERN = /\b(i'?d like|i would like|i want|i'?ll|can i|give me|get me|add|order|take|have)\b/;
const DECREMENT_PATTERN = /(?<![\p{L}\p{M}\p{N}])(one|1|single|ek|एक)(?![\p{L}\p{M}\p{N}])/u;
const VAGUE_PATTERN =
  /\b(surprise|recommend|suggest|anything|whatever|something|help|confused|hungry|bored|what|why|how|who)\b/;

const DEVANAGARI_DIGITS = "०१२३४५६७८९";
const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Lowercase, unify digits, and keep letters from every script. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_INDIC_DIGITS.indexOf(digit)))
    .replace(/[^\p{L}\p{M}\p{N}'\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): string[] {
  return text
    .split(/\s+/)
    .map((token) => token.replace(/^['-]+|['-]+$/g, ""))
    .filter((token) => token.length > 0);
}

function withoutPlural(token: string): string {
  return token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token;
}

/** Edit-distance similarity between 0 and 1. */
function similarity(left: string, right: string): number {
  if (left === right) return 1;
  const a = withoutPlural(left);
  const b = withoutPlural(right);
  if (a === b) return 1;
  const rows = a.length;
  const cols = b.length;
  if (rows === 0) return cols === 0 ? 1 : 0;
  if (cols === 0) return 0;
  let previous = Array.from({ length: cols + 1 }, (_, index) => index);
  for (let i = 1; i <= rows; i += 1) {
    const current = new Array<number>(cols + 1);
    current[0] = i;
    for (let j = 1; j <= cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const deletion = (previous[j] ?? 0) + 1;
      const insertion = (current[j - 1] ?? 0) + 1;
      const substitution = (previous[j - 1] ?? 0) + cost;
      current[j] = Math.min(deletion, insertion, substitution);
    }
    previous = current;
  }
  return 1 - (previous[cols] ?? 0) / Math.max(rows, cols);
}

function aliasesFor(name: string, aliases: string[] | undefined): string[] {
  const all = new Set<string>();
  for (const entry of [name, ...(aliases ?? [])]) {
    const normalized = normalize(entry);
    if (normalized.length > 0) all.add(normalized);
  }
  return [...all];
}

/**
 * Find non-overlapping alias matches. Longer aliases win over shorter ones.
 * Matches that overlap an excluded span (for example, a matched item name) are ignored.
 */
function findMatches(text: string, candidates: Candidate[], exclude: AliasMatch[] = []): AliasMatch[] {
  const raw: AliasMatch[] = [];
  for (const candidate of candidates) {
    for (const phrase of candidate.phrases) {
      // Unicode-aware boundaries so the same matcher works for Devanagari and Hinglish names.
      const pattern = new RegExp(
        `(?<![\\p{L}\\p{M}\\p{N}])${escapeRegExp(phrase)}(?:s|es)?(?![\\p{L}\\p{M}\\p{N}])`,
        "gu",
      );
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (exclude.some((other) => start < other.end && other.start < end)) continue;
        raw.push({ id: candidate.id, start, end, length: match[0].length });
      }
    }
  }
  raw.sort((left, right) => right.length - left.length || left.start - right.start);
  const accepted: AliasMatch[] = [];
  for (const match of raw) {
    if (accepted.some((other) => match.start < other.end && other.start < match.end)) continue;
    accepted.push(match);
  }
  accepted.sort((left, right) => left.start - right.start);
  const unique: AliasMatch[] = [];
  for (const match of accepted) {
    if (!unique.some((other) => other.id === match.id)) unique.push(match);
  }
  return unique;
}

function findNumber(text: string): number | undefined {
  NUMBER_PATTERN.lastIndex = 0;
  let found: number | undefined;
  let match: RegExpExecArray | null;
  while ((match = NUMBER_PATTERN.exec(text)) !== null) {
    const token = match[1];
    if (token === undefined) continue;
    // "do" is a Hindi number and an English helper verb. "Do you have lassi?" is not a quantity.
    if (token === "do" && /^\s+(you|we|they|i|u|not|it)\b/u.test(text.slice(match.index + match[0].length))) continue;
    const value = /^\d+$/.test(token) ? Number(token) : NUMBER_WORDS[token];
    if (value !== undefined) found = value;
  }
  return found;
}

function maskText(text: string, matches: AliasMatch[]): string {
  let result = text;
  for (const match of matches) {
    result = result.slice(0, match.start) + " ".repeat(match.end - match.start) + result.slice(match.end);
  }
  return result;
}

function groupsOf(menu: Menu, item: MenuItem): OptionGroup[] {
  return item.optionGroupIds
    .map((groupId) => menu.optionGroups.find((group) => group.id === groupId))
    .filter((group): group is OptionGroup => group !== undefined);
}

function itemOfLine(menu: Menu, line: OrderLine): MenuItem | undefined {
  return menu.items.find((item) => item.id === line.itemId);
}

function lastLine(lines: OrderLine[], predicate: (line: OrderLine) => boolean): OrderLine | undefined {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (line && predicate(line)) return line;
  }
  return undefined;
}

/** The focused line, or the last line only when the draft has no valid focus. */
function focusedLine(draft: OrderDraft): OrderLine | undefined {
  if (draft.focusLineId !== undefined) {
    const focused = draft.lines.find((line) => line.id === draft.focusLineId);
    if (focused) return focused;
  }
  return draft.lines[draft.lines.length - 1];
}

/** Candidate lines for an unqualified option edit: focus first, then the rest from the end. */
function orderedTargetLines(draft: OrderDraft): OrderLine[] {
  const focused = focusedLine(draft);
  const ordered: OrderLine[] = focused ? [focused] : [];
  for (let index = draft.lines.length - 1; index >= 0; index -= 1) {
    const line = draft.lines[index];
    if (line && line.id !== focused?.id) ordered.push(line);
  }
  return ordered;
}

const ORDINAL_PATTERN = new RegExp(
  `\\b(?:the\\s+)?(${ORDINAL_WORDS.join("|")}|(?:[1-9]|1\\d|20)(?:st|nd|rd|th))\\b|\\b(?:item|number|line)\\s+(\\d+)\\b`,
  "u",
);

type OrdinalReference = { position: number; start: number; end: number };

function ordinalPosition(token: string): number | undefined {
  const wordIndex = ORDINAL_WORDS.indexOf(token as (typeof ORDINAL_WORDS)[number]);
  if (wordIndex >= 0) return wordIndex + 1;
  const numeric = token.match(/^(\d+)(?:st|nd|rd|th)$/);
  if (numeric?.[1]) {
    const value = Number(numeric[1]);
    return Number.isInteger(value) && value >= 1 ? value : undefined;
  }
  return undefined;
}

function findOrdinalReference(text: string): OrdinalReference | undefined {
  const match = ORDINAL_PATTERN.exec(text);
  if (!match) return undefined;
  const word = match[1];
  const digits = match[2];
  const position = word !== undefined ? ordinalPosition(word) : digits !== undefined ? Number(digits) : undefined;
  if (position === undefined || !Number.isInteger(position) || position < 1) return undefined;
  return { position, start: match.index, end: match.index + match[0].length };
}

function ordinalReference(position: number): string {
  const word = ordinalWord(position);
  return word ? `the ${word} one` : `item ${position}`;
}

function resolveOrdinalLine(draft: OrderDraft, ordinal: OrdinalReference): OrderLine {
  const line = draft.lines[ordinal.position - 1];
  if (line) return line;
  if (draft.lines.length === 0) {
    throw new ClarifyError({ message: "Your order is empty. Add an item first.", reason: "OTHER", candidates: [] });
  }
  throw new ClarifyError({
    message: `Your order has only ${draft.lines.length} ${draft.lines.length === 1 ? "item" : "items"}.`,
    reason: "OTHER",
    candidates: [],
  });
}

/**
 * Short readable name for one line, such as "Flat White with Oat Milk". Options in
 * `differingGroups` show their value even when it is the menu default, so two otherwise
 * similar lines, such as No Sugar and Light Sugar, read differently.
 */
function lineLabel(menu: Menu, line: OrderLine, differingGroups: ReadonlySet<string> = new Set()): string {
  const item = itemOfLine(menu, line);
  const optionNames: string[] = [];
  if (item) {
    for (const group of groupsOf(menu, item)) {
      for (const optionId of line.optionIds) {
        if (optionId === group.defaultOptionId && !differingGroups.has(group.id)) continue;
        const option = group.options.find((candidate) => candidate.id === optionId);
        if (option) optionNames.push(option.name);
      }
    }
  }
  const quantity = line.quantity > 1 ? `${line.quantity}× ` : "";
  const base = item?.name ?? line.itemId;
  const withOptions = optionNames.length > 0 ? ` with ${optionNames.join(", ")}` : "";
  const note = line.note ? ` (${line.note})` : "";
  return `${quantity}${base}${withOptions}${note}`;
}

/** Option groups whose chosen value is not the same on every matched line. */
function differingOptionGroups(menu: Menu, menuItem: MenuItem | undefined, matches: LineMatch[]): Set<string> {
  const differing = new Set<string>();
  if (!menuItem) return differing;
  for (const group of groupsOf(menu, menuItem)) {
    const chosen = new Set(
      matches.map(({ line }) => {
        const optionId = line.optionIds.find((id) => group.options.some((option) => option.id === id));
        return optionId ?? group.defaultOptionId ?? "";
      }),
    );
    if (chosen.size > 1) differing.add(group.id);
  }
  return differing;
}

/** Replace the item mention, and a leading "the", with an ordinal line reference. */
function replaceItemWithOrdinal(text: string, itemMatch: AliasMatch, position: number): string {
  let start = itemMatch.start;
  if (text.slice(0, start).endsWith("the ")) start -= 4;
  return `${text.slice(0, start)}${ordinalReference(position)}${text.slice(itemMatch.end)}`.replace(/\s+/g, " ").trim();
}

type LineMatch = { line: OrderLine; position: number };

function lineMatchesForItem(draft: OrderDraft, itemId: string): LineMatch[] {
  const matches: LineMatch[] = [];
  draft.lines.forEach((line, index) => {
    if (line.itemId === itemId) matches.push({ line, position: index + 1 });
  });
  return matches;
}

function ambiguousLineError(
  menu: Menu,
  matches: LineMatch[],
  text: string,
  itemMatch: AliasMatch,
  action: "remove" | "modify" | "another",
): ClarifyError {
  const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
  const name = item?.name ?? "item";
  const differingGroups = differingOptionGroups(menu, item, matches);
  const candidates: ClarificationCandidate[] = matches.slice(0, 5).map(({ line, position }) => ({
    id: line.id,
    label: lineLabel(menu, line, differingGroups),
    phrase:
      action === "another"
        ? `another of ${ordinalReference(position)}`
        : replaceItemWithOrdinal(text, itemMatch, position),
  }));
  const message =
    action === "another"
      ? `Which ${name} would you like another of?`
      : action === "remove"
        ? `Which ${name} should I remove?`
        : `Which ${name} should I change?`;
  return new ClarifyError({ message, reason: "AMBIGUOUS_LINE", sourceText: text, candidates });
}

type ParseOptions = {
  /** Line chosen by the guest to answer an earlier ambiguity. */
  forcedLineId?: string;
  /** Ordinal line reference found in this phrase, if any. */
  ordinal?: OrdinalReference;
};

function forcedTarget(draft: OrderDraft, options: ParseOptions): OrderLine | undefined {
  if (!options.forcedLineId) return undefined;
  return draft.lines.find((line) => line.id === options.forcedLineId);
}

function itemCandidates(menu: Menu): Candidate[] {
  return menu.items.map((item) => ({ id: item.id, phrases: aliasesFor(item.name, item.aliases) }));
}

function optionCandidates(groups: OptionGroup[]): Candidate[] {
  return groups.flatMap((group) =>
    group.options.map((option) => ({ id: option.id, phrases: aliasesFor(option.name, option.aliases) })),
  );
}

/**
 * Resolve option phrases only against the groups of one item.
 * Real menus repeat names such as "Full", "Roomali", or "Sweet Lassi" on many items,
 * and each item owns its own option ids.
 */
function optionMatchesForItem(
  menu: Menu,
  item: MenuItem,
  text: string,
  exclude: AliasMatch[] = [],
): AliasMatch[] {
  return findMatches(text, optionCandidates(groupsOf(menu, item)), exclude);
}

function optionMatchesForLine(menu: Menu, line: OrderLine, text: string, exclude: AliasMatch[] = []): AliasMatch[] {
  const item = itemOfLine(menu, line);
  if (!item) return [];
  return optionMatchesForItem(menu, item, text, exclude);
}

// ---------------------------------------------------------------------------
// Clarifications and approximate matching
// ---------------------------------------------------------------------------

class ClarifyError extends Error {
  readonly clarification: ProposedClarification;

  constructor(clarification: ProposedClarification) {
    super(clarification.message);
    this.name = "ClarifyError";
    this.clarification = clarification;
  }
}

/** Words that never help identify a dish: filler, commands, quantities, and helper verbs. */
const STOP_TOKENS = new Set<string>([
  "a", "an", "the", "i", "i'd", "i'll", "i'm", "id", "ill", "im", "like", "would", "want", "wanted",
  "please", "pls", "add", "get", "give", "me", "some", "and", "aur", "with", "of", "to", "for", "in",
  "on", "it", "its", "is", "are", "my", "can", "could", "have", "has", "order", "take", "bring",
  "just", "also", "plus", "then", "only", "that", "this", "these", "those", "do", "does", "did",
  "you", "your", "we", "what", "which", "any", "there", "here", "hey", "hi", "hello", "hmm", "um",
  "uh", "maybe", "actually", "wait", "ok", "okay", "sure", "thanks", "thank", "without", "no", "not",
  "remove", "delete", "drop", "hold", "minus", "extra", "less", "more", "make", "change", "set",
  "update", "put", "reduce", "swap", "switch", "turn", "instead", "another", "one", "more", "half",
  "full", "also", "too", "hi", "hatao", "karo", "kar", "do", "de", "dedo", "chahiye", "mujhe",
  ...Object.keys(NUMBER_WORDS),
]);

function informativeTokens(text: string): string[] {
  return tokenize(text).filter((token) => !STOP_TOKENS.has(token) && !/^\d+$/.test(token));
}

type PhraseEntry = { item: MenuItem; tokens: string[] };

function phraseEntries(menu: Menu): PhraseEntry[] {
  const entries: PhraseEntry[] = [];
  for (const item of menu.items) {
    for (const phrase of aliasesFor(item.name, item.aliases)) {
      const tokens = tokenize(phrase);
      if (tokens.length > 0) entries.push({ item, tokens });
    }
  }
  return entries;
}

/**
 * Assign every query token to a different phrase token. Returns the average similarity,
 * or undefined when some token has no partner above the threshold.
 */
function alignTokens(query: string[], phrase: string[], threshold = 0.8): number | undefined {
  if (query.length === 0 || query.length > phrase.length) return undefined;
  const used = new Array<boolean>(phrase.length).fill(false);
  let best: number | undefined;

  const visit = (index: number, sum: number): void => {
    if (index === query.length) {
      const average = sum / query.length;
      if (best === undefined || average > best) best = average;
      return;
    }
    const token = query[index];
    if (token === undefined) return;
    for (let partner = 0; partner < phrase.length; partner += 1) {
      if (used[partner]) continue;
      const candidate = phrase[partner];
      if (candidate === undefined) continue;
      const score = similarity(token, candidate);
      if (score < threshold) continue;
      used[partner] = true;
      visit(index + 1, sum + score);
      used[partner] = false;
    }
  };

  visit(0, 0);
  return best;
}

type ApproximateMatch = { item: MenuItem; score: number; extra: number };

function scorePhrases(query: string[], entries: PhraseEntry[]): ApproximateMatch[] {
  const byItem = new Map<string, ApproximateMatch>();
  for (const entry of entries) {
    // A fuzzy match needs the same number of tokens. A subset match lets a short phrase
    // such as "lassi" stand for "sweet lassi" when the extra words are absent.
    const score = alignTokens(query, entry.tokens);
    if (score === undefined) continue;
    const extra = entry.tokens.length - query.length;
    const current = byItem.get(entry.item.id);
    if (!current || extra < current.extra || (extra === current.extra && score > current.score)) {
      byItem.set(entry.item.id, { item: entry.item, score, extra });
    }
  }
  return [...byItem.values()].sort(
    (left, right) =>
      left.extra - right.extra ||
      right.score - left.score ||
      Number(right.item.available) - Number(left.item.available) ||
      left.item.name.length - right.item.name.length ||
      left.item.name.localeCompare(right.item.name),
  );
}

function toCandidates(matches: ApproximateMatch[], limit = 5): ClarificationCandidate[] {
  return matches.slice(0, limit).map((match) => ({
    id: match.item.id,
    label: match.item.name,
    phrase: match.item.name,
  }));
}

const MAX_SUBSET_EXTRA = 2;
const AMBIGUITY_SCORE_GAP = 0.035;

type ApproximateResolution =
  | { kind: "match"; match: AliasMatch; item: MenuItem }
  | { kind: "ambiguous"; candidates: ClarificationCandidate[]; source: string }
  | { kind: "none"; suggestions: ClarificationCandidate[] };

/** Human-friendly fragment of the request for clarification text and pad replacement. */
function clarificationSource(text: string): string {
  const stripped = text
    .replace(
      /^(?:(?:actually|wait|hold on|sorry|ok(?:ay)?|please|and|plus|also|then|i'?d like|i would like|i want|i'?ll (?:take|have|get)|can i (?:get|have|order)|give me|get me|add|order|remove|delete|take off|drop|without|no|make|it|a|an|the)\b\s*)+/u,
      "",
    )
    .replace(/\s+(?:please|only)$/u, "")
    .trim();
  return stripped === "" ? text : stripped;
}

function approxMatchForItem(itemId: string, text: string): AliasMatch {
  return { id: itemId, start: text.length, end: text.length, length: 0 };
}

/**
 * Resolve a dish phrase that did not match an exact alias. It tolerates small spelling
 * differences ("afghani chap") and short forms ("lassi" for the lassi list), and it asks
 * the guest to choose when several dishes fit equally well.
 */
function resolveApproximateItem(menu: Menu, text: string, entries?: PhraseEntry[]): ApproximateResolution {
  const query = informativeTokens(text);
  if (query.length === 0) return { kind: "none", suggestions: [] };
  const matches = scorePhrases(query, entries ?? phraseEntries(menu)).filter(
    (match) => match.extra <= MAX_SUBSET_EXTRA,
  );
  if (matches.length === 0) return { kind: "none", suggestions: [] };

  const best = matches[0];
  if (!best) return { kind: "none", suggestions: [] };
  const close = matches.filter((match) => match.extra === best.extra && match.score >= best.score - AMBIGUITY_SCORE_GAP);

  if (close.length > 1) {
    const source = clarificationSource(text);
    return {
      kind: "ambiguous",
      source,
      candidates: toCandidates(close, 5),
    };
  }

  const firstToken = tokenize(text).find((token) => query.includes(token)) ?? query[0] ?? "";
  const start = firstToken === "" ? 0 : Math.max(0, text.indexOf(firstToken));
  // Mask the whole informative phrase so a quantity is read from the words around it.
  let end = start;
  for (const token of query) {
    const at = text.indexOf(token, start);
    if (at >= 0) end = Math.max(end, at + token.length);
  }
  return {
    kind: "match",
    item: best.item,
    match: { id: best.item.id, start, end, length: end - start },
  };
}

// ---------------------------------------------------------------------------
// Patch helpers
// ---------------------------------------------------------------------------

function buildOptionOps(
  menu: Menu,
  line: OrderLine,
  optionIds: string[],
  mode: "set" | "add" | "remove",
): PatchOperation[] {
  const item = itemOfLine(menu, line);
  if (!item) throw new ModelOutputError("rule-based-parser", `line refers to missing item "${line.itemId}"`);
  const groups = groupsOf(menu, item);
  const grouped = new Map<string, { group: OptionGroup; optionIds: string[] }>();
  for (const optionId of optionIds) {
    for (const group of groups) {
      if (group.options.some((option) => option.id === optionId)) {
        const entry = grouped.get(group.id) ?? { group, optionIds: [] };
        entry.optionIds.push(optionId);
        grouped.set(group.id, entry);
        break;
      }
    }
  }

  const operations: PatchOperation[] = [];
  for (const { group, optionIds: chosen } of grouped.values()) {
    const groupOptionIds = new Set(group.options.map((option) => option.id));
    const existing = line.optionIds.filter((optionId) => groupOptionIds.has(optionId));
    let next: string[];
    if (mode === "set") {
      next = chosen;
    } else if (mode === "remove") {
      next = existing.filter((optionId) => !chosen.includes(optionId));
      if (next.length === 0 && group.defaultOptionId) next = [group.defaultOptionId];
    } else {
      next = group.max === 1 ? chosen : [...new Set([...existing, ...chosen])];
    }
    operations.push({ op: "setOptions", lineId: line.id, groupId: group.id, optionIds: next });
  }
  return operations;
}

type Parsed = {
  text: string;
  itemMatches: AliasMatch[];
  quantity: number | undefined;
};

function analyze(menu: Menu, text: string): Parsed {
  const itemMatches = findMatches(text, itemCandidates(menu));
  // Option phrases only matter here to keep numbers inside option names, such as "300 ml", out of quantity detection.
  const optionSpans = findMatches(text, optionCandidates(menu.optionGroups), itemMatches);
  const masked = maskText(text, [...itemMatches, ...optionSpans]);
  return { text, itemMatches, quantity: findNumber(masked) };
}

function removeFromLine(
  menu: Menu,
  line: OrderLine,
  text: string,
  exclude: AliasMatch[],
  allowDecrement: boolean,
): OrderPatch {
  const optionIds = optionMatchesForLine(menu, line, text, exclude).map((match) => match.id);
  if (optionIds.length > 0) return { operations: buildOptionOps(menu, line, optionIds, "remove") };
  // "Remove one lassi" lowers the quantity when more than one is on the line.
  if (allowDecrement && DECREMENT_PATTERN.test(text) && line.quantity > 1) {
    return { operations: [{ op: "setQuantity", lineId: line.id, quantity: line.quantity - 1 }] };
  }
  return { operations: [{ op: "removeLine", lineId: line.id }] };
}

function handleRemove(menu: Menu, draft: OrderDraft, parsed: Parsed, approx: ApproximateResolution, options: ParseOptions): OrderPatch {
  if (draft.lines.length === 0) {
    throw new ClarifyError({ message: "Your order is empty. Add an item first.", reason: "OTHER", candidates: [] });
  }
  let itemMatch = parsed.itemMatches[0];

  if (!itemMatch && approx.kind === "match") itemMatch = approx.match;
  if (!itemMatch && approx.kind === "ambiguous") {
    // Prefer dishes that are already in the order. "Remove the lassi" is clear when
    // only Sweet Lassi is on the draft, even though the menu has two lassi dishes.
    const inDraft = approx.candidates.filter((candidate) =>
      draft.lines.some((line) => line.itemId === candidate.id),
    );
    const pool = inDraft.length > 0 ? inDraft : approx.candidates;
    if (pool.length === 1 && pool[0]) {
      itemMatch = approxMatchForItem(pool[0].id, parsed.text);
    } else {
      throw new ClarifyError({
        message: `Which one would you like to remove? I found a few matches for “${approx.source}”.`,
        reason: "AMBIGUOUS_ITEM",
        sourceText: approx.source,
        candidates: pool,
      });
    }
  }

  const forced = forcedTarget(draft, options);
  if (forced) return removeFromLine(menu, forced, parsed.text, itemMatch ? [itemMatch] : [], false);

  if (itemMatch) {
    const matches = lineMatchesForItem(draft, itemMatch.id);
    if (matches.length > 1) throw ambiguousLineError(menu, matches, parsed.text, itemMatch, "remove");
    const only = matches[0];
    if (only) return removeFromLine(menu, only.line, parsed.text, [itemMatch], !options.ordinal);
  }

  if (options.ordinal) {
    const line = resolveOrdinalLine(draft, options.ordinal);
    return removeFromLine(menu, line, parsed.text, itemMatch ? [itemMatch] : [], false);
  }

  // The words may name an add-on that shares its name with a standalone item, such as "Sweet Lassi".
  const target = findOptionTarget(menu, draft, parsed.text);
  if (target) return { operations: buildOptionOps(menu, target.line, target.optionIds, "remove") };

  if (itemMatch) {
    throw new ClarifyError({
      message: "That item is not in your order.",
      reason: "UNKNOWN_ITEM",
      sourceText: clarificationSource(parsed.text),
      candidates: [],
    });
  }

  // Destructive waiter phrases that do not repeat the item name: "remove it", "cancel that", "remove everything".
  if (/\b(everything|all|the whole order|the order)\b/.test(parsed.text)) {
    return { operations: draft.lines.map((line) => ({ op: "removeLine" as const, lineId: line.id })) };
  }
  if (/\b(it|that|this|last|last one|last item)\b/.test(parsed.text)) {
    const line = focusedLine(draft);
    if (line) return { operations: [{ op: "removeLine", lineId: line.id }] };
  }
  throw new ModelOutputError("rule-based-parser", "could not find what to remove");
}

function handleQuantityChange(menu: Menu, draft: OrderDraft, parsed: Parsed, options: ParseOptions): OrderPatch {
  if (draft.lines.length === 0) {
    throw new ClarifyError({ message: "Your order is empty. Add an item first.", reason: "OTHER", candidates: [] });
  }
  if (parsed.quantity === undefined) throw new ModelOutputError("rule-based-parser", "no quantity found");

  const forced = forcedTarget(draft, options);
  if (forced) return { operations: [{ op: "setQuantity", lineId: forced.id, quantity: parsed.quantity }] };

  const itemMatch = parsed.itemMatches.length === 1 ? parsed.itemMatches[0] : undefined;
  let line: OrderLine | undefined;
  if (options.ordinal) {
    line = resolveOrdinalLine(draft, options.ordinal);
  } else if (itemMatch) {
    const matches = lineMatchesForItem(draft, itemMatch.id);
    if (matches.length > 1) throw ambiguousLineError(menu, matches, parsed.text, itemMatch, "modify");
    line = matches[0]?.line;
    if (!line) {
      throw new ClarifyError({
        message: "That item is not in your order.",
        reason: "UNKNOWN_ITEM",
        sourceText: clarificationSource(parsed.text),
        candidates: [],
      });
    }
  } else {
    line = focusedLine(draft);
  }
  if (!line) throw new ModelOutputError("rule-based-parser", "no matching order line");
  return { operations: [{ op: "setQuantity", lineId: line.id, quantity: parsed.quantity }] };
}

function handleAnother(menu: Menu, draft: OrderDraft, parsed: Parsed, approx: ApproximateResolution, options: ParseOptions): OrderPatch {
  let itemMatch = parsed.itemMatches[0];
  if (!itemMatch && approx.kind === "ambiguous") {
    throw new ClarifyError({
      message: `Which one would you like another of? I found a few matches for “${approx.source}”.`,
      reason: "AMBIGUOUS_ITEM",
      sourceText: approx.source,
      candidates: approx.candidates,
    });
  }
  if (!itemMatch && approx.kind === "match") itemMatch = approx.match;
  const quantity = parsed.text.match(/\b(two|three|four|five|six|seven|eight|nine|ten|2|3|4|5)\b more\b/);
  const count = quantity?.[1] ? (findNumber(quantity[1]) ?? 1) : 1;

  if (parsed.itemMatches.length > 1) {
    throw new ModelOutputError("rule-based-parser", "only one item at a time is supported");
  }

  const cloneLine = (line: OrderLine): OrderPatch => ({
    operations: [
      {
        op: "addLine",
        itemId: line.itemId,
        quantity: count,
        optionIds: [...line.optionIds],
        ...(line.note ? { note: line.note } : {}),
      },
    ],
  });

  const forced = forcedTarget(draft, options);
  if (forced) return cloneLine(forced);
  if (options.ordinal) return cloneLine(resolveOrdinalLine(draft, options.ordinal));

  if (itemMatch) {
    const matches = lineMatchesForItem(draft, itemMatch.id);
    if (matches.length > 1) throw ambiguousLineError(menu, matches, parsed.text, itemMatch, "another");
    const existing = matches[0]?.line;
    if (existing) return cloneLine(existing);
    const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
    if (!item) throw new ModelOutputError("rule-based-parser", "item is not on the menu");
    const optionIds = optionMatchesForItem(menu, item, parsed.text, [itemMatch]).map((match) => match.id);
    return { operations: [{ op: "addLine", itemId: item.id, quantity: count, optionIds }] };
  }

  const previous = focusedLine(draft);
  if (!previous) {
    throw new ClarifyError({ message: "Your order is empty. Add an item first.", reason: "OTHER", candidates: [] });
  }
  return cloneLine(previous);
}

function handleItemAdd(menu: Menu, draft: OrderDraft, parsed: Parsed, itemMatch: AliasMatch): OrderPatch {
  const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
  if (!item) throw new ModelOutputError("rule-based-parser", "item is not on the menu");

  const explicit = new Set(optionMatchesForItem(menu, item, parsed.text, [itemMatch]).map((match) => match.id));
  const related = lastLine(draft.lines, (line) => line.itemId === item.id);

  // Explicitly named options replace their group. Unnamed groups reuse the last line of the same item.
  const optionIds: string[] = [];
  for (const group of groupsOf(menu, item)) {
    const chosen = group.options.filter((option) => explicit.has(option.id));
    if (chosen.length > 0) {
      optionIds.push(...chosen.map((option) => option.id));
      continue;
    }
    if (related) {
      const groupOptionIds = new Set(group.options.map((option) => option.id));
      optionIds.push(...related.optionIds.filter((optionId) => groupOptionIds.has(optionId)));
    }
  }

  const quantity = parsed.quantity ?? 1;
  return { operations: [{ op: "addLine", itemId: item.id, quantity, optionIds }] };
}

type OptionTarget = { line: OrderLine; optionIds: string[] };

function findOptionTarget(
  menu: Menu,
  draft: OrderDraft,
  text: string,
  exclude: AliasMatch[] = [],
): OptionTarget | undefined {
  for (const line of orderedTargetLines(draft)) {
    const optionIds = optionMatchesForLine(menu, line, text, exclude).map((match) => match.id);
    if (optionIds.length > 0) return { line, optionIds };
  }
  return undefined;
}

/** Option aliases that begin with "no" choose that option instead of triggering removal. */
function negatedOptionMatches(text: string, matches: AliasMatch[]): AliasMatch[] {
  return matches.filter((match) => /^no\s+/u.test(text.slice(match.start, match.end)));
}

function findNegatedOptionTarget(menu: Menu, draft: OrderDraft, text: string): OptionTarget | undefined {
  for (const line of orderedTargetLines(draft)) {
    const matches = negatedOptionMatches(text, optionMatchesForLine(menu, line, text));
    if (matches.length > 0) return { line, optionIds: matches.map((match) => match.id) };
  }
  return undefined;
}

function parseDraft(menu: Menu, draft: OrderDraft, transcript: string, options: ParseOptions = {}): OrderPatch {
  const text = normalize(transcript);
  if (text.length === 0) throw new ModelOutputError("rule-based-parser", "empty transcript");
  const parsed = analyze(menu, text);
  const approx: ApproximateResolution =
    parsed.itemMatches.length === 0 ? resolveApproximateItem(menu, text) : { kind: "none", suggestions: [] };
  const withOrdinal: ParseOptions = { ...options, ordinal: findOrdinalReference(text) };

  // "No ice" and "no sugar" are option choices when the menu names those options. Only an explicit
  // remove verb ("remove", "cancel", "without") overrides them.
  const explicitRemove = REMOVE_START.test(text);
  const namedItemMatch =
    parsed.itemMatches.length === 1 ? parsed.itemMatches[0] : parsed.itemMatches.length === 0 && approx.kind === "match" ? approx.match : undefined;

  // "No sugar in the first" or "oat milk for the second": an ordinal line reference plus an option
  // or quantity changes only that line. "Another of the first one" belongs to the another path.
  if (!explicitRemove && !namedItemMatch && !ANOTHER_PATTERN.test(text) && withOrdinal.ordinal) {
    const targetLine = resolveOrdinalLine(draft, withOrdinal.ordinal);
    const optionIds = optionMatchesForLine(menu, targetLine, text).map((match) => match.id);
    if (optionIds.length > 0) return { operations: buildOptionOps(menu, targetLine, optionIds, "add") };
    if (parsed.quantity !== undefined && QUANTITY_CHANGE_PATTERN.test(text)) {
      return { operations: [{ op: "setQuantity", lineId: targetLine.id, quantity: parsed.quantity }] };
    }
    throw new ClarifyError({
      message: `What would you like to change on the ${ordinalReference(withOrdinal.ordinal.position)} item?`,
      reason: "OTHER",
      sourceText: text,
      candidates: [],
    });
  }

  if (!explicitRemove && !namedItemMatch) {
    const negatedTarget = findNegatedOptionTarget(menu, draft, text);
    if (negatedTarget) return { operations: buildOptionOps(menu, negatedTarget.line, negatedTarget.optionIds, "add") };
  }
  let selectsNegatedOption = false;
  if (!explicitRemove && REMOVE_INLINE.test(text) && namedItemMatch) {
    const primaryItem = menu.items.find((candidate) => candidate.id === namedItemMatch.id);
    if (primaryItem) {
      const options = optionMatchesForItem(menu, primaryItem, text, [namedItemMatch]);
      selectsNegatedOption = negatedOptionMatches(text, options).length > 0;
    }
  }
  if ((explicitRemove || REMOVE_INLINE.test(text)) && !selectsNegatedOption) {
    return handleRemove(menu, draft, parsed, approx, withOrdinal);
  }

  if (ANOTHER_PATTERN.test(text)) {
    return handleAnother(menu, draft, parsed, approx, withOrdinal);
  }

  // A phrase after "with" can name an add-on that also exists as a standalone item, such as "Sweet Lassi".
  // Treat it as an add-on when the primary item has a matching option. Otherwise the turn has two items.
  let itemMatches = parsed.itemMatches;
  if (itemMatches.length === 0 && approx.kind === "match") itemMatches = [approx.match];
  if (itemMatches.length > 1) {
    const primary = itemMatches[0];
    const primaryItem = primary ? menu.items.find((candidate) => candidate.id === primary.id) : undefined;
    const options = primary && primaryItem ? optionMatchesForItem(menu, primaryItem, text, [primary]) : [];
    const attached = itemMatches.slice(1).every((match) => {
      if (!primary) return false;
      const afterWith = /\bwith\b/.test(text.slice(primary.end, match.start));
      return afterWith && options.some((option) => option.start < match.end && match.start < option.end);
    });
    if (!attached) throw new ModelOutputError("rule-based-parser", "only one item at a time is supported");
    itemMatches = [itemMatches[0]!];
  }

  if (itemMatches.length === 1) {
    const itemMatch = itemMatches[0];
    const item = itemMatch ? menu.items.find((candidate) => candidate.id === itemMatch.id) : undefined;
    if (!item || !itemMatch) throw new ModelOutputError("rule-based-parser", "item is not on the menu");

    if (parsed.quantity !== undefined && QUANTITY_CHANGE_PATTERN.test(text)) {
      return handleQuantityChange(menu, draft, parsed, withOrdinal);
    }

    const explicit = optionMatchesForItem(menu, item, text, [itemMatch]);
    const firstOption = explicit[0];
    const optionLeads = firstOption !== undefined && firstOption.start < itemMatch.start;
    const changeVerb = QUANTITY_CHANGE_PATTERN.test(text);
    // "Make it a large latte", "no sugar in the flat white", and "oat milk for the flat white"
    // change an existing line. A phrase that starts with the item adds a new one.
    const editsExisting =
      options.forcedLineId !== undefined ||
      (changeVerb && !ADD_HINT_PATTERN.test(text)) ||
      (optionLeads && !explicitRemove && !/\b(add|order|another|more)\b/.test(text));
    if (editsExisting) {
      let line: OrderLine | undefined;
      if (withOrdinal.forcedLineId !== undefined) line = forcedTarget(draft, withOrdinal);
      if (!line && withOrdinal.ordinal) line = resolveOrdinalLine(draft, withOrdinal.ordinal);
      if (!line) {
        const matches = lineMatchesForItem(draft, itemMatch.id);
        if (matches.length > 1) throw ambiguousLineError(menu, matches, text, itemMatch, "modify");
        line = matches[0]?.line;
      }
      if (line) {
        if (explicit.length === 0) throw new ModelOutputError("rule-based-parser", "no option found");
        return { operations: buildOptionOps(menu, line, explicit.map((match) => match.id), "add") };
      }
    }
    // A named item without a change verb is an order to add it. This covers terse phrases like
    // "full afghani chaap" and "large oat milk latte", not only sentences with "I'd like" or "add".
    return handleItemAdd(menu, draft, parsed, itemMatch);
  }

  // The request names several dishes with no clear primary. Ask which one they mean.
  if (approx.kind === "ambiguous") {
    throw new ClarifyError({
      message: `I found a few matches for “${approx.source}”. Which one would you like?`,
      reason: "AMBIGUOUS_ITEM",
      sourceText: approx.source,
      candidates: approx.candidates,
    });
  }

  // No item name. The words may name an option on an open line, or a new quantity.
  const target = findOptionTarget(menu, draft, text);
  if (target) {
    // Single-select groups replace their choice. Multi-select groups add the new choices.
    return { operations: buildOptionOps(menu, target.line, target.optionIds, "add") };
  }

  if (parsed.quantity !== undefined && QUANTITY_CHANGE_PATTERN.test(text) && draft.lines.length > 0) {
    return handleQuantityChange(menu, draft, parsed, withOrdinal);
  }

  // Nothing on the menu fits. Name the unclear part so the guest can correct just that piece.
  const source = clarificationSource(text);
  const tokens = informativeTokens(text);
  if (source !== "" && tokens.length > 0 && !VAGUE_PATTERN.test(text)) {
    throw new ClarifyError({
      message: `I could not find “${source}” on the menu. Check the name or browse the menu.`,
      reason: "UNKNOWN_ITEM",
      sourceText: source,
      candidates: approx.kind === "none" ? approx.suggestions : [],
    });
  }

  throw new ModelOutputError("rule-based-parser", "could not understand the request");
}

/** Chunks that start with an action word are new instructions, never add-on continuations. */
const COMMAND_START_PATTERN =
  /^(?:add|remove|delete|cancel|clear|take|drop|hold|minus|without|no|make|set|change|update|reduce|put|another|order|give|get|i'?d|i'?ll|i would|i want|can i|please|actually|wait|scratch that)\b/;

/** Lowercase order-pad text and turn list punctuation and "aur" into "and" connectors. */
function normalizeOrderText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_INDIC_DIGITS.indexOf(digit)))
    .replace(/[\n\r,;&+.]/g, " and ")
    .replace(/(?<![\p{L}\p{M}\p{N}])aur(?![\p{L}\p{M}\p{N}])/gu, " and ")
    .replace(/[^\p{L}\p{M}\p{N}'\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function partMatchesOptionOfChunk(menu: Menu, chunk: string, part: string): boolean {
  const itemMatch = findMatches(chunk, itemCandidates(menu))[0];
  if (!itemMatch) return false;
  const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
  if (!item) return false;
  const matches = optionMatchesForItem(menu, item, part);
  if (matches.length === 0) return false;
  // Only a bare option phrase continues the previous item. A new dish with its own options,
  // such as "a cappuccino with regular sugar" after a cold brew, starts a new line.
  return informativeTokens(maskText(part, matches)).length === 0;
}

/** Filler words guests type or say when they correct an order. They carry no order meaning alone. */
const FILLER_PREFIX = /^(?:(?:actually|wait|hold on|sorry|ok(?:ay)?|please|scratch that)\b[\s]*)+/;
const FILLER_ONLY = /^(?:no|nope|nah|actually|wait|sorry|ok(?:ay)?|please|scratch that)$/;

function cleanComposerChunk(part: string): string {
  return part
    .replace(FILLER_PREFIX, "")
    .replace(/\bplease$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Split a full order into single-action chunks. Connectors such as "and", "plus", "then", and commas
 * start a new chunk. A bare phrase after "with" stays an add-on when it names an option of the
 * current item and carries no quantity or command of its own. Correction fillers such as
 * "actually", "wait", and a lone "no" are dropped so "make it one" or "remove it" still reads.
 */
function splitComposerChunks(menu: Menu, text: string): string[] {
  const parts = text
    .split(/\s+(?:and|plus|also|then)\s+/)
    .map((part) => part.replace(/^(?:and|plus|also|then)\s+/, "").trim())
    .filter((part) => part.length > 0);
  const chunks: string[] = [];
  for (const rawPart of parts) {
    if (FILLER_ONLY.test(rawPart)) continue;
    const part = cleanComposerChunk(rawPart);
    if (part.length === 0 || FILLER_ONLY.test(part)) continue;
    const previous = chunks[chunks.length - 1];
    const isAddOn =
      previous !== undefined &&
      /\bwith\b/.test(previous) &&
      !COMMAND_START_PATTERN.test(part) &&
      analyze(menu, part).quantity === undefined &&
      partMatchesOptionOfChunk(menu, previous, part);
    if (isAddOn) chunks[chunks.length - 1] = `${previous} ${part}`;
    else chunks.push(part);
  }
  return chunks;
}

function summarizeOperations(menu: Menu, operations: PatchOperation[]): string {
  const added = operations.filter(
    (op): op is Extract<PatchOperation, { op: "addLine" }> => op.op === "addLine",
  );
  const first = added[0];
  if (first) {
    const item = menu.items.find((candidate) => candidate.id === first.itemId);
    if (item) {
      const label = `${first.quantity > 1 ? `${first.quantity}× ` : ""}${item.name}`;
      const rest = added.length - 1;
      return rest > 0 ? `Added ${label} and ${rest} more ${rest === 1 ? "item" : "items"}.` : `Added ${label}.`;
    }
  }
  if (operations.some((op) => op.op === "removeLine")) return "Removed from your order.";
  return "Updated your order.";
}

type SequenceResult = { patch: OrderPatch; clarification?: ProposedClarification };

/**
 * Read a whole request as ordered chunks against a starting draft. Clear chunks are kept,
 * and the first unclear chunk becomes a clarification, so the guest only has to fix that part.
 */
function parseSequence(
  menu: Menu,
  draft: OrderDraft,
  transcript: string,
  forcedLineId?: string,
  composeMode = false,
): SequenceResult {
  const text = normalizeOrderText(transcript);
  if (text.length === 0) throw new ModelOutputError("rule-based-parser", "empty order text");
  let current = draft;
  const operations: PatchOperation[] = [];

  // Compose mode rebuilds the whole pad from empty. A line question such as
  // "Remove the flat white" should stand alone, not list the drinks already on the pad.
  const withSummary = (clarification: ProposedClarification): ProposedClarification =>
    operations.length === 0 || (composeMode && clarification.reason === "AMBIGUOUS_LINE")
      ? clarification
      : { ...clarification, message: `${summarizeOperations(menu, operations)} ${clarification.message}` };

  for (const chunk of splitComposerChunks(menu, text)) {
    let patch: OrderPatch;
    try {
      patch = parseDraft(menu, current, chunk, forcedLineId !== undefined ? { forcedLineId } : {});
    } catch (error) {
      if (error instanceof ClarifyError) {
        return { patch: { operations }, clarification: withSummary(error.clarification) };
      }
      if (error instanceof ModelOutputError) {
        if (operations.length === 0) throw error;
        const source = clarificationSource(chunk);
        return {
          patch: { operations },
          clarification: withSummary({
            message: `I could not read “${source}” as part of the order. Check the menu or rephrase it.`,
            reason: "OTHER",
            sourceText: source,
            candidates: [],
          }),
        };
      }
      throw error;
    }

    const applied = applyPatch(menu, current, patch);
    if (!applied.ok) {
      // Keep the single-request behavior: core reports the menu rule error with its user-safe message.
      if (operations.length === 0) return { patch: { operations: [...patch.operations] } };
      const source = clarificationSource(chunk);
      return {
        patch: { operations },
        clarification: withSummary({
          message: `I could not apply “${source}”. Check the menu or rephrase it.`,
          reason: "OTHER",
          sourceText: source,
          candidates: [],
        }),
      };
    }
    operations.push(...patch.operations);
    current = applied.draft;
  }

  return { patch: { operations } };
}

/**
 * Zero-dependency order parser for local demos and tests.
 * It matches menu aliases in the transcript and emits a typed patch.
 * It tolerates small typos, short forms, Hinglish numbers, and several items in one request.
 * When a phrase is ambiguous or unknown, it asks a targeted question with tappable candidates.
 */
export class RuleBasedLanguageModel implements LanguageModel {
  async proposePatch(input: ProposePatchInput): Promise<ProposedPatch> {
    const usage = { inputTokens: 0, outputTokens: 0 };
    // A short answer such as "the first one" resolves the open line question. The earlier
    // instruction is replayed against the chosen line.
    if (input.mode !== "compose" && input.pendingChoice) {
      const choice = matchPendingChoice(input.pendingChoice.choices, input.transcript);
      if (choice) {
        const replayed = parseSequence(input.menu, input.draft, input.pendingChoice.transcript, choice.lineId);
        return {
          patch: replayed.patch,
          usage,
          ...(replayed.clarification ? { clarification: replayed.clarification } : {}),
        };
      }
    }
    const draft = input.mode === "compose" ? emptyDraft() : input.draft;
    const result = parseSequence(input.menu, draft, input.transcript, undefined, input.mode === "compose");
    return {
      patch: result.patch,
      usage,
      ...(result.clarification ? { clarification: result.clarification } : {}),
    };
  }
}

export type { ClarificationReason };
