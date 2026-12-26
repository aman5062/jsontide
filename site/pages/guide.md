---
title: Getting started: parse streaming JSON in TypeScript | jsontide
description: Install jsontide, stream partial JSON into your app, handle list items as they finish, show a typing effect, and deal with cut-off replies.
h1: Getting started
lead: Install the package, stream your first reply, and learn the few functions you will use most.
nav: Getting started
group: Start here
order: 2
---
## Install

```bash
npm install jsontide-parser
```

It works in Node.js 18 or later, browsers, Bun, Deno and edge functions, with both `import` and `require`.

## Stream one object

```ts
import OpenAI from 'openai';
import { streamJson } from 'jsontide-parser';
import { z } from 'zod';

const Recipe = z.object({ title: z.string(), minutes: z.number(), steps: z.array(z.string()) });

const response = await new OpenAI().chat.completions.create({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: 'Give me a dal recipe as JSON with title, minutes and steps.' }],
  stream: true,
});

const stream = streamJson(response, { schema: Recipe });

for await (const partial of stream) {
  console.log(partial.title, partial.steps?.length ?? 0);
}

const recipe = await stream.final();
```

Every field of `partial` is optional, because it may not have arrived yet. `recipe` has the full type from your schema.

You do not have to loop. If you only want the finished value, call `await streamJson(response, { schema }).final()`.

## Handle list items as they finish

Use `streamItems` when each item can be used alone, such as saving products or showing search results:

```ts
import { streamItems } from 'jsontide-parser';

for await (const product of streamItems(response, 'products.*', { schema: Product })) {
  await save(product); // runs for the first product while the rest are still being written
}
```

In a path, `*` stands for any one key or position. `products.*` means every item in `products`, and `*` alone means every item of an outer list.

## Show a typing effect

`JsonParser` gives you full control. `onText` calls you with each new piece of a string:

```ts
import { JsonParser } from 'jsontide-parser';

const parser = new JsonParser();
parser.onText('answer', (piece) => process.stdout.write(piece));
parser.on('sources.*', (source) => console.log(source)); // each finished source

for await (const chunk of chunks) parser.push(chunk);
parser.end();
```

## Know what is finished

A string that is still arriving looks the same as a finished one. Use `isComplete` to tell them apart:

```ts
parser.isComplete('answer');    // the answer has been read to its closing quote
parser.isComplete('sources.0'); // the first source is finished
parser.done;                    // all of the JSON is finished
```

## Handle problems

Problems throw a `JsonTideError` with a `code`, and with the `value` read so far:

```ts
import { JsonTideError } from 'jsontide-parser';

try {
  return await stream.final();
} catch (error) {
  if (error instanceof JsonTideError && error.code === 'truncated') {
    return error.value; // the part that did arrive
  }
  throw error;
}
```

A reply is usually cut off because it reached the output token limit. Raise the limit or ask for less.

## Parse text you already have

```ts
import { parseJson } from 'jsontide-parser';

parseJson('Here you go: {"a": [1, 2,'); // { a: [1, 2] }
```

`parseJson` returns as much as it can, without an error for cut-off text. Use `new JsonParser()` with `end()` if you need to know whether the text was complete.
