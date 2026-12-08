import "reflect-metadata";
import { Application } from "@artisansdk/architect";
import { ContextProvider } from "@artisansdk/architect/react";
import ReactDOM from "react-dom/client";
import { createElement } from "react";

import App from "./app";
import Counter from "./counter/provider";
import Heartbeat from "./heartbeat/provider";
import Menus from "./menu/provider";

const application = Application.configure({
        config: {
            app: {
                name: "Simple React"
            },
        },
    })
    .use(Counter)
    .use(Heartbeat)
    .use(Menus);

const root = ReactDOM.createRoot(document.getElementById("root")!);
root.render(createElement(ContextProvider, { application }, createElement(App)));
