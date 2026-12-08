import type ConfigRepository from "../config/repository"
import type { Class } from "../container/contract"
import type Response from "../http/response"
import type StoreManager from "../store/manager"
import type { Signal } from "../support/signal"
import type Contract from "./contract"
import type { Driver, FeatureScopes, FeatureValues } from "./contracts/driver"
import type { ExtractsFeatures, FeatureList } from "./contracts/extracts-features"
import type { FeatureUpdate } from "./contracts/sets-many-features-for-scopes"
import StoreDriver from "./drivers/store"
import JsonApiUserFeatures from "./extractors/json-api-user"
import { Feature, type FeatureClass, type FeatureOptions, type Resolver, withShortcuts } from "./feature"

/**
 * Feature stores by name. A store is created on first use,
 * from a driver registered with `extend()` or else the store driver of the same name.
 * Every other call goes to the default store, including shortcuts: `Feature.fooBar()` for a defined `"foo-bar"`.
 */
export default class FeatureManager {
    protected stores = new Map<string, Feature>()
    protected creators = new Map<string, (config: ConfigRepository) => Driver>()
    protected scopeResolver?: (driver: string) => unknown
    protected extractor: ExtractsFeatures = new JsonApiUserFeatures()
    protected responseFilter: (response: Response) => boolean | Promise<boolean> = () => true

    constructor(
        protected storeManager: StoreManager,
        protected defaultStore: string,
        protected config: ConfigRepository,
    ) {
        // biome-ignore lint/correctness/noConstructorReturn: the proxy adds a shortcut per defined feature.
        return withShortcuts(this, () => this.store())
    }

    /**
     * The default store is `feature.store`, or else the active store driver.
     */
    static fromConfig(config: ConfigRepository, stores: StoreManager): FeatureManager {
        return new FeatureManager(stores, config.get<string>("feature.store") ?? stores.getDefaultDriver(), config)
    }

    /**
     * The feature store with the given name, or the default store, e.g. `Feature.store("redis")`.
     * Each store is created once and keeps its own definitions and cache.
     *
     * @throws Error when no feature driver or store driver has that name.
     */
    store(name = this.defaultStore): Feature {
        let store = this.stores.get(name)
        if (!store) {
            const driver = this.creators.get(name)?.(this.config) ?? new StoreDriver(this.storeManager.driver(name))
            store = new Feature(driver, undefined, undefined, undefined, name)
            store.resolveScopeUsing((driver) => (this.scopeResolver ? this.scopeResolver(driver) : "global"))
            this.stores.set(name, store)
        }
        return store
    }

    /**
     * Register a custom feature driver, available through `store(name)`.
     */
    extend(name: string, factory: (config: ConfigRepository) => Driver): this {
        this.creators.set(name, factory)
        return this
    }

    /**
     * Set how every store resolves the default scope when `for()` is not used.
     * The resolver runs on each check and receives the store's driver name; returning
     * `null` selects the null scope.
     */
    resolveScopeUsing(resolver: (driver: string) => unknown): void {
        this.scopeResolver = resolver
    }

    /**
     * Set which responses of Architect's HTTP client are checked for features, e.g.
     * `(response) => response.request.url.endsWith("/user")`. Every response is checked by default.
     * `syncResponse()` is not filtered.
     */
    syncResponsesWhen(filter: (response: Response) => boolean | Promise<boolean>): this {
        this.responseFilter = filter
        return this
    }

    /**
     * Whether a response of Architect's HTTP client should be checked for features.
     */
    shouldSyncResponse(response: Response): boolean | Promise<boolean> {
        return this.responseFilter(response)
    }

    /**
     * Set how response bodies map to server-owned features: an `ExtractsFeatures` (to also name the scope)
     * or a function returning the body's features. Defaults to `JsonApiUserFeatures`.
     */
    extractFeaturesUsing(extractor: ExtractsFeatures | ExtractsFeatures["features"]): this {
        this.extractor = typeof extractor === "function" ? { features: extractor } : extractor
        return this
    }

