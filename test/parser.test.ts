import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { JsonParser, JsonTideError, parseJson } from '../src/index.js';

/** Splits text into pieces at arbitrary points. */
function split(text: string, cuts: number[]): string[] {
  const points = [...new Set(cuts.map((c) => c % (text.length + 1)))].sort((a, b) => a - b);
  return [0, ...points].map((start, i) => text.slice(start, points[i] ?? text.length));
}
const cutsArb = fc.array(fc.nat(), { maxLength: 30 });
const jsonArb = fc.jsonValue({ maxDepth: 6 });
const containerArb = fc.oneof(fc.array(jsonArb), fc.dictionary(fc.string(), jsonArb));

describe('standard JSON', () => {
  it.each([true, false])('matches JSON.parse however it is split (strict: %s)', (strict) => {
    fc.assert(
      fc.property(jsonArb, cutsArb, fc.constantFrom(undefined, 2, '\t'), (data, cuts, indent) => {
        const text = JSON.stringify(data, null, indent);
        const parser = new JsonParser({ strict, root: 'any' });
        for (const piece of split(text, cuts)) parser.push(piece);
        expect(parser.end()).toBe(true);
        expect(parser.value).toEqual(JSON.parse(text));
        expect(JSON.stringify(parser.value)).toBe(JSON.stringify(JSON.parse(text)));
        expect(parser.repaired).toBe(false);
      }),
      { numRuns: 1500 },
    );
  });

  it('strict mode accepts and rejects the same text as JSON.parse', () => {
    const chars = fc.string({ unit: fc.constantFrom('{', '}', '[', ']', ',', ':', '"', 'a', '1', '0', '-', '.', 'e', ' ', '\\', 'true', 'null', '/', "'"), maxLength: 12 });
    fc.assert(
      fc.property(chars, (text) => {
        let expected: unknown;
        let valid = true;
        try {
          expected = JSON.parse(text);
        } catch {
          valid = false;
        }
        let actual: unknown;
        let accepted = false;
        try {
          const parser = new JsonParser({ strict: true, root: 'any' }).push(text);
          accepted = parser.end();
          actual = parser.value;
        } catch (error) {
          expect(error).toBeInstanceOf(JsonTideError);
        }
        expect(accepted).toBe(valid);
        if (valid) expect(actual).toEqual(expected);
      }),
      { numRuns: 20000 },
    );
  });

  it.each(['01', '-01', '1.', '.5', '+1', '1e', '0x1', '-', '[01]', '{"a":1.}', 'nul', 'True', '1 2', '{} {}'])('strict mode rejects %s', (text) => {
    expect(() => JSON.parse(text)).toThrow();
    let accepted = false;
    try {
      accepted = new JsonParser({ strict: true, root: 'any' }).push(text).end();
    } catch {}
    expect(accepted).toBe(false);
  });

  it('keeps __proto__ as plain data', () => {
    const value = parseJson<any>('{"__proto__":{"admin":true},"a":{"__proto__":1}}');
    expect(Object.keys(value)).toEqual(['__proto__', 'a']);
    expect(value.admin).toBeUndefined();
    expect(({} as any).admin).toBeUndefined();
  });
});

describe('random text', () => {
  it('never crashes or hangs, and gives the same answer however it is split', () => {
    const run = (pieces: string[]) => {
      const parser = new JsonParser();
      try {
        for (const piece of pieces) parser.push(piece);
        return { done: parser.end(), value: parser.value };
      } catch (error) {
        expect(error).toBeInstanceOf(JsonTideError);
        return 'error';
      }
    };
    const messy = fc.string({ unit: fc.constantFrom('{', '}', '[', ']', ',', ':', '"', "'", 'a', '1', '-', ' ', '\\', '\n', '/', '*', '#', 'u', '`', '=', '<think>', '</think>', 'None', '\u201c', '\u201d'), maxLength: 30 });
    fc.assert(
      fc.property(messy, cutsArb, (text, cuts) => {
        expect(run(split(text, cuts))).toEqual(run([text]));
      }),
      { numRuns: 20000 },
    );
  });
});

describe('partial values', () => {
  it('shows text as it arrives but never a half-finished number or literal', () => {
    const parser = new JsonParser();
    expect(parser.push('{"name":"Ad').value).toEqual({ name: 'Ad' });
    expect(parser.push('a","price":1').value).toEqual({ name: 'Ada' });
    expect(parser.push('00').value).toEqual({ name: 'Ada' });
    expect(parser.push(',"ok":tr').value).toEqual({ name: 'Ada', price: 100 });
    expect(parser.push('ue}').value).toEqual({ name: 'Ada', price: 100, ok: true });
    expect(parser.done).toBe(true);
  });

  it('never shows a half-finished key', () => {
    expect(new JsonParser().push('{"a":1,"nam').value).toEqual({ a: 1 });
    expect(new JsonParser().push('{"a":1,"name"').value).toEqual({ a: 1 });
  });

  it('reports a cut-off reply', () => {
    const parser = new JsonParser().push('{"a":[1,2,3');
    expect(parser.end()).toBe(false);
    expect(parser.value).toEqual({ a: [1, 2] });
  });

  it('knows which parts are complete', () => {
    const parser = new JsonParser().push('{"a":{"b":1},"list":[1,2],"text":"hel');
    expect(['a', 'a.b', 'list', 'list.1'].map((p) => parser.isComplete(p))).toEqual([true, true, true, true]);
    expect(['', 'text', 'missing', 'a.b.c'].map((p) => parser.isComplete(p))).toEqual([false, false, false, false]);
    parser.push('lo","next":[{"x":1');
    expect(['text', 'next', 'next.0', 'next.0.x'].map((p) => parser.isComplete(p))).toEqual([true, false, false, false]);
    parser.push('}');
    expect(['next.0', 'next'].map((p) => parser.isComplete(p))).toEqual([true, false]);
    parser.push(']}');
    expect(parser.isComplete('')).toBe(true);
  });
});

