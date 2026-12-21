// Cubicle SDK client factory (injectable for tests).

import { Cubicle, type CubicleOptions } from "@cubicle-hq/sdk";

/** Minimal subset of the Cubicle SDK used by this plugin (makes unit testing straightforward). */
export type CubicleClient = Pick<Cubicle, "me" | "boxes">;

/** Factory creating a Cubicle client for a single operation. */
export type CubicleClientFactory = (options: CubicleOptions) => CubicleClient;

/** Default production factory backed by `@cubicle-hq/sdk`. */
export const defaultClientFactory: CubicleClientFactory = (options) => new Cubicle(options);
