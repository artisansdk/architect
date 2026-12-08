import type { Class } from "../container/contract"
import type { Bus } from "../events/bus"
import { getContainer, make } from "../foundation/container"
import Lottery from "../lottery/lottery"
import { Signal } from "../support/signal"
import { camel, lcfirst } from "../support/str"
import Contract from "./contract"
import type { DefinesExternalFeatures } from "./contracts/defines-external-features"
import type { Driver, FeatureScopes, FeatureValues } from "./contracts/driver"
import { type FeatureList, toFeatureValues } from "./contracts/extracts-features"
import type { HasFlushableCache } from "./contracts/has-flushable-cache"
import type { ListsStoredFeatures } from "./contracts/lists-stored-features"
import type { FeatureUpdate, SetsManyFeaturesForScopes } from "./contracts/sets-many-features-for-scopes"
import type { SyncsFeatures } from "./contracts/syncs-features"
import AllPurged from "./events/all-purged"
import Deleted from "./events/deleted"
import Resolved from "./events/resolved"
import Updated from "./events/updated"
import UpdatedForAllScopes from "./events/updated-for-all-scopes"
import { resolveScope, serializeScope } from "./scope"

export type Resolver<T = unknown, TScope = string> =
    | T
    | ((scope: TScope, feature: string) => T | Promise<T>)
    | Contract<TScope>
    | Lottery

/** A feature class, or an instance of one, for `use()`. */
export type FeatureClass<TScope = string> = Contract<TScope> | Class<Contract<TScope>>

type Before = (scope: unknown, feature: string) => unknown

export interface FeatureOptions<TScope = string> {
    /**
     * Runs on every read ahead of the stored value; a value it returns wins and is never stored.
     */
    before?: (scope: TScope, feature: string) => unknown
}

/**
 * Make each feature defined on `store()` callable by its camel-cased name: `fooBar()` for `"foo-bar"` or
 * `"foo_bar"` is `active("foo-bar")`. Existing members always win, and other names stay `undefined`.
 */
export function withShortcuts<T extends object>(target: T, store: () => Feature): T {
    return new Proxy(target, {
        get(target, prop, receiver) {
            if (typeof prop !== "string" || prop in target) return Reflect.get(target, prop, receiver)
            const features = store()
            const name = features.defined().find((name) => name === prop || camel(name) === prop)
            return name === undefined ? undefined : () => features.active(name)
        },
    })
}

type FeatureDriver = Driver &
    Partial<
        ListsStoredFeatures & SetsManyFeaturesForScopes & SyncsFeatures & DefinesExternalFeatures & HasFlushableCache
    >

/**
 * Feature flags. A feature's first resolved value is persisted per scope,
 * so a random A/B assignment stays sticky. Unknown features are `false` and never stored.
 */
export class Feature implements ListsStoredFeatures, SetsManyFeaturesForScopes, HasFlushableCache {
    protected driver: FeatureDriver
    protected scope?: unknown[]
    protected definitions: Map<string, Resolver>
    protected pending: Map<string, Promise<unknown>>
    protected scopeResolver?: (driver: string) => unknown
    protected revision = new Signal(0)
    protected befores = new Map<string, Before>()

    /**
     * @param scope the scope(s) to check, defaults to global or the scope returned from `resolveScopeUsing()`.
     */
    constructor(
        driver: Driver,
        scope?: unknown,
        definitions = new Map<string, Resolver>(),
        pending = new Map<string, Promise<unknown>>(),
        protected driverName = "store",
    ) {
        this.driver = driver
        this.scope = scope === undefined ? undefined : Array.isArray(scope) ? scope : [scope]
        this.definitions = definitions
        this.pending = pending
        // biome-ignore lint/correctness/noConstructorReturn: the proxy adds a shortcut per defined feature.
        return withShortcuts(this, () => this)
    }

