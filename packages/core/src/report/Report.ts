import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';

/**
 * What the CLI tells the person running it. Progress goes to stderr and results to stdout, so
 * piping a command's output keeps only its result.
 */
export class Report extends Context.Service<
  Report,
  {
    readonly progress: (text?: string) => Effect.Effect<void>;
    readonly entryHeading: (title: string, subtitle: string) => Effect.Effect<void>;
    readonly note: (text: string) => Effect.Effect<void>;
    readonly success: (text: string) => Effect.Effect<void>;
    readonly failure: (text: string) => Effect.Effect<void>;
    readonly warning: (text: string) => Effect.Effect<void>;
    /** Runs `effect` behind a live line with its elapsed time, then replaces it with the outcome. */
    readonly step: <A, E, R>(
      label: string,
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E, R>;
    /** Hides the live line while `effect` talks to the user, then resumes it. */
    readonly pauseProgress: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
    /** One line of the command's result, on stdout. */
    readonly result: (text: string) => Effect.Effect<void>;
    readonly table: (
      head: ReadonlyArray<string>,
      rows: ReadonlyArray<ReadonlyArray<string>>,
    ) => Effect.Effect<void>;
  }
>()('aperture-login/ui/Report') {}
