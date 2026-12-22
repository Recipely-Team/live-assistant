import { toOpenAITools } from '../to-openai-tools';

describe('toOpenAITools', () => {
  it('renders flat function tools with the schema untouched', () => {
    const parameters = { type: 'object', properties: { minutes: { type: 'number' } }, required: ['minutes'] };
    expect(toOpenAITools([{ name: 'startTimer', description: 'Starts a timer', parameters }])).toEqual([
      { type: 'function', name: 'startTimer', description: 'Starts a timer', parameters },
    ]);
  });

  it('gives a tool without parameters an empty object schema', () => {
    expect(toOpenAITools([{ name: 'stop', description: 'Stops' }])).toEqual([
      { type: 'function', name: 'stop', description: 'Stops', parameters: { type: 'object', properties: {} } },
    ]);
  });

  it('renders nothing for no tools', () => {
    expect(toOpenAITools([])).toEqual([]);
  });
});
