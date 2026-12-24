import published, { inbox } from "virtual:published-evals";
import { createApp } from "./app.ts";

export default createApp(published, inbox);
