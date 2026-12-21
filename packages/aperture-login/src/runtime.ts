import * as NodeCrypto from '@effect/platform-node/NodeCrypto';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Layer from 'effect/Layer';

import { ReportLive } from './ui/ReportLive.ts';
import { UserInputLive } from './ui/UserInputLive.ts';

export const AppLive = UserInputLive.pipe(
  Layer.provideMerge(ReportLive),
  Layer.provideMerge(
    Layer.mergeAll(NodeServices.layer, NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest),
  ),
);
