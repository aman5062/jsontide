---
title: API reference: streamJson, streamItems, JsonParser | jsontide
description: Every function, option, method, error code and type in jsontide, the streaming JSON parser for JavaScript and TypeScript, with short examples.
h1: API reference
lead: Everything the package exports.
nav: API reference
group: Reference
order: 10
---
## streamJson

`streamJson(source, options?)` reads one JSON value from a stream.

```ts
const stream = streamJson(source, { schema });
for await (const partial of stream) { /* Partially<T> */ }
const value = await stream.final(); // T
```

`final()` returns the finished value after checking it against `schema`. It reads the rest of the stream if you have not, and throws a [`JsonTideError`](api/#jsontideerror) if the JSON is cut off, missing or invalid.

`source` can be a `ReadableStream`, any iterable or async iterable of text or bytes, events from the OpenAI, Anthropic or Vercel AI SDK, or a promise of any of these.

## streamItems

`streamItems(source, path, options?)` yields each item as soon as it is finished. With `schema`, each item is checked.

```ts
for await (const item of streamItems(source, 'items.*')) save(item);
```

## parseJson

`parseJson(text, options?)` reads text you already have. Cut-off text gives a partial value. It throws if there is no JSON at all.

## Options

| Option | Default | Works with | Meaning |
|---|---|---|---|
| `schema` | none | streams | A Zod, Valibot, ArkType or other Standard Schema validator |
| `from` | `'text'` | streams | `'tool'` reads a tool call's arguments instead of the reply's text |
| `toolIndex` | `0` | streams | Which tool call to read |
| `strict` | `false` | all | Accept only standard JSON |
| `root` | `'container'` | all | What to look for: the first object or list. Also `'object'`, `'array'`, or `'any'` for a lone value |
| `maxDepth` | `256` | all | Deepest nesting allowed |
| `maxLength` | none | all | Most characters accepted |

## JsonParser

```ts
const parser = new JsonParser({ strict: false });
```

| Member | What it does |
|---|---|
| `push(chunk)` | Adds the next piece of text |
| `end()` | Says no more text is coming. Returns whether the JSON was complete |
| `snapshot()` | The value so far, safe to keep |
| `value` | The value so far, which keeps changing. Slightly cheaper than `snapshot()` |
| `done` | Whether the JSON is finished |
| `repaired` | Whether something other than standard JSON was accepted |
| `isComplete(path)` | Whether the value at a path is finished |
| `on(path, callback)` | Calls back with each finished value at a path |
| `onText(path, callback)` | Calls back with each new piece of a string |

`on` and `onText` return a function that stops the callbacks. Callbacks receive the value and its exact path, such as `['items', 0]`.

### Paths

Write paths with dots: `user.name`, `items.0`, `items.*.price`. `*` matches any one key or position. `isComplete` also accepts a list, such as `['a.b', 0]`, for keys that contain dots.

## textFrom

`textFrom(source, options?)` turns any supported stream into plain pieces of text. It is useful for [sending a reply to a browser](react-streaming-json/#the-server).

## JsonTideError

| Code | Meaning |
|---|---|
| `truncated` | The text ended before the JSON did |
| `no_json` | There was no JSON in the text |
| `invalid` | Strict mode found something that is not standard JSON, or it could not be read |
| `limit` | The JSON passed `maxDepth` or `maxLength` |
| `schema` | The finished value did not match the schema. See `error.issues` |

`error.value` holds whatever was read before the problem.

## Types

`Partially<T>` makes every part of `T` optional, at every level. Also exported: `JsonSource`, `JsonStream`, `JsonTideErrorCode`, `ParserOptions`, `Path`, `Schema`, `SourceOptions` and `StreamOptions`.
