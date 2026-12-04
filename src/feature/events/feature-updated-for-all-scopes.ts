import { Dispatchable } from "../../events/concerns/dispatchable"

/**
 * Every stored scope of a feature was set by `activateForEveryone()` or `deactivateForEveryone()`.
 */
export default class FeatureUpdatedForAllScopes extends Dispatchable {
    static label = "feature.updated-for-all-scopes"

    constructor(
        readonly feature: string,
        readonly value: unknown,
    ) {
        super()
    }
}
