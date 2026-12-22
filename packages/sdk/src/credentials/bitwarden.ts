import * as Clock from 'effect/Clock';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Duration from 'effect/Duration';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';
import * as Stdio from 'effect/Stdio';
import * as Stream from 'effect/Stream';
import * as Base64 from 'effect/encoding/Base64';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';

import { CredentialError } from './error.ts';
import { toolOutput } from './tool-output.ts';
import type { AutofillSource, OriginRule } from '../autofill/autofill.ts';
import type { LoginSource, SecretSource } from './type.ts';

const Status = Schema.Struct({
  status: Schema.Literals(['unauthenticated', 'locked', 'unlocked']),
  // Bitwarden's own cloud when null.
  serverUrl: Schema.optional(Schema.NullOr(Schema.String)),
});

const bitwardenCloud = 'https://vault.bitwarden.com';
const sameServer = (left: string, right: string) =>
  left.replace(/\/+$/u, '').toLowerCase() === right.replace(/\/+$/u, '').toLowerCase();

const Item = Schema.Struct({
  login: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        username: Schema.optional(Schema.NullOr(Schema.String)),
        password: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  fields: Schema.optional(
    Schema.NullOr(
      Schema.Array(
        Schema.Struct({
          name: Schema.optional(Schema.NullOr(Schema.String)),
          value: Schema.optional(Schema.NullOr(Schema.String)),
        }),
      ),
    ),
  ),
});

const OneTimeCode = Schema.String.check(Schema.isPattern(/^\d{6,8}$/u));

// What `bw list items` says about each item, secrets left undecoded.
const ListedItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  folderId: Schema.optional(Schema.NullOr(Schema.String)),
  collectionIds: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  login: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        uris: Schema.optional(
          Schema.NullOr(
            Schema.Array(
              Schema.Struct({
                uri: Schema.optional(Schema.NullOr(Schema.String)),
                match: Schema.optional(Schema.NullOr(Schema.Int)),
              }),
            ),
          ),
        ),
        totp: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  fields: Schema.optional(
    Schema.NullOr(
      Schema.Array(
        Schema.Struct({
          name: Schema.optional(Schema.NullOr(Schema.String)),
          value: Schema.optional(Schema.NullOr(Schema.String)),
          type: Schema.Int,
        }),
      ),
    ),
  ),
});

const Named = Schema.Struct({ id: Schema.NullOr(Schema.String), name: Schema.String });

const decodeListedItems = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(ListedItem)),
);
const decodeNamed = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Named)));

// Bitwarden's URI match types, by their numbers in the item; a missing one means its default, `domain`.
const uriMatches: ReadonlyArray<OriginRule['match']> = [
  'domain',
  'host',
  'starts-with',
  'exact',
  'regex',
  'never',
];

// Field types: 0 text, 1 hidden, 2 boolean, 3 linked. Hidden ones hold secrets.
const plainFieldTypes = new Set([0, 2]);

/** What a selector sees of an item: never its secrets. */
export interface ItemInfo {
  readonly id: string;
  readonly name: string;
  readonly folder: string | null;
  readonly collections: ReadonlyArray<string>;
  readonly fields: Readonly<Record<string, string>>;
}

/** Picks the items offered for autofill. Any function of the item works, besides the ones below. */
export type ItemSelector = (item: ItemInfo) => boolean;

/** Items in the folder named `name`. */
export const folder =
  (name: string): ItemSelector =>
  (item) =>
    item.folder === name;

/** Items in the collection named `name`. */
export const collection =
  (name: string): ItemSelector =>
  (item) =>
    item.collections.includes(name);

/** Items with the plain-text custom field `name`, equal to `value` when one is given. */
export const field =
  (name: string, value?: string): ItemSelector =>
  (item) =>
    value === undefined ? item.fields[name] !== undefined : item.fields[name] === value;

/** Items every selector picks. */
export const all =
  (...selectors: ReadonlyArray<ItemSelector>): ItemSelector =>
  (item) =>
    selectors.every((selector) => selector(item));

/** Items any selector picks. */
export const any =
  (...selectors: ReadonlyArray<ItemSelector>): ItemSelector =>
  (item) =>
    selectors.some((selector) => selector(item));

