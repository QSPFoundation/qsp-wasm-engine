import fs from 'fs';
import path from 'path';
import { describe, expect, test, vi } from 'vitest';

// The module factories are wrapped: the real module is created, then its start-up is made to
// report a failure
vi.mock('../../src/qsplib/public/qsp-engine', async (importOriginal) => {
  const actual = await importOriginal<{
    default: (options: unknown) => Promise<Record<string, unknown>>;
  }>();
  return {
    default: async (options: unknown) => {
      const module = await actual.default(options);
      module._QSPInit = () => 0;
      return module;
    },
  };
});
vi.mock('../../src/qsplib/public/qsp-engine-debug', async (importOriginal) => {
  const actual = await importOriginal<{
    default: (options: unknown) => Promise<Record<string, unknown>>;
  }>();
  return {
    default: async (options: unknown) => {
      const module = await actual.default(options);
      module._QSPInit = () => 0;
      return module;
    },
  };
});

import { initQspEngine } from '../../src/lib/qsp-engine';
import { initDebugQspEngine } from '../../src/lib/qsp-engine-debug';

describe('start-up', () => {
  test('a failed start-up of the engine rejects', async () => {
    const wasm = fs.readFileSync(path.resolve('./src/qsplib/public/qsp-engine.wasm'));
    await expect(initQspEngine(wasm.buffer)).rejects.toThrow('failed to start');
  });

  test('a failed start-up of the debug engine rejects', async () => {
    const wasm = fs.readFileSync(path.resolve('./src/qsplib/public/qsp-engine-debug.wasm'));
    await expect(initDebugQspEngine(wasm.buffer)).rejects.toThrow('failed to start');
  });
});