describe('snapshot', () => {
  it('is never changed by later chunks', () => {
    fc.assert(
      fc.property(containerArb, cutsArb, (data, cuts) => {
        const parser = new JsonParser();
        const taken: Array<[unknown, string]> = [];
        for (const piece of split(JSON.stringify(data), cuts)) {
          const snap = parser.push(piece).snapshot();
          if (snap !== undefined) taken.push([snap, JSON.stringify(snap)]);
        }
        for (const [snap, before] of taken) expect(JSON.stringify(snap)).toBe(before);
        expect(parser.value).toEqual(JSON.parse(JSON.stringify(data)));
      }),
      { numRuns: 1500 },
    );
  });

  it('keeps the same reference for parts that did not change', () => {
    const parser = new JsonParser<any>();
    const first = parser.push('{"items":[{"id":1},{"id":2},{"id":').snapshot()!;
    const second = parser.push('3}]').snapshot()!;
    expect(second).not.toBe(first);
    expect(second.items[0]).toBe(first.items[0]);
    expect(second.items[2]).toEqual({ id: 3 });
    expect(parser.push(' ').snapshot()).toBe(second);
  });
});

describe('messy model output', () => {
  it.each<[string, string, unknown]>([
    ['code fence', '```json\n{"a":1}\n```', { a: 1 }],
    ['text around it', 'Sure! Here is the JSON:\n\n{"a":1}\n\nLet me know.', { a: 1 }],
    ['text, then a fence', 'Here you go:\n```json\n[1,2]\n```\nDone', [1, 2]],
    ['brackets in the text', 'I [really] like {this}: {"a":1}', { a: 1 }],
    ['text, then keys without quotes', "Here is {the} data for {a few} people:\n{name: 'Asha', tags: [1, 2,],}", { name: 'Asha', tags: [1, 2] }],
    ['text, then a spaced key without quotes', 'Sure! { first_name : "Asha" }', { first_name: 'Asha' }],
    ['thinking block', '<think>maybe {"a":0}?</think>\n{"a":1}', { a: 1 }],
    ['trailing commas', '{"a":[1,2,],}', { a: [1, 2] }],
    ['single quotes', "{'a':'it\\'s'}", { a: "it's" }],
    ['curly quotes', '{\u201ca\u201d:\u201cb\u201d}', { a: 'b' }],
    ['keys without quotes', '{a:1, b_2 : "x"}', { a: 1, b_2: 'x' }],
    ['Python values', "{'a':True,'b':False,'c':None}", { a: true, b: false, c: null }],
    ['comments', '{"a":1, // one\n /* two */ "b":2 # three\n}', { a: 1, b: 2 }],
    ['missing commas', '{"a":1 "b":2}', { a: 1, b: 2 }],
    ['missing commas in a list', '[{"a":1}{"a":2}]', [{ a: 1 }, { a: 2 }]],
    ['line breaks in text', '{"a":"one\ntwo"}', { a: 'one\ntwo' }],
    ['missing value', '{"a":,"b":2}', { a: null, b: 2 }],
    ['NaN', '{"a":NaN}', { a: null }],
    ['loose numbers', '[+1,.5,2.]', [1, 0.5, 2]],
    ['text without quotes', '{"a": hello world, "b": 2}', { a: 'hello world', b: 2 }],
    ['wrong closing bracket', '{"a":[1,2}', { a: [1, 2] }],
    ['bad escape', '{"a":"C:\\Work"}', { a: 'C:Work' }],
    ['byte order mark', '\ufeff{"a":1}', { a: 1 }],
  ])('%s', (_name, text, expected) => {
    expect(parseJson(text)).toEqual(expected);
    const parser = new JsonParser();
    for (const c of text) parser.push(c);
    expect(parser.value).toEqual(expected);
    if (_name !== 'byte order mark') expect(parser.repaired).toBe(true);
  });

  it('can be told to look only for an object or a list', () => {
    expect(parseJson('Note [1] says: {"a":1}', { root: 'object' })).toEqual({ a: 1 });
    expect(parseJson('{"a":1} then [2]', { root: 'array' })).toEqual([2]);
  });

  it('reports when there is no JSON', () => {
    expect(() => parseJson("Sorry, I can't help with that.")).toThrowError(expect.objectContaining({ code: 'no_json' }));
  });
});

describe('listeners', () => {
  it('sends finished values with their path', () => {
    const seen: unknown[] = [];
    const parser = new JsonParser();
    parser.on('items.*', (value, path) => seen.push([path.join('.'), value]));
    const stop = parser.on('items.*.id', (value) => seen.push(value));
    parser.push('{"items":[{"id":1},{"id"');
    expect(seen).toEqual([1, ['items.0', { id: 1 }]]);
    stop();
    parser.push(':2}]}');
    expect(seen.slice(2)).toEqual([['items.1', { id: 2 }]]);
  });

  it('sends each piece of a string exactly once', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), cutsArb, (text, cuts) => {
        let received = '';
        const parser = new JsonParser();
        parser.onText('a', (delta) => (received += delta));
        for (const piece of split(JSON.stringify({ a: text, b: 'no' }), cuts)) parser.push(piece);
        expect(received).toBe(text);
      }),
    );
  });
});

describe('limits', () => {
  it('stops at the depth and length limits', () => {
    expect(() => parseJson('['.repeat(300))).toThrowError(expect.objectContaining({ code: 'limit' }));
    expect(() => parseJson('[1,2,3]', { maxLength: 3 })).toThrowError(expect.objectContaining({ code: 'limit' }));
  });
});
