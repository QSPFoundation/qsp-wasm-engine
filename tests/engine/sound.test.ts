import { Mock, beforeEach, describe, vi, test, expect, afterEach } from 'vitest';
import { prepareApi, runTestFile, startTestFile } from '../../src/test-helpers';
import { QspAPI } from '../../src/contracts/api';

describe('sound', () => {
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

  test('PLAY should trigger sound playing with defined volume', async () => {
    const onPlay = vi.fn();
    api.on('play_file', onPlay);
    const { done } = await startTestFile(api, `PLAY 'sound/music.mp3',50`);

    expect(onPlay).toHaveBeenCalledWith('sound/music.mp3', 50, expect.any(Function));
    onPlay.mock.calls[0][2]();
    await done;
  });

  test('PLAY should trigger sound playing with 100% volume by default', async () => {
    const onPlay = vi.fn();
    api.on('play_file', onPlay);
    const { done } = await startTestFile(api, `PLAY 'sound/music.mp3'`);

    expect(onPlay).toHaveBeenCalledWith('sound/music.mp3', 100, expect.any(Function));
    onPlay.mock.calls[0][2]();
    await done;
  });

  test('PLAY should pause flow until released', async () => {
    const onPlay = vi.fn();
    api.on('play_file', onPlay);
    const statsChanged = vi.fn();
    api.on('stats_changed', statsChanged);
    const { done } = await startTestFile(api, `PLAY 'sound/music.mp3' & p 'after play'`);
    expect(statsChanged).not.toHaveBeenCalled();
    onPlay.mock.calls[0][2]();
    await done;

    expect(statsChanged).toHaveBeenCalledWith('after play');
  });

  test('PLAY errors out while 500 files keep playing', async () => {
    api.on('play_file', (_file, _volume, resume) => resume());
    api.on('is_play', (_file, resume) => resume(true));
    await runTestFile(
      api,
      `
loop local i = 0 while i < 500 step i += 1: play 'sound<<i>>.mp3'
play 'one-more.mp3'
x = 1
`,
    );

    expect(api.readVariable('x')).toBeUndefined();
    expect(error).toHaveBeenCalledWith({
      actionIndex: -1,
      errorCode: 24,
      description: "Can't play file!",
      line: 3,
      localLine: 0,
      lineSrc: "PLAY 'one-more.mp3'",
      location: 'test',
    });
    error.mockClear();
  });

  test('loading a save plays every file of its full playlist', async () => {
    const onPlay = vi.fn((_file: string, _volume: number, resume: () => void) => resume());
    api.on('play_file', onPlay);
    api.on('is_play', (_file, resume) => resume(true));
    await runTestFile(api, `loop local i = 0 while i < 500 step i += 1: play 'sound<<i>>.mp3'`);
    const save = await api.saveGame();
    expect(save).not.toBeNull();
    onPlay.mockClear();

    await api.loadSave(save as ArrayBuffer);
    expect(onPlay).toHaveBeenCalledTimes(500);
    expect(onPlay).toHaveBeenLastCalledWith('sound499.mp3', 100, expect.any(Function));
  });

  test('ISPLAY resolves to playing status', async () => {
    const onIsPlay = vi.fn();
    api.on('is_play', onIsPlay);
    const { done } = await startTestFile(api, `playing = ISPLAY('test.mp3')`);
    expect(onIsPlay).toHaveBeenCalledWith('test.mp3', expect.any(Function));
    onIsPlay.mock.calls[0][1](1);
    await done;

    expect(api.readVariable('playing')).toBe(1);
  });

  test('CLOSE should trigger stopping file', async () => {
    const onCloseFile = vi.fn((_file: string, resolve: () => void) => resolve());
    api.on('close_file', onCloseFile);
    api.on('play_file', (_file, _volume, resolve) => resolve());

    await runTestFile(api, `PLAY 'test.mp3' & CLOSE 'test.mp3'`);

    expect(onCloseFile).toHaveBeenCalledWith('test.mp3', expect.any(Function));
  });

  test('CLOSE should be triggered even if no file started playing', async () => {
    const onCloseFile = vi.fn((_file: string, resolve: () => void) => resolve());
    api.on('close_file', onCloseFile);
    await runTestFile(api, `CLOSE 'test.mp3'`);

    expect(onCloseFile).toHaveBeenCalledWith('test.mp3', expect.any(Function));
  });

  test('CLOSE ALL should trigger stopping sound', async () => {
    const onCloseFile = vi.fn((_file: string, resolve: () => void) => resolve());
    api.on('close_file', onCloseFile);
    api.on('play_file', (_file, _volume, resolve) => resolve());
    await runTestFile(api, `PLAY 'test.mp3' & CLOSE ALL`);

    expect(onCloseFile).toHaveBeenCalledWith('', expect.any(Function));
  });

  test('CLOSE ALL should be triggered even when no file was played', async () => {
    const onCloseFile = vi.fn((_file: string, resolve: () => void) => resolve());
    api.on('close_file', onCloseFile);
    await runTestFile(api, `CLOSE ALL`);

    expect(onCloseFile).toHaveBeenCalledWith('', expect.any(Function));
  });
});
