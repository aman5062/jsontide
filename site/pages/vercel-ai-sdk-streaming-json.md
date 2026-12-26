---
title: Parse streaming JSON with the Vercel AI SDK | jsontide
description: Use jsontide with streamText from the Vercel AI SDK to read partial JSON from any provider, handle messy output and process list items one by one.
h1: Use with the Vercel AI SDK
lead: Read partial JSON from streamText, whichever model provider you use.
nav: Vercel AI SDK
group: Use with
order: 6
---
```bash
npm install jsontide-parser ai @ai-sdk/openai
```

## Read JSON from streamText

Pass `textStream` to jsontide:

```ts
import { openai } from '@ai-sdk/openai';
import { streamText } from 'ai';
import { streamItems } from 'jsontide-parser';

const { textStream } = streamText({
  model: openai('gpt-4o-mini'),
  prompt: 'List ten teas as JSON: {"teas": [{"name": "", "origin": ""}]}',
});

for await (const tea of streamItems<{ name: string; origin: string }>(textStream, 'teas.*')) {
  console.log(tea.name); // each tea as soon as it is finished
}
```

jsontide also understands the text and tool events of the SDK's full stream. For tool input, pass the full stream with `from: 'tool'`.

## Should you use this or the SDK's own partial objects?

The AI SDK can produce partial objects itself, and that is the simplest choice if it already does what you need. jsontide helps when you:

- use a model that adds text, code fences or small mistakes around its JSON
- want to know which fields are finished, with `isComplete`
- must not show a number before all its digits have arrived
- want the same code for streams that do not come from the AI SDK
