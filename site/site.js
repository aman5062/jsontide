import './common.js';
import { JsonParser } from '../src/index.ts';

const samples = {
  'Reply with a code fence': 'Sure! Here is your recipe:\n```json\n{\n  "title": "Dal Tadka",\n  "minutes": 30,\n  "vegetarian": true,\n  "steps": ["Wash the dal", "Boil until soft", "Add the tadka"]\n}\n```\nEnjoy!',
  'Messy JSON': "<think>The user wants {a list}...</think>\n{title: 'Tea order', // no quotes on the key\n 'paid': True, \"items\": [{\"name\": \"Masala chai\", \"price\": 1999,},{\"name\": \"Green tea\", \"price\": 249}],}",
  'Cut-off reply': '{"summary": "The meeting covered three topics", "score": 0.87, "actions": [{"who": "Priya", "what": "Send the rep',
};

const root = document.querySelector('[data-demo="stream"]');
if (root) {
  const $ = (name) => root.querySelector(`[name="${name}"]`);
  const [raw, result, status] = ['raw', 'result', 'status'].map((n) => root.querySelector(`.${n}`));
  const sample = $('sample');
  for (const label of Object.keys(samples)) sample.append(new Option(label));
  $('text').value = samples[sample.value];
  let timer;

  const play = () => {
    clearInterval(timer);
    const text = $('text').value;
    const size = Number($('size').value);
    const parser = new JsonParser();
    let at = 0;
    const show = (ended) => {
      const read = document.createElement('span');
      const rest = document.createElement('span');
      read.textContent = text.slice(0, at);
      rest.textContent = text.slice(at);
      rest.className = 'rest';
      raw.replaceChildren(read, rest);
      const value = parser.snapshot();
      result.textContent = value === undefined ? 'Nothing yet' : JSON.stringify(value, null, 2);
      if (!ended) status.textContent = `${at} of ${text.length} characters`;
    };
    const finish = () => {
      clearInterval(timer);
      const complete = parser.end();
      show(true);
      let plain = 'JSON.parse also accepts this text.';
      try {
        JSON.parse(text);
      } catch {
        plain = 'JSON.parse fails on this text.';
      }
      status.textContent = parser.value === undefined ? 'No JSON found.' : `${complete ? 'Complete.' : 'The reply was cut off. This is everything that was certain.'} ${plain}`;
    };
    const step = () => {
      try {
        parser.push(text.slice(at, at + size));
        at = Math.min(text.length, at + size);
        if (at >= text.length) finish();
        else show(false);
      } catch (error) {
        clearInterval(timer);
        status.textContent = error.message;
      }
    };
    show(false);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) while (at < text.length) step();
    else timer = setInterval(step, 90);
  };

  sample.addEventListener('change', () => {
    $('text').value = samples[sample.value];
    play();
  });
  $('play').addEventListener('click', play);
  play();
}
