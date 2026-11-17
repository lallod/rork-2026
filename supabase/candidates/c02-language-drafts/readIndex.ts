import { handleLanguageDraftRead } from "../../candidates/c02-language-drafts/readHandler.ts";
import { createStagingEndpoint } from "../../candidates/c02-language-drafts/stageEndpoint.ts";

Deno.serve(createStagingEndpoint(handleLanguageDraftRead));
