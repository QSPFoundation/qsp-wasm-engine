import { Mock, beforeEach, describe, vi, it, expect, afterEach } from 'vitest';
import { readQsps } from '@qsp/converters';
import { delay, loadTestLocations, prepareApi, runTestFile } from '../../src/test-helpers';
import { QspAPI } from '../../src/contracts/api';
import { QspPanel } from '../../src/contracts/common';

// TODO add save/load test
describe('api', () => {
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


  it('should exec code', async () => {
    const statsChanged = vi.fn();
    api.on('stats_changed', statsChanged);
    await runTestFile(api, ``);
    expect(statsChanged).not.toHaveBeenCalled();
    api.execCode(`p 'works'`);
    expect(statsChanged).toHaveBeenCalledWith('works');
  });

  it('should read version', () => {
    expect(api.version()).toEqual('5.9.6');
  });

  it('should watch variable by index', async () => {
    await runTestFile(api, ``);
    const watchVariables = vi.fn();
    api.watchVariableByIndex('$test', 1, watchVariables);
    await delay(10);
    expect(watchVariables).toHaveBeenCalledWith('');
    api.execCode(`$test[1] = 'abc'`);
    await delay(10);
    expect(watchVariables).toHaveBeenCalledWith('abc');
  });

  it('should see variable change before msg', async () => {
    await runTestFile(api, ``);
    const watchVariables = vi.fn();
    const msg = vi.fn();
    api.on('msg', msg);

    api.watchVariableByIndex('$test', 1, watchVariables);
    await delay(10);
    expect(watchVariables).toHaveBeenCalledWith('');
    api.execCode(`$test[1] = "ab" & msg "test"`);
    await delay(10);
    expect(watchVariables).toHaveBeenCalledWith('ab');
    msg.mock.calls[0][1]();
  });

  it('should watch variable by key', async () => {
    await runTestFile(api, ``);
    const watchVariables = vi.fn();
    api.watchVariableByKey('$test', 'key', watchVariables);
    await delay(10);
    expect(watchVariables).toHaveBeenCalledWith('');
    api.execCode(`$test['key'] = "ab"`);
    await delay(10);
    expect(watchVariables).toHaveBeenCalledWith('ab');
  });

  describe('variable watchers', () => {
    const openGameWithLocal = async () => {
      await loadTestLocations(
        api,
        readQsps(`# start
q = 1 & g = 1
--- start ---

# test
local q = 5
x = 2
x = 3
--- test ---`),
      );
      await api.restartGame();
    };

    it('should not refresh or call the watchers when a call fails', async () => {
      await runTestFile(api, `q = 1`);
      const mainChanged = vi.fn();
      const watcher = vi.fn();
      api.on('main_changed', mainChanged);
      api.watchVariable('q', watcher);
      watcher.mockClear();

      await api.execCode(`*pl 'text' & local q = 5 & q = 1 / 0`);
      await delay(10);
      expect(error).toHaveBeenCalledTimes(1);
      error.mockClear();
      expect(mainChanged).not.toHaveBeenCalled();
      expect(watcher).not.toHaveBeenCalled();
      expect(api.readVariable('q')).toBe(5); // the failed code's local stays readable
    });

    it('should report the change of a call, not a local of the failed call after it', async () => {
      await runTestFile(api, `q = 1`);
      const seen: unknown[] = [];
      api.watchVariable('q', (value) => seen.push(value));

      await api.execCode('q = 2');
      await api.execCode('local q = 5 & q = 1 / 0');
      await delay(10);
      expect(error).toHaveBeenCalledTimes(1);
      error.mockClear();
      expect(seen).toEqual([1, 2]);

      await api.execCode('x = 1');
      await delay(10);
      expect(seen).toEqual([1, 2]);
    });

    it('should report every refresh, also the last one that emits no event', async () => {
      await runTestFile(api, `q = 1`);
      const seen: unknown[] = [];
      api.watchVariable('q', (value) => seen.push(value));

      await api.execCode('q = 2 & refint & q = 3');
      expect(seen).toEqual([1, 2, 3]);
    });

    it('should not serve a value cached during a call after the call has returned', async () => {
      await runTestFile(api, `q = 1`);
      api.watchVariable('q', () => undefined);

      const done = api.execCode('q = 2 & refint & q = 3 & x = 1 / 0');
      expect(api.readVariable('q', true)).toBe(3);
      await done;
      expect(error).toHaveBeenCalledTimes(1);
      error.mockClear();
    });

    it('should not call the watchers for the calls a debug listener makes', async () => {
      await openGameWithLocal();
      const seen: string[] = [];
      let seenAtStop: string[] = [];
      api.watchVariable('q', (value) => seen.push(`q=${value}`));
      api.watchVariable('g', (value) => seen.push(`g=${value}`));
      api.on('debug', (record, resume) => {
        if (record.code === 'X = 2') {
          api
            .calculateNumericExpression('q + 1')
            .then(() => api.execCode('g = 2'))
            .then(() => api.execCode('local g = 8 & g = 1 / 0'))
            .then(() => api.calculateNumericExpression('g'))
            .then(() => delay(5))
            .then(() => {
              seenAtStop = [...seen];
              resume();
            });
        } else {
          resume();
        }
      });

      api.enableDebugMode();
      await api.execLoc('test');
      api.disableDebugMode();
      await delay(10);
      expect(error).toHaveBeenCalledTimes(1);
      error.mockClear();
      expect(seenAtStop).toEqual(['q=1', 'g=1']);
      // the change the debugger made arrives with the refresh of the game
      expect(seen).toEqual(['q=1', 'g=1', 'g=2']);
    });

    it('should not call the watchers for a call the listener makes after resume', async () => {
      await openGameWithLocal();
      const seen: string[] = [];
      api.watchVariable('q', (value) => seen.push(`q=${value}`));
      api.watchVariable('g', (value) => seen.push(`g=${value}`));
      api.on('debug', (record, resume) => {
        resume();
        if (record.code === 'X = 2') api.execCode('g = 2'); // the engine hasn't resumed yet
      });

      api.enableDebugMode();
      await api.execLoc('test');
      api.disableDebugMode();
      expect(seen).toEqual(['q=1', 'g=1', 'g=2']);
    });

    it('should call the watchers again after a debug listener has thrown', async () => {
      await runTestFile(api, `q = 1`);
      const seen: unknown[] = [];
      api.watchVariable('q', (value) => seen.push(value));
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      api.on('debug', () => {
        throw new Error('listener failed');
      });

      api.enableDebugMode();
      await api.execCode('q = 2');
      api.disableDebugMode();
      consoleError.mockRestore();
      await api.execCode('q = 3');
      expect(seen).toEqual([1, 2, 3]);
    });

    it('should not call the watchers for code run inside a call of the debugger', async () => {
      await openGameWithLocal();
      const seen: string[] = [];
      let seenAtStop: string[] = [];
      let isTextShown = false;
      api.watchVariable('q', (value) => seen.push(`q=${value}`));
      api.watchVariable('g', (value) => seen.push(`g=${value}`));
      api.on('main_changed', () => {
        if (isTextShown) return;
        isTextShown = true;
        api.execCode('g = 2');
      });
      api.on('debug', (record, resume) => {
        if (record.code === 'X = 2') {
          api.execCode(`*pl 'text'`).then(() => {
            seenAtStop = [...seen];
            resume();
          });
        } else {
          resume();
        }
      });

      api.enableDebugMode();
      await api.execLoc('test');
      api.disableDebugMode();
      expect(seenAtStop).toEqual(['q=1', 'g=1']);
      expect(seen).toEqual(['q=1', 'g=1', 'g=2']);
    });

    it('should call the watchers for code run from a dialog in debug mode', async () => {
      await runTestFile(api, `q = 1`);
      const seen: unknown[] = [];
      let seenInDialog: unknown[] = [];
      api.watchVariable('q', (value) => seen.push(value));
      api.on('debug', (_record, resume) => resume());
      api.on('msg', (_text, resolve) => {
        api.execCode('q = 2').then(() => {
          seenInDialog = [...seen];
          resolve();
        });
      });

      api.enableDebugMode();
      await api.execCode(`msg 'm'`);
      api.disableDebugMode();
      expect(seenInDialog).toEqual([1, 2]);
    });
  });

  describe('expression evaluation', () => {
    beforeEach(async () => {
      await runTestFile(api, `
        numVar = 10
        $strVar = 'hello'
        %arrVar[0] = 5
        %arrVar[1] = 15
      `);
    });

    it('should evaluate string expressions', async () => {
      const result = await api.calculateStringExpression('$strVar + " world"');
      expect(result).toBe('hello world');
    });

    it('should evaluate numeric expressions', async () => {
      const result = await api.calculateNumericExpression('numVar * 2');
      expect(result).toBe(20);
    });

    it('should evaluate complex string expressions', async () => {
      const result = await api.calculateStringExpression('$ucase($strVar) + " " + $lcase("WORLD")');
      expect(result).toBe('HELLO world');
    });

    it('should evaluate complex numeric expressions', async () => {
      const result = await api.calculateNumericExpression('(numVar + 5) * 2 - 10');
      expect(result).toBe(20);
    });

    it('should handle array access in expressions', async () => {
      const result = await api.calculateNumericExpression('%arrVar[0] + %arrVar[1]');
      expect(result).toBe(20);
    });

    it('should return null for invalid expressions in calculateStringExpression', async () => {
      expect(await api.calculateStringExpression('invalid syntax [')).toBe('');
      expect(error).toHaveBeenCalledWith({
        actionIndex: -1,
        description: 'Unknown action!',
        errorCode: 33,
        line: 0,
        lineSrc: '',
        localLine: 0,
        location: '',
      });
      error.mockClear();
    });

    it('should return null for invalid expressions in calculateNumericExpression', async () => {
      expect(await api.calculateNumericExpression('invalid syntax [')).toBe(null);
      expect(error).toHaveBeenCalledWith({
        actionIndex: -1,
        description: 'Unknown action!',
        errorCode: 33,
        line: 0,
        lineSrc: '',
        localLine: 0,
        location: '',
      });
      error.mockClear();
    });

    it('should cut a result longer than 32K characters', async () => {
      const result = await api.calculateStringExpression(`$mid('${'ab'.repeat(20000)}', 1)`);
      expect(result).toBe('ab'.repeat(16384));
    });

    it('should return tuples as strings', async () => {
      expect(await api.calculateStringExpression(`[1, 'a']`)).toBe("[1, 'a']");
    });

    it('should handle empty string expression', async () => {
      const result = await api.calculateStringExpression('""');
      expect(result).toBe('');
    });
  });

  describe('panel visibility', () => {
    it('should report one panel for a statement and flags of several for a restart', async () => {
      api.on('close_file', (_file, resolve) => resolve());
      const onVisibility = vi.fn();
      api.on('panel_visibility', onVisibility);
      await runTestFile(api, `showobjs 0`);
      expect(onVisibility).toHaveBeenLastCalledWith(QspPanel.OBJS, false);

      onVisibility.mockClear();
      await api.restartGame();
      const shown = QspPanel.MAIN | QspPanel.VARS | QspPanel.ACTS | QspPanel.OBJS | QspPanel.INPUT;
      expect(onVisibility).toHaveBeenLastCalledWith(shown, true);
    });
  });

  describe('events without listeners', () => {
    it('should not suspend the engine and should answer with the defaults', async () => {
      await runTestFile(
        api,
        `
msg 'text'
$i = $input('question')
$v = $qspver('param')
n = isplay('a.mp3')
$m[0] = 'item:loc'
menu '$m'
wait 1
play 'a.mp3'
close 'a.mp3'
done = 1`,
      );

      expect(api.readVariable('done')).toBe(1);
      expect(api.readVariable('$i')).toBe('');
      expect(api.readVariable('$v')).toBe('');
      expect(api.readVariable('n')).toBe(0);
    });

    it('should return the version of the engine without a listener', async () => {
      await runTestFile(api, `$v = $qspver`);

      expect(api.readVariable('$v')).toBe('5.9.6');
    });
  });

  describe('selection getters', () => {
    beforeEach(async () => {
      await runTestFile(api, `
        act 'Action 1': end
        act 'Action 2': end
        addobj 'Object 1'
        addobj 'Object 2'
      `);
    });

    it('should get selected action index', () => {
      const initialIndex = api.getSelectedActionIndex();
      expect(initialIndex).toBe(-1)

      api.selectAction(1);
      expect(api.getSelectedActionIndex()).toBe(1);

      api.selectAction(0);
      expect(api.getSelectedActionIndex()).toBe(0);
    });

    it('should get selected object index', () => {
      const initialIndex = api.getSelectedObjectIndex();
      expect(initialIndex).toBeGreaterThanOrEqual(-1);

      api.selectObject(1);
      expect(api.getSelectedObjectIndex()).toBe(1);

      api.selectObject(0);
      expect(api.getSelectedObjectIndex()).toBe(0);
    });
  });

  describe('utility functions', () => {
    it('should get compiled date time', () => {
      const dateTime = api.getCompiledDateTime();
      expect(dateTime.length).toBeGreaterThan(0);
    });

    it('should get error descriptions', () => {
      expect(api.getErrorDescription(11)).toBe('Out of memory!'); // QSP_ERR_MEMORY
      expect(api.getErrorDescription(12)).toBe('Division by zero!'); // QSP_ERR_DIVBYZERO
    });

    it('should handle window show/hide', () => {
      expect(() => {
        api.showWindow(1, false);
        api.showWindow(1, true);
      })
    });
  });
});
