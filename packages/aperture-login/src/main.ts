#!/usr/bin/env node
import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as Effect from 'effect/Effect';
import * as Command from 'effect/cli/Command';

import packageJson from '../package.json' with { type: 'json' };
import { app } from './cli/app.ts';
import { hostModules } from './config/host-modules.ts';
import { installModuleHost } from './config/module-host.ts';
import { AppLive } from './runtime.ts';
import { reportCause } from './ui/failure.ts';

Effect.gen(function* () {
  yield* installModuleHost(hostModules);
  yield* Command.run(app, { version: packageJson.version });
}).pipe(Effect.tapCause(reportCause), Effect.provide(AppLive), (program) =>
  NodeRuntime.runMain(program, { disableErrorReporting: true }),
);
