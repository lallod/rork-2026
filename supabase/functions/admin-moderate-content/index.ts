import { moderationHandler } from "../_shared/moderation.ts";

Deno.serve(moderationHandler("content"));