    /**
     * Define a feature by a static value, a resolver receiving the scope and feature name,
     * a feature class instance, or a `Lottery` such as `Lottery.odds(1, 10)`.
     *
     * A lottery draws at random for the `"global"` scope, so the stored value keeps it sticky.
     * For any other scope it draws from a hash of the feature name and scope, so a user gets
     * the same result on every device.
     *
     * A resolver may also return a `Lottery`, which is drawn the same way.
     *
     * `options.before`, or a class's `before()`, runs on every read ahead of the stored value, e.g. to apply
     * a user's preference. A value it returns wins and is never stored; `null` or `undefined` falls through.
     *
     * A `null` scope resolves to `false` without calling a lottery, a class instance, or a resolver that
     * declares a scope parameter. Give the parameter a default (`(user = null) => ...`) to receive `null`.
     * `before` follows the same rule.
     */
    define<T = unknown, TScope = string>(
        name: string,
        resolver: Resolver<T, TScope> = true as T,
        options: FeatureOptions<TScope> = {},
    ): this {
        this.definitions.set(name, resolver)
        const nullSafe =
            !(resolver instanceof Contract || resolver instanceof Lottery) &&
            (typeof resolver !== "function" || (resolver as () => unknown).length === 0)
        const resolve = this.resolverFor(name, resolver as Resolver)
        this.driver.define(name, async (scope) => {
            if (scope === null && !nullSafe) return false
            let value = await resolve(scope)
            if (value instanceof Lottery) value = this.draw(value, name, scope)
            value ??= false
            this.dispatch(new Resolved(name, scope, value))
            return value
        })
        const before = options.before ?? (resolver instanceof Contract ? resolver.before?.bind(resolver) : undefined)
        if (before) this.befores.set(name, before as Before)
        else this.befores.delete(name)
        this.flush(name)
        this.changed()
        return this
    }

    /**
     * Define feature classes, instances of them, or an array of either. A class is made from the
     * container. Each feature names itself: `use(ModernUi)` is `define("modernUi", Feature.instance(ModernUi))`
     * unless the class sets `name`. Its `before()` runs like `options.before`; `options` apply to each feature.
     */
    use<TScope = string>(
        features: FeatureClass<TScope> | FeatureClass<TScope>[],
        options?: FeatureOptions<TScope>,
    ): this {
        for (const item of Array.isArray(features) ? features : [features]) {
            const feature = item instanceof Contract ? item : make(item)
            this.define(feature.name ?? lcfirst(feature.constructor.name), feature, options)
        }
        return this
    }

    /**
     * Define a feature that picks one variant: equally from a list, or by weight from a map
     * (`{ a: 2, b: 1, c: 1 }`). The first pick is persisted like any feature; read it with `value()`.
     */
    variant<TScope = string>(
        name: string,
        variants: string[] | Record<string, number>,
        options?: FeatureOptions<TScope>,
    ): this {
        return this.define(name, Lottery.pick(variants), options)
    }

    /**
     * Define a feature that is active for `percent`% of scopes, e.g. `rollout("modern-ui", 10)`.
     * Shorthand for `define(name, Lottery.odds(percent, 100), options)`.
     */
    rollout<TScope = string>(name: string, percent: number, options?: FeatureOptions<TScope>): this {
        return this.define(name, Lottery.odds(percent, 100), options)
    }

    /**
     * Set how this store resolves the default scope when `for()` is not used.
     * The resolver runs on each check and receives the store's driver name; returning
     * `null` selects the null scope. `FeatureManager.resolveScopeUsing()` sets it for every store.
     */
    resolveScopeUsing(resolver: (driver: string) => unknown): void {
        this.scopeResolver = resolver
    }

