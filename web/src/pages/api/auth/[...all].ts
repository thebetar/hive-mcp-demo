import type { APIRoute } from "astro";
import { auth } from "../../../auth.ts";

export const ALL: APIRoute = (context) => auth.handler(context.request);
