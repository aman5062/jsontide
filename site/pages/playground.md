---
title: Partial JSON parser playground: paste and stream | jsontide
description: Paste a reply from an AI model and watch it being parsed chunk by chunk. Test broken, cut-off or messy JSON in your browser. Nothing is uploaded.
h1: Partial JSON playground
lead: Paste a reply from an AI model and see what your app could use at each moment.
nav: Playground
group: Start here
order: 3
---
<div class="demo" data-demo="stream"><div class="controls"><label>Example<select name="sample"></select></label><label>Characters per chunk<input type="range" name="size" min="1" max="24" value="5"></label><button type="button" class="main" name="play">Play again</button></div><p><label>Text to stream<textarea name="text" spellcheck="false"></textarea></label></p><div class="pair"><section><h3>Text arriving from the model</h3><pre class="raw" tabindex="0"></pre></section><section><h3>What your app can use now</h3><pre class="result" tabindex="0"></pre></section></div><p class="status" role="status"></p></div>

Your text stays in your browser. Nothing is uploaded.

## Things to try

- **Set one character per chunk** and watch `price` in the "Messy JSON" example. It appears only when the whole number has arrived.
- **Delete the end of the text.** Finished parts and cut-off strings stay. A cut-off number is left out, because its real value is unknown.
- **Add a trailing comma or a comment.** The status line tells you whether `JSON.parse` would accept the same text.
