export interface ListsStoredFeatures {
    /**
     * Get the names of all stored features.
     */
    stored(): Promise<string[]>
}
