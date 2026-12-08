import "reflect-metadata";
import { Application } from "@artisansdk/architect";
import { ContextProvider } from "@artisansdk/architect/vue";
import { createApp, h } from "vue";
import App from "./app.vue";

import Counter from "./counter/provider";
import Heartbeat from "./heartbeat/provider";

const application = Application.configure({
    config: {
        app: { name: "Simple Vue" },
    },
    })
    .use(Counter)
    .use(Heartbeat);

createApp({
  render: () => h(ContextProvider, { application }, () => h(App)),
}).mount("#root");
