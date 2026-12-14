import { Mock, beforeEach, describe, vi, expect, it, afterEach } from 'vitest';
import { readQsps } from '@qsp/converters';
import { DebugRecord, QspAPI } from '../../src';
import { loadTestLocations, prepareApi, runTestFile } from '../../src/test-helpers';

describe('debug', () => {
  let api: QspAPI;
  let error: Mock;
  beforeEach(async () => {
    api = await prepareApi();
    error = vi.fn();
    api.on('error', error);
  });
  afterEach(() => {
    api?.dispose();
    expect(error).not.toHaveBeenCalled();
    api?._run_checks();
  });


  it('should report every line in loc when debug is on', async () => {
    const data: DebugRecord[] = [];
    api.on('debug', (record, resume) => {
      data.push(record);
      resume();
    });

    api.enableDebugMode();

    await runTestFile(
      api,
      `'first line'
      a = 10
'third line'`,
    );

    api.disableDebugMode();

    expect(data).toEqual([
      {
        actIndex: -1,
        code: "'first line'",
        line: 1,
        localLine: 0,
        loc: 'test',
      },
      {
        actIndex: -1,
        code: 'A = 10',
        line: 2,
        localLine: 0,
        loc: 'test',
      },
      {
        actIndex: -1,
        code: "'third line'",
        line: 3,
        localLine: 0,
        loc: 'test',
      },
    ]);
  });

  it('should number the lines of dynamic code apart', async () => {
    const data: DebugRecord[] = [];
    api.on('debug', (record, resume) => {
      data.push(record);
      resume();
    });
    api.enableDebugMode();
    await runTestFile(api, `a = 1\ndynamic {b = 2\nc = 3}\nd = 4`);
    api.disableDebugMode();
    expect(data.map(({ code, line, localLine }) => ({ code, line, localLine }))).toEqual([
      { code: 'A = 1', line: 1, localLine: 0 },
      { code: expect.stringMatching(/^DYNAMIC /), line: 2, localLine: 0 },
      { code: 'B = 2', line: 2, localLine: 1 },
      { code: 'C = 3', line: 2, localLine: 2 },
      { code: 'D = 4', line: 4, localLine: 0 },
    ]);
  });

  it('should report the lines of code run by the API', async () => {
    const data: DebugRecord[] = [];
    api.on('debug', (record, resume) => {
      data.push(record);
      resume();
    });
    api.enableDebugMode();
    await api.execCode(`a = 1 & dynamic 'b = 2'`);
    api.disableDebugMode();
    expect(data).toEqual([
      { code: "A = 1 & DYNAMIC 'b = 2'", loc: '', actIndex: -1, line: 0, localLine: 1 },
      { code: 'B = 2', loc: '', actIndex: -1, line: 0, localLine: 1 },
    ]);
  });

  it('should not stop in code run by the listener and resume after it', async () => {
    const data: string[] = [];
    api.on('debug', (record, resume) => {
      data.push(record.code);
      if (record.code === 'A = 1') api.execCode('watched = a + 1').then(resume);
      else resume();
    });
    api.enableDebugMode();
    await runTestFile(api, `a = 1\nb = 2`);
    api.disableDebugMode();
    expect(data).toEqual(['A = 1', 'B = 2']);
    expect(api.readVariable('watched')).toBe(1); // the line of the stop runs after it
    expect(api.readVariable('b')).toBe(2);
  });

  it('should not report the code run inside another event', async () => {
    const data: string[] = [];
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    api.on('debug', (record, resume) => {
      data.push(record.code);
      resume();
    });
    api.on('msg', (_text, closed) => {
      api.execCode('shown = 1').then(closed);
    });
    api.enableDebugMode();
    await runTestFile(api, `msg 'text'\nb = 2`);
    api.disableDebugMode();
    expect(data).toEqual(["MSG 'text'", 'B = 2']);
    expect(api.readVariable('shown')).toBe(1);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('should end the interrupted code when a save is loaded in the debugger', async () => {
    await loadTestLocations(
      api,
      readQsps(`# start
--- start ---

# test
b = 2
c = 3
--- test ---`),
    );
    const save = await api.saveGame();
    expect(save).not.toBeNull();
    const data: string[] = [];
    api.on('debug', (record, resume) => {
      data.push(record.code);
      if (record.code === 'B = 2') api.loadSave(save as ArrayBuffer).then(resume);
      else resume();
    });
    api.enableDebugMode();
    await api.execLoc('test');
    api.disableDebugMode();
    expect(data).toEqual(['B = 2']);
    expect(api.readVariable('c')).toBeUndefined();
  });

  it('should end the interrupted code when the listener goes to another location', async () => {
    await loadTestLocations(
      api,
      readQsps(`# start
--- start ---

# test
b = 2
c = 3
--- test ---

# other
d = 4
--- other ---`),
    );
    const data: string[] = [];
    api.on('debug', (record, resume) => {
      data.push(record.code);
      if (record.code === 'B = 2') api.execCode(`gt 'other'`).then(resume);
      else resume();
    });
    api.enableDebugMode();
    await api.execLoc('test');
    api.disableDebugMode();
    expect(data).toEqual(['B = 2']);
    expect(api.readVariable('b')).toBeUndefined();
    expect(api.readVariable('c')).toBeUndefined();
    expect(api.readVariable('d')).toBe(4);
    expect(api.getCurrentLocation()).toBe('other');
  });
});
