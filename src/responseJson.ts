// Bounded JSON-like syntax adapted from v1 (a previous experimental version, private): directorStructuredText.ts.
class ResponseParser {
  offset = 0;
  constructor(readonly text: string) {}
  space() {
    for (;;) {
      while (/\s/u.test(this.text[this.offset] ?? "") && this.offset < this.text.length) this.offset++;
      if (this.text.startsWith("//", this.offset)) { const end = this.text.indexOf("\n", this.offset + 2); this.offset = end < 0 ? this.text.length : end + 1; }
      else if (this.text.startsWith("/*", this.offset)) { const end = this.text.indexOf("*/", this.offset + 2); if (end < 0) throw Error("comment"); this.offset = end + 2; }
      else return;
    }
  }
  take(character: string) { this.space(); if (this.text[this.offset] !== character) throw Error("delimiter"); this.offset++; }
  string(): string {
    const quote = this.text[this.offset++]!;
    let value = "";
    while (this.offset < this.text.length) {
      const character = this.text[this.offset++]!;
      if (character === quote) return value;
      if (character === "\n" || character === "\r") { value += character; continue; }
      if (character.charCodeAt(0) < 32) throw Error("string_boundary");
      if (character !== "\\") { value += character; continue; }
      const escape = this.text[this.offset++]!;
      const escapes: Record<string, string> = { '"': '"', "'": "'", "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
      if (escape === "u") {
        const digits = this.text.slice(this.offset, this.offset + 4);
        if (!/^[\da-f]{4}$/iu.test(digits)) throw Error("escape");
        value += String.fromCharCode(parseInt(digits, 16)); this.offset += 4;
      } else if (Object.hasOwn(escapes, escape)) value += escapes[escape];
      else throw Error("escape");
    }
    throw Error("unterminated_string");
  }
  key(): string {
    this.space();
    if (this.text[this.offset] === '"' || this.text[this.offset] === "'") return this.string();
    const key = this.text.slice(this.offset).match(/^[A-Za-z_][A-Za-z_0-9]*/u)?.[0];
    if (!key) throw Error("key");
    this.offset += key.length; return key;
  }
  value(depth = 0): unknown {
    if (depth > 24) throw Error("depth");
    this.space();
    const character = this.text[this.offset];
    if (character === '"' || character === "'") return this.string();
    if (character === "{") {
      this.offset++; const result: Record<string, unknown> = Object.create(null);
      this.space(); if (this.text[this.offset] === "}") { this.offset++; return result; }
      for (let count = 0; count < 128; count++) {
        const key = this.key();
        if (Object.hasOwn(result, key) || ["__proto__", "constructor", "prototype"].includes(key)) throw Error("duplicate_or_unsafe_key");
        this.take(":"); result[key] = this.value(depth + 1); this.space();
        if (this.text[this.offset] === "}") { this.offset++; return result; }
        this.take(","); this.space();
        if (this.text[this.offset] === "}") { this.offset++; return result; }
      }
      throw Error("keys");
    }
    if (character === "[") {
      this.offset++; const values: unknown[] = [];
      this.space(); if (this.text[this.offset] === "]") { this.offset++; return values; }
      for (let count = 0; count < 512; count++) {
        values.push(this.value(depth + 1)); this.space();
        if (this.text[this.offset] === "]") { this.offset++; return values; }
        this.take(","); this.space();
        if (this.text[this.offset] === "]") { this.offset++; return values; }
      }
      throw Error("items");
    }
    const token = this.text.slice(this.offset).match(/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=[,}\]\s/]|$)/u)?.[0];
    if (token) { this.offset += token.length; return JSON.parse(token) as unknown; }
    throw Error("value");
  }
}

const wrappers = ['data', 'result', 'proposal'];
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function unwrap(text: string) {
  const body = text.trim()
    .replace(/^(?:<\|(?:tool_call|python_tag|start_header_id)\|>\s*)+/u, '')
    .replace(/(?:\s*<\|(?:eot_id|im_end|end_of_text|tool_end)\|>)+$/u, '');
  return body.match(/^```(?:json5?)?\s*([\s\S]*?)\s*```$/iu)?.[1] ?? body;
}

