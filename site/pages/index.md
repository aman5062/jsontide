---
title: jsontide: streaming JSON parser for AI replies in TypeScript
description: Read JSON from OpenAI, Anthropic and other AI models while it is still arriving. Typed partial results, messy output handled, zero dependencies. MIT.
h1: Use JSON from an AI model while it is still arriving
lead: jsontide turns a stream of text into typed, partial results you can show right away.
nav: Overview
group: Start here
order: 1
---
```bash
npm install jsontide-parser
```

<div class="demo" data-demo="stream"><div class="controls"><label>Example<select name="sample"></select></label><label>Characters per chunk<input type="range" name="size" min="1" max="24" value="5"></label><button type="button" class="main" name="play">Play again</button></div><textarea name="text" hidden aria-label="Text to stream"></textarea><div class="pair"><section><h3>Text arriving from the model</h3><pre class="raw" tabindex="0"></pre></section><section><h3>What your app can use now</h3><pre class="result" tabindex="0"></pre></section></div><p class="status" role="status"></p></div>

This demo runs the real library in your browser. [Try it with your own text](playground/).

## The short version

```ts
import { streamJson } from 'jsontide-parser';

const stream = streamJson(response, { schema: Recipe });

for await (const partial of stream) {
  render(partial); // { title: 'Dal Ta' }, then { title: 'Dal Tadka', minutes: 30 }, ...
}

const recipe = await stream.final(); // complete, checked and typed
```

`response` can be a stream from the [OpenAI](openai-streaming-json/), [Anthropic](anthropic-streaming-json/) or [Vercel AI](vercel-ai-sdk-streaming-json/) SDK, a `fetch` body, or anything that yields text.

## Why use it

- **It reads each character once.** Many partial parsers start again on every chunk, which gets slow for long replies. See the [measurements](partial-json-alternative/#speed).
- **It never shows a half-finished number.** You get `1999`, not `1`, then `19`, then `199`.
- **It copes with messy output**, such as code fences, extra text, `<think>` blocks and trailing commas. See [everything it fixes](fix-invalid-json-from-llm/).
- **It checks the result** with Zod, Valibot, ArkType or any other [Standard Schema](https://standardschema.dev) library.
- **It suits React.** Parts that did not change keep the same reference, so memoised components can skip them.
- **It is small:** about 5 KB gzipped, with no dependencies.

## When you do not need it

If you wait for the whole reply before using it, and the model always returns valid JSON, `JSON.parse` is enough. If your replies are short and your SDK already gives you partial objects you are happy with, keep that.