    /**
     * Retrieve a feature's implementation without evaluating or persisting it.
     */
    instance<T extends Contract<never>>(feature: Class<T>): T
    instance(feature: string): (scope: string) => unknown
    instance<T extends Contract<never>>(feature: Class<T> | string): T | ((scope: string) => unknown) {
        if (typeof feature !== "string") {
            return make(feature)
        }

        const resolver = this.definitions.get(feature) ?? feature
        return typeof resolver === "function"
            ? (resolver as (scope: string) => unknown)
            : this.resolverFor(feature, resolver)
    }

    /**
     * A view of the same features for another scope, or several: `Feature.for("user:42")`, `Feature.for([a, b])`.
     * With multiple scopes, `active()` requires every scope and value reads throw.
     */
    for(scope: unknown): this {
        // Views keep the subclass, so its overrides apply to scoped checks too.
        const view = new (this.constructor as typeof Feature)(
            this.driver,
            scope,
            this.definitions,
            this.pending,
            this.driverName,
        )
        view.scopeResolver = this.scopeResolver
        view.revision = this.revision
        view.befores = this.befores
        return view as this
    }

    /**
     * The feature's value for the current scope.
     *
     * @throws Error when the view has more than one scope.
     */
    async value<T = unknown>(name: string): Promise<T> {
        return (await this.get(name, this.only())) as T
    }

    /**
     * Read a feature for one scope, converting the scope with `toFeatureIdentifier()` first.
     */
    protected async get(name: string, raw: unknown): Promise<unknown> {
        const scope = resolveScope(raw, this.driverName)
        const before = this.befores.get(name)
        // `before` runs on every read, ahead of the cache and the driver, so its value is never stored.
        if (before && (scope !== null || before.length === 0)) {
            const value = await before(scope, name)
            if (value != null) return value
        }
        return this.cached(name, scope)
    }

    /**
     * The driver's value for a resolved scope. Concurrent reads share one pending resolution.
     */
    protected cached(name: string, scope: unknown): Promise<unknown> {
        const key = this.key(name, scope)
        let pending = this.pending.get(key)
        // Share the first resolution across all views of this scope.
        if (!pending) {
            pending = this.driver.get(name, scope)
            void pending.catch(() => {
                if (this.pending.get(key) === pending) this.pending.delete(key)
            })
            this.pending.set(key, pending)
        }
        return pending
    }

    getDriver(): Driver {
        return this.driver
    }

    defined(): string[] {
        return this.driver.defined()
    }

    async stored(): Promise<string[]> {
        if (typeof this.driver.stored !== "function") {
            throw new Error(`The [${this.driverName}] driver does not support listing stored features.`)
        }
        return this.driver.stored()
    }

    async definedFeaturesForScope(scope: unknown = this.only()): Promise<string[]> {
        const resolved = resolveScope(scope, this.driverName)
        return typeof this.driver.definedFeaturesForScope === "function"
            ? this.driver.definedFeaturesForScope(resolved)
            : this.defined()
    }

    async values(names: string[]): Promise<Record<string, unknown>> {
        return Object.fromEntries(await Promise.all(names.map(async (name) => [name, await this.value(name)])))
    }

    async all(): Promise<Record<string, unknown>> {
        return this.values(await this.definedFeaturesForScope())
    }

    /**
     * Load feature values for multiple scopes using the driver's bulk read.
     */
    async getAll(features: FeatureScopes): Promise<FeatureValues> {
        const resolved = Object.fromEntries(
            Object.entries(features).map(([name, scopes]) => [
                name,
                scopes.map((scope) => resolveScope(scope, this.driverName)),
            ]),
        )
        const values = await this.driver.getAll(resolved)
        for (const [name, scopes] of Object.entries(resolved)) {
            scopes.forEach((scope, index) => {
                this.pending.set(this.key(name, scope), Promise.resolve(values[name][index]))
            })
        }
        return values
    }

    /**
     * Active for every scope.
     */
    async active(name: string): Promise<boolean> {
        return (await this.everyScope(name)).every((value) => value !== false)
    }

    /**
     * Inactive for every scope.
     */
    async inactive(name: string): Promise<boolean> {
        return (await this.everyScope(name)).every((value) => value === false)
    }