// The whole item, so an edit writes back every field it does not change.
const EditableItem = Schema.StructWithRest(
  Schema.Struct({
    id: Schema.String,
    login: Schema.StructWithRest(
      Schema.Struct({ password: Schema.optional(Schema.NullOr(Schema.String)) }),
      [Schema.Record(Schema.String, Schema.Unknown)],
    ),
    passwordHistory: Schema.optional(Schema.NullOr(Schema.Array(Schema.Unknown))),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
);

const decodeStatus = Schema.decodeUnknownEffect(Schema.fromJsonString(Status));
const decodeItem = Schema.decodeUnknownEffect(Schema.fromJsonString(Item));
const decodeOneTimeCode = Schema.decodeUnknownEffect(OneTimeCode);
const decodeEditableItem = Schema.decodeUnknownEffect(Schema.fromJsonString(EditableItem));
const encodeEditableItem = Schema.encodeEffect(Schema.fromJsonString(EditableItem));

export interface Provider {
  /** The item's login username, password, and TOTP. */
  readonly login: (item: string) => LoginSource;
  /** The item's login password, or the custom field named `field`. */
  readonly secret: (item: string, options?: SecretOptions) => SecretSource;
  /** The items `selector` picks, offered for autofill on their URIs. */
  readonly items: (selector: ItemSelector) => AutofillSource;
}

/** A provider in context, for helpers shared across a config's entries: `yield* Bitwarden.Bitwarden`. */
export class Bitwarden extends Context.Service<Bitwarden, Provider>()('aperture-login/Bitwarden') {}

export interface SecretOptions {
  readonly field: string;
}

/**
 * What signs the vault in without a person: a personal API key (Settings → Security → Keys) logs
 * in, and the master password unlocks. Usually read from another provider, e.g. SOPS.
 */
export interface Unattended {
  readonly clientId: SecretSource;
  readonly clientSecret: SecretSource;
  readonly password: SecretSource;
}

/** Which account's vault, for configs that use more than one Bitwarden account, and how fresh. */
export interface Location {
  /**
   * Where `bw` keeps this account's sign-in and cache. `bw` holds one account per directory, so
   * each account needs its own; a `URL` such as `new URL('./.bw-work', import.meta.url)` resolves
   * next to the config. Left out, `bw`'s default directory.
   */
  readonly dataDir?: string | URL;
  /** The account's server, for a self-hosted or EU vault, e.g. `'https://vault.bitwarden.eu'`. */
  readonly server?: string;
  /**
   * How old `bw`'s local copy of the vault may get before a read syncs it first, so a process that
   * keeps running sees edits made in other clients. Defaults to `'1 minute'`.
   */
  readonly syncEvery?: Duration.Input;
}

export interface Options extends Location {
  /** Session key of an unlocked vault. Without one, the vault is unlocked on first use. */
  readonly session?: Redacted.Redacted;
  /** Whether to run `bw unlock`/`bw login` interactively when stdin is a terminal; defaults to true. */
  readonly prompt?: boolean;
  /** Signs in and unlocks without a prompt; tried before prompting. */
  readonly unattended?: Unattended;
}

interface RunOptions {
  readonly session: Option.Option<Redacted.Redacted>;
  /** Passed through the environment, never argv, which any process on the host can read. */
  readonly secretEnv?: Readonly<Record<string, Redacted.Redacted>>;
  /** Piped to stdin: like the environment, it stays out of argv. */
  readonly input?: Redacted.Redacted;
}

const failure = (
  reference: string,
  reason: CredentialError['reason'],
  cause?: CredentialError['cause'],
  detail?: string,
) =>
  new CredentialError({
    provider: 'Bitwarden',
    reference,
    reason,
    ...(cause !== undefined && { cause }),
    ...(detail !== undefined && detail !== '' && { detail }),
  });

const isMissing = (value: string | null | undefined): value is null | undefined | '' =>
  value === undefined || value === null || value === '';

const makeBitwarden = Effect.fn('Bitwarden.make')(function* (
  initialSession: Option.Option<Redacted.Redacted>,
  prompt: boolean,
  unattended: Unattended | undefined,
  location: Location,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const dataDir =
    location.dataDir === undefined
      ? undefined
      : typeof location.dataDir === 'string'
        ? path.resolve(location.dataDir)
        : yield* path
            .fromFileUrl(location.dataDir)
            .pipe(
              Effect.catchTag('BadArgument', (cause) =>
                Effect.fail(
                  failure('vault', 'invalid-configuration', cause, `dataDir: ${cause.message}`),
                ),
              ),
            );
  if (dataDir !== undefined) {
    yield* fs
      .makeDirectory(dataDir, { recursive: true })
      .pipe(
        Effect.catchTag('PlatformError', (cause) =>
          Effect.fail(failure('vault', 'invalid-configuration', cause)),
        ),
      );
  }
  // Every `bw` this provider runs uses its own account's directory.
  const accountEnv = dataDir === undefined ? {} : { BITWARDENCLI_APPDATA_DIR: dataDir };
  const stdio = yield* Stdio.Stdio;
  // One unlock per provider: concurrent lookups wait for the first one, and only a
  // successful unlock is kept, so a mistyped password can be retried by the next lookup.
  const sessionLock = yield* Semaphore.make(1);
  const unlockedSession = yield* Ref.make(Option.none<Redacted.Redacted>());
  const syncEvery = Duration.toMillis(location.syncEvery ?? '1 minute');
  const lastSync = yield* Ref.make(0);

  const run = Effect.fn('Bitwarden.run')(
    function* (reference: string, args: ReadonlyArray<string>, options: RunOptions) {
      const handle = yield* spawner
        .spawn(
          ChildProcess.make('bw', args, {
            extendEnv: true,
            ...(options.input !== undefined && {
              stdin: Stream.make(new TextEncoder().encode(Redacted.value(options.input))),
            }),
            env: {
              ...accountEnv,
              BW_NOINTERACTION: 'true',
              ...(Option.isSome(options.session) && {
                BW_SESSION: Redacted.value(options.session.value),
              }),
              ...Object.fromEntries(
                Object.entries(options.secretEnv ?? {}).map(([name, value]) => [
                  name,
                  Redacted.value(value),
                ]),
              ),
            },
          }),
        )
        .pipe(
          Effect.catchTag('PlatformError', (cause) =>
            Effect.fail(failure(reference, 'unavailable', cause)),
          ),
        );
      const [stdout, stderr] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(handle.stdout)),
          Stream.mkString(Stream.decodeText(handle.stderr)),
        ],
        { concurrency: 2 },
      );
      const exitCode = yield* handle.exitCode;
      if (exitCode === 0) {
        return stdout;
      }

      // What bw said goes into the error's detail, with what this run handed it masked.
      const secrets = [
        ...Option.toArray(options.session),
        ...Object.values(options.secretEnv ?? {}),
        ...(options.input === undefined ? [] : [options.input]),
      ];
      const detail = toolOutput(
        `bw ${args[0] ?? ''} exited with ${exitCode}: ${stderr.trim() === '' ? 'no output' : stderr}`,
        secrets,
      );
      // bw reports these as plain text on stderr.
      if (stderr.includes('Not found.')) {
        return yield* failure(reference, 'not-found', undefined, detail);
      }
      if (stderr.includes('More than one result was found')) {
        return yield* failure(reference, 'ambiguous', undefined, detail);
      }
      if (stderr.includes('You are not logged in.')) {
        return yield* failure(reference, 'unauthenticated', undefined, detail);
      }
      if (stderr.includes('Vault is locked.')) {
        return yield* failure(reference, 'locked', undefined, detail);
      }
      return yield* failure(reference, 'command-failed', undefined, detail);
    },
    (effect, reference) =>
      effect.pipe(
        Effect.catchTag('PlatformError', (cause) =>
          Effect.fail(failure(reference, 'command-failed', cause)),
        ),
        Effect.scoped,
      ),
  );

  // Runs `bw unlock --raw` or `bw login --raw` with the user's terminal, keeping the
  // session key printed on stdout. bw writes its prompts to stderr.
  const authenticate = Effect.fn('Bitwarden.authenticate')(
    function* (command: 'unlock' | 'login') {
      const reason = command === 'unlock' ? 'locked' : 'unauthenticated';
      const interactive =
        prompt && (yield* stdio.stdinIsTerminal) && (yield* stdio.stderrIsTerminal);
      if (!interactive) {
        return yield* failure('vault', reason);
      }

      const handle = yield* spawner
        .spawn(
          ChildProcess.make('bw', [command, '--raw'], {
            extendEnv: true,
            env: accountEnv,
            stdin: 'inherit',
            stderr: 'inherit',
          }),
        )
        .pipe(
          Effect.catchTag('PlatformError', (cause) =>
            Effect.fail(failure('vault', 'unavailable', cause)),
          ),
        );
      const output = yield* Stream.mkString(Stream.decodeText(handle.stdout));
      const exitCode = yield* handle.exitCode;
      const session = output.trim();
      if (exitCode !== 0 || session === '') {
        // Its prompts and errors went to the person's terminal; only the exit code is left here.
        return yield* failure('vault', reason, undefined, `bw ${command} exited with ${exitCode}`);
      }
      return Redacted.make(session);
    },
    (effect) =>
      effect.pipe(
        Effect.catchTag('PlatformError', (cause) =>
          Effect.fail(failure('vault', 'command-failed', cause)),
        ),
        Effect.scoped,
      ),
  );

  const authenticateUnattended = Effect.fn('Bitwarden.authenticateUnattended')(function* (
    credentials: Unattended,
    loggedIn: boolean,
  ) {
    if (!loggedIn) {
      yield* run('vault', ['login', '--apikey'], {
        session: Option.none(),
        secretEnv: {
          BW_CLIENTID: yield* credentials.clientId,
          BW_CLIENTSECRET: yield* credentials.clientSecret,
        },
      });
    }

    const output = yield* run('vault', ['unlock', '--passwordenv', 'BW_PASSWORD', '--raw'], {
      session: Option.none(),
      secretEnv: { BW_PASSWORD: yield* credentials.password },
    });
    const session = output.trim();
    if (session === '') {
      return yield* failure('vault', 'locked');
    }
    return Redacted.make(session);
  });

  const resolveSession = Effect.gen(function* () {
    const output = yield* run('vault', ['status'], { session: initialSession });
    const { status, serverUrl } = yield* decodeStatus(output).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure('vault', 'invalid-response', cause)),
      ),
    );
    if (location.server !== undefined) {
      if (status === 'unauthenticated') {
        // Only a signed-out `bw` can change servers; the sign-in below then goes to this one.
        yield* run('vault', ['config', 'server', location.server], { session: Option.none() });
      } else if (!sameServer(serverUrl ?? bitwardenCloud, location.server)) {
        return yield* failure('vault', 'invalid-configuration');
      }
    }
    if (status === 'unlocked' && Option.isSome(initialSession)) {
      return initialSession.value;
    }
    if (unattended !== undefined) {
      return yield* authenticateUnattended(unattended, status !== 'unauthenticated');
    }
    return yield* authenticate(status === 'unauthenticated' ? 'login' : 'unlock');
  });

  // Reads come from the CLI's local cache, which misses edits made in other clients.
  const sync = (active: Redacted.Redacted) =>
    run('vault', ['sync'], { session: Option.some(active) });

  const markSynced = Effect.flatMap(Clock.currentTimeMillis, (now) => Ref.set(lastSync, now));

  // The local copy still answers when the server does not, so a failed sync only delays edits
  // until the next one.
  const resync = (active: Redacted.Redacted) =>
    sync(active).pipe(
      Effect.timeout('30 seconds'),
      Effect.catchTag(['CredentialError', 'TimeoutError'], (error) =>
        Effect.logWarning('bitwarden sync failed; reading the last synced copy').pipe(
          Effect.annotateLogs({
            reason: error.message,
            ...(error._tag === 'CredentialError' &&
              error.detail !== undefined && { detail: error.detail }),
          }),
        ),
      ),
      Effect.andThen(markSynced),
    );

  /** The unlocked vault's session key, with the local copy at most `syncEvery` old. */
  const session = sessionLock.withPermit(
    Effect.gen(function* () {
      const cached = yield* Ref.get(unlockedSession);
      if (Option.isSome(cached)) {
        const age = (yield* Clock.currentTimeMillis) - (yield* Ref.get(lastSync));
        if (age >= syncEvery) {
          yield* resync(cached.value);
        }
        return cached.value;
      }
      const resolved = yield* resolveSession;
      yield* sync(resolved);
      yield* markSynced;
      yield* Ref.set(unlockedSession, Option.some(resolved));
      return resolved;
    }),
  );

  const getItem = Effect.fn('Bitwarden.getItem')(function* (item: string) {
    const output = yield* run(item, ['get', 'item', item], {
      session: Option.some(yield* session),
    });
    return yield* decodeItem(output).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure(item, 'invalid-response', cause)),
      ),
    );
  });

  const getOneTimeCode = Effect.fn('Bitwarden.getOneTimeCode')(function* (item: string) {
    const output = yield* run(item, ['get', 'totp', item], {
      session: Option.some(yield* session),
    });
    return yield* decodeOneTimeCode(output.trim()).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure(item, 'invalid-response', cause)),
      ),
    );
  });

  // Moves the current password into the item's password history, so a rotation that fails
  // after this point can still be undone from the vault.
  const replacePassword = Effect.fn('Bitwarden.replacePassword')(function* (
    item: string,
    password: Redacted.Redacted,
  ) {
    const activeSession = Option.some(yield* session);
    const output = yield* run(item, ['get', 'item', item], { session: activeSession });
    const record = yield* decodeEditableItem(output).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure(item, 'invalid-response', cause)),
      ),
    );
    const previous = record.login.password;
    const now = yield* DateTime.now;
    const updated = yield* encodeEditableItem({
      ...record,
      login: { ...record.login, password: Redacted.value(password) },
      passwordHistory: [
        ...(isMissing(previous)
          ? []
          : [{ lastUsedDate: DateTime.formatIso(now), password: previous }]),
        ...(record.passwordHistory ?? []),
      ],
    }).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure(item, 'invalid-response', cause)),
      ),
    );
    // `bw edit` takes the item as base64-encoded JSON, the format `bw encode` produces.
    yield* run(item, ['edit', 'item', record.id], {
      session: activeSession,
      input: Redacted.make(Base64.encode(updated)),
    });
  });

  const login = Effect.fn('Bitwarden.login')(function* (item: string) {
    const record = yield* getItem(item);
    const username = record.login?.username;
    const password = record.login?.password;
    if (isMissing(username) || isMissing(password)) {
      return yield* failure(item, 'missing-field');
    }
    return {
      username,
      password: Redacted.make(password),
      oneTimeCode: getOneTimeCode(item),
      replacePassword: (next: Redacted.Redacted) => replacePassword(item, next),
    };
  });

  const secret = Effect.fn('Bitwarden.secret')(function* (item: string, options?: SecretOptions) {
    const record = yield* getItem(item);
    const value =
      options === undefined
        ? record.login?.password
        : record.fields?.find((entry) => entry.name === options.field)?.value;
    if (isMissing(value)) {
      return yield* failure(item, 'missing-field');
    }
    return Redacted.make(value);
  });

  const listNames = (kind: 'folders' | 'collections') =>
    Effect.gen(function* () {
      const output = yield* run(kind, ['list', kind], { session: Option.some(yield* session) });
      const named = yield* decodeNamed(output).pipe(
        Effect.catchTag('SchemaError', (cause) =>
          Effect.fail(failure(kind, 'invalid-response', cause)),
        ),
      );
      return new Map(named.flatMap(({ id, name }) => (id === null ? [] : [[id, name] as const])));
    });

  const items = Effect.fn('Bitwarden.items')(function* (selector: ItemSelector) {
    const output = yield* run('items', ['list', 'items'], { session: Option.some(yield* session) });
    const listed = yield* decodeListedItems(output).pipe(
      Effect.catchTag('SchemaError', (cause) =>
        Effect.fail(failure('items', 'invalid-response', cause)),
      ),
    );
    const [folders, collections] = yield* Effect.all([
      listNames('folders'),
      listNames('collections'),
    ]);
    return listed.flatMap((item) => {
      const info: ItemInfo = {
        id: item.id,
        name: item.name,
        folder: item.folderId == null ? null : (folders.get(item.folderId) ?? null),
        collections: (item.collectionIds ?? []).flatMap((id) => {
          const name = collections.get(id);
          return name === undefined ? [] : [name];
        }),
        fields: Object.fromEntries(
          (item.fields ?? []).flatMap(({ name, value, type }) =>
            plainFieldTypes.has(type) && !isMissing(name) && value != null
              ? [[name, value] as const]
              : [],
          ),
        ),
      };
      if (item.login == null || !selector(info)) {
        return [];
      }
      return [
        {
          ...info,
          origins: (item.login.uris ?? []).flatMap(({ uri, match }) =>
            isMissing(uri) ? [] : [{ uri, match: uriMatches[match ?? 0] ?? 'never' }],
          ),
          hasOneTimeCode: !isMissing(item.login.totp),
          credentials: login(item.id),
        },
      ];
    });
  });

  return Bitwarden.of({ login, secret, items });
});

/** A Bitwarden CLI provider with an explicit session and prompt policy. */
export const make = (options: Options) =>
  makeBitwarden(
    Option.fromUndefinedOr(options.session),
    options.prompt ?? true,
    options.unattended,
    options,
  );

/** A Bitwarden CLI provider that signs itself in and unlocks with `credentials`, never prompting. */
export const unattended = (credentials: Unattended, location: Location = {}) =>
  makeBitwarden(Option.none(), false, credentials, location);

/** A Bitwarden CLI provider using `BW_SESSION` when set, prompting to unlock otherwise. */
export const fromEnv = Effect.fn('Bitwarden.fromEnv')(function* (location: Location = {}) {
  const session = yield* Config.option(Config.Redacted('BW_SESSION'));
  return yield* makeBitwarden(session, true, undefined, location);
});
