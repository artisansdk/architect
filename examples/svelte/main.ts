import "reflect-metadata";
import { Application } from "@artisansdk/architect";
import App from "./app.svelte";
import CounterProvider from "./counter/provider";
import HeartbeatProvider from "./heartbeat/provider";

const application = Application.configure({
  config: {
    app: { name: "Simple Svelte" },
  },
})
  .use(CounterProvider)
  .use(HeartbeatProvider);

const running = application.run();

new App({
  target: document.getElementById("root")!,
  props: { container: running.container },
});

window.addEventListener("beforeunload", running.stop, { once: true });
