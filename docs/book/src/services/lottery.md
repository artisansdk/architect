# Lottery

A `Lottery` draws a random result: a win at given odds, or one value from a list. [Features](./feature.md) use it for percentage rollouts and A/B variants.

```typescript
import { Lottery } from "@artisansdk/architect/facades"

Lottery.odds(10, 100).draw() // true 10% of the time
Lottery.pick(["a", "b"]).draw("user:42") // same value every time for this seed
```

`Lottery.odds(chances, outOf)` wins `chances` in `outOf`. `Lottery.pick(values)` draws one value, equally from a list or by weight from a map. A lottery knows nothing about scopes: `draw()` is random, and `draw(seed)` always gives the same result for the same seed.

## Lotteries in features

When a lottery defines a feature, the scope decides how it draws:

| Scope | Draw | Same result on another device? |
| --- | --- | --- |
| `"global"` (the default) | Random, persisted after the first resolve | Only if the store is shared; each browser draws once |
| Any other, e.g. `"user:42"` from `resolveScopeUsing()` or `for()` | Seeded by the feature name and scope | Yes, for the same scope |
| `null` (e.g. signed out) | Not drawn; resolves to `false` | — |

Seeding with the feature name keeps a user's groups independent across features. The hash is fast but not cryptographic, so a determined user could predict their group; don't gate anything secret on it.

To ramp a rollout from 10% to 50%, raise the odds and `purge()` the feature. Users with a per-user scope who were in the 10% stay in, because their seed doesn't change.

The `Lottery` facade is bound as `"lottery"` by `FeatureProvider`. The class itself is still exported from `@artisansdk/architect`, and `rollout()` and `variant()` use it directly, so they work on a `Features` built without the container.

