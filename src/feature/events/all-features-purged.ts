import { Dispatchable } from "../../events/concerns/dispatchable"

/**
 * Stored values were dropped by `purge()`: for the named features, or every feature when `null`.
 */
export default class AllFeaturesPurged extends Dispatchable {
    static label = "feature.purged"

    constructor(readonly features: string[] | null) {
        super()
    }
}