    async when<R>(
        name: string,
        onActive: (value: unknown, features: this) => R | Promise<R>,
        onInactive?: (features: this) => R | Promise<R>,
    ): Promise<R | undefined> {
        const value = await this.value(name)
        return value !== false ? onActive(value, this) : onInactive?.(this)
    }

    unless<R>(
        name: string,
        onInactive: (features: this) => R | Promise<R>,
        onActive?: (value: unknown, features: this) => R | Promise<R>,
    ): Promise<R | undefined> {
        return this.when<R | undefined>(name, onActive ?? (() => undefined), onInactive)
    }

    /**
     * Override the stored value for each scope.
     */
    async activate(names: string | string[], value: unknown = true): Promise<void> {
        const scopes = this.scopes()
        await this.setAll(
            (Array.isArray(names) ? names : [names]).flatMap((feature) =>
                scopes.map((scope) => ({ feature, scope, value })),
            ),
        )
    }

    deactivate(names: string | string[]): Promise<void> {
        return this.activate(names, false)
    }

    setAll(features: FeatureUpdate[]): Promise<void> {
        return this.write(features, true)
    }

    /**
     * Set each value, dispatching `FeatureUpdated` unless the values came from the server.
     * Server values go through the driver's `sync()` when it has one, so they are not saved back.
     */
    protected async write(features: FeatureUpdate[], notify: boolean): Promise<void> {
        const updates = features.map((update) => ({
            ...update,
            scope: resolveScope(update.scope, this.driverName),
        }))
        try {
            if (!notify && typeof this.driver.sync === "function") {
                await this.driver.sync(updates)
            } else if (typeof this.driver.setAll === "function") {
                await this.driver.setAll(updates)
            } else {
                for (const { feature, scope, value } of updates) {
                    await this.driver.set(feature, scope, value)
                }
            }
            if (notify)
                for (const { feature, scope, value } of updates) this.dispatch(new Updated(feature, scope, value))
        } finally {
            for (const { feature, scope } of updates) this.pending.delete(this.key(feature, scope))
            this.changed()
        }
    }

    /**
     * Apply server-owned features to each scope: a list of active names, or a name → value map.
     * Sent values overwrite local ones. A stored feature that is neither sent nor defined locally
     * was revoked on the server, so it is forgotten. Locally defined features the server omits keep their value.
     */
    async sync(features: FeatureList): Promise<void> {
        const values = toFeatureValues(features)
        const scopes = this.scopes()
        await this.write(
            Object.entries(values).flatMap(([feature, value]) => scopes.map((scope) => ({ feature, scope, value }))),
            false,
        )
        const defined = new Set(this.defined())
        const revoked = (await this.stored()).filter((name) => !Object.hasOwn(values, name) && !defined.has(name))
        if (revoked.length) await this.remove(revoked, false)
    }

    /**
     * Update existing stored scopes; new scopes still use the feature resolver.
     */
    async activateForEveryone(names: string | string[], value: unknown = true): Promise<void> {
        for (const name of Array.isArray(names) ? names : [names]) {
            try {
                await this.driver.setForAllScopes(name, value)
                this.dispatch(new UpdatedForAllScopes(name, value))
            } finally {
                this.flush(name)
                this.changed()
            }
        }
    }

    deactivateForEveryone(names: string | string[]): Promise<void> {
        return this.activateForEveryone(names, false)
    }

    /**
     * Drop the stored value for each scope so it re-resolves on next read.
     */
    forget(names: string | string[]): Promise<void> {
        return this.remove(names, true)
    }

