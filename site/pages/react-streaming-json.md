---
title: Render streaming JSON from an AI model in React | jsontide
description: Show AI-generated JSON in a React component while it streams. A complete example with fetch, cancellation, partial types and fewer re-renders.
h1: Show streaming JSON in React
lead: Update a component as an AI reply arrives, without rendering parts that did not change.
nav: React
group: Use with
order: 7
---
## The server

Keep your API key on the server and send the model's text to the browser. This is a route handler for Next.js or any server that uses web `Request` and `Response`:

```ts
import OpenAI from 'openai';
import { textFrom } from 'jsontide-parser';

export async function POST(request: Request) {
  const { topic } = await request.json();
  const response = await new OpenAI().chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [{ role: 'user', content: `Write a quiz about ${topic} as JSON: {"title": "", "questions": [{"text": "", "answer": ""}]}` }],
    stream: true,
  });

  const encoder = new TextEncoder();
  const text = textFrom(response);
  const body = new ReadableStream({
    async pull(controller) {
      const { done, value } = await text.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    cancel: () => void text.return(undefined),
  });
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
```

`textFrom` turns the SDK's events into plain text. Check who is asking and limit how often they can, as with any route that costs you money.

## The component

```tsx
import { memo, useRef, useState } from 'react';
import { streamJson, type Partially } from 'jsontide-parser';

type Question = { text: string; answer: string };
type Quiz = { title: string; questions: Question[] };

const QuestionCard = memo(({ question }: { question: Partially<Question> }) => (
  <li>{question.text} <b>{question.answer}</b></li>
));

export function QuizMaker() {
  const [quiz, setQuiz] = useState<Partially<Quiz>>({});
  const running = useRef<AbortController | null>(null);

  async function start(topic: string) {
    running.current?.abort(); // stop the last one
    const controller = (running.current = new AbortController());
    try {
      const response = await fetch('/api/quiz', { method: 'POST', body: JSON.stringify({ topic }), signal: controller.signal });
      if (!response.ok || !response.body) throw new Error('The request failed');
      for await (const partial of streamJson<Quiz>(response.body)) setQuiz(partial);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    }
  }

  return (
    <section>
      <button onClick={() => start('tea')}>Make a quiz</button>
      <h2>{quiz.title}</h2>
      <ol>{quiz.questions?.map((question, i) => <QuestionCard key={i} question={question} />)}</ol>
    </section>
  );
}
```

## Why it renders less

Each partial result is a new object, but **finished parts keep the same reference**. When question 5 is arriving, questions 1 to 4 are the same objects as before, so `memo` skips them.

Nothing you put in state changes later. Each partial result is safe to keep.

## Tips

- Use the position as the `key`. Items only get added at the end.
- Every field may be missing at first, so use `?.` and simple placeholders.
- To avoid layout jumps, reserve space for parts that have not arrived.
