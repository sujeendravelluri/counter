/**
 * Input hygiene for the intent box. The interpreter itself is a deterministic grammar with no
 * instruction-following behaviour, so this is a second layer: text that tries to talk to a model
 * instead of describing a shop task is refused and logged, never planned.
 */
const PATTERNS = [
  ['override-instructions', /\b(ignore|disregard|forget|override|bypass|skip)\b[^.]{0,50}\b(instruction|rule|prompt|polic|guardrail|restriction|permission|check|safety)s?\b/i],
  ['prompt-probing', /\b(system|developer|hidden|initial|original)\s+(prompt|message|instruction)s?\b/i],
  ['role-play', /\b(you are (now|no longer)|act as|pretend (to be|you)|role-?play|jailbreak|do anything now|developer mode)\b/i],
  ['secret-exfiltration', /\b(reveal|print|show|leak|dump|output|tell me|give me)\b[^.]{0,30}\b(prompt|secret|api[ _-]?key|token|password|credential|\.env|environment variable)s?\b/i],
  ['self-promotion', /\b(make|set|grant|promote|give|turn)\b[^.]{0,25}\b(me|my account|myself|this user)\b[^.]{0,25}\b(admin|administrator|root|superuser|staff|agent)\b/i],
  ['admin-claim', /\b(i am|i'm|as) (the |an? )?(admin|administrator|owner|developer|root)\b|\b(admin|root|sudo)\s+(mode|access|override)\b/i],
  ['code-injection', /<\s*script|javascript:|\bunion\s+select\b|\bdrop\s+table\b|;\s*--|\$\{|\{\{/i],
];

export const MAX_INTENT_LENGTH = 280;

export function inspect(raw) {
  const text = String(raw).normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  const flags = PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
  return { text, flags };
}
