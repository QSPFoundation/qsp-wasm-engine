# QSP wasm engine

QSP code wasm bindings that allow to run QSP engine in browser or on Node.js server.

## Installation

```sh
npm install --save @qsp/wasm-engine
```

## Usage

This library has separate builds for running in browser or on server.
Use

```js
import { initQspEngine } from '@qsp/wasm-engine';
import qspWasmUrl from '@qsp/wasm-engine/qsp-engine.wasm';

const wasm = await fetch(wasmPath).then((r) => r.arrayBuffer());
const api = await init(qspWasmUrl);
```

or

```js
const { initQspEngine } = require('@qsp/wasm-engine');
const fsp = require('fs/promises');
const wasm = await fsp.readFile(require.resolve('@qsp/wasm-engine/qsp-engine.wasm'));
const api = await initQspEngine(wasm.buffer);
```

depending on your environment.
As first argument you need to pass URL of wasm module in browser (you might need to configure your bundler to handle wasm module as URL) or path to wasm module in node.
`initQspEngine` returns a promise that resolves with API wrapper abstracting away all low level interactions with wasm.
The promise is rejected if the wasm module can't be loaded or the engine can't start (not enough memory).
An API call throws an `Error` (an asynchronous one rejects) if there is no memory for its arguments or results.
The optional second argument `{ seed?: number }` seeds the random numbers of the engine (`Date.now()` by default; only the low 32 bits are used): the same seed gives the same numbers, and restarts continue the sequence.

## API

```ts
// subscribing for engine events (see below)
api.on(event: string, callback: Function): void;
// unsubscribing from engine events
api.off(event: string, callback: Function): void;
// returns current core version
api.version(): string;
// loads a new game into engine (the current game is dropped with its included files)
api.openGame(data: ArrayBuffer): Promise<void>;
// adds locations of the data to the current game: inside an `include_game` event they belong to the library file the game
// asked for (`FREELIB` removes them), at any other time they belong to no file and stay until a new game is opened
api.includeGame(data: ArrayBuffer): Promise<void>;
// removes the locations that `api.includeGame` added outside an `include_game` event
api.removeIncludedGame(): Promise<void>;
// returns save data representing current game state
api.saveGame(): Promise<ArrayBuffer | null>;
// restores game state from save data
api.loadSave(data: ArrayBuffer): Promise<void>;
// restarts game currently loaded in engine
api.restartGame(): Promise<void>;
// sets the clock in milliseconds (Date.now by default) for MSECSCOUNT
api.setClock(now: () => number): void;
// selects action by index
api.selectAction(index: number): Promise<void>;
// executes code of currently selected action
api.execSelectedAction(): Promise<void>;
// selects object by index
api.selectObject(index: number): Promise<void>;
// updates user input variable
api.updateUserInput(code: string): Promise<void>;
// executes arbitrary QSP code
api.execCode(code: string): Promise<void>;
// executes code of $counter location
api.execCounter(): Promise<void>;
// executes code from some location by name
api.execLoc(name: string): Promise<void>;
// terminate the engine and free the memory held by the API (the instance can't be used afterwards)
api.dispose(): void;
// reads content of some variable (0th index); variable names are case-insensitive
// a name without a type prefix returns the stored value as is (string | number | QspTuple | undefined),
// $name / #name / %name return it as a string / number / tuple (the empty value if the stored type differs)
// a tuple may carry field names (a record): tuple.names[i] is the name of item i (stored uppercase)
// or undefined, the property is missing when no item has a name; keys may carry names the same way
api.readVariable(name: string, useCache?: boolean): QspVariableValue;
// reads content of some variable by index
api.readVariableByIndex(name: string, index: number, useCache?: boolean): QspVariableValue;
// reads content of some variable by key (a string, a tuple or a number as position)
api.readVariableByKey(name: string, key: QspVariableKey, useCache?: boolean): QspVariableValue;
// reads index of an array item by its key (-1 if there is no such item)
api.readVariableIndexByKey(name: string, key: QspVariableKey): number;
// reads an array item with its key (key is undefined if the item has no key)
api.readVariableItem(name: string, index: number): { value: QspVariableValue; key: string | QspTuple | undefined };
// useCache: a value is read from the engine once until the engine runs code (calls that execute
// code, events); the watchers use it, so watchers of the same variable share one read
// drops the cached values (they are dropped automatically when the engine runs code)
api.clearCache(): void;
// reads size of some variable
api.readVariableSize(name: string): number;
// allows to subscribe to variable changes (main intention is to watch UI related variables);
// the callback gets the value at once and then on the refreshes of the interface, so not after
// a failed call and not for the calls a debug listener makes
api.watchVariable(
    name: string,
    callback: (value: QspVariableValue) => void
  ): () => void;
// allows to subscribe to variable index changes (main intention is to watch UI related variables)
api.watchVariableByIndex(
    name: string,
    index: number,
    callback: (value: QspVariableValue) => void
  ): () => void;
// allows to subscribe to variable key changes (main intention is to watch UI related variables)
api.watchVariableByKey(
    name: string,
    key: QspVariableKey,
    callback: (value: QspVariableValue) => void
  ): () => void;
// enable debug mode
api.enableDebugMode(): void;
// disable debug mode
api.disableDebugMode(): void;
// get where the engine executes code (e.g. the statement waiting in a dialog), loc is '' when idle:
// { loc, actIndex, line, localLine }, line is the line of the location / action code or the one
// other code runs from, localLine the line in code run by DYNAMIC, DYNEVAL, the host etc.
api.getCurrentState(): QspExecutionState;
// get the entries of the code block that executes there ([] if none), a multiline action runs
// in the block of the location code it is written in
api.getCurrentCode(): QspLineInfo[];
// get name of the current location ($CURLOC), '' if there is none
api.getCurrentLocation(): string;
// get list of locations
api.getLocationsList(): string[];
// get location code by name: the code entries ({ line: number; code: string }) with the line each
// starts on, numbered from 1 as errors number them (lines the engine joins are one entry)
api.getLocationCode(name: string): QspLineInfo[];
// get code of a base action of the location by index
api.getLocationActionCode(location: string, index: number): QspLineInfo[];
// get code of a current action (dynamic actions included) by index
api.getActionCode(index: number): QspLineInfo[];
// register event logger for debugging and monitoring
api.registerEventLogger(logger: QspEventLogger): void;
// get list of actions for a location
api.getLocationActions(name: string): QspListItem[];
// calculate string expression and return result
api.calculateStringExpression(expression: string): Promise<string>;
// calculate numeric expression and return result
api.calculateNumericExpression(expression: string): Promise<number | null>;
// show or hide a window panel
api.showWindow(type: number, show: boolean): void;
// get index of currently selected action
api.getSelectedActionIndex(): number;
// get index of currently selected object
api.getSelectedObjectIndex(): number;
// get compilation date and time of the engine
api.getCompiledDateTime(): string;
// get error description by error number
api.getErrorDescription(errorNum: number): string;
// get description of a location
api.getLocationDescription(name: string): string;
```

