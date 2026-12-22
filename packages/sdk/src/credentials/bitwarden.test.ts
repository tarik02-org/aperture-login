import * as NodeServices from '@effect/platform-node/NodeServices';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Path from 'effect/Path';
import * as Redacted from 'effect/Redacted';
import * as Sink from 'effect/Sink';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';

import { unattended } from './bitwarden.ts';

interface Account {
  server: string | null;
  signedIn: boolean;
  password: string;
  /** What `bw login` prints on stderr before failing, when it should fail. */
  readonly loginFails?: string;
  /** The password on the server, which `bw sync` brings into the local cache. */
  serverPassword?: string;
  /** Whether `bw sync` fails, or never ends. */
  sync?: 'fails' | 'hangs';
}

interface Call {
  readonly args: ReadonlyArray<string>;
  readonly dataDir: string | undefined;
}

/**
 * A fake `bw`: one account per data directory, as the real one keeps them. Items answer with
 * the account's own password, so a read shows which account it came from.
 */
const fakeBw = (accounts: Map<string | undefined, Account>, calls: Array<Call>) =>
  ChildProcessSpawner.make((command) =>
    Effect.sync(() => {
      if (!ChildProcess.isStandardCommand(command)) {
        throw new Error('the fake bw runs single commands only');
      }
      const standard = command;
      const args = standard.args.map(String);
      const dataDirValue = standard.options.env?.['BITWARDENCLI_APPDATA_DIR'];
      const dataDir = typeof dataDirValue === 'string' ? dataDirValue : undefined;
      calls.push({ args, dataDir });
      const account = accounts.get(dataDir) ?? { server: null, signedIn: false, password: '?' };
      accounts.set(dataDir, account);

      let stdout = '';
      let stderr = '';
      let code = 0;
      const [first, second, third] = args;
      if (first === 'status') {
        stdout = JSON.stringify({
          status: account.signedIn ? 'locked' : 'unauthenticated',
          serverUrl: account.server,
        });
      } else if (first === 'config' && second === 'server') {
        if (account.signedIn) {
          code = 1;
        } else {
          account.server = third ?? null;
        }
      } else if (first === 'login' && account.loginFails !== undefined) {
        stderr = account.loginFails;
        code = 1;
      } else if (first === 'login') {
        account.signedIn = true;
      } else if (first === 'sync' && account.sync === 'fails') {
        stderr = 'connect ECONNREFUSED';
        code = 1;
      } else if (first === 'sync' && account.sync === undefined) {
        account.password = account.serverPassword ?? account.password;
      } else if (first === 'unlock') {
        stdout = `session-for-${dataDir ?? 'default'}`;
      } else if (first === 'get' && second === 'item') {
        stdout = JSON.stringify({ login: { username: 'u', password: account.password } });
      }

      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode:
          first === 'sync' && account.sync === 'hangs'
            ? Effect.never
            : Effect.succeed(ChildProcessSpawner.ExitCode(code)),
        exitStatus: Effect.succeed({ _tag: 'Exited', code: ChildProcessSpawner.ExitCode(code) }),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        stdin: Sink.drain,
        stdout: Stream.make(new TextEncoder().encode(stdout)),
        stderr: Stream.make(new TextEncoder().encode(stderr)),
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void),
      });
    }),
  );

const credentials = {
  clientId: Effect.succeed(Redacted.make('user.0a1b2c3d')),
  clientSecret: Effect.succeed(Redacted.make('Zq8sLk2vRt')),
  password: Effect.succeed(Redacted.make('correct horse battery')),
};

const withFakeBw = (accounts: Map<string | undefined, Account>, calls: Array<Call>) =>
  Layer.mergeAll(
    NodeServices.layer,
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, fakeBw(accounts, calls)),
  );

