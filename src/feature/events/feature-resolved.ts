import { Dispatchable } from "../../events/concerns/dispatchable"

/**
 * A resolver ran for a scope with no stored value; the driver stores the value it returned.
 * `scope` is the scope the driver stores under, after `toFeatureIdentifier()`.
 */
export default class FeatureResolved extends Dispatchable {
    static label = "feature.resolved"

    constructor(
        readonly feature: string,
        readonly scope: unknown,
        readonly value: unknown,
    ) {
        super()
    }
}