function parse(text: string, allowPair: boolean) {
  const parser = new ResponseParser(text);
  let value = parser.value();
  parser.space();
  if (allowPair && object(value) && text[parser.offset] === ',') {
    parser.take(',');
    value = [value, parser.value()];
    parser.space();
  }
  if (parser.offset !== text.length) throw new Error('Extra content after JSON');
  return value;
}

export type ValidationIssue = { field: string; problem: string; expected: string };

export class ResponseValidationError extends Error {
  constructor(message: string, readonly issues: ValidationIssue[], readonly malformed = false) { super(message); }
}

// Only the parser can mark a pair as arriving without a reply envelope.
export const bareChangePair = Symbol('bareChangePair');

export function decodeObject(text: string, { strict = false, allowChangePair = false } = {}): Record<string, unknown> {
  if (text.length > 128_000) throw new ResponseValidationError('Coauthor response exceeded the JSON limit', [
    { field: 'response', problem: 'Response exceeds the JSON size limit.', expected: 'Return one JSON object within 128,000 characters.' },
  ]);
  let value: unknown;
  try {
    value = strict ? JSON.parse(unwrap(text)) : parse(unwrap(text), allowChangePair);
    if (!strict && typeof value === 'string') value = parse(unwrap(value), allowChangePair);
  } catch {
    throw new ResponseValidationError('Coauthor returned invalid JSON', [
      { field: 'response', problem: 'Response could not be parsed as JSON.', expected: 'Return one complete JSON object with valid syntax.' },
    ], true);
  }
  if (!strict && allowChangePair && Array.isArray(value) && value.length === 2 && value.every(object)) {
    return { [bareChangePair]: true, reply: '', changes: value };
  }
  if (!object(value)) throw new ResponseValidationError('Coauthor returned an invalid response', [
    { field: 'response', problem: 'Response is not a JSON object.', expected: 'Return the requested fields in one JSON object.' },
  ]);
  const keys = Object.keys(value);
  const nested = value[keys[0]];
  if (!strict && keys.length === 1 && wrappers.includes(keys[0]) && object(nested)) return nested;
  return value;
}

export const formattingRepairSystem = 'You repair structured-output formatting only. Return the same JSON object with valid syntax. Keep all original fields and literal values in their original order. Do not add facts, change decisions, rewrite prose, invent IDs or change any values. Return just the JSON object.';

// Keep bindings intact by comparing keys, values and collection boundaries in order.
// Only punctuation, framing and missing final closing delimiters may change.
export function formattingTokens(text: string, limit = 16_000): string[] | undefined {
  if (text.length > limit) return;
  const parser = new ResponseParser(unwrap(text));
  if (!parser.text.startsWith('{')) return;
  const tokens: string[] = [];
  try {
    for (;;) {
      parser.space();
      const char = parser.text[parser.offset];
      if (!char) break;
      if (char === '"' || char === "'") {
        tokens.push(JSON.stringify(parser.string()));
      } else if ('{}[],:'.includes(char)) {
        if (char !== ',' && char !== ':') tokens.push(char);
        parser.offset++;
      } else {
        const token = parser.text.slice(parser.offset).match(/^(?:[A-Za-z_][A-Za-z_0-9]*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/u)?.[0];
        if (!token) return;
        parser.offset += token.length;
        parser.space();
        tokens.push(parser.text[parser.offset] === ':' ? JSON.stringify(token) : token);
      }
    }
  } catch { return; }
  return tokens;
}

export function preservesFormatting(original: string[], repaired: string, limit?: number) {
  const tokens = formattingTokens(repaired, limit);
  return tokens && original.every((token, index) => token === tokens[index]) &&
    tokens.slice(original.length).every(token => token === '}' || token === ']');
}

export function completeClosingDelimiters(text: string, tokens: string[]) {
  const closers: string[] = [];
  for (const token of tokens) {
    if (token === '{' || token === '[') closers.push(token === '{' ? '}' : ']');
    if ((token === '}' || token === ']') && token !== closers.pop()) return;
  }
  if (closers.length) return unwrap(text) + closers.reverse().join('');
}
