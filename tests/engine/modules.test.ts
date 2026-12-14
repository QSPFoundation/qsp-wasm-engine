import { Mock, beforeEach, describe, vi, test, expect, afterEach } from 'vitest';
import { prepareApi, runTestFile, startTestFile } from '../../src/test-helpers';
import { QspAPI } from '../../src/contracts/api';
import { readQsps, writeQsp } from '@qsp/converters';

describe('modules', () => {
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

  const lib = (location: string) => writeQsp(readQsps(`# ${location}\n---`));
  // Answers INCLIB like a player: adds the file to the game, then lets the engine go on
  const serveLibs = (libs: Record<string, ArrayBuffer>) => {
    const onInclude = vi.fn(async (path: string, onIncluded: () => void) => {
      await api.includeGame(libs[path]);
      onIncluded();
    });
    api.on('include_game', onInclude);
    return onInclude;
  };

  test('OPENQST', async () => {
    const onOpen = vi.fn();
    api.on('open_game', onOpen);
    const { done } = await startTestFile(api, `x = 1 & OPENQST '1.qsp' & x = 2`);

    expect(api.readVariable('x')).toBe(1);
    expect(onOpen).toHaveBeenCalledWith('1.qsp', expect.any(Function));
    onOpen.mock.calls[0][1]();
    await done;
    expect(api.readVariable('x')).toBe(1);
  });

  test('OPENQST replaces the game and its included files', async () => {
    serveLibs({ '1.qsp': lib('other') });
    api.on('open_game', async (_path, onOpened) => {
      await api.openGame(writeQsp(readQsps(`# start\n---\n# new\n---`)));
      onOpened();
    });
    await runTestFile(api, `INCLIB '1.qsp' & OPENQST '2.qsp'`);

    expect(api.getLocationsList()).toEqual(['start', 'new']);
  });

  test('INCLIB should add module', async () => {
    const onInclude = vi.fn();
    const onOpen = vi.fn();
    api.on('include_game', onInclude);
    api.on('open_game', onOpen);
    const { done } = await startTestFile(api, `x = 1 & INCLIB '1.qsp' & x = 2`);

    expect(api.readVariable('x')).toBe(1);
    expect(onInclude).toHaveBeenCalledWith('1.qsp', expect.any(Function));
    expect(onOpen).not.toHaveBeenCalled();

    await api.includeGame(lib('other'));
    onInclude.mock.calls[0][1]();
    await done;
    await api.execCode(`has_other = loc('other')`);

    expect(api.readVariable('x')).toBe(2);
    expect(api.readVariable('has_other')).toBe(1);
  });

  test('INCLIB asks for an included file once', async () => {
    const onInclude = serveLibs({ '1.qsp': lib('other') });
    await runTestFile(api, `INCLIB '1.qsp' & INCLIB '1.qsp' & l = loc('other')`);

    expect(onInclude).toHaveBeenCalledTimes(1);
    expect(api.readVariable('l')).toBe(1);
  });

  test('FREELIB', async () => {
    const onRemove = vi.fn((_path: string, onRemoved: () => void) => onRemoved());
    serveLibs({ '1.qsp': lib('other') });
    api.on('remove_game', onRemove);
    await runTestFile(api, `l = loc('other') & INCLIB '1.qsp'`);

    expect(api.readVariable('l')).toBe(0);
    await api.execCode(`l = loc('other')`);
    expect(api.readVariable('l')).toBe(1);
    expect(onRemove).not.toHaveBeenCalled();
    await api.execCode('FREELIB');
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('', expect.any(Function));
    await api.execCode(`l = loc('other')`);
    expect(api.readVariable('l')).toBe(0);
  });

  test('FREELIB with a file removes the locations of that file', async () => {
    const onRemove = vi.fn((_path: string, onRemoved: () => void) => onRemoved());
    serveLibs({ '1.qsp': lib('first'), '2.qsp': lib('second') });
    api.on('remove_game', onRemove);
    await runTestFile(api, `INCLIB '1.qsp' & INCLIB '2.qsp' & FREELIB '1.qsp'`);

    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('1.qsp', expect.any(Function));
    expect(api.getLocationsList()).toEqual(['start', 'test', 'second']);
  });

  test('FREELIB with an empty name removes nothing', async () => {
    const onRemove = vi.fn((_path: string, onRemoved: () => void) => onRemoved());
    serveLibs({ '1.qsp': lib('other') });
    api.on('remove_game', onRemove);
    await runTestFile(api, `INCLIB '1.qsp' & FREELIB ''`);

    expect(onRemove).not.toHaveBeenCalled();
    expect(api.getLocationsList()).toEqual(['start', 'test', 'other']);
  });

  test('FREELIB tells the host even when no file is included', async () => {
    const onRemove = vi.fn((_path: string, onRemoved: () => void) => onRemoved());
    api.on('remove_game', onRemove);
    await runTestFile(api, `FREELIB '1.qsp' & FREELIB`);

    expect(onRemove.mock.calls.map(([path]) => path)).toEqual(['1.qsp', '']);
  });

  test('restartGame removes the included files and tells the host', async () => {
    const onRemove = vi.fn((_path: string, onRemoved: () => void) => onRemoved());
    serveLibs({ '1.qsp': lib('other') });
    api.on('remove_game', onRemove);
    await runTestFile(api, `INCLIB '1.qsp'`);
    expect(api.getLocationsList()).toEqual(['start', 'test', 'other']);

    await api.restartGame();

    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('', expect.any(Function));
    expect(api.getLocationsList()).toEqual(['start', 'test']);
  });

  test('loading a save includes its files again', async () => {
    const onRemove = vi.fn((_path: string, onRemoved: () => void) => onRemoved());
    const onInclude = serveLibs({ '1.qsp': lib('first'), '2.qsp': lib('second') });
    await runTestFile(api, `INCLIB '1.qsp' & INCLIB '2.qsp'`);
    const save = await api.saveGame();
    expect(save).not.toBeNull();
    await api.execCode('FREELIB');
    expect(api.getLocationsList()).toEqual(['start', 'test']);
    onInclude.mockClear();
    api.on('remove_game', onRemove);

    await api.loadSave(save as ArrayBuffer);

    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('', expect.any(Function));
    expect(onInclude.mock.calls.map(([path]) => path)).toEqual(['1.qsp', '2.qsp']);
    expect(api.getLocationsList()).toEqual(['start', 'test', 'first', 'second']);
  });

  test('includeGame outside an include_game event adds locations of no file', async () => {
    const onRemove = vi.fn((_path: string, onRemoved: () => void) => onRemoved());
    serveLibs({ '1.qsp': lib('first') });
    api.on('remove_game', onRemove);
    await runTestFile(api, `INCLIB '1.qsp'`);
    await api.includeGame(lib('extra'));
    expect(api.getLocationsList()).toEqual(['start', 'test', 'first', 'extra']);

    await api.execCode(`FREELIB 'extra'`);
    expect(api.getLocationsList()).toEqual(['start', 'test', 'first', 'extra']);
    await api.execCode('FREELIB');
    expect(api.getLocationsList()).toEqual(['start', 'test', 'extra']);
    const save = await api.saveGame();
    await api.restartGame();
    expect(api.getLocationsList()).toEqual(['start', 'test', 'extra']);
    await api.loadSave(save as ArrayBuffer);
    expect(api.getLocationsList()).toEqual(['start', 'test', 'extra']);
    expect(onRemove.mock.calls.map(([path]) => path)).toEqual(['extra', '', '', '']);
  });

  test('removeIncludedGame removes only what was added outside an event', async () => {
    serveLibs({ '1.qsp': lib('first') });
    await runTestFile(api, `INCLIB '1.qsp'`);
    await api.includeGame(lib('extra'));
    await api.includeGame(lib('more'));

    await api.removeIncludedGame();
    expect(api.getLocationsList()).toEqual(['start', 'test', 'first']);
    await api.removeIncludedGame();
    expect(api.getLocationsList()).toEqual(['start', 'test', 'first']);
    await api.execCode(`FREELIB '1.qsp'`);
    expect(api.getLocationsList()).toEqual(['start', 'test']);
  });

  test('a file that was freed while it was being included gets no locations', async () => {
    api.on('include_game', async (_path, onIncluded) => {
      await api.execCode(`FREELIB '1.qsp'`);
      await api.includeGame(lib('late'));
      onIncluded();
    });
    await runTestFile(api, `INCLIB '1.qsp'`);

    expect(api.getLocationsList()).toEqual(['start', 'test', 'late']);
    await api.execCode('FREELIB');
    expect(api.getLocationsList()).toEqual(['start', 'test', 'late']);
    await api.removeIncludedGame();
    expect(api.getLocationsList()).toEqual(['start', 'test']);
  });

  test('removeIncludedGame clears the variable cache', async () => {
    await runTestFile(api, `q = 1`);
    await api.execCode('local q = 5 & q = 1 / 0');
    expect(error).toHaveBeenCalledTimes(1);
    error.mockClear();
    expect(api.readVariable('q', true)).toBe(5);

    await api.removeIncludedGame();
    expect(api.readVariable('q', true)).toBe(1);
  });

  test('the code of a location removed by the host goes on', async () => {
    api.on('msg', (_text, closed) => {
      api.removeIncludedGame().then(closed);
    });
    await runTestFile(api, `x = 0`);
    await api.includeGame(writeQsp(readQsps(`# extra\nlocal a = 5\nmsg 'text'\nx = a + 1\n---`)));
    await api.execCode(`gs 'extra'`);

    expect(api.getLocationsList()).toEqual(['start', 'test']);
    expect(api.readVariable('x')).toBe(6);
  });

  test('includeGame needs a loaded game', async () => {
    await api.includeGame(lib('other'));

    expect(error).toHaveBeenCalledWith({
      actionIndex: -1,
      description: 'Game not loaded!',
      errorCode: 17,
      line: 0,
      lineSrc: '',
      localLine: 0,
      location: '',
    });
    error.mockClear();
    expect(api.getLocationsList()).toEqual([]);
  });

  test('SAVEGAME with save name', async () => {
    const onSave = vi.fn();
    api.on('save_game', onSave);
    const { done } = await startTestFile(api, `x = 1 & SAVEGAME '1.sav' & x = 2`);

    expect(api.readVariable('x')).toBe(1);
    expect(onSave).toHaveBeenCalledWith('1.sav', expect.any(Function));
    onSave.mock.calls[0][1]();
    await done;
    expect(api.readVariable('x')).toBe(2);
  });

  test('SAVEGAME without save name', async () => {
    const onSave = vi.fn();
    api.on('save_game', onSave);
    const { done } = await startTestFile(api, `x = 1 & SAVEGAME & x = 2`);

    expect(api.readVariable('x')).toBe(1);
    expect(onSave).toHaveBeenCalledWith('', expect.any(Function));
    onSave.mock.calls[0][1]();
    await done;
    expect(api.readVariable('x')).toBe(2);
  });

  test('OPENGAME with save name', async () => {
    const onLoad = vi.fn();
    api.on('load_save', onLoad);
    const { done } = await startTestFile(api, `x = 1 & OPENGAME '1.sav' & x = 2`);

    expect(api.readVariable('x')).toBe(1);
    expect(onLoad).toHaveBeenCalledWith('1.sav', expect.any(Function));
    onLoad.mock.calls[0][1]();
    await done;
    expect(api.readVariable('x')).toBe(2);
  });

  test('OPENGAME without save name', async () => {
    const onLoad = vi.fn();
    api.on('load_save', onLoad);
    const { done } = await startTestFile(api, `x = 1 & OPENGAME & x = 2`);

    expect(api.readVariable('x')).toBe(1);
    expect(onLoad).toHaveBeenCalledWith('', expect.any(Function));
    onLoad.mock.calls[0][1]();
    await done;
    expect(api.readVariable('x')).toBe(2);
  });
});
