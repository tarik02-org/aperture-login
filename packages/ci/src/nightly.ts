import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { replacePrerelease, repoFromEnv } from './github.ts';
import { cliVersion, commit, setOutputs } from './workflow.ts';

/** `x.y.z-nightly.<yyyymmdd>.<sha7>` for the workflow's commit, as the `version` output. */
export const nightlyVersion = Effect.gen(function* () {
  const date = DateTime.formatIsoDate(yield* DateTime.now).replaceAll('-', '');
  const sha = (yield* commit).slice(0, 7);
  yield* setOutputs({ version: `${yield* cliVersion}-nightly.${date}.${sha}` });
});

/** Moves the `nightly` tag and prerelease to this commit and replaces its assets with `out/*`. */
export const publishNightly = Effect.fn('publishNightly')(function* (version: string) {
  const target = yield* repoFromEnv;
  const sha = yield* commit;
  yield* replacePrerelease(target, 'nightly', sha, {
    name: `Nightly (${version})`,
    body: [
      `Built from ${sha.slice(0, 7)} as ${version}.`,
      '',
      `- **mise:** \`mise use github:${target.repository}@nightly\``,
    ].join('\n'),
  });
});
