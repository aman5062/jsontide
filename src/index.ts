import { JsonTideError } from './errors.js';
import { JsonParser, type ParserOptions } from './parser.js';
import { textFrom, type JsonSource, type SourceOptions } from './source.js';

export { JsonTideError, type JsonTideErrorCode } from './errors.js';
export { JsonParser, type ParserOptions, type Path } from './parser.js';
export { textFrom, type JsonSource, type SourceOptions } from './source.js';

/** Any validator that follows https://standardschema.dev, such as Zod, Valibot or ArkType. */
export interface Schema<Output = unknown> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => SchemaResult<Output> | Promise<SchemaResult<Output>>;
    readonly types?: { readonly input: unknown; readonly output: Output } | undefined;
  };
}

type SchemaResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<{ readonly message: string; readonly path?: ReadonlyArray<unknown> | undefined }> };

/** `T` with every part optional, because it may not have arrived yet. */
export type Partially<T> = T extends ReadonlyArray<infer Item>
  ? Array<Partially<Item>>
  : T extends object
    ? { [K in keyof T]?: Partially<T[K]> }
    : T;

export interface StreamOptions<T> extends ParserOptions, SourceOptions {
  /** Checks the finished value. Partial values are not checked. */
  schema?: Schema<T>;
}

export interface JsonStream<T> extends AsyncIterable<Partially<T>> {
  /** The finished, checked value. Reads the rest of the stream if needed. */
  final(): Promise<T>;
}

/**
 * Reads JSON from a stream as it arrives.
 *
 * ```ts
 * const stream = streamJson(response, { schema });
 * for await (const partial of stream) render(partial);
 * const recipe = await stream.final();
 * ```
 */
export function streamJson<T = unknown>(source: JsonSource | Promise<JsonSource>, options: StreamOptions<T> = {}): JsonStream<T> {
  const parser = new JsonParser<Partially<T>>(options);
  let started = false;
  let finished = false;
  let failure: unknown;
  let result: Promise<T> | undefined;

  async function* read(): AsyncGenerator<Partially<T>> {
    if (started) throw new JsonTideError('invalid', 'This stream is already being read');
    started = true;
    let last: unknown;
    try {
      for await (const text of textFrom(source, options)) {
        const next = parser.push(text).snapshot();
        if (next !== undefined && next !== last) yield (last = next) as Partially<T>;
        if (parser.done) break;
      }
      parser.end();
      finished = true;
    } catch (error) {
      failure = error;
      throw error;
    }
  }

  return {
    [Symbol.asyncIterator]: read,
    final() {
      return (result ??= (async () => {
        if (!started) for await (const _ of read());
        if (failure) throw failure;
        if (!finished) throw new JsonTideError('truncated', 'The stream was not read to the end', parser.value);
        return check(parser, options.schema);
      })());
    },
  };
}

/** Yields each item of a list as soon as that item is finished. `path` looks like `items.*`. */
export async function* streamItems<T = unknown>(
  source: JsonSource | Promise<JsonSource>,
  path: string,
  options: StreamOptions<T> = {},
): AsyncGenerator<T> {
  const parser = new JsonParser(options);
  const ready: unknown[] = [];
  parser.on(path, (value) => ready.push(value));
  for await (const text of textFrom(source, options)) {
    parser.push(text);
    for (const item of ready.splice(0)) yield await validate(item, options.schema);
    if (parser.done) return;
  }
  if (!parser.end()) throw incomplete(parser);
  for (const item of ready.splice(0)) yield await validate(item, options.schema);
}

/** Reads JSON from text you already have, including text cut off part way or wrapped in other words. */
export function parseJson<T = unknown>(text: string, options: ParserOptions = {}): T {
  const parser = new JsonParser<T>(options);
  parser.push(text).end();
  if (parser.value === undefined) throw incomplete(parser);
  return parser.value;
}

async function check<T>(parser: JsonParser<any>, schema?: Schema<T>): Promise<T> {
  if (!parser.done) throw incomplete(parser);
  return validate(parser.value, schema);
}

async function validate<T>(value: unknown, schema?: Schema<T>): Promise<T> {
  if (!schema) return value as T;
  const result = await schema['~standard'].validate(value);
  if (result.issues) {
    const issues = result.issues.map((i) => ({ message: i.message, ...(i.path ? { path: i.path } : {}) }));
    throw new JsonTideError('schema', `The JSON does not match the schema: ${issues.map((i) => i.message).join('; ')}`, value, issues);
  }
  return result.value;
}

function incomplete(parser: JsonParser<any>): JsonTideError {
  return parser.value === undefined
    ? new JsonTideError('no_json', 'No JSON was found in the text')
    : new JsonTideError('truncated', 'The text ended before the JSON was complete', parser.value);
}
