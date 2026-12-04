import { Dispatchable } from "../../events/concerns/dispatchable"

/**
 * A scope's stored value was dropped by `forget()`. Revocations by `sync()` dispatch none.
 */
export default class FeatureDeleted extends Dispatchable {
    static label = "feature.deleted"

    constructor(
        readonly feature: string,
        readonly scope: unknown,
    ) {
        super()
    }
}