    /**
     * Drop stored values, dispatching `FeatureDeleted` unless the server revoked them.
     */
    protected async remove(names: string | string[], notify: boolean): Promise<void> {
        const scopes = this.scopes().map((scope) => resolveScope(scope, this.driverName))
        try {
            for (const name of Array.isArray(names) ? names : [names]) {
                for (const scope of scopes) {
                    try {
                        await this.driver.delete(name, scope)
                        if (notify) this.dispatch(new Deleted(name, scope))
                    } finally {
                        this.pending.delete(this.key(name, scope))
                    }
                }
            }
        } finally {
            this.changed()
        }
    }

    /**
     * Drop stored values for every scope — one feature, or all features when no name is given.
     */
    async purge(names?: string | string[] | null): Promise<void> {
        const features = names == null ? null : Array.isArray(names) ? names : [names]
        try {
            await this.driver.purge(features)
            this.dispatch(new AllPurged(features))
        } finally {
            if (features === null) this.pending.clear()
            else for (const name of features) this.flush(name)
            this.changed()
        }
    }

    flushCache(): void {
        this.pending.clear()
        this.driver.flushCache?.()
        this.changed()
    }

    /**
     * Tell subscribers to `changes()` (e.g. React's `useFeature`) to check again, without clearing any cache.
     * Call it when something `before()` reads, such as a user's preference, changes.
     */
    refresh(): void {
        this.changed()
    }

    /**
     * A counter shared by every view of this store, bumped after each definition, write, or cache flush,
     * so a UI knows to check its features again (e.g. React's `useFeature`).
     */
    changes(): Signal<number> {
        return this.revision
    }

    /**
     * The scopes given to `for()`, or the default scope. `for([])` is the null scope.
     */
    protected scopes(): unknown[] {
        if (this.scope) return this.scope.length ? this.scope : [null]
        return [this.scopeResolver ? this.scopeResolver(this.driverName) : "global"]
    }

    /**
     * The view's single scope, for reads that return one value.
     *
     * @throws Error when the view has more than one scope.
     */
    protected only(): unknown {
        const scopes = this.scopes()
        if (scopes.length > 1) {
            throw new Error("It is not possible to retrieve the values for multiple scopes.")
        }
        return scopes[0]
    }

    /**
     * The feature's value for each of the view's scopes, in order.
     */
    protected everyScope(name: string): Promise<unknown[]> {
        return Promise.all(this.scopes().map((scope) => this.get(name, scope)))
    }

    /**
     * A definition as a `(scope) => value` function, passing the feature name to resolvers and seeding lotteries.
     */
    protected resolverFor(name: string, resolver: Resolver): (scope: unknown) => unknown {
        if (resolver instanceof Contract) return (scope) => resolver.resolve(scope, name)
        if (resolver instanceof Lottery) return (scope) => this.draw(resolver, name, scope)
        return typeof resolver === "function"
            ? (scope) => (resolver as (scope: unknown, feature: string) => unknown)(scope, name)
            : () => resolver
    }

    /**
     * Draw a lottery at random for the `"global"` scope, or seeded by the feature name and scope for any other.
     */
    protected draw(lottery: Lottery, name: string, scope: unknown): unknown {
        return lottery.draw(scope === "global" ? undefined : `${name}:${serializeScope(scope)}`)
    }

    /**
     * Dispatch a feature event when the `"events"` bus is bound. Listeners are not awaited, so a slow
     * listener (e.g. one posting to the server) never delays a check; a rejection surfaces as unhandled.
     */
    protected dispatch(event: object): void {
        const container = getContainer()
        if (container?.has("events")) void container.make<Bus>("events").dispatch(event)
    }

    protected changed(): void {
        this.revision.update((revision) => revision + 1)
    }

    protected key(name: string, scope: unknown): string {
        return `feature:${encodeURIComponent(name)}:${serializeScope(scope)}`
    }

    protected flush(name?: string): void {
        const prefix = name === undefined ? "feature:" : `feature:${encodeURIComponent(name)}:`
        for (const key of this.pending.keys()) {
            if (key.startsWith(prefix)) {
                this.pending.delete(key)
            }
        }
    }
}
