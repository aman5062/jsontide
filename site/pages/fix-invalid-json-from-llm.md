---
title: Fix invalid JSON from an LLM in JavaScript | jsontide
description: Why JSON.parse fails on AI output, and how to read it anyway: code fences, extra text, trailing commas, single quotes, Python values and cut-off replies.
h1: Fix invalid JSON from an LLM
lead: AI models often return JSON that JSON.parse refuses. Here are the usual causes, and what jsontide does with each.
nav: Fix invalid JSON
group: Learn
order: 8
---
```ts
import { parseJson } from 'jsontide-parser';

const text = `Sure! Here is the data:
{name: 'Asha', active: True, tags: ["a", "b",],}`;

JSON.parse(text); // SyntaxError
parseJson(text);  // { name: 'Asha', active: true, tags: ['a', 'b'] }
```

The same repairs happen while [streaming](guide/#stream-one-object).

## What it handles

| Problem | Example | Result |
|---|---|---|
| Text around the JSON | `Sure! {"a":1} Done.` | `{"a":1}` |
| Thinking before the answer | `<think>hm</think>{"a":1}` | `{"a":1}` |
| Trailing commas | `{"a":[1,2,],}` | `{"a":[1,2]}` |
| Single quotes | `{'a':'b'}` | `{"a":"b"}` |
| Keys without quotes | `{a:1}` | `{"a":1}` |
| Text without quotes | `{"a": hello world}` | `{"a":"hello world"}` |
| Python values | `{"a":True,"b":None}` | `{"a":true,"b":null}` |
| Comments | `{"a":1 /* one */}` | `{"a":1}` |
| Missing commas | `{"a":1 "b":2}` | `{"a":1,"b":2}` |
| Missing value | `{"a":,"b":2}` | `{"a":null,"b":2}` |
| Wrong closing bracket | `{"a":[1,2}` | `{"a":[1,2]}` |
| Cut-off text | `{"a":"hel` | `{"a":"hel"}` |
| Cut-off number | `{"a":1,"b":12` | `{"a":1}` |

Markdown code fences, curly quotes, line breaks inside strings, `NaN` and numbers such as `.5` or `+1` also work.

## What it does not fix

**Quotes inside a string that were not escaped**, such as `{"a": "say "hi""}`. There is no reliable way to know where that string ends, and a wrong guess would quietly change your data.

If this happens often, ask the model to escape quotes, or use your provider's structured output feature.

## Find out whether something was repaired

```ts
import { JsonParser } from 'jsontide-parser';

const parser = new JsonParser();
parser.push(text);
const complete = parser.end();

parser.value;    // the result
parser.repaired; // true if the text was not standard JSON
complete;        // false if it was cut off
```

Logging `repaired` shows you how often a prompt or model gives you broken JSON.

## Repair is not validation

Repaired JSON can still have the wrong fields. Check it with a schema before you use it, for example with `streamJson(source, { schema })`. To refuse anything that is not standard JSON, use `{ strict: true }`.

## Stop it from happening

1. Turn on your provider's JSON or structured output mode.
2. Give the model an example of the exact shape you want.
3. Leave enough output tokens, because many failures are just cut-off replies.
