import { withPublicationAccount } from "./publicationAccount";

export async function requirePostAudienceCapability(userId: string) {
  return withPublicationAccount(userId, async account => {
    const { data, error } = await account.client.functions.invoke("resolve-post-media", {
      body: { operation: "capabilities" },
    });
    account.assertCurrent();
    if (error || data?.contract !== 1 || data?.userId !== userId || data?.delivery !== "authenticated-bytes") {
      throw new Error("Post visibility is not available. Your draft has not been published.");
    }
  }, 15000);
}
