import { describe, expect, test, vi } from 'vitest';
import { readQsps, writeQsp } from '@qsp/converters';
import { QspAPI, QspTuple } from '../../src';

// The memory the JS side asks the module for (strings, buffers, values passed to the engine): the
// module factories are wrapped so that these allocations are counted and the n-th one can be
// refused. The engine's own allocations don't go through the module's _malloc export.
const { heap, watchHeap } = vi.hoisted(() => {
  const heap = { live: new Set<number>(), count: 0, failAt: 0 };
  type Factory = { default: (options: unknown) => Promise<Record<string, unknown>> };
  const watchHeap = async (importOriginal: () => Promise<Factory>) => {
    const actual = await importOriginal();
    return {
      default: async (options: unknown) => {
        const module = await actual.default(options);
        const malloc = module._malloc as (size: number) => number;
        const free = module._free as (ptr: number) => void;
        module._malloc = (size: number) => {
          if (++heap.count === heap.failAt) return 0;
          const ptr = malloc(size);
          heap.live.add(ptr);
          return ptr;
        };
        module._free = (ptr: number) => {
          heap.live.delete(ptr);
          free(ptr);
        };
        return module;
      },
    };
  };
  return { heap, watchHeap };
});
vi.mock('../../src/qsplib/public/qsp-engine', watchHeap);
vi.mock('../../src/qsplib/public/qsp-engine-debug', watchHeap);

import { prepareApi, runTestFile } from '../../src/test-helpers';

const game = `
x = 5 & $s = 'text' & $k['key'] = 'value' & n[['a', 5]] = 7
%t = [1, 'two', [f: 3, g: 'four']]
addobj 'Lamp' & act 'Go': y = 1
`;
const library = writeQsp(readQsps(`# lib\n---`));
const namedKey = () => {
  const key: QspTuple = ['a', 5];
  key.names = ['first', undefined];
  return key;
};
// 600 locations don't fit the list buffer the API starts with
const manyLocations = writeQsp(
  readQsps(Array.from({ length: 600 }, (_, i) => `# loc${i}\n---`).join('\n')),
);

let save: ArrayBuffer; // made by the setup of the loadSave scenario

type Scenario = {
  name: string;
  run: (api: QspAPI) => unknown;
  // the state a run needs, made again for every refusal (default: the game above)
  setup?: (api: QspAPI) => Promise<unknown>;
  // only the first run of an API allocates (it grows a buffer the API keeps)
  firstRun?: boolean;
};
const scenarios: Scenario[] = [
  { name: 'execCode', run: (api) => api.execCode('x = x + 1') },
  { name: 'execCode with an error', run: (api) => api.execCode('x = 1 / 0') },
  { name: 'execLoc', run: (api) => api.execLoc('start') },
  { name: 'updateUserInput', run: (api) => api.updateUserInput('typed') },
  { name: 'calculateStringExpression', run: (api) => api.calculateStringExpression(`$s + '!'`) },
  { name: 'calculateNumericExpression', run: (api) => api.calculateNumericExpression('x * 2') },
  { name: 'readVariable of a record', run: (api) => api.readVariable('%t') },
  { name: 'readVariableByKey', run: (api) => api.readVariableByKey('$k', 'key') },
  { name: 'readVariableByKey with a tuple', run: (api) => api.readVariableByKey('n', ['a', 5]) },
  {
    name: 'readVariableIndexByKey with names',
    run: (api) => api.readVariableIndexByKey('n', namedKey()),
  },
  { name: 'readVariableItem', run: (api) => api.readVariableItem('%t', 0) },
  { name: 'includeGame', run: (api) => api.includeGame(library) },
  { name: 'saveGame', run: (api) => api.saveGame() },
  {
    name: 'saveGame with a state bigger than the first buffer',
    setup: async (api) => {
      await runTestFile(api, game);
      await api.execCode(
        `loop local i = 0 while i < 2000 step i += 1: $big[i] = 'a string of the big state <<i>>'`,
      );
    },
    run: (api) => api.saveGame(),
  },
  {
    name: 'loadSave',
    setup: async (api) => {
      await runTestFile(api, game);
      save = (await api.saveGame()) as ArrayBuffer;
    },
    run: (api) => api.loadSave(save),
  },
  { name: 'openGame', run: (api) => api.openGame(library) },
  {
    name: 'getLocationsList with a list bigger than the buffer',
    setup: (api) => api.openGame(manyLocations),
    run: (api) => api.getLocationsList(),
    firstRun: true,
  },
];

describe('out of memory on the JS side', () => {
  test.each(scenarios)('$name: every allocation refused in turn', async (scenario) => {
    const { run, setup, firstRun } = scenario;
    const prepare = async () => {
      heap.failAt = 0;
      heap.live.clear();
      const api = await prepareApi(1);
      api.on('error', () => undefined);
      await (setup ? setup(api) : runTestFile(api, game));
      // names passed to the engine stay allocated after their first use: a run comes before
      if (!firstRun) await run(api);
      return api;
    };
    // how many allocations a run makes, and that a run without a refusal leaves nothing behind
    let api = await prepare();
    let kept = heap.live.size;
    heap.count = 0;
    await run(api);
    const allocations = heap.count;
    expect(heap.live.size).toBe(kept);
    api.dispose();
    expect(allocations).toBeGreaterThan(0);

    for (let k = 1; k <= allocations; ++k) {
      api = await prepare();
      kept = heap.live.size;
      heap.count = 0;
      heap.failAt = k;
      let failure: unknown;
      try {
        await run(api);
      } catch (e) {
        failure = e;
      }
      heap.failAt = 0;
      expect(String(failure), `refusal ${k} of ${allocations}`).toContain('out of memory');
      expect(heap.live.size, `refusal ${k} of ${allocations} leaves memory`).toBe(kept);
      // the API works on
      expect(await api.calculateNumericExpression('2 + 3')).toBe(5);
      await run(api);
      api.dispose();
    }
  });

  test('a start-up without memory for the API rejects', async () => {
    for (const k of [1, 2]) {
      heap.count = 0;
      heap.failAt = k;
      await expect(prepareApi(1)).rejects.toThrow('out of memory');
    }
    heap.failAt = 0;
  });
});
