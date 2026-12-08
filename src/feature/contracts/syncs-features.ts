import type { FeatureUpdate } from "./sets-many-features-for-scopes"

export interface SyncsFeatures {
    /**
     * Store values the server sent. Unlike `setAll()`, a driver that saves writes to the server must not send these back.
     */
    sync(features: FeatureUpdate[]): Promise<void>
}
