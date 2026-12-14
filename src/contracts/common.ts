export type {
  QspErrorData,
  QspLineInfo,
  QspListItem,
  QspObjectItem,
} from '../qsplib/public/qsp-wasm-module';

export enum QspPanel {
  MAIN = 1,
  VARS = 2,
  ACTS = 4,
  OBJS = 8,
  INPUT = 16,
  VIEW = 32,
}

// Where the engine executes code
export interface QspExecutionState {
  loc: string; // location of the line, '' if none
  actIndex: number; // base action of the line, -1 if none
  line: number; // line of the location / action code, or the one other code runs from (0 if none)
  localLine: number; // line in the code run by DYNAMIC, DYNEVAL, the host etc., 0 for location code
}

export interface DebugRecord extends QspExecutionState {
  code: string;
}
