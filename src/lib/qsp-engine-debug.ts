import { QspAPI } from '../contracts/api';
import createQspModule from '../qsplib/public/qsp-engine-debug';

import { QspAPIImpl } from './qsp-api';

export function initDebugQspEngine(
  wasmBinary: ArrayBufferView | ArrayBuffer,
  options?: { seed?: number },
): Promise<QspAPI> {
  return createQspModule({ wasmBinary }).then(
    (moduleWasm) => new QspAPIImpl(moduleWasm, options?.seed),
  );
}
