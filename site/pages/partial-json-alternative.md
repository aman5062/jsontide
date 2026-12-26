---
title: jsontide vs partial-json, best-effort-json-parser, jsonrepair
description: An honest comparison of JavaScript parsers for partial and broken JSON: speed on long streams, unfinished numbers, messy text and when to use each.
h1: jsontide compared with other partial JSON parsers
lead: What each library is good at, with measurements you can repeat.
nav: Compare parsers
group: Learn
order: 9
---
## Quick answer

- **Streaming long replies, or showing numbers live:** jsontide.
- **Short, clean pieces of JSON:** [partial-json](https://www.npmjs.com/package/partial-json) is simple and very widely used.
- **Repairing whole documents, not streams of partial results:** [jsonrepair](https://www.npmjs.com/package/jsonrepair) is made for that.
- **Valid, complete JSON:** `JSON.parse`. Nothing is faster or safer.

## Behaviour

Checked with partial-json 0.1.7 and best-effort-json-parser 1.5.1, using their default settings:

| Text so far | jsontide | partial-json | best-effort-json-parser |
|---|---|---|---|
| `{"price": 1` | `{}` | `{"price":1}` | `{"price":1}` |
| `{"ok": tru` | `{}` | `{"ok":true}` | `{"ok":true}` |
| JSON after "Sure! Here it is:" in a code fence | reads it | throws an error | reads it |

The first row matters if you show prices, scores or amounts. The model may be about to write `1999`. partial-json has settings to leave out unfinished values, so check its documentation if you use it.

## Speed

Total time to stream one reply in 16-character chunks, reading the partial result after each chunk:

| Reply size | jsontide | partial-json | best-effort-json-parser |
|---|---:|---:|---:|
| 1 KB | 0.38 ms | 2.30 ms | 2.91 ms |
| 10 KB | 1.68 ms | 94 ms | 231 ms |
| 52 KB | 5.78 ms | 2,349 ms | 7,247 ms |

*Median of 3 runs on Node.js 24 with a Ryzen 5 5600H, December 2026.*

The difference comes from the design. The other two take the whole text so far and parse it from the start each time, so twice the text means about four times the work. jsontide keeps its place and reads each character once.

For a 1 KB reply, all three are fast enough that you will not notice. Run the test yourself:

```bash
git clone https://github.com/aman5062/jsontide
cd jsontide && npm install && npm run build && npm run bench
```

## Moving from partial-json

Before:

```js
import { parse } from 'partial-json';

let text = '';
for await (const chunk of chunks) {
  text += chunk;
  render(parse(text));
}
```

After:

```js
import { JsonParser } from 'jsontide-parser';

const parser = new JsonParser();
for await (const chunk of chunks) {
  parser.push(chunk);
  render(parser.snapshot());
}
```

Two differences to know about: `snapshot()` is `undefined` until the JSON starts, and unfinished numbers are missing until they are complete.
