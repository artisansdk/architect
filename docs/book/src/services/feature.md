# Features

**Features** gives Architect feature flags, in the style of Laravel Pennant. A feature is defined on the client with a value or a resolver, and checked by name. The **first resolved value is saved per scope**, so a random rollout or A/B pick stays the same for that user. Features can also come from the server, and decisions made on the client can be saved back to it.

`FeatureProvider` is **opt-in**. It is not part of `defaultProviders`, and it depends on the `"store"` binding from `StoreProvider`:

```typescript
import { Application, defaultProviders, FeatureProvider } from "@artisansdk/architect"

Application.configure()
  .use(defaultProviders)
  .use(FeatureProvider)
  .use(AppFeatures) // your provider, below
  .run()
```

## Quick start

This page follows one app through every section. It has three features:

- **`modern-ui`**: a new interface rolled out to 10% of users, which anyone can opt into or out of in settings.
- **`pricing-page`**: an experiment that shows each user one of three pricing pages.
- **`reporting`**: available on the premium plan.

Keep each browser's decisions across reloads by storing them in local storage:

```typescript
// config/feature.ts
export default {
  store: "local",
}
```

Features are checked for a **scope**: who is asking. Here that is the signed-in user. A scope object needs a stable key for storage:

```typescript
import type { FeatureScopeSerializable } from "@artisansdk/architect"

class User implements FeatureScopeSerializable {
  constructor(public id: number, public plan: "free" | "premium") {}

  featureScopeSerialize() {
    return `user:${this.id}`
  }
}
```

Define the features in a provider's `boot()`:

```typescript
import { ServiceProvider } from "@artisansdk/architect"
import { Feature } from "@artisansdk/architect/facades"

export class AppFeatures extends ServiceProvider {
  boot() {
    // Check features for the signed-in user, or the null scope when signed out.
    Feature.resolveScopeUsing(() => currentUser())

    // 10% of users get the modern UI, decided once per user. A choice in settings wins.
    Feature.rollout("modern-ui", 10, {
      before: () => {
        const ui = Settings.get("ui") // "modern" | "classic" | undefined
        if (ui) return ui === "modern"
      },
    })

    // Each user gets one pricing page: control 50%, annual 25%, monthly 25%.
    Feature.variant("pricing-page", { control: 2, annual: 1, monthly: 1 })

    // Premium only, checked live so an upgrade applies on the next check.
    Feature.define("reporting", false, { before: (user: User) => user.plan === "premium" })
  }
}
```

Check them in components, or anywhere else:

```tsx
import { useFeatures } from "@artisansdk/architect/react"

function Shell() {
  const { modern, reporting } = useFeatures({ modern: "modern-ui", reporting: "reporting" })
  return modern ? <ModernShell reporting={reporting} /> : <ClassicShell reporting={reporting} />
}

const page = await Feature.value<"control" | "annual" | "monthly">("pricing-page")
const modern = await Feature.modernUi() // shortcut for Feature.active("modern-ui")
```

When something a check reads changes outside Features, such as the user's settings or plan, tell components to check again:

```typescript
Settings.set("ui", "classic")
Feature.refresh()
```