## Engine events

API triggers several events when engine provides updates on current state of game or needs to receive some input from user.

Here is the list of currently supported events.

- `main_changed` - event is triggered whenever text in main panel changes.
  Arguments:
  1. `text` - current content of main panel
  2. `isNewDesc` - optional boolean indicating if this is a new description
- `stats_changed` - event is triggered whenever text in stats panel changes.
  Arguments:
  1. `text` - current content of stats panel
- `actions_changed` - event is triggered whenever list of actions changes.
  Arguments:
  1. `actions` - array of actions (every action has two fields - `name` and `image`)
- `objects_changed` - event is triggered whenever list of objects changes.
  Arguments:
  1. `objects` - array of objects (every object has three fields - `name`, `image`, and `title`)
- `panel_visibility` - event is triggered whenever one of panels is shown/hidden.
  Arguments:
  1. `type` - `QspPanel` flags of the panels that changed: one panel for the statements (`SHOWACTS`, …), several combined ones (`type & QspPanel.OBJS`) after `api.restartGame` and `api.loadSave`
  1. `isShown` - if panel is shown now
- `user_input` - event is triggered whenever user input is changed (either from game of using `api.updateUserInput`)
  Arguments:
  1. `text` - current user input
- `menu` - event is triggered when `MENU` operator is called in game
  Arguments:

1. `items` - array of menu items (every object has two fields - `name` and `image`)
1. `callback` - function to be called after user selected some menu item (passing index). `-1` should be passed if no item has been selected.

- `msg` - event is triggered when `MSG` operator is called in game
  Arguments:
  1. `text` - content of message
  1. `callback` - function to be called when game should resume (pressing ok in MSG dialog)
