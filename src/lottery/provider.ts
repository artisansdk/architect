import type { Container, Identifier } from "../container/contract"
import { DeferrableServiceProvider } from "../support/service-provider"
import Lottery from "./lottery"

/**
 * Binds the {@link Lottery} class as `"lottery"` for the `Lottery` facade. Deferred, so it only
 * registers when something resolves `"lottery"`. Included in `defaultProviders`.
 */
export class LotteryProvider extends DeferrableServiceProvider {
    register(container: Container): void {
        container.instance("lottery", Lottery)
    }

    provides(): Identifier[] {
        return ["lottery"]
    }
}
