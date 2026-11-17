import { handleLanguageDraft } from "../../candidates/c02-language-drafts/handler.ts";
import { createStagingEndpoint } from "../../candidates/c02-language-drafts/stageEndpoint.ts";

Deno.serve(createStagingEndpoint(handleLanguageDraft));
