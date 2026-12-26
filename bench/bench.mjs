// Streams the same reply through each parser, reading the partial value after every chunk.
import { parse as bestEffort } from 'best-effort-json-parser';
import { parse as partialJson } from 'partial-json';
import { JsonParser } from '../dist/index.js';

const make = (items) => JSON.stringify({ items: Array.from({ length: items }, (_, id) => ({ id, name: `Item number ${id}`, tags: ['new', 'sale'], price: id * 1.5 })) });

const reparse = (parse) => (chunks) => {
  let text = '';
  let value;
  for (const chunk of chunks) {
    text += chunk;
    try {
      value = parse(text);
    } catch {}
  }
  return value;
};
const parsers = {
  'jsontide (snapshot)': (chunks) => {
    const parser = new JsonParser();
    let value;
    for (const chunk of chunks) value = parser.push(chunk).snapshot();
    return value;
  },
  'partial-json': reparse(partialJson),
  'best-effort-json-parser': reparse(bestEffort),
};

bestEffort('{"a"'); // it logs on odd input; warm up quietly
const chunkSize = 16; // characters, about 4 tokens
console.log(`Node ${process.version}, ${chunkSize} characters per chunk, median of 3 runs\n`);
console.log('| Reply size | ' + Object.keys(parsers).join(' | ') + ' |');
console.log('|---|' + Object.keys(parsers).map(() => '---:|').join(''));
for (const items of [15, 150, 750]) {
  const text = make(items);
  const chunks = text.match(new RegExp(`.{1,${chunkSize}}`, 'gs'));
  const cells = Object.values(parsers).map((run) => {
    const times = Array.from({ length: 3 }, () => {
      const start = performance.now();
      const value = run(chunks);
      const time = performance.now() - start;
      if (JSON.stringify(value) !== text) throw new Error('wrong result');
      return time;
    }).sort((a, b) => a - b);
    return `${times[1].toFixed(times[1] < 10 ? 2 : 0)} ms`;
  });
  console.log(`| ${(text.length / 1024).toFixed(0)} KB | ${cells.join(' | ')} |`);
}
