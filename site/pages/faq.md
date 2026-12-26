---
title: Streaming and partial JSON: common questions | jsontide
description: Answers about parsing incomplete JSON, missing numbers, React, browsers, security limits, token usage and why the npm package is called jsontide-parser.
h1: Common questions
lead: Short answers to what people ask about streaming JSON.
nav: Questions
group: Reference
order: 11
---
## Why does JSON.parse fail on a streamed reply?

`JSON.parse` needs the whole text. A streamed reply arrives in pieces, and until the last piece there is an open bracket or quote. A partial JSON parser reads what is there and fills in the missing ends.

## Why is a number missing from the partial result?

It has not finished arriving. After `{"price": 1` the next character could be another digit. jsontide adds the number when it sees a comma, bracket or space after it. `true`, `false` and `null` work the same way.

## Why is the package called jsontide-parser and not jsontide?

npm did not accept `jsontide`, because it is too similar to the name of an existing package. The project is jsontide, and you install `jsontide-parser`.

## Does it work in the browser?

Yes. It has no dependencies and uses only standard features. The [playground](playground/) runs it in your browser.

## Does it work with Gemini, Mistral, Llama or other models?

Yes, if you can get the reply as text. Many providers offer an API that is compatible with OpenAI, and those streams can be passed in directly. For others, pass an async iterable of strings.

## Does it check partial values against my schema?

No. A partial value is almost never valid, because parts are missing. Only the finished value is checked.

## Why did it read the wrong brackets?

Text before the JSON can contain brackets, such as a `[1]` citation. If you expect an object, set `root: 'object'` and lists are skipped.

## Is it safe to use with text I do not trust?

It only reads data and never runs it. A `__proto__` key becomes ordinary data. Nesting is limited to 256 levels, and you can set `maxLength` to limit the size. Still check the result before you use it.

## How is it tested?

The tests generate random JSON, split it at random points and compare the result with `JSON.parse`. In strict mode it must accept and reject exactly what `JSON.parse` does. The tests run on GitHub for every change.

## Can I use it in a commercial project?

Yes. It is free under the MIT license.