That covers most apps. The rest of the page explains each piece, then how to [take features from the server](#server-owned-features-laravel-pennant) and [save decisions to it](#saving-decisions-on-the-server).

### How a check is answered

| Step | What decides | Saved? | In the quick start |
| --- | --- | --- | --- |
| 1. `before` | Live state your app owns: settings, plan, permissions | Never; runs on every check | The UI preference, the premium plan |
| 2. Stored value | An earlier resolution, a write, or the server | Already saved | — |
| 3. Resolver | A value, function, `rollout()` or `variant()` | Yes, per scope | The 10% rollout, the pricing pick |

An unknown feature is `false`. Any value other than `false` is active.

## Defining features

Define features from a `ServiceProvider`'s `boot()` hook:

```typescript
import { Feature } from "@artisansdk/architect/facades"

boot() {
  Feature.define("dark-mode", true) // static value
  Feature.rollout("modern-ui", 10) // 10% rollout, same as define(name, Lottery.odds(10, 100))
  Feature.variant("checkout", ["a", "b"]) // A/B variant
  Feature.variant("pricing-page", { control: 2, annual: 1, monthly: 1 }) // weighted: 50%, 25%, 25%
  Feature.define("beta", (user: User) => user.staff) // scope-aware
  Feature.define("remote", async () => (await fetch("/flags/remote")).ok) // async resolver
}
```

`define(name)` with no resolver means "always on". Resolvers receive the scope and then the feature name: `(scope, feature) => ...`.

### Lotteries

`Lottery.odds(chances, outOf)` wins `chances` in `outOf`, as in Pennant. `Lottery.pick(values)` draws one value, equally from a list or by weight from a map. A lottery knows nothing about scopes: `draw()` is random, and `draw(seed)` always gives the same result for the same seed.

When a lottery defines a feature, the scope decides how it draws:

| Scope | Draw | Same result on another device? |
| --- | --- | --- |
| `"global"` (the default) | Random, persisted after the first resolve | Only if the store is shared; each browser draws once |
| Any other, e.g. `"user:42"` from `resolveScopeUsing()` or `for()` | Seeded by the feature name and scope | Yes, for the same scope |
| `null` (e.g. signed out) | Not drawn; resolves to `false` | — |

Seeding with the feature name keeps a user's groups independent across features. The hash is fast but not cryptographic, so a determined user could predict their group; don't gate anything secret on it.

To ramp a rollout from 10% to 50%, raise the odds and `purge()` the feature. Users with a per-user scope who were in the 10% stay in, because their seed doesn't change.

The `Lottery` facade is bound as `"lottery"` by `FeatureProvider`. The class itself is still exported from `@artisansdk/architect`, and `rollout()` and `variant()` use it directly, so they work on a `Features` built without the container.

### Variants

`Feature.variant(name, values)` is shorthand for `Feature.define(name, Lottery.pick(values))`. It defines a feature that picks one of several mutually exclusive variants:

```typescript
Feature.variant("pricing-page", ["control", "annual", "monthly"]) // a third each
Feature.variant("pricing-page", { control: 2, annual: 1, monthly: 1 }) // 50%, 25%, 25%

await Feature.value<"control" | "annual" | "monthly">("pricing-page")
```

The first pick is persisted per scope, like any feature. How long a user keeps their variant depends on the scope and the store:

| Scope and store | Same variant for |
| --- | --- |
| `"global"` with `memory` | The session |
| `"global"` with `local` / `indexed` | Every session in this browser |
| A per-user scope | Every device, for the same user |

Changing the weights only affects scopes that haven't picked yet. To re-bucket everyone, `purge()` the feature. Use `activate("pricing-page", "annual")` to force a variant, or a [`before` option](#preferences-and-rollouts) to let users pick one in settings. An empty list, a negative or non-finite weight, or weights that are all zero throw when the feature is defined.

### Resolving a feature class

`Feature.instance(FeatureClass)` returns the class instance from the application container, including any configured constructor dependencies. It does not call `resolve()` or persist a feature value:

```typescript
class NewApi {
  resolve(scope: string) {
    return scope.startsWith("staff:")
  }
}

// Resolve the instance once
const instance = Feature.instance(NewApi)
// Define the feature 
Feature.define("new-api", (scope) => instance.resolve(scope))
```

Feature checks use string names, so register the resolver with `define()` as shown above. A class that extends `FeatureContract` can be defined directly, `Feature.define("new-api", Feature.instance(NewApi))`; its `resolve(scope, feature)` receives the feature name second.

`Feature.instance("new-api")` returns the registered resolver itself. Static definitions are returned as functions that return the defined value. An unknown name produces a function returning that name. Calling these implementations directly bypasses feature storage and caching.

## Checking features

The API is async because flags are read from and written to the store:

```typescript
await Feature.active("modern-ui") // boolean
await Feature.inactive("modern-ui") // boolean
await Feature.value("pricing-page") // "control" | "annual" | "monthly"

await Feature.when(
  "modern-ui",
  () => renderModernShell(),
  () => renderClassicShell(),
)

await Feature.unless(
  "modern-ui",
  () => renderClassicShell(),
  () => renderModernShell(),
)
```

`unless()` runs its first callback when the feature is inactive. Its optional second callback receives the active feature value. Like `when()`, it returns the selected callback's result, or `undefined` when no callback matches.

Both methods pass the current scoped `Features` object to callbacks: `(value, features)` when active and `(features)` when inactive. `unless()` delegates to `when()` with the callbacks swapped.

- Any value other than `false` counts as **active**. A resolver that returns `null` or `undefined` is stored as `false`.
- A feature that was never defined is `false`, and that value is **not** stored. If you define it later, it resolves normally.
- Concurrent first reads share a single resolution, so `Promise.all([value(x), value(x)])` can never assign two different variants.

### Shortcuts

Each feature defined with `define()`, `variant()` or `rollout()` is also a method named in camel case, which returns `active()`:

```typescript
Feature.define("modern-ui", ...) // or "modern_ui"

await Feature.modernUi() // same as Feature.active("modern-ui")
await Feature.for(user).modernUi()
```

Use `value()` to read a variant. Existing methods win, so a feature named `active` is only reachable as `active("active")`. Server-owned features aren't defined on the client, so check them by name. The `Feature` facade accepts any method name, so shortcuts type-check there; on a `Features` or `FeatureManager` instance, TypeScript doesn't know them.

### In React

`useFeature(name, scope?)` from `@artisansdk/architect/react` returns whether a feature is active and re-renders when it changes: after a response sync, an Echo push, `activate()`, `flushCache()`, `refresh()`, or any other write to the default store. It returns `false` until the first check finishes, so gated UI stays hidden until access is known:

```tsx
import { useFeature } from "@artisansdk/architect/react"

function Nav() {
  const reporting = useFeature("reporting")
  return reporting ? <ReportingLink /> : null
}
```

`useFeatures()` checks several at once. A list returns a tuple, and an object of local names to feature names returns the same keys:

```tsx
const [reporting, beta] = useFeatures(["reporting", "beta"])
const { canReport, isBeta } = useFeatures({ canReport: "reporting", isBeta: "beta-ui" })
```

Inline lists and objects are fine; checks re-run only when the feature names change or the store does.

Without `scope`, both check the default scope set by `resolveScopeUsing()`. Other frameworks can subscribe to `Feature.changes()`, a `Signal` counter that every write and cache flush increments.

## Scopes

A scope is **who** a feature is checked for: a user, team or tenant. Each scope has its own saved values, which is what keeps a rollout or variant the same for one user. Without a scope, features resolve for `"global"`, which is the current browser or device. Set the default scope with `resolveScopeUsing()`, as in the quick start, or check another with `for()`. The resolver and `before` receive the scope:

```typescript
await Feature.for(user).active("beta")
await Feature.for("user:42").active("beta")
await Feature.for(`team:${team.id}`).value("pricing-page")
```

### Default scope

Change the scope used when `for()` is not called with `resolveScopeUsing()`. The callback receives the store's driver name and runs on every check, so it always reflects the current user:

```typescript
Feature.resolveScopeUsing((driver) => currentUser()) // a User, or null when signed out

await Feature.active("beta") // checks the signed-in user, or the null scope when signed out
```

### Multiple scopes

`for()` accepts an array. `active()` and `inactive()` are true only when every scope agrees. Updates apply to every scope. Reading a value (`value`, `values`, `all`, `when`, `unless`) with more than one scope throws, because there is no single value to return. As in Pennant, an empty array is the null scope, not the default scope.

```typescript
await Feature.for([alice, bob]).activate("beta")
await Feature.for([alice, bob]).active("beta") // true when active for both
```

### Null scope

`null` is a valid scope, stored under `__architect_null`. As in Pennant, a resolver that declares a scope parameter is not called for a `null` scope; the feature resolves to `false`, and that value is stored. Static values and resolvers without parameters still resolve. To receive `null`, give the parameter a default:

```typescript
Feature.define("beta", (user: User) => user.staff) // null scope: false, resolver not called
Feature.define("banner", (user: User | null = null) => user === null) // receives null
```

JavaScript has no runtime parameter types, so a default value takes the place of Pennant's nullable type hint.

### Gating by plan, group or permission

A plan, group or permission is a fact about the scope, not a scope of its own, and your billing or auth module owns it. Read it in a feature, and choose where by whether the answer should follow changes:

```typescript
// Live: read on every check and never saved, so an upgrade or downgrade applies on the next check.
Feature.define("reporting", false, { before: (user: User) => user.plan === "premium" })
Feature.define("admin-tools", false, { before: (user: User) => user.groups.includes("staff") })

// Sticky: decided on the first check and saved, so it is kept after a downgrade (grandfathering).
Feature.define("legacy-export", (user: User) => user.plan === "premium")
```

| Read it in | When the plan changes | Use for |
| --- | --- | --- |
| `before` | Applies on the next check | Plan gates, groups, permissions |
| The resolver | Kept until `forget()` or `purge()` | Grandfathered access, decisions that should stick |

`before` here returns `false` for other plans rather than `undefined`, so the plan alone decides and nothing is stored. After a checkout or a role change, call `Feature.refresh()` so `useFeature()` checks again. Features never decide who may do something on the server; keep that check in your API too.

## Preferences and rollouts

Some features depend on a user's choice as well as a rollout. Take the quick start's `modern-ui`, a modern interface that replaces the classic one: at first users opt in, then it rolls out to 10% of users, and anyone can switch back to classic. That is three separate decisions:

- **Preference**: what the user chose in your settings module. It can change at any time, so it must never be stored as the feature's value.
- **Rollout eligibility**: whether a user without a preference gets the feature. Decided once and stored, so it stays stable.
- **Selection**: the value the feature reads, which is the preference when there is one and the rollout otherwise.

Pass a `before` option to keep them apart. It runs on **every** read, ahead of the stored value. Return a value to use it; it is never stored, cached or reported with `FeatureResolved`. Return `null` or `undefined` to fall through to the stored value, or to the resolver when there is none:

```typescript
import { Feature } from "@artisansdk/architect/facades"

Feature.rollout("modern-ui", 10, {
  // Preference: read from the settings module on every check, never stored.
  before: () => {
    const ui = Settings.get("ui") // "modern" | "classic" | undefined
    if (ui) return ui === "modern"
  },
})
```

- **Opt-in phase**: `Feature.define("modern-ui", false, { before })`, so only users who chose "modern" see it.
- **10% rollout**: switch to `Feature.rollout("modern-ui", 10, { before })`. Each user's draw is seeded by the feature and user, so it is stable on every device. Raise the percentage and `purge("modern-ui")` to widen it; users already in stay in.
- **Reverting**: a user who picks "classic" gets it on the next check. Their stored rollout result is kept, so clearing the preference returns them to it.

`define()` and `variant()` take the same option, so a user can also pick a variant in settings. A feature class can implement `before(scope, feature)` instead, and its `resolve()` may return a `Lottery`, which is seeded the same way:

```typescript
import { FeatureContract } from "@artisansdk/architect"
import { Feature, Lottery } from "@artisansdk/architect/facades"

class ModernUi extends FeatureContract {
  constructor(protected settings: SettingsService) {
    super()
  }

  before() {
    const ui = this.settings.get("ui")
    if (ui) return ui === "modern"
  }

  resolve() {
    return Lottery.odds(10, 100)
  }
}

Feature.define("modern-ui", Feature.instance(ModernUi))
```

Preferences stay in your settings module; the feature only reads them. Like a resolver, `before` is not called for the `null` scope (signed out) when it declares a scope parameter; without one, as above, it applies to signed-out users too. `getAll()` reads stored values without it. When a preference changes, call `Feature.refresh()` so `useFeature()` and other `Feature.changes()` subscribers check again. Unlike `flushCache()`, it keeps cached values and never refetches from `FeatureRemoteDriver`.

## Overrides

```typescript
await Feature.activate("modern-ui")                // force on (stores true)
await Feature.activate("pricing-page", "annual")  // force a specific variant
await Feature.deactivate("modern-ui")              // force off (stores false)
await Feature.for(user).activate("beta")           // override for one scope

await Feature.forget("modern-ui")                  // drop the stored value; re-resolves on next read
await Feature.purge("pricing-page")                // drop the stored value for every scope (end the experiment)
await Feature.purge()                             // drop the stored values of every feature
```

## Server-owned features (Laravel Pennant)

When the server decides some features, for example with Laravel Pennant, write its values with `sync()` instead of resolving them. A resolver runs once and is then persisted, so it would miss later changes on the server. `sync()` takes a list of active names or a name → value map:

```typescript
await Feature.for(user).sync(["simulator", "scanner"]) // list: each name is true
await Feature.for(user).sync({ simulator: true, checkout: "b" }) // map: values as sent
```

Ownership decides what happens to features the server leaves out:

- A feature the server **sends** is written with the server's value, overwriting any local value.
- A feature **defined locally** with `define()` is client-owned. If the server leaves it out, its stored value or resolver stands, so a local `Lottery` keeps working.
- A feature that is **stored but not defined locally** came from the server. If the server stops sending it, the server revoked it: it is forgotten and reads `false`.

Don't `define()` a server-owned feature on the client: the server could still grant it, but leaving it out would no longer revoke it.

### Syncing from responses

Response syncing is off by default. Turn it on in config:

```typescript
// config/feature.ts
export default {
  sync: true,
}
```

With `FeatureProvider` booted and the `"http"` binding from `defaultProviders`, every JSON response from Architect's HTTP client is then checked for features. They are synced before the response is returned, so access is gained or lost on the next request, whichever endpoint it hits. A sync that fails is logged and never fails the request. Leave it off to call `Feature.syncResponse()` yourself where you want it.

Two handlers control it: `syncResponsesWhen()` picks **which** responses are checked, and `extractFeaturesUsing()` sets **how** features are read from them.

#### Which responses

Every response is checked by default. To check only some, for example only the user endpoint, pass a callback that receives the response (and its `request`). It may be async:

```typescript
Feature.syncResponsesWhen((response) => response.ok() && response.request.url.endsWith("/user"))
```

Responses it rejects are not parsed. `syncResponse()`, called yourself, is not filtered.

#### How features are read

By default, `JsonApiUserFeatures` reads `data.attributes.features` from a JSON:API `users` resource:

```json
{ "data": { "type": "users", "id": "42", "attributes": { "features": ["simulator", "scanner"] } } }
```

On the Laravel side, put the active names on the user resource:

```php
'features' => collect(Feature::for($this->resource)->all())->filter()->keys(),
```

For another shape, pass a function that returns the body's features (a list, a map, or `null` when there are none):

```typescript
Feature.extractFeaturesUsing((body: any) => body?.user?.flags ?? null)
```

To also name the scope, implement `ExtractsFeatures` (or extend `JsonApiUserFeatures`). Its optional `scope(body)` names the scope they belong to; implement it for login responses, which arrive before the app knows the user, so the default scope would still be the signed-out one:

```typescript
import type { ExtractsFeatures } from "@artisansdk/architect"

class UserFeatures implements ExtractsFeatures {
  features(body: any) {
    return body?.user?.flags ?? null
  }

  scope(body: any) {
    return body?.user ? `user:${body.user.id}` : undefined // undefined: the default scope
  }
}

Feature.extractFeaturesUsing(new UserFeatures())
```

Using `fetch` or another HTTP client? Pass its parsed body yourself: `await Feature.syncResponse(await response.json())`.

`HttpFactory.globalResponseMiddleware(callback)` is the hook this uses; it runs a callback on every response, faked or real, before it is returned.

### Fetching from a features endpoint

If features aren't on the user resource, `FeatureRemoteDriver` fetches them from an endpoint and keeps them in a store adapter:

```typescript
import { FeatureRemoteDriver } from "@artisansdk/architect"
import { Feature, Http, Store } from "@artisansdk/architect/facades"

Feature.extend("remote", () =>
  new FeatureRemoteDriver(Store.driver("local"), async () => (await Http.timeout(3).get("/features")).json()),
)
// config/feature.ts: { store: "remote" }
```

```php
Route::middleware('auth')->get('/features', fn (Request $request) => Feature::for($request->user())->all());
```

The fetcher receives the scope and returns a list or a map. Each scope is fetched once per session, before its first check, and the same ownership rules apply. If the fetch fails, stored and local values are used and the next check tries again; give the fetcher a timeout, since first checks wait for it. `Feature.flushCache()` refetches. Without a saver (see [Saving decisions on the server](#saving-decisions-on-the-server)), `activate()` and the other local writes stay on the device, and the next fetch overwrites them. `all()` includes features only the server knows about.

### Pushing changes

To update a signed-in user without waiting for their next request, broadcast when Pennant changes their features and call `sync()` from the listener:

```php
Event::listen([FeatureUpdated::class, FeatureDeleted::class], function ($event) {
    if ($event->scope instanceof User) {
        broadcast(new FeaturesChanged($event->scope)); // broadcastWith(): the user's active feature names
    }
});
```

```typescript
Echo.private(`App.Models.User.${user.id}`).listen("FeaturesChanged", (event) => Feature.for(user).sync(event.features))
```

Pennant's `FeatureUpdatedForAllScopes` and purge events carry no user, so for those, call `Feature.flushCache()` (with `FeatureRemoteDriver`) or rely on the next response (with `feature.sync` on).

## Persistence

A feature's value can live in three places:

- **On the device**: every resolved or written value is kept in a store adapter, so it stays the same on later checks. See below.
- **From the server**: server-owned features arrive through `sync()`, [response syncing](#syncing-from-responses) or [`FeatureRemoteDriver`](#fetching-from-a-features-endpoint).
- **To the server**: nothing is sent unless you choose how. Give `FeatureRemoteDriver` a saver, or listen for [feature events](#events). See [Saving decisions on the server](#saving-decisions-on-the-server).

### On the device

Flags are stored under `feature:<encoded-name>:<serialized-scope>`. Feature names use `encodeURIComponent`, so names containing `:` cannot collide with scope separators. Ordinary names such as `modern-ui` retain their existing keys. Previously stored names containing characters changed by this encoding need migration or reassignment; legacy keys are not migrated automatically. With the default `memory` store, assignments only last until the page reloads. Set `feature.store` to keep them sticky across reloads, without changing the app's default store:

```typescript
// config/feature.ts
export default {
  store: "local", // "memory" | "local" | "indexed", or a custom driver registered via Store.extend()
}
```

If `feature.store` is not set, the default store driver is used.

Use `store()` to work with another store driver, including a custom one registered with `Store.extend()`. Each store keeps its own definitions, as in Pennant, so define features on the store you check them with:

```typescript
const remote = Feature.store("redis")
remote.define("beta", (user: User) => user.staff)
await remote.for(user).active("beta")
```

Register a feature driver that isn't a store adapter with `extend()`, such as `FeatureRemoteDriver` (see [Fetching from a features endpoint](#fetching-from-a-features-endpoint)). The factory runs once, when the store is first used:

```typescript
Feature.extend("remote", (config) => new MyFeatureDriver(config.get("feature.url")))
await Feature.store("remote").active("beta")
```

`Feature` is backed by `FeatureManager`, bound as `"feature"` and by class. Like Pennant's manager, it holds the stores, `extend()`, `resolveScopeUsing()` and a `flushCache()` that clears every store, and sends every other call to the default store.

### Saving decisions on the server

A lottery or resolver decides on the client, so the server never hears about it. Keep the decision server-side when the same user should get the same variant on any device, or Pennant should report on it. There are two ways.

**With the driver.** Pass a saver as `FeatureRemoteDriver`'s third argument, so the store keeps values on the device and the server in one place, like a log stack:

```typescript
import { FeatureRemoteDriver } from "@artisansdk/architect"
import { Feature, Http, Store } from "@artisansdk/architect/facades"

Feature.extend("remote", () =>
  new FeatureRemoteDriver(
    Store.driver("local"),
    async () => (await Http.timeout(3).get("/features")).json(), // from the server
    async (updates) => void (await Http.post("/features", { updates })).throw(), // to the server
  ),
)
// config/feature.ts: { store: "remote" }
```

```php
Route::middleware('auth')->post('/features', function (Request $request) {
    foreach ($request->input('updates') as $update) {
        Feature::for($request->user())->activate($update['feature'], $update['value']);
    }
});
```

The saver receives `{ feature, scope, value }` entries:

| Decision | Saved | Waits for the save? |
| --- | --- | --- |
| A resolver or lottery runs on the client | Once, on the first check for the scope | No. The check isn't delayed; a failed save is an unhandled rejection. |
| `activate()`, `deactivate()`, `setAll()` | One batch per call | Yes. The value is stored locally first, then the call rejects if the save fails. |
| Values fetched or `sync()`ed from the server | Never | — |
| The `null` scope, `forget()`, `purge()`, the "everyone" methods | Never; they stay on the device | — |

Since the server then has the value, the next fetch sends it back unchanged. `sync()` stores through the driver's `CanSyncFeatures.sync()`, which is how the driver tells server values from client writes.

**With events.** To save only some decisions, or from a driver without a saver, listen for `FeatureResolved` and `FeatureUpdated` and post the value:

```typescript
import { FeatureResolved, FeatureUpdated } from "@artisansdk/architect"
import { Event, Http } from "@artisansdk/architect/facades"

Event.listen([FeatureResolved, FeatureUpdated], (event) =>
  Http.post("/features", { feature: event.feature, value: event.value }),
)
```

```php
Route::middleware('auth')->post('/features', fn (Request $request) =>
    Feature::for($request->user())->activate($request->string('feature'), $request->input('value')));
```

Listeners are not awaited, so a slow request never delays a feature check, and a failed post never fails a write. A listener that throws becomes an unhandled rejection, which `ErrorsProvider` reports when it is booted. `sync()` dispatches no events, so values the server sent are not posted back to it.

### Events

`Features` dispatches Pennant's events on the `"events"` bus when it is bound. Listen with the class or its label:

| Event | Label | Payload | Dispatched when |
| --- | --- | --- | --- |
| `FeatureResolved` | `feature.resolved` | `feature`, `scope`, `value` | A resolver runs for a scope with no stored value. Not for stored reads, unknown features or the null-scope shortcut. |
| `FeatureUpdated` | `feature.updated` | `feature`, `scope`, `value` | `activate()`, `deactivate()` or `setAll()` writes a value, once per feature and scope. |
| `FeatureDeleted` | `feature.deleted` | `feature`, `scope` | `forget()` drops a stored value. |
| `FeatureUpdatedForAllScopes` | `feature.updated-for-all-scopes` | `feature`, `value` | `activateForEveryone()` or `deactivateForEveryone()` updates every stored scope. |
| `AllFeaturesPurged` | `feature.purged` | `features` (`null` for all) | `purge()` drops stored values. |

`scope` is the scope the driver stores under, after `toFeatureIdentifier()`, e.g. `"user:42"`. `FeatureResolved` fires once the resolver returns, as the driver stores the value; the others fire after the driver's write succeeds. `sync()`, including its revocations, dispatches none.

## Using the class directly

`Features` is also bound by class, resolving to the default store. Construct it with a `FeatureDriver`. `FeatureStoreDriver` adapts any Architect `StoreAdapter`, which is handy in tests:

```typescript
import { Features, FeatureStoreDriver, MemoryStoreAdapter } from "@artisansdk/architect"

const features = new Features(new FeatureStoreDriver(new MemoryStoreAdapter())).define("beta", true)
await features.active("beta") // true
```


## Feature drivers and contracts

`Features` handles scoped interactions and cached values; `FeatureStoreDriver` handles feature definitions and persistence through an Architect store adapter. Storage operations are asynchronous.

`Features` accepts only a `FeatureDriver`. Wrap an Architect store adapter explicitly with `new FeatureStoreDriver(adapter)`, or supply a custom feature driver. `FeatureProvider` selects the store adapter through `feature.store`, falling back to the active store adapter, and wraps it in a `FeatureStoreDriver`.

```typescript
import { Features, FeatureStoreDriver, MemoryStoreAdapter } from "@artisansdk/architect"

const driver = new FeatureStoreDriver(new MemoryStoreAdapter())
const features = new Features(driver)
features.define("beta", false)

features.defined() // registered feature names
await features.stored() // names with persisted values, across all scopes
await features.for("user:42").all() // all defined features and their values for this scope
features.getDriver() // underlying feature driver
```

All contracts are exported from the package root and individual `feature/contracts/*` subpaths:

| Contract | Behavior |
| --- | --- |
| `FeatureDriver` (`Driver` in its subpath) | Defines `define`, `defined`, `getAll`, `get`, `set`, `setForAllScopes`, `delete`, and `purge`. |
| `CanListStoredFeatures` | Optional `stored()` capability. Calling `Features.stored()` without it throws. |
| `CanSetManyFeaturesForScopes` | Optional `setAll()` capability, receiving `{ feature, scope, value }` entries. Without it, `Features` calls `set()` for each entry. |
| `CanSyncFeatures` | Optional `sync()` capability for values the server sent. `Features.sync()` uses it instead of `setAll()`, so a driver that saves writes can skip them. |
| `DefinesFeaturesExternally` | Optional `definedFeaturesForScope()` capability used by `all()`. Otherwise, locally defined feature names are used. |
| `ExtractsFeatures` | Maps a parsed response body to server-owned features (`features(body)`) and optionally their scope (`scope(body)`). Set with `Feature.extractFeaturesUsing()`, which also takes a plain `features(body)` function. |
| `FeatureScopeable` | Converts an object through `toFeatureIdentifier(driverName)` before passing it to the driver and resolver. |
| `FeatureScopeSerializable` | Supplies a stable string through `featureScopeSerialize()` for storage and cache keys. |
| `HasFlushableCache` | Optional synchronous `flushCache()` hook, called after clearing the shared `Features` cache. |

`FeatureStoreDriver` implements `FeatureDriver`, `CanListStoredFeatures`, and `CanSetManyFeaturesForScopes`. `FeatureRemoteDriver` extends it with `CanSyncFeatures`, `DefinesFeaturesExternally` and `HasFlushableCache`. `sync()` needs `CanListStoredFeatures` to find revoked features. Custom drivers can implement the other capabilities as needed. Unlike Laravel's database driver, this driver uses Architect's memory, local-storage, IndexedDB, or custom store adapters.

### Object scopes

Strings, finite numbers, and `null` are supported directly. Numbers serialize to strings; `null` uses the reserved identifier `__architect_null`. Other objects must implement a scope hook. Serialization keeps the original object available to the resolver:

```typescript
import type { FeatureScopeSerializable } from "@artisansdk/architect"

class User implements FeatureScopeSerializable {
  constructor(public id: number, public staff: boolean) {}

  featureScopeSerialize(): string {
    return `user:${this.id}`
  }
}

features.define("beta", (user: User) => user.staff)
await features.for(new User(42, true)).active("beta")
```

Use `FeatureScopeable` when the resolver should receive a converted identifier instead. Its `toFeatureIdentifier(driverName)` result becomes the scope passed to the resolver and is then serialized for storage. As in Pennant, the driver name is the store's name: `feature.store` when configured, otherwise the active store driver (for example `"local"`). The same name identifies the default store, so `Feature.store("local")` returns it. A directly constructed `Features` instance uses the driver name `"store"` unless you pass one as its fifth argument. Objects without a supported hook throw instead of silently sharing an `[object Object]` key.

The abstract `FeatureContract<TScope = string>` also accepts a scope type for class resolvers. Existing unannotated callbacks retain string scope inference. Match each resolver's scope type to the scopes supplied by your application; TypeScript cannot enforce this relationship across string feature names.

### Bulk operations and cache flushing

```typescript
await features.setAll([
  { feature: "beta", scope: "user:1", value: true },
  { feature: "beta", scope: "user:2", value: "variant-b" },
])

await features.getAll({ beta: ["user:1", "user:2"] })
// { beta: [true, "variant-b"] }, also cached for subsequent scoped reads

await features.for("user:1").activate(["beta", "new-search"])
await features.for("user:1").forget(["beta", "new-search"])
await features.activateForEveryone("beta")
await features.deactivateForEveryone(["beta", "new-search"])
await features.purge(["beta", "new-search"])
features.flushCache()
```

The “everyone” methods update existing stored scopes. Future scopes still use the registered resolver. `purge()` removes stored values across scopes but retains definitions. `flushCache()` clears cached resolutions across all views and calls the driver's optional cache hook; with `FeatureStoreDriver`, persisted assignments remain intact.
