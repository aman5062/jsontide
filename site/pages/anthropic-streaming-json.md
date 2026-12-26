---
title: How to stream JSON from Claude in TypeScript | jsontide
description: Parse JSON from the Anthropic Messages API while Claude is still writing it. Covers text replies, tool input and thinking, with typed partial results.
h1: Stream JSON from Anthropic Claude
lead: Read JSON from Claude's text or tool input while it is still being written.
nav: Anthropic
group: Use with
order: 5
---
```bash
npm install jsontide-parser @anthropic-ai/sdk zod
```

## Tool input

A tool with an input schema is a common way to get structured data from Claude. The input arrives as pieces of JSON, which jsontide reads with `from: 'tool'`:

```ts
import Anthropic from '@anthropic-ai/sdk';
import { streamJson } from 'jsontide-parser';
import { z } from 'zod';

const Trip = z.object({ city: z.string(), days: z.array(z.string()) });

const response = await new Anthropic().messages.create({
  model: 'claude-sonnet-5-6',
  max_tokens: 2000,
  messages: [{ role: 'user', content: 'Plan two days in Jaipur.' }],
  tools: [{
    name: 'save_trip',
    description: 'Save the finished plan',
    input_schema: {
      type: 'object',
      properties: { city: { type: 'string' }, days: { type: 'array', items: { type: 'string' } } },
      required: ['city', 'days'],
    },
  }],
  tool_choice: { type: 'tool', name: 'save_trip' },
  stream: true,
});

const stream = streamJson(response, { from: 'tool', schema: Trip });
for await (const partial of stream) console.log(partial.days?.length);
const trip = await stream.final();
```

## Text replies

If you ask for JSON in the prompt, leave out `from`:

```ts
const trip = await streamJson(response, { schema: Trip }).final();
```

Claude may add a sentence before the JSON or put it in a code fence. jsontide skips both. Thinking is sent as a separate kind of event, which jsontide ignores.

## Several tool calls

`toolIndex` picks which call to read, counting from 0 in the order they start:

```ts
const second = streamJson(response, { from: 'tool', toolIndex: 1 });
```

## Cut-off replies

If the reply reaches `max_tokens`, the JSON stops part way. `final()` then throws a `JsonTideError` with the code `truncated`, and `error.value` holds everything that did arrive.