describe('Bitwarden with several accounts', () => {
  it.effect('keeps each account in its own data directory', () => {
    const accounts = new Map<string | undefined, Account>();
    const calls: Array<Call> = [];
    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const workDir = path.join(root, 'work');
      const personalDir = path.join(root, 'personal');
      accounts.set(workDir, { server: null, signedIn: false, password: 'work-password' });
      accounts.set(personalDir, { server: null, signedIn: false, password: 'personal-password' });

      const work = yield* unattended(credentials, { dataDir: workDir });
      const personal = yield* unattended(credentials, { dataDir: path.join(root, 'personal') });

      expect(Redacted.value(yield* work.secret('item'))).toBe('work-password');
      expect(Redacted.value(yield* personal.secret('item'))).toBe('personal-password');
      expect(new Set(calls.map(({ dataDir }) => dataDir))).toEqual(new Set([workDir, personalDir]));
      expect(yield* fs.exists(workDir)).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(withFakeBw(accounts, calls)));
  });

  it.effect('points a signed-out bw at the account server before signing in', () => {
    const accounts = new Map<string | undefined, Account>([
      [undefined, { server: null, signedIn: false, password: 'eu-password' }],
    ]);
    const calls: Array<Call> = [];
    return Effect.gen(function* () {
      const eu = yield* unattended(credentials, { server: 'https://vault.bitwarden.eu' });
      expect(Redacted.value(yield* eu.secret('item'))).toBe('eu-password');
      const commands = calls.map(({ args }) => args.slice(0, 2).join(' '));
      expect(commands.indexOf('config server')).toBeLessThan(commands.indexOf('login --apikey'));
      expect(accounts.get(undefined)?.server).toBe('https://vault.bitwarden.eu');
    }).pipe(Effect.provide(withFakeBw(accounts, calls)));
  });

  it.effect('refuses a bw signed in to another server, without signing in or unlocking', () => {
    const accounts = new Map<string | undefined, Account>([
      [undefined, { server: null, signedIn: true, password: 'cloud-password' }],
    ]);
    const calls: Array<Call> = [];
    return Effect.gen(function* () {
      const eu = yield* unattended(credentials, { server: 'https://vault.bitwarden.eu/' });
      const error = yield* Effect.flip(eu.secret('item'));
      expect(error.reason).toBe('invalid-configuration');
      expect(calls.map(({ args }) => args[0])).toEqual(['status']);
    }).pipe(Effect.provide(withFakeBw(accounts, calls)));
  });

  it.effect('treats the default cloud as the server of a bw that names none', () => {
    const accounts = new Map<string | undefined, Account>([
      [undefined, { server: null, signedIn: true, password: 'cloud-password' }],
    ]);
    const calls: Array<Call> = [];
    return Effect.gen(function* () {
      const cloud = yield* unattended(credentials, { server: 'https://vault.bitwarden.com' });
      expect(Redacted.value(yield* cloud.secret('item'))).toBe('cloud-password');
    }).pipe(Effect.provide(withFakeBw(accounts, calls)));
  });

  it.effect('keeps what bw said when it fails, with the secrets it was handed masked', () => {
    const accounts = new Map<string | undefined, Account>([
      [
        undefined,
        {
          server: null,
          signedIn: false,
          password: 'p',
          loginFails: 'Invalid client secret "Zq8sLk2vRt" for client id; Server returned 400',
        },
      ],
    ]);
    const calls: Array<Call> = [];
    return Effect.gen(function* () {
      const vault = yield* unattended(credentials);
      const error = yield* Effect.flip(vault.secret('item'));
      expect(error.reason).toBe('command-failed');
      expect(error.detail).toBe(
        'bw login exited with 1: Invalid client secret "<redacted>" for client id; Server returned 400',
      );
      expect(error.message).not.toContain('Server returned');
    }).pipe(Effect.provide(withFakeBw(accounts, calls)));
  });
});

const withVault = <A, E>(
  test: (account: Account) => Effect.Effect<A, E, Layer.Success<ReturnType<typeof withFakeBw>>>,
) => {
  const account: Account = { server: null, signedIn: false, password: 'old' };
  return test(account).pipe(Effect.provide(withFakeBw(new Map([[undefined, account]]), [])));
};

describe('Bitwarden sync', () => {
  /** A vault already read once, whose password then changed on the server. */
  const changedVault = Effect.fnUntraced(function* (
    account: Account,
    location?: Parameters<typeof unattended>[1],
  ) {
    const vault = yield* unattended(credentials, location);
    const read = Effect.map(vault.secret('item'), Redacted.value);
    expect(yield* read).toBe('old');
    account.serverPassword = 'new';
    return { read };
  });

  it.effect('sees a change made elsewhere once the last sync is a minute old', () =>
    withVault((account) =>
      Effect.gen(function* () {
        const { read } = yield* changedVault(account);
        yield* TestClock.adjust('59 seconds');
        expect(yield* read).toBe('old');
        yield* TestClock.adjust('1 second');
        expect(yield* read).toBe('new');
        account.serverPassword = 'newer';
        expect(yield* read).toBe('new');
      }),
    ),
  );

  it.effect('syncs as often as syncEvery says', () =>
    withVault((account) =>
      Effect.gen(function* () {
        const { read } = yield* changedVault(account, { syncEvery: '10 minutes' });
        yield* TestClock.adjust('9 minutes');
        expect(yield* read).toBe('old');
        yield* TestClock.adjust('1 minute');
        expect(yield* read).toBe('new');
      }),
    ),
  );

  it.effect('reads the last synced copy when a later sync fails, and tries again', () =>
    withVault((account) =>
      Effect.gen(function* () {
        const { read } = yield* changedVault(account);
        account.sync = 'fails';
        yield* TestClock.adjust('1 minute');
        expect(yield* read).toBe('old');
        delete account.sync;
        yield* TestClock.adjust('1 minute');
        expect(yield* read).toBe('new');
      }),
    ),
  );

  it.effect('gives up on a later sync that hangs', () =>
    withVault((account) =>
      Effect.gen(function* () {
        const { read } = yield* changedVault(account);
        account.sync = 'hangs';
        yield* TestClock.adjust('1 minute');
        const reading = yield* Effect.forkChild(read);
        yield* TestClock.adjust('30 seconds');
        expect(yield* Fiber.join(reading)).toBe('old');
      }),
    ),
  );
});
