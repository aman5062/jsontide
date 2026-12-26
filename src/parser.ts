import { JsonTideError } from './errors.js';

export type Path = ReadonlyArray<string | number>;

export interface ParserOptions {
  /** Reject anything that is not standard JSON. Default: `false`. */
  strict?: boolean;
  /**
   * What the outermost value may be. `container` (default) finds the first object or array,
   * skipping text around it. `any` also accepts a lone string, number, boolean or null.
   */
  root?: 'container' | 'object' | 'array' | 'any';
  /** Deepest nesting allowed. Default: 256. */
  maxDepth?: number;
  /** Most characters accepted. Default: no limit. */
  maxLength?: number;
}

type Container = Record<string, unknown> | unknown[];

interface Frame {
  node: Container;
  isArray: boolean;
  /** Key, or index, of the value being read. */
  key: string | number;
  /** `node` was handed out by `snapshot()`, so it must be copied before the next change. */
  shared: boolean;
}

interface Listener {
  pattern: ReadonlyArray<string>;
  onValue?: (value: any, path: Path) => void;
  onText?: (delta: string, path: Path) => void;
}

const enum S {
  Prose,
  RootCheck,
  RootKey,
  Value,
  FirstValueOrEnd,
  KeyOrEnd,
  Colon,
  CommaOrEnd,
  String,
  Escape,
  Unicode,
  Bare,
  Comment,
  Done,
}

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const LOOSE_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const LITERALS = new Map<string, unknown>([['true', true], ['false', false], ['null', null]]);
const LOOSE_LITERALS = new Map<string, unknown>([
  ['True', true], ['False', false], ['None', null], ['undefined', null], ['NaN', null], ['Infinity', null], ['-Infinity', null],
]);
const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const CLOSERS: Record<string, string> = { '"': '"', "'": "'", '\u201c': '\u201d', '\u2018': '\u2019' };
const STRING_BREAK: Record<string, RegExp> = {
  '"': /["\\\u0000-\u001f]/g,
  "'": /['\\\u0000-\u001f]/g,
  '\u201d': /["\u201d\\\u0000-\u001f]/g,
  '\u2019': /['\u2019\\\u0000-\u001f]/g,
};

const isSpace = (c: string) => c === ' ' || c === '\n' || c === '\r' || c === '\t';

function put(node: Container, key: string | number, value: unknown): void {
  // Plain assignment would change the prototype instead of adding a key.
  if (key === '__proto__') Object.defineProperty(node, key, { value, enumerable: true, configurable: true, writable: true });
  else (node as Record<string | number, unknown>)[key] = value;
}

/**
 * An incremental JSON parser. Each character is looked at once, however many chunks it arrives in.
 */
export class JsonParser<T = unknown> {
  private readonly strict: boolean;
  private readonly rootKind: NonNullable<ParserOptions['root']>;
  private readonly maxDepth: number;
  private readonly maxLength: number;

  private state: S;
  private afterComment: S = S.Value;
  private commentKind: '' | '/' | '*' | 'line' | 'block' | 'block*' = '';
  private readonly frames: Frame[] = [];
  private root: unknown;
  private hasRoot = false;
  private listeners: Listener[] = [];

  private text = '';
  private textIsKey = false;
  private closer = '"';
  private textSent = 0;
  private hex = '';
  private bare = '';
  private pendingOpener = '';
  private pendingKey = '';
  private sawProse = false;
  private tail = '';
  private thinking = false;
  private length = 0;
  private wasRepaired = false;
  private ended = false;

  constructor(options: ParserOptions = {}) {
    this.strict = options.strict ?? false;
    this.rootKind = options.root ?? 'container';
    this.maxDepth = options.maxDepth ?? 256;
    this.maxLength = options.maxLength ?? Infinity;
    this.state = this.strict ? S.Value : S.Prose;
  }

  /** The value so far. It keeps changing as chunks arrive; use `snapshot()` for a stable copy. */
  get value(): T | undefined {
    this.showPartialText();
    return this.root as T | undefined;
  }

  /** The outermost value has been read to its end. */
  get done(): boolean {
    return this.state === S.Done;
  }

  /** Something other than standard JSON was accepted, such as a trailing comma or a code fence. */
  get repaired(): boolean {
    return this.wasRepaired;
  }

  /**
   * The value so far, safe to keep. Later chunks never change it. Parts that did not change
   * keep the same reference between snapshots, so `===` checks and React memoisation work.
   */
  snapshot(): T | undefined {
    this.showPartialText();
    for (const frame of this.frames) frame.shared = true;
    return this.root as T | undefined;
  }

  /** Calls back with each finished value at a path such as `items.*` or `user.name`. `*` matches any one key. */
  on(pattern: string, callback: (value: any, path: Path) => void): () => void {
    return this.listen({ pattern: splitPattern(pattern), onValue: callback });
  }

  /** Calls back with each new piece of a string as it arrives, for typing effects. */
  onText(pattern: string, callback: (delta: string, path: Path) => void): () => void {
    return this.listen({ pattern: splitPattern(pattern), onText: callback });
  }

  /** Whether the value at `path` exists and has been read to its end. */
  isComplete(path: string | Path): boolean {
    const keys = typeof path === 'string' ? splitPattern(path) : path.map(String);
    let node: unknown = this.root;
    for (const key of keys) {
      if (typeof node !== 'object' || node === null || !Object.prototype.hasOwnProperty.call(node, key)) return false;
      node = (node as Record<string, unknown>)[key];
    }
    if (!this.hasRoot) return false;
    if (this.done) return true;
    const open = this.openPath();
    return !(keys.length <= open.length && keys.every((key, i) => key === String(open[i])));
  }

  /** Adds the next piece of text. */
  push(chunk: string): this {
    if (this.ended) throw new JsonTideError('invalid', 'push() was called after end()');
    this.length += chunk.length;
    if (this.length > this.maxLength) throw new JsonTideError('limit', `The text is longer than ${this.maxLength} characters`, this.root);

    let i = 0;
    while (i < chunk.length && this.state !== S.Done) i = this.step(chunk, i);
    if (this.strict && this.state === S.Done && chunk.slice(i).trim()) this.fail('text after the JSON');
    this.sendText();
    return this;
  }

  /**
   * Says that no more text is coming. Returns whether the JSON was complete. A string that was cut
   * off is kept; a cut-off number, `true`, `false` or `null` is left out because its value is unknown.
   */
  end(): boolean {
    if (this.ended) return this.done;
    this.ended = true;
    if (this.state === S.Bare && this.frames.length === 0) this.finishBare();
    this.showPartialText();
    return this.done;
  }

  // --- internals -------------------------------------------------------------------------------

  private step(chunk: string, i: number): number {
    const c = chunk[i]!;
    switch (this.state) {
      case S.String:
        return this.readText(chunk, i);

      case S.Escape:
        if (c === 'u') {
          this.hex = '';
          this.state = S.Unicode;
        } else {
          const plain = ESCAPES[c];
          if (plain === undefined) this.repair(`unknown escape \\${c}`);
          // A backslash before a line break continues the string on the next line.
          this.text += plain ?? (c === '\n' ? '' : c);
          this.state = S.String;
        }
        return i + 1;

      case S.Unicode:
        if (!/[0-9a-fA-F]/.test(c)) {
          this.repair('a \\u escape without four hex digits');
          this.text += `u${this.hex}`;
          this.state = S.String;
          return i;
        }
        this.hex += c;
        if (this.hex.length === 4) {
          this.text += String.fromCharCode(parseInt(this.hex, 16));
          this.state = S.String;
        }
        return i + 1;

      case S.Bare:
        return this.readBare(chunk, i);

      case S.Prose:
        return this.readProse(chunk, i);

      case S.RootCheck:
        if (isSpace(c)) return i + 1;
        if ((this.pendingOpener === '{' ? /["'\u201c}]/ : /["'\u201c{[\]\d-]/).test(c)) {
          this.open(this.pendingOpener === '[');
        } else if (this.pendingOpener === '{' && /[\p{L}_$]/u.test(c)) {
          this.pendingKey = '';
          this.state = S.RootKey;
        } else {
          this.state = S.Prose;
        }
        return i;

      case S.RootKey: {
        // `{name:` starts an object, but `{name}` or `{a few words}` is just part of a sentence.
        const afterSpace = /\s$/.test(this.pendingKey);
        if (isSpace(c) || (!afterSpace && /[\p{L}\d_$-]/u.test(c))) {
          this.pendingKey += c;
          return i + 1;
        }
        if (c !== ':') {
          this.state = S.Prose;
          return i;
        }
        const key = this.pendingKey;
        this.open(false);
        for (let k = 0; k < key.length; ) k = this.step(key, k);
        return i;
      }

      case S.Comment:
        return this.readComment(c, i);

      default:
    }

    if (isSpace(c)) return i + 1;
    if (c === '\ufeff') {
      this.repair('a byte order mark');
      return i + 1;
    }
    if ((c === '/' || c === '#') && this.state !== S.Colon) {
      this.repair('a comment');
      this.afterComment = this.state;
      this.commentKind = c === '#' ? 'line' : '/';
      this.state = S.Comment;
      return i + 1;
    }

    switch (this.state) {
      case S.Value:
      case S.FirstValueOrEnd:
        return this.startValue(c, i);

      case S.KeyOrEnd:
        if (c === '}') return this.close(false, i);
        if (c === ']') return this.closeMismatch(i);
        if (c === ',') return this.repair('an extra comma'), i + 1;
        if (CLOSERS[c]) this.startText(c, true);
        else {
          this.repair('a key without quotes');
          this.bare = '';
          this.textIsKey = true;
          this.state = S.Bare;
          return i;
        }
        return i + 1;

      case S.Colon:
        if (c === ':') {
          this.state = S.Value;
          return i + 1;
        }
        if (c === '=') {
          this.repair('= instead of :');
          this.state = S.Value;
          // Also covers `=>`.
          return chunk[i + 1] === '>' ? i + 2 : i + 1;
        }
        this.repair('a missing colon');
        if (c === ',' || c === '}') {
          this.setValue(null);
          return i;
        }
        this.state = S.Value;
        return i;

      default: {
        // S.CommaOrEnd
        const frame = this.frames[this.frames.length - 1]!;
        if (c === ',') {
          this.state = frame.isArray ? S.Value : S.KeyOrEnd;
          this.trailing = true;
          return i + 1;
        }
        if (c === '}' || c === ']') return (c === ']') === frame.isArray ? this.close(frame.isArray, i) : this.closeMismatch(i);
        this.repair('a missing comma');
        this.state = frame.isArray ? S.Value : S.KeyOrEnd;
        return i;
      }
    }
  }

  /** A comma was just read, so a closing bracket now would be a trailing comma. */
  private trailing = false;

  private startValue(c: string, i: number): number {
    const frame = this.frames[this.frames.length - 1];
    if (c === '{' || c === '[') {
      if (!frame && this.rootKind !== 'any' && this.rootKind !== 'container' && this.rootKind !== (c === '[' ? 'array' : 'object')) {
        this.fail(`expected an ${this.rootKind}`);
      }
      this.open(c === '[');
      return i + 1;
    }
    if (CLOSERS[c]) {
      this.startText(c, false);
      return i + 1;
    }
    if (frame?.isArray) {
      if (c === ']') return this.close(true, i);
      if (c === ',') return this.repair('an extra comma'), i + 1;
      if (c === '}') return this.closeMismatch(i);
    } else if (frame && (c === ',' || c === '}')) {
      this.repair('a missing value');
      this.setValue(null);
      return i;
    }
    if (c === ']' || c === '}' || c === ',' || c === ':') this.fail(`unexpected ${c}`);
    this.bare = '';
    this.textIsKey = false;
    this.state = S.Bare;
    return i;
  }

  private open(isArray: boolean): void {
    if (this.frames.length >= this.maxDepth) throw new JsonTideError('limit', `The JSON is nested deeper than ${this.maxDepth} levels`, this.root);
    const node: Container = isArray ? [] : {};
    const parent = this.frames[this.frames.length - 1];
    if (parent) this.write(node);
    else {
      this.root = node;
      this.hasRoot = true;
    }
    this.frames.push({ node, isArray, key: isArray ? 0 : '', shared: false });
    this.trailing = false;
    this.state = isArray ? S.FirstValueOrEnd : S.KeyOrEnd;
  }

  private close(isArray: boolean, i: number): number {
    if (this.trailing) this.repair('a trailing comma');
    this.trailing = false;
    const frame = this.frames.pop()!;
    if (frame.isArray !== isArray) this.fail('mismatched brackets');
    this.finished(frame.node);
    return i + 1;
  }

  /** `]` closing an object, or `}` closing an array: close the inner value if the outer one fits. */
  private closeMismatch(i: number): number {
    this.repair('mismatched brackets');
    const frame = this.frames[this.frames.length - 1]!;
    const parent = this.frames[this.frames.length - 2];
    this.trailing = false;
    if (parent && parent.isArray !== frame.isArray) {
      this.close(frame.isArray, i);
      return i;
    }
    return this.close(frame.isArray, i);
  }

  /** Stores a finished scalar. */
  private setValue(value: unknown): void {
    if (this.frames.length === 0) {
      if (this.rootKind === 'object' || this.rootKind === 'array') this.fail(`expected an ${this.rootKind}`);
      this.root = value;
      this.hasRoot = true;
    } else this.write(value);
    this.finished(value);
  }

  private finished(value: unknown): void {
    this.trailing = false;
    if (this.listeners.length > 0) {
      const path = this.frames.map((f) => f.key);
      for (const l of this.listeners) if (l.onValue && matches(l.pattern, path)) l.onValue(value, path);
    }
    const frame = this.frames[this.frames.length - 1];
    if (!frame) {
      this.state = S.Done;
      return;
    }
    if (frame.isArray) (frame.key as number)++;
    this.state = S.CommaOrEnd;
  }

  /** Writes into the innermost container, first copying any container a snapshot still points at. */
  private write(value: unknown): void {
    const frames = this.frames;
    const last = frames.length - 1;
    if (frames[last]!.shared) {
      for (let d = 0; d <= last; d++) {
        const frame = frames[d]!;
        if (!frame.shared) continue;
        frame.node = frame.isArray ? (frame.node as unknown[]).slice() : { ...(frame.node as object) };
        frame.shared = false;
        if (d === 0) this.root = frame.node;
        else put(frames[d - 1]!.node, frames[d - 1]!.key, frame.node);
      }
    }
    put(frames[last]!.node, frames[last]!.key, value);
  }

  private startText(quote: string, isKey: boolean): void {
    if (quote !== '"') this.repair(`${quote} quotes`);
    this.closer = CLOSERS[quote]!;
    this.text = '';
    this.textSent = 0;
    this.textIsKey = isKey;
    this.trailing = false;
    this.state = S.String;
  }

  private readText(chunk: string, i: number): number {
    const breaker = STRING_BREAK[this.closer]!;
    breaker.lastIndex = i;
    const found = breaker.exec(chunk);
    if (!found) {
      this.text += chunk.slice(i);
      return chunk.length;
    }
    if (found.index > i) this.text += chunk.slice(i, found.index);
    const c = found[0];
    if (c === '\\') this.state = S.Escape;
    else if (c < ' ') {
      this.repair('a raw control character in a string');
      this.text += c;
    } else this.finishText();
    return found.index + 1;
  }

  private finishText(): void {
    if (this.textIsKey) {
      this.frames[this.frames.length - 1]!.key = this.text;
      this.state = S.Colon;
      return;
    }
    this.sendText();
    this.setValue(this.text);
  }

  private readBare(chunk: string, i: number): number {
    for (; i < chunk.length; i++) {
      const c = chunk[i]!;
      const ends = this.textIsKey ? c === ':' || c === '=' || c === '}' || c === ',' : c === ',' || c === '}' || c === ']' || c === '\n' || c === '\r';
      if (ends || (this.bare && (isSpace(c) || c === '/' || c === '"') && (this.textIsKey || isKnown(this.bare)))) {
        this.finishBare();
        return i;
      }
      if (this.strict && !/[-+.\w]/.test(c)) this.fail(`unexpected ${c}`);
      this.bare += c;
    }
    return i;
  }

  private finishBare(): void {
    const token = this.bare.trim();
    this.bare = '';
    if (this.textIsKey) {
      this.frames[this.frames.length - 1]!.key = token;
      this.trailing = false;
      this.state = S.Colon;
      return;
    }
    if (LITERALS.has(token)) return this.setValue(LITERALS.get(token));
    if (NUMBER.test(token)) return this.setValue(Number(token));
    if (LOOSE_LITERALS.has(token)) {
      this.repair(`${token} instead of a JSON value`);
      return this.setValue(LOOSE_LITERALS.get(token));
    }
    if (LOOSE_NUMBER.test(token)) {
      this.repair(`the number ${token}`);
      return this.setValue(Number(token));
    }
    this.repair('text without quotes');
    this.setValue(token);
  }

  /** Looks for the start of the JSON, skipping other text and `<think>` blocks. */
  private readProse(chunk: string, i: number): number {
    const c = chunk[i]!;
    this.tail = (this.tail + c).slice(-8);
    if (this.thinking) {
      if (this.tail.endsWith('</think>')) {
        this.thinking = false;
        this.sawProse = false;
      }
      return i + 1;
    }
    if (this.tail.endsWith('<think>')) {
      this.thinking = true;
      this.wasRepaired = true;
      return i + 1;
    }
    if (isSpace(c) || c === '\ufeff') return i + 1;

    const wanted = (c === '{' && this.rootKind !== 'array') || (c === '[' && this.rootKind !== 'object');
    if (wanted) {
      if (this.sawProse) {
        // In a sentence, `[` and `{` are often just punctuation, so look at what follows.
        this.pendingOpener = c;
        this.state = S.RootCheck;
      } else this.open(c === '[');
      return i + 1;
    }
    if (this.rootKind === 'any' && !this.sawProse && c !== '`' && c !== '<') return this.startValue(c, i);

    this.wasRepaired = true;
    this.sawProse = true;
    // A code fence restarts the search: what follows ```json is the JSON itself.
    if (this.tail.endsWith('```')) this.fence = true;
    else if (this.fence && !/\w/.test(c)) this.fence = false;
    if (this.fence) this.sawProse = false;
    return i + 1;
  }

  private fence = false;

  private readComment(c: string, i: number): number {
    if (this.commentKind === '/') {
      if (c === '/') this.commentKind = 'line';
      else if (c === '*') this.commentKind = 'block';
      else this.fail('unexpected /');
    } else if (this.commentKind === 'line') {
      if (c === '\n') this.state = this.afterComment;
    } else if (this.commentKind === 'block*' && c === '/') this.state = this.afterComment;
    else this.commentKind = c === '*' ? 'block*' : 'block';
    return i + 1;
  }

  private get readingText(): boolean {
    return !this.textIsKey && (this.state === S.String || this.state === S.Escape || this.state === S.Unicode);
  }

  private showPartialText(): void {
    if (!this.readingText) return;
    if (this.frames.length === 0) {
      this.root = this.text;
      this.hasRoot = true;
      return;
    }
    const frame = this.frames[this.frames.length - 1]!;
    if ((frame.node as Record<string | number, unknown>)[frame.key] !== this.text) this.write(this.text);
  }

  private sendText(): void {
    if (this.listeners.length === 0 || !this.readingText || this.textSent === this.text.length) return;
    const delta = this.text.slice(this.textSent);
    this.textSent = this.text.length;
    const path = this.frames.map((f) => f.key);
    for (const l of this.listeners) if (l.onText && matches(l.pattern, path)) l.onText(delta, path);
  }

  private openPath(): Array<string | number> {
    const path = this.frames.map((f) => f.key);
    // Between values, the innermost key is finished (objects) or not started (arrays).
    const between = this.state === S.CommaOrEnd || this.state === S.KeyOrEnd || (this.state === S.Comment && this.afterComment !== S.Value);
    if (between || (this.textIsKey && !this.readingText && (this.state === S.String || this.state === S.Bare))) path.pop();
    return path;
  }

  private listen(listener: Listener): () => void {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private repair(what: string): void {
    if (this.strict) this.fail(what);
    this.wasRepaired = true;
  }

  private fail(what: string): never {
    throw new JsonTideError('invalid', `Invalid JSON: ${what}`, this.root);
  }
}

function isKnown(token: string): boolean {
  return LITERALS.has(token) || LOOSE_LITERALS.has(token) || LOOSE_NUMBER.test(token);
}

function splitPattern(pattern: string): string[] {
  return pattern === '' ? [] : pattern.split('.');
}

function matches(pattern: ReadonlyArray<string>, path: Path): boolean {
  return pattern.length === path.length && pattern.every((part, i) => part === '*' || part === String(path[i]));
}
