// Shows partial results without an API key: npm run build && node examples/demo.mjs
import { streamJson } from '../dist/index.js';

const reply = 'Sure! Here is your recipe:\n```json\n{"title": "Dal Tadka", "minutes": 30, "steps": ["Wash the dal", "Boil until soft", "Add the tadka"]}\n```';

async function* slowly(text) {
  for (const piece of text.match(/.{1,6}/gs)) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    yield piece;
  }
}

const stream = streamJson(slowly(reply));
for await (const partial of stream) console.log(JSON.stringify(partial));
console.log('\nFinal:', await stream.final());
