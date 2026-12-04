import { Dispatchable } from "../../events/concerns/dispatchable"

/**
 * A value was set for a scope by `activate()`, `deactivate()` or `setAll()`. `sync()` dispatches none.
 */
export default class FeatureUpdated extends Dispatchable {
    static label = "feature.updated"

    constructor(
        readonly feature: string,
        readonly scope: unknown,
        readonly value: unknown,
    ) {
        super()
    }
}
