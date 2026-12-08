export default abstract class Feature<TScope = string> {
    /**
     * The name `use(MyFeature)` stores it under. Defaults to the class name with a lowercase
     * first letter (`NewAPI` is `"newAPI"`). Minifiers rename classes, so set it, or keep class
     * names in the build, or the stored name changes between builds.
     */
    public readonly name?: string

    /**
     * Resolve a feature's initial value for the given scope. Definitions pass the feature's name second.
     */
    public abstract resolve(scope: TScope, feature?: string): unknown

    /**
     * Optional check that runs on every read, before the stored value, e.g. a user's preference.
     * Return a value to use it instead; it is never stored. Return `null` or `undefined` to fall through.
     */
    public before?(scope: TScope, feature?: string): unknown
}
