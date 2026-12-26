# jsontide

[![CI](https://github.com/aman5062/jsontide/actions/workflows/ci.yml/badge.svg)](https://github.com/aman5062/jsontide/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Documentation](https://aman5062.github.io/jsontide/) · [Playground](https://aman5062.github.io/jsontide/playground/) · [API](https://aman5062.github.io/jsontide/api/)

**Use JSON from an AI model while it is still arriving.** jsontide turns a stream of text into typed, partial results you can show right away.

- **Reads each character once.** Other parsers start again with every chunk, which gets slow for long replies
- **Never shows a half-finished number.** You see `100`, not `1`, then `10`, then `100`
- **Handles messy output:** code fences, text around the JSON, `<think>` blocks, trailing commas, single quotes, comments and more
- **Works with your tools:** OpenAI, Anthropic and Vercel AI SDK streams, and Zod, Valibot or ArkType schemas
- **Good for React:** parts that did not change keep the same reference
- **Zero dependencies**, about 5 KB gzipped, for Node.js 18+, browsers, Bun, Deno and edge functions

## Install

```bash
npm install jsontide-parser
```

## Quick start

```ts
import OpenAI from 'openai';
import { streamJson } from 'jsontide-parser';
import { z } from 'zod';

const Recipe = z.object({ title: z.string(), steps: z.array(z.string()), minutes: z.number() });

const response = await new OpenAI().chat.completions.create({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: 'Give me a dal recipe as JSON with title, steps and minutes.' }],
  stream: true,
});

const stream = streamJson(response, { schema: Recipe });

for await (const partial of stream) {
  console.log(partial); // { title: 'Dal Ta' }, then { title: 'Dal Tadka', steps: ['Wash'] }, ...
}

const recipe = await stream.final(); // complete, checked and typed
```

The source can be an OpenAI (Chat or Responses), Anthropic or AI SDK stream, a `fetch` body, or any async iterable of text. To read a tool call's arguments instead of the reply's text, pass `{ from: 'tool' }`.

Reading stops as soon as the JSON is complete, so any text or usage data after it is not read.

## Work on list items as they finish

```ts
import { streamItems } from 'jsontide-parser';

for await (const product of streamItems(response, 'products.*', { schema: Product })) {
  await save(product); // runs for the first product while the rest are still being written
}
```

## Use the parser directly

```ts
import { JsonParser } from 'jsontide-parser';

const parser = new JsonParser();
parser.onText('answer', (piece) => process.stdout.write(piece)); // typing effect
parser.on('sources.*', (source) => console.log(source));         // finished values

parser.push('{"answer":"Hel').push('lo","sources":[{"id":1}');

parser.snapshot();               // { answer: 'Hello', sources: [{ id: 1 }] }, safe to keep
parser.isComplete('answer');     // true
parser.isComplete('sources');    // false
parser.end();                    // false: the JSON was cut off
```

For text you already have, use `parseJson(text)`. It returns as much as it can from a cut-off reply.

## Options

| Option | Default | Meaning |
|---|---|---|
| `strict` | `false` | Accept only standard JSON |
| `root` | `'container'` | Look for the first object or list. Also `'object'`, `'array'`, or `'any'` to accept a lone value |
| `maxDepth` | `256` | Deepest nesting allowed |
| `maxLength` | none | Most characters accepted |

Problems throw a `JsonTideError` with a `code` (`truncated`, `no_json`, `invalid`, `limit` or `schema`) and the `value` read so far.

## Speed

Time to stream a whole reply in 16-character chunks, reading the partial value after each one:

| Reply size | jsontide | partial-json 0.1.7 | best-effort-json-parser 1.5.1 |
|---|---:|---:|---:|
| 1 KB | 0.27 ms | 1.65 ms | 3.13 ms |
| 10 KB | 0.95 ms | 93 ms | 228 ms |
| 52 KB | 4 ms | 2,310 ms | 7,280 ms |

Measured on Node.js 24 with a Ryzen 5 5600H. For short replies any parser is fast enough; the gap matters for long ones. Run it yourself with `npm run build && npm run bench`.

## Good to know

- A string that was cut off is kept. A cut-off number, `true`, `false` or `null` is left out, because its value is unknown.
- Partial values are not checked against the schema. Only the finished value is.
- It does not guess at unescaped quotes inside strings, such as `"say "hi""`. Partway through a stream there is no reliable way to tell where the string ends.
- Text before the JSON can contain brackets. If the parser starts at the wrong one, for example at a `[1]` citation, set `root: 'object'`.

## How it is tested

Random JSON is split at random points and compared with `JSON.parse`, in thousands of cases on every run. In strict mode it must accept and reject exactly what `JSON.parse` does.

## License

[MIT](LICENSE)
