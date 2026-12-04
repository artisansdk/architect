import type { Adapter } from "../../store/adapters/contract"
import type { FeatureUpdate } from "../contracts/can-set-many-features-for-scopes"
import type { CanSyncFeatures } from "../contracts/can-sync-features"
import type { DefinesFeaturesExternally } from "../contracts/defines-features-externally"
import { type FeatureList, toFeatureValues } from "../contracts/extracts-features"
import type { HasFlushableCache } from "../contracts/has-flushable-cache"
import { serializeScope } from "../scope"
import StoreDriver from "./store"

/**
 * Fetches a scope's server-owned features, e.g. `() => fetch("/features").then((r) => r.json())`.
 */
export type Fetcher = (scope: unknown) => Promise<FeatureList>

/**
 * Saves values decided on the client, e.g. `(updates) => Http.post("/features", { updates })`.
 */
export type Saver = (updates: FeatureUpdate[]) => Promise<void>

/**
 * A store driver whose server-owned features come from an endpoint (e.g. Laravel Pennant's
 * `Feature::for($user)->all()`). Each scope is fetched once per session, before its first check;
 * sent values overwrite stored ones, and stored features the server stops sending read `false`
 * unless defined locally. When the fetch fails, stored and local values are used and the next check retries.
 * `flushCache()` refetches.
 *
 * With a `saver`, values decided on the client go back to the server: a first resolution is saved without
 * delaying the check (a failed save is an unhandled rejection), and `activate()`, `deactivate()` and `setAll()`
 * wait for the save. Values from the server, by fetch or `sync()`, are never saved back. Without a `saver`,
 * local writes stay on the device and the next fetch overwrites them.
 */
export default class RemoteDriver
    extends StoreDriver
    implements CanSyncFeatures, DefinesFeaturesExternally, HasFlushableCache
{
    protected fetched = new Map<string, Promise<Record<string, unknown> | null>>()

    constructor(
        store: Adapter,
        protected fetcher: Fetcher,
        protected saver?: Saver,
    ) {
        super(store)
    }

    async definedFeaturesForScope(scope: unknown): Promise<string[]> {
        return [...new Set([...this.defined(), ...Object.keys((await this.remote(scope)) ?? {})])]
    }

    flushCache(): void {
        this.fetched.clear()
    }

    async set(feature: string, scope: unknown, value: unknown): Promise<void> {
        await super.set(feature, scope, value)
        await this.save([{ feature, scope, value }])
    }

    async setAll(features: FeatureUpdate[]): Promise<void> {
        await this.sync(features)
        await this.save(features)
    }

    /**
     * Send client writes to the saver. The `null` scope (signed out) stays on the device.
     */
    protected async save(features: FeatureUpdate[]): Promise<void> {
        const updates = features.filter(({ scope }) => scope !== null)
        if (this.saver && updates.length) await this.saver(updates)
    }

    async sync(features: FeatureUpdate[]): Promise<void> {
        for (const { feature, scope, value } of features) await super.set(feature, scope, value)
    }

    protected async resolve(feature: string, scope: unknown, key: string): Promise<unknown> {
        const values = await this.remote(scope)
        if (values && !Object.hasOwn(values, feature) && !this.definitions.has(feature)) {
            await this.store.delete(key)
            return false
        }
        // Only a resolver running on the client decides something the server doesn't know yet.
        const decided = this.saver && scope !== null && this.definitions.has(feature) && !(await this.store.has(key))
        const value = await super.resolve(feature, scope, key)
        if (decided) void this.saver?.([{ feature, scope, value }])
        return value
    }

    /**
     * The scope's server features, fetched and stored once; `null` when the fetch failed.
     */
    protected remote(scope: unknown): Promise<Record<string, unknown> | null> {
        const id = serializeScope(scope)
        let pending = this.fetched.get(id)
        if (!pending) {
            const attempt: Promise<Record<string, unknown> | null> = this.pull(scope).catch(() => {
                if (this.fetched.get(id) === attempt) this.fetched.delete(id)
                return null
            })
            pending = attempt
            this.fetched.set(id, pending)
        }
        return pending
    }

    protected async pull(scope: unknown): Promise<Record<string, unknown>> {
        const values = toFeatureValues(await this.fetcher(scope))
        for (const [feature, value] of Object.entries(values)) await this.store.set(this.key(feature, scope), value)
        return values
    }
}