    /**
     * Sync the server-owned features a parsed response body carries into the default store.
     * Bodies without features are ignored. Architect's HTTP client calls this for every JSON response
     * when `feature.sync` is `true`; call it yourself for responses from other clients.
     */
    async syncResponse(body: unknown): Promise<void> {
        const features = this.extractor.features(body)
        if (features == null) return
        const scope = this.extractor.scope?.(body)
        await (scope === undefined ? this.store() : this.store().for(scope)).sync(features)
    }

    /**
     * Clear the in-memory cache of every store created so far.
     */
    flushCache(): void {
        for (const store of this.stores.values()) store.flushCache()
    }

    define<T = unknown, TScope = string>(
        name: string,
        resolver?: Resolver<T, TScope>,
        options?: FeatureOptions<TScope>,
    ): Feature {
        return this.store().define(name, resolver, options)
    }

    use<TScope = string>(
        features: FeatureClass<TScope> | FeatureClass<TScope>[],
        options?: FeatureOptions<TScope>,
    ): Feature {
        return this.store().use(features, options)
    }

    variant<TScope = string>(
        name: string,
        variants: string[] | Record<string, number>,
        options?: FeatureOptions<TScope>,
    ): Feature {
        return this.store().variant(name, variants, options)
    }

    rollout<TScope = string>(name: string, percent: number, options?: FeatureOptions<TScope>): Feature {
        return this.store().rollout(name, percent, options)
    }

    instance<T extends Contract<never>>(feature: Class<T>): T
    instance(feature: string): (scope: string) => unknown
    instance<T extends Contract<never>>(feature: Class<T> | string): T | ((scope: string) => unknown) {
        return typeof feature === "string" ? this.store().instance(feature) : this.store().instance(feature)
    }

    for(scope: unknown): Feature {
        return this.store().for(scope)
    }

    value<T = unknown>(name: string): Promise<T> {
        return this.store().value<T>(name)
    }

    values(names: string[]): Promise<Record<string, unknown>> {
        return this.store().values(names)
    }

    all(): Promise<Record<string, unknown>> {
        return this.store().all()
    }

    getAll(features: FeatureScopes): Promise<FeatureValues> {
        return this.store().getAll(features)
    }

    active(name: string): Promise<boolean> {
        return this.store().active(name)
    }

    inactive(name: string): Promise<boolean> {
        return this.store().inactive(name)
    }

    when<R>(
        name: string,
        onActive: (value: unknown, features: Feature) => R | Promise<R>,
        onInactive?: (features: Feature) => R | Promise<R>,
    ): Promise<R | undefined> {
        return this.store().when(name, onActive, onInactive)
    }

    unless<R>(
        name: string,
        onInactive: (features: Feature) => R | Promise<R>,
        onActive?: (value: unknown, features: Feature) => R | Promise<R>,
    ): Promise<R | undefined> {
        return this.store().unless(name, onInactive, onActive)
    }

    activate(names: string | string[], value?: unknown): Promise<void> {
        return this.store().activate(names, value)
    }

    deactivate(names: string | string[]): Promise<void> {
        return this.store().deactivate(names)
    }

    setAll(features: FeatureUpdate[]): Promise<void> {
        return this.store().setAll(features)
    }

    sync(features: FeatureList): Promise<void> {
        return this.store().sync(features)
    }

    activateForEveryone(names: string | string[], value?: unknown): Promise<void> {
        return this.store().activateForEveryone(names, value)
    }

    deactivateForEveryone(names: string | string[]): Promise<void> {
        return this.store().deactivateForEveryone(names)
    }

    forget(names: string | string[]): Promise<void> {
        return this.store().forget(names)
    }

    purge(names?: string | string[] | null): Promise<void> {
        return this.store().purge(names)
    }

    refresh(): void {
        this.store().refresh()
    }

    changes(): Signal<number> {
        return this.store().changes()
    }

    defined(): string[] {
        return this.store().defined()
    }

    stored(): Promise<string[]> {
        return this.store().stored()
    }

    definedFeaturesForScope(scope?: unknown): Promise<string[]> {
        return this.store().definedFeaturesForScope(scope)
    }

    getDriver(): Driver {
        return this.store().getDriver()
    }
}
