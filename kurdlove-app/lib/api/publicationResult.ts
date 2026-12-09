// Creation was acknowledged, but enriching the response failed. Callers must
// open the existing item, not offer another create request for the same draft.
export class PublishedContentReadError extends Error {
  constructor(readonly contentId: string) {
    super("Your content was saved, but its details could not be loaded.");
    this.name = "PublishedContentReadError";
  }
}
