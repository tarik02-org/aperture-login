import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Path from 'effect/Path';
import * as Predicate from 'effect/Predicate';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';

import { CredentialError } from './error.ts';
import { toolOutput } from './tool-output.ts';
import { currentCode } from './totp.ts';
import type { LoginSource, SecretSource } from './type.ts';

const Login = Schema.Struct({
  username: Schema.NonEmptyString,
  password: Schema.NonEmptyString,
  // An otpauth:// URI or a base32 seed.
  totp: Schema.optional(Schema.NonEmptyString),
});

// The decrypted document stays opaque until a path inside it is read.
const decodeDocument = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const decodeLogin = Schema.decodeUnknownEffect(Login);
const decodeSecret = Schema.decodeUnknownEffect(Schema.NonEmptyString);

// sops exit codes (sops/cmd/sops/codes).
const couldNotReadInputFile = 2;
// Also returned for a path that does not exist.
const noFileSpecified = 100;
const couldNotRetrieveKey = 128;

/**
 * A location inside the decrypted document: `'aperture.token'`, or segments when a key
 * contains a dot: `['accounts', 'someone@example.com']`.
 */
export type ValuePath = string | ReadonlyArray<string>;

export interface Provider {
  /** An object with `username`, `password`, and optional `totp`. */
  readonly login: (path: ValuePath) => LoginSource;
  /** A string value. */
  readonly secret: (path: ValuePath) => SecretSource;
}

/** A provider in context, for helpers shared across a config's entries: `yield* Sops.Sops`. */
export class Sops extends Context.Service<Sops, Provider>()('aperture-login/Sops') {}

const segmentsOf = (path: ValuePath): ReadonlyArray<string> =>
  typeof path === 'string' ? path.split('.') : path;

const failure = (
  reference: string,
  reason: CredentialError['reason'],
  cause?: CredentialError['cause'],
  detail?: string,
) =>
  new CredentialError({
    provider: 'SOPS',
    reference,
    reason,
    ...(cause !== undefined && { cause }),
    ...(detail !== undefined && detail !== '' && { detail }),
  });

const makeSops = Effect.fn('Sops.make')(function* (file: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const decrypt = Effect.fn('Sops.decrypt')(
    function* () {
      const handle = yield* spawner
        .spawn(ChildProcess.make('sops', ['decrypt', '--output-type', 'json', file]))
        .pipe(
          Effect.catchTag('PlatformError', (cause) =>
            Effect.fail(failure(file, 'unavailable', cause)),
          ),
        );
      const [output, errors] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(handle.stdout)),
          Stream.mkString(Stream.decodeText(handle.stderr)),
        ],
        { concurrency: 2 },
      );
      const exitCode = yield* handle.exitCode;
      // sops says why on stderr: which key it tried, which file it could not read.
      const detail = toolOutput(
        `sops exited with ${exitCode}: ${errors.trim() === '' ? 'no output' : errors}`,
      );
      if (exitCode === couldNotReadInputFile || exitCode === noFileSpecified) {
        return yield* failure(file, 'not-found', undefined, detail);
      }
      if (exitCode === couldNotRetrieveKey) {
        return yield* failure(file, 'locked', undefined, detail);
      }
      if (exitCode !== 0) {
        return yield* failure(file, 'command-failed', undefined, detail);
      }
      return yield* decodeDocument(output).pipe(
        Effect.catchTag('SchemaError', (cause) =>
          Effect.fail(failure(file, 'invalid-response', cause)),
        ),
      );
    },
    (effect) =>
      effect.pipe(
        Effect.catchTag('PlatformError', (cause) =>
          Effect.fail(failure(file, 'command-failed', cause)),
        ),
        Effect.scoped,
      ),
  );

  // One decryption per file; concurrent lookups share it.
  const document = yield* Effect.cached(decrypt());

  const read = Effect.fn('Sops.read')(function* (segments: ReadonlyArray<string>) {
    let value = yield* document;
    for (const key of segments) {
      if (!Predicate.hasProperty(value, key)) {
        return yield* failure(segments.join('.'), 'missing-field');
      }
      value = value[key];
    }
    return value;
  });

  const login = Effect.fn('Sops.login')(function* (path: ValuePath) {
    const segments = segmentsOf(path);
    const reference = segments.join('.');
    const account = yield* decodeLogin(yield* read(segments)).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure(reference, 'missing-field', cause)),
      ),
    );
    const totp = account.totp;
    return {
      username: account.username,
      password: Redacted.make(account.password),
      oneTimeCode:
        totp === undefined
          ? Effect.fail(failure(`${reference}.totp`, 'missing-field'))
          : currentCode('SOPS', reference, totp),
    };
  });

  const secret = Effect.fn('Sops.secret')(function* (path: ValuePath) {
    const segments = segmentsOf(path);
    const value = yield* decodeSecret(yield* read(segments)).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure(segments.join('.'), 'missing-field', cause)),
      ),
    );
    return Redacted.make(value);
  });

  return Sops.of({ login, secret });
});

/**
 * A SOPS-encrypted file, decrypted with the `sops` CLI on first use. Pass
 * `new URL('./secrets.sops.yaml', import.meta.url)` to resolve next to the config; a
 * string path resolves against the working directory.
 */
export const fromFile = Effect.fn('Sops.fromFile')(function* (file: string | URL) {
  if (typeof file === 'string') {
    return yield* makeSops(file);
  }
  const path = yield* Path.Path;
  const filePath = yield* path.fromFileUrl(file).pipe(
    // Only file: URLs name a file.
    Effect.catchTag('BadArgument', (cause) =>
      Effect.fail(failure(file.href, 'not-found', cause, cause.message)),
    ),
  );
  return yield* makeSops(filePath);
});