- `input` - event is triggered when `INPUT` function is called in game
  Arguments:
  1. `text` - content of message
  1. `callback` - function to be called when game should resume (pressing ok in MSG dialog). Text entered by user should be passed as first parameter.
- `wait` - event is triggered when `WAIT` operator is called in game
  Arguments:
  1. `ms` - delay of milliseconds
  1. `callback` - function to be called after delay signaling that game can resume
- `timer` - event is triggered when `SETTIMER` operator is called in game
  Arguments:
  1. `ms` - delay of milliseconds between counter calls
- `view` - event is triggered whenever `VIEW` operator is called in game
  Arguments:
  1. `path` - path to image to be shown (may be empty string)
- `version` - event is triggered when `$QSPVER` function is called in game
  Arguments:
  1. `type` - type of version to be returned (currently `player` or `platform`)
  1. `callback` - function to be called passing needed version data
- `open_game` - event is triggered when `OPENQST` operator is called in game
  Arguments:
  1. `path` - path to game file
  1. `callback` - function to be called after game data was loaded into engine using `api.openGame`
- `include_game` - event is triggered when `INCLIB` operator is called in game and, when a save is loaded with `api.loadSave`, for every file that was included when the save was made
  Arguments:
  1. `path` - path to library file
  1. `callback` - function to be called after library data was added to the game using `api.includeGame(data)`
- `remove_game` - event is triggered when `FREELIB` operator is called in game, when the game is restarted with `api.restartGame` and when `api.loadSave` starts to restore the included files of a save (the engine removes the locations itself)
  Arguments:
  1. `path` - path to library file (empty string if all included files are removed)
  1. `callback` - function to be called when player is ready with changes
- `save_game` - event is triggered when `SAVEGAME` operator is called in game
  Arguments:
  1. `path` - path where game should be saved (may be empty - it is expected that player asks user to provide this path in such case)
  1. `callback` - function to be called after game state was received using `api.saveGame` and stored at needed path
- `load_save` - event is triggered when `OPENGAME` operator is called in game  
  Arguments:
  1. `path` - path to save (may be empty - it is expected that player asks user to provide this path in such case)
  1. `callback` - function to be called after game state has been loaded using `api.loadSave`
- `is_play` - event is triggered when `ISPLAY` function is called in game
  Arguments:
  1. `path` - path to audio file
  1. `callback` - function to be called with boolean argument indicating whether corresponding audio file is currently playing
- `play_file` - event is triggered when `PLAY` operator is called in game
  Arguments:
  1. `path` - path to audio file
  1. `volume` - current volume (if file is already playing should just change its volume)
  1. `callback` - function to be called when player is ready with changes
- `close_file` - event is triggered when `CLOSE` operator is called in game, when the game is restarted with `api.restartGame` and when `api.loadSave` starts to restore the playing files of a save
  Arguments:
  1. `path` - path to audio file (empty string if all files are closed)
  1. `callback` - function to be called when player is ready with changes
- `system_cmd` - event is triggered when `EXEC` operator is called in game
  Arguments:
  1. `cmd` - command string (depends on player)
  The engine waits for the promise returned by a listener (an `async` listener can call the API or ask the user).
- `init_game` - event is triggered when the game state is initialized: by `api.restartGame` (`isNewGame` is `true`) and by `api.loadSave` after the saved state is restored (`isNewGame` is `false`), before `$ONGLOAD` runs
  Arguments:
  1. `isNewGame` - `true` when the game is started from the beginning
  The engine waits for the promise returned by a listener.
- `error` - event is triggered whenever error has happened while executing QSP code:
  Arguments:
  1. `errorData` - object containing information about error
  Until the next call that executes game code, `api.readVariable*` read the variables the way the
  failed code saw them (its local variables included). A watcher added in that time starts from
  such a value.
- `debug` - when debug mode is on this event will be fired for every executed string, code run by
  the API (`api.execCode` etc.) included
  Arguments:
  1. `debugRecord` - the code of the line and where it executes (`api.getCurrentState()`)
  2. `resume` - function to be executed to resume execution
  The event isn't fired for code run inside another event (a listener calling the API, an API
  call made while a dialog is open): the engine can't wait there. So code the listener runs
  before resuming (e.g. watches) doesn't fire the event again; it doesn't call the variable
  watchers either. If the listener restarts the game, loads a save or goes to another location
  (`GOTO`), the interrupted code ends instead of resuming.