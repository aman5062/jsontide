---
title: How to stream JSON from OpenAI in TypeScript | jsontide
description: Parse streaming JSON from the OpenAI Chat Completions and Responses APIs as it arrives, including tool call arguments, with types and schema checks.
h1: Stream JSON from OpenAI
lead: Pass the stream from the OpenAI SDK straight to jsontide and use partial results as they arrive.
nav: OpenAI
group: Use with
order: 4
---
OpenAI sends a streamed reply as many small pieces of text. `JSON.parse` fails on all of them until the last one arrives. jsontide reads the pieces as they come and gives you a typed object at every step.

```bash
npm install jsontide-parser openai zod
```

## Chat Completions

```ts
import OpenAI from 'openai';
import { streamJson } from 'jsontide-parser';
import { z } from 'zod';

const openai = new OpenAI();
const Trip = z.object({ city: z.string(), days: z.array(z.object({ plan: z.string() })) });

const response = await openai.chat.completions.create({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: 'Plan two days in Jaipur. Reply in JSON with city and days, each with a plan.' }],
  response_format: { type: 'json_object' },
  stream: true,
});

const stream = streamJson(response, { schema: Trip });
for await (const partial of stream) console.log(partial.city, partial.days?.length);
const trip = await stream.final();
```

## Responses API

Only the request changes:

```ts
const response = await openai.responses.create({
  model: 'gpt-4o-mini',
  input: 'Plan two days in Jaipur. Reply in JSON with city and days, each with a plan.',
  text: { format: { type: 'json_object' } },
  stream: true,
});

const trip = await streamJson(response, { schema: Trip }).final();
```

## Tool call arguments

Function arguments are JSON too, and they also arrive in pieces. Add `from: 'tool'`:

```ts
const stream = streamJson(response, { from: 'tool' });
```

If the model calls several tools, `toolIndex: 1` reads the second one. It works with both APIs.

## Structured Outputs and jsontide

OpenAI's Structured Outputs feature makes the finished JSON follow your schema. It does not change how the text arrives, so you still need something to read it part way. The two work well together: OpenAI controls the shape, and jsontide shows it early.

## If you need token usage

`streamJson` stops reading as soon as the JSON is complete, so it does not see the `usage` data OpenAI sends at the end. To get both, read the stream yourself and push the text into a parser:

```ts
import { JsonParser } from 'jsontide-parser';

const parser = new JsonParser();
for await (const chunk of response) {
  parser.push(chunk.choices[0]?.delta.content ?? '');
  if (chunk.usage) console.log(chunk.usage.total_tokens);
}
```

Ask for usage with `stream_options: { include_usage: true }` in the request.
