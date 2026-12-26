import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { streamItems, streamJson, textFrom, type Partially } from '../src/index.js';

const Recipe = z.object({ title: z.string(), steps: z.array(z.string()), minutes: z.number() });
const json = '{"title":"Dal","steps":["Wash","Boil"],"minutes":30}';
async function* chunks<T>(items: T[]) {
  yield* items;
}
const pieces = (size = 7) => json.match(new RegExp(`.{1,${size}}`, 'g'))!;

describe('streamJson', () => {
  it('gives partial values, then the checked result', async () => {
    const stream = streamJson(chunks(pieces()), { schema: Recipe });
    const partials: Array<Partially<z.infer<typeof Recipe>>> = [];
    for await (const partial of stream) partials.push(partial);
    const result = await stream.final();
    expectTypeOf(result).toEqualTypeOf<z.infer<typeof Recipe>>();
    expect(partials.length).toBeGreaterThan(3);
    expect(partials.at(-1)).toEqual(result);
    expect(result).toEqual(JSON.parse(json));
  });

  it('final() works without reading the partial values', async () => {
    expect(await streamJson(chunks(pieces()), { schema: Recipe }).final()).toEqual(JSON.parse(json));
  });

  it('reports a cut-off reply and keeps what arrived', async () => {
    await expect(streamJson(chunks(['{"title":"Da'])).final()).rejects.toMatchObject({ code: 'truncated', value: { title: 'Da' } });
  });

  it('reports a value that does not match the schema', async () => {
    const error = await streamJson(chunks(['{"title":1}']), { schema: Recipe }).final().catch((e) => e);
    expect(error).toMatchObject({ code: 'schema', value: { title: 1 } });
    expect(error.issues.map((i: any) => i.path)).toContainEqual(['title']);
  });

  it('passes on errors from the source', async () => {
    async function* broken() {
      yield '{"a":1';
      throw new Error('connection lost');
    }
    await expect(streamJson(broken()).final()).rejects.toThrow('connection lost');
  });

  it('reads bytes, even when a character is split between chunks', async () => {
    const bytes = new TextEncoder().encode('{"a":"नमस्ते 🙏"}');
    const body = new ReadableStream({
      start(c) {
        for (const byte of bytes) c.enqueue(new Uint8Array([byte]));
        c.close();
      },
    });
    expect(await streamJson(body).final()).toEqual({ a: 'नमस्ते 🙏' });
  });
});

describe('streamItems', () => {
  it('yields each item as soon as it is finished', async () => {
    let sent = 0;
    async function* source() {
      for (const piece of ['{"items":[{"n":1}', ',{"n":2}', ',{"n":3}]}']) {
        sent++;
        yield piece;
      }
    }
    const seen: unknown[] = [];
    for await (const item of streamItems(source(), 'items.*', { schema: z.object({ n: z.number() }) })) seen.push([sent, item.n]);
    expect(seen).toEqual([[1, 1], [2, 2], [3, 3]]);
  });

  it('reports a cut-off list', async () => {
    const seen: unknown[] = [];
    await expect(async () => {
      for await (const item of streamItems(chunks(['[1,2,3']), '*')) seen.push(item);
    }).rejects.toMatchObject({ code: 'truncated' });
    expect(seen).toEqual([1, 2]);
  });
});

describe('SDK streams', () => {
  const read = async (events: unknown[], options?: Parameters<typeof textFrom>[1]) => {
    let text = '';
    for await (const piece of textFrom(chunks(events), options)) text += piece;
    return text;
  };

  it('OpenAI Chat Completions', async () => {
    const events = [
      { choices: [{ delta: { role: 'assistant', content: '{"a"' } }] },
      { choices: [{ delta: { content: ':1}' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'x', arguments: '{"b"' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 1, function: { arguments: '{"c":3}' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ':2}' } }] } }] },
      { choices: [], usage: {} },
    ];
    expect(await read(events)).toBe('{"a":1}');
    expect(await read(events, { from: 'tool' })).toBe('{"b":2}');
    expect(await read(events, { from: 'tool', toolIndex: 1 })).toBe('{"c":3}');
  });

  it('OpenAI Responses', async () => {
    const events = [
      { type: 'response.created' },
      { type: 'response.output_text.delta', delta: '{"a":1}' },
      { type: 'response.function_call_arguments.delta', item_id: 'f1', delta: '{"b":2}' },
    ];
    expect(await read(events)).toBe('{"a":1}');
    expect(await read(events, { from: 'tool' })).toBe('{"b":2}');
  });

  it('Anthropic Messages', async () => {
    const events = [
      { type: 'message_start' },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '{"a":1}' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"b":2}' } },
    ];
    expect(await read(events)).toBe('{"a":1}');
    expect(await read(events, { from: 'tool' })).toBe('{"b":2}');
  });

  it('Vercel AI SDK', async () => {
    const events = [
      { type: 'text-delta', id: '1', text: '{"a":1}' },
      { type: 'tool-input-delta', id: 't', delta: '{"b":2}' },
    ];
    expect(await read(events)).toBe('{"a":1}');
    expect(await read(events, { from: 'tool' })).toBe('{"b":2}');
  });
});
