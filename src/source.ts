export interface SourceOptions {
  /** Read the reply's text (default) or the arguments of a tool call. */
  from?: 'text' | 'tool';
  /** Which tool call to read, counting from 0 in the order they start. Default: 0. */
  toolIndex?: number;
}

/** A stream of text, bytes, or events from the OpenAI, Anthropic or Vercel AI SDKs. */
export type JsonSource = AsyncIterable<unknown> | ReadableStream<unknown> | Iterable<unknown>;

/** Turns any supported stream into plain text chunks. */
export async function* textFrom(source: JsonSource | Promise<JsonSource>, options: SourceOptions = {}): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  const pick = createPicker(options);
  for await (const chunk of iterate(await source)) {
    const text = chunk instanceof Uint8Array ? decoder.decode(chunk, { stream: true }) : typeof chunk === 'string' ? chunk : pick(chunk);
    if (text) yield text;
  }
  const rest = decoder.decode();
  if (rest) yield rest;
}

async function* iterate(source: JsonSource): AsyncGenerator<unknown> {
  if (Symbol.asyncIterator in source || Symbol.iterator in source) {
    yield* source as AsyncIterable<unknown>;
    return;
  }
  // Some browsers cannot loop over a ReadableStream directly.
  const reader = (source as ReadableStream<unknown>).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function createPicker({ from = 'text', toolIndex = 0 }: SourceOptions): (event: any) => string | undefined {
  const toolIds: unknown[] = [];
  const isTool = (id: unknown) => {
    if (!toolIds.includes(id)) toolIds.push(id);
    return toolIds.indexOf(id) === toolIndex;
  };

  return (event) => {
    if (typeof event !== 'object' || event === null) return undefined;

    // OpenAI Chat Completions
    if (Array.isArray(event.choices)) {
      const delta = event.choices[0]?.delta;
      if (from === 'text') return delta?.content ?? undefined;
      let text = '';
      for (const call of delta?.tool_calls ?? []) if (isTool(call.index)) text += call.function?.arguments ?? '';
      return text;
    }

    switch (event.type) {
      // OpenAI Responses
      case 'response.output_text.delta':
        return from === 'text' ? event.delta : undefined;
      case 'response.function_call_arguments.delta':
        return from === 'tool' && isTool(event.item_id ?? event.output_index) ? event.delta : undefined;
      // Anthropic Messages
      case 'content_block_delta':
        if (event.delta?.type === 'text_delta') return from === 'text' ? event.delta.text : undefined;
        if (event.delta?.type === 'input_json_delta') return from === 'tool' && isTool(event.index) ? event.delta.partial_json : undefined;
        return undefined;
      // Vercel AI SDK
      case 'text-delta':
        return from === 'text' ? (event.text ?? event.textDelta ?? event.delta) : undefined;
      case 'tool-input-delta':
        return from === 'tool' && isTool(event.id ?? event.toolCallId) ? (event.delta ?? event.inputTextDelta) : undefined;
      default:
        return undefined;
    }
  };
}
