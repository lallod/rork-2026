export async function fetchStaticJson<T>(assetPath: string): Promise<T> {
  if (!/^\/[a-z0-9][a-z0-9/_-]*\.json$/i.test(assetPath)) {
    throw new Error("Invalid static JSON asset path");
  }

  const response = await fetch(assetPath, { credentials: "omit" });
  if (!response.ok) {
    throw new Error("The static reference could not be loaded.");
  }
  return response.json() as Promise<T>;
}
