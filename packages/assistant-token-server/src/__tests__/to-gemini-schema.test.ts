import { toGeminiSchema } from '../to-gemini-schema';

describe('toGeminiSchema', () => {
  // The upper-case enum names are the form measured against the Live API.
  it('spells every type in upper case, at every depth, and leaves the rest alone', () => {
    expect(
      toGeminiSchema({
        type: 'object',
        properties: {
          steps: { type: 'array', items: { type: 'string', enum: ['up', 'down'] } },
          type: { type: 'string', description: 'a field literally named type' },
        },
        required: ['steps'],
      }),
    ).toEqual({
      type: 'OBJECT',
      properties: {
        steps: { type: 'ARRAY', items: { type: 'STRING', enum: ['up', 'down'] } },
        type: { type: 'STRING', description: 'a field literally named type' },
      },
      required: ['steps'],
    });
  });

  it('turns a nullable type union into Gemini’s nullable flag', () => {
    expect(toGeminiSchema({ type: ['string', 'null'], description: 'optional note' })).toEqual({
      type: 'STRING',
      nullable: true,
      description: 'optional note',
    });
  });

  it('leaves data alone, even when it contains a key named type', () => {
    const schema = { type: 'object', default: { type: 'draft' }, examples: [{ type: 'final' }], enum: ['a'] };

    expect(toGeminiSchema(schema)).toEqual({ ...schema, type: 'OBJECT' });
  });
});

describe('toGeminiSchema edges', () => {
  it('returns a value that is not a schema as it came', () => {
    expect(toGeminiSchema('text')).toBe('text');
    expect(toGeminiSchema(7)).toBe(7);
    expect(toGeminiSchema(null)).toBeNull();
    expect(toGeminiSchema(undefined)).toBeUndefined();
  });

  it('converts each schema in an array, such as anyOf', () => {
    expect(toGeminiSchema({ anyOf: [{ type: 'string' }, { type: 'number' }] })).toEqual({
      anyOf: [{ type: 'STRING' }, { type: 'NUMBER' }],
    });
  });

  it('keeps only the nullable flag for a union of null alone', () => {
    expect(toGeminiSchema({ type: ['null'] })).toEqual({ nullable: true });
  });

  it('takes the first concrete type of a union and drops the rest', () => {
    expect(toGeminiSchema({ type: ['integer', 'string'] })).toEqual({ type: 'INTEGER' });
  });

  it('ignores a non-string member of a type union', () => {
    expect(toGeminiSchema({ type: [1, 'boolean'] })).toEqual({ type: 'BOOLEAN' });
  });

  it('leaves a type value that is neither a string nor a list to the generic walk', () => {
    expect(toGeminiSchema({ type: 5 })).toEqual({ type: 5 });
  });

  it('leaves const values untouched', () => {
    expect(toGeminiSchema({ const: { type: 'x' } })).toEqual({ const: { type: 'x' } });
  });
});
