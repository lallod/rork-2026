type CompensatingUploadOptions<TUploaded, TResult> = {
  upload: () => Promise<TUploaded>;
  persist: (uploaded: TUploaded) => Promise<TResult>;
  rollback: (uploaded: TUploaded) => Promise<void>;
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function runCompensatingMediaUpload<TUploaded, TResult>({
  upload,
  persist,
  rollback,
}: CompensatingUploadOptions<TUploaded, TResult>) {
  const uploaded = await upload();
  try {
    return await persist(uploaded);
  } catch (persistError) {
    try {
      await rollback(uploaded);
    } catch (rollbackError) {
      throw new Error(`${errorMessage(persistError)} Automatic upload cleanup also failed: ${errorMessage(rollbackError)}`);
    }
    throw persistError;
  }
}
