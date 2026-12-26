export type JsonTideErrorCode =
  /** The text ended before the JSON did. */
  | 'truncated'
  /** The text had no JSON in it. */
  | 'no_json'
  /** Strict mode met something that is not standard JSON, or the JSON could not be read. */
  | 'invalid'
  /** The JSON passed `maxDepth` or `maxLength`. */
  | 'limit'
  /** The finished value did not match the schema. */
  | 'schema';

export class JsonTideError extends Error {
  override name = 'JsonTideError';
  constructor(
    readonly code: JsonTideErrorCode,
    message: string,
    /** Whatever was read before the problem. */
    readonly value?: unknown,
    /** Schema problems, when `code` is `schema`. */
    readonly issues?: ReadonlyArray<{ message: string; path?: ReadonlyArray<unknown> }>,
  ) {
    super(message);
  }
}
