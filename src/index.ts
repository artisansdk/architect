/// <reference path="./config/env.global.d.ts" />

export type { Contract as CacheStore } from "./cache/contract"
export { default as CacheManager } from "./cache/manager"
export { CacheProvider } from "./cache/provider"
export { createConfig } from "./config/discovery"
export { env } from "./config/env"
export { ConfigProvider } from "./config/provider"
export { default as ConfigRepository } from "./config/repository"
export { default as BuiltinContainer, inject } from "./container/adapters/builtin"
export type {
    Class as ContainerClass,
    Concrete as ContainerConcrete,
    Container as ContainerContract,
    Factory as ContainerFactory,
    Identifier as ContainerIdentifier,
} from "./container/contract"
export type { Cipher, EncrypterContract } from "./encryption"
export { Encrypter, EncryptionProvider } from "./encryption"
export type { Ignorable } from "./errors/concerns/ignorable"
export type { Level } from "./errors/concerns/leveled"
export type { Renderable } from "./errors/concerns/renderable"
export type { Reportable } from "./errors/concerns/reportable"
export type { Source as ErrorSource } from "./errors/error"
export { default as ArchitectError } from "./errors/error"
export { default as ErrorHandler } from "./errors/handler"
export { ErrorsProvider } from "./errors/provider"
export type {
    EventIdentifier,
    EventSubscriber,
    Listener,
    ListenerObject,
    Unsubscribe,
    WildcardListener,
} from "./events/bus"
export { Bus } from "./events/bus"
export { Dispatchable } from "./events/concerns/dispatchable"
export { EventsProvider } from "./events/provider"
export { default as FeatureContract } from "./feature/contract"
export type { CanListStoredFeatures } from "./feature/contracts/can-list-stored-features"
export type { CanSetManyFeaturesForScopes, FeatureUpdate } from "./feature/contracts/can-set-many-features-for-scopes"
export type { CanSyncFeatures } from "./feature/contracts/can-sync-features"
export type { DefinesFeaturesExternally } from "./feature/contracts/defines-features-externally"
export type { Driver as FeatureDriver, FeatureScopes, FeatureValues, ScopedResolver } from "./feature/contracts/driver"
export type { ExtractsFeatures, FeatureList } from "./feature/contracts/extracts-features"
export type { FeatureScopeSerializable } from "./feature/contracts/feature-scope-serializable"
export type { FeatureScopeable } from "./feature/contracts/feature-scopeable"
export type { HasFlushableCache } from "./feature/contracts/has-flushable-cache"
export type { Fetcher as FeatureFetcher, Saver as FeatureSaver } from "./feature/drivers/remote"
export { default as FeatureRemoteDriver } from "./feature/drivers/remote"
export { default as FeatureStoreDriver } from "./feature/drivers/store"
export { default as AllFeaturesPurged } from "./feature/events/all-features-purged"
export { default as FeatureDeleted } from "./feature/events/feature-deleted"
export { default as FeatureResolved } from "./feature/events/feature-resolved"
export { default as FeatureUpdated } from "./feature/events/feature-updated"
export { default as FeatureUpdatedForAllScopes } from "./feature/events/feature-updated-for-all-scopes"
export { default as JsonApiUserFeatures } from "./feature/extractors/json-api-user"
export type { FeatureOptions, Resolver as FeatureResolver } from "./feature/feature"
export { Feature as Features } from "./feature/feature"
export { default as FeatureManager } from "./feature/manager"
export { FeatureProvider } from "./feature/provider"
export type { ApplicationConfigureOptions, Usable } from "./foundation/application"
export { Application } from "./foundation/application"
export type { HashInfo, HashRuntime } from "./hashing"
export { AbstractHasher, Argon2IdHasher, ArgonHasher, BcryptHasher, HashManager, HashProvider } from "./hashing"
export { default as HttpFactory } from "./http/factory"
export { default as PendingRequest } from "./http/pending-request"
export { HttpProvider } from "./http/provider"
export { default as Response } from "./http/response"
export type { RecordedRequest } from "./http/types"
export type { Contract as LogContract, LogLevel } from "./log/contract"
export { levels as logLevels } from "./log/contract"
export { default as LogError } from "./log/error"
export { default as LogManager } from "./log/manager"
export { LogProvider } from "./log/provider"
export { default as Lottery } from "./lottery/lottery"
export type { default as Contract, RendererContext, RootComponent } from "./renderers/contract"
export type { Contract as SchedulerContract } from "./scheduler/contract"
export { SchedulerProvider } from "./scheduler/provider"
export { Scheduler, Task } from "./scheduler/scheduler"
export type { Adapter as StoreAdapter } from "./store/adapters/contract"
export { default as IndexedDbAdapter } from "./store/adapters/indexed-db"
export { default as LocalStorageAdapter } from "./store/adapters/local-storage"
export { default as MemoryStoreAdapter } from "./store/adapters/memory"
export { default as StoreManager } from "./store/manager"
export { StoreProvider } from "./store/provider"
export { Arr } from "./support/arr"
export { Collection } from "./support/collection"
export { Fluent } from "./support/fluent"
export { registerGlobalHelpers } from "./support/globals"
export { LazyCollection } from "./support/lazy-collection"
export { default as Manager } from "./support/manager"
export { Num } from "./support/num"
export { send } from "./support/pipeline"
export type { Cleanup } from "./support/service-provider"
export { DeferrableServiceProvider, default as ServiceProvider } from "./support/service-provider"
export type { Unsubscribe as SignalUnsubscribe } from "./support/signal"
export { Signal } from "./support/signal"
export { Str } from "./support/str"
export type { Callback as TimeboxCallback, Window as TimeboxWindow } from "./support/timebox"
export { Timebox } from "./support/timebox"

import { CacheProvider } from "./cache/provider"
import { EncryptionProvider } from "./encryption/provider"
import { ErrorsProvider } from "./errors/provider"
import { HashProvider } from "./hashing/provider"
import { HttpProvider } from "./http/provider"
import { LogProvider } from "./log/provider"
import { StoreProvider } from "./store/provider"
import type ServiceProvider from "./support/service-provider"

export const defaultProviders: ServiceProvider[] = [
    new StoreProvider(),
    new CacheProvider(),
    new LogProvider(),
    new HashProvider(),
    new EncryptionProvider(),
    new HttpProvider(),
    new ErrorsProvider(),
]
