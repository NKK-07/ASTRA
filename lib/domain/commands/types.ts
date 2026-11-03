// What a command is. Commands are the only way to change the database. See docs/plan.md section 2.4.
import type { ActorRef } from "../stamp";
import type { Db, ISODateTime } from "../types";

/**
 * Everything a command may know besides its input. `actor` is null before anyone is signed in (bootstrap,
 * registration, sign-in): those commands name the account they act for with appendAudit's `actorOverride`.
 */
export interface Ctx { now: ISODateTime; actor: ActorRef | null }

/**
 * Pure and synchronous. Mutates the immer draft, may throw DomainError, returns a JSON-serialisable result (for
 * example the id it created). Never returns the draft or part of it: an immer recipe's return value would replace the state.
 * The input is plain JSON: no File, Blob, Date, Map or undefined inside arrays.
 */
export type Command<I, R = void> = (draft: Db, ctx: Ctx, input: I) => R;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyCommand = Command<any, any>;
export type CommandMap = Record<string, AnyCommand>;

export type InputIn<M extends CommandMap, N extends keyof M> = Parameters<M[N]>[2];
export type ResultIn<M extends CommandMap, N extends keyof M> = ReturnType<M[N]>;
