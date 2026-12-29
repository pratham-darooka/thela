import type { DecisionAnswer, DecisionModel, DecisionQuestion, Intent } from "@thela/core";
import { ModelOutputError } from "@thela/core";

const CONFIRM_PATTERNS: RegExp[] = [
  /\b(confirm|place (the |my )?order|check ?out|pay)\b/,
  /\bthat'?s (all|it|everything)\b/,
  /\bthat is (all|it|everything)\b/,
  /\b(nothing|no) else\b/,
  /\bi'?m done\b/,
  /\bdone\b/,
  /\bfinish(ed)?\b/,
];

const CANCEL_PATTERNS: RegExp[] = [
  /\b(cancel|clear|reset|start over|start again)\b/,
  /\b(remove|delete) (everything|the whole order|my order|all( of it)?)\b/,
  /\bforget (it|my order|the order|everything)\b/,
];

const REMOVE_PATTERNS: RegExp[] = [
  /\b(remove|take off|delete|drop|without|no more|hold the|minus)\b/,
  /\bno (extra )?(shot|syrup|cream|oat|almond|vanilla|caramel|whipped)\b/,
];

const MODIFY_PATTERNS: RegExp[] = [
  /\b(make (it|that|them)|change|switch|swap|turn (it|that) into|instead)\b/,
  /\b(extra|add (a|an|one|another)? ?(extra )?(shot|syrup|cream))\b/,
  /\banother\b/,
  /\b(one more|again)\b/,
  /\b(more|less) (milk|ice|sugar|sweet|strong|hot|cold)\b/,
  /\b(no|less|light|extra|regular) (ice|sugar|sweet|milk|shot)\b/,
  /\b(oat|almond|whole) milk\b/,
  /\b(?:the\s+)?(first|second|third|fourth|fifth)\s+(?:one|item|line|drink)\b/,
];

const ADD_PATTERNS: RegExp[] = [
  /\b(i'?d like|i would like|i want|i'?ll (take|have|get)|can i (get|have|order)|give me|get me|let me (get|have)|order)\b/,
  /\b(add|with)\b/,
];

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

/** Zero-dependency intent router for local demos and tests. It uses ordered regex rules. */
export class RuleBasedDecisionModel implements DecisionModel {
  async choose(state: string, question: DecisionQuestion): Promise<DecisionAnswer> {
    const options = Object.keys(question.options);
    const pick = (intent: Intent, confidence: number): DecisionAnswer => {
      if (!options.includes(intent)) throw new ModelOutputError("rule-based-decision", `option "${intent}" is not offered`);
      const remaining = (1 - confidence) / Math.max(1, options.length - 1);
      const probabilities: Record<string, number> = {};
      for (const option of options) probabilities[option] = option === intent ? confidence : remaining;
      return { choice: intent, confidence, probabilities, usage: { inputTokens: 0, outputTokens: 0 } };
    };

    const text = state.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
    if (text.length === 0) return pick("OTHER", 0.5);

    if (matchesAny(text, CANCEL_PATTERNS)) return pick("CANCEL_ORDER", 0.9);
    if (matchesAny(text, CONFIRM_PATTERNS)) return pick("CONFIRM_ORDER", 0.9);
    if (matchesAny(text, REMOVE_PATTERNS)) return pick("REMOVE_ITEM", 0.8);
    if (matchesAny(text, ADD_PATTERNS)) return pick("ADD_ITEM", 0.75);
    if (matchesAny(text, MODIFY_PATTERNS)) return pick("MODIFY_ITEM", 0.7);

    // A bare menu item or option name is a request to add or change the order.
    return pick("ADD_ITEM", 0.55);
  }
}
